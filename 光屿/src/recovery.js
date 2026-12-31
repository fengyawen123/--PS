// The document stays dirty until the user saves a project. Checkpoints are
// private, independent copies, keyed by session, never by the source filename.
let recoveryInterval=3,recoverySession,recoveryDB,recoveryProtection=false;
let recoveryTime=0,recoveryNotice='',recoveryLoading=false;
const recoveryDirty=()=>dirty||!!smartSession?.dirty;

function recoveryDatabase(){
 if(recoveryDB)return recoveryDB;
 recoveryDB=new Promise((resolve,reject)=>{
  const open=indexedDB.open('guangyu-recovery',1);
  open.onupgradeneeded=()=>{
   const db=open.result;
   db.createObjectStore('copies');
   db.createObjectStore('index')
  };
  open.onsuccess=()=>resolve(open.result);
  open.onerror=()=>reject(open.error)
 }).catch(e=>{recoveryDB=null;throw e});
 return recoveryDB
}
async function recoveryStorage(op,args={}){
 if(host)return callMac('recovery'+op,args);
 const pref='guangyu-recovery-interval';
 if(op==='Interval'){localStorage.setItem(pref,String(args.interval));return}
 const db=await recoveryDatabase();
 return new Promise((resolve,reject)=>{
  const write=op==='Write'||op==='Delete';
  const tx=db.transaction(['copies','index'],write?'readwrite':'readonly');
  const copies=tx.objectStore('copies'),meta=tx.objectStore('index');
  const key=args.id+'_'+args.time;
  let result;
  tx.oncomplete=()=>resolve(result);
  tx.onabort=()=>reject(tx.error||Error('浏览器无法保存恢复副本'));
  if(op==='Read'){
   const request=copies.get(key);
   request.onsuccess=()=>{result=request.result};
   return
  }
  if(op==='Write'){
   const {project,...info}=args;
   copies.put(project,key);meta.put(info,key)
  }
  // Clean up only within this document, in the same transaction as the write.
  const request=meta.getAll();
  request.onsuccess=()=>{
   const items=request.result.sort((a,b)=>b.time-a.time);
   if(op==='List'){
    result={items,interval:Number(localStorage.getItem(pref)??3)};
    return
   }
   for(const item of items.filter(i=>i.id===args.id).slice(op==='Write'?2:0)){
    const old=item.id+'_'+item.time;copies.delete(old);meta.delete(old)
   }
  }
 })
}

function newRecoverySession(){
 const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
 return {id,revision:0,saved:0,time:0,since:0,cache:new WeakMap()}
}
function recoveryStatus(){
 const b=$('#recoveryStatus'),s=recoverySession;if(!b||!s)return;
 const warn=s.error||recoveryNotice;
 const label=warn?'自动保存异常':s.writing?'自动保存中…':
  !recoveryInterval?'自动保存已关闭':s.revision!==s.saved?'等待自动保存':s.time?'已自动保存 '+new Date(s.time).toTimeString().slice(0,5):'自动保存已开启';
 b.classList.toggle('warning',!!warn);
 b.querySelector('span').textContent=label;
 b.title=warn||'自动保存与恢复 · 恢复副本不会覆盖原文件，⌘S 保存项目'
}
async function recoveryDelete(id){
 try{await recoveryStorage('Delete',{id});return true}
 catch(e){recoveryNotice='无法清理恢复副本 · '+(e.message||e);recoveryStatus();return false}
}
function recoveryBegin(){
 const s=recoverySession;
 recoverySession=newRecoverySession();
 recoveryStatus();
 if(!s)return;
 clearTimeout(s.timer);
 if(!recoveryProtection&&(s.time||s.writing))return recoveryDelete(s.id)
}
function recoverySchedule(s){
 clearTimeout(s.timer);
 if(!recoveryInterval||s!==recoverySession||!recoveryDirty()||s.revision===s.saved)return;
 const now=Date.now();
 s.since||=now;
 const delay=Math.min(recoveryInterval*1000,Math.max(0,s.since+Math.max(15000,recoveryInterval*1000)-now));
 s.timer=setTimeout(()=>recoveryFlush(),delay)
}
function recoveryChanged(){
 const s=recoverySession;
 if(!s)return;
 if(!recoveryDirty()){recoveryBegin();syncWindow();return}
 s.revision++;recoverySchedule(s);recoveryStatus()
}
async function recoveryFlush(manual=false){
 const s=recoverySession;
 if(!s||!recoveryDirty()||(!recoveryInterval&&!manual))return true;
 while(s.writing){
  try{await s.writing}catch{return false}
  if(s!==recoverySession)return false;
  if(s.error)return false
  if(!recoveryDirty()||(!recoveryInterval&&!manual))return true
 }
 if(!manual&&s.saved===s.revision)return true;
 clearTimeout(s.timer);
 if(drag||pending||(!manual&&(busy||modal.open))||inlineEdit?.composing||inlineEdit?.error||
   (inlineEdit&&!inlineEdit.field.value.trim())){
  s.since=0;recoverySchedule(s);return false
 }
 const revision=s.revision,time=Math.max(Date.now(),recoveryTime+1);
 recoveryTime=time;s.since=0;
 try{
  // Reuse only images from the preceding checkpoint. Brushes and mask tools
  // copy on write. Never cache partial strokes or modal previews.
  const cache=new WeakMap();
  const images={old:s.cache,next:cache};
  const workspace=encodeProject(images,smartSession);
  // Keep the original and the uncommitted embedded document separate.
  if(smartActive()&&dirty)workspace.smartDraft=encodeProject(images);
  const project=JSON.stringify(workspace);
  if(new Blob([project]).size>128*1024*1024-4096)throw Error('恢复副本超过 128 MiB，请另存精简工程');
  const meta={id:s.id,time,title:workspace.name+(workspace.smartDraft?' · 智能对象草稿':''),count:workspace.boards.length,layers:workspace.boards.reduce((n,b)=>n+b.layers.length,0)};
  s.writing=recoveryStorage('Write',{...meta,project});
  recoveryStatus();
  await s.writing;
  if(s!==recoverySession)return false;
  s.cache=cache;s.saved=revision;s.time=time;s.error='';
  return true
 }catch(e){
  if(s===recoverySession){
   const message=String(e.message||e);
   if(!s.error)toast('自动保存失败，请按 ⌘S 保存工程');
   s.error=message
  }
  return false
 }finally{
  s.writing=null;
  if(s===recoverySession&&s.revision!==revision)recoverySchedule(s);
  recoveryStatus()
 }
}

async function recoveryOpen(item){
 if(busy||drag||smartActive())return;
 if((dirty||penHasDraft())&&!confirm('恢复此版本将替换当前工作区。未保存的修改会丢失，继续吗？'))return;
 modal.close();progress('正在重新打开恢复副本…');
 try{
  const raw=await recoveryStorage('Read',{id:item.id,time:item.time});
  if(!raw)throw Error('该副本已不存在，请刷新恢复列表');
  // Keep the selected file until an explicit save. A failed read must not
  // consume the fallback copy or change the current workspace.
  recoveryProtection=recoverySession.id===item.id;
  await restore(new Blob([raw]));
  const s=recoverySession;
  s.id=item.id;s.time=item.time;
  dirty=true;hist[0].label='恢复项目';syncWindow();recoveryStatus();
  toast(smartActive()?'已恢复智能对象草稿 · 请应用或取消后另存项目':'已恢复「'+doc.name+'」 · 按 ⌘S 另存项目')
 }catch(e){alert('无法恢复该版本，请尝试上一版。\n'+(e.message||e))}
 finally{recoveryProtection=false;progress()}
}
function recoveryCenter(items,startup=false){
 if(modal.open||busy||drag||inlineEdit)return;
 const current=recoverySession.id;
 const previous=new Set();
 const when=t=>new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
 const output=items.map(({id,title,time,count,layers},i)=>{
  const earlier=previous.has(id);previous.add(id);
  const details=count&&layers?' · '+count+' 画板 · '+layers+' 图层':'';
  const tag=earlier?'上一版':id===current?'当前工程':'最新';
  return '<div class="backupRow"><div><b>'+esc(title)+'</b><small>'+tag+' · '+when(time)+details+'</small></div>'+
   '<button type="button" class="'+(i===0&&startup?'primary':'outlined')+'" data-restore="'+i+'">恢复</button>'+
   (!earlier&&id!==current?'<button type="button" data-forget="'+i+'" aria-label="删除该项目的恢复副本" title="删除该项目的恢复副本">'+icon('Trash2',15)+'</button>':'<span></span>')+'</div>'
 }).join('');
 const message=smartActive()?'恢复副本会保留未应用的智能对象草稿。请先返回父项目，再切换到其他版本。':startup?'上次编辑没有正常结束。请选择需要恢复的版本，或稍后从「文件」菜单重新打开。':'每个项目保留最近两个自动保存版本。按 ⌘S 另存项目后会清除本次副本。';
 const error=recoverySession.error||recoveryNotice;
 dialog(startup?'发现未保存的项目':'自动保存与恢复',
  '<div id="recoveryCenter"><p>'+message+'</p>'+(error?'<p class="backupError">'+esc(error)+'</p>':'')+
  '<div class="backupList">'+(output||'<div class="backupEmpty">'+icon('History',22)+'暂无恢复副本</div>')+'</div>'+
  '<button type="button" class="outlined" id="backupNow">立即保存恢复副本</button>'+
  '<label>自动保存间隔<select id="recoveryInterval">'+opts({'0':'关闭','3':'3 秒','15':'15 秒','60':'1 分钟'},String(recoveryInterval))+'</select></label>'+
  '<small>恢复副本仅存放在'+(host?'本机的应用支持目录':'当前浏览器中')+'，不会覆盖原稿。关闭自动保存不会删除已有副本。</small></div>',
  null,startup?'稍后处理':'完成');
 const root=$('#recoveryCenter');
 const manual=$('#backupNow');manual.disabled=!recoveryDirty();
 manual.onclick=async()=>{
  manual.disabled=true;
  const success=await recoveryFlush(true);
  if(!root.isConnected||!modal.open)return;
  modal.close();if(success)toast('已在本机保存恢复副本');
  await showRecovery()
 };
 root.querySelectorAll('[data-restore]').forEach(b=>{
  b.disabled=smartActive();
  b.onclick=()=>recoveryOpen(items[+b.dataset.restore])
 });
 root.querySelectorAll('[data-forget]').forEach(b=>b.onclick=async()=>{
  const item=items[+b.dataset.forget];
  if(!confirm('删除「'+item.title+'」的全部恢复副本？此操作不可撤销。'))return;
  await recoveryDelete(item.id);
  if(root.isConnected&&modal.open){modal.close();await showRecovery()}
 });
 $('#recoveryInterval').onchange=async e=>{
  const v=Number(e.target.value);
  try{
   await recoveryStorage('Interval',{interval:v});recoveryInterval=v;
   recoverySchedule(recoverySession);recoveryStatus()
  }catch(err){e.target.value=recoveryInterval;alert('无法保存设置 · '+(err.message||err))}
 }
}
async function showRecovery(startup=false,launch={}){
 if(recoveryLoading||(!startup&&(busy||modal.open)))return;
 recoveryLoading=true;
 try{
  const result=await recoveryStorage('List');
  const {items,interval}=result;
  recoveryNotice='';
  if([0,3,15,60].includes(interval))recoveryInterval=interval;
  for(const item of items)recoveryTime=Math.max(recoveryTime,item.time);
  if(!startup||(!launch.opening&&items.length&&!dirty))recoveryCenter(items,startup);
  else if(launch.interrupted)toast('编辑进程意外退出，未找到可恢复的副本')
 }catch(e){
  recoveryNotice=String(e.message||e);
  if(!startup)alert('无法读取恢复副本 · '+recoveryNotice)
 }finally{recoveryLoading=false;recoveryStatus()}
}
window.addEventListener('blur',()=>{if(document.visibilityState!=='hidden')recoveryFlush()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)recoveryFlush()});
