// Keep a flat list for existing paint tools. Every leaf also carries its path
// of immutable folder records. Never use folder names as identity.
const layerVisible = l => l.visible && !l.groups?.some(g => !g.visible);
const layerLocked = l => l.lock || l.groups?.some(g => g.lock);
function layerTree(layers) {
  const root = {children: []}, path = [root];
  for (const layer of layers) {
    const groups = layer.groups || [];
    let common = 0;
    while (common < groups.length && path[common+1]?.folder === groups[common]) common++;
    path.length = common+1;
    for (let i=common; i<groups.length; ++i) {
      const node = {folder:groups[i], children:[]};
      path.at(-1).children.push(node);
      path.push(node);
    }
    path.at(-1).children.push({layer});
  }
  return root.children;
}

// PSD clips are relative to siblings, not the previous leaf in the flat list.
// If a base is deleted or moved out of a group its first remaining child
// stands on its own. Never leak a clipping relationship across a folder.
function clippingRuns(nodes) {
  const runs=[];
  for (const node of nodes) {
    // An adjustment cannot supply a pixel silhouette. In malformed or
    // reordered stacks, display the following layer instead of losing it.
    if (runs.length && !runs.at(-1).base.layer?.psdAdjustment &&
        (node.layer?.psdClipping || node.folder?.clipping))
      runs.at(-1).clips.push(node);
    else runs.push({base:node,clips:[]});
  }
  return runs;
}

// Removing the last leaf of a folder also removes the folder. Check each
// affected level before letting clips fall through to an unrelated base.
function clippingDependents(l){
  let nodes=layerTree(doc.layers);
  for(const target of [...(l.groups||[]),l]){
    const item=nodes.find(n=>(n.folder||n.layer)===target);
    if(clippingRuns(nodes).some(r=>r.base===item&&r.clips.length)){
      if(item.layer)return 'layer';
      if(!doc.layers.some(t=>t!==l&&t.groups?.includes(target)))return 'folder'
    }
    nodes=item.children
  }
}
function remainingContent(l){
  return doc.layers.some(t=>t!==l&&!t.psdReference&&!t.psdAdjustment)
}

// Canvas blend modes always perform source-over, which increases alpha.
// For those modes only, blend on the straight RGB and restore the original
// silhouette once. Ordinary clips use source-atop with no pixel readback.
function blendClips(g,clips,drawNode) {
  const blend=clips.some(n=>(n.layer||n.folder).mode!=='source-over');
  const {width:w,height:h}=g.canvas;
  let mask;
  if (blend) {
    mask=scaled(g.canvas,w,h);
    const step=Math.max(1,Math.floor(262144/w));
    for (let y=0;y<h;y+=step) {
      const image=g.getImageData(0,y,w,Math.min(step,h-y));
      for (let i=3;i<image.data.length;i+=4) image.data[i]=255;
      g.putImageData(image,0,y);
    }
  }
  for (const n of clips) drawNode(g,n,[],blend?undefined:'source-atop');
  if (mask) {
    g.save();g.resetTransform();
    g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0);
    g.restore();mask.width=0;
  }
}

function paintStack(g,b) {
  if (b.psdArtboard?.hidden) return;
  const bg = b.psdArtboard?.backgroundType, c=b.psdArtboard?.color;
  if (bg && bg !== 3) {
    g.save();
    g.fillStyle = bg===2 ? '#000' : bg===4 && c ? 'rgb('+[c.r,c.g,c.b].join(',')+')' : '#fff';
    g.fillRect(0,0,b.w,b.h);
    g.restore();
  }
  function drawTree(context,nodes) {
    for (const {base,clips} of clippingRuns(nodes))
      drawNode(context,base,clips.filter(n=>(n.layer||n.folder).visible));
  }
  function drawNode(context,{folder:f,children,layer:l},clips,mode) {
    if (l) {
      if (!l.visible || !l.alpha) return;
      if (l.psdAdjustment&&!l.psdChanged) return paintPsdAdjustment(context,l);
      if (!clips.length) return paint(context,l,false,mode);
      // Work in the base's local coordinates, before its opacity, blend mode
      // and effects. A shadow outside the base must never become a stencil.
      const [w,h]=l.q%2?[l.h,l.w]:[l.w,l.h];
      const ratio=Math.min(1,12000/Math.max(w,h),Math.sqrt(24000000/(w*h)));
      const source=scaled(masked(l),Math.max(1,round(w*ratio)),Math.max(1,round(h*ratio)));
      const local=ctx(source);
      local.setTransform(fromLocal({...l,src:source}).inverse());
      blendClips(local,clips,drawNode);
      paint(context,l,false,mode,source);
      source.width=0;
      return;
    }
    if (!f.visible || f.opacity===0) return;
    if (!clips.length && !mode && !f.clipping && f.blendMode==='pass through' &&
        f.opacity===1 && !f.mask) return drawTree(context,children);
    // Masks and opacity are applied once, after combining the children.
    const c=cn(context.canvas.width,context.canvas.height), isolated=ctx(c);
    isolated.setTransform(context.getTransform());
    drawTree(isolated,children);
    if (clips.length) blendClips(isolated,clips,drawNode);
    if (f.mask && !f.maskDisabled) {
      isolated.globalCompositeOperation='destination-in';
      isolated.drawImage(effectiveMask(f),0,0);
    }
    context.save();context.resetTransform();
    context.globalAlpha=f.opacity;context.globalCompositeOperation=mode||f.mode;
    context.drawImage(c,0,0);context.restore();
    c.width=0;
  }
  drawTree(g,layerTree(b.layers));
}

function toggleClipping(l) {
  if (!writable(l,true)) return;
  if (!l.psdClipping) {
    let siblings=layerTree(doc.layers);
    for (const f of l.groups||[]) siblings=siblings.find(n=>n.folder===f).children;
    const i=siblings.findIndex(n=>n.layer===l);
    if (i<1||clippingRuns(siblings.slice(0,i)).at(-1).base.layer?.psdAdjustment)
      return toast('请先在同一组内的下方放置可供剪贴的内容图层');
  }
  l.psdClipping=!l.psdClipping;
  commit(l.psdClipping?'建立剪贴蒙版':'释放剪贴蒙版');
}

function mergePair(below,l) {
  if(l.psdAdjustment||below.psdAdjustment)return toast('调整图层请保留为独立图层，或合并整张画板');
  const clipped=l.psdClipping||below.psdClipping;
  if (clipped && l.groups?.at(-1)!==below.groups?.at(-1))
    return toast('请先释放剪贴蒙版，再跨组合并');
  if (below.psdClipping && !l.psdClipping)
    return toast('下方图层有剪贴蒙版，请先释放再合并');
  const c=cn(doc.w,doc.h),g=ctx(c);
  if (l.psdClipping && !below.psdClipping) {
    // Keep the folder outside the merged pair and the base blend mode live.
    paintStack(g,{layers:[{...below,groups:undefined,mode:'source-over'},{...l,groups:undefined}]});
  } else {
    paint(g,below);paint(g,l);
  }
  return layer(c,below.name,0,0,{groups:below.groups,psdClipping:!!below.psdClipping,
    mode:clipped?below.mode:'source-over'});
}

// Expanding a selected layer's path is a view change. Keep the PSD folder
// state and revision history untouched until the user explicitly toggles it.
let revealedBoard, revealedFolders=new WeakSet();
function revealLayer(l) {
  revealedBoard=doc.bid;
  revealedFolders=new WeakSet(l?.groups || []);
}
function folderShown(f) {
  return f.opened || (revealedBoard===doc.bid && revealedFolders.has(f));
}
function folderEdit(folder,changes,label) {
  const next={...folder,...changes};
  if (revealedBoard===doc.bid && revealedFolders.has(folder) && !('opened' in changes))
    revealedFolders.add(next);
  for (const l of doc.layers) if (l.groups?.includes(folder))
    l.groups=l.groups.map(f=>f===folder?next:f);
  commit(label);
}
function folderRow(f,depth) {
  const row=document.createElement('div');
  row.className='folderRow';row.dataset.folder=f.id;
  row.style.setProperty('--depth',Math.min(5,depth));
  row.innerHTML=btn('groupEye',f.visible?'Eye':'EyeOff',f.visible?'隐藏组':'显示组')+
    btn('groupFold',folderShown(f)?'ChevronDown':'ChevronRight',folderShown(f)?'折叠组':'展开组')+
    icon('FolderOpen',16)+'<span class="lname">'+esc(f.name)+'</span>'+
    btn('groupRename','Pencil','重命名组');
  row.title=f.name;
  if(!f.visible)row.classList.add('muted');
  row.onclick=e=>{
    e.stopPropagation();
    if (busy||drag) return;
    const k=e.target.closest('button')?.dataset.a;
    if(!k)return pickFolder(f,e.shiftKey);
    if(k==='groupEye')return folderEdit(f,{visible:!f.visible},'切换图层组可见性');
    if(k==='groupRename')return dialog('重命名组',input('组名','name',f.name,'text','maxlength="255"'),v=>{
      if(!v.name.trim())throw Error('请输入组名');
      folderEdit(f,{name:v.name.trim()},'重命名图层组');
    });
    if (!f.opened && folderShown(f)) { revealedFolders.delete(f);rows();return; }
    folderEdit(f,{opened:!f.opened},f.opened?'折叠图层组':'展开图层组');
  };
  return row;
}
function renderLayerTree(list,nodes,renderLeaf,depth=0) {
  function clipBadge(row) {
    const badge=document.createElement('small');
    badge.className='kind';badge.textContent='↳';badge.title='剪贴蒙版';
    row.querySelector('.lname').before(badge);
  }
  for (const node of [...nodes].reverse()) {
    if (!node.folder) {
      const row=renderLeaf(node.layer);
      if (node.layer.psdClipping) clipBadge(row);
      row.style.setProperty('--depth',Math.min(5,depth));
      if (node.layer.groups?.some(f=>!f.visible))row.classList.add('muted');
      const s=node.layer.psdSpecial;
      if(node.layer.psdAdjustment&&!node.layer.psdChanged){
        const a=node.layer.psdAdjustment, t=row.querySelector('.picture');
        const title=psdAdjustmentNames.get(a.type)||a.type;
        t.innerHTML=icon('Contrast',18);
        t.title='调整图层 · '+title;
        const flag=document.createElement('small');
        flag.className='kind';flag.textContent=psdAdjustmentNames.has(a.type)?'调整':'仅保留参数';
        flag.title=psdAdjustmentNote(a)||t.title;row.querySelector('.lname').after(flag);
      }else if (s&&!node.layer.psdChanged) {
        const label=s.placedLayer?'智能对象':s.vectorFill||s.vectorStroke?'形状':'矢量蒙版';
        const flag=document.createElement('small');
        flag.className='kind';flag.textContent=label;
        row.querySelector('.lname').after(flag);
      }
      list.append(row);
    } else {
      const row=folderRow(node.folder,depth);
      if (node.folder.clipping) clipBadge(row);
      list.append(row);
      if (folderShown(node.folder))renderLayerTree(list,node.children,renderLeaf,depth+1);
    }
  }
}
// A folder has to stay contiguous in the PSD layer stack. Reordering across
// a boundary adopts the target path instead of splitting a folder in two.
function reorderLayer(from,to) {
  const moved=doc.layers[from], target=doc.layers[to];
  moved.groups=target.groups;
  doc.layers.splice(from,1);
  doc.layers.splice(to,0,moved);
}
