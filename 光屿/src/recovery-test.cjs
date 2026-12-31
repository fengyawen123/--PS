// Offline, non-persistent browser context. Closing a page without unload
// simulates loss of the editing process while keeping its IndexedDB files.
const {chromium}=require('playwright');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({offline:true,viewport:{width:1280,height:800}});
  const errors=[],alerts=[];
  async function open(){
   const p=await context.newPage();
   p.setDefaultTimeout(8000);
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',d=>{alerts.push(d.message());return d.accept()});
   await p.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
   await p.waitForFunction(()=>recoverySession&&!recoveryLoading&&doc);
   return p
  }
  let p=await open();
  await p.evaluate(()=>{
   const label=textLayer({value:'版本一',size:18,font:'Arial',spacing:0,color:'#ffffff'},60,30);
   label.mask=cn(label.src.width,label.src.height);ctx(label.mask).fillRect(1,2,8,5);
   const a={title:'横版',name:'工程 <测试>',w:120,h:60,layers:[label]};
   const b={title:'竖版',w:36,h:72,bx:128,layers:[layer(cn(36,72),'底图')]};
   openWorkspace([a,b]);
   commit('修改')
  });
  await p.waitForFunction(()=>recoverySession.time>0);
  assert.deepEqual(await p.evaluate(()=>[dirty,hist.length,recoverySession.saved]),[true,2,1]);
  await p.evaluate(async()=>{
   cur().name='版本二';commit('改名');
   await recoveryFlush();
   cur().name='版本三';commit('改名');
   await recoveryFlush();
   const {items}=await recoveryStorage('List');
   if(items.length!==2)throw Error('rotation failed');
   const previous=JSON.parse(await recoveryStorage('Read',items[1]));
   if(previous.boards[0].layers[0].name!=='版本二')throw Error('wrong copy');
   const write=recoveryStorage;
   recoveryStorage=(op,args)=>op==='Write'?Promise.reject(Error('测试磁盘已满')):write(op,args);
   cur().name='未写入';commit('写入失败');
   const [a,b]=await Promise.all([recoveryFlush(),recoveryFlush()]);
   recoveryStorage=write;
   if(a||b||!dirty||!document.querySelector('#recoveryStatus.warning')||
      (await recoveryStorage('List')).items[0].time!==items[0].time)throw Error('lost previous checkpoint');
   // A browser may dispatch visibilitychange on close and retry the
   // failed write. Prevent that retry while simulating a damaged file.
   recoveryInterval=0;clearTimeout(recoverySession.timer);
   // Damage only the newest payload, leaving its metadata untouched.
   await recoveryStorage('Write',{...items[0],project:'{"format":'})
  });
  await p.close({runBeforeUnload:false});
  p=await open();
  assert.equal(await p.locator('[data-restore]').count(),2);
  await p.click('[data-restore="0"]');
  await p.waitForFunction(()=>!busy);
  assert.ok(alerts.some(s=>s.includes('无法恢复')),JSON.stringify([alerts,errors,await p.evaluate(()=>[dirty,busy,modal.open,doc.name])]));
  assert.equal(await p.evaluate(()=>dirty),false);
  await p.click('#recoveryStatus');
  await p.click('[data-restore="1"]');
  await p.waitForFunction(()=>dirty&&!busy);
  assert.deepEqual(await p.evaluate(()=>[doc.name,boards.length,cur().name,cur().text.value,ctx(cur().mask).getImageData(1,2,1,1).data[3],hist.length]),
   ['工程 <测试>',2,'版本二','版本一',255,1]);
  await p.click('#recoveryStatus');
  await p.selectOption('#recoveryInterval','0');
  await p.waitForFunction(()=>recoveryInterval===0);
  await p.click('#submit');
  await p.evaluate(async()=>{
   const stamp=recoverySession.time;
   cur().name='手动版';commit('改名');
   await recoveryFlush();
   if(recoverySession.time!==stamp)throw Error('disabled timer wrote a checkpoint')
  });
  await p.click('#recoveryStatus');
  await p.click('#backupNow');
  await p.waitForFunction(()=>modal.open&&recoverySession.saved===recoverySession.revision);
  assert.equal(await p.locator('[data-restore]').count(),2);
  await p.click('#submit');
  await p.evaluate(async()=>{
   const saveFile=download;
   download=async()=>false;
   if(await save()||!dirty||(await recoveryStorage('List')).items.length!==2)throw Error('cancel lost recovery');
   download=saveFile;
   if(!await save()||dirty||(await recoveryStorage('List')).items.length)throw Error('cleanup on .gy save');
  });
  await p.close();
  p=await open();
  assert.deepEqual(await p.evaluate(()=>[recoveryInterval,modal.open]),[0,false]);
  await p.click('#recoveryStatus');
  await p.selectOption('#recoveryInterval','3');
  await p.waitForFunction(()=>recoveryInterval===3);
  await p.click('#submit');
  await p.evaluate(async()=>{
   const label=doc.layers.find(l=>l.text);
   startInline(label);
   inlineEdit.field.value='输入中的标题';
   inlineEdit.field.dispatchEvent(new Event('input',{bubbles:true}));
   if(!await recoveryFlush())throw Error('inline checkpoint');
   const previous=(await recoveryStorage('List')).items[0];
   const data=JSON.parse(await recoveryStorage('Read',previous));
   if(!data.boards[0].layers.some(l=>l.text?.value==='输入中的标题'))throw Error('missing draft');
   finishInline(false);
   if(dirty||(await recoveryStorage('List')).items.length)throw Error('cancelled inline edit still pending');
   action('add');action('add');go(index-1);
   await recoveryFlush();
   const {items}=await recoveryStorage('List');
   if(items[0].layers!==doc.layers.length)throw Error('undo copy')
  });
  await p.close({runBeforeUnload:false});
  p=await open();
  await p.click('[data-forget]');
  await p.waitForSelector('.backupEmpty');
  assert.deepEqual(errors,[]);
  console.log('RECOVERY PASS · restart, fallback, partial edits, disabled, manual, failed, cancelled, cleanup, undo')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
