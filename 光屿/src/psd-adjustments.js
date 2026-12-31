// Adjust the pixels below a native PSD layer. Descriptors are shared with
// undo snapshots, so parameter edits replace the descriptor and edited branch.
const psdAdjustmentNames=new Map([
  ['brightness/contrast','亮度/对比度'],['levels','色阶'],['curves','曲线'],['exposure','曝光度'],
  ['vibrance','自然饱和度'],['hue/saturation','色相/饱和度'],['color balance','色彩平衡'],
  ['black & white','黑白'],['channel mixer','通道混合器'],['invert','反相'],
  ['threshold','阈值'],['posterize','色调分离']
]);
function psdAdjustmentNote(a) {
  if(!a)return '';
  const label=psdAdjustmentNames.get(a.type);
  if(!label)return '暂不显示此调整（'+a.type+'），保留原参数供 PSD 回写';
  if(a.type==='black & white'&&a.useTint&&a.tintColor&&!psdShapeRGB(a.tintColor))
    return '非 RGB 着色仅保留原参数，预览使用灰度';
  if(['black & white','exposure','brightness/contrast','color balance','hue/saturation','vibrance'].includes(a.type))
    return label+'为近似预览，PSD 保留可编辑参数';
  return '';
}
const psdByte=x=>clamp(round(x),0,255);
const psdIdentityCurve=()=>[{input:0,output:0},{input:255,output:255}];
function psdCurvePoints(a,ch){
  const points=new Map(),source=a.channels?.[ch];
  for(const p of Array.isArray(source)?source:[]){
    if(Number.isFinite(p?.input)&&Number.isFinite(p?.output))points.set(psdByte(p.input),psdByte(p.output));
  }
  return points.size>=2?[...points].sort((p,q)=>p[0]-q[0]).map(([input,output])=>({input,output})):psdIdentityCurve();
}
function psdCurveTable(a,ch){
  if(a.values?.[ch]?.length===256)return Uint8ClampedArray.from(a.values[ch]);
  // A natural cubic spline goes through all anchors and matches the slope
  // at joins. Solve for second derivatives once, then sample the 8-bit LUT.
  const points=psdCurvePoints(a,ch),n=points.length;
  const k=new Float64Array(n),u=new Float64Array(n);
  for(let i=1;i<n-1;i++){
    const p=points[i-1],q=points[i],r=points[i+1];
    const dx=q.input-p.input,dy=r.input-q.input,den=2*(dx+dy)+dx*k[i-1];
    k[i]=-dy/den;
    u[i]=(6*((r.output-q.output)/dy-(q.output-p.output)/dx)-dx*u[i-1])/den;
  }
  for(let i=n-2;i>=0;i--)k[i]=u[i]+k[i]*k[i+1];
  const table=new Uint8ClampedArray(256);
  table.fill(points[0].output,0,points[0].input);
  for(let i=1;i<n;i++){
    const p=points[i-1],q=points[i],w=q.input-p.input;
    for(let x=p.input;x<q.input;x++){
      const t=(x-p.input)/w,s=1-t;
      table[x]=round(s*p.output+t*q.output+((s*s*s-s)*k[i-1]+(t*t*t-t)*k[i])*w*w/6);
    }
  }
  table.fill(points[n-1].output,points[n-1].input);
  return table;
}
function psdBlackAndWhite(a){
  const r=a.reds??40,g=a.greens??40,b=a.blues??20,y=a.yellows??60,m=a.magentas??80,c=a.cyans??60;
  // Offset the tint to match each target luminance. Reduce chroma at the
  // gamut limits so black and white stay neutral instead of clipping.
  const tint=a.useTint&&psdShapeRGB(a.tintColor||{r:225,g:211,b:179});
  let colors;
  if(tint){
    const lum=.3*tint[0]+.59*tint[1]+.11*tint[2],lo=lum-Math.min(...tint),hi=Math.max(...tint)-lum;
    colors=tint.map(v=>Uint8ClampedArray.from({length:256},(_,i)=>
      i+(v-lum)*Math.min(1,lo?i/lo:1,hi?(255-i)/hi:1)));
  }
  return (d,i)=>{
    const R=d[i],G=d[i+1],B=d[i+2];
    const low=Math.min(R,G,B),high=Math.max(R,G,B),mid=R+G+B-high-low;
    const primary=high===R?r:high===G?g:b,secondary=low===R?c:low===G?m:y;
    const v=psdByte(low+((high-mid)*primary+(mid-low)*secondary)/100);
    if(colors){d[i]=colors[0][v];d[i+1]=colors[1][v];d[i+2]=colors[2][v]}
    else d[i]=d[i+1]=d[i+2]=v;
  };
}
const psdHueKeys=['reds','yellows','greens','cyans','blues','magentas'];
function psdHueMap(a){
  // Accumulate independently feathered ranges. Hue endpoints in the PSD
  // can straddle zero (reds normally use 315,345,15,45 degrees).
  const master=a.colorize?a.colorization:a.master;
  const samples=1440;
  const hue=new Float32Array(samples).fill(master?.hue??0);
  const sat=new Float32Array(samples).fill((master?.saturation??(a.colorize?25:0))/100);
  const light=new Float32Array(samples).fill((master?.lightness??0)/100);
  if(!a.colorize)psdHueKeys.forEach((key,i)=>{
    const range=a[key];if(!range)return;
    const start=range.a??60*i-45;
    const angle=v=>((v-start)%360+360)%360;
    const b=angle(range.b??60*i-15),c=angle(range.c??60*i+15),d=angle(range.d??60*i+45);
    for(let h=0;h<samples;h++){
      const t=angle(h*360/samples);
      const w=t<b?t/b:t<=c?1:t<d?(d-t)/(d-c):0;
      hue[h]+=w*(range.hue||0);sat[h]+=w*(range.saturation||0)/100;light[h]+=w*(range.lightness||0)/100;
    }
  });
  // The factor is the relative position of a channel in one RGB hue sector.
  const wave=h=>clamp(Math.abs(h-3)-1,0,1);
  function sample(v,offset){
    return offset>0?v+(255-v)*offset:v*(1+offset);
  }
  return (d,i)=>{
    const r=d[i],g=d[i+1],b=d[i+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b);
    const span=hi-lo,mid=(hi+lo)*.5,limit=Math.min(mid,255-mid);
    const h=span===0?0:60*(hi===r?(g-b)/span:hi===g?2+(b-r)/span:4+(r-g)/span);
    const index=span?round((h+360)*samples/360)%samples:0;
    const offset=!span&&!a.colorize?(master?.lightness||0)/100:light[index];
    const sector=((a.colorize?0:h)+hue[index]+720)%360/60;
    const s=sat[index];
    const chroma=2*(a.colorize?limit*s:!span?0:s>0?Math.min(limit,span*.5/Math.max(.001,1-s)):span*.5*Math.max(0,1+s));
    const start=mid-chroma*.5;
    d[i]=sample(start+chroma*wave(sector),offset);
    d[i+1]=sample(start+chroma*wave((sector+4)%6),offset);
    d[i+2]=sample(start+chroma*wave((sector+2)%6),offset);
  }
}
function psdVibranceMap(a){
  const vibrance=(a.vibrance||0)/100,saturation=(a.saturation||0)/100;
  // Saturation in a vibrance layer uses a linear-light luminance pivot,
  // unlike the HSL controls. Build transfer tables once per composite.
  const linear=saturation&&Float32Array.from({length:256},(_,i)=>{
    const x=i/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  });
  const encoded=saturation&&Uint8ClampedArray.from({length:4097},(_,i)=>{
    const x=i/4096;return 255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055);
  });
  function channel(v,pivot){
    return encoded[round(4096*clamp(v+saturation*(v-pivot),0,1))];
  }
  return (d,i)=>{
    const r=d[i],g=d[i+1],b=d[i+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b),span=hi-lo;
    if(!span)return;
    // Weight muted colors more than saturated colors. Protect warm skin
    // tones and leave a small amount of headroom in the brightest channel.
    const skin=r===hi&&g>b?Math.min(1,(g-b)*3/span,(r-g)*3/span):0;
    const k=vibrance>0?vibrance*(1-span/hi)*(1-.55*skin):vibrance*.7;
    const grey=(r+2*g+b)/4;
    const pivot=hi-(hi-grey)*(1-hi/255);
    d[i]=r+k*(r-pivot);d[i+1]=g+k*(g-pivot);d[i+2]=b+k*(b-pivot);
    if(saturation){
      const R=linear[d[i]],G=linear[d[i+1]],B=linear[d[i+2]],y=.288*R+.712*G;
      d[i]=channel(R,y);d[i+1]=channel(G,y);d[i+2]=channel(B,y);
    }
  }
}
function psdBalanceTables(a) {
  const values=key=>['cyanRed','magentaGreen','yellowBlue'].map(k=>a[key]?.[k]||0);
  const s=values('shadows'),m=values('midtones'),h=values('highlights');
  const low=Math.max(0,...s),high=Math.min(0,...h),neutral=(Math.max(0,...m)+Math.min(0,...m))/2;
  return [0,1,2].map(j=>{
    const black=a.preserveLuminosity?low-s[j]:Math.max(0,-s[j]);
    const white=255-(a.preserveLuminosity?h[j]-high:Math.max(0,h[j]));
    const power=2**(-(a.preserveLuminosity?m[j]-neutral:m[j]+(h[j]+s[j])/2)/100);
    return Uint8ClampedArray.from({length:256},(_,v)=>255*clamp((v-black)/Math.max(1,white-black),0,1)**power);
  });
}
const psdMixDefaults={red:{red:100},green:{green:100},blue:{blue:100},gray:{red:40,green:40,blue:20}};
function psdMixerMap(a){
  const matrix=(a.monochrome?['gray']:['red','green','blue']).map(key=>{
    const row=a[key]||psdMixDefaults[key];
    return (r,g,b)=>((row.red||0)*r+(row.green||0)*g+(row.blue||0)*b+Math.trunc((row.constant||0)*255/100)*100)/100;
  });
  return (d,i)=>{
    const r=d[i],g=d[i+1],b=d[i+2];
    if(a.monochrome)d[i]=d[i+1]=d[i+2]=matrix[0](r,g,b);
    else for(let j=0;j<3;j++)d[i+j]=matrix[j](r,g,b);
  }
}
function psdBrightnessTable(a){
  const contrast=clamp((a.contrast||0)/100,-1,1),bright=a.brightness||0;
  const mean=a.meanValue??127;
  if(a.useLegacy)return Uint8ClampedArray.from({length:256},(_,v)=>
    (v+bright-mean)*(contrast>=0?1/Math.max(.001,1-contrast):1+contrast)+mean);
  // Modern brightness preserves the end points. Use a linear gain below
  // mid-gray with a soft shoulder, and its inverse for negative values.
  const gain=2**(Math.abs(bright)/110),join=.5/gain,power=2*gain-1;
  const curve=psdCurveTable({channels:[[
    {input:0,output:0},{input:64,output:64-24*contrast},{input:128,output:128},
    {input:192,output:192+24*contrast},{input:255,output:255}
  ]]},0);
  return Uint8ClampedArray.from({length:256},(_,v)=>{
    const x=v/255;
    const t=bright>=0?(x<=join?x*gain:1-.5*((1-x)/(1-join))**power)
      :(x<=.5?x/gain:1-(1-join)*(2*(1-x))**(1/power));
    return curve[psdByte(t*255)]
  });
}
function psdAdjustmentMap(a) {
  if(a.type==='black & white')return psdBlackAndWhite(a);
  if(a.type==='hue/saturation')return psdHueMap(a);
  if(a.type==='vibrance')return psdVibranceMap(a);
  if(a.type==='channel mixer')return psdMixerMap(a);
  if(a.type==='threshold'){
    const level=a.level??128;
    return (d,i)=>{d[i]=d[i+1]=d[i+2]=round((30*d[i]+59*d[i+1]+11*d[i+2])/100)>=level?255:0};
  }
  function sampleLevels(n,v) {
    const p=a.channels?.[n];
    if(!p)return v;
    const low=p.shadowInput??0,high=p.highlightInput??255;
    const t=clamp((v-low)/Math.max(1,high-low),0,1)**(1/Math.max(.01,p.midtoneInput??1));
    return (p.shadowOutput??0)*(1-t)+(p.highlightOutput??255)*t;
  }
  let tables;
  if(a.type==='curves'){
    const rgb=psdCurveTable(a,0);
    tables=[1,2,3].map(ch=>psdCurveTable(a,ch).map(v=>rgb[v]));
  }else if(a.type==='color balance')tables=psdBalanceTables(a);
  else if(a.type==='brightness/contrast'){
    const lut=psdBrightnessTable(a);tables=[lut,lut,lut]
  }else{
    function value(ch,v) {
      switch(a.type){
        case 'invert':return 255-v;
        case 'posterize':{
          const n=clamp(a.levels??4,2,255);
          return Math.floor(Math.floor(v*n/256)*255/(n-1));
        }
        case 'levels':return sampleLevels(0,sampleLevels(ch,v));
        case 'exposure':{
          const linear=(v/255)**2.2*2**(a.exposure||0)+(a.offset||0);
          return 255*clamp(linear,0,1)**(1/(2.2*Math.max(.01,a.gamma??1)));
        }
        default:return v;
      }
    }
    tables=[1,2,3].map(ch=>Uint8ClampedArray.from({length:256},(_,v)=>value(ch,v)));
  }
  return (d,i)=>{d[i]=tables[0][d[i]];d[i+1]=tables[1][d[i+1]];d[i+2]=tables[2][d[i+2]]};
}
function paintPsdAdjustment(g,l) {
  if(!psdAdjustmentNames.has(l.psdAdjustment.type))return;
  const apply=psdAdjustmentMap(l.psdAdjustment);
  const {width:w,height:h}=g.canvas,opacity=l.alpha/100;
  const strip=Math.min(h,Math.max(1,Math.floor(262144/w)));
  const mask=!l.maskDisabled&&effectiveMask(l);
  const s=l.psdSpecial;
  const vector=s?.vectorMask&&!s.vectorMask.disable&&psdPathMask(s,l.src.width,l.src.height);
  const mg=(mask||vector)&&ctx(cn(w,strip));
  // In clipping runs g maps board space into the base layer's coordinates.
  const matrix=mg&&g.getTransform().multiply(fromLocal(l));
  const blend=l.mode!=='source-over'&&ctx(cn(w,strip));
  const top=blend&&ctx(cn(w,strip));
  try{
    for(let y=0;y<h;y+=strip){
      const height=Math.min(strip,h-y);
      const image=g.getImageData(0,y,w,height),d=image.data;
      let alpha;
      if(mg){
        mg.resetTransform();mg.clearRect(0,0,w,strip);
        mg.setTransform(matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f-y);
        mg.globalCompositeOperation='source-over';mg.drawImage(mask||vector,0,0);
        if(mask&&vector){mg.globalCompositeOperation='destination-in';mg.drawImage(vector,0,0)}
        alpha=mg.getImageData(0,0,w,height).data;
      }
      // Canvas blend operations modify alpha. Blend on opaque scratch
      // buffers, then restore the silhouette and mix by the mask strength.
      if(blend){
        const copy=new ImageData(new Uint8ClampedArray(d),w,height),rgb=copy.data;
        for(let i=3;i<rgb.length;i+=4)rgb[i]=255;
        blend.putImageData(copy,0,0);
        for(let i=0;i<rgb.length;i+=4)apply(rgb,i);
        top.putImageData(copy,0,0);
        blend.globalCompositeOperation=l.mode;blend.drawImage(top.canvas,0,0);
        const out=blend.getImageData(0,0,w,height).data;
        for(let i=0;i<d.length;i+=4){
          const t=alpha?opacity*alpha[i+3]/255:opacity;
          for(let j=i;j<i+3;j++)d[j]+=t*(out[j]-d[j]);
        }
      }else{
        for(let i=0;i<d.length;i+=4){
          if(!d[i+3])continue;
          const t=alpha?opacity*alpha[i+3]/255:opacity;
          if(!t)continue;
          const r=d[i],green=d[i+1],b=d[i+2];
          apply(d,i);
          if(t!==1){
            d[i]=r+t*(d[i]-r);d[i+1]=green+t*(d[i+1]-green);d[i+2]=b+t*(d[i+2]-b);
          }
        }
      }
      g.putImageData(image,0,y);
    }
  }finally{
    for(const c of [mg?.canvas,blend?.canvas,top?.canvas,vector])if(c)c.width=0;
  }
}
function psdAdjustmentDefaults(type){
  switch(type){
    case 'curves':return {type,channels:[psdIdentityCurve()]};
    case 'levels':return {type,channels:[{}]};
    case 'color balance':return {type,preserveLuminosity:true};
    case 'posterize':return {type,levels:4};
    case 'threshold':return {type,level:128};
    case 'exposure':return {type,exposure:0,offset:0,gamma:1};
    case 'hue/saturation':return {type,master:{hue:0,saturation:0,lightness:0},colorization:{hue:0,saturation:25,lightness:0}};
    case 'black & white':return {type,reds:40,yellows:60,greens:40,cyans:60,blues:20,magentas:80};
    case 'vibrance':return {type,vibrance:0,saturation:0};
    case 'brightness/contrast':return {type,brightness:0,contrast:0,useLegacy:false};
    default:return {type};
  }
}
function newPsdAdjustment(){
  if(!roomForLayers(1))return toast('项目最多保存 500 个图层');
  if(selectionIds)return toast('请先选择单个图层');
  if(doc.psdArtboard?.hidden||cur().groups?.some(f=>f.lock||!f.visible))return toast('请先显示画板并显示、解锁图层组');
  if(!finishInline(true)||penDrawing()&&!penFinish(false))return;
  dialog('新建调整图层',select('调整类型','adjustment',Object.fromEntries(psdAdjustmentNames),'curves')+
    '<small>在所选图层上方添加，原图保留。可在「调整」面板修改参数。</small>',({adjustment:type})=>{
    if(!psdAdjustmentNames.has(type))return;
    const name=psdAdjustmentNames.get(type);
    setTool('move');tab='adjust';
    // Do not detach an existing clipping stack by inserting in the middle.
    let i=doc.layers.indexOf(cur());
    const folder=cur().groups?.at(-1);
    while(doc.layers[i+1]?.psdClipping&&doc.layers[i+1].groups?.at(-1)===folder)i++;
    id=doc.layers[i].id;
    const next=layer(cn(1,1),name,0,0,{psdAdjustment:psdAdjustmentDefaults(type),groups:cur().groups});
    revealLayer(next);insert(next,'添加调整图层 · '+name)
  },'添加');
}
function resetPsdAdjustment(l){
  if(!writable(l,true))return;
  const type=l.psdAdjustment.type;
  if(!psdAdjustmentNames.has(type))return toast('已保留原始参数，暂不支持重置');
  if(type==='invert')return toast('反相没有额外参数，可调整图层不透明度');
  l.psdAdjustment=psdAdjustmentDefaults(type);
  commit('重置调整 · '+psdAdjustmentNames.get(type))
}
function psdCurvePanel(pane,l,ch,locked){
  const pencil=!!l.psdAdjustment.values;
  pane.insertAdjacentHTML('beforeend',
    '<canvas class="nativeCurve" width="520" height="336" tabindex="0" aria-label="曲线图"></canvas>'+
    '<div class="curveValues"><label>输入<input type="number" id="curve-input" min="0" max="255"></label>'+
    '<label>输出<input type="number" id="curve-output" min="0" max="255"></label>'+
    (pencil?'':'<button id="curve-delete" title="删除选中控制点" type="button">'+icon('Trash2',15)+'</button>')+'</div>'+
    '<small>'+(pencil?'手绘曲线 · 在图中拖动可修改查找表。':'单击加点，拖动调节。选中内部点后按删除键移除。')+'</small>');
  const canvas=pane.querySelector('canvas'),g=ctx(canvas),input=pane.querySelector('#curve-input');
  const output=pane.querySelector('#curve-output'),remove=pane.querySelector('#curve-delete');
  const margin=14,w=canvas.width-2*margin,h=canvas.height-2*margin;
  const xPos=v=>margin+v*w/255,yPos=v=>canvas.height-margin-v*h/255;
  const color=['#ebeff5','#ff7777','#70e4a2','#70aaff'][ch];
  let pts=psdCurvePoints(l.psdAdjustment,ch),at=pencil?128:Math.floor(pts.length/2);
  let table=Array.from(psdCurveTable(l.psdAdjustment,ch)),stroke;
  function plot(){
    g.clearRect(0,0,canvas.width,canvas.height);
    g.lineWidth=2;g.strokeStyle='#353b44';g.beginPath();
    for(let i=0;i<=4;i++){
      const x=margin+i*w/4,y=margin+i*h/4;
      g.moveTo(x,margin);g.lineTo(x,margin+h);
      g.moveTo(margin,y);g.lineTo(margin+w,y);
    }
    g.stroke();g.strokeStyle='#5a6169';g.beginPath();
    g.moveTo(xPos(0),yPos(0));g.lineTo(xPos(255),yPos(255));g.stroke();
    g.beginPath();g.strokeStyle=color;g.lineWidth=3;
    for(let j=0;j<256;j++)g.lineTo(xPos(j),yPos(table[j]));
    g.stroke();
    const dots=pencil?[{input:at,output:table[at]}]:pts;
    dots.forEach((q,i)=>{
      const active=pencil||i===at;
      g.beginPath();g.arc(xPos(q.input),yPos(q.output),active?9:7,0,Math.PI*2);
      g.fillStyle=active?'#70e4c2':'#15191f';g.fill();g.strokeStyle=active?'#13171c':color;g.stroke()
    });
    if(document.activeElement!==input)input.value=pencil?at:pts[at].input;
    if(document.activeElement!==output)output.value=pencil?table[at]:pts[at].output;
    if(remove)remove.disabled=locked||!at||at===pts.length-1;
  }
  plot();
  if(locked){input.disabled=output.disabled=true;canvas.tabIndex=-1;return}
  function write(final){
    const a=l.psdAdjustment,key=pencil?'values':'channels';
    const channels=[...(a[key]||[])];
    channels[ch]=pencil?table.slice():pts;
    l.psdAdjustment={...a,[key]:channels};
    if(!pencil)table=psdCurveTable(l.psdAdjustment,ch);
    pending=true;compare=false;draw();plot();
    if(final)commit('修改曲线',false);
  }
  function point(x,y,final=false){
    if(pencil){
      const length=Math.abs(at-x),step=Math.sign(x-at),start=table[at];
      for(let i=1;i<length;i++)table[at+i*step]=round(start+(y-start)*i/length);
      at=x;table[x]=y;
    }else{
      x=clamp(x,at?pts[at-1].input+1:0,at<pts.length-1?pts[at+1].input-1:255);
      if(pts[at].input===x&&pts[at].output===y){plot();return}
      pts=pts.map((p,i)=>i===at?{input:x,output:y}:p)
    }
    write(final)
  }
  function coords(e){
    const box=canvas.getBoundingClientRect();
    const x=(e.clientX-box.left)*canvas.width/box.width,y=(e.clientY-box.top)*canvas.height/box.height;
    return {x:psdByte((x-margin)*255/w),y:psdByte((h+margin-y)*255/h)}
  }
  canvas.onpointerdown=e=>{
    if(e.button||stroke||busy||drag||cur()!==l||!writable(l,true))return;
    e.preventDefault();canvas.focus({preventScroll:true});
    const {x,y}=coords(e);
    let hit=pts.findIndex(p=>Math.hypot(p.input-x,(p.output-y)*h/w)<8);
    if(hit<0)hit=pts.findIndex(p=>p.input===x);
    if(!pencil&&hit<0&&pts.length>=16)return toast('每个通道最多可设置 16 个曲线控制点');
    stroke={pointer:e.pointerId,before:l.psdAdjustment,at};
    canvas.setPointerCapture(e.pointerId);
    if(pencil){at=x;point(x,y)}
    else if(hit<0){
      pts=[...pts,{input:x,output:y}].sort((p,q)=>p.input-q.input);
      at=pts.findIndex(p=>p.input===x);write(false)
    }else{at=hit;plot()}
  };
  canvas.onpointermove=e=>{
    if(!stroke||e.pointerId!==stroke.pointer||cur()!==l)return;
    const {x,y}=coords(e);point(x,y);
  };
  function end(cancel){
    if(!stroke)return;
    const {before,at:previous}=stroke;stroke=null;
    if(cur()!==l||!pane.isConnected||before===l.psdAdjustment)return;
    if(cancel){
      at=previous;l.psdAdjustment=before;pts=psdCurvePoints(before,ch);
      table=Array.from(psdCurveTable(before,ch));pending=false;draw();plot();
    }else commit('修改曲线',false)
  }
  canvas.onpointerup=canvas.onlostpointercapture=()=>end(false);
  canvas.onpointercancel=()=>end(true);
  if(remove)remove.onclick=()=>{
    if(cur()!==l||stroke||!at||at===pts.length-1||!writable(l,true))return;
    pts=pts.filter((_,i)=>i!==at);at--;write(true)
  };
  canvas.onkeydown=e=>{
    if(e.key==='Escape')end(true);
    else if(e.key==='Delete'||e.key==='Backspace')remove?.click();
    else if(!e.key.startsWith('Arrow'))return;
    else if(!stroke){
      const step=e.shiftKey?10:1;
      point(psdByte(+input.value+(e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0)),
        psdByte(+output.value+(e.key==='ArrowDown'?-step:e.key==='ArrowUp'?step:0)),true)
    }
    e.stopPropagation();e.preventDefault()
  };
  input.onchange=output.onchange=e=>{
    if(!Number.isFinite(e.target.valueAsNumber)||cur()!==l||!writable(l,true)){e.target.blur();plot();return}
    if(pencil&&e.target===input){at=psdByte(+input.value);plot()}
    else point(psdByte(+input.value),psdByte(+output.value),true);
    input.value=pencil?at:pts[at].input;output.value=pencil?table[at]:pts[at].output;
  }
}
function psdAdjustmentPanel(p,l,channel=0) {
  const a=l.psdAdjustment,type=a.type,title=psdAdjustmentNames.get(type)||type;
  if(!psdAdjustmentNames.has(type)){
    p.innerHTML='<div class="psdAdjustment"><b>'+esc(title)+' · 调整图层</b><small>'+esc(psdAdjustmentNote(a))+'</small></div>';
    return
  }
  const levels=type==='levels',mono=type==='channel mixer'&&a.monochrome;
  const tint=type==='black & white',hue=type==='hue/saturation';
  const choices={
    levels:['RGB','红','绿','蓝'],curves:['RGB','红','绿','蓝'],
    'hue/saturation':!a.colorize&&['全图','红色','黄色','绿色','青色','蓝色','洋红'],
    'color balance':['中间调','阴影','高光'],
    'channel mixer':!mono&&['红色','绿色','蓝色']
  }[type];
  const branch={
    'hue/saturation':a.colorize?'colorization':['master',...psdHueKeys][channel],
    'color balance':['midtones','shadows','highlights'][channel],
    'channel mixer':mono?'gray':['red','green','blue'][channel]
  }[type];
  const defaults=type==='channel mixer'?psdMixDefaults[branch]:{};
  const controls=new Map([
    ['levels',[
      ['shadowInput','输入黑场',0,254,0],['midtoneInput','中间调',.01,9.99,1,.01],
      ['highlightInput','输入白场',1,255,255],['shadowOutput','输出黑场',0,255,0],
      ['highlightOutput','输出白场',0,255,255]
    ]],
    ['brightness/contrast',[['brightness','亮度',a.useLegacy?-100:-150,a.useLegacy?100:150,0],['contrast','对比度',a.useLegacy?-100:-50,100,0]]],
    ['black & white',[
      ['reds','红色',-200,300,40],['yellows','黄色',-200,300,60],
      ['greens','绿色',-200,300,40],['cyans','青色',-200,300,60],
      ['blues','蓝色',-200,300,20],['magentas','洋红',-200,300,80]
    ]],
    ['exposure',[['exposure','曝光度',-20,20,0,.01],['offset','位移',-.5,.5,0,.001],['gamma','灰度系数',.01,9.99,1,.01]]],
    ['threshold',[['level','阈值',1,255,128]]],
    ['posterize',[['levels','色阶数',2,255,4]]],
    ['hue/saturation',[['hue','色相',a.colorize?0:-180,a.colorize?360:180,0],
      ['saturation','饱和度',a.colorize?0:-100,100,a.colorize?25:0],['lightness','明度',-100,100,0]]],
    ['vibrance',[['vibrance','自然饱和度',-100,100,0],['saturation','饱和度',-100,100,0]]],
    ['color balance',[['cyanRed','青色 ↔ 红色',-100,100,0],['magentaGreen','洋红 ↔ 绿色',-100,100,0],['yellowBlue','黄色 ↔ 蓝色',-100,100,0]]],
    ['channel mixer',[['red','红色 (%)',-200,200,0],['green','绿色 (%)',-200,200,0],['blue','蓝色 (%)',-200,200,0],['constant','常数 (%)',-200,200,0]]]
  ]).get(type)||[];
  const flag={
    'color balance':['preserveLuminosity','保持明度'],'hue/saturation':['colorize','着色'],
    'black & white':['useTint','着色'],'channel mixer':['monochrome','单色']
  }[type];
  const sourceOf=desc=>levels?desc.channels?.[channel]||{}:branch?desc[branch]||defaults:desc;
  const values=sourceOf(a),locked=layerLocked(l)||!layerVisible(l)||doc.psdArtboard?.hidden;
  const info=psdAdjustmentNote(a)||'可在图层面板调整不透明度，也可用蒙版控制作用范围。';
  const items=controls.map(([key,label,min,max,defaultValue,step=1],i)=>{
    const attrs=' data-psd-control="'+i+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(values[key]??defaultValue)+'"';
    return '<div class="control"><label for="native-'+key+'">'+label+'</label>'+
      '<input type="number" id="native-'+key+'"'+attrs+'><input type="range" aria-label="'+label+'"'+attrs+'></div>';
  });
  const rgb=psdShapeRGB(a.tintColor)||[225,211,179];
  const hex='#'+rgb.map(v=>psdByte(v).toString(16).padStart(2,'0')).join('');
  p.innerHTML='<div class="psdAdjustment"><b>'+esc(title)+' · 调整图层</b>'+
    (choices?select(type==='color balance'?'色调':'通道','channels',choices,String(channel)):'')+
    (flag?'<div class="adjustFlags"><label><input type="checkbox" id="native-'+flag[0]+'" '+(a[flag[0]]?'checked':'')+'>'+flag[1]+'</label>'+
      (tint?'<input type="color" aria-label="着色颜色" id="native-tint" value="'+hex+'">':'')+'</div>':'')+
    items.join('')+'</div>';
  const pane=p.querySelector('.psdAdjustment');
  if(locked)for(const el of p.querySelectorAll('input'))el.disabled=true;
  if(choices)p.querySelector('select').onchange=e=>psdAdjustmentPanel(p,l,+e.target.value);
  if(type==='curves')psdCurvePanel(pane,l,channel,locked);
  else pane.insertAdjacentHTML('beforeend','<small>'+esc(info)+'</small>');
  if(flag)pane.querySelector('input[type=checkbox]').onchange=e=>{
    if(cur()!==l||!writable(l,true))return;
    const current=l.psdAdjustment;
    l.psdAdjustment={...current,[flag[0]]:e.target.checked};
    if(type==='channel mixer'&&e.target.checked&&current.gray?.black===100)
      l.psdAdjustment.gray={...psdMixDefaults.gray};
    commit(title+' · '+flag[1])
  };
  if(tint){
    const color=pane.querySelector('#native-tint');
    color.oninput=color.onchange=e=>{
      if(cur()!==l||!writable(l,true))return;
      const v=parseInt(color.value.slice(1),16);
      l.psdAdjustment={...l.psdAdjustment,useTint:true,tintColor:{r:v>>16,g:v>>8&255,b:v&255}};
      pane.querySelector('#native-useTint').checked=true;
      pending=true;compare=false;draw();
      if(e.type==='change')commit('黑白 · 着色颜色',false);
    }
  }
  function update(el,final){
    if(el.dataset.psdControl===undefined||cur()!==l)return;
    if(!writable(l,true)){if(final)psdAdjustmentPanel(p,l,channel);return}
    const [key,label,min,max,initial,step=1]=controls[+el.dataset.psdControl];
    const value=el.valueAsNumber;
    if(!Number.isFinite(value)&&!final)return;
    const current=l.psdAdjustment,source=sourceOf(current);
    let n=Number.isFinite(value)?clamp(+(round(value/step)*step).toFixed(4),min,max):source[key]??initial;
    if(key==='shadowInput')n=Math.min(n,(source.highlightInput??255)-1);
    if(key==='highlightInput')n=Math.max(n,(source.shadowInput??0)+1);
    for(const t of el.parentElement.querySelectorAll('input'))if(t!==el||final)t.value=n;
    if(n!==(source[key]??initial)){
      if(levels){
        const channels=[...(current.channels||[])];
        channels[channel]={...source,[key]:n};
        l.psdAdjustment={...current,channels};
      }else if(branch)l.psdAdjustment={...current,[branch]:{...source,[key]:n}};
      else l.psdAdjustment={...current,[key]:n};
      pending=true;compare=false;draw();status();
    }
    if(final&&pending)commit(title+' · '+label,false);
  }
  pane.oninput=e=>update(e.target,false);
  pane.onchange=e=>update(e.target,true);
}
