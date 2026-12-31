// PSD bridge. Layer order in both ag-psd and this editor is bottom to top.
// Keep the original colour pixels separate from Photoshop's user mask channel.
const psdMaxBytes = 128 * 1024 * 1024;
const psdMaxPixels = 80000000;
const psdLimitMessage = 'PSD 文件不能超过 128 MiB，请减小图像或合并部分图层';
const psdSizeMessage = '单层或画布超限，最长边 12000 px，最多 2400 万像素';
const psdLayerMessage = 'PSD 最多支持 500 个图层，图层与蒙版合计不超过 8000 万像素';

function psdCheckHeader(buf,embedded=false) {
  if (buf.byteLength > psdMaxBytes) throw Error(psdLimitMessage);
  const h = new DataView(buf);
  if (buf.byteLength < 26 || h.getUint32(0) !== 0x38425053)
    throw Error('无法识别 PSD 文件，请检查文件格式');
  if (h.getUint16(4) !== 1 && !(embedded && h.getUint16(4)===2)) throw Error('暂不支持 PSB，请另存为 PSD');
  if (!validSize(h.getUint32(18), h.getUint32(14))) throw Error(psdSizeMessage);
  if (h.getUint16(22) !== 8 || h.getUint16(24) !== 3)
    throw Error('请先将 PSD 转换为 RGB 颜色、8 位/通道');
}

function psdModeIn(mode, warnings) {
  const name = mode === 'normal' ? 'source-over' : (mode || 'normal').replaceAll(' ', '-');
  if (Object.hasOwn(modes, name)) return name;
  warnings.add('未支持的混合模式已改为普通模式');
  return 'source-over';
}

function psdMaskIn(record, m, src, warnings, left=record.left, top=record.top) {
  // Photoshop stores a potentially cropped, offset rectangle plus a default
  // value for pixels outside it. Our editor uses a full layer-local alpha map.
  const mask = cn(src.width, src.height);
  const g = ctx(mask);
  g.fillStyle = m.defaultColor === 255 ? 'white' : 'black';
  g.fillRect(0, 0, mask.width, mask.height);
  const bitmap = m === record.mask ? agPsd.getLayerMaskCanvas(record) : agPsd.getLayerRealMaskCanvas(record);
  if (bitmap) {
    const dx = (m.left || 0) - (m.positionRelativeToLayer ? 0 : left);
    const dy = (m.top || 0) - (m.positionRelativeToLayer ? 0 : top);
    g.drawImage(bitmap, dx, dy);
  } else if (m.right > m.left && m.bottom > m.top) {
    warnings.add('缺少蒙版像素，已使用该蒙版的默认颜色');
  }
  const data = g.getImageData(0, 0, mask.width, mask.height);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i + 3] = d[i];
    d[i] = d[i + 1] = d[i + 2] = 255;
  }
  g.putImageData(data, 0, 0);
  const feather = Number.isFinite(m.userMaskFeather) ? m.userMaskFeather : 0;
  if (feather > 100) warnings.add('蒙版羽化半径已限制为 100 px');
  return {
    mask, maskDisabled: !!m.disabled,
    density: Math.round((m.userMaskDensity ?? 1) * 100),
    feather: clamp(feather, 0, 100)
  };
}

// Read a real artboard's PSD rectangle, never infer cuts from empty pixels,
// layer names or folder bounds. The source may have negative coordinates.
function psdFrame(item) {
  const r=item.artboard?.rect;
  if (!r || !item.children) return null;
  const [bx,by,right,bottom]=[r.left,r.top,r.right,r.bottom].map(Math.round);
  if (![bx,by,right,bottom].every(n=>Number.isFinite(n)&&Math.abs(n)<=10000000)
      || !validSize(right-bx,bottom-by)) throw Error('画板「'+item.name+'」尺寸无效或超限');
  return {bx,by,w:right-bx,h:bottom-by};
}

async function importPSD(buf, name, {embedded=false}={}) {
  psdCheckHeader(buf,embedded);
  const warnings = psdWarnings(), list = [];
  let file, pixelsUsed=0, records=0, composite, active=-1;
  try {
    file=agPsd.readPsd(buf,{
      useRawData:true, skipThumbnail:true, skipLinkedFilesData:false,
      imageResourcesWhitelist:['resolutionInfo','iccProfile','layerSelectionIds'],
      totalMemoryLimit:256*1024*1024
    });
  } catch (e) { throw Error('PSD 结构异常或超出内存限制，请检查原文件'); }
  const resources=file.imageResources||{}, selected=resources.layerSelectionIds||[];
  const psdResources={resolutionInfo:resources.resolutionInfo};
  if (resources.iccProfile?.length) psdResources.icc=await blobData(new Blob([resources.iccProfile]));
  const children=file.children||[], artboards=children.filter(psdFrame);
  readPathTypeMetadata(children);
  await psdMatchFonts(children);
  const outside=children.filter(i=>!i.artboard || !i.children);
  const count=()=>{if(++records>500)throw Error(psdLayerMessage)};
  function checkBudget(w,h,mask=false) {
    if (!validSize(w,h)) throw Error(psdSizeMessage);
    if (pixelsUsed+w*h*(mask?2:1)>psdMaxPixels) throw Error(psdLayerMessage);
  }
  function checkMask(m) {
    if (m && m.right>m.left && m.bottom>m.top && !validSize(m.right-m.left,m.bottom-m.top))
      throw Error(psdSizeMessage);
  }
  function readBoard(root,items,loose=false) {
    const frame=root?psdFrame(root):{bx:0,by:0,w:file.width,h:file.height};
    const b={...frame,name,title:root?String(root.name||'画板 '+(list.length+1)):loose?'画板外图层':'画板 1',
      layers:[],psdResources};
    if (root) {
      count();
      b.psdArtboard={...root.artboard,backgroundType:root.artboard.backgroundType??3,
        hidden:!!root.hidden,opened:root.opened!==false};
      if (selected.includes(root.id)) active=list.length;
    }
    warnings.at(b);
    let needsReference=false;
    const warn=s=>{warnings.add(s);needsReference=true};
    if (root&&(root.mask||root.effects||root.opacity<1||root.vectorMask))
      warn('画板本身的蒙版、透明度或样式可能与原稿不同');
    function walk(nodes,groups=[]) {
      if (groups.length>50) throw Error('PSD 图层组嵌套过深');
      for(const item of nodes) {
        count();
        const label=String(item.name||'图层 '+records);
        warnings.at(b,{name:label},groups);
        const opacity=(item.opacity??1)*(item.fillOpacity??1);
        const lock=!!(item.protected?.all||item.protected?.composite||item.protected?.position||item.transparencyProtected);
        if(selected.includes(item.id)) active=list.length;
        // ag-psd spells the PSD clbl property "blendClippendElements".
        // Preserve explicit false even though this renderer always isolates clips.
        if(item.blendClippendElements===false)
          warn('已保留独立混合的剪贴设置，当前按组混合预览');
        if(item.children) {
          const blendMode=item.blendMode||'pass through';
          const f={id:++uid,name:label,visible:!item.hidden,opened:item.opened!==false,
            opacity,lock,blendMode,mode:blendMode==='pass through'?'source-over':psdModeIn(blendMode,warnings)};
          if(item.mask){
            checkMask(item.mask);checkBudget(b.w,b.h);
            try {
              Object.assign(f,psdMaskIn(item,item.mask,{width:b.w,height:b.h},warnings,frame.bx,frame.by));
              pixelsUsed+=b.w*b.h;
            } catch(e) {warn('部分组蒙版无法读取');}
          }
          if(item.vectorMask||item.effects||(blendMode==='pass through'&&opacity<1))
            warn('部分组混合、组样式或矢量效果可能与原稿不同');
          if(item.effects)f.effects=item.effects;
          if(item.clipping)f.clipping=true;
          if(item.blendClippendElements!=null)f.psdBlendClips=item.blendClippendElements;
          warnings.identify(f.id,true);
          walk(item.children,[...groups,f]);
          continue;
        }
        const note=psdAdjustmentNote(item.adjustment);
        if(note)warn(note);
        if(item.placedLayer)for(const note of smartRenderNotes(item.placedLayer))warn(note);
        if(needsEffectReference(item.effects)||item.smartFilters)
          warn('图层样式或智能滤镜在光屿中的显示可能与原稿不同');
        const width=item.right-item.left, height=item.bottom-item.top;
        const m=item.mask?.fromVectorData&&item.vectorMask?item.realMask:item.mask||item.realMask;
        checkMask(m);
        if(width&&height)checkBudget(width,height,m);
        let src;
        try {if(!item.adjustment)src=agPsd.getLayerCanvas(item);}
        catch(e){warn('部分图层像素无法解码');}
        const props={alpha:Math.round(opacity*100),visible:!item.hidden,lock,
          mode:psdModeIn(item.blendMode||'normal',warnings)};
        if(groups.length)props.groups=groups;
        if(item.clipping)props.psdClipping=true;
        if(item.blendClippendElements!=null)props.psdBlendClips=item.blendClippendElements;
        if(item.effects){props.psdEffects=item.effects;readEffectPatterns(props,file,warnings)}
        if(item.adjustment)props.psdAdjustment=item.adjustment;
        if(props.mode==='source-over'&&item.blendMode&&item.blendMode!=='normal')needsReference=true;
        let dx=0,dy=0;
        if(item.text){
          const text=psdReadText(item,src,warnings);
          src=text.src;dx=text.offsetX||0;dy=text.offsetY||0;
          props.text=text.text;props.psdText=text.psdText;
        }
        if(item.placedLayer||item.vectorFill||item.vectorMask||item.vectorStroke){
          const special=psdReadSpecial(file,item,src,warnings);
          src=special.src;props.psdSpecial=special.psdSpecial;
        }
        if(item.adjustment){
          // Adjustment records have no useful color channels. A cropped mask
          // still needs a plane in board coordinates for edits and transforms.
          dx=frame.bx-(item.left||0);dy=frame.by-(item.top||0);
          if(m||item.vectorMask){
            checkBudget(b.w,b.h,m);
            src=cn(b.w,b.h);
          }
          if(props.psdSpecial)Object.assign(props.psdSpecial,{left:frame.bx,top:frame.by});
        }
        if(!src){
          if(!item.adjustment&&(item.text||item.placedLayer||item.vectorFill||width*height))
            warn('部分图层缺少预览像素，已保留透明占位层');
          src=cn(1,1);
        }
        checkBudget(src.width,src.height,m);
        pixelsUsed+=src.width*src.height*(m?2:1);
        // Decode the mask in file coordinates first. Only the editable
        // layer origin changes when crossing into board-local coordinates.
        if(m){
          try {
            const anchor=item.adjustment?[frame.bx,frame.by]:[];
            Object.assign(props,psdMaskIn(item,m,src,warnings,...anchor));
          }
          catch(e){warn('部分蒙版无法解码，已保留原始图层像素');}
        }
        const l=layer(src,label,(item.left||0)+dx-frame.bx,(item.top||0)+dy-frame.by,props);
        if(l.psdSpecial)l.vector=editablePSDPath(l);
        warnings.identify(l.id);
        b.layers.push(l);
        if(selected.includes(item.id))b.last=l.id;
      }
    }
    walk(items);
    warnings.at(b);
    if(!root&&!b.layers.length || needsReference){
      if(composite===undefined){
        try{composite=agPsd.getCompositeCanvas(file)||null;}catch(e){composite=null;}
      }
      if(!root&&!b.layers.length&&!loose){
        if(!composite)throw Error('PSD 中没有可读取的图层或合成预览');
        b.layers.push(layer(composite,'合成图像'));
        warnings.add('已按单层合成图像打开');
      }else if(composite&&!loose&&records<500&&pixelsUsed+b.w*b.h<=psdMaxPixels){
        const ref=cn(b.w,b.h);ctx(ref).drawImage(composite,-frame.bx,-frame.by);
        b.layers.push(layer(ref,'PSD 合成参考',0,0,{visible:false,lock:true,psdReference:true}));
        records++;pixelsUsed+=b.w*b.h;
        warnings.add('已添加隐藏的「PSD 合成参考」图层供对照');
      }
    }
    if(!b.layers.length)b.layers.push(layer(cn(1,1),'空白图层'));
    b.last??=b.layers.findLast(l=>!l.psdAdjustment&&layerVisible(l)&&!layerLocked(l)&&!l.groups?.some(f=>!f.opened))?.id
             ??b.layers.findLast(layerVisible)?.id??b.layers[0].id;
    if(loose){
      b.psdOutside=true;
      b.bx=Math.max(...list.map(other=>other.bx+other.w))+120;
      warnings.add('画板外的图层放在独立区域，导出整个 PSD 时仍写回文档顶层');
    }
    list.push(b);
  }
  for(const a of artboards)readBoard(a,a.children);
  if(!artboards.length||outside.length)readBoard(null,outside,artboards.length>0);
  if(active<0)active=0;
  rememberPathEngine(file,list);
  return {doc:list[active],boards:list,active,warnings:[...warnings],report:warnings.report};
}

function psdLocalCanvas(l, mask) {
  // Bake transforms, but keep the layer's extent (including off-canvas pixels).
  const canvas = cn(l.w, l.h);
  const g = ctx(canvas);
  g.translate(l.w / 2, l.h / 2);
  g.rotate(l.q * Math.PI / 2);
  if (l.flip) g.scale(-1, 1);
  const [w, h] = l.q % 2 ? [l.h, l.w] : [l.w, l.h];
  g.drawImage(mask || pixels(l), -w / 2, -h / 2, w, h);
  if (mask) {
    // Only alpha matters, even if brush strokes left other RGB values behind.
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = 'white';
    g.fillRect(-w / 2, -h / 2, w, h);
    g.globalCompositeOperation = 'destination-over';
    g.fillStyle = 'black';
    g.fillRect(-w / 2, -h / 2, w, h);
  }
  return canvas;
}

// "Export current board" deliberately creates a standalone document. The
// workspace command produces native Photoshop artboard groups in one PSD.
async function exportPSD(board) { return writePSDFile([board],false); }
async function exportWorkspacePSD(list) { return writePSDFile(list,true); }

function writePSDFile(list,workspace) {
  if (!list.length) throw Error('没有可导出的画板');
  const frames=workspace?list.filter(b=>!b.psdOutside):list;
  if(!frames.length) return writePSDFile(list,false);
  const x0=workspace?Math.min(...frames.map(b=>round(b.bx))):0;
  const y0=workspace?Math.min(...frames.map(b=>round(b.by))):0;
  const width=workspace?Math.max(...frames.map(b=>round(b.bx)+b.w))-x0:frames[0].w;
  const height=workspace?Math.max(...frames.map(b=>round(b.by)+b.h))-y0:frames[0].h;
  if(!validSize(width,height))throw Error(workspace?'整个 PSD 的范围过大，请缩小画板间距或使用批量导出。':psdSizeMessage);
  const warnings=psdWarnings();
  let currentBoard;
  let total=0, records=workspace?frames.length:0, nextID=0;
  for(const b of list){
    if(!validSize(b.w,b.h))throw Error(psdSizeMessage);
    const folders=new Set();
    for(const l of b.layers){
      if(!validSize(l.w,l.h))throw Error(psdSizeMessage);
      total+=l.w*l.h*(l.mask?2:1);
      records++;
      for(const g of l.groups||[]) if(!folders.has(g)){
        folders.add(g);records++;
        if(g.mask)total+=g.mask.width*g.mask.height;
      }
    }
  }
  if(records>500||total>psdMaxPixels)throw Error(psdLayerMessage);
  const canvas=cn(width,height), g=ctx(canvas);
  const out={width,height,canvas,children:[],imageResources:{}};
  out.engineData=pathTypeEngine(list);
  const res=frames[0].psdResources;
  if(res?.resolutionInfo)out.imageResources.resolutionInfo=res.resolutionInfo;
  if(res?.icc)out.imageResources.iccProfile=psdStringBytes(res.icc);
  if(workspace)out.artboards={count:frames.length,docDefaultNewArtboardBackgroundType:3};

  function writeNode(node,x,y) {
    if(node.folder){
      const f=node.folder;
      const item={id:++nextID,name:f.name,opened:f.opened,hidden:!f.visible,opacity:f.opacity,
        blendMode:f.blendMode,children:node.children.map(n=>writeNode(n,x,y))};
      if(f.lock)item.protected={all:true};
      if(f.effects)item.effects=f.effects;
      if(f.clipping)item.clipping=true;
      if(f.psdBlendClips!=null)item.blendClippendElements=f.psdBlendClips;
      if(f.mask){
        const dummy={w:f.mask.width,h:f.mask.height,q:0};
        item.mask={left:x,top:y,defaultColor:0,disabled:!!f.maskDisabled,canvas:psdLocalCanvas(dummy,effectiveMask(f))};
      }
      return item;
    }
    const l=node.layer;
    warnings.at(currentBoard,l);
    psdLayerWarnings(l,warnings);
    const top=y+round(l.y),left=x+round(l.x);
    const item={id:++nextID,name:String(l.name),top,left,canvas:l.psdAdjustment&&!l.psdChanged?undefined:psdLocalCanvas(l,null),
      opacity:clamp(l.alpha/100,0,1),hidden:!l.visible,
      blendMode:l.mode==='source-over'?'normal':l.mode.replaceAll('-',' ')};
    if(l.lock) {
      item.transparencyProtected=true;
      item.protected={all:true,transparency:true,composite:true,position:true};
    }
    if(l.mask)item.mask={top,left,defaultColor:0,disabled:!!l.maskDisabled,canvas:psdLocalCanvas(l,effectiveMask(l))};
    if(l.psdEffects){item.effects=l.psdEffects;writeEffectPatterns(l,out,warnings)}
    if(l.psdClipping)item.clipping=true;
    if(l.psdBlendClips!=null)item.blendClippendElements=l.psdBlendClips;
    if(l.psdAdjustment&&!l.psdChanged)item.adjustment=l.psdAdjustment;
    if(l.text)psdWriteText(l,item,warnings,out.engineData);
    if(l.vector&&(!l.psdSpecial||l.psdChanged))writeVectorPSD(l,item);
    else if(l.psdSpecial)psdWriteSpecial(l,item,out,warnings);
    return item;
  }
  for(const b of list){
    currentBoard=b;
    const isArtboard=workspace&&!b.psdOutside;
    const left=(isArtboard?round(b.bx):0)-x0,top=(isArtboard?round(b.by):0)-y0;
    const children=layerTree(b.layers.filter(l=>!l.psdReference||l.visible)).map(n=>writeNode(n,left,top));
    if(isArtboard) {
      const {hidden=false,opened=true,...settings}=b.psdArtboard||{};
      const item={id:++nextID,name:b.title,hidden,opened,blendMode:'normal',children,
        artboard:{backgroundType:3,...settings,rect:{left,top,right:left+b.w,bottom:top+b.h}}};
      out.children.push(item);
      if(b===doc)out.imageResources.layerSelectionIds=[item.id];
    }else{
      if(b.psdArtboard?.backgroundType&&b.psdArtboard.backgroundType!==3){
        const bg=cn(b.w,b.h);
        paintStack(ctx(bg),{...b,layers:[]});
        children.unshift({id:++nextID,name:'画板背景',canvas:bg});
      }
      out.children.push(...children);
    }
    // Clip only the merged preview. Save the complete untrimmed source channels.
    const c=cn(b.w,b.h);paintStack(ctx(c),b);g.drawImage(c,left,top);c.width=c.height=0;
  }
  const bytes=agPsd.writePsdUint8Array(out,{
    noBackground:true,compress:false,trimImageData:false,invalidateTextLayers:!out.engineData
  });
  if(bytes.byteLength>psdMaxBytes)throw Error(psdLimitMessage);
  return {blob:new Blob([bytes],{type:'image/vnd.adobe.photoshop'}),warnings:[...warnings],report:warnings.report};
}
