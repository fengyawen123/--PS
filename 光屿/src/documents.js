// One mounted canvas. Inactive documents retain their actual workspace objects,
// including history identity and the parent chain of a nested smart object.
const documentEntries=[{starter:true}];
let activeDocument=documentEntries[0],openingFiles=false,closingDocuments=false;
function captureWorkspace(){
 return {boards,doc,id,hist,index,origin,dirty,tab,tool,zoom,panX,panY,fitted,compare,rect,auto,
  handles,pending,boardGap,pickedId,transformOwner,maskID,tintMode,selectionIds,boxPick,revealedBoard,revealedFolders,
  pickMode,snapLayers,vectorDetached,showLayerControls}
}
function loadWorkspaceState(state){
 ({boards,doc,id,hist,index,origin,dirty,tab,tool,zoom,panX,panY,fitted,compare,rect,auto,
  handles,pending,boardGap,pickedId,transformOwner,maskID,tintMode,selectionIds,boxPick,revealedBoard,revealedFolders,
  pickMode,snapLayers,vectorDetached,showLayerControls}=state)
}
function documentDirty(entry){
 const s=entry.state;
 return s?s.changed:dirty||pending||penHasDraft()||smartChain().some(f=>f.dirty)
}
function documentRoot(entry){
 const s=entry.state;
 return smartChain(s?s.smartSession:smartSession)[0]?.doc||s?.doc||doc
}
function documentTitle(entry){
 const name=documentRoot(entry).name;
 return entry.fileName&&(entry.initialName===undefined||name===entry.initialName)?entry.fileName:name
}
function documentSessions(){
 return documentEntries.map(entry=>entry.state?.recoverySession||recoverySession)
}
function canChangeDocument(){
 if(!doc||openingFiles||closingDocuments||modal.open||busy||drag||moving||inlineEdit?.composing)return false;
 if(!finishInline(true))return false;
 if(document.activeElement.matches('input,select,textarea'))document.activeElement.blur();
 if(pending)return false;
 return true
}
function suspendDocument(){
 const {draft,redo,owner,anchor,extend}=penState;
 const state={...captureWorkspace(),smartSession,recoverySession,pen:{draft,redo,owner,anchor,extend},
  changed:documentDirty(activeDocument),scroll:$('#rows').scrollTop};
 activeDocument.state=state;
 recoverySession.view=state;
 closePopup();clearGuides();space=false;
 $('#ring').style.display='none';$('#coords').textContent='';
 Object.assign(penState,{draft:[],redo:[],owner:null,anchor:null,hover:null,extend:null});
 smartSession=null;recoverySession=null;transformOwner=null;vectorDetached=null
}
function mountDocument(entry){
 activeDocument=entry;
 const state=entry.state;
 entry.state=null;
 loadWorkspaceState(state);
 ({smartSession,recoverySession}=state);
 recoverySession.view=null;
 Object.assign(penState,state.pen);
 smartNavigation();render();
 if(fitted==='all')fitBoards();else if(fitted)fit();
 $('#rows').scrollTop=state.scroll
}
function activateDocument(entry){
 if(entry===activeDocument)return;
 suspendDocument();mountDocument(entry)
}
function switchDocument(index){
 const entry=documentEntries[index];
 if(!entry||!canChangeDocument())return false;
 activateDocument(entry);return true
}
function cycleDocument(direction){
 const n=documentEntries.length;
 if(n>1)return switchDocument((documentEntries.indexOf(activeDocument)+direction+n)%n)
}
// Decode and validate first. Installation is synchronous so a failed install
// can roll back without giving an input event access to a partial document.
function newDocument(install,fileName=''){
 const old=activeDocument;
 const replace=old.starter&&!documentDirty(old)&&hist.length===1&&!smartActive()&&!penState.owner;
 suspendDocument();
 const entry={fileName};
 documentEntries.push(entry);activeDocument=entry;
 try{
  smartNavigation();install();
  entry.initialName=documentRoot(entry).name
 }catch(error){
  documentEntries.pop();entry.node?.remove();
  if(recoverySession)clearTimeout(recoverySession.timer);
  mountDocument(old);throw error
 }
 if(replace){
  documentEntries.shift();old.node?.remove();
  releaseRecovery(old.state.recoverySession)
 }else old.starter=false;
 syncWindow()
}

function makeDocumentTab(entry){
 const node=document.createElement('div');
 node.className='documentTab';
 node.innerHTML='<button role="tab"><span></span></button><button data-close-document>'+icon('X',14)+'</button>';
 node.firstElementChild.onclick=e=>{
  if(e.detail)node.firstElementChild.blur();
  switchDocument(documentEntries.indexOf(entry))
 };
 node.lastElementChild.onclick=()=>closeDocument(documentEntries.indexOf(entry));
 $('#documentTabs [role=tablist]').append(node);
 return node
}
function syncDocumentTabs(){
 if(!doc)return;
 const bar=$('#documentTabs'),visible=documentEntries.length>1||!activeDocument.starter;
 bar.hidden=!visible;document.body.classList.toggle('hasDocuments',visible);
 if(!visible)return;
 $('#listDocuments').hidden=documentEntries.length<2;
 const names=new Map();
 let reveal=false;
 for(const entry of documentEntries){
  const node=entry.node??=makeDocumentTab(entry);
  const b=node.firstElementChild,name=documentTitle(entry),changed=documentDirty(entry),active=entry===activeDocument;
  const number=(names.get(name)||0)+1;names.set(name,number);
  const title=entry.caption=number===1?name:name+' ('+number+')';
  const label=title+(changed?' · 未保存':'');
  const root=documentRoot(entry),tip=label+' · '+root.w+' × '+root.h+' px';
  if(b.title!==tip)b.title=tip;
  if(b.getAttribute('aria-label')!==label){
   node.classList.toggle('dirty',changed);b.setAttribute('aria-label',label);
   b.firstElementChild.textContent=title;
   node.lastElementChild.title='关闭「'+title+'」';
   node.lastElementChild.setAttribute('aria-label','关闭「'+title+'」')
  }
  if(b.getAttribute('aria-selected')!==String(active)){
   node.classList.toggle('selected',active);b.setAttribute('aria-selected',active);
   b.tabIndex=active?0:-1;
   if(active)reveal=true
  }
 }
 if(reveal)activeDocument.node.scrollIntoView({block:'nearest',inline:'nearest'})
}
function setupDocumentTabs(){
 const strip=$('#documentTabs [role=tablist]');
 strip.onwheel=e=>{
  if(strip.scrollWidth>strip.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){
   strip.scrollLeft+=e.deltaY;e.preventDefault()
  }
 };
 strip.onkeydown=e=>{
  if(!e.target.matches('[role=tab]')||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   e.preventDefault();e.stopPropagation();
   if(cycleDocument(e.key==='ArrowLeft'?-1:1))activeDocument.node.firstElementChild.focus()
  }
 };
 $('#openDocuments').onclick=()=>action('open');
 $('#listDocuments').onclick=e=>{
  if(!canChangeDocument())return;
  popup(documentEntries.map((entry,i)=>{
   const root=documentRoot(entry);
   return ['document-'+i,'<span class="documentLabel">'+(entry===activeDocument?'✓ ':'')+esc(entry.caption)+
    (documentDirty(entry)?' · 未保存':'')+'</span>',root.w+' × '+root.h]
  }),e.currentTarget)
 }
}

function confirmDocumentClose(entry){
 const title=entry.caption||documentTitle(entry),smart=!!(entry.state?entry.state.smartSession:smartSession);
 if(host)return callMac('confirmDocumentClose',{title,smart});
 return new Promise(resolve=>{
  const d=document.createElement('dialog');
  d.id='documentDecision';d.setAttribute('aria-labelledby','documentQuestion');
  d.innerHTML='<form method="dialog"><b id="documentQuestion">保存对「'+esc(title)+'」的修改？</b><p>'+
   (smart?'保存时会将各层智能对象的修改应用到主项目。':'')+'选择不保存会删除该文档的恢复副本。</p><div>'+
   '<button value="discard" data-document-decision="discard">不保存</button>'+
   '<button class="outlined" value="cancel" data-document-decision="cancel">取消</button>'+
   '<button class="primary" value="save" autofocus data-document-decision="save">保存项目</button></div></form>';
  d.onclose=()=>{d.remove();resolve(d.returnValue||'cancel')};
  document.body.append(d);d.showModal()
 })
}
async function approveDocumentClose(entry){
 if(!documentDirty(entry))return true;
 const result=await confirmDocumentClose(entry);
 if(result==='discard')return true;
 if(result!=='save')return false;
 activateDocument(entry);
 return await save(true)
}
async function closeDocument(index=documentEntries.indexOf(activeDocument)){
 const entry=documentEntries[index],previous=activeDocument;
 if(!entry||!canChangeDocument())return false;
 closingDocuments=true;
 try{
  if(!await approveDocumentClose(entry))return false;
  if(entry===activeDocument)suspendDocument();
  documentEntries.splice(index,1);entry.node?.remove();
  const session=entry.state.recoverySession;
  if(!documentEntries.length){
   activeDocument={starter:true};documentEntries.push(activeDocument);
   smartNavigation();start(sampleDoc(sample))
  }else if(entry===activeDocument){
   mountDocument(previous!==entry?previous:documentEntries[Math.min(index,documentEntries.length-1)])
  }else syncWindow();
  await releaseRecovery(session);
  return true
 }catch(e){alert('关闭失败 · '+e.message);return false}
 finally{
  if(previous!==entry&&activeDocument!==previous)activateDocument(previous);
  closingDocuments=false
 }
}
async function prepareDocumentQuit(){
 if(!canChangeDocument())return false;
 const previous=activeDocument;
 closingDocuments=true;
 let approved=false;
 try{
  // Keep discarded backups until every prompt and save panel succeeds.
  for(const entry of [previous,...documentEntries.filter(e=>e!==previous)]){
   if(!await approveDocumentClose(entry))return false
  }
  await Promise.all(documentSessions().map(releaseRecovery));
  approved=true;
  return true
 }catch(e){alert('退出失败 · '+e.message);return false}
 finally{if(!approved){activateDocument(previous);closingDocuments=false}}
}
