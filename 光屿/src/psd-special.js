// Photoshop coordinates belong to the source PSD, even for layers in artboards.
// Keep immutable descriptors alongside the cache. Linked data is shared by all
// instances and is never fetched from an external path.
const psdAssetCache = new WeakMap(), psdOutputAssets = new WeakMap();
const psdPathCache = new WeakMap();

function psdInstanceID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Some WebKit versions do not expose randomUUID for local files.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = b[6] & 15 | 64;
  b[8] = b[8] & 63 | 128;
  return Array.from(b,(v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('');
}
function psdBytesString(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let result = '';
  // A multiple of three avoids base64 padding between chunks.
  for (let i = 0; i < bytes.length; i += 24576)
    result += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)));
  return result;
}
function psdStringBytes(value) {
  return Uint8Array.fromBase64 ? Uint8Array.fromBase64(value) :
    Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
function psdAsset(record) {
  if (!psdAssetCache.has(record))
    psdAssetCache.set(record, {...record, data: record.data && psdBytesString(record.data)});
  return psdAssetCache.get(record);
}
function psdPackSpecial(s, assets) {
  if (!s) return;
  function index(asset) {
    const i = assets.indexOf(asset);
    return i < 0 ? assets.push(asset) - 1 : i;
  }
  return {...s, asset:s.asset && index(s.asset), patterns:s.patterns?.map(index)};
}
function psdRestoreSpecial(s, assets) {
  if (!s) return;
  function get(i) {
    const asset = Number.isInteger(i) && assets?.[i];
    if (!asset || typeof asset.id !== 'string' || (asset.data != null && typeof asset.data !== 'string'))
      throw Error('项目的 PSD 资源无效');
    return asset;
  }
  const validPath=path=>Array.isArray(path?.knots) && path.knots.every(k=>
    Array.isArray(k?.points) && k.points.length===6 && k.points.every(Number.isFinite));
  if (![s.left,s.top].every(Number.isFinite) ||
      (s.vectorMask && !(Array.isArray(s.vectorMask.paths) && s.vectorMask.paths.every(validPath))))
    throw Error('项目的 PSD 图层数据无效');
  return {...s, asset:s.asset == null ? undefined : get(s.asset), patterns:s.patterns?.map(get)};
}

// A component can consist of multiple subpaths; Photoshop uses an omitted
// operation to mean "continue the previous path", including interior holes.
function psdPathMask(s,w,h,strokePath) {
  const mask = s.vectorMask, c = cn(w,h), g = ctx(c);
  if (!mask || mask.disable) {
    g.fillRect(0,0,w,h);
    return c;
  }
  const parts = [];
  for (const sub of mask.paths) {
    if (!sub.knots.length) continue;
    if (sub.operation || !parts.length)
      parts.push({path:new Path2D(), op:sub.operation, rule:sub.fillRule === 'non-zero' ? 'nonzero' : 'evenodd'});
    const path = parts.at(-1).path;
    const points = sub.knots;
    let p = points[0].points;
    path.moveTo(p[2],p[3]);
    for (let i=1; i<points.length + (sub.open ? 0 : 1); i++) {
      const n = points[i % points.length].points;
      path.bezierCurveTo(p[4],p[5],n[0],n[1],n[2],n[3]);
      p = n;
    }
    if (!sub.open) path.closePath();
  }
  if ((!parts.length && mask.fillStartsWithAllPixels) || ['subtract','intersect'].includes(parts[0]?.op))
    g.fillRect(0,0,w,h);
  g.translate(-s.left,-s.top);
  for (const {path,op,rule} of parts) {
    g.globalCompositeOperation = ({subtract:'destination-out',intersect:'destination-in',exclude:'xor'})[op] || 'source-over';
    g.fill(path,rule);
    strokePath?.addPath(path);
  }
  if (mask.invert) {
    g.globalCompositeOperation='xor';
    g.fillRect(s.left,s.top,w,h);
  }
  return c;
}

// Render a vector mask independently from the pixel source. Re-exporting the
// source then leaves all of the original pixels accessible in Photoshop.
function psdVectorPixels(l,src) {
  const s = l.psdSpecial;
  if (l.psdChanged || !s?.vectorMask || s.vectorMask.disable ||
      ((s.vectorFill || s.vectorStroke) && !s.maskPreview)) return src;
  const cached = psdPathCache.get(src);
  if (cached?.s === s) return cached.c;
  const c = psdPathMask(s,src.width,src.height), g = ctx(c);
  g.globalCompositeOperation='source-in'; g.setTransform(1,0,0,1,0,0);
  g.drawImage(src,0,0);
  psdPathCache.set(src,{s,c});
  return c;
}

function psdShapeRGB(c) {
  if (c?.r != null) return [c.r,c.g,c.b];
  if (c?.fr != null) return [c.fr*255,c.fg*255,c.fb*255];
  if (c?.k != null && c.c == null) return [c.k,c.k,c.k];
}
function psdShapeColor(l) {
  const s = l.psdSpecial;
  if (l.psdChanged || s?.vectorFill?.type !== 'color' || s.vectorStroke?.strokeEnabled ||
      s.vectorStroke?.fillEnabled === false) return null;
  const rgb = psdShapeRGB(s.vectorFill.color);
  return rgb ? '#' + rgb.map(v=>clamp(Math.round(v),0,255).toString(16).padStart(2,'0')).join('') : null;
}
function psdSetShapeColor(l,hex) {
  if (!psdShapeColor(l) || !/^#[a-f\d]{6}$/i.test(hex)) return false;
  const [r,g,b] = hex.slice(1).match(/../g).map(x=>parseInt(x,16));
  const c = scaled(l.src,l.src.width,l.src.height), brush = ctx(c);
  brush.globalCompositeOperation='source-in'; brush.fillStyle=hex;
  brush.fillRect(0,0,c.width,c.height);
  l.src = c;
  l.psdSpecial = {...l.psdSpecial,vectorFill:{type:'color',color:{r,g,b}}};
  return true;
}

function psdShapePaint(g,fill,w,h) {
  if (fill?.type === 'color') {
    const rgb = psdShapeRGB(fill.color);
    return rgb && 'rgb('+rgb.join(',')+')';
  }
  if (fill?.type !== 'solid' || !fill.colorStops.length) return;
  const a = -(fill.angle || 0)*Math.PI/180;
  const x = w*(.5 + (fill.offset?.x || 0)), y = h*(.5 + (fill.offset?.y || 0));
  const len = Math.min(w/Math.abs(Math.cos(a)),h/Math.abs(Math.sin(a))) * (fill.scale || 1)/2;
  const dx = Math.cos(a)*len, dy = Math.sin(a)*len;
  const grad = fill.style === 'radial' ? g.createRadialGradient(x,y,0,x,y,len) :
    g.createLinearGradient(x-dx,y-dy,x+dx,y+dy);
  for (const stop of fill.colorStops) {
    const rgb = psdShapeRGB(stop.color);
    if (!rgb) return;
    grad.addColorStop(clamp(fill.reverse ? 1-stop.location : stop.location,0,1),'rgb('+rgb.join(',')+')');
  }
  return grad;
}

// Some writers omit the raster cache and even the layer bounds. In that case
// derive a bounded local bitmap from the vector path rather than dropping it.
function psdDrawShape(file,item,s,warnings) {
  const st = s.vectorStroke, stroke = st?.strokeEnabled, width = st?.lineWidth?.value || 1;
  let {left,top,right,bottom} = item;
  if (!(right>left && bottom>top)) {
    left=top=Infinity;right=bottom=-Infinity;
    if (!s.vectorMask?.disable && !s.vectorMask?.invert)
      for (const path of s.vectorMask?.paths || []) for (const {points} of path.knots)
        for (let i=0;i<6;i+=2) {
          left=Math.min(left,points[i]); right=Math.max(right,points[i]);
          top=Math.min(top,points[i+1]); bottom=Math.max(bottom,points[i+1]);
        }
    if (!Number.isFinite(left) || s.vectorMask?.paths[0]?.operation==='subtract') {
      left=top=0; right=file.width; bottom=file.height;
    } else {
      const pad = stroke ? width : 0;
      left=Math.floor(left-pad);top=Math.floor(top-pad);
      right=Math.ceil(right+pad);bottom=Math.ceil(bottom+pad);
    }
  }
  const w=right-left,h=bottom-top;
  if (!validSize(w,h)) return;
  const c=cn(w,h),g=ctx(c),path=new Path2D();
  const mask=psdPathMask({...s,left,top},w,h,path);
  if (s.vectorFill && st?.fillEnabled!==false) {
    const fill=psdShapePaint(g,s.vectorFill,w,h);
    if (!fill) return;
    g.drawImage(mask,0,0); g.globalCompositeOperation='source-in';
    g.fillStyle=fill; g.fillRect(0,0,w,h);
  }
  if (stroke) {
    const color=psdShapePaint(g,st.content,w,h);
    if (!color) return;
    g.globalCompositeOperation='source-over';
    g.globalAlpha=st.opacity??1;g.strokeStyle=color;g.lineWidth=width;
    g.lineJoin=st.lineJoinType||'miter'; g.lineCap=st.lineCapType||'butt';
    g.translate(-left,-top);g.stroke(path);
  }
  if (stroke || s.vectorFill?.type==='solid')
    warnings.add('无缓存的形状已从矢量路径生成预览，描边和渐变可能有差异');
  Object.assign(item,{left,top,right,bottom});
  s.left=left;s.top=top;
  return c;
}

function psdReadSpecial(file,item,src,warnings) {
  const {placedLayer,vectorFill,vectorStroke,vectorMask,vectorOrigination,usingAlignedRendering} = item;
  if (!placedLayer && !vectorFill && !vectorStroke && !vectorMask) return {src};
  const s={left:item.left||0,top:item.top||0,vectorFill,vectorStroke,vectorMask,vectorOrigination,usingAlignedRendering};
  if (placedLayer) {
    // FEid/FELS filter channels and FMsk display metadata live beside SoLd.
    // Keep their encoded bytes separate from the editable layer mask.
    const descriptor={...placedLayer};
    if(item.filterEffectsMasks?.length)descriptor.gyMasks=item.filterEffectsMasks;
    if(item.filterMask)descriptor.gyFilterMask=item.filterMask;
    if(descriptor.gyMasks||descriptor.gyFilterMask)warnings.add(smartMaskNotice);
    s.placedLayer=JSON.parse(JSON.stringify(descriptor,(_,v)=>
      v instanceof Uint8Array ? {psdBytes:psdBytesString(v)} : v));
    const asset=file.linkedFiles?.find(f=>f.id===placedLayer.id && !!f.linkedFile===!!placedLayer.external);
    if (asset && (asset.linkedFile || asset.data?.length)) {
      s.asset=psdAsset(asset);
      if (asset.linkedFile) warnings.add('外链智能对象保留原链接，光屿仅显示文件内的预览');
    } else warnings.add('部分智能对象缺少源文件，导出时只能保留像素');
  }
  for (const fill of [vectorFill,vectorStroke?.content]) if (fill?.type==='pattern') {
    const pattern=file.patterns?.find(p=>p.id===fill.id);
    if (pattern) (s.patterns??=[]).push(psdAsset(pattern));
    else warnings.add('部分形状缺少图案资源，导出时只能保留像素');
  }
  if (vectorFill || vectorStroke) {
    if (!src || item.rawData?.channels?.every(ch=>ch.id<0 || !ch.data?.length))
      src=psdDrawShape(file,item,s,warnings) || src;
    else if (item.mask?.fromVectorData && !vectorStroke?.strokeEnabled) s.maskPreview=true;
  }
  return {src,psdSpecial:s};
}

function psdWriteSpecial(l,item,outFile,warnings) {
  const s=l.psdSpecial;
  if (!s) return;
  const raster=l.psdChanged || l.filter!=='none' || l.levels || l.adj.some(Boolean);
  // Photoshop sometimes stores a full solid rectangle and a separate
  // generated mask for a shape. Emit the clipped shape cache alongside its
  // live path, so a reader that relies only on cached pixels sees the shape.
  if (!l.psdChanged && s.vectorMask && (raster || s.maskPreview)) {
    const source=pixels(l), preview=psdVectorPixels(l,source);
    if (preview!==source) item.canvas=psdLocalCanvas({...l,src:preview,levels:null,filter:'none',adj:emptyAdj()},null);
  }
  if (raster) {
    warnings.add('改过像素或调色的智能对象和矢量图层将按当前外观导出为像素');
    return;
  }
  // Apply the same local transform as the cache, then translate into the
  // output document. This also handles a board moved to a new global origin.
  const m=fromLocal({...l,x:item.left,y:item.top}).translate(-s.left,-s.top);
  const points=values=>{
    const result=[];
    for (let i=0;i<values.length;i+=2) {
      const p=m.transformPoint({x:values[i],y:values[i+1]});
      result.push(p.x,p.y);
    }
    return result;
  };
  if (!psdOutputAssets.has(outFile)) psdOutputAssets.set(outFile,{links:new Map(),instances:new Set()});
  const {links,instances}=psdOutputAssets.get(outFile);
  if (s.placedLayer) {
    const p=JSON.parse(JSON.stringify(s.placedLayer),(_,v)=>
      typeof v?.psdBytes === 'string' ? psdStringBytes(v.psdBytes) : v);
    if (!s.asset || p.transform?.length!==8 || !p.transform.every(Number.isFinite) ||
        !(p.warp || (p.width>0 && p.height>0)) || !['raster','vector','unknown','image stack'].includes(p.type)) {
      warnings.add('源文件或变换信息不完整的智能对象将导出为像素');
    } else {
      if (!links.has(s.asset)) {
        const list=outFile.linkedFiles??=[];
        let id=s.asset.id.toLowerCase();
        if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(id) || list.some(f=>f.id===id))
          id=psdInstanceID();
        list.push({...s.asset,id,data:s.asset.data && psdStringBytes(s.asset.data)});
        links.set(s.asset,id);
      }
      p.id=links.get(s.asset);
      if (!p.placed || instances.has(p.placed)) p.placed=psdInstanceID();
      instances.add(p.placed);
      p.transform=points(p.transform);
      if (p.nonAffineTransform) p.nonAffineTransform=points(p.nonAffineTransform);
      if(p.filter&&p.gyMasks?.length)item.filterEffectsMasks=p.gyMasks;
      if(p.filter&&p.gyFilterMask)item.filterMask=p.gyFilterMask;
      delete p.gyMasks;delete p.gyFilterMask;
      item.placedLayer=p;
    }
  }
  if (!s.vectorFill && !s.vectorStroke && !s.vectorMask) return;
  if ([s.vectorFill,s.vectorStroke?.content].some(f=>f?.type==='pattern' && !s.patterns?.some(p=>p.id===f.id))) {
    warnings.add('缺少图案资源的形状将导出为像素');
    return;
  }
  for (const p of s.patterns || []) {
    const patterns=outFile.patterns??=[];
    if (!patterns.some(a=>a.id===p.id)) patterns.push({...p,data:psdStringBytes(p.data)});
  }
  if (s.vectorMask) item.vectorMask={...s.vectorMask, paths:s.vectorMask.paths.map(path=>({
    ...path,knots:path.knots.map(k=>({...k,points:points(k.points)}))
  }))};
  if (s.vectorFill) item.vectorFill=s.vectorFill;
  if (s.vectorStroke) item.vectorStroke=s.vectorStroke;
  if (s.usingAlignedRendering!==undefined) item.usingAlignedRendering=s.usingAlignedRendering;
  if (s.vectorOrigination) item.vectorOrigination={keyDescriptorList:s.vectorOrigination.keyDescriptorList.map(d=>{
    if (m.isIdentity || d.keyShapeInvalidated) return d;
    const t=m.multiply(new DOMMatrix(d.transform || [1,0,0,1,0,0]));
    return {...d,transform:[t.a,t.b,t.c,t.d,t.e,t.f]};
  })};
}

// A PSD single solid path can be edited directly with the pen. Keep the
// original descriptor for an unchanged round trip, including live properties.
function editablePSDPath(l){
 const s=l.psdSpecial,m=s?.vectorMask,t=s?.vectorStroke;
 if(!m||l.text||s.placedLayer||m.disable||m.invert||m.fillStartsWithAllPixels||
    m.paths.length!==1||s.vectorFill?.type!=='color'||l.psdChanged)return;
 const path=m.paths[0];
 if(!path.knots||path.knots.length<2||path.knots.length>16000||
    (path.operation&&path.operation!=='combine'&&path.operation!=='exclude'))return;
 const stroke=!!t?.strokeEnabled,fill=t?.fillEnabled!==false;
 if(stroke&&(t.content?.type!=='color'||t.lineDashSet?.length||
   (t.lineAlignment&&t.lineAlignment!=='center')||(t.opacity??1)!==1))return;
 if((!fill&&!stroke)||(path.open&&fill))return;
 function hex(c){
  const rgb=psdShapeRGB(c);
  return rgb?'#'+rgb.map(n=>clamp(round(n),0,255).toString(16).padStart(2,'0')).join(''):null
 }
 const fillColor=hex(s.vectorFill.color),strokeColor=hex(t?.content?.color)||fillColor;
 if(!fillColor||!strokeColor)return;
 const pts=path.knots.map(({points:[ix,iy,x,y,ox,oy]})=>vectorKnot(x-s.left,y-s.top,ix-s.left,iy-s.top,ox-s.left,oy-s.top));
 try{return restoreVector({kind:'path',points:pts,closed:!path.open,fill,stroke,fillColor,strokeColor,strokeWidth:t?.lineWidth?.value||2})}
 catch{return undefined}
}

// Write the Photoshop vector mask in document coordinates. The separate
// bitmap stays free of layer styles so readers can composite them once.
function writeVectorPSD(l,item){
 if(l.levels||l.filter!=='none'||l.adj.some(Boolean))return;
 const v=l.vector;
 const m=fromLocal({...l,x:item.left,y:item.top});
 const knots=penTransform(v.points,m).map(({ix,iy,x,y,ox,oy})=>{
  const cross=(ix-x)*(oy-y)-(iy-y)*(ox-x),dot=(ix-x)*(ox-x)+(iy-y)*(oy-y);
  return {linked:Math.abs(cross)<1e-5&&dot<0,points:[ix,iy,x,y,ox,oy]}
 });
 const solid=hex=>{
  const [r,g,b]=hex.slice(1).match(/../g).map(n=>parseInt(n,16));
  return {type:'color',color:{r,g,b}}
 };
 item.vectorMask={paths:[{open:!v.closed,operation:'combine',fillRule:'non-zero',knots}]};
 item.vectorFill=solid(v.fillColor);
 const stroke=!!v.stroke||!v.closed||!v.fill;
 if(stroke){
  const ratio=Math.min(Math.hypot(m.a,m.b),Math.hypot(m.c,m.d));
  item.vectorStroke={strokeEnabled:true,fillEnabled:v.closed&&v.fill,
    lineWidth:{value:v.strokeWidth*ratio,units:'Pixels'},lineCapType:'round',lineJoinType:'round',
    lineAlignment:'center',blendMode:'normal',opacity:1,content:solid(v.strokeColor)}
 }
}
