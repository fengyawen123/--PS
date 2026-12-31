// Txt2 contains a single document-wide set of frames shared by all type layers.
// Reuse it only if every original type descriptor still matches, including its
// index. Movement/scale use the independent TySh transform, not the frame.
// Never copy stale text from deleted or edited layers.
const originalTypeEngines=new WeakMap();
function isPathType(t){
 const p=t?.textPath;
 const pts=p?.bezierCurve?.controlPoints;
 return (p?.data?.type===2||!!t?.textOnPath)&&Array.isArray(pts)&&pts.length>=8&&
  pts.length<=8*4096&&pts.length%8===0&&pts.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6)&&
  pts.some((n,i)=>Math.abs(n-pts[i%2])>.0001)
}
function pathTypeWarning(t,engine){
 if(t?.orientation==='vertical')return '竖排文字将导出为像素图层，请用光屿项目保留原文字';
 if(isPathType(t)){
  if(!engine)return '路径文字在 Photoshop 中显示为像素图层，光屿可从 PSD 图层数据恢复编辑。请另存 .gy 保留排版';
 }else if(t?.textOnPath||t?.textPath?.data?.type===2)
  return '未能识别文字路径。导出将保留像素外观，请另存 .gy 保留原始文字'
}
// .gy files can also carry the original frame table. Probe that table
// independently and make sure it describes the paths currently in use.
function pathEngineMatches(engineData,types){
 try{
  const children=types.map(l=>({text:{index:l.psdText.index,text:'A'}}));
  const probe=agPsd.writePsd({width:1,height:1,engineData,children},{noBackground:true});
  const decoded=agPsd.readPsd(probe,{skipLayerImageData:true,skipCompositeImageData:true,
    skipThumbnail:true,totalMemoryLimit:64*1024*1024,throwForMissingFeatures:true});
  return types.every((l,i)=>JSON.stringify(decoded.children[i].text?.textPath)===JSON.stringify(l.psdText.textPath))
 }catch{return false}
}
function rememberPathEngine(file,boards){
 const raw=file.engineData;
 if(typeof raw!=='string'||!raw||raw.length>24*1024*1024||raw.length%4!==0)return;
 const types=boards.flatMap(b=>b.layers.filter(l=>l.text));
 if(!types.some(l=>isPathType(l.psdText)))return;
 const indices=new Set();
 for(const l of types){
  const t=l.psdText;
  if(!t||!Number.isInteger(t.index)||t.index<0||t.index>=500||indices.has(t.index)||
    t.orientation==='vertical'||pathTypeWarning(t,true))return;
  indices.add(t.index)
 }
 if(!file.children&&(!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)||!pathEngineMatches(raw,types)))return;
 const docs={engine:raw,count:types.length};
 for(const l of types)originalTypeEngines.set(l.psdText,docs)
}
function pathTypeEngine(boards){
 const types=boards.flatMap(b=>b.layers.filter(l=>l.text));
 const original=originalTypeEngines.get(types[0]?.psdText);
 if(!original||original.count!==types.length)return;
 const checked=new Set();
 for(const l of types){
  if(originalTypeEngines.get(l.psdText)!==original||checked.has(l.psdText)||
    l.text.value!==psdTextControls(l.psdText).value||
    l.levels||l.filter!=='none'||l.adj.some(Boolean))return;
  checked.add(l.psdText)
 }
 return original.engine
}

// PSD Generator metadata travels with this one rasterized layer, not with
// other documents. Ignore unrelated records and invalid data from other apps.
function readPathTypeMetadata(children,depth=0){
 if(depth>50)return;
 for(const item of children){
  if(item.children){readPathTypeMetadata(item.children,depth+1);continue}
  const raw=item.generatorSettings?.assets;
  if(item.text||typeof raw!=='string'||raw.length>2097152||!raw.startsWith('{"guangyuPathType":'))continue;
  try{
   const {guangyuPathType:t,width,height}=JSON.parse(raw);
   if(!isPathType(t)||typeof t.text!=='string'||t.text.length>16384||
      width!==item.right-item.left||height!==item.bottom-item.top||
      !Array.isArray(t.transform)||t.transform.length!==6||!t.transform.every(Number.isFinite)||
      [t.styleRuns,t.paragraphStyleRuns].some(a=>a!=null&&(!Array.isArray(a)||a.length>16384||
       a.some(r=>!r||!Number.isInteger(r.length)||r.length<0))))continue;
   psdTextControls(t);
   t.transform[4]+=item.left;t.transform[5]+=item.top;
   item.text=t;
  }catch{ /* Keep the PSD pixels when metadata cannot be read. */ }
 }
}
function storePathTypeMetadata(l,item,warnings){
 const m=fromLocal({...l,x:0,y:0}).multiply(new DOMMatrix(l.psdText.transform));
 const t={...l.psdText,index:undefined,transform:[m.a,m.b,m.c,m.d,m.e,m.f]};
 const assets=JSON.stringify({guangyuPathType:t,width:l.w,height:l.h});
 if(assets.length>2097152){warnings.add('路径文字数据过大，PSD 仅保留像素，请另存 .gy');return}
 item.generatorSettings={assets}
}

// A PSD text frame stores each cubic as four complete (x, y) pairs in
// type space. Flatten by curvature, then place glyphs by distance, not t.
const measuredTypePaths=new WeakMap();
function typePathCurve(t){
 const p=t.textPath,c=p.bezierCurve.controlPoints;
 if(measuredTypePaths.has(p))return measuredTypePaths.get(p);
 const points=[{x:c[0],y:c[1],s:0,u:0}];
 function flatten(x,y,a,b,d,e,f,g,u,span,level){
  if(points.length>65536)throw Error('路径过于复杂，请先简化锚点');
  const chord=Math.hypot(f-x,g-y);
  const polygon=Math.hypot(a-x,b-y)+Math.hypot(d-a,e-b)+Math.hypot(f-d,g-e);
  if(level<10&&(polygon-chord>.02||polygon>18)){
   const x0=(x+a)/2,y0=(y+b)/2,x1=(a+d)/2,y1=(b+e)/2,x2=(d+f)/2,y2=(e+g)/2;
   const x3=(x0+x1)/2,y3=(y0+y1)/2,x4=(x1+x2)/2,y4=(y1+y2)/2;
   const mx=(x3+x4)/2,my=(y3+y4)/2;
   flatten(x,y,x0,y0,x3,y3,mx,my,u,span/2,level+1);
   flatten(mx,my,x4,y4,x2,y2,f,g,u+span/2,span/2,level+1)
  }else if(chord>1e-7)points.push({x:f,y:g,s:points.at(-1).s+chord,u:u+span})
 }
 for(let i=0;i<c.length;i+=8)flatten(...c.slice(i,i+8),i/8,1,0);
 const length=points.at(-1).s;
 if(length<1e-4)throw Error('文字路径太短，请重新选择路径');
 const closed=Math.hypot(c[0]-c.at(-2),c[1]-c.at(-1))<.001;
 function sample(value,k){
  let lo=0,hi=points.length-1;
  while(lo+1<hi){
   const mid=(lo+hi)>>1;
   if(value>points[mid][k])lo=mid;else hi=mid
  }
  const a=points[lo],b=points[hi],r=(value-a[k])/(b[k]-a[k]);
  return {x:a.x+(b.x-a.x)*r,y:a.y+(b.y-a.y)*r,s:a.s+(b.s-a.s)*r}
 }
 function at(s){
  if(closed)s=((s%length)+length)%length;
  return sample(s,'s')
 }
 const range=p.data?.textRange;
 const distance=n=>sample(clamp(n,0,c.length/8),'u').s;
 let start=Number.isFinite(range?.[0])&&range[0]>=0?distance(range[0]):0;
 let end=Number.isFinite(range?.[1])&&range[1]>0?distance(range[1]):length;
 if(closed&&end<=start)end+=length;
 if(end<=start){start=0;end=length}
 const curve={length,closed,at,start,end};
 measuredTypePaths.set(p,curve);
 return curve
}
function measurePathType(t){
 const curve=typePathCurve(t),lines=measurePointText(t);
 const direction=(t.pathReverse??!!t.textPath.data?.pathData?.reversed)?-1:1;
 const g=ctx(cn(1,1)),segmenter=Intl.Segmenter&&new Intl.Segmenter();
 const adjustment=Number.isFinite(t.pathOffset)?clamp(t.pathOffset,-100,100)*curve.length/100:0;
 const span=t.pathFull?curve.length:curve.end-curve.start;
 const origin=direction>0?(t.pathFull?0:curve.start):(t.pathFull?curve.length:curve.end);
 let overflow=false;
 for(const line of lines){
  const glyphs=[];
  let length=0;
  for(const r of line.runs){
   g.font=r.font;
   const values=segmenter?segmenter.segment(r.value):Array.from(r.value,v=>({segment:v}));
   let offset=r.start;
   for(const {segment:value} of values){
    const m=g.measureText(value),advance=(m.width+r.spacing)*r.sx;
    glyphs.push({...r,value,m,spacing:0,advance,start:offset,end:offset+value.length});
    length+=advance;offset+=value.length
   }
  }
  const tail=glyphs.at(-1);
  if(tail)length-=tail.advance-tail.m.width*tail.sx;
  let pen=line.align*(span-length)+adjustment;
  for(const r of glyphs){
    const half=r.m.width*r.sx/2;
    const center=pen+half;
    const s=origin+direction*center;
    const p=curve.at(s),a=curve.at(s-direction*Math.max(half,.5)),b=curve.at(s+direction*Math.max(half,.5));
    const angle=Math.atan2(b.y-a.y,b.x-a.x),cos=Math.cos(angle),sin=Math.sin(angle);
    const wraps=curve.closed&&Math.abs(span-curve.length)<.001;
    const distance=wraps?center-adjustment:center;
    const clipped=distance<0||distance>span;
    if(clipped)overflow=true;
    Object.assign(r,{x:p.x-cos*half-sin*r.y,y:p.y-sin*half+cos*r.y,angle,clipped});
    pen+=r.advance
  }
  line.runs=glyphs
 }
 lines.overflow=overflow;
 return lines
}
function pathTypeControls(t){
 return '<div class="typeAlong"><label title="沿路径移动，占总长度百分比">偏移 <input id="typePathOffset" type="number" min="-100" max="100" step="any" required value="'+(Number.isFinite(t.pathOffset)?t.pathOffset:0)+'">%</label>'+
   '<label title="调换路径的起点和终点"><input type="checkbox" id="typePathReverse" '+((t.pathReverse??t.textPath.data?.pathData?.reversed)?'checked':'')+'>反向</label>'+
   (t.textPath.data?.textRange?'<label title="使用整条路径，忽略原稿设置的起止范围"><input type="checkbox" id="typePathFull" '+(t.pathFull?'checked':'')+'>完整路径</label>':'')+'</div>'
}
function startPathType(){
 if(busy||drag||modal.open||inlineEdit)return;
 if(penDrawing()&&!penFinish(false))return;
 if(selectionIds)return toast('请先选择单个路径、形状或文字图层');
 const selected=cur();
 if(isPathType(selected.psdText))return startInline(selected);
 if(!roomForLayers(1))return toast('已达到图层数量上限');
 const paths=doc.layers.filter(l=>l.vector?.points?.length>1);
 if(!paths.length)return toast('请用钢笔或形状工具绘制路径，再选择「沿路径排字」');
 const source=selected.text?selected:null;
 const initial=paths.includes(selected)?selected:paths.at(-1);
 const options=Object.fromEntries(paths.map(l=>[l.id,esc(l.name)]));
 const size=source?.text.size||clamp(round(doc.w/24),12,180);
 const html=select('文字路径','path',options,initial.id)+
  '<textarea name="value" required maxlength="16384" aria-label="路径文字内容">'+esc(source?.text.value||'路径文字')+'</textarea>'+
  input('字号 (px)','size',size,'number','min="1" max="3000" step="any"')+
  input('颜色','color',source?.text.color||fore,'color')+
  select('对齐','align',{left:'起点',center:'居中',right:'终点'},'center')+
  input('沿路径偏移 (%)','offset',0,'number','min="-100" max="100" step="any"')+
  '<label>反向排列<input name="reverse" type="checkbox"></label>'+
  '<small>使用所选路径的副本创建文字层，保留原图层。双击新文字可继续修改内容和偏移。</small>';
 dialog('沿路径排字',html,v=>{
  if(!v.value.trim())throw Error('请输入非空文字');
  const path=paths.find(l=>l.id===+v.path),points=path.vector.points;
  const matrix=fromLocal(path);
  const controls=[];
  function add(x,y){
   const p=matrix.transformPoint({x,y});controls.push(p.x,p.y)
  }
  for(let i=0;i<points.length-(path.vector.closed?0:1);i++){
   const a=points[i],b=points[(i+1)%points.length];
   add(a.x,a.y);add(a.ox,a.oy);add(b.ix,b.iy);add(b.x,b.y)
  }
  const text={font:'PingFang SC',spacing:0,bold:false,...source?.text,value:v.value,size:+v.size,color:v.color};
  let style=initialTypeData({text},true);
  // Reflow a copy. Preserve character runs and decorations when the source
  // is mixed type, normalizing its type-space scale to board pixels.
  if(editablePointType(source?.psdText)){
   const initial=source.psdText;
   const [a,b,c,d]=initial.transform;
   const sx=Math.hypot(a,b)||1,sy=Math.hypot(c,d)||1;
   const scale=s=>({...s,fontSize:(s.fontSize||12)*sy,
    horizontalScale:(s.horizontalScale||1)*sx/sy,
    baselineShift:(s.baselineShift||0)*sy,leading:(s.leading||0)*sy});
   const mapped=psdTextRanges(initial,text.value);
   style.style=scale(initial.style||{});
   style.styleRuns=mapped.styleRuns?.map(r=>({...r,style:scale({...initial.style,...r.style})}));
   if(text.size!==source.text.size)style=formatTypeRange(style,'typeSize',text.size,0,0);
   if(text.color!==source.text.color)style=formatTypeRange(style,'typeColor',text.color,0,0)
  }
  const t={...style,transform:[1,0,0,1,0,0],paragraphStyle:{justification:v.align,autoLeading:1.3},
   textPath:{data:{type:2},bezierCurve:{controlPoints:controls}},pathOffset:+v.offset,pathReverse:!!v.reverse};
  if(!isPathType(t))throw Error('路径无效或超过 4096 段，请简化路径');
  const {src,left,top,psdText,overflow}=psdRenderPoint(t);
  const l=layer(src,text.value.trim().slice(0,36),left,top,{text:psdTextControls(psdText),psdText});
  setTool('move');insert(l,'沿路径排字');
  if(overflow)toast('文字超出路径，双击后可减小字号或调整偏移')
 },'创建文字层')
}

function placePathSelection(s,data,matrix){
 const m=matrix.multiply(new DOMMatrix(data.transform));
 if(!Number.isFinite(m.inverse().a))return false;
 if(s.measuredData!==data){
  try{s.lines=measurePathType(data)}catch{s.pathGlyphs=null;return false}
  s.pathGlyphs=s.lines.flatMap(l=>l.runs.filter(r=>!r.clipped));
  s.measuredData=data
 }
 if(!s.pathGlyphs.length)return false;
 s.typeMatrix=m;
 s.overlay.style.transform=m.toString();
 s.field.classList.add('typeMeasured','typeAlongPath');
 if(s.lines.overflow)$('#typeNote').textContent='文字超出路径';
 const {src}=s.l;
 Object.assign(s.field.style,{width:src.width+6+'px',height:src.height+6+'px',
   font:s.pathGlyphs[0].font,transform:matrix.translate(-3,-3).toString()});
 paintTypeSelection(s);
 return true
}
function pathTypeHit(s,p){
 let result=0,score=Infinity;
 for(const r of s.pathGlyphs){
  const u=p.x-r.x,v=p.y-r.y,cos=Math.cos(r.angle),sin=Math.sin(r.angle);
  const x=u*cos+v*sin,y=-u*sin+v*cos;
  const above=(r.style.fontSize||12)*r.sy*.36;
  const distance=Math.hypot(x-r.advance/2,y+above);
  if(distance<score){score=distance;result=x<r.advance/2?r.start:r.end}
 }
 return result
}
function paintPathSelection(s,a,b,width){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('width','1');svg.setAttribute('height','1');
 function draw(d,kind){
  const p=document.createElementNS(svg.namespaceURI,'path');
  p.setAttribute('d',d);p.setAttribute('class',kind);svg.append(p)
 }
 const c=s.measuredData.textPath.bezierCurve.controlPoints;
 let d='M '+c[0]+' '+c[1];
 for(let i=0;i<c.length;i+=8)d+=' C '+c.slice(i+2,i+8).join(' ');
 draw(d,'typeCurve');
 const caret=a===b;
 const glyphs=caret?[s.pathGlyphs.find(r=>a<r.end)||s.pathGlyphs.at(-1)]:s.pathGlyphs;
 let rects='';
 for(const r of glyphs){
  if(!caret&&(a>=r.end||b<=r.start))continue;
  const cos=Math.cos(r.angle),sin=Math.sin(r.angle),h=(r.style.fontSize||12)*r.sy;
  const x=caret&&a>=r.end?r.advance:0,w=caret?width:Math.max(width,r.advance);
  const point=(u,v)=>(r.x+u*cos-v*sin)+' '+(r.y+u*sin+v*cos);
  rects+='M '+point(x,-.85*h)+' L '+point(x+w,-.85*h)+' '+point(x+w,.25*h)+' '+point(x,.25*h)+' Z '
 }
 draw(rects,caret?'typeCaret':'typeHighlight');
 s.overlay.append(svg)
}
