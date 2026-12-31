
// Multi-board files deduplicate the source canvases shared by board copies.
// Paths, history and original-comparison buffers never leave this session.
function encodeProject(cache,workspace){
 const current=workspace?.doc||doc,stack=workspace?.boards||boards;
 const selected=workspace?.id??id;
 const images=[],psdAssets=[],indexes=new Map();let pixels=0,layerCount=0;
 function storeImage(c){
  if(indexes.has(c))return indexes.get(c);
  pixels+=c.width*c.height;
  if(pixels>80000000)throw Error('项目的独立图层和蒙版超过 8000 万像素，请先合并部分图层。');
  const data=cache?.old.get(c)||c.toDataURL();
  cache?.next.set(c,data);
  if(!data.startsWith('data:image/png;base64,'))throw Error('图层编码失败，请缩小画布。');
  indexes.set(c,images.length);images.push(data);return images.length-1
 }
 function storeGroup(f) {
  return {...f,mask:f.mask?storeImage(f.mask):undefined}
 }
 const list=stack.map(b=>({
  title:b.title,bx:b.bx,by:b.by,w:b.w,h:b.h,id:b===current?selected:b.last,
  psdArtboard:b.psdArtboard,psdResources:b.psdResources,psdOutside:b.psdOutside,
  layers:b.layers.map(l=>{
   if(++layerCount>500)throw Error('最多保存 500 个图层，请先合并部分图层。');
   return {...l,groups:l.groups?.map(storeGroup),fxPatterns:packEffectPatterns(l,psdAssets),psdSpecial:psdPackSpecial(l.psdSpecial,psdAssets),src:storeImage(l.src),mask:l.mask?storeImage(l.mask):undefined}
  })
 }));
 return {format:'guangyu-2',nativePathEngine:pathTypeEngine(stack),name:current.name,active:stack.indexOf(current),gap:workspace?.boardGap??boardGap,boards:list,images,psdAssets}
}
async function restore(file,install=fn=>fn()){
 // Validate descendants before touching the current project. Restoring
 // older one-level drafts (which had no draftChanged flag) is supported.
 const stack=[];
 for(let data=JSON.parse(await file.text());data;data=data.smartDraft){
  const entry=await decodeProject(data);
  if(data.smartDraft){
   const board=entry.boards[entry.active];
   const target=board.layers.find(l=>l.id===board.last);
   if(!smartLayer(target)||!target.psdSpecial.asset?.data)throw Error('智能对象草稿缺少父图层或嵌入内容')
  }
  stack.push({...entry,recovered:data.draftChanged!==false})
 }
 if(!stack.length)throw Error('项目数据无效');
 install(()=>{
  const [root,...children]=stack;
  openWorkspace(root.boards,root.active,root.gap);
  if(children.length){
   dirty=true;
   for(const child of children){
    smartEnter(cur(),child);
    dirty=child.recovered
   }
   syncWindow()
  }
 })
}
async function decodeProject(p){
 const legacy=p.format==='guangyu-1',list=legacy?[p]:p.boards;
 if(!legacy&&(p.format!=='guangyu-2'||!Array.isArray(p.images)))throw Error('不支持此项目版本');
 if(!Array.isArray(list)||!list.length||list.length>500)throw Error('项目画板数据无效');
 let count=0,total=0;const sources=new Map(),loaded=[];
 async function getImage(key){
  if(!legacy&&(!Number.isInteger(key)||key<0||key>=p.images.length))throw Error('缺少图层资源');
  if(!legacy&&sources.has(key))return sources.get(key);
  const data=legacy?key:p.images[key];
  if(typeof data!=='string'||!data.startsWith('data:image/png;base64,'))throw Error('项目图片格式错误');
  const img=await decode(data);
  total+=img.width*img.height;if(total>80000000)throw Error('项目图层像素超限');
  if(!legacy)sources.set(key,img);
  return img
 }
 for(const [i,b] of list.entries()){
  if(!validSize(b.w,b.h)||!Array.isArray(b.layers)||!b.layers.length||(!legacy&&![b.bx,b.by].every(Number.isFinite)))throw Error('画板信息无效');
  const ls=[],folders=new Map();let selected;
  async function loadPath(path){
   if(!Array.isArray(path)||path.length>50)throw Error('图层组数据错误');
   const result=[];
   for(const f of path){
    if(!f||!Number.isInteger(f.id)||typeof f.name!=='string'||!Object.hasOwn(modes,f.mode)||!Number.isFinite(f.opacity))throw Error('图层组无效');
    if(!folders.has(f.id)){
     const folder={...f,id:++uid,opacity:clamp(f.opacity,0,1)};
     const t=f.maskPlacement;
     if(t&&(![t.x,t.y,t.sx,t.sy].every(Number.isFinite)||t.sx<=0||t.sy<=0))
      throw Error('组蒙版位置无效');
     if(f.mask!=null)folder.mask=await getImage(f.mask);
     folders.set(f.id,folder)
    }
    result.push(folders.get(f.id))
   }
   return result
  }
  for(const a of b.layers){
   if(++count>500||a.w<1||a.h<1||![0,1,2,3].includes(a.q)||!Object.hasOwn(filters,a.filter)||!Object.hasOwn(modes,a.mode)||![a.x,a.y,a.w,a.h,a.alpha].every(Number.isFinite)||!Array.isArray(a.adj)||a.adj.length!==5||!a.adj.every(Number.isFinite))throw Error('图层数据错误');
   const l=layer(await getImage(a.src),String(a.name),a.x,a.y,{w:a.w,h:a.h,visible:!!a.visible,lock:!!a.lock,alpha:clamp(a.alpha,0,100),mode:a.mode,adj:a.adj,filter:a.filter,q:a.q,flip:!!a.flip,text:a.text});
   if(a.groups)l.groups=await loadPath(a.groups);
   if(a.vector&&!a.text)l.vector=restoreVector(a.vector);
   if(a.psdText&&a.text)l.psdText=a.psdText;
   if(a.fxPatterns)l.fxPatterns=restoreEffectPatterns(a.fxPatterns,p.psdAssets);
   if(a.psdSpecial)l.psdSpecial=psdRestoreSpecial(a.psdSpecial,p.psdAssets);
   for(const key of ['psdEffects','psdClipping','psdAdjustment','psdChanged','psdReference'])if(a[key])l[key]=a[key];
   if(a.psdBlendClips!=null)l.psdBlendClips=!!a.psdBlendClips;
   if(l.psdSpecial&&!l.vector)l.vector=editablePSDPath(l);
   if(a.mask!=null){
    l.mask=await getImage(a.mask);
    if(l.mask.width!==l.src.width||l.mask.height!==l.src.height)throw Error('蒙版尺寸错误');
    l.maskDisabled=!!a.maskDisabled;l.density=Number.isFinite(a.density)?clamp(a.density,0,100):100;l.feather=Number.isFinite(a.feather)?clamp(a.feather,0,100):0
   }
   if(Array.isArray(a.levels)&&a.levels.length===3&&a.levels.every(Number.isFinite))l.levels=a.levels;
   ls.push(l);if(a.id===b.id)selected=l.id
  }
  loaded.push({name:String(p.name||'未命名'),title:legacy?'画板 1':String(b.title||'画板 '+(i+1)),bx:legacy?0:b.bx,by:legacy?0:b.by,w:b.w,h:b.h,layers:ls,last:selected,psdResources:b.psdResources,psdArtboard:b.psdArtboard,psdOutside:b.psdOutside})
 }
 if(p.nativePathEngine)rememberPathEngine({engineData:p.nativePathEngine},loaded);
 await psdMatchFonts(loaded.flatMap(b=>b.layers));
 return {boards:loaded,active:!legacy&&Number.isInteger(p.active)&&loaded[p.active]?p.active:0,gap:Number.isFinite(p.gap)?clamp(p.gap,0,12000):120}
}

