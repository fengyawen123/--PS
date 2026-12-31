
const host=window.webkit?.messageHandlers?.desktop;
let busy=false, lastState;
const callMac=(op,args={})=>host.postMessage({op,...args});
function syncWindow(){
 recoveryStatus();syncDocumentTabs();
 if(!host||!doc)return;
 const edited=documentEntries.some(documentDirty);
 const state=JSON.stringify([doc.name,edited]);
 if(state!==lastState){
  lastState=state;callMac('state',{title:doc.name,dirty:edited}).catch(console.error)
 }
}
function desktopReady(){
 if(!host)return showRecovery(true);
 document.body.classList.add('mac');
 callMac('ready',{menus:Object.entries(menus).map(([title,items])=>({title,items}))}).then(launch=>showRecovery(true,launch)).catch(e=>alert(e.message))
}
function desktopCommand(key){
 if(busy||drag)return;
 if(document.activeElement.matches('input,textarea')&&['undo','redo','selectAll'].includes(key)){
  document.execCommand(key);return
 }
 if(!modal.open&&finishInline(true))action(key)
}
function progress(msg){
 busy=!!msg;
 const ui=$('#progress');
 ui.hidden=!busy;ui.querySelector('span').textContent=msg||''
}
const delayPaint=()=>new Promise(r=>setTimeout(r,40));
function blobData(blob){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob)
 })
}
async function download(blob,name){
 if(blob.size>128*1024*1024)throw Error('文件超过 128 MB，请缩小图像或合并图层。');
 if(host)return await callMac('save',{data:await blobData(blob),name:name.replace(/[\/:]/g,'_')});
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);return true
}
async function save(closing=false){
 if(busy||drag||modal.open||!finishInline(true))return false;
 if(penDrawing()&&!penFinish(false))return false;
 if(smartActive()){
  const applied=await smartAction(closing?'smartApplyAll':'smartApply');
  if(!closing||!applied||smartActive())return false
 }
 try{
  progress('正在保存全部画板…');await delayPaint();
  const project=encodeProject();
  const blob=new Blob([JSON.stringify(project)],{type:'application/octet-stream'});
  const saved=await download(blob,doc.name+'.gy');
  if(saved){dirty=false;await recoveryBegin();syncWindow();toast(host?'已保存分层项目':'已请求下载分层项目')}
  return saved
 }catch(e){alert('保存失败 · '+e.message);return false}
 finally{progress()}
}
async function receiveDesktopFile(f,place=false){
 if(!f)return true;
 const ext=f.name.split('.').at(-1).toLowerCase();
 const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(f.data):Uint8Array.from(atob(f.data),s=>s.charCodeAt(0));
 return openFiles([new File([bytes],f.name,{type:'image/'+(ext==='jpg'?'jpeg':ext)})],place,!!f.batch)
}
async function receiveFinderFile(file,place=false){
 if(!canChangeDocument())return false;
 return receiveDesktopFile(file,place)
}
async function openDesktop(place){
 try{await callMac('open',{place})}catch(e){alert('打开失败 · '+e.message)}
}
function psdInfo(warnings,report){
 if(warnings.length)showPsdReport(report,warnings)
}
async function readPSD(file,place,batch=false){
 try{
  progress('正在读取 PSD 图层…');await delayPaint();
  const result=await importPSD(await file.arrayBuffer(),file.name.replace(/\.psd$/i,''));
  if(place&&result.boards.length>1){
   // "Place" appends the board set as one undoable operation, without
   // overwriting the current workspace or discarding the source offsets.
   const {bx,by}=nextAt(),minX=Math.min(...result.boards.map(b=>b.bx)),minY=Math.min(...result.boards.map(b=>b.by));
   const added=result.boards.map((b,i)=>prepareBoard({...b,bx:b.bx-minX+bx,by:b.by-minY+by,psdOutside:false},doc.name,boards.length+i));
   doc.last=id;boardPreviews.delete(doc);boards.push(...added);
   leaveMask();doc=added[result.active];origin=doc.reference;id=doc.last;rect=null;handles=false;
   tool='move';commit('导入 PSD 画板');fitBoards()
  }else if(place){
   const ls=result.doc.layers;
   // Insert above the current outer folder so it stays intact.
   let i=doc.layers.indexOf(cur());
   const folder=cur().groups?.[0];
   if(folder)while(doc.layers[i+1]?.groups?.[0]===folder)i++;
   doc.layers.splice(i+1,0,...ls);id=result.doc.last;
   leaveMask();setTool('move');commit('导入 PSD 图层')
  }else newDocument(()=>openWorkspace(result.boards,result.active),file.name);
  if(batch&&result.warnings.length)toast(file.name+' 有兼容性提醒，请在对应标签查看「PSD 检查」');
  else psdInfo(result.warnings,result.report)
 }finally{progress()}
}
async function writePSD(name=activeTitle(),workspace=false,target=doc){
 try{
  progress(workspace?'正在编码全部画板和图层…':'正在编码 PSD 图层和蒙版…');await delayPaint();
  const {blob,warnings,report}=workspace?await exportWorkspacePSD(boards):await exportPSD(target);
  if(warnings.length&&!await confirmPsdExport(report,warnings))return;
  if(await download(blob,name+'.psd'))toast(host?'已保存 PSD 副本':'已请求下载 PSD 副本')
 }catch(e){alert('无法导出 PSD · '+e.message)}
 finally{progress()}
}
async function cutout(){
 if(!host){setTool('wand');toast('智能抠图请使用光屿 Mac 版。网页版可用魔棒点击背景。');return}
 const l=cur();
 if(!writable())return;
 if(l.mask&&!confirm('识别主体后将替换当前蒙版，原图保留。继续吗？'))return;
 const src=l.src;
 try{
  let x=0,y=0,w=src.width,h=src.height;
  if(tool==='select'&&rect){
   const inv=fromLocal(l).inverse(),a=inv.transformPoint(rect),b=inv.transformPoint({x:rect.x+rect.w,y:rect.y+rect.h});
   x=Math.max(0,Math.floor(Math.min(a.x,b.x)));y=Math.max(0,Math.floor(Math.min(a.y,b.y)));
   w=Math.min(w,Math.ceil(Math.max(a.x,b.x)))-x;h=Math.min(h,Math.ceil(Math.max(a.y,b.y)))-y;
   if(w<24||h<24)throw Error('请在当前图层上框选更大的区域。')
  }
  progress('正在本机识别主体…');await delayPaint();
  const crop=cn(w,h);ctx(crop).drawImage(src,-x,-y);
  const data=await callMac('cutout',{data:crop.toDataURL().split(',')[1]});
  const patch=await decode('data:image/png;base64,'+data);
  if(w!==patch.width||h!==patch.height)throw Error('返回的蒙版与原图尺寸不一致。');
  const m=cn(src.width,src.height);ctx(m).drawImage(patch,x,y);
  setMask(l,m,'智能抠图');toast('已生成主体蒙版 · 用画笔修边，X 切换隐藏与恢复')
 }catch(e){alert('智能抠图 · '+e.message+'\n可用矩形选框圈出主体后重试，或用魔棒点击背景。')}
 finally{progress()}
}
function levelChannel(value,levels){
 const [low,gamma,high]=levels;
 return 255*Math.pow(clamp((value-low)/(high-low),0,1),1/gamma)
}
function levelsDialog(){
 const l=cur();if(!writable())return;
 const original=l.levels;
 const html=[['黑场',0,254,1],['中间调',.1,4,.01],['白场',1,255,1]].map(([label,min,max,step],i)=>
  `<div class="control"><label>${label}</label><output>${(original||[0,1,255])[i]}</output><input name="v${i}" type="range" min="${min}" max="${max}" step="${step}" value="${(original||[0,1,255])[i]}"></div>`).join('');
 let applied=false;
 dialog('输入色阶 · RGB',html,()=>{
  applied=true;commit('调整色阶')
 });
 modal.addEventListener('close',()=>{if(!applied){l.levels=original;render()}},{once:true});
 const inputs=$$('#fields input');
 for(const [i,s] of inputs.entries())s.oninput=()=>{
  const v=inputs.map(e=>+e.value);
  if(v[0]>=v[2]){v[i]=i===0?v[2]-1:v[0]+1;s.value=v[i]}
  l.levels=v;s.previousElementSibling.value=s.value;compare=false;draw();histogram()
 }
}


async function encodePixels(c,format,quality){
 const mime='image/'+format;
 const blob=await new Promise(resolve=>c.toBlob(resolve,mime,quality));
 if(format==='webp'&&blob?.type!==mime)return encodeWebP(c,quality);
 if(!blob||blob.type!==mime)throw Error('编码失败，请尝试其他格式或减小图片尺寸。');
 return blob
}
function exportPixels(c,v){
 return saveRaster(v,()=>encodePixels(c,v.format,+v.quality/100))
}
function exportBoardPixels(target,v){
 if(target.psdArtboard?.hidden)return toast('请先在图层面板显示画板「'+target.title+'」');
 return saveRaster(v,()=>boardArchive.encode(target,v.format,+v.quality/100))
}
async function saveRaster(v,encode){
 progress('正在导出图片…');
 try{
  const filename=v.name+'.'+(v.format==='jpeg'?'jpg':v.format);
  const blob=await encode();
  const ok=await download(blob,filename);
  if(ok)toast((host?'已保存 ':'已请求下载 ')+filename);
  return ok
 }catch(e){alert('导出失败 · '+e.message)}
 finally{progress()}
}
