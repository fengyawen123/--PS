// Photoshop stores a smart object's envelope in source coordinates, then
// projects the bounds of its control lattice through the placement quad.
const smartWarpNames={
 arc:'弧形',arcLower:'下弧',arcUpper:'上弧',arch:'拱形',bulge:'凸出',
 shellLower:'下贝壳',shellUpper:'上贝壳',flag:'旗帜',wave:'波形',fish:'鱼形',
 rise:'上升',fisheye:'鱼眼',inflate:'膨胀',squeeze:'挤压',twist:'扭转',custom:'自定义网格'
};
const smartFilterNames={
 'gaussian blur':'高斯模糊','motion blur':'动感模糊','box blur':'方框模糊',
 mosaic:'马赛克','high pass':'高反差保留','unsharp mask':'USM 锐化',
 sharpen:'锐化',average:'平均',invert:'反相'
};
const smartPx=value=>({value,units:'Pixels'});
function smartPresetWarp(p,style,value=0,vertical=false){
 if(style==='none')return;
 if(!Object.hasOwn(smartWarpNames,style))throw Error('不支持该变形样式');
 const w=vertical?p.height:p.width,h=vertical?p.width:p.height;
 const v=clamp(value,-100,100)/100;
 let nx=4,ny=2;
 if(['inflate','squeeze'].includes(style))nx=ny=3;
 if(['fisheye','twist','custom','shellLower','shellUpper'].includes(style))ny=4;
 if(style==='wave')ny=3;
 const points=[];
 // A symmetric circular arc has two tangent handles of length
 // 4/3 * R * tan(angle/4). The outside edge has radius R + height.
 function arc(x,y,amount,outer=false){
  if(!amount)return [x,y];
  const a=amount*Math.PI/2,dx=outer?h*Math.abs(Math.sin(a)):0;
  const dy=outer?h*Math.sign(a)*(1-Math.cos(a)):0;
  const inner=x>0&&x<w,half=w/2+dx;
  const k=4/3*half*Math.tan(a/2);
  const horiz=inner?k*Math.cos(a)/Math.sin(a):0;
  return [x<w/2?horiz-dx:w+dx-horiz,y+dy-(inner?k:0)]
 }
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  let x=i*w/(nx-1),y=j*h/(ny-1);
  const edge=i===0||i===nx-1,side=i===0?-1:1;
  switch(style){
   case 'arc':[x,y]=arc(x,y,v,v>0?!j:!!j);break;
   case 'arch':[x,y]=arc(x,y,v);break;
   case 'arcUpper':if(!j)[x,y]=arc(x,y,v);break;
   case 'arcLower':if(j)[x,y]=arc(x,y,-v);break;
   case 'bulge':[x,y]=arc(x,y,j?-v:v);break;
   case 'shellUpper':case 'shellLower':{
    const up=style==='shellUpper',n=up?j:ny-1-j;
    if(n===0)[x,y]=arc(x,y,up?v:-v,true);
    if(n===1&&edge){
     const [px,py]=arc(x,0,up?v:-v,true);
     x+=(px-x)*2/3;y+=py*2/3
    }
    break
   }
   case 'rise':if(i<2)y+=2*v*h;break;
   case 'flag':case 'fish':case 'wave':
    if(!edge&&(style!=='wave'||j===1))
     y+=(i===1?-1:1)*2*v*h*((style==='fish'&&j||style==='wave')?-1:1);
    break;
   case 'inflate':case 'squeeze':
    if(i===1&&j!==1)y+=(j-1)*v*h/2;
    if(j===1&&edge)x+=side*v*w/2*(style==='squeeze'?-1:1);
    break;
   case 'fisheye':
    if(!edge&&j>0&&j<3){x+=(i===1?-1:1)*v*w*2/3;y+=(j===1?-1:1)*v*h*2/3}
    break;
   case 'twist':
    if(!edge&&j>0&&j<3){
     if(i===j)x+=(i===1?1:-1)*v*w;
     else y+=(i===1?-1:1)*v*h
    }
  }
  points[vertical?i*ny+j:j*nx+i]=vertical?{x:y,y:x}:{x,y}
 }
 return {style:'custom',gyStyle:style,gyValue:value,value:0,perspective:0,perspectiveOther:0,
  rotate:'horizontal',uOrder:vertical?ny:nx,vOrder:vertical?nx:ny,
  bounds:{left:smartPx(0),top:smartPx(0),right:smartPx(p.width),bottom:smartPx(p.height)},
  customEnvelopeWarp:{meshPoints:points}}
}
function smartResizeWarp(p,width,height){
 const warp=p.warp;
 if(!warp||!p.width||!p.height||p.width===width&&p.height===height)return warp;
 const sx=width/p.width,sy=height/p.height,env=warp.customEnvelopeWarp,out={...warp};
 if(warp.bounds){
  out.bounds={};
  for(const [k,v] of Object.entries(warp.bounds)){
   const scale=k==='left'||k==='right'?sx:sy;
   out.bounds[k]=typeof v==='number'?v*scale:{...v,value:v.value*scale}
  }
 }
 if(env){
  out.customEnvelopeWarp={...env,meshPoints:env.meshPoints.map(({x,y})=>({x:x*sx,y:y*sy})),
   quiltSliceX:env.quiltSliceX?.map(x=>x*sx),quiltSliceY:env.quiltSliceY?.map(y=>y*sy)}
 }
 return out
}
function smartSurface(p){
 if(!smartHasWarp(p))return;
 const original=p.warp;
 const warp=original.style==='custom'?original:
  smartPresetWarp(p,original.style,original.value??original.values?.[0]??0,original.rotate==='vertical');
 const env=warp.customEnvelopeWarp,points=env?.meshPoints;
 const u=warp.uOrder||4,v=warp.vOrder||4;
 const fail=()=>{throw Error('智能对象的变形网格无效或超出支持范围，已保留原预览')};
 if(!Array.isArray(points)||![u,v].every(n=>Number.isInteger(n)&&n>=2&&n<=8)||points.length>16384)fail();
 // A quilt of adjacent patches shares the last row/column of each patch.
 const bx=warp.deformNumCols||1,by=warp.deformNumRows||1;
 const layouts=[[bx,by],[bx-1,by-1],[(bx-1)/(u-1),(by-1)/(v-1)],[1,1]];
 const size=layouts.find(([x,y])=>[x,y].every(n=>Number.isInteger(n)&&n>=1&&n<=64)&&
  points.length===(1+x*(u-1))*(1+y*(v-1)));
 if(!size)fail();
 const [cols,rows]=size,dim=(k,d)=>warp.bounds?.[k]?.value??warp.bounds?.[k]??d;
 const x0=dim('left',0),y0=dim('top',0),w=dim('right',p.width)-x0,h=dim('bottom',p.height)-y0;
 if(!(w>0&&h>0))fail();
 let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
 const mesh=points.map(point=>{
  const x=(point?.x-x0)/w,y=(point?.y-y0)/h;
  if(!Number.isFinite(x+y))fail();
  left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  return {x,y}
 });
 if(right-left<1e-7||bottom-top<1e-7)fail();
 function knots(slices,n,origin,length){
  if(n===1)return [0,1];
  const inner=(slices||[]).map(q=>(q-origin)/length).filter(q=>q>1e-6&&q<1-1e-6);
  if(!inner.length)return Array.from({length:n+1},(_,i)=>i/n);
  if(inner.length!==n-1||inner.some((q,i)=>i&&q<=inner[i-1]))fail();
  return [0,...inner,1]
 }
 return {u,v,cols,rows,mesh,box:{left,top,right,bottom},
  us:knots(env.quiltSliceX,cols,x0,w),vs:knots(env.quiltSliceY,rows,y0,h)}
}
function smartProjection(quad){
 if(!Array.isArray(quad)||quad.length!==8||!quad.every(Number.isFinite))throw Error('智能对象缺少有效的四角');
 const [x0,y0,x1,y1,x2,y2,x3,y3]=quad;
 const a=x1-x2,b=x3-x2,c=y1-y2,d=y3-y2,det=a*d-b*c;
 const dx=x0-x1+x2-x3,dy=y0-y1+y2-y3;
 const s=(dx*d-b*dy)/det,t=(a*dy-dx*c)/det;
 if(!Number.isFinite(s+t)||Math.min(1+s,1+t,1+s+t)<=0)throw Error('智能对象的透视四角无效');
 return (u,v)=>{
  const z=1+u*s+v*t;
  if(z<=1e-7)throw Error('变形超出透视范围，请减小网格偏移');
  return [(x0*(1-u-v)+u*x1*(1+s)+v*x3*(1+t))/z,
          (y0*(1-u-v)+u*y1*(1+s)+v*y3*(1+t))/z]
 }
}
function smartWarpPlacement(p,old,grid){
 const unit={left:0,top:0,right:1,bottom:1};
 const a=old?.box||unit,b=grid?.box||unit;
 if(Object.keys(unit).every(k=>Math.abs(a[k]-b[k])<1e-8))return p;
 function adjust(quad){
  const project=smartProjection(quad);
  const x=(b.left-a.left)/(a.right-a.left),x1=(b.right-a.left)/(a.right-a.left);
  const y=(b.top-a.top)/(a.bottom-a.top),y1=(b.bottom-a.top)/(a.bottom-a.top);
  return [...project(x,y),...project(x1,y),...project(x1,y1),...project(x,y1)]
 }
 return {...p,transform:adjust(p.transform),nonAffineTransform:p.nonAffineTransform&&adjust(p.nonAffineTransform)}
}
// Sample a tensor-product Bezier surface on a shared lattice. Adjacent
// triangles use the same vertices and the same premultiplied source sampler.
function smartDrawSurface(dest,source,grid,project){
 // The perspective transform acts on control points before interpolation.
 const mesh=grid.mesh.map(p=>{const [x,y]=project(p.x,p.y);return {x,y}});
 const {u,v,cols,rows,us,vs}=grid,stride=1+cols*(u-1);
 const sw=source.width,sh=source.height;
 const data=ctx(source).getImageData(0,0,sw,sh).data;
 const scale=dest.width*dest.height<=1024*1024&&Math.max(dest.width,dest.height)<=4096?2:1;
 const width=dest.width*scale,height=dest.height*scale;
 const pixels=new ImageData(width,height),out=pixels.data;
 function triangle(a,b,c){
  const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y,det=bx*cy-by*cx;
  if(Math.abs(det)<1e-8)return;
  const x0=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x))),x1=Math.min(width,Math.ceil(Math.max(a.x,b.x,c.x)));
  const y0=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y))),y1=Math.min(height,Math.ceil(Math.max(a.y,b.y,c.y)));
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const dx=x+.5-a.x,dy=y+.5-a.y,f=(dx*cy-dy*cx)/det,g=(dy*bx-dx*by)/det;
   if(f< -1e-7||g< -1e-7||f+g>1.0000001)continue;
   const px=clamp(a.u+f*(b.u-a.u)+g*(c.u-a.u)-.5,0,sw-1);
   const py=clamp(a.v+f*(b.v-a.v)+g*(c.v-a.v)-.5,0,sh-1);
   const ix=Math.floor(px),iy=Math.floor(py),fx=px-ix,fy=py-iy;
   const p=(iy*sw+ix)*4,q=p+(ix+1<sw?4:0),r=p+(iy+1<sh?sw*4:0),k=r+q-p;
   const A=(1-fx)*(1-fy)*data[p+3],B=fx*(1-fy)*data[q+3],C=(1-fx)*fy*data[r+3],D=fx*fy*data[k+3];
   const alpha=A+B+C+D,offset=4*(y*width+x);
   if(!alpha)continue;
   out[offset+3]=alpha;
   for(let ch=0;ch<3;ch++)out[offset+ch]=(A*data[p+ch]+B*data[q+ch]+C*data[r+ch]+D*data[k+ch])/alpha
  }
 }
 function basis(order,n){
  return Array.from({length:n+1},(_,j)=>{
   const b=[1],t=j/n;
   for(let k=1;k<order;k++)for(let i=k;i>=0;i--)b[i]=(b[i]||0)*(1-t)+(b[i-1]||0)*t;
   return b
  })
 }
 const steps=clamp(Math.ceil(Math.sqrt(Math.max(width,height))*2),20,160);
 const nx=Math.max(4,Math.ceil(steps/cols)),ny=Math.max(4,Math.ceil(steps/rows));
 const bu=basis(u,nx),bv=basis(v,ny);
 for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
  let prev;
  const offset=row*(v-1)*stride+col*(u-1);
  for(let j=0;j<=ny;j++){
   const curr=[];
   for(let i=0;i<=nx;i++){
    let x=0,y=0;
    for(let r=0;r<v;r++)for(let c=0;c<u;c++){
     const point=mesh[offset+r*stride+c],weight=bu[i][c]*bv[j][r];
     x+=weight*point.x;y+=weight*point.y
    }
    curr.push({x:x*scale,y:y*scale,u:(us[col]+i/nx*(us[col+1]-us[col]))*sw,
     v:(vs[row]+j/ny*(vs[row+1]-vs[row]))*sh});
    if(i&&j){triangle(prev[i-1],prev[i],curr[i]);triangle(prev[i-1],curr[i],curr[i-1])}
   }
   prev=curr
  }
 }
 if(scale===1)ctx(dest).putImageData(pixels,0,0);
 else{
  const hi=cn(width,height);
  ctx(hi).putImageData(pixels,0,0);ctx(dest).drawImage(hi,0,0,dest.width,dest.height);hi.width=0
 }
}

function smartFilterItem(type,values={}){
 if(!Object.hasOwn(smartFilterNames,type))throw Error('该智能滤镜暂不支持新建');
 const filter={};
 if(['gaussian blur','box blur','high pass','unsharp mask'].includes(type))filter.radius=smartPx(values.radius??3);
 if(type==='motion blur')Object.assign(filter,{distance:smartPx(values.distance??12),angle:values.angle??0});
 if(type==='mosaic')filter.cellSize=smartPx(values.cellSize??12);
 if(type==='unsharp mask')Object.assign(filter,{amount:values.amount??1,threshold:values.threshold??0});
 const hasOptions=!!Object.keys(filter).length;
 return {name:smartFilterNames[type],type,enabled:true,opacity:1,blendMode:'normal',hasOptions,
  foregroundColor:{r:0,g:0,b:0},backgroundColor:{r:255,g:255,b:255},...(hasOptions?{filter}:{})}
}
function smartLiveFilters(p){
 return p.filter?.enabled===false?[]:(p.filter?.list||[]).filter(f=>f.enabled!==false&&f.opacity!==0)
}
function smartSupportsFilter(type){
 return Object.hasOwn(smartFilterNames,type)||psdAdjustmentNames.has(type)||
  ['blur','blur more','sharpen more','solarize'].includes(type)
}
const smartMaskNotice='智能滤镜蒙版保留原始通道和位置，重绘时按整层预览。变换后请在 Photoshop 中核对蒙版对齐。';
function smartRenderNotes(p){
 const notes=new Set();
 if(p.filter&&(p.gyMasks?.length||p.gyFilterMask))notes.add(smartMaskNotice);
 if(smartHasWarp(p)){
  try{smartSurface(p)}catch(e){notes.add(e.message)}
  if(p.warp.perspective||p.warp.perspectiveOther)
   notes.add('将保留变形透视参数，光屿仅按控制网格和对象四角预览。')
 }
 for(const f of smartLiveFilters(p)){
  if(!smartSupportsFilter(f.type))notes.add('暂不渲染智能滤镜「'+(f.name||f.type)+'」，修改内容后只保留该滤镜参数。');
  if(f.blendMode&&f.blendMode!=='normal'&&!Object.hasOwn(modes,f.blendMode.replaceAll(' ','-')))
   notes.add('智能滤镜混合模式「'+f.blendMode+'」按正常模式预览，PSD 中保留原参数。')
 }
 return [...notes]
}
// Three box kernels approximate a Gaussian in O(width × height) time,
// independent of radius. Weight color by alpha, including at soft edges.
function smartBoxPass(src,dest,num,len,step,inc,r){
  const diameter=2*r+1;
  for(let row=0,start=0;row<num;row++,start+=inc){
   const end=start+(len-1)*step;
   let a=src[start+3]*(r+1),red=src[start]*a,green=src[start+1]*a,blue=src[start+2]*a;
   for(let i=1;i<=r;i++){
    const p=Math.min(start+i*step,end),weight=src[p+3];
    a+=weight;red+=src[p]*weight;green+=src[p+1]*weight;blue+=src[p+2]*weight
   }
   for(let i=start;i<=end;i+=step){
    dest[i]=a?red/a:0;dest[i+1]=a?green/a:0;dest[i+2]=a?blue/a:0;dest[i+3]=a/diameter;
    const left=Math.max(start,i-r*step),right=Math.min(end,i+(r+1)*step),old=src[left+3],next=src[right+3];
    a+=next-old;red+=src[right]*next-src[left]*old;
    green+=src[right+1]*next-src[left+1]*old;blue+=src[right+2]*next-src[left+2]*old
   }
  }
}
function smartBlurPixels(data,w,h,radius,gaussian){
 const result=new Uint8ClampedArray(data),scratch=new Uint8ClampedArray(data.length);
 const r=clamp(radius,0,2048),passes=gaussian?3:1;
 const lo=gaussian?Math.floor((Math.sqrt(4*r*r+1)-1)/2):round(r);
 const hi=gaussian?(r*r-lo*(lo+1))/(2*(lo+1))*3:0;
 for(let i=0;i<passes;i++){
  const weight=clamp(hi-i,0,1),k=lo+(weight>=.5||!lo&&weight>0?1:0);
  if(!k)continue;
  const previous=!lo&&weight<1?result.slice():null;
  smartBoxPass(result,scratch,h,w,4,4*w,k);smartBoxPass(scratch,result,w,h,4*w,4,k);
  if(previous)smartInterpolate(result,previous,weight)
 }
 return result
}
function smartInterpolate(next,original,opacity){
 for(let i=0;i<next.length;i+=4){
  const a=next[i+3]*opacity,b=original[i+3]*(1-opacity),alpha=a+b;
  if(alpha)for(let ch=i;ch<i+3;ch++)next[ch]=(next[ch]*a+original[ch]*b)/alpha;
  next[i+3]=alpha
 }
}
function smartMotionPixels(data,w,h,distance,angle){
 const dx=Math.cos(angle*Math.PI/180),dy=-Math.sin(angle*Math.PI/180);
 const out=new Uint8ClampedArray(data.length);
 const r=clamp(round(distance/2),0,2048);
 if(Math.abs(dy)<1e-6){smartBoxPass(data,out,h,w,4,4*w,r);return out}
 if(Math.abs(dx)<1e-6){smartBoxPass(data,out,w,h,4*w,4,r);return out}
 const count=Math.min(129,1+Math.ceil(distance/2)*2);
 const ox=[],oy=[];
 for(let n=0;n<count;n++){
  const t=distance*(n/(count-1)-.5);
  ox.push(round(dx*t));oy.push(round(dy*t))
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4;
  let red=0,green=0,blue=0,a=0;
  for(let n=0;n<count;n++){
   const j=(clamp(y+oy[n],0,h-1)*w+clamp(x+ox[n],0,w-1))*4,weight=data[j+3];
   a+=weight;red+=data[j]*weight;green+=data[j+1]*weight;blue+=data[j+2]*weight
  }
  if(a){out[i]=red/a;out[i+1]=green/a;out[i+2]=blue/a;out[i+3]=a/count}
 }
 return out
}
function smartBlockPixels(data,w,h,size){
 const out=new Uint8ClampedArray(data);
 for(let y=0;y<h;y+=size)for(let x=0;x<w;x+=size){
  const bottom=Math.min(y+size,h),right=Math.min(x+size,w);
  let a=0,red=0,green=0,blue=0;
  for(let j=y;j<bottom;j++)for(let i=4*(j*w+x),end=4*(j*w+right);i<end;i+=4){
   const weight=data[i+3];a+=weight;red+=data[i]*weight;green+=data[i+1]*weight;blue+=data[i+2]*weight
  }
  if(!a)continue;
  red/=a;green/=a;blue/=a;
  for(let j=y;j<bottom;j++)for(let i=4*(j*w+x),end=4*(j*w+right);i<end;i+=4){
   out[i]=red;out[i+1]=green;out[i+2]=blue
  }
 }
 return out
}
function smartColorFilter(type,filter){
 if(type==='solarize')return (d,i)=>{for(let j=i;j<i+3;j++)if(d[j]>127)d[j]=255-d[j]};
 const a={...filter,type};
 if(type==='levels'||type==='curves'){
  a.channels=[];a.values=[];
  for(const entry of filter.adjustments||[])for(const name of entry.channels||[]){
   const channel=['composite','red','green','blue'].indexOf(name);
   if(channel<0)continue;
   if(type==='levels')a.channels[channel]=entry;
   else if(entry.values)a.values[channel]=entry.values;
   else if(entry.curve)a.channels[channel]=entry.curve.map(({x,y})=>({input:x,output:y}))
  }
  if(!a.values.length)delete a.values
 }
 return psdAdjustmentMap(a)
}
function smartFilterPixels(data,w,h,f,scale){
 const {type,filter={}}=f;
 const px=(n,fallback)=>Math.max(.01,scale*(n?.value??n??fallback));
 if(type==='motion blur')return smartMotionPixels(data,w,h,px(filter.distance,12),filter.angle||0);
 if(type==='average'||type==='mosaic')return smartBlockPixels(data,w,h,
  type==='average'?Math.max(w,h):Math.max(1,round(px(filter.cellSize,12))));
 const radius=px(filter.radius,type==='blur more'?1.5:type==='blur'?0.6:1);
 if(['gaussian blur','box blur','blur','blur more'].includes(type))return smartBlurPixels(data,w,h,radius,type!=='box blur');
 const out=new Uint8ClampedArray(data);
 if(['high pass','unsharp mask','sharpen','sharpen more'].includes(type)){
  const low=smartBlurPixels(data,w,h,radius,true);
  const amount=filter.amount??(type==='sharpen more'?1.6:1),threshold=filter.threshold||0;
  for(let i=0;i<out.length;i+=4)for(let j=i;j<i+3;j++){
   const delta=data[j]-low[j];
   if(type==='high pass')out[j]=128+delta;
   else if(Math.abs(delta)>=threshold)out[j]=data[j]+delta*amount
  }
 }else{
  const apply=smartColorFilter(type,filter);
  for(let i=0;i<out.length;i+=4)if(data[i+3])apply(out,i)
 }
 return out
}
function smartApplyFilters(source,p,scale=1){
 const list=smartLiveFilters(p).filter(f=>smartSupportsFilter(f.type));
 if(!list.length)return source;
 const w=source.width,h=source.height,canvas=cn(w,h),g=ctx(canvas);
 let data=ctx(source).getImageData(0,0,w,h).data;
 // Photoshop lists these in execution order, opposite to panel order.
 for(const f of list){
  const out=smartFilterPixels(data,w,h,f,scale),mode=f.blendMode?.replaceAll(' ','-');
  if(mode&&mode!=='normal'&&Object.hasOwn(modes,mode)){
   const tmp=cn(w,h),before=new Uint8ClampedArray(data),after=new Uint8ClampedArray(out);
   for(let i=3;i<before.length;i+=4)before[i]=after[i]=255;
   g.putImageData(new ImageData(before,w,h),0,0);ctx(tmp).putImageData(new ImageData(after,w,h),0,0);
   g.globalCompositeOperation=mode;g.drawImage(tmp,0,0);g.globalCompositeOperation='source-over';
   const merged=g.getImageData(0,0,w,h).data;tmp.width=0;
   for(let i=0;i<out.length;i+=4){out[i]=merged[i];out[i+1]=merged[i+1];out[i+2]=merged[i+2]}
  }
  if(f.opacity<1)smartInterpolate(out,data,clamp(f.opacity,0,1));
  data=out
 }
 g.putImageData(new ImageData(data,w,h),0,0);
 return canvas
}
function smartPreview(source,p,width,height,pad=0){
 const dest=cn(width+2*pad,height+2*pad),small=scaled(source,width,height),grid=smartSurface(p);
 const rendered=smartApplyFilters(small,p,width/source.width);
 if(grid)smartDrawSurface(dest,rendered,grid,(x,y)=>[pad+x*width,pad+y*height]);
 else ctx(dest).drawImage(rendered,pad,pad);
 if(rendered!==small)rendered.width=0;
 small.width=0;
 return dest
}
