// Exercise the real embedded PSD codec, not a mocked stack.
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const assert=require('node:assert/strict');
async function test(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1040,height:710}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(7000);
  await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
  await page.waitForSelector('.row.current');
  await page.evaluate(async()=>{
   window.confirm=()=>true;window.messages=[];window.alert=m=>messages.push(m);
   window.assertNested=(x,m)=>{if(!x)throw Error(m+' '+messages.join(' | '))};
   window.colored=(color,name)=>{
    const c=cn(42,28);ctx(c).fillStyle=color;ctx(c).fillRect(0,0,42,28);
    return layer(c,name)
   };
   window.colorOf=l=>ctx(l.src).getImageData(12,10,1,1).data.join();
   start({name:'横竖版',w:120,h:80,layers:[colored('#d50000','图标')]});
   for(const title of ['图标','按钮','导航栏']){
    cur().name=title;
    assertNested(await smartAction('smartConvert'),'wrap '+title)
   }
   const twin={...cur(),id:++uid,x:60,adj:emptyAdj(),name:'导航栏副本'};
   insert(twin,'创建共享副本');
   window.snapshot={doc,hist,index,data:cur().psdSpecial.asset.data,session:recoverySession.id};
   assertNested(smartInstances(cur()).length===2,'shared asset');
   assertNested(await smartAction('smartEdit'),'first open');
  });
  await page.locator('.row.current .picture').click({button:'right'});
  await page.locator('#menu [data-a=smartEdit]').click();
  await page.waitForFunction(()=>smartChain().length===2&&!busy);
  await page.locator('.row.current .picture').dblclick();
  await page.waitForFunction(()=>smartChain().length===3&&!busy);
  assert.equal(await page.locator('#smartBar').count(),1);
  assert.equal(await page.locator('.smartTrail button').count(),3);
  await page.evaluate(async()=>{
   insert(colored('#0066ff','撤销的草稿'),'改图标');
   assertNested(await smartAction('smartCancel')&&smartChain().length===2,'cancel leaf');
   assertNested(colorOf(cur())==='213,0,0,255','cancel leaves parent untouched');
   assertNested(await smartAction('smartEdit'),'reopen');
   insert(colored('#0066ff','图标修改'),'改图标');
   const before=smartSession;
   const orig=smartEncode;
   let calls=0;
   smartEncode=async(...a)=>{if(++calls===2)throw Error('模拟中间层编码失败');return orig(...a)};
   try{assertNested(!await smartAction('smartApplyAll'),'failure must abort')}
   finally{smartEncode=orig}
   assertNested(messages.pop()?.includes('编码失败')&&smartSession===before&&cur().name==='图标修改'&&
     snapshot.doc.layers.every(l=>l.psdSpecial.asset.data===snapshot.data),'atomic failure');
   assertNested(await recoveryFlush(true)&&recoverySession.id===snapshot.session,'recovery');
   window.savedDraft=await recoveryStorage('Read',{id:snapshot.session,time:recoverySession.time});
   const root=JSON.parse(savedDraft);
   assertNested(root.name==='横竖版'&&root.smartDraft.smartDraft.smartDraft.boards.length===1,'nested draft');
  });
  await page.locator('[data-a=smartBack-1]').click();
  await page.waitForFunction(()=>smartChain().length===1&&!busy);
  await page.evaluate(async()=>{
   assertNested(colorOf(cur())==='0,102,255,255','jump to ancestor');
   go(index-1);assertNested(colorOf(cur())==='213,0,0,255','one ancestor undo');
   go(index+1);
   assertNested(await smartAction('smartCancel')&&doc===snapshot.doc&&index===snapshot.index,'parent cancel');
   const bad=JSON.parse(savedDraft);
   bad.smartDraft.smartDraft.boards[0].layers[0].psdSpecial=null;
   let rejected=false;
   try{await restore(new Blob([JSON.stringify(bad)]))}catch{rejected=true}
   assertNested(rejected&&doc===snapshot.doc&&!smartActive(),'validate all drafts before opening');
   await restore(new Blob([savedDraft]));
   assertNested(smartChain().length===3&&cur().name==='图标修改','restore nested draft');
   await save();
   assertNested(smartChain().length===2&&colorOf(cur())==='0,102,255,255','save one level');
   await smartAction('smartApplyAll');
   assertNested(!smartActive()&&index===1&&doc.layers.every(l=>colorOf(l)==='0,102,255,255'),'apply all instances');
   go(0);assertNested(doc.layers.every(l=>colorOf(l)==='213,0,0,255'),'undo to initial');
   go(1);
   for(const format of ['project','PSD']){
    if(format==='project')await restore(new Blob([JSON.stringify(encodeProject())]));
    else {
     const copy=await importPSD(await (await exportPSD(doc)).blob.arrayBuffer(),'PSD');
     openWorkspace(copy.boards,copy.active)
    }
    assertNested(smartInstances(cur()).length===2,'shared instances after '+format);
    for(let i=0;i<3;i++)assertNested(await smartAction('smartEdit'),'read '+format+' depth '+i);
    assertNested(doc.layers.length===2&&doc.layers.some(l=>l.name==='图标修改'),'leaf edit after '+format);
    const old=smartChain()[0].hist;
    await smartAction('smartApplyAll');
    assertNested(!dirty&&hist===old&&index===0,'no-op kept exact original')
   }
   for(let i=0;i<3;i++)await smartAction('smartEdit');
   insert(colored('#00aa11','关闭时保存'),'修改');
   const downloadBackup=download;
   let saved;
   try{
    download=async blob=>{saved=JSON.parse(await blob.text());return true};
    assertNested(await save(true)&&!smartActive()&&saved.name==='PSD'&&!saved.smartDraft,'native close saves root')
   }finally{download=downloadBackup}
   assertNested(!messages.length,'unexpected warnings')
  });
  assert.deepEqual(errors,[]);
  console.log('PASS nested smart objects · 3 levels, breadcrumb, atomic return, linked instances, recovery, undo, .gy/PSD, close')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
