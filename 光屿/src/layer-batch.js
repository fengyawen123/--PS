function roomForLayers(n){
 return boards.reduce((count,b)=>count+b.layers.length,0)+n<=500
}

// Build a plan without allocating ids or touching history. A clipping stack
// can be duplicated/deleted as a unit only. Check siblings at every depth,
// since the base or a clipped item may itself be a folder.
function layerBatchPlan(k,ls){
 if(ls.length<2||!ls.every(canPickLayer))return;
 const chosen=new Set(ls);
 if(chosen.size!==ls.length||!ls.every(l=>doc.layers.includes(l)))return;
 if(k==='fxPaste')return styleClipboard?.effects&&chosen;
 if(k==='fxClear')return ls.some(l=>l.psdEffects)&&chosen;
 if(k!=='duplicate'&&k!=='delete')return;
 if(k==='delete'&&!doc.layers.some(l=>!chosen.has(l)&&!l.psdReference&&!l.psdAdjustment))return;
 const folders=new Set();
 let valid=true;
 function complete(node){
  if(node.layer)return chosen.has(node.layer);
  let all=true;
  for(const {base,clips} of clippingRuns(node.children)){
   const full=complete(base);
   if(!full)all=false;
   if(full&&(base.layer?.psdClipping||base.folder?.clipping))valid=false;
   for(const clip of clips)if(complete(clip)!==full)valid=false;
  }
  if(all&&node.folder)folders.add(node.folder);
  return all
 }
 complete({children:layerTree(doc.layers)});
 if(!valid)return;
 if(k==='duplicate'&&!roomForLayers(ls.length))return;
 return {chosen,folders}
}
function canLayerBatch(k,ls){return !!layerBatchPlan(k,ls)}

// Copy complete subtrees with independent folder ids and layer ids, but
// share immutable image/mask buffers like snapshots and single duplicates.
// In a partially selected folder, insert copies inside that same folder.
function duplicateLayerSet({chosen,folders}){
 const clones=new Map(),insertions=new Map(),copies=[];
 for(const l of doc.layers){
  if(!chosen.has(l))continue;
  let parent;
  const groups=l.groups?.map(f=>{
   if(!folders.has(f)){parent=f;return f}
   if(!clones.has(f))clones.set(f,{...f,id:++uid,name:f.name+' 副本'});
   return clones.get(f)
  });
  const copy={...l,id:++uid,adj:[...l.adj],groups,name:l.name+' 副本'};
  if(!insertions.has(parent))insertions.set(parent,{layers:[]});
  const block=insertions.get(parent);
  block.after=l;block.layers.push(copy);copies.push(copy)
 }
 for(const {after,layers} of insertions.values())
  doc.layers.splice(doc.layers.indexOf(after)+1,0,...layers);
 pickMembers(copies,copies.at(-1))
}
function runLayerBatch(k,ls){
 const plan=layerBatchPlan(k,ls);
 if(!plan)return false;
 if(k==='duplicate')duplicateLayerSet(plan);
 else if(k==='delete'){
  const at=doc.layers.findIndex(l=>plan.chosen.has(l));
  doc.layers=doc.layers.filter(l=>!plan.chosen.has(l));
  const next=doc.layers.slice(0,at).findLast(canPickLayer)||doc.layers.find(canPickLayer)
    ||doc.layers.find(l=>!l.psdReference&&!l.psdAdjustment);
  selectOnCanvas(next)
 }else for(const l of ls){
  if(k==='fxPaste'){
   l.psdEffects=structuredClone(styleClipboard.effects);
   l.fxPatterns=styleClipboard.patterns
  }else delete l.psdEffects
 }
 commit({duplicate:'复制所选图层',delete:'删除所选图层',fxPaste:'粘贴图层样式',fxClear:'清除图层样式'}[k]);
 return true
}
