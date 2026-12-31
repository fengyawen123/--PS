// Keep the PSD effect descriptors on the layer. A dialog edits a private
// copy, and only accepting it replaces the history snapshot's reference.
const {editEffects,hasEffects,drawEffects,needsEffectReference}=(()=>{
 const kinds={
  dropShadow:'投影',stroke:'描边',outerGlow:'外发光',innerShadow:'内阴影',
  innerGlow:'内发光',satin:'光泽',solidFill:'颜色叠加',gradientOverlay:'渐变叠加',
  patternOverlay:'图案叠加',bevel:'斜面和浮雕'
 };
 const multiple=new Set(['dropShadow','innerShadow','stroke','solidFill','gradientOverlay']);
 const px=value=>({units:'Pixels',value});
 const rgb=hex=>{const n=parseInt(hex.slice(1),16);return {r:n>>16,g:(n>>8)&255,b:n&255}};
 const color=c=>psdTextColor(c&&typeof c==='object'?c:null);
 const contour=()=>({name:'Linear',curve:[{x:0,y:0},{x:255,y:255}]});
 function defaults(k){
  const common={enabled:true,present:true,showInDialog:true,opacity:1,blendMode:'normal'};
  switch(k){
   case 'stroke':return {...common,fillType:'color',color:rgb('#ffffff'),size:px(4),position:'outside'};
   case 'dropShadow': case 'innerShadow':
    return {...common,blendMode:'multiply',opacity:.55,color:rgb('#000000'),size:px(k==='dropShadow'?16:8),angle:120,
     useGlobalLight:false,distance:px(k==='dropShadow'?12:5),choke:px(0),contour:contour()};
   case 'outerGlow': case 'innerGlow':
    return {...common,blendMode:'screen',opacity:.8,color:rgb('#79ecff'),size:px(20),technique:'softer',range:.5,
     ...(k==='innerGlow'?{source:'edge'}:{}),choke:px(0),contour:contour()};
   case 'satin':
    return {...common,blendMode:'multiply',opacity:.55,color:rgb('#17223e'),size:px(14),distance:px(10),angle:25,
     invert:false,antialiased:true,contour:contour()};
   case 'solidFill':return {...common,color:rgb(fore)};
   case 'patternOverlay':
    return {...common,opacity:.65,pattern:fxPatternChoices(cur())[0],angle:0,scale:1,align:true};
   case 'gradientOverlay':
    return {...common,type:'linear',angle:90,align:true,scale:1,reverse:false,gradient:{
     name:'双色渐变',type:'solid',smoothness:1,
     colorStops:['#197bfb','#70f3cc'].map((hex,location)=>({color:rgb(hex),location,midpoint:.5})),
     opacityStops:[0,1].map(location=>({opacity:1,location,midpoint:.5}))}};
   case 'bevel':
    return {enabled:true,present:true,showInDialog:true,style:'inner bevel',technique:'smooth',direction:'up',
     highlightColor:rgb('#ffffff'),highlightBlendMode:'screen',highlightOpacity:.8,
     shadowColor:rgb('#000000'),shadowBlendMode:'multiply',shadowOpacity:.55,
     useGlobalLight:false,angle:120,altitude:30,strength:1,size:px(8),soften:px(1),contour:contour()};
  }
 }
 const entries=(fx,k)=>!fx?.[k]?[]:Array.isArray(fx[k])?fx[k]:[fx[k]];
 const enabled=x=>x&&x.enabled!==false&&x.present!==false;
 let preview;
 const effectsOf=l=>preview?.layer===l?preview.fx:l.psdEffects;
 function hasEffects(l){
  const fx=effectsOf(l);
  return !!fx&&!fx.disabled&&Object.keys(kinds).some(k=>entries(fx,k).some(enabled));
 }

 // A supported layer style should not add a hidden reference layer each
 // time the document is saved and reopened. Flag approximations separately.
 function needsEffectReference(fx){
  if(!fx||fx.disabled)return false;
  if((fx.scale??1)!==1)return true;
  for(const k of Object.keys(fx)){
   if(k==='scale'||k==='disabled')continue;
   if(!Object.hasOwn(kinds,k))return true;
   for(const o of entries(fx,k).filter(enabled)){
    if(o.blendMode&&!['normal','multiply','screen'].includes(o.blendMode))return true;
    if(o.noise||o.jitter||o.useGlobalLight||
       (o.contour?.curve&&o.contour.curve.length>2))return true;
    if(k==='gradientOverlay'&&(o.gradient?.type!=='solid'||!['radial','linear'].includes(o.type)))return true;
    if(k==='stroke'&&o.fillType&&o.fillType!=='color')return true;
    if(k==='bevel'&&(o.style!=='inner bevel'||o.technique!=='smooth'))return true;
    if((k==='innerGlow'||k==='outerGlow')&&(!o.color||o.gradient))return true
   }
  }
  return false
 }
 // Expand a silhouette with a circular stroke. The lower envelope of
 // parabolas gives squared Euclidean distances in two linear-time passes.
 function expand(c,r){
  if(r<=0)return c;
  const {width:w,height:h}=c,im=ctx(c).getImageData(0,0,w,h),data=im.data;
  const field=new Float32Array(w*h),n=Math.max(w,h);
  const costs=new Float32Array(n),sites=new Int32Array(n),edges=new Float64Array(n+1);
  function line(start,len,step){
   let last=0;
   sites[0]=0;edges[0]=-Infinity;edges[1]=Infinity;
   for(let x=0;x<len;x++)costs[x]=field[start+x*step];
   for(let x=1;x<len;x++){
    let cross;
    for(;;){
     const q=sites[last];
     cross=(costs[x]-costs[q]+x*x-q*q)/(2*(x-q));
     if(cross>edges[last])break;
     last--;
    }
    sites[++last]=x;edges[last]=cross;edges[last+1]=Infinity;
   }
   let pos=0;
   for(let x=0;x<len;x++){
    while(edges[pos+1]<x)pos++;
    const q=sites[pos];
    field[start+x*step]=(x-q)**2+costs[q];
   }
  }
  for(let i=0;i<field.length;i++){
   const a=data[i*4+3]/255;
   field[i]=a?Math.max(0,(1-a)*(2*r+1)):1e9;
  }
  for(let y=0;y<h;y++)line(y*w,w,1);
  for(let x=0;x<w;x++)line(x,h,w);
  for(let i=0;i<field.length;i++)data[i*4+3]=(1+r-Math.sqrt(field[i]))*255;
  const expanded=cn(w,h);ctx(expanded).putImageData(im,0,0);
  return expanded;
 }
 function gradient(g,opt,cx,cy,w,h,angle){
  const style=opt.gradient;
  if(!style?.colorStops?.length)return null;
  const dx=Math.cos(angle),dy=-Math.sin(angle),scale=clamp(+opt.scale||1,.01,10);
  const r=Math.max(.5,(Math.abs(dx*w)+Math.abs(dy*h))*scale/2);
  cx+=(+opt.offset?.x||0)*w;cy+=(+opt.offset?.y||0)*h;
  const p=opt.type==='radial'?g.createRadialGradient(cx,cy,0,cx,cy,Math.max(w,h)*scale/2):
   g.createLinearGradient(cx-dx*r,cy-dy*r,cx+dx*r,cy+dy*r);
  const stops=style.opacityStops||[];
  for(const s of style.colorStops){
   const t=clamp(+s.location||0,0,1);
   let alpha=1;
   if(stops.length){
    const a=stops.findLast(o=>o.location<=t)||stops[0],b=stops.find(o=>o.location>=t)||stops.at(-1);
    alpha=a===b?a.opacity:a.opacity+(b.opacity-a.opacity)*(t-a.location)/(b.location-a.location);
   }
   p.addColorStop(opt.reverse?1-t:t,color(s.color)+clamp(round(alpha*255)||0,0,255).toString(16).padStart(2,'0'));
  }
  return p;
 }
 function composite(l,src,w,h,fx){
  const active=k=>entries(fx,k).filter(enabled).reverse();
  let scale=1;
  const size=o=>scale*clamp(+o?.value||0,0,500);
  const angle=o=>{
   const a=(+o.angle||0)*Math.PI/180+l.q*Math.PI/2;
   return l.flip?Math.PI-a:a;
  };
  let pad=1;
  for(const k of ['dropShadow','outerGlow','stroke','innerGlow','innerShadow','bevel','satin'])for(const o of active(k))
   pad=Math.max(pad,Math.ceil(size(o.distance)+size(o.soften)*2+size(o.size)*(k==='stroke'?1:2))+2);
  // A transform can be much larger than the document. Bound the temporary
  // buffers as a group rather than allocating several 24000² canvases.
  const fullW=w+2*pad,fullH=h+2*pad;
  scale=Math.min(1,Math.sqrt(7900000/(fullW*fullH)),11990/Math.max(fullW,fullH));
  const originalW=w,originalH=h;
  w=Math.max(1,round(w*scale));h=Math.max(1,round(h*scale));pad=Math.ceil(pad*scale);
  const W=w+2*pad,H=h+2*pad,base=cn(W,H),out=cn(W,H),face=cn(W,H);
  ctx(base).drawImage(src,pad,pad,w,h);
  const front=ctx(face),back=ctx(out);
  front.drawImage(base,0,0);
  let inverse;
  const inward=()=>inverse??=negativeMask(base);
  // Draw only the shadow by moving the source beyond the canvas. Standard
  // canvas shadows work in WebKit without depending on ctx.filter support.
  function cast(g,mask,tint,opacity,blur,dx=0,dy=0,grow=0){
   const shape=expand(mask,grow);
   g.save();
   g.globalAlpha=clamp(opacity??1,0,1);
   g.shadowColor=color(tint);g.shadowBlur=blur;
   g.shadowOffsetX=W+dx;g.shadowOffsetY=dy;
   g.drawImage(shape,-W,0);g.restore();
   if(shape!==mask)shape.width=0;
  }
  function shadow(g,mask,o){
   const distance=size(o.distance),theta=angle(o),r=size(o.size),spread=clamp((+o.choke?.value||0)/100,0,1);
   cast(g,mask,o.color,o.opacity,r*(1-spread),-Math.cos(theta)*distance,Math.sin(theta)*distance,r*spread);
  }
  for(const k of ['dropShadow','outerGlow'])for(const o of active(k))shadow(back,base,o);
  // Isolate effects before the layer/group opacity is applied by paint().
  // Source-atop preserves the original antialiased alpha, including masks.
  front.globalCompositeOperation='source-atop';
  for(const o of active('patternOverlay')){
   const tile=o.pattern&&fxPatternPaint(front,l,o,scale,pad,pad);
   if(!tile)continue;
   front.save();front.fillStyle=tile;front.globalAlpha=clamp(o.opacity??1,0,1);
   front.fillRect(0,0,W,H);front.restore();
  }
  for(const k of ['gradientOverlay','solidFill'])for(const o of active(k)){
   const tint=k==='solidFill'?color(o.color):gradient(front,o,W/2,H/2,w,h,angle(o));
   if(!tint)continue;
   front.save();front.fillStyle=tint;front.globalAlpha=clamp(o.opacity??1,0,1);
   front.fillRect(0,0,W,H);front.restore();
  }
  // Satin uses the difference between two opposing blurred silhouettes.
  for(const o of active('satin')){
   const temp=cn(W,H),silhouette=ctx(temp),theta=angle(o);
   const x=Math.cos(theta)*size(o.distance),y=-Math.sin(theta)*size(o.distance);
   cast(silhouette,base,o.color,1,size(o.size),x,y);
   silhouette.globalCompositeOperation='xor';
   cast(silhouette,base,o.color,1,size(o.size),-x,-y);
   if(o.invert){
    silhouette.globalCompositeOperation='source-out';silhouette.fillStyle=color(o.color);
    silhouette.fillRect(0,0,W,H);
   }
   front.save();front.globalAlpha=clamp(o.opacity??1,0,1);front.drawImage(temp,0,0);front.restore();
   temp.width=0;
  }
  for(const k of ['innerShadow','innerGlow'])for(const o of active(k))shadow(front,inward(),o);
  for(const o of active('bevel')){
   const a=angle(o),r=size(o.size),s=(o.direction==='down'?-1:1)*r*.65;
   const dx=-Math.cos(a)*s,dy=Math.sin(a)*s,blur=r*.72+size(o.soften);
   cast(front,inward(),o.highlightColor,o.highlightOpacity,blur,dx,dy);
   cast(front,inward(),o.shadowColor,o.shadowOpacity,blur,-dx,-dy);
  }
  for(const o of active('stroke')){
   const r=size(o.size)*(o.position==='center'?.5:1);
   if(o.position!=='inside')cast(back,base,o.color,o.opacity,0,0,0,r);
   if(o.position!=='outside')cast(front,inward(),o.color,o.opacity,0,0,0,r);
  }
  back.drawImage(face,0,0);
  base.width=face.width=0;
  if(inverse)inverse.width=0;
  return {out,padX:pad*originalW/w,padY:pad*originalH/h};
 }

 // Bound retained preview memory. Any replacement of pixels, mask or
 // descriptor invalidates the entry. Brush strokes edit the canvas in place.
 const cache=new Map();
 let retained=0;
 function drawEffects(g,l,source,w,h){
  const fx=effectsOf(l),W=Math.max(1,round(w)),H=Math.max(1,round(h));
  // A pattern not linked to the layer is anchored to the document origin.
  const fixed=fx.patternOverlay?.align===false;
  const key=[W,H,l.q,l.flip,fixed&&l.x,fixed&&l.y].join(',');
  let item=cache.get(source);
  if(!item||item.fx!==fx||item.key!==key||drag?.kind==='paint'){
   if(item){retained-=item.area;cache.delete(source);item.out.width=0}
   const {out,padX,padY}=composite(l,source,W,H,fx);
   item={out,padX,padY,fx,key,area:Math.max(out.width*out.height,source.width*source.height)};
   if(item.area<=8000000&&drag?.kind!=='paint'){
    while(retained+item.area>8000000){
     const [src,old]=cache.entries().next().value;
     retained-=old.area;old.out.width=0;cache.delete(src);
    }
    cache.set(source,item);retained+=item.area;
   }
  }
  const {out,padX,padY}=item;
  g.drawImage(out,-w/2-padX,-h/2-padY,w+padX*2,h+padY*2);
  if(!cache.has(source))out.width=0;
 }


 function placePalette(l){
  const bar=modal.querySelector('.bar'),rect=board.getBoundingClientRect();
  const place=(x,y)=>{
   modal.style.left=clamp(x,4,Math.max(4,innerWidth-modal.offsetWidth-4))+'px';
   modal.style.top=clamp(y,4,Math.max(4,innerHeight-modal.offsetHeight-4))+'px';
  };
  const targetX=rect.left+(l.x+l.w/2)*zoom;
  place(targetX>innerWidth*.55?18:innerWidth-modal.offsetWidth-18,(innerHeight-modal.offsetHeight)/2);
  bar.onpointerdown=e=>{
   if(e.target.closest('button'))return;
   e.preventDefault();bar.setPointerCapture(e.pointerId);
   const dx=modal.offsetLeft-e.clientX,dy=modal.offsetTop-e.clientY;
   bar.onpointermove=evt=>place(evt.clientX+dx,evt.clientY+dy);
   bar.onlostpointercapture=()=>bar.onpointermove=null;
  };
  const resize=()=>place(modal.offsetLeft,modal.offsetTop);
  window.addEventListener('resize',resize);
  return ()=>{
   window.removeEventListener('resize',resize);
   bar.onpointerdown=bar.onpointermove=bar.onlostpointercapture=null;
   modal.style.removeProperty('top');modal.style.removeProperty('left');
   modal.classList.remove('fxWindow');
  };
 }
 function editEffects(l=cur()){
  if(!writable(l)||modal.open)return;
  if(editingMask()){leaveMask();render()}
  const original=l.psdEffects;
  let fx=structuredClone(original||{}),key=Object.keys(kinds).find(k=>entries(fx,k).some(enabled))||'dropShadow',index=0;
  let pendingDraw=0,accepted=false;
  function current(){return entries(fx,key)[index]}
  function replace(value){
   if(multiple.has(key)){
    const list=entries(fx,key).slice();list[index]=value;fx[key]=list;
   }else fx[key]=value;
  }
  function makeActive(on=true){
   const item=current()||defaults(key);
   replace({...item,enabled:on,present:true,showInDialog:true});
   if(on){fx.disabled=false;$('#fxMaster').checked=true}
  }
  function refresh(){
   // Each render gets a distinct key for the cache, even during a live drag.
   preview=$('#fxPreview').checked?{layer:l,fx:{...fx}}:null;
   if(!pendingDraw)pendingDraw=requestAnimationFrame(()=>{pendingDraw=0;draw()});
  }
  function apply(){
   preview=null;accepted=true;
   const next=Object.keys(fx).some(k=>!['disabled','scale'].includes(k)&&fx[k])?fx:undefined;
   if(JSON.stringify(original)===JSON.stringify(next)){draw();return}
   if(next)l.psdEffects=next;else delete l.psdEffects;
   commit('图层效果');
  }
  modal.classList.add('fxWindow');
  dialog('图层效果 · '+l.name,
   '<div id="fxPanel"><div class="fxBody"><div id="fxItems"></div><div id="fxSettings"></div></div>'+
   '<div class="fxStrip"><label><input type="checkbox" id="fxMaster" '+(!fx.disabled?'checked':'')+'>启用效果</label>'+
   '<label><input type="checkbox" id="fxPreview" checked>预览</label><button type="button" id="fxClearAll">清除全部</button></div></div>',
   apply,'确定');
  const panel=$('#fxPanel'),list=$('#fxItems'),settings=$('#fxSettings');
  function buildList(){
   list.replaceChildren();
   for(const k in kinds){
    const items=entries(fx,k);
    for(let i=0;i<Math.max(1,items.length);i++){
     const row=document.createElement('div');
     const label=kinds[k]+(i?' '+(i+1):'');
     row.className='fxItem'+(key===k&&index===i?' active':'');
     row.innerHTML='<input type="checkbox" data-toggle="'+k+'" aria-label="启用'+label+'" '+(enabled(items[i])?'checked':'')+'>'+
       '<button type="button" data-effect="'+k+'">'+label+'</button>';
     row.onclick=e=>{
      key=k;index=i;
      makeActive(e.target.type==='checkbox'?e.target.checked:true);
      renderPanel();refresh();
     };
     list.append(row);
    }
   }
  }
  function controls(){
   const opt={...defaults(key),...current()};
   const line=(label,html)=>'<div class="fxLine"><span>'+label+'</span>'+html+'</div>';
   const slider=(k,label,unit,max,min=0)=>{
    const value=clamp(round(unit==='%'&&k!=='choke'?opt[k]*100:opt[k]?.value??opt[k])||0,min,max);
    const attr=' min="'+min+'" max="'+max+'" value="'+value+'" aria-label="'+label+'"';
    return line(label,'<div class="fxRange"><input type="range" data-slider="'+k+'"'+attr+'>'+
     '<input type="number" data-fx="'+k+'"'+attr+'><small>'+unit+'</small></div>');
   };
   const swatch=(k,c,label)=>'<input type="color" data-fx="'+k+'" value="'+color(c)+'" aria-label="'+label+'">';
   const tint=(k,label)=>line(label,'<div class="fxColors">'+swatch(k,opt[k],label)+'<span class="fxHex">'+color(opt[k]).toUpperCase()+'</span></div>');
   const choice=(k,label,values)=>line(label,'<select data-fx="'+k+'" aria-label="'+label+'">'+opts(values,opt[k])+'</select>');
   const many=multiple.has(key),count=entries(fx,key).length;
   let html='<div class="fxTitle"><b>'+kinds[key]+'</b>'+
    (many?'<button type="button" id="fxAdd" title="新增一组'+kinds[key]+'" '+(count>=10?'disabled':'')+'>'+icon('Plus',15)+'</button>':'')+
    '<button type="button" id="fxDelete" title="移除此效果" '+(!current()?'disabled':'')+'>'+icon('Trash2',14)+'</button>'+
    '<button type="button" id="fxReset" title="重置此效果">重置</button></div>';
   if(key==='patternOverlay'){
    html+=line('图案','<select data-fx="pattern" aria-label="图案"></select>');
   }else if(key==='gradientOverlay'){
    const stops=opt.gradient?.colorStops||defaults(key).gradient.colorStops;
    const first=stops[0]?.color,last=stops.at(-1)?.color;
    html+=line('渐变色','<div class="fxColors">'+swatch('from',first,'起始色')+
     '<span class="fxRamp" style="background:linear-gradient(90deg,'+color(first)+','+color(last)+')"></span>'+swatch('to',last,'结束色')+'</div>');
    html+=choice('type','样式',{linear:'线性',radial:'径向'});
   }else if(key==='bevel'){
    html+=choice('direction','方向',{up:'向上',down:'向下'});
    html+=tint('highlightColor','高光')+slider('highlightOpacity','高光强度','%',100);
    html+=tint('shadowColor','阴影')+slider('shadowOpacity','阴影强度','%',100);
   }else html+=tint('color','颜色');
   if(key!=='bevel')html+=slider('opacity','不透明度','%',100);
   if(key==='stroke')html+=choice('position','位置',{outside:'外部',inside:'内部',center:'居中'});
   if('angle' in opt)html+=slider('angle','角度','°',180,-180);
   if('distance' in opt)html+=slider('distance','距离','px',250);
   if('choke' in opt)html+=slider('choke',key.startsWith('inner')?'阻塞':'扩展','%',100);
   if('size' in opt)html+=slider('size','大小','px',250,key==='stroke'?1:0);
   if(key==='bevel')html+=slider('soften','软化','px',50);
   if(key==='gradientOverlay')html+=slider('scale','缩放','%',200,10);
   if(key==='patternOverlay')html+=slider('scale','缩放','%',1000,1);
   if(key==='gradientOverlay'||key==='satin'){
    const prop=key==='satin'?'invert':'reverse';
    html+='<label class="fxFlip"><input type="checkbox" data-fx="'+prop+'" '+(opt[prop]?'checked':'')+'>反向</label>';
   }
   settings.innerHTML=html;
   if(key==='patternOverlay'){
    const select=settings.querySelector('[data-fx=pattern]');
    const selected=current()?current().pattern:opt.pattern;
    const patterns=fxPatternChoices(l);
    // Names and IDs come from untrusted PSDs. Keep missing references
    // untouched unless the user explicitly picks a different pattern.
    if(!patterns.some(p=>p.id===selected?.id)){
     const missing=new Option('缺少图案 · '+(selected?.name||'未命名'),'',false,true);
     missing.disabled=true;select.add(missing);
    }
    for(const p of patterns)select.add(new Option(p.name,p.id,false,p.id===selected?.id));
   }
   $('#fxReset').onclick=()=>{replace(defaults(key));makeActive();renderPanel();refresh()};
   $('#fxDelete').onclick=()=>{
    const items=entries(fx,key);
    if(items.length===1)delete fx[key];else fx[key]=items.filter((_,i)=>i!==index);
    index=Math.max(0,index-1);renderPanel();refresh();
   };
   if(many)$('#fxAdd').onclick=()=>{
    if(!current())makeActive();
    const item=structuredClone(current());
    index=entries(fx,key).length;replace(item);makeActive();renderPanel();refresh();
   };
  }
  function renderPanel(){
   buildList();controls();
   list.querySelector('.active')?.scrollIntoView({block:'nearest'});
  }
  $('#fxMaster').oninput=e=>{fx.disabled=!e.target.checked;refresh()};
  $('#fxPreview').oninput=refresh;
  $('#fxClearAll').onclick=()=>{fx={};index=0;$('#fxMaster').checked=true;renderPanel();refresh()};
  settings.oninput=e=>{
   const el=e.target,k=el.dataset.fx||el.dataset.slider;
   if(!k||el.value==='')return;
   makeActive();buildList();$('#fxDelete').disabled=false;
   const item=current();
   if(el.type==='color'){
    if(k==='from'||k==='to'){
     if(!item.gradient?.colorStops?.length)item.gradient=defaults(key).gradient;
     const stops=item.gradient.colorStops;
     (k==='from'?stops[0]:stops.at(-1)).color=rgb(el.value);
     $('.fxRamp').style.background='linear-gradient(90deg,'+color(stops[0].color)+','+color(stops.at(-1).color)+')';
    }else{
     item[k]=rgb(el.value);
     el.nextElementSibling.textContent=el.value.toUpperCase();
     if(key==='stroke'){item.fillType='color';delete item.gradient;delete item.pattern}
    }
   }else if(el.type==='checkbox')item[k]=el.checked;
   else if(k==='pattern'){
    const p=fxPatternChoices(l).find(p=>String(p.id)===el.value);
    if(p)item.pattern={id:p.id,name:p.name};
   }
   else if(el.tagName==='SELECT')item[k]=el.value;
   else{
    const n=clamp(round(+el.value),+el.min,+el.max);
    if(k==='angle'){item.angle=n;if(key==='dropShadow'||key==='innerShadow'||key==='bevel')item.useGlobalLight=false}
    else if(['size','distance','choke','soften'].includes(k))item[k]=px(n);
    else item[k]=n/100;
    const peer=el.type==='number'?el.previousElementSibling:el.nextElementSibling;
    peer.value=n;
   }
   refresh();
  };
  settings.onchange=e=>{
   if(e.target.type==='number')e.target.value=e.target.previousElementSibling.value;
  };
  renderPanel();
  const cleanup=placePalette(l);
  modal.addEventListener('close',()=>{
   cancelAnimationFrame(pendingDraw);preview=null;cleanup();panel.remove();
   if(!accepted)draw();
  },{once:true});
 }
 return {editEffects,hasEffects,drawEffects,needsEffectReference};
})();
