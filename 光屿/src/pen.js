// Draft points live in the active board. Committed paths live in layer pixels.
// Never mutate a saved point in place: history and duplicate layers share them.
const penState={draft:[],redo:[],owner:null,hover:null,anchor:null,extend:null,overlay:null};
const penDrawing=()=>tool==='pen'&&penState.owner===doc&&penState.draft.length>0;
const penHasDraft=()=>penDrawing()&&penState.draft.length>(penState.extend?.length??1);
const penKnot=({x,y})=>({x,y,ix:x,iy:y,ox:x,oy:y});
const penNear=(a,b,r=7)=>Math.hypot(a.x-b.x,a.y-b.y)*zoom<=r;
const penUsable=l=>l?.vector?.points?.length>=2&&layerVisible(l)&&!layerLocked(l)&&!doc.psdArtboard?.hidden;
const directPath=()=>pickedId===id&&penUsable(cur());
function penTransform(points,m){
 const map=(x,y)=>m.transformPoint({x,y});
 return points.map(p=>{
  const a=map(p.x,p.y),i=map(p.ix??p.x,p.iy??p.y),o=map(p.ox??p.x,p.oy??p.y);
  return {x:a.x,y:a.y,ix:i.x,iy:i.y,ox:o.x,oy:o.y}
 })
}
function penSnap(a,b,shift){
 if(!shift||!a)return b;
 const angle=round(Math.atan2(b.y-a.y,b.x-a.x)*4/Math.PI)*Math.PI/4;
 const length=Math.hypot(b.x-a.x,b.y-a.y);
 return {x:a.x+Math.cos(angle)*length,y:a.y+Math.sin(angle)*length}
}
function penCancel(){
 const wasDrawing=!!penState.owner;
 Object.assign(penState,{draft:[],redo:[],owner:null,hover:null,anchor:null,extend:null});
 if(penState.overlay)penState.overlay.hidden=true;
 if(wasDrawing)syncWindow()
}
function penRefresh(){
 penState.hover=null;penLayout();params();syncWindow()
}
function penFinish(closed){
 if(!penDrawing())return true;
 if(penState.draft.length<2){penCancel();params();return true}
 const {draft,extend}=penState;
 penCancel();
 try{
  if(extend){
   if(!closed&&draft.length===extend.length){params();return true}
   if(extend.layer===cur()&&writable()&&penEdit(cur(),penTransform(draft,fromLocal(cur()).inverse()),closed,'继续绘制路径'))return true
  }else if(createVectorPath(draft,closed))return true
 }catch(error){toast(error.message)}
 Object.assign(penState,{owner:doc,draft,extend});penRefresh();return false
}
function penUndo(redo=false){
 const s=penState,from=redo?s.redo:s.draft,to=redo?s.draft:s.redo;
 if(!redo&&from.length===s.extend?.length){penCancel();params();return}
 if(from.length){to.push(from.pop());penRefresh()}
}
function penCommand(k){
 if(tool==='pen'&&penState.owner===doc){
  if(k==='undo'&&penDrawing()){penUndo();return true}
  if(k==='redo'&&penState.redo.length){penUndo(true);return true}
  if(k==='deselect'&&penDrawing()){penCancel();params();return true}
  if(penDrawing()&&['save','export','psd','boardBatch','place'].includes(k))return !penFinish(false)
 }
 return false
}
function penSelection(){
 const a=penState.anchor;
 return a&&a.id===id&&penUsable(cur())&&cur().vector.points[a.i]?a.i:-1
}
function penParams(){
 if(tool==='pen'){
  const style=penState.extend?'<span>续画 · '+esc(penState.extend.layer.name.slice(0,20))+'</span>':vectorStyleParams();
  if(!penDrawing())return style+'<i></i><span class="penHint">单击落点 · 拖动绘制曲线 · 回车完成</span>';
  return style+'<i></i>'+btn('penEnd','Check','完成开放路径 (Enter)','完成')+
   btn('penClose','Circle','连接首尾锚点 (⇧Enter)','闭合')+
   (!penState.extend&&penState.draft.length>=3?btn('penMask','Mask','保留路径内的内容 (⌘Enter)',cur().mask?'与蒙版相交':'建立蒙版'):'')+
   btn('penBack','Undo2','删除最后一个锚点 (⌫)')+
   btn('penCancel','X','取消路径 (Esc)')+'<span class="penHint">'+penState.draft.length+' 个锚点</span>'
 }
 if(!directPath()){
  const l=cur(),active=pickedId===id&&canPickLayer(l);
  const help=!active?'单击选层，选中形状可编辑锚点':
   l.text?'双击改字，拖动移动，拖角缩放':smartLayer(l)?'双击编辑内容，拖动移动，拖角缩放':
   '单击选层，拖动移动，拖角缩放';
  return '<span class="directHint">'+help+'</span>'+(active?'<span class="penHint">选中路径后可拖动锚点</span>':'')
 }
 const close=cur().vector.closed;
 const edit=btn('penToggle',close?'Minus':'Circle',close?'断开首尾锚点':'连接首尾锚点',close?'开放路径':'闭合路径')+
  (!close?btn('penExtend','PenNib','从选中的端点继续绘制，默认从末端开始','续画'):'');
 return vectorStyleParams()+'<i></i>'+edit+(penSelection()<0?
  '<span class="penHint">单击路径加点 · 拖动锚点或手柄</span>':
  btn('penSmooth','ChartSpline','将锚点转换为平滑点','平滑')+btn('penCorner','','收起两侧手柄','尖角')+
  btn('penDelete','Trash2','删除所选锚点 (⌫)'))
}
function penMask(){
 const pts=penState.draft,l=cur();
 if(!penDrawing()||penState.extend)return;
 if(pts.length<3)return toast('请先添加至少三个锚点');
 if(!writable(l))return;
 const m=cn(l.src.width,l.src.height),g=ctx(m);
 g.setTransform(fromLocal(l).inverse());g.beginPath();g.moveTo(pts[0].x,pts[0].y);
 for(let i=0;i<pts.length;i++){
  const a=pts[i],b=pts[(i+1)%pts.length];
  g.bezierCurveTo(a.ox,a.oy,b.ix,b.iy,b.x,b.y)
 }
 g.closePath();g.fillStyle='white';g.fill('evenodd');g.resetTransform();
 if(l.mask){g.globalCompositeOperation='destination-in';g.drawImage(l.mask,0,0)}
 if(!contentBox(m))return toast('路径未覆盖当前图层或蒙版，请调整锚点');
 penCancel();
 if(!l.mask)return setMask(l,m,'钢笔路径建立蒙版');
 // Keep density and feather adjustable; intersect the raw alpha only.
 l.mask=m;l.maskDisabled=false;
 commit('钢笔路径与蒙版相交');maskFocus(l)
}
function penAction(k){
 if(drag)return;
 if(tool==='pen'){
  if(k==='penEnd'||k==='penClose')return penFinish(k==='penClose');
  if(k==='penMask')return penMask();
  if(k==='penBack')penUndo();
  if(k==='penCancel'){penCancel();params()}
  return
 }
 if(tool!=='direct'||!directPath())return;
 const l=cur(),i=penSelection(),v=l.vector,pts=v.points.map(p=>({...p})),n=pts.length;
 if(k==='penExtend'&&!v.closed){
  let draft=penTransform(pts,fromLocal(l));
  // Reversing the points also reverses which handle controls each segment.
  if(i===0)draft=draft.reverse().map(({x,y,ix,iy,ox,oy})=>({x,y,ix:ox,iy:oy,ox:ix,oy:iy}));
  setTool('pen');
  Object.assign(penState,{draft,owner:doc,extend:{layer:l,length:n}});
  penRefresh();return
 }
 if(k==='penToggle')return penEdit(l,pts,!v.closed,'切换路径闭合');
 if(i<0)return;
 if(k==='penDelete'){
  if(n<=2)return toast('路径至少需要两个锚点');
  pts.splice(i,1);penState.anchor=null;
  return penEdit(l,pts,v.closed,'删除锚点')
 }
 const a=pts[i];
 if(k==='penCorner')pts[i]=penKnot(a);
 else if(k==='penSmooth'){
  const b=v.closed||i?pts[(i+n-1)%n]:a,c=v.closed||i<n-1?pts[(i+1)%n]:a;
  const angle=Math.atan2(c.y-b.y,c.x-b.x);
  const incoming=Math.hypot(a.x-b.x,a.y-b.y)/3,outgoing=Math.hypot(a.x-c.x,a.y-c.y)/3;
  Object.assign(a,{ix:a.x-incoming*Math.cos(angle),iy:a.y-incoming*Math.sin(angle),
   ox:a.x+outgoing*Math.cos(angle),oy:a.y+outgoing*Math.sin(angle)})
 }else return;
 penEdit(l,pts,v.closed,'转换锚点')
}
function penKey(e){
 if(!['pen','direct'].includes(tool)||drag||compare)return false;
 const k=e.key.toLowerCase(),cmd=e.metaKey||e.ctrlKey,del=k==='backspace'||k==='delete';
 if(cmd&&k==='z'&&penCommand(e.shiftKey?'redo':'undo')){e.preventDefault();return true}
 if(cmd&&k==='enter'&&penDrawing()&&!penState.extend){e.preventDefault();penMask();return true}
 if(cmd)return false;
 if(tool==='pen'&&penDrawing()){
  if(k==='enter')penFinish(e.shiftKey);
  else if(k==='escape')penAction('penCancel');
  else if(del)penUndo();
  else return false
 }else if(tool==='direct'&&penSelection()>=0){
  if(del)penAction('penDelete');
  else if(k==='escape'){penState.anchor=null;penRefresh()}
  else if(k.startsWith('arrow')){
   const l=cur(),d=e.shiftKey?10:1,pts=penTransform(l.vector.points,fromLocal(l));
   const dx=k==='arrowleft'?-d:k==='arrowright'?d:0,dy=k==='arrowup'?-d:k==='arrowdown'?d:0;
   penTranslate(pts[penSelection()],dx,dy);
   penEdit(l,penTransform(pts,fromLocal(l).inverse()),l.vector.closed,'微调锚点')
  }else return false
 }else if(tool==='direct'&&k==='escape'&&pickedId===id)directClear();
 else if(!del)return false;
 // Backspace without a selected point must never delete the active layer.
 e.preventDefault();return true
}

// Split Bézier curves with de Casteljau's algorithm, preserving their shape.
function penSplit(a,b,t){
 const mix=(p,q)=>({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t});
 const o={x:a.ox,y:a.oy},i={x:b.ix,y:b.iy};
 const u=mix(a,o),v=mix(o,i),w=mix(i,b),r=mix(u,v),s=mix(v,w);
 return [{...a,ox:u.x,oy:u.y},{...mix(r,s),ix:r.x,iy:r.y,ox:s.x,oy:s.y},{...b,ix:w.x,iy:w.y}]
}
function penSegment(pts,closed,p){
 const n=pts.length,radius=6/zoom;
 let best=radius*radius,found;
 for(let i=0;i<(closed?n:n-1);i++){
  const a=pts[i],b=pts[(i+1)%n];
  if(p.x<Math.min(a.x,a.ox,b.ix,b.x)-radius||p.x>Math.max(a.x,a.ox,b.ix,b.x)+radius||
     p.y<Math.min(a.y,a.oy,b.iy,b.y)-radius||p.y>Math.max(a.y,a.oy,b.iy,b.y)+radius)continue;
  const distance=t=>{
   const u=1-t,aa=u*u*u,ab=3*u*u*t,ba=3*u*t*t,bb=t*t*t;
   const dx=aa*a.x+ab*a.ox+ba*b.ix+bb*b.x-p.x,dy=aa*a.y+ab*a.oy+ba*b.iy+bb*b.y-p.y;
   return dx*dx+dy*dy
  };
  // Look for each local minimum, including both branches of a loop.
  const steps=24;
  let prev=Infinity,mid=distance(0);
  for(let j=0;j<=steps;j++){
   const next=j===steps?Infinity:distance((j+1)/steps);
   if(mid<=prev&&mid<=next){
    let lo=Math.max(0,(j-1)/steps),hi=Math.min(1,(j+1)/steps);
    for(let k=0;k<24;k++){
     const d=(hi-lo)/3;
     if(distance(lo+d)<distance(hi-d))hi-=d;else lo+=d
    }
    const t=(lo+hi)/2,dist=distance(t);
    if(dist<best){best=dist;found={i,t}}
   }
   prev=mid;mid=next
  }
 }
 return found
}
function penTarget(pts,closed,p){
 for(const [i,a] of pts.entries())if(penNear(a,p))return {i,key:'anchor'};
 for(const [i,a] of pts.entries())for(const key of ['i','o']){
  if(!closed&&(key==='i'?i===0:i===pts.length-1))continue;
  const h={x:a[key+'x'],y:a[key+'y']};
  if(!penNear(h,a,1)&&penNear(h,p))return {i,key}
 }
 const segment=penSegment(pts,closed,p);
 if(segment)return {...segment,key:'segment'}
}
function penTranslate(a,x,y){
 for(const k of ['','i','o']){a[k+'x']+=x;a[k+'y']+=y}
}
function penHandles(a,p,breakPair){
 a.ox=p.x;a.oy=p.y;
 if(!breakPair){a.ix=2*a.x-p.x;a.iy=2*a.y-p.y}
}
function penEdit(l,points,closed,label,source=l){
 // Always use the pointer-down geometry. Recomputing from the previous
 // preview would shift the origin and the mask on every drag frame.
 const candidate={...source};
 try{
  if(updateVectorPath(candidate,points,closed)===false)return false
 }catch(error){toast(error.message);return false}
 Object.assign(l,candidate);
 if(label)commit(label);else draw();
 return true
}
function directClear(){
 pickedId=null;handles=false;penState.anchor=null;bounds();penRefresh()
}
// Prefer the visible layer under the pointer. A thin vector edge above it
// gets a screen-space tolerance, including just outside the layer bitmap.
function directHit(p,cycle){
 if(!inside(p,{x:0,y:0,w:doc.w,h:doc.h}))return {};
 if(cycle){
  const stack=hitLayers(p);
  if(!stack.length)return {};
  return {layer:stack[(stack.indexOf(cur())+1)%stack.length]}
 }
 const layer=hit(p),r=7/zoom;
 for(let i=doc.layers.length-1;i>=0;i--){
  const l=doc.layers[i];
  // A shape that failed the normal pixel hit must not bypass its mask.
  const maskedOut=l!==layer&&(l.psdClipping||l.mask&&!l.maskDisabled||
   l.groups?.some(f=>!f.opacity||f.clipping||f.mask&&!f.maskDisabled));
  if(!maskedOut&&penUsable(l)&&l.alpha&&
     p.x>=l.x-r&&p.x<=l.x+l.w+r&&p.y>=l.y-r&&p.y<=l.y+l.h+r){
   const points=penTransform(l.vector.points,fromLocal(l));
   const j=points.findIndex(a=>penNear(a,p));
   if(j>=0)return {layer:l,points,target:{i:j,key:'anchor'}};
   if(l===layer||penSegment(points,l.vector.closed,p))return {layer:l}
  }
  if(l===layer)break
 }
 return {layer}
}
function penDown(e,p,d,h=-1){
 if(doc.psdArtboard?.hidden)return toast('请先显示画板');
 if(tool==='pen'){
  const s=penState;
  if(!inside(p,{x:0,y:0,w:doc.w,h:doc.h}))return;
  const n=s.draft.length,first=n>1&&penNear(s.draft[0],p);
  if(n&&!first&&penNear(s.draft[n-1],p,4)){
   if(n>1)penFinish(false);
   return
  }
  s.owner=doc;s.hover=null;
  drag={...d,kind:'penDraw',closing:first,original:s.draft};
  s.draft=first?s.draft.map(a=>({...a})):[...s.draft,penKnot(penSnap(s.draft.at(-1),p,e.shiftKey))];
  penLayout();return
 }
 let selected=cur();
 let points=directPath()?penTransform(selected.vector.points,fromLocal(selected)):null;
 let target=points&&penTarget(points,selected.vector.closed,p);
 if(!target){
  const resize=h>=0&&!e.altKey;
  const match=resize?{layer:selected}:directHit(p,e.altKey);
  if(!match.layer)return directClear();
  selected=match.layer;penState.anchor=null;
  if(selected!==cur()||pickedId!==id)selectOnCanvas(selected);
  else penRefresh();
  // A first press can grab a corner of an unselected path. A first click
  // on its edge only selects it; adding a knot requires a visible path.
  if(!match.target)return beginLayerTransform(d,h,resize,[selected]);
  points=match.points;target=match.target
 }
 let {i,key,t}=target;
 if(key==='segment'){
  const j=(i+1)%points.length,a=points[i],b=points[j];
  let [left,knot,right]=penSplit(a,b,t);
  if(a.x===a.ox&&a.y===a.oy&&b.x===b.ix&&b.y===b.iy)knot=penKnot(knot);
  points[i]=left;points[j]=right;points.splice(++i,0,knot)
 }
 penState.anchor={id,i};penState.hover=null;
 const convert=key==='anchor'&&e.altKey;
 drag={...d,p,kind:'penDirect',i,key,points,convert,source:{...selected},layer:selected};
 if(key==='segment'||convert){
  if(convert)points[i]=penKnot(points[i]);
  drag.changed=penEdit(selected,penTransform(points,fromLocal(selected).inverse()),selected.vector.closed,null,drag.source)
 }
 penRefresh()
}
function penMotion(e,p,d){
 if(!d){
  cursor();
  if(space||compare)return;
  if(tool==='pen'&&penDrawing()){
   const s=penState,first=s.draft.length>1&&penNear(p,s.draft[0]);
   s.hover=first?s.draft[0]:penKnot(penSnap(s.draft.at(-1),p,e.shiftKey));
   if(first)stage.style.cursor='pointer';
   penLayout()
  }else if(tool==='direct'){
   const l=cur(),t=directPath()&&penTarget(penTransform(l.vector.points,fromLocal(l)),l.vector.closed,p);
   if(t)stage.style.cursor=t.key==='segment'?'copy':'move';
   else{
    const h=handle(p);
    if(h>=0)cursor(h);
    else if(pickedId===id&&inside(p,l)&&canPickLayer(l))stage.style.cursor='move'
   }
  }
  return
 }
 if(d.pointer!==e.pointerId)return;
 if(!d.moved&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<2)return;
 d.moved=true;
 if(d.kind==='penDraw'){
  const a=d.closing?penState.draft[0]:penState.draft.at(-1);
  penHandles(a,penSnap(a,p,e.shiftKey),e.altKey);penLayout();return
 }
 if(d.kind!=='penDirect')return;
 const pts=d.points.slice(),a=pts[d.i]={...pts[d.i]},k=d.key;
 if(d.convert)penHandles(a,penSnap(a,p,e.shiftKey),false);
 else if(k==='anchor'||k==='segment'){
  const q=penSnap(d.p,p,e.shiftKey);penTranslate(a,q.x-d.p.x,q.y-d.p.y)
 }else{
  const other=k==='i'?'o':'i',q=penSnap(a,p,e.shiftKey);
  const oldX=a[k+'x']-a.x,oldY=a[k+'y']-a.y,oppX=a[other+'x']-a.x,oppY=a[other+'y']-a.y;
  a[k+'x']=q.x;a[k+'y']=q.y;
  if(!e.altKey&&oldX*oppX+oldY*oppY<0&&Math.abs(oldX*oppY-oldY*oppX)<.001){
   const s=Math.hypot(oppX,oppY)/(Math.hypot(q.x-a.x,q.y-a.y)||1);
   a[other+'x']=a.x-(q.x-a.x)*s;a[other+'y']=a.y-(q.y-a.y)*s
  }
 }
 if(penEdit(d.layer,penTransform(pts,fromLocal(d.source).inverse()),d.source.vector.closed,null,d.source))d.changed=true
}
function penUp(d,cancel){
 if(d.kind==='penDraw'){
  if(cancel)penState.draft=d.original;
  else if(d.closing){penFinish(true);return}
  else penState.redo=[];
  penRefresh();return
 }
 if(cancel){Object.assign(d.layer,d.source);penState.anchor=null;draw();params();return}
 if(d.changed)commit(d.key==='segment'?'插入锚点':d.convert?'转换锚点':d.key==='anchor'?'移动锚点':'调整方向手柄')
}

// The overlay lives in screen space, so handles stay the same size while
// panning or zooming. It is never part of the canvas or exported image.
function penLayout(){
 const s=penState;
 if((s.owner&&s.owner!==doc)||(tool!=='pen'&&tool!=='direct')){
  if((s.overlay&&!s.overlay.hidden)||s.owner||s.anchor)penCancel();
  return
 }
 const drawing=penDrawing(),l=cur();
 if(s.anchor?.id!==id)s.anchor=null;
 if(compare||inlineEdit||!drawing&&(tool!=='direct'||!directPath())){
  if(s.overlay)s.overlay.hidden=true;
  return
 }
 if(!s.overlay){
  s.overlay=cn(1,1);s.overlay.id='penOverlay';s.overlay.setAttribute('aria-hidden','true');
  stage.append(s.overlay);
  stage.addEventListener('pointerleave',()=>{if(s.hover){s.hover=null;penLayout()}})
 }
 const c=s.overlay,r=Math.min(devicePixelRatio||1,2),w=round(stage.clientWidth*r),h=round(stage.clientHeight*r);
 c.hidden=false;
 if(c.width!==w||c.height!==h){c.width=w;c.height=h}
 const g=ctx(c),pts=drawing?s.draft:penTransform(l.vector.points,fromLocal(l));
 const closed=drawing?!!drag?.closing:l.vector.closed;
 const selected=drawing?(closed?0:pts.length-1):penSelection();
 const x=v=>ox+v*zoom,y=v=>oy+v*zoom;
 g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,w,h);g.setTransform(r,0,0,r,0,0);
 if(drawing&&pts.length>1){
  g.save();g.translate(ox,oy);g.scale(zoom,zoom);
  g.beginPath();g.rect(0,0,doc.w,doc.h);g.clip();
  const preview=s.extend?pts.slice(s.extend.length-1):pts;
  if(preview.length>=2)paintVector(g,{...(s.extend?.layer.vector||vectorStyle()),kind:'path',points:preview,closed:!s.extend&&closed});
  g.restore()
 }
 const curve=(a,b)=>g.bezierCurveTo(x(a.ox),y(a.oy),x(b.ix),y(b.iy),x(b.x),y(b.y));
 const trace=()=>{
  g.lineWidth=3;g.strokeStyle='#10203892';g.stroke();
  g.lineWidth=1.4;g.strokeStyle='#66c5ff';g.stroke()
 };
 g.beginPath();g.moveTo(x(pts[0].x),y(pts[0].y));
 for(let i=1;i<pts.length;i++)curve(pts[i-1],pts[i]);
 if(closed)curve(pts.at(-1),pts[0]);
 trace();
 if(drawing&&s.hover&&!drag){
  g.beginPath();g.moveTo(x(pts.at(-1).x),y(pts.at(-1).y));curve(pts.at(-1),s.hover);
  g.setLineDash([5,3]);trace();g.setLineDash([])
 }
 const dot=(a,b,size,color)=>{
  g.beginPath();g.arc(a,b,size,0,Math.PI*2);g.fillStyle=color;g.fill();g.lineWidth=1;g.strokeStyle='#113257';g.stroke()
 };
 for(const [i,p] of pts.entries())for(const k of ['i','o']){
  if(!drawing&&!closed&&(k==='i'?i===0:i===pts.length-1))continue;
  const hx=x(p[k+'x']),hy=y(p[k+'y']);
  if(Math.hypot(hx-x(p.x),hy-y(p.y))<1)continue;
  g.beginPath();g.moveTo(x(p.x),y(p.y));g.lineTo(hx,hy);trace();dot(hx,hy,3.6,'#91d8ff')
 }
 for(const [i,p] of pts.entries()){
  const a=x(p.x),b=y(p.y);
  if(drawing&&s.hover===p)dot(a,b,9,'#79d2ff66');
  g.fillStyle=i===selected?'#39aaff':'white';g.fillRect(a-4,b-4,8,8);
  g.lineWidth=1.3;g.strokeStyle='#17487b';g.strokeRect(a-4,b-4,8,8)
 }
}
