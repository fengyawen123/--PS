
// Each board owns its layer stack. Only the active board needs full-resolution
// drawing surfaces. Snapshot revisions share immutable source and mask pixels.
let boards=[], boardUID=0, boardGap=120, useSnaps=true;
const boardViews=new Map(), boardPreviews=new WeakMap();
const activeBoardIndex=()=>boards.indexOf(doc);
const boardFrame=b=>({x:b.bx+b.w/2,y:b.by+b.h/2});
const activeTitle=()=>boards.length>1?doc.title:doc.name;
const boardFileCommands=[['boardPNG','保存到本地…','PNG'],['boardExport','导出画板为…']];
const boardFileName=b=>boardArchive.safeName(boards.length>1||b.psdArtboard?b.title:b.name,'画板');
const boardTypes=[
 ['自定义',0,0],['手机 · 6.1 英寸',390,844],['手机 · 大屏',430,932],
 ['手机海报 · 9∶16',1080,1920],['方形社媒图',1080,1080],['竖版海报 · 4∶5',1080,1350],
 ['网页 · 桌面',1440,900],['网页 · 笔记本',1280,800],['平板 · 横向',1194,834],
 ['电视 · 全高清',1920,1080],['电视 · 4K',3840,2160],['A4 · 300 ppi',2480,3508]
];
icons.Artboard='<path d="M2 7h20M2 17h20M7 2v20M17 2v20"/>';
icons.Boards='<rect x="2" y="4" width="12" height="16" rx="1.5"/><rect x="17" y="4" width="5" height="8" rx="1.2"/><path d="M17 16h5m-5 4h5"/>';
function prepareBoard(d,projectName,i){
 const b={name:projectName,title:d.title||'画板 '+(i+1),bx:d.bx??0,by:d.by??0,bid:++boardUID,
   w:d.w,h:d.h,psdArtboard:d.psdArtboard,psdResources:d.psdResources,psdOutside:d.psdOutside,layers:d.layers,last:d.last??d.layers[0].id};
 b.reference=clone(b);return b
}
function openWorkspace(list,active=0,gap=120,initialTool='move'){
 if(!smartActive())recoveryBegin();
 selectionIds=null;boxPick=false;leaveMask();boardGap=gap;boards=list.map((d,i)=>prepareBoard(d,list[0].name,i));
 doc=boards[active];id=doc.last;origin=doc.reference;
 index=-1;hist=[];rect=null;drag=null;compare=false;pending=false;handles=false;
 tool=initialTool;tab='adjust';auto=true;pickedId=null;
 clearGuides();commit('打开文档');dirty=false;syncWindow();
 if(boards.length>1)fitBoards();else fit()
}
function boardSnapshot(label){
 doc.last=id;
 return {list:boards.map(clone),active:activeBoardIndex(),id,selected:selectionIds?[...selectionIds]:null,label,mask:editingMask(),gap:boardGap,boardTool:tool==='artboard'}
}
function restoreSnapshot(n){
 const next=hist[n],undo=n===index-1,edited=undo?hist[index]:next;
 const recentBoard=edited.list[edited.active],desired=next.list.find(b=>b.bid===recentBoard.bid)||next.list[next.active];
 const oldTool=tool,oldTab=tab,oldView=tintMode,wasMask=editingMask();
 const keepMask=(edited.mask||wasMask)&&edited.id===id&&doc.bid===desired.bid;
 const changedFrame=boards.length!==next.list.length||boards.some((b,i)=>{
   const p=next.list[i];return b.bid!==p.bid||b.w!==p.w||b.h!==p.h||b.bx!==p.bx||b.by!==p.by
 });
 const changedBoard=doc.bid!==desired.bid,cam=sceneOrigin();
 leaveMask();boards=next.list.map(clone);doc=boards[next.list.indexOf(desired)];origin=doc.reference;
 boardGap=next.gap;index=n;id=doc.layers.some(l=>l.id===edited.id)?edited.id:doc.last;
 selectionIds=edited.selected?.includes(id)?new Set(edited.selected):null;
 if(pickedId===id||selectionIds){
  revealLayer(cur());
  for(const l of selectedLayers())for(const f of l.groups||[])revealedFolders.add(f)
 }
 rect=null;drag=null;pending=false;compare=false;dirty=true;
 if(changedFrame&&boards.length>1)fitBoards();
 else if(changedFrame)fit();
 else if(changedBoard){setSceneOrigin(cam);if(!boardInSight(doc))fit()}
 if(keepMask&&cur().mask&&oldTab!=='history')maskFocus(cur(),oldView);
 else{
  tool=oldTab!=='history'&&(edited.boardTool||oldTool==='artboard')?'artboard':'move';
  if(oldTool==='direct'&&tool==='move'&&!selectionIds){
   tool='direct';pickedId=canPickLayer(cur())?id:null;penState.anchor=null
  }
  if(oldTab==='history')tab='history';
  render()
 }
}
function activateBoard(b,center=false,boardMode=tool==='artboard'){
 if(!b||busy||drag)return;
 if(penDrawing()&&!penFinish(false))return;
 selectionIds=null;
 const cam=sceneOrigin(),last=doc;
 if(b!==last){
  last.last=id;boardPreviews.delete(last);
  doc=b;id=b.last;origin=b.reference;
  setSceneOrigin(cam)
 }
 leaveMask();handles=false;rect=null;compare=false;pending=false;
 tool=boardMode?'artboard':'move';
 if(center)fit();
 render()
}
// The camera remains fixed in world space when focus moves between boards.
function sceneOrigin(){
 const p=boardFrame(doc);
 return {x:stage.clientWidth/2+panX-p.x*zoom,y:stage.clientHeight/2+panY-12-p.y*zoom}
}
function setSceneOrigin(cam){
 const p=boardFrame(doc);
 panX=cam.x-stage.clientWidth/2+p.x*zoom;
 panY=cam.y-stage.clientHeight/2+12+p.y*zoom;fitted=false
}
function screenBoard(b,cam=sceneOrigin()){
 return {x:round(cam.x+b.bx*zoom),y:round(cam.y+b.by*zoom),w:b.w*zoom,h:b.h*zoom}
}
function boardInSight(b){
 const r=screenBoard(b);
 return r.x+r.w>24&&r.y+r.h>40&&r.x<stage.clientWidth-24&&r.y<stage.clientHeight-65
}
function fitBoards(){
 const x=Math.min(...boards.map(b=>b.bx)),y=Math.min(...boards.map(b=>b.by));
 const w=Math.max(...boards.map(b=>b.bx+b.w))-x,h=Math.max(...boards.map(b=>b.by+b.h))-y;
 zoom=Math.max(.000001,Math.min((stage.clientWidth-Math.min(90,stage.clientWidth*.10))/w,(stage.clientHeight-135)/h,8));
 setSceneOrigin({x:(stage.clientWidth-w*zoom)/2-x*zoom,y:(stage.clientHeight-h*zoom)/2-9-y*zoom});
 fitted='all';layout()
}
function renderPreview(b){
 if(boardPreviews.has(b))return boardPreviews.get(b);
 const ratio=Math.min(1,1280/Math.max(b.w,b.h));
 const c=cn(Math.max(1,round(b.w*ratio)),Math.max(1,round(b.h*ratio))),g=ctx(c);
 g.scale(c.width/b.w,c.height/b.h);
 paintStack(g,b);
 boardPreviews.set(b,c);return c
}
function positionNode(node,{x,y,w,h}){
 Object.assign(node.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
}
function placeBoards(){
 const cam=sceneOrigin(),mode=tool==='artboard',shown=mode||boards.length>1;
 stage.classList.toggle('art',mode);stage.classList.toggle('many',boards.length>1);
 for(const [b,node] of boardViews)if(!boards.includes(b)){node.remove();boardViews.delete(b)}
 for(const b of boards){
  let el=boardViews.get(b);
  if(!el){
    el=document.createElement('div');el.className='workspaceBoard';
    el.innerHTML='<div class="boardCap"><span></span><small></small></div>';
    $('#surfaces').append(el);boardViews.set(b,el)
  }
  const active=b===doc,r=screenBoard(b,cam);
  el.classList.toggle('activeBoard',active);
  el.hidden=!shown;el.dataset.bid=b.bid;
  if(!shown)continue;
  positionNode(el,r);
  const cap=el.firstElementChild;
  const label=b.title,dim=b.w+' × '+b.h;
  if(cap.firstElementChild.textContent!==label)cap.firstElementChild.textContent=label;
  const namedSize=label.toLowerCase().replace(/\s/g,'').replace(/[x*]/g,'×').includes(b.w+'×'+b.h);
  cap.lastElementChild.textContent=r.w>165&&!namedSize?dim:'';
  cap.title=label+(namedSize?'':' · '+dim+' px')+' · 拖动位置，双击改名';
  cap.style.maxWidth=Math.max(44,r.w)+'px';
  if(active)el.querySelector('canvas')?.remove();
  else if(!el.querySelector('canvas')&&boardInSight(b))el.append(renderPreview(b))
 }
 $('#boardSelector').hidden=!shown;
 $('#boardToolPane').hidden=!mode;
 $('#tabs').hidden=$('#properties').hidden=mode;
 $('#allView').hidden=!shown
}
function boardParameters(){
 return btn('boardNew','Plus','新建画板','新建')+btn('boardDuplicate','Copy','复制画板','复制')+btn('boardSettings','Scaling','尺寸与位置','尺寸')+
 '<i></i><label><input type="checkbox" id="useSnaps" '+(useSnaps?'checked':'')+'>智能吸附</label>'+
 btn('boardArrange','Grid2x2','间距与排列','排列')+btn('boardFit','Scan','显示全部画板','全部')+
 '<i></i>'+btn('boardBatch','Download','批量导出画板','批量导出')
}
function refreshBoards(){
 const picker=$('#boardSelector');
 picker.innerHTML=icon('Artboard',16)+'<select id="switchBoard" aria-label="切换画板">'+
 boards.map((b,i)=>`<option value="${b.bid}" ${b===doc?'selected':''}>${i+1} · ${esc(b.title)}</option>`).join('')+
 '</select>'+btn('boardNew','Plus','新建画板')+btn('boardMore','MoreHorizontal','画板操作');
 if(tool!=='artboard')return;
 const pane=$('#boardToolPane');
 const scroll=$('#boardList')?.scrollTop||0;
 pane.innerHTML=`<div class="boardHead"><b>画板</b><small>${boards.length}</small><div class="end">${btn('boardArrange','Grid2x2','排列画板')}${btn('boardDuplicate','Copy','复制画板')}${btn('boardDelete','Trash2','删除画板')}</div></div>
 <div class="boardGeometry">${['bx','by','w','h'].map((k,i)=>`<label>${['X','Y','W','H'][i]}<input aria-label="${['横向位置','纵向位置','画板宽度','画板高度'][i]}" type="number" data-geo="${k}" value="${doc[k]}" step="${i<2?.5:1}"></label>`).join('')}</div>
 <div id="boardList"></div><div class="boardBottom">${btn('boardEdit','Pencil','编辑画板内容','编辑内容')}${btn('boardBatch','Download','批量导出画板','批量导出')}</div>`;
 const list=$('#boardList');
 for(const [i,b] of boards.entries()){
  const row=document.createElement('div');
  row.className='boardEntry'+(b===doc?' chosenBoard':'');row.dataset.boardId=b.bid;
  row.innerHTML=`<span>${String(i+1).padStart(2,'0')}</span><div class="miniBoard"></div><div class="boardLabel"><b>${esc(b.title)}</b><small>${b.w} × ${b.h}</small></div>${btn('boardRename','Pencil','重命名画板')}`;
  row.querySelector('.miniBoard').append(thumb(b===doc?image:renderPreview(b),92,68));
  row.title='选择画板 · 双击聚焦编辑';list.append(row)
 }
 list.scrollTop=scroll;
 const selected=$('.chosenBoard');
 if(selected.offsetTop<list.scrollTop)list.scrollTop=selected.offsetTop;
 if(selected.offsetTop+selected.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=selected.offsetTop+selected.offsetHeight-list.clientHeight
}
function newName(title){
 let suffix=2,name=title;
 while(boards.some(b=>b.title===name))name=title+' '+suffix++;
 return name
}
function addBoard(data,at,showAll=true){
 const b=prepareBoard({...data,...at},doc.name,boards.length);
 doc.last=id;boardPreviews.delete(doc);boards.push(b);
 activateBoard(b,false,true);commit('新建画板');
 if(showAll)fitBoards()
}
function blankBoard(title,w,h,bg){
 if(!validSize(w,h))throw Error('最长边为 12000 px，每块画板不能超过 2400 万像素。');
 const src=cn(w,h);
 if(bg!=='none'){const g=ctx(src);g.fillStyle=bg;g.fillRect(0,0,w,h)}
 return {title,w,h,layers:[layer(src,'背景')]}
}
function nextAt(){
 return {bx:Math.max(...boards.map(b=>b.bx+b.w))+boardGap,by:doc.by}
}
function cloneArtboard(){
 const layers=clone(doc).layers.map(l=>({...l,id:++uid}));
 addBoard({title:newName(doc.title+' 副本'),w:doc.w,h:doc.h,psdArtboard:doc.psdArtboard,psdResources:doc.psdResources,layers,last:layers[doc.layers.indexOf(cur())].id},nextAt())
}
function boardDialog(create){
 const selected=boardTypes.findIndex(([t,w,h])=>w===doc.w&&h===doc.h);
 const preset=Object.fromEntries(boardTypes.map(([t,w,h],i)=>[i,i?t+'   '+w+' × '+h:t]));
 dialog(create?'新建画板':'画板设置',
 input('名称','title',create?newName('画板 '+(boards.length+1)):doc.title,'text','maxlength="80"')+
 select('尺寸预设','preset',preset,Math.max(0,selected))+
 input('宽度 (px)','w',doc.w,'number','min="1" max="12000"')+
 input('高度 (px)','h',doc.h,'number','min="1" max="12000"')+
 (create?select('背景','bg',{white:'白色',none:'透明',black:'黑色'},'white'):
 '<label>同步缩放图层<input name="rescale" type="checkbox"></label><p>关闭时只调整画板边界，图层大小和位置保持不变。</p>'),
 v=>{
  const w=+v.w,h=+v.h,title=v.title.trim();
  if(!title)throw Error('请输入画板名称。');
  if(create)return addBoard(blankBoard(title,w,h,v.bg),nextAt());
  if(!validSize(w,h))throw Error('画板尺寸超限。');
  if(v.rescale)for(const l of doc.layers){
   l.x=round(l.x*w/doc.w);l.y=round(l.y*h/doc.h);
   l.w=Math.max(1,round(l.w*w/doc.w));l.h=Math.max(1,round(l.h*h/doc.h))
  }
  Object.assign(doc,{w,h,title});setTool('artboard');commit('修改画板');boards.length>1?fitBoards():fit()
 },create?'创建':'应用');
 const f=$('#form').elements;
 f.preset.onchange=()=>{const [,w,h]=boardTypes[f.preset.value];if(w){f.w.value=w;f.h.value=h}};
 f.w.oninput=f.h.oninput=()=>f.preset.value='0'
}
function arrangeDialog(){
 dialog('排列全部画板',select('布局','layout',{row:'水平排列',column:'垂直排列',grid:'网格'},'row')+
 input('网格列数','cols',Math.min(3,boards.length),'number',`min="1" max="${boards.length}"`)+
 input('间距 (px)','gap',boardGap,'number','min="0" max="12000"')+
 select('对齐','align',{0:'起始边对齐',0.5:'居中对齐',1:'末端对齐'},0),v=>{
  const cols=v.layout==='row'?boards.length:v.layout==='column'?1:+v.cols,a=+v.align;
  boardGap=+v.gap;
  const widths=Array(cols).fill(0),heights=Array(Math.ceil(boards.length/cols)).fill(0);
  boards.forEach((b,i)=>{const y=Math.floor(i/cols);widths[i%cols]=Math.max(widths[i%cols],b.w);heights[y]=Math.max(heights[y],b.h)});
  const base=(dims,i)=>dims.slice(0,i).reduce((p,x)=>p+x+boardGap,0);
  boards.forEach((b,i)=>{
   const x=i%cols,y=Math.floor(i/cols);
   b.bx=base(widths,x)+(widths[x]-b.w)*a;b.by=base(heights,y)+(heights[y]-b.h)*a
  });
  setTool('artboard');commit('排列画板');fitBoards()
 },'排列');
 const f=$('#form').elements;
 (f.layout.onchange=()=>f.cols.parentElement.hidden=f.layout.value!=='grid')()
}
function copyBetweenBoards(){
 if(boards.length===1)return toast('请先添加另一块画板');
 const options=Object.fromEntries(boards.flatMap((b,i)=>b===doc?[]:[[b.bid,(i+1)+' · '+b.title]]));
 dialog('复制图层到画板',select('目标画板','dest',options,'')+'<label>居中并适应画板<input name="fit" type="checkbox" checked></label>',v=>{
  const b=boards.find(x=>x.bid===+v.dest),l=cur(),copy={...l,adj:[...l.adj],id:++uid,lock:false,groups:undefined};
  if(v.fit){
   const ratio=Math.min(1,b.w/l.w,b.h/l.h);
   copy.w=Math.max(1,round(copy.w*ratio));copy.h=Math.max(1,round(copy.h*ratio));
   copy.x=round((b.w-copy.w)/2);copy.y=round((b.h-copy.h)/2)
  }
  b.layers.push(copy);b.last=copy.id;boardPreviews.delete(b);
  activateBoard(b,true,false);commit('跨画板复制图层')
 },'复制')
}
// Resolve the clicked board once. A right click, export or cancelled save
// must not clear the selection or change the active board.
function boardContextAction(b,key,mode=tool){
 if(busy||drag||modal.open||closingDocuments||openingFiles||!boards.includes(b))return;
 if(boardFileCommands.some(([command])=>command===key))return boardAction(key,null,b);
 if(b!==doc||mode==='artboard'&&tool!=='artboard'){
  activateBoard(b,!boardInSight(b),mode==='artboard');
  if(mode==='direct')setTool('direct')
 }
 action(key)
}
function boardAction(k,el,target=doc){
 switch(k){
 case 'boardPNG':return exportBoardPixels(target,{name:boardFileName(target),format:'png',quality:100});
 case 'boardExport':return exportImage(target);
 case 'boardMode':setTool('artboard');break;
 case 'boardNew':boardDialog(true);break;
 case 'boardSettings':boardDialog(false);break;
 case 'boardDuplicate':cloneArtboard();break;
 case 'boardRename':dialog('重命名画板',input('名称','title',doc.title,'text','maxlength="80"'),v=>{
   if(!v.title.trim())throw Error('请输入画板名称');doc.title=v.title.trim();commit('重命名画板')
 });break;
 case 'boardDelete':{
  if(boards.length===1)return toast('至少保留一块画板');
  if(!confirm('删除「'+doc.title+'」及其全部图层？可以撤销。'))return;
  const i=activeBoardIndex();boards.splice(i,1);activateBoard(boards[Math.min(i,boards.length-1)],false,true);commit('删除画板');fitBoards();break
 }
 case 'boardArrange':arrangeDialog();break;
 case 'boardEdit':activateBoard(doc,true,false);break;
 case 'boardFit':fitBoards();break;
 case 'boardCopyLayer':copyBetweenBoards();break;
 case 'boardBatch':batchDialog();break;
 case 'boardSample':newDocument(()=>openWorkspace(exampleBoards(sample),0,120,'artboard'));break;
 case 'boardMore':popup(menus.画板,el);break
 }
}


function clearGuides(){
 $('#guides').replaceChildren();$('#outline').hidden=true
}
function displayGuides(lines,cam){
 const root=$('#guides');root.replaceChildren();
 for(const l of lines){
  const a=cam.x+l.x1*zoom,b=cam.x+l.x2*zoom,c=cam.y+l.y1*zoom,d=cam.y+l.y2*zoom;
  const line=document.createElement('div');
  line.className=l.label?'measure':'guide';
  positionNode(line,{x:Math.min(a,b),y:Math.min(c,d),w:Math.max(1,Math.abs(a-b)),h:Math.max(1,Math.abs(c-d))});
  if(l.label){const text=document.createElement('span');text.textContent=l.label;line.append(text)}
  root.append(line)
 }
}
function overBoard(e){
 const cap=e.target.closest('.boardCap');
 if(cap)return boards.find(b=>b.bid===+cap.parentElement.dataset.bid);
 const r=stage.getBoundingClientRect(),p={x:e.clientX-r.left,y:e.clientY-r.top};
 if(inside(p,screenBoard(doc)))return doc;
 return boards.findLast(b=>inside(p,screenBoard(b)))
}
function boardDown(e,d,h){
 const cap=e.target.closest('.boardCap');
 const selected=overBoard(e),mode=tool==='artboard';
 if(mode&&h>=0&&!cap){
  drag={...d,kind:'boardResize',cam:sceneOrigin(),h};return true
 }
 if(!mode&&!cap){
  if(penDrawing())return false;
  if(selected&&selected!==doc&&h<0&&tool!=='zoom'){activateBoard(selected);return true}
  if(!selected&&tool==='move'&&h<0&&boards.length>1){drag={...d,kind:'pan'};cursor();return true}
  return false
 }
 if(selected){
  if(selected!==doc||!mode)activateBoard(selected,false,true);
  drag={...d,kind:'boardMove',cam:sceneOrigin(),before:clone(doc),isCap:!!cap}
 }else drag={...d,kind:'boardDraw',cam:sceneOrigin()};
 return true
}
function boardMotion(e,d){
 const mx=e.clientX-d.startX,my=e.clientY-d.startY;
 if(!d.changed&&Math.hypot(mx,my)<3)return;
 d.changed=true;
 const dx=round(mx/zoom),dy=round(my/zoom),b=d.before;
 if(d.kind==='boardMove'){
  const candidate={bx:b.bx+dx,by:b.by+dy,w:b.w,h:b.h};
  const result=useSnaps&&!e.altKey?snapBoard(candidate,boards.filter(x=>x!==doc),zoom,boardGap):candidate;
  doc.bx=result.bx;doc.by=result.by;setSceneOrigin(d.cam);layout();
  displayGuides(result.lines||[],d.cam)
 }else{
  let r;
  if(d.kind==='boardDraw'){
   const s=stage.getBoundingClientRect();
   r={bx:round((d.startX-s.left-d.cam.x)/zoom)+Math.min(dx,0),by:round((d.startY-s.top-d.cam.y)/zoom)+Math.min(dy,0),w:Math.abs(dx),h:Math.abs(dy)}
  }else{
   const [u,v]=points[d.h],w=Math.max(1,b.w+(2*u-1)*dx),h=Math.max(1,b.h+(2*v-1)*dy);
   r={bx:b.bx+(u===0?b.w-w:0),by:b.by+(v===0?b.h-h:0),w,h}
  }
  d.proposed=r;
  const node=$('#outline');node.hidden=false;
  positionNode(node,screenBoard(r,d.cam));
  node.classList.toggle('bad',!validSize(r.w,r.h));node.firstElementChild.textContent=r.w+' × '+r.h+' px'
 }
 const t=d.proposed||doc;
 $$('[data-geo]').forEach(el=>el.value=t[el.dataset.geo])
}
function boardUp(d,cancel){
 clearGuides();
 if(cancel){doc.bx=d.before.bx;doc.by=d.before.by;setSceneOrigin(d.cam);render();return}
 if(!d.changed)return;
 if(d.kind==='boardMove'){
  if(doc.bx!==d.before.bx||doc.by!==d.before.by)commit('移动画板');
  return
 }
 const p=d.proposed;
 if(!validSize(p.w,p.h)){toast('请绘制有效画板，最长边 12000 px，最多 2400 万像素');refreshBoards();return}
 if(d.kind==='boardDraw'){
  addBoard(blankBoard(newName('画板 '+(boards.length+1)),p.w,p.h,'white'),p,false);
  setSceneOrigin(d.cam);layout();return
 }
 // Resizing a frame crops/reveals its contents. Keep layers stationary in world space.
 for(const l of doc.layers){l.x+=doc.bx-p.bx;l.y+=doc.by-p.by}
 Object.assign(doc,p);setSceneOrigin(d.cam);commit('调整画板边界')
}
function boardValueChanged(el){
 const k=el.dataset.geo;
 if(!k||!['bx','by','w','h'].includes(k))return;
 const value=+el.value;
 if(!el.value||!Number.isFinite(value)||Math.abs(value)>10000000||
   !validSize(k==='w'?value:doc.w,k==='h'?value:doc.h)){
  toast('位置或画板尺寸超出范围');el.value=doc[k];return
 }
 if(doc[k]===value)return;
 const cam=sceneOrigin();doc[k]=value;setSceneOrigin(cam);commit('调整画板');
 if(!boardInSight(doc))fitBoards()
}
function boardEvents(){
 $('#boardToolPane').addEventListener('contextmenu',e=>{
  const row=e.target.closest('.boardEntry');
  if(!row||busy||drag||inlineEdit||modal.open)return;
  const b=boards.find(b=>b.bid===+row.dataset.boardId);
  if(b)boardContext(e,b,row)
 });
 $('#boardToolPane').addEventListener('click',e=>{
  const row=e.target.closest('.boardEntry');if(!row||drag||busy)return;
  const b=boards.find(x=>x.bid===+row.dataset.boardId);
  if(b===doc){if(e.detail===2&&!e.target.closest('button'))boardAction('boardEdit');return}
  // Let the delegated pencil action apply to the newly activated board.
  activateBoard(b,!boardInSight(b),true)
 });

 $('#side').addEventListener('change',e=>{
  if(e.target.id==='switchBoard')activateBoard(boards.find(b=>b.bid===+e.target.value),true);
  if(e.target.dataset.geo)boardValueChanged(e.target)
 });
 $('#params').addEventListener('change',e=>{if(e.target.id==='useSnaps'){useSnaps=e.target.checked;e.target.blur()}});
 stage.addEventListener('contextmenu',e=>{
  if(inlineEdit)return;
  if(penDrawing()){e.preventDefault();penFinish(false);return}
  const b=overBoard(e);
  if(!b||drag||busy)return;
  e.preventDefault();
  const mode=(tool==='move'||tool==='direct')&&!e.target.closest('.boardCap')?tool:'artboard';
  if(mode!=='artboard'){
   const area=stage.getBoundingClientRect(),frame=screenBoard(b);
   const left=area.left+frame.x,top=area.top+frame.y;
   const r={left,top,right:left+frame.w,bottom:top+frame.h};
   const p=b===doc?pointerPoint(e):{x:(e.clientX-left)/zoom,y:(e.clientY-top)/zoom};
   const layers=hitLayers(gridPoint(p,Math.floor),b);
   if(layers.length){
    const choices=layers.map(l=>{
     const path=l.groups?.map(f=>f.name).join(' / ');
     return ['pickLayer-'+l.id,esc(l.name.slice(0,100))+(path?'<small>'+esc(path)+'</small>':''),l===cur()?'✓':'']
    });
    popup([...choices,[],...boardFileCommands,['boardMode','画板工具','A']],stage);
    const preview=document.createElement('div');
    preview.className='pickPreview';
    menu.querySelectorAll('[data-a^=pickLayer-]').forEach((button,i)=>{
     const l=layers[i];
     button.title=[...(l.groups||[]).map(f=>f.name),l.name].join(' / ');
     button.onmouseenter=button.onfocus=()=>{
      const f=layerFrame(l);
      const x=Math.max(area.left,r.left,r.left+zoom*f.x),y=Math.max(area.top,r.top,r.top+zoom*f.y);
      const w=Math.min(area.right,r.right,r.left+zoom*(f.x+f.w))-x;
      const h=Math.min(area.bottom,r.bottom,r.top+zoom*(f.y+f.h))-y;
      if(w>0&&h>0){positionNode(preview,{x,y,w,h});menu.append(preview)}
     };
     button.onmouseleave=button.onblur=()=>preview.remove()
    })
   }else popup(menus.画板,stage)
  }else popup(menus.画板,stage);
  for(const button of menu.querySelectorAll('button[data-a]')){
   button.onclick=event=>{
    event.stopPropagation();closePopup();
    boardContextAction(b,button.dataset.a,mode)
   }
  }
  menu.style.left=Math.max(0,Math.min(innerWidth-menu.offsetWidth-5,e.clientX))+'px';
  menu.style.top=Math.max(0,Math.min(innerHeight-menu.offsetHeight-5,e.clientY))+'px'
 })
}

