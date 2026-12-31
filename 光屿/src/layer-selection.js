// A selection lives on one artboard. 'id' stays the primary layer for
// single-layer tools, and history stores only ids, never live layer objects.
let pickMode='layer',snapLayers=false,boxPick=false,selectionIds=null;
function selectedLayers(){
 if(!selectionIds)return [cur()];
 if(!selectionIds.has(id)||tool!=='move'){selectionIds=null;return [cur()]}
 const ls=doc.layers.filter(l=>selectionIds.has(l.id)&&canPickLayer(l));
 if(ls.length!==selectionIds.size){selectionIds=null;return [cur()]}
 return ls
}
function canPickLayer(l){
 return !doc.psdArtboard?.hidden&&layerVisible(l)&&!layerLocked(l)&&!l.psdAdjustment&&!l.psdReference
}
function selectionFrame(layers=selectedLayers()){
 if(layers.length===1)return layerFrame(layers[0]);
 const frames=layers.map(layerFrame);
 const x=Math.min(...frames.map(f=>f.x)),y=Math.min(...frames.map(f=>f.y));
 return {x,y,w:Math.max(...frames.map(f=>f.x+f.w))-x,h:Math.max(...frames.map(f=>f.y+f.h))-y}
}
function selectionStatus(){
 const ls=selectedLayers(),multi=ls.length>1;
 $('#count').textContent=multi?ls.length+' / '+doc.layers.length:doc.layers.length;
 $('#count').title=multi?'已选择 '+ls.length+' 个图层':'图层总数';
 $('#mode').disabled=$('#opacity').disabled=multi;
 for(const row of $$('.row'))row.classList.toggle('chosen',multi&&selectionIds.has(+row.dataset.layer));
}
function pickMembers(layers,primary,add=false){
 const candidates=layers.filter(canPickLayer);
 if(!candidates.length)return toast('没有可移动的图层，请检查锁定和可见性');
 const current=add?selectedLayers().filter(canPickLayer):[];
 const remove=candidates.every(l=>current.includes(l));
 const next=remove?current.filter(l=>!candidates.includes(l)):[...new Set([...current,...candidates])];
 if(!next.length){action('deselect');return}
 if(!next.includes(primary))primary=next.includes(cur())?cur():next.at(-1);
 if(next.length>1)tab='info';
 if(compare){compare=false;draw();status()}
 selectOnCanvas(primary,next)
}
function pickFolder(f,add){
 if(penDrawing()&&!penFinish(false))return;
 const ls=doc.layers.filter(l=>l.groups?.includes(f));
 if(tool!=='move')setTool('move');
 if(tool==='move')pickMembers(ls,ls.filter(canPickLayer).at(-1),add)
}
function pickUnit(l){
 const f=pickMode==='group'&&l.groups?.at(-1);
 return f?doc.layers.filter(item=>item.groups?.includes(f)&&canPickLayer(item)):[l]
}
function moveToolDown(e,point,pixel,h,d){
 if(boxPick)return beginLayerBox(d,e.shiftKey);
 const pinned=transformOwner===cur()&&!e.altKey&&(h>=0||inside(point,selectionFrame()));
 if(transformOwner&&!pinned)endTransform();
 if(h<0&&(pixel.x<0||pixel.y<0||pixel.x>=doc.w||pixel.y>=doc.h))return;
 const resize=h>=0&&!e.altKey;
 if(!resize&&!pinned&&(auto||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)){
  let l;
  if(e.altKey){
   const stack=hitLayers(pixel);
   if(stack.length)l=stack[(stack.indexOf(cur())+1)%stack.length]
  }else l=hit(pixel);
  if(!l){
   if(e.shiftKey)return beginLayerBox(d,true);
   selectionIds=null;handles=false;pickedId=null;$('#handles').checked=false;
   selectionStatus();properties();bounds();return
  }
  const unit=e.altKey?[l]:pickUnit(l);
  if(e.shiftKey){pickMembers(unit,l,!!selectionIds||pickedId===id);return}
  if(!e.altKey&&selectionIds?.has(l.id)){
   // A drag keeps the entire set. A click without motion picks one member.
   d.pickOnRelease={unit,l}
  }else pickMembers(unit,l)
 }
 if(!writable())return;
 beginLayerTransform(d,h,resize,selectedLayers())
}
function beginLayerTransform(d,h,resize,ls){
 drag={...d,kind:resize?'resize':'move',h,old:{...cur()},...selectionStart(ls)};
 if(snapLayers&&!resize)drag.snapPending=ls
}

// Capture original geometry once. Recompute from this snapshot for every
// event, so rounding errors or repeated resampling never accumulate.
function selectionStart(ls){
 const masks=new Map();
 if(ls.length>1||tool==='move'&&pickMode==='group')for(const l of ls)for(const f of l.groups||[]){
  if(f.mask&&!masks.has(f)&&doc.layers.every(t=>!t.groups?.includes(f)||ls.includes(t)))masks.set(f,null)
 }
 return {frame:selectionFrame(ls),members:ls.map(l=>({l,old:{...l}})),masks}
}
function applySelectionFrame(d,next){
 const a=d.frame,sx=next.w/a.w,sy=next.h/a.h;
 const tx=next.x-a.x*sx,ty=next.y-a.y*sy;
 for(const [f] of d.masks){
  const t=f.maskPlacement||{x:0,y:0,sx:1,sy:1};
  const maskPlacement={x:t.x*sx+tx,y:t.y*sy+ty,sx:sx*t.sx,sy:sy*t.sy};
  const folder={...f,maskPlacement};
  if(folderShown(f))revealedFolders.add(folder);
  d.masks.set(f,folder)
 }
 for(const {l,old} of d.members){
  if(d.masks.size&&old.groups)l.groups=old.groups.map(f=>d.masks.get(f)||f);
  if(sx===1&&sy===1)Object.assign(l,{x:old.x+round(tx),y:old.y+round(ty),w:old.w,h:old.h});
  else if(d.members.length===1)fitLayerFrame(l,old,a,next);
  else Object.assign(l,{x:round(old.x*sx+tx),y:round(old.y*sy+ty),
   w:clamp(round(old.w*sx),1,24000),h:clamp(round(old.h*sy),1,24000)})
 }
}
function moveSelection(d,dx,dy,free){
 if(d.snapPending){d.snapCandidates=collectLayerSnaps(doc,d.snapPending);d.snapPending=null}
 if(d.snapCandidates){
  const r=free?{dx,dy,lines:[]}:snapLayerMove(d.frame,dx,dy,d.snapCandidates,zoom);
  dx=r.dx;dy=r.dy;displayGuides(r.lines,{x:ox,y:oy})
 }
 const a=d.frame;
 applySelectionFrame(d,{...a,x:a.x+dx,y:a.y+dy})
}
function nudgeSelection(dx,dy,label){
 const d=selectionStart(selectedLayers());
 moveSelection(d,dx,dy,true);commit(label)
}
function multiInspector(panel,ls){
 const f=selectionFrame(ls);
 const names=['左对齐','水平居中','右对齐','顶对齐','垂直居中','底对齐'];
 panel.innerHTML='<div id="layerInfo"><div class="infoTitle">'+icon('Layers',16)+'<b>已选择 '+ls.length+' 个图层</b><small>整体变换</small></div>'+
 '<div class="setSize"></div><div class="setAlign"><small>选区内对齐</small>'+
 names.map((t,i)=>btn('arrangeSet'+i,'Align'+['Start','Center','End'][i%3]+(i<3?'Vertical':'Horizontal'),t)).join('')+'</div>'+
 (ls.length>2?'<div class="setGaps">'+btn('arrangeSet6','','水平等间距','水平等间距')+btn('arrangeSet7','','垂直等间距','垂直等间距')+'</div>':'')+
 '<div class="infoButtons">'+btn('transform','Scaling','自由变换 ⌘T','自由变换')+btn('pickSingle','Layers','仅保留当前图层','恢复单选')+'</div></div>';
 syncSelectionSize(f)
}
function arrangeSelection(z){
 const ls=selectedLayers();
 if(ls.length<2)return;
 const frames=ls.map(l=>({l,r:layerFrame(l)})),f=selectionFrame(ls);
 const [p,w]=z<3||z===6?['x','w']:['y','h'];
 let changed=false;
 const place=(t,v)=>{
  const d=round(v-t.r[p]);
  if(d){t.l[p]+=d;changed=true}
 };
 if(z<6){
  for(const t of frames)place(t,f[p]+(f[w]-t.r[w])*(z%3)/2)
 }else{
  if(frames.length<3)return;
  frames.sort((a,b)=>a.r[p]-b.r[p]);
  const first=frames[0].r,last=frames.at(-1).r;
  const gap=(last[p]-first[p]-frames.slice(0,-1).reduce((s,t)=>s+t.r[w],0))/(frames.length-1);
  if(gap<0)return toast('空间不足，请先拉开两端的图层');
  let cursor=first[p]+first[w]+gap;
  for(const t of frames.slice(1,-1)){place(t,cursor);cursor+=t.r[w]+gap}
 }
 if(changed)commit(z<6?'对齐所选图层':'等间距分布图层')
}
function syncSelectionSize(f){
 const out=$('.setSize');if(!out)return;
 out.textContent='X  '+round(f.x)+'    Y  '+round(f.y)+'    W  '+round(f.w)+'    H  '+round(f.h)+' px'
}

// Explicit marquee avoids confusing a background drag with layer selection.
// Preview and commit share candidates. Large backgrounds surrounding the
// marquee are ignored; partially intersecting foreground is included.
function beginLayerBox(d,add){
 const candidates=[],frames=new Map();
 collectLayerSnaps(doc,[],(l,f)=>{
  if(canPickLayer(l)){candidates.push({l,f,unit:pickUnit(l)});frames.set(l,f)}
 });
 drag={...d,kind:'layerBox',add,candidates,frames,match:[]}
}
function layerBoxMotion(d,p){
 const r=area(d.p,constrain(p));
 if(!d.changed&&(!r.w||!r.h))return;
 d.changed=true;
 const root=$('#guides');root.replaceChildren();
 const add=(frame,name)=>{
  const el=document.createElement('div');el.className=name;
  positionNode(el,{x:ox+frame.x*zoom,y:oy+frame.y*zoom,w:frame.w*zoom,h:frame.h*zoom});
  root.append(el)
 };
 const result=new Set();
 for(const {unit,f} of d.candidates){
  if(f.x>=r.x+r.w||f.y>=r.y+r.h||f.x+f.w<=r.x||f.y+f.h<=r.y)continue;
  if(f.x<=r.x&&f.y<=r.y&&f.x+f.w>=r.x+r.w&&f.y+f.h>=r.y+r.h&&(f.w>r.w||f.h>r.h))continue;
  for(const t of unit)result.add(t)
 }
 d.match=[...result];
 for(const l of d.match)if(d.frames.has(l))add(d.frames.get(l),'pickOutline');
 add(r,'pickMarquee')
}
function layerBoxEnd(d,cancel){
 boxPick=false;clearGuides();params();
 if(cancel)return;
 if(!d.match.length)return toast('未框选到可移动的图层');
 const layers=d.add?[...new Set([...selectedLayers(),...d.match])]:d.match;
 pickMembers(layers,d.match.at(-1))
}

// Keep the flat stack in the same order. A partial clipping chain or
// different parent groups cannot be wrapped without changing the artwork.
function groupingError(ls){
 if(!ls.every(canPickLayer))return '请先显示并解锁所选图层';
 const first=doc.layers.indexOf(ls[0]),parent=ls[0].groups?.at(-1);
 if(ls.some((t,i)=>t.groups?.at(-1)!==parent||doc.layers[first+i]!==t))
  return '请在同一层级选择相邻的图层';
 if(ls[0].psdClipping||doc.layers[first+ls.length]?.psdClipping)
  return '请一起选中剪贴蒙版和基底图层'
}
function groupSelection(ungroup,targetGroup){
 const ls=selectedLayers(),l=cur(),parent=targetGroup||l.groups?.at(-1);
 if(ungroup){
  if(!parent||ls.some(t=>!t.groups?.includes(parent)))return toast('请选择同一组内的图层');
  if(parent.mask||parent.effects||parent.clipping||parent.opacity!==1||parent.blendMode!=='pass through')
    return toast('该组含蒙版、样式或独立混合设置，解组会改变画面');
  const all=doc.layers.filter(t=>t.groups?.includes(parent));
  if(all.some(t=>!canPickLayer(t)))return toast('请先显示并解锁组内全部图层');
  const above=doc.layers[doc.layers.indexOf(all.at(-1))+1];
  if(above?.psdClipping)return toast('请先释放上方的剪贴蒙版');
  for(const t of all)t.groups=t.groups.filter(f=>f!==parent);
  pickMembers(all,l);commit('取消图层组');return
 }
 const error=groupingError(ls);
 if(error)return toast(error);
 const names=new Set(doc.layers.flatMap(t=>(t.groups||[]).map(f=>f.name)));
 let n=1;while(names.has('组 '+n))n++;
 const folder={id:++uid,name:'组 '+n,visible:true,opened:true,opacity:1,lock:false,
  mode:'source-over',blendMode:'pass through'};
 for(const t of ls)t.groups=[...(t.groups||[]),folder];
 pickMembers(ls,l);commit('建立图层组')
}
