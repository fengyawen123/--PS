// Work on a detached descriptor and a scaled preview. A smart filter or warp
// belongs to one instance. It must never replace a shared embedded file.
function editSmartEffects(l,source){
 const original=l.psdSpecial.placedLayer,asset=l.psdSpecial.asset;
 let p=structuredClone(original),active=(p.filter?.list?.length||0)-1;
 const options={
  'gaussian blur':{radius:3},'motion blur':{distance:12,angle:0},'box blur':{radius:4},
  'unsharp mask':{amount:1,radius:2,threshold:0},'high pass':{radius:3},
  'mosaic':{cellSize:12},'sharpen':{},'average':{},'invert':{}
 };
 const names=Object.fromEntries(Object.keys(options).filter(k=>Object.hasOwn(smartFilterNames,k)).map(k=>[k,smartFilterNames[k]]));
 const presets={none:'无变形',...smartWarpNames,custom:'自定义网格'};
 const html='<div id="smartLook"><div class="soLeft">'+
  '<div class="soCanvas"><canvas id="soPreview" width="520" height="420" aria-label="源内容变形预览"></canvas></div>'+
  '<div class="soTools"><label><input type="checkbox" id="soCompare">查看原始内容</label>'+
   '<button type="button" id="soReset">'+icon('RotateCcw',14)+'还原本次修改</button></div>'+
  '<small id="soHint" role="status"></small></div>'+
  '<div class="soOptions"><h3>变形</h3><div id="soWarp"></div>'+
  '<div class="soTitle"><h3>智能滤镜</h3><label>启用<input type="checkbox" id="soEnabled"></label></div>'+
  '<div class="soAdd"><select aria-label="滤镜种类" id="soFilter">'+opts(names,'gaussian blur')+'</select>'+
   '<button type="button" class="outlined" id="soAdd">'+icon('Plus',14)+'添加</button></div>'+
  '<div id="soStack"></div><div id="soSettings"></div></div></div>';
 let frame,handles=[],moving,changed=false;
 dialog('变形与智能滤镜',html,()=>{
  if(!changed)return;
  if(cur()!==l||!writable(l))return false;
  const notes=smartRenderNotes(p);
  if(!smartConfirm(notes))return false;
  const next=smartUpdate(l,source,asset,{pixels:0},p);
  Object.assign(l,next);
  commit('变形与智能滤镜')
 },'应用');
 const root=$('#smartLook'),canvas=$('#soPreview'),g=ctx(canvas),hint=$('#soHint');
 const warpBox=$('#soWarp'),settings=$('#soSettings'),stack=$('#soStack'),enabled=$('#soEnabled');
 const compare=$('#soCompare'),filterChoice=$('#soFilter');
 let width,height,ox,oy;
 // Fit extreme bends and imported control handles. While dragging, preserve
 // the conversion between pointer movement and source coordinates.
 function fitPreview(){
  let scale=Math.min(375/source.width,295/source.height);
  try{
   const b=smartSurface(p)?.box;
   if(b)scale=Math.min(scale,
    (canvas.width/2-12)/(source.width*Math.max(.5-b.left,b.right-.5,.5)),
    (canvas.height/2-12)/(source.height*Math.max(.5-b.top,b.bottom-.5,.5)))
  }catch{ /* preview() reports unsupported warps and still allows comparison. */ }
  width=Math.max(1,round(source.width*scale));height=Math.max(1,round(source.height*scale));
  ox=(canvas.width-width)/2;oy=(canvas.height-height)/2
 }
 let vertical=p.warp?.gyVertical??(p.warp?.rotate==='vertical');
 const preset=(style,v)=>({...smartPresetWarp(p,style,v,vertical),gyVertical:vertical});
 const currentStyle=()=>!smartHasWarp(p)?'none':p.warp.gyStyle||p.warp.style;
 const filters=()=>p.filter?.list||[];
 function queue(){
  changed=true;
  if(!frame)frame=requestAnimationFrame(preview)
 }
 function metrics(){
  const w=p.warp,b=w?.bounds;
  const dim=(key,d)=>b?.[key]?.value??b?.[key]??d;
  const x=dim('left',0),y=dim('top',0);
  return {x,y,sx:width/(dim('right',p.width)-x),sy:height/(dim('bottom',p.height)-y)}
 }
 function mesh(){
  const w=p.warp,points=w?.customEnvelopeWarp?.meshPoints;
  if(!smartHasWarp(p)||!points?.length||w.gyStyle&&w.gyStyle!=='custom'||w.style!=='custom')return;
  const mesh=smartSurface(p);
  const cols=1+mesh.cols*(mesh.u-1),rows=1+mesh.rows*(mesh.v-1);
  if(!cols||!rows||cols*rows!==points.length||points.length>400)return;
  const m=metrics();
  handles=points.map(pt=>({x:ox+(pt.x-m.x)*m.sx,y:oy+(pt.y-m.y)*m.sy}));
  g.lineWidth=1;g.beginPath();
  handles.forEach(({x,y},i)=>{
   if(i%cols){g.moveTo(x,y);g.lineTo(handles[i-1].x,handles[i-1].y)}
   if(i>=cols){g.moveTo(x,y);g.lineTo(handles[i-cols].x,handles[i-cols].y)}
  });
  g.strokeStyle='#03191491';g.lineWidth=2.4;g.stroke();
  g.strokeStyle='#9cf7de';g.lineWidth=1;g.stroke();
  g.strokeStyle='#0a4237';g.lineWidth=1.5;
  handles.forEach(({x,y},i)=>{
   g.fillStyle=i===moving?.i?'#70e4c2':'white';
   g.beginPath();g.arc(x,y,4.5,0,Math.PI*2);g.fill();g.stroke()
  })
 }
 function preview(){
  frame=null;
  if(!root.isConnected||!modal.open)return;
  handles=[];g.clearRect(0,0,canvas.width,canvas.height);
  try{
   if(!moving)fitPreview();
   if(compare.checked)g.drawImage(source,ox,oy,width,height);
   else{
    const pad=round(Math.max(ox,oy));
    const rendered=smartPreview(source,p,width,height,pad);
    g.drawImage(rendered,ox-pad,oy-pad);
    mesh()
   }
   const notes=smartRenderNotes(p);
   hint.textContent=notes[0]||(handles.length?'拖动网格控制点调整形状。仅修改当前实例。':'源内容预览 · 仅修改当前实例，其他副本保持原样。');
   hint.className=notes.length?'soWarning':'';
  }catch(e){hint.textContent=e.message;hint.className='soWarning'}
 }
 function range(parent,key,title,value,min,max,step,write){
  const row=document.createElement('div');
  row.className='soRange';
  row.innerHTML='<label for="so-'+key+'">'+title+'</label><input type="range" aria-label="'+title+'滑杆"><input id="so-'+key+'" type="number" required>';
  const [slider,num]=row.querySelectorAll('input');
  for(const el of [slider,num]){
   Object.assign(el,{min,max,step,value});
   el.oninput=()=>{
    if(!el.checkValidity())return;
    (el===num?slider:num).value=el.value;
    write(el.valueAsNumber);queue()
   }
  }
  parent.append(row)
 }
 function warpControls(){
  const style=currentStyle(),value=p.warp?.gyValue??p.warp?.value??0;
  warpBox.innerHTML='<div class="soWarpMode"><select id="soPreset" aria-label="变形预设">'+opts(presets,style)+'</select>'+
   '<label><input type="checkbox" id="soVertical" '+(vertical?'checked':'')+'>垂直</label></div>';
  const choice=$('#soPreset'),direction=$('#soVertical');
  direction.disabled=['none','custom'].includes(style)||!Object.hasOwn(presets,style);
  direction.parentElement.hidden=direction.disabled;
  direction.onchange=()=>{
   vertical=direction.checked;p.warp=preset(style,+$('#so-bend').value);queue()
  };
  if(!choice.value||choice.value!==style)choice.add(new Option('导入的变形',style,true,true));
  choice.onchange=()=>{
   if(choice.value==='none')delete p.warp;
   else p.warp=preset(choice.value,choice.value==='custom'?0:35);
   warpControls();queue()
  };
  if(style!=='custom'&&style!=='none'&&Object.hasOwn(presets,style)){
   range(warpBox,'bend','弯曲 %',value,-100,100,1,v=>{p.warp=preset(style,v)});
   const edit=document.createElement('button');
   edit.type='button';edit.id='soGridEdit';edit.textContent='转为网格并微调';
   edit.onclick=()=>{
    const warp=p.warp.style==='custom'?p.warp:preset(style,+$('#so-bend').value);
    p.warp={...warp,gyStyle:'custom'};compare.checked=false;
    warpControls();queue()
   };
   warpBox.append(edit)
  }
 }
 function renderStack(){
  const list=filters();
  enabled.checked=!!list.length&&p.filter?.enabled!==false;
  enabled.disabled=!list.length;
  stack.replaceChildren();settings.replaceChildren();
  if(!list.length){stack.innerHTML='<small>可叠加滤镜，随时修改参数和顺序。</small>';return}
  const button=(title,art,click,disabled=false)=>{
   const btn=document.createElement('button');btn.type='button';btn.title=title;btn.setAttribute('aria-label',title);
   btn.innerHTML=icon(art,15);btn.disabled=disabled;btn.onclick=click;return btn
  };
  function shift(i,step){
   const item=list.splice(i,1)[0];active=i+step;list.splice(active,0,item);
   renderStack();queue()
  }
  for(let i=list.length-1;i>=0;i--){
   const f=list[i],row=document.createElement('div'),name=document.createElement('button');
   row.className='soItem'+(active===i?' selected':'');
   name.type='button';name.className='soName';name.textContent=Object.hasOwn(smartFilterNames,f.type)?smartFilterNames[f.type]:f.name||f.type;
   name.onclick=()=>{active=i;renderStack()};
   row.append(button(f.enabled?'隐藏滤镜':'显示滤镜',f.enabled?'Eye':'EyeOff',()=>{
    f.enabled=!f.enabled;active=i;renderStack();queue()
   }),name,button('上移','ChevronUp',()=>shift(i,1),i===list.length-1),button('下移','ChevronDown',()=>shift(i,-1),!i),
   button('删除滤镜','Trash2',()=>{
    list.splice(i,1);if(!list.length)delete p.filter;
    active=Math.min(i,list.length-1);renderStack();queue()
   }));
   stack.append(row)
  }
  const f=list[active];if(!f)return;
  const row=document.createElement('div'),blend=document.createElement('select');
  row.className='soRange';
  row.innerHTML='<label for="soBlend">混合模式</label>';
  blend.id='soBlend';
  for(const [key,name] of Object.entries(modes))
   blend.add(new Option(name,key==='source-over'?'normal':key.replaceAll('-',' ')));
  blend.value=f.blendMode||'normal';
  if(!blend.value)blend.add(new Option(f.blendMode,f.blendMode,true,true));
  blend.onchange=()=>{f.blendMode=blend.value;queue()};
  row.append(blend);settings.append(row);
  range(settings,'opacity','不透明度 %',round((f.opacity??1)*100),0,100,1,n=>f.opacity=n/100);
  const specs={radius:['半径 px',.1,250,.1],distance:['距离 px',1,500,1],angle:['角度 °',-180,180,1],
   amount:['数量 %',0,500,1],threshold:['阈值',0,255,1],cellSize:['单元 px',2,200,1]};
  for(const [key,fallback] of Object.entries(options[f.type]||{})){
   const spec=specs[key].slice(),v=f.filter?.[key],ratio=key==='amount'?100:1;
   if(key==='radius'&&f.type==='box blur'){spec[1]=1;spec[3]=1}
   const value=+(((v?.value??v??fallback)*ratio).toFixed(3));
   spec[1]=Math.min(spec[1],value);spec[2]=Math.max(spec[2],value);
   range(settings,key,spec[0],value,...spec.slice(1),n=>{
    if(typeof v==='object'&&v)v.value=n/ratio;
    else (f.filter??={})[key]=n/ratio
   })
  }
 }
 $('#soAdd').onclick=()=>{
  const type=filterChoice.value;
  p.filter??={enabled:true,validAtPosition:true,maskEnabled:false,maskLinked:false,maskExtendWithWhite:true,list:[]};
  p.filter.enabled=true;
  p.filter.list.push(smartFilterItem(type,options[type]));
  active=p.filter.list.length-1;renderStack();stack.scrollTop=0;queue()
 };
 enabled.onchange=()=>{p.filter.enabled=enabled.checked;queue()};
 compare.onchange=preview;
 $('#soReset').onclick=()=>{
  p=structuredClone(original);active=filters().length-1;
  vertical=p.warp?.gyVertical??(p.warp?.rotate==='vertical');
  compare.checked=false;changed=false;warpControls();renderStack();preview()
 };
 function point(e){
  const r=canvas.getBoundingClientRect();
  return {x:(e.clientX-r.x)*canvas.width/r.width,y:(e.clientY-r.y)*canvas.height/r.height}
 }
 function hit(pt){return handles.findIndex(h=>Math.hypot(pt.x-h.x,pt.y-h.y)<10)}
 canvas.onpointerdown=e=>{
  if(e.button||moving)return;
  const start=point(e),i=hit(start);if(i<0)return;
  e.preventDefault();canvas.setPointerCapture(e.pointerId);
  const item=p.warp.customEnvelopeWarp.meshPoints[i];
  moving={i,start,item,x:item.x,y:item.y,metrics:metrics(),pointer:e.pointerId}
 };
 canvas.onpointermove=e=>{
  const pt=point(e);
  if(!moving){canvas.style.cursor=hit(pt)<0?'default':'grab';return}
  if(e.pointerId!==moving.pointer)return;
  canvas.style.cursor='grabbing';
  const {item,x,y,start,metrics:m}=moving;
  item.x=x+(clamp(pt.x,6,canvas.width-6)-start.x)/m.sx;
  item.y=y+(clamp(pt.y,6,canvas.height-6)-start.y)/m.sy;
  queue()
 };
 canvas.onlostpointercapture=()=>{moving=null;canvas.style.cursor='default';preview()};
 modal.addEventListener('close',()=>{cancelAnimationFrame(frame);moving=null},{once:true});
 warpControls();renderStack();preview();return true
}
