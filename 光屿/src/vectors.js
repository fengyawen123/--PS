// Points belong to a layer's unrotated source pixels. Only the immutable
// geometry and a tightly fitted preview are kept in each history entry.
const vectorNames={rect:'矩形',roundRect:'圆角矩形',circle:'椭圆',triangle:'三角形',polygon:'多边形',star:'星形',line:'直线'};
const vectorHeads={end:'终点',start:'起点',both:'双向'};
const vectorRanges={strokeWidth:[.1,512],shaft:[1,512],radius:[0,6000],sides:[3,100],inner:[5,95]};
const vectorDefaults={shape:{kind:'rect'},line:{kind:'line',fill:false,stroke:true,strokeWidth:4},
 pen:{kind:'path',fill:false,stroke:true},arrow:{kind:'arrow'}};
let vectorDetached=null;

function vectorKnot(x,y,ix=x,iy=y,ox=x,oy=y){return {x,y,ix,iy,ox,oy}}
function restoreVector(v){
 const invalid=()=>{throw Error('矢量路径数据无效')};
 if(!v||!(Object.hasOwn(vectorNames,v.kind)||v.kind==='path'||v.kind==='arrow')||
   !Array.isArray(v.points)||v.points.length<2||v.points.length>16000)invalid();
 function point(p){
  if(!p)invalid();
  const a=vectorKnot(p.x,p.y,p.ix,p.iy,p.ox,p.oy);
  if(Object.values(a).some(n=>!Number.isFinite(n)||Math.abs(n)>1e6))invalid();
  return a
 }
 const out={kind:v.kind,closed:!!v.closed,points:v.points.map(point),stroke:!!v.stroke,fill:!!v.fill};
 if(v.kind!=='path'){
  out.a=point(v.a);out.b=point(v.b);
  if(v.kind==='arrow'){
   if(!Object.hasOwn(vectorHeads,v.heads))invalid();
   out.heads=v.heads
  }
 }
 for(const key of ['fillColor','strokeColor']){
  if(typeof v[key]!=='string'||!/^#[a-f\d]{6}$/i.test(v[key]))invalid();
  out[key]=v[key]
 }
 for(const [key,[lo,hi]] of Object.entries(vectorRanges))if(key in v){
  if(!Number.isFinite(v[key]))invalid();
  out[key]=clamp(v[key],lo,hi)
 }
 out.strokeWidth??=2;
 if(out.kind==='arrow')out.shaft??=10;
 if(out.kind==='rect'||out.kind==='roundRect')out.radius??=0;
 if(out.kind==='star'||out.kind==='polygon')out.sides=round(out.sides??5);
 if(out.kind==='star')out.inner??=45;
 if(!out.closed||!out.fill)out.stroke=true;
 return out
}

function vectorShape(v,a,b){
 const {kind}=v,k=vectorKnot,{x,y,w,h}=area(a,b),r=x+w,t=y+h,c=x+w/2,d=y+h/2;
 let points;
 if(kind==='line')points=[k(a.x,a.y),k(b.x,b.y)];
 else if(kind==='arrow'){
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1,ux=dx/len,uy=dy/len;
  const p=(s,o)=>k(a.x+s*ux-o*uy,a.y+s*uy+o*ux);
  const start=v.heads!=='end',end=v.heads!=='start',half=Math.min(v.shaft/2,len*.14);
  const head=Math.min(half*6,len*(start&&end ? .39 : .55)),wing=half*2.9;
  points=[
   ...(start?[p(head,-half),p(head,-wing),p(0,0),p(head,wing),p(head,half)]:[p(0,-half),p(0,half)]),
   ...(end?[p(len-head,half),p(len-head,wing),p(len,0),p(len-head,-wing),p(len-head,-half)]:[p(len,half),p(len,-half)])
  ]
 }else if(kind==='circle'){
  const i=w*.2761423749153968,j=h*.2761423749153968;
  points=[k(c,y,c-i,y,c+i,y),k(r,d,r,d-j,r,d+j),k(c,t,c+i,t,c-i,t),k(x,d,x,d+j,x,d-j)]
 }else if(kind==='rect'||kind==='roundRect'){
  const u=Math.min(w/2,h/2,v.radius||0),z=u*.4477152501692064;
  points=u?[
   k(x+u,y,x+z,y),k(r-u,y,r-u,y,r-z,y),k(r,y+u,r,y+z),k(r,t-u,r,t-u,r,t-z),
   k(r-u,t,r-z,t),k(x+u,t,x+u,t,x+z,t),k(x,t-u,x,t-z),k(x,y+u,x,y+u,x,y+z)
  ]:[k(x,y),k(r,y),k(r,t),k(x,t)]
 }else{
  const star=kind==='star',count=kind==='triangle'?3:v.sides*(star?2:1);
  const corners=Array.from({length:count},(_,i)=>{
   const angle=i*2*Math.PI/count,rad=star&&i%2?v.inner/100:1;
   return {x:rad*Math.sin(angle),y:-rad*Math.cos(angle)}
  });
  const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y),left=Math.min(...xs),top=Math.min(...ys);
  const sx=w/(Math.max(...xs)-left),sy=h/(Math.max(...ys)-top);
  points=corners.map(p=>k(x+(p.x-left)*sx,y+(p.y-top)*sy))
 }
 return {...v,a,b,points,closed:kind!=='line'}
}

function paintVector(g,v){
 const pts=v.points;
 if(!pts.length)return;
 g.save();g.beginPath();g.moveTo(pts[0].x,pts[0].y);
 for(let i=1;i<pts.length+(v.closed?1:0);i++){
  const a=pts[i-1],b=pts[i%pts.length];
  g.bezierCurveTo(a.ox??a.x,a.oy??a.y,b.ix??b.x,b.iy??b.y,b.x,b.y)
 }
 if(v.closed){
  g.closePath();
  if(v.fill){g.fillStyle=v.fillColor;g.fill()}
 }
 if(v.stroke||!v.closed||!v.fill){
  g.lineCap='round';g.lineJoin='round';g.lineWidth=v.strokeWidth;g.strokeStyle=v.strokeColor;g.stroke()
 }
 g.restore()
}

// The extrema of each cubic are the roots of its quadratic derivative.
// A control handle outside the artwork must not enlarge the transform box.
function vectorBounds(v){
 const pts=v.points;
 function extent(key){
  let min=Infinity,max=-Infinity;
  const add=n=>{min=Math.min(min,n);max=Math.max(max,n)};
  for(let i=0;i<pts.length;i++){
   const p=pts[i],q=pts[i+1]||(v.closed&&pts[0]),a=p[key];
   add(a);if(!q)continue;
   const b=p['o'+key]??a,d=q[key],c=q['i'+key]??d;
   if(a===b&&c===d)continue;
   const A=d-3*c+3*b-a,B=2*(c-2*b+a),C=b-a;
   const root=t=>{
    if(t>0&&t<1){const u=1-t;add(a*u*u*u+3*b*t*u*u+3*c*t*t*u+d*t*t*t)}
   };
   if(Math.abs(A)<1e-9){if(B)root(-C/B)}
   else if(B*B>=4*A*C){
    const r=Math.sqrt(B*B-4*A*C);root((-B+r)/(2*A));root((-B-r)/(2*A))
   }
  }
  const pad=v.stroke||!v.closed||!v.fill?v.strokeWidth/2:0;
  const start=Math.floor(min-pad+1e-8);
  return [start,Math.max(1,Math.ceil(max+pad-1e-8)-start)]
 }
 const [x,w]=extent('x'),[y,h]=extent('y');
 if(!validSize(w,h))throw Error('图形尺寸过大，请缩小绘制范围');
 return {x,y,w,h}
}
function vectorMap(v,sx,sy,x,y){
 const map=p=>vectorKnot(p.x*sx+x,p.y*sy+y,(p.ix??p.x)*sx+x,(p.iy??p.y)*sy+y,(p.ox??p.x)*sx+x,(p.oy??p.y)*sy+y);
 const out={...v,points:v.points.map(map)};
 if(v.a){out.a=map(v.a);out.b=map(v.b)}
 if(sx!==1||sy!==1)for(const key of ['radius','strokeWidth','shaft'])if(key in v){
  const [min,max]=vectorRanges[key];
  out[key]=clamp(v[key]*Math.min(sx,sy),min,max)
 }
 return out
}
function vectorBitmap(v,w,h){
 const c=cn(w,h);paintVector(ctx(c),v);return c
}
function fitVector(v){
 const {x,y,w,h}=vectorBounds(v),vector=vectorMap(v,1,1,-x,-y);
 return {x,y,vector,src:vectorBitmap(vector,w,h)}
}
function replaceVector(l,v){
 const {x,y,vector,src}=fitVector(v);
 const point=fromLocal(l).transformPoint({x:x+src.width/2,y:y+src.height/2});
 const sx=src.width/l.src.width,sy=src.height/l.src.height;
 const w=l.w*(l.q%2?sy:sx),h=l.h*(l.q%2?sx:sy);
 if(l.mask&&(x||y||sx!==1||sy!==1)){
  const m=cn(src.width,src.height);
  ctx(m).drawImage(l.mask,-x,-y);l.mask=m
 }
 Object.assign(l,{src,vector,w,h,x:point.x-w/2,y:point.y-h/2,psdChanged:true,psdSpecial:undefined});
 return l
}
function updateVectorPath(l,points,closed){
 const v={...l.vector,kind:'path',points,closed};
 delete v.a;delete v.b;
 if(!closed)v.stroke=true;
 return replaceVector(l,v)
}
function resizeVector(l){
 if(!l?.vector)return;
 const w=round(l.q%2?l.h:l.w),h=round(l.q%2?l.w:l.h);
 if(!validSize(w,h)||w===l.src.width&&h===l.src.height)return;
 const vector=vectorMap(l.vector,w/l.src.width,h/l.src.height,0,0);
 const src=vectorBitmap(vector,w,h);
 if(l.mask)l.mask=scaled(l.mask,w,h);
 Object.assign(l,{src,vector,psdChanged:true,psdSpecial:undefined})
}
function addVector(v){
 if(doc.psdArtboard?.hidden){toast('请先显示画板');return}
 if(doc.layers.length>=500){toast('最多支持 500 个图层');return}
 const {src,x,y,vector}=fitVector(v),name=vectorNames[v.kind]||(v.kind==='arrow'?'箭头':v.closed?'闭合路径':'钢笔路径');
 const groupPath=cur().groups||[];
 const groups=groupPath.some(g=>!g.visible||g.lock)?[]:groupPath;
 const l=layer(src,name,x,y,{vector,groups});
 vectorDetached=null;pickedId=l.id;handles=showLayerControls;
 revealLayer(l);insert(l,'绘制'+name);return l
}
function createVectorPath(points,closed){
 const v={...vectorStyle(),kind:'path',points,closed};
 if(!closed)v.stroke=true;
 return addVector(v)
}

// Tool defaults are separate from the active layer. Picking a new primitive
// never converts the previously drawn object to a different shape.
function vectorTarget(){
 const l=cur(),v=l.vector;
 if(!v||!layerVisible(l)||layerLocked(l)||doc.psdArtboard?.hidden)return;
 if(tool==='direct')return l;
 if(vectorDetached===l.id)return;
 if(tool==='arrow'?v.kind==='arrow':tool==='shape'&&Object.hasOwn(vectorNames,v.kind))return l
}
function vectorStyle(){
 const current=vectorTarget();
 if(current)return {...current.vector};
 const mode=tool==='direct'?'pen':tool,defaults=vectorDefaults[mode];
 const line=defaults?.kind==='line';
 return {fill:true,fillColor:fore,stroke:false,strokeColor:line||mode==='pen'?fore:'#ffffff',strokeWidth:3,
  heads:'end',shaft:10,radius:0,sides:5,inner:45,...(line?vectorDefaults.line:defaults)}
}
function vectorNumber(v,key,title,unit=''){
 const [min,max]=vectorRanges[key];
 return '<label class="vectorField">'+title+'<input data-vector="'+key+'" type="number" min="'+min+'" max="'+max+
  '" value="'+(+v[key].toFixed(2))+'" step="'+(key==='strokeWidth'?'.1':'1')+'">'+unit+'</label>'
}
function vectorStyleParams(){
 const v=vectorStyle(),line=v.kind==='line'||(v.kind==='path'&&v.closed===false);
 const field=(key,title)=>'<span class="vectorField">'+
  (line?title:'<label><input type="checkbox" data-vector="'+key+'" '+(v[key]?'checked':'')+'>'+title+'</label>')+
  '<input type="color" title="'+title+'颜色" aria-label="'+title+'颜色" data-vector="'+key+'Color" value="'+v[key+'Color']+'"></span>';
 return (line?'':field('fill','填充'))+field('stroke','描边')+vectorNumber(v,'strokeWidth','线宽','px')
}
function vectorParams(){
 const v=vectorStyle(),kind=v.kind,editing=vectorTarget();
 let s=tool==='shape'?'<select id="shape" aria-label="形状类型" data-vector="kind">'+opts(vectorNames,kind)+'</select>':
  '<label class="vectorField">箭头<select data-vector="heads" aria-label="箭头位置">'+opts(vectorHeads,v.heads)+'</select></label>'+
  vectorNumber(v,'shaft','杆宽','px');
 s+=vectorStyleParams();
 if(kind==='rect'||kind==='roundRect')s+=vectorNumber(v,'radius','圆角','px');
 if(kind==='star'||kind==='polygon')s+=vectorNumber(v,'sides',kind==='star'?'角数':'边数');
 if(kind==='star')s+=vectorNumber(v,'inner','内径','%');
 if(editing)s+='<i></i>'+btn('vectorNew','Plus','保留当前图形，单独设置下一个图形的样式','新建')+
  btn('vectorPoints','MousePointer2','直接编辑锚点 (D)','编辑路径');
 return s
}
function vectorAction(k){
 if(k==='vectorNew'){
  vectorDetached=id;params();bounds();return true
 }
 if(k==='vectorPoints'){
  setTool('direct');return true
 }
 return false
}
function vectorEdit(l){
 if(!l?.vector||!writable(l))return;
 id=l.id;vectorDetached=null;revealLayer(l);
 setTool(l.vector.kind==='path'?'direct':l.vector.kind==='arrow'?'arrow':'shape');
 rows();properties()
}
function vectorInput(el,e){
 const key=el.dataset.vector;
 if(!key)return false;
 if(busy||drag||!el.isConnected)return true;
 if(key==='kind'){
  const kind=el.value;
  Object.assign(vectorDefaults.shape,{kind,radius:kind==='roundRect'?24:0});
  vectorDetached=id;params();bounds();return true
 }
 const l=vectorTarget(),v=vectorStyle();
 const defaults=tool==='direct'?null:vectorDefaults[v.kind==='line'?'line':tool];
 const value=el.type==='checkbox'?el.checked:el.type==='number'?
  clamp(+el.value,...vectorRanges[key]):el.value;
 if(el.type==='number'&&e.type==='input'&&!el.validity.valid)return true;
 v[key]=key==='sides'?round(value):value;
 if(key==='fillColor')v.fill=true;
 if(key==='strokeWidth'||key==='strokeColor')v.stroke=true;
 if(!v.fill&&!v.stroke){if(key==='fill')v.stroke=true;else v.fill=true}
 if(key==='radius')v.kind=value>0?'roundRect':'rect';
 if(defaults){
  if(key==='radius')defaults.kind=v.kind;
  defaults[key]=v[key];defaults.stroke=v.stroke;defaults.fill=v.fill
 }
 if(l){
  const prev=el.vectorBefore??={...l};
  try{
   let next={...prev.vector,[key]:v[key],fill:v.fill,stroke:v.stroke,kind:v.kind};
   if(['heads','shaft','radius','sides','inner'].includes(key))next=vectorShape(next,next.a,next.b);
   const update=replaceVector({...prev},next);
   Object.assign(l,update);
   if(e.type==='change'){commit('修改图形属性');return true}
   compare=false;draw();histogram();syncInspector()
  }catch(err){Object.assign(l,prev);render();toast(err.message);return true}
 }
 if(tool==='pen')penLayout();
 if(e.type==='change'){params();return true}
 for(const k of ['fill','stroke']){
  const toggle=$('[data-vector="'+k+'"]');if(toggle)toggle.checked=v[k]
 }
 return true
}

function vectorDown(e,p,d){
 if(p.x<0||p.y<0||p.x>=doc.w||p.y>=doc.h)return;
 if(doc.psdArtboard?.hidden)return toast('请先显示画板');
 box.style.display='none';
 drag={...d,kind:'vector',style:vectorStyle()}
}
function vectorMotion(e,p,d){
 const {style:v,p:a}=d,line=v.kind==='line'||v.kind==='arrow';
 let x=p.x-a.x,y=p.y-a.y;
 if(e.shiftKey){
  if(line){
   const length=Math.hypot(x,y),angle=round(Math.atan2(y,x)*4/Math.PI)*Math.PI/4;
   x=round(length*Math.cos(angle));y=round(length*Math.sin(angle))
  }else{
   const size=Math.max(Math.abs(x),Math.abs(y));
   x=(x<0?-1:1)*size;y=(y<0?-1:1)*size
  }
 }
 const b={x:a.x+x,y:a.y+y};
 if((line?!x&&!y:!x||!y)||Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<2){
  d.vector=null;d.preview?.remove();return
 }
 d.vector=vectorShape(v,a,b);
 try{
  const {w,h,x,y}=vectorBounds(d.vector);
  const preview=d.preview??=cn(1,1),ratio=Math.min(1,2048/Math.max(w,h));
  preview.width=Math.ceil(w*ratio);preview.height=Math.ceil(h*ratio);
  preview.className='vectorPreview';
  positionNode(preview,{x:x*zoom,y:y*zoom,w:w*zoom,h:h*zoom});
  const g=ctx(preview);
  g.scale(preview.width/w,preview.height/h);g.translate(-x,-y);
  g.beginPath();g.rect(0,0,doc.w,doc.h);g.clip();paintVector(g,d.vector);
  if(!preview.isConnected)board.append(preview);
  $('#coords').textContent=w+' × '+h+' px';
  d.error=null
 }catch(err){d.error=err.message;d.preview?.remove()}
}
function vectorUp(d,cancel){
 d.preview?.remove();bounds();
 if(cancel||!d.vector)return;
 if(d.error)return toast(d.error);
 try{addVector(d.vector)}catch(err){toast(err.message)}
}
