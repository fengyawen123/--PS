// Small local RGBA tiles, with stable identifiers for PSD pattern references.
// Imported patterns keep the original pixels even when the layer is restyled.
const patternTiles=new WeakMap();
const stockTiles=['圆点','斜纹','方格','棋盘'].map((name,i)=>({
 id:'60d1792a-3e68-4c32-8618-1c34fb90000'+i,name:'光屿 · '+name,x:32,y:32,
 bounds:{x:0,y:0,w:32,h:32},design:i
}));
function fxPatternChoices(l){
 const list=stockTiles.map(({name,id})=>({name,id}));
 for(const {name,id} of l.fxPatterns||[])if(!list.some(p=>p.id===id))list.push({name,id});
 return list
}
function effectTile(layer,id){
 return layer.fxPatterns?.find(p=>p.id===id)||stockTiles.find(p=>p.id===id)
}
function tileCanvas(p){
 if(!p)return;
 if(patternTiles.has(p))return patternTiles.get(p);
 const {w,h}=p.bounds,c=cn(w,h),g=ctx(c);
 if(p.data){
  const data=new Uint8ClampedArray(psdStringBytes(p.data));
  if(data.length!==w*h*4)return;
  g.putImageData(new ImageData(data,w,h),0,0)
 }else{
  g.strokeStyle=g.fillStyle='#fff';g.lineWidth=3;
  switch(p.design){
   case 0:g.beginPath();g.arc(8,8,4,0,Math.PI*2);g.moveTo(28,24);g.arc(24,24,4,0,Math.PI*2);g.fill();break;
   case 1:
    g.beginPath();for(let x=-48;x<=48;x+=16){g.moveTo(x-4,36);g.lineTo(x+36,-4)}g.stroke();break;
   case 2:g.fillRect(0,0,32,2);g.fillRect(0,2,2,30);break;
   case 3:g.fillRect(0,0,16,16);g.fillRect(16,16,16,16);break
  }
 }
 patternTiles.set(p,c);return c
}
function fxPatternPaint(g,layer,o,ratio,x,y){
 const tile=tileCanvas(effectTile(layer,o.pattern?.id));
 if(!tile)return null;
 const pattern=g.createPattern(tile,'repeat');
 if(!pattern)return null;
 const size=clamp(+o.scale||1,.01,50)*ratio,phase=o.phase;
 const dx=(+phase?.x||0)-(o.align===false?layer.x:0);
 const dy=(+phase?.y||0)-(o.align===false?layer.y:0);
 const angle=-(+o.angle||0)-layer.q*90;
 pattern.setTransform(new DOMMatrix().translate(x+dx*ratio,y+dy*ratio).scale(layer.flip?-1:1,1).rotate(angle).scale(size));
 return pattern
}
function effectReferences(fx){
 return [fx?.patternOverlay?.pattern,...(fx?.stroke||[]).map(st=>st.pattern)].filter(ref=>ref?.id)
}
function validTile(p){
 return p&&typeof p.id==='string'&&typeof p.name==='string'&&typeof p.data==='string'&&
  !!p.bounds&&validSize(p.bounds.w,p.bounds.h)&&p.data.length===4*Math.ceil(p.bounds.w*p.bounds.h*4/3)
}
function readEffectPatterns(l,file,warnings){
 const refs=effectReferences(l.psdEffects);
 if(!refs.length)return;
 for(const ref of refs){
  const original=file.patterns?.find(p=>p.id===ref.id);
  if(original){
   const p=psdAsset(original);
   if(validTile(p)){
    const list=l.fxPatterns??=[];
    if(!list.includes(p))list.push(p);
    continue
   }
  }
  if(!effectTile(l,ref.id))warnings.add('文件缺少部分图案资源，已保留样式引用')
 }
}
function packEffectPatterns(l,assets){
 return l.fxPatterns?.map(p=>{
  const n=assets.indexOf(p);return n<0?assets.push(p)-1:n
 })
}
function restoreEffectPatterns(keys,assets){
 if(!Array.isArray(keys)||keys.length>500)throw Error('图层图案列表无效');
 return keys.map(key=>{
  const p=Number.isInteger(key)&&assets?.[key];
  if(!validTile(p))throw Error('图层图案资源无效');
  return p
 })
}
function writeEffectPatterns(l,out,warnings){
 for(const ref of effectReferences(l.psdEffects)){
  if(out.patterns?.some(p=>p.id===ref.id))continue;
  const p=effectTile(l,ref.id);
  if(!p){warnings.add('未找到部分图案资源，已保留样式引用');continue}
  const {name,id,x,y,bounds}=p;
  const data=p.data?psdStringBytes(p.data):new Uint8Array(ctx(tileCanvas(p)).getImageData(0,0,bounds.w,bounds.h).data);
  (out.patterns??=[]).push({name,id,x,y,bounds,data})
 }
}
