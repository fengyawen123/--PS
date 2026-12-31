// Offline Chrome integration test. Fixtures are generated in memory.
const {chromium}=require('playwright');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true}),errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
  await page.goto(pathToFileURL(path.join(__dirname,'../光屿图片编辑器.html')).href);
  await page.waitForSelector('.row',{timeout:10000});
  console.log(await page.evaluate(async()=>{
   const errors=[],check=(v,m)=>{if(!v)throw Error(m+'\n'+errors.join('\n'))};
   window.confirm=()=>true;window.alert=m=>errors.push(m);
   const solid=(w,h,color)=>{
    const c=cn(w,h),g=ctx(c);g.fillStyle=color;g.fillRect(0,0,w,h);return c
   };
   const rgba=(c,x=3,y=3)=>ctx(c).getImageData(x,y,1,1).data.join();
   const l=layer(solid(12,8,'red'),'标签',7,9,{w:16,h:24,q:1,flip:true,alpha:85,mask:solid(12,8,'white')});
   const parent={name:'父项目',w:64,h:64,layers:[l]};
   start(parent);
   const mask=l.mask;
   check(await smartAction('smartConvert')&&smartLayer(l),'convert');
   check(l.psdSpecial.asset.name==='标签.psd'&&mask===l.mask,'conversion kept mask');
   const oldAsset=l.psdSpecial.asset;
   const second={...l,id:++uid,adj:emptyAdj(),x:32};
   insert(second,'复制智能对象');
   check(smartInstances(second).length===2,'shared copy');
   const saved={doc,hist,zoom,id,index,recovery:recoverySession.id};
   check(await smartAction('smartEdit')&&smartActive()&&$('#smartBar'),'open');
   const checkpoint=recoverySession.time;
   check(recoverySession.id===saved.recovery&&checkpoint>0,'parent checkpoint before editing');
   check(doc.w===12&&doc.h===8&&cur().alpha===100&&!cur().mask,'parent properties remain outside');
   insert(layer(solid(12,8,'blue'),'新内容'),'编辑子文档');
   check(await smartAction('smartCancel')&&!smartActive(),'cancel');
   check(recoverySession.id===saved.recovery,'parent session preserved on cancel');
   check(doc===saved.doc&&hist===saved.hist&&index===saved.index&&id===saved.id&&zoom===saved.zoom,'restore workspace');
   check(oldAsset===l.psdSpecial.asset&&rgba(l.src)==='255,0,0,255','unchanged');
   check(await smartAction('smartEdit'),'reopen');
   insert(layer(solid(12,8,'blue'),'新内容'),'编辑子文档');
   const interval=recoveryInterval,previous=recoverySession.time;recoveryInterval=.05;
   check(await smartAction('smartApply')&&!smartActive(),'apply');
   for(let i=0;i<60&&recoverySession.time===previous;i++)await delayPaint();
   recoveryInterval=interval;
   check(recoverySession.id===saved.recovery&&recoverySession.time>previous,'auto recovery resumes on apply');
   const project=JSON.parse(await recoveryStorage('Read',{id:saved.recovery,time:recoverySession.time}));
   check(project.name==='父项目'&&project.psdAssets[0].data===l.psdSpecial.asset.data,'checkpoint includes updated parent asset');
   check(index===saved.index+1&&doc===saved.doc&&dirty&&hist===saved.hist,'single revision');
   check(l.x===7&&l.y===9&&l.q===1&&l.flip&&l.alpha===85&&l.mask===mask&&l.w===16&&l.h===24,'transform and mask');
   check(rgba(l.src)==='0,0,255,255'&&rgba(second.src)==='0,0,255,255'&&l.psdSpecial.asset===second.psdSpecial.asset,'shared update');
   check(await smartAction('smartEdit')&&doc.layers.length===2,'layered content');
   check(await smartAction('smartApply')&&!smartActive()&&index===saved.index+1,'no-op keeps original asset');
   go(index-1);
   check(cur().psdSpecial.asset===oldAsset&&rgba(cur().src)==='255,0,0,255','undo');
   go(index+1);
   check(rgba(cur().src)==='0,0,255,255','redo');
   await restore(new Blob([JSON.stringify(encodeProject())]));
   check(smartInstances(cur()).length===2&&await smartAction('smartEdit')&&doc.layers.length===2,'.gy layered shared content');
   await smartAction('smartCancel');
   const output=await exportPSD(doc);
   const restored=await importPSD(await output.blob.arrayBuffer(),'回读');
   openWorkspace(restored.boards,restored.active);
   check(smartInstances(cur()).length===2&&await smartAction('smartEdit')&&doc.layers.length===2,'PSD layered shared content');
   await smartAction('smartCancel');
   check(await smartAction('smartIndependent')&&smartInstances(cur()).length===1,'independent copy');
   const green=solid(5,11,'lime'),data=psdStringBytes(green.toDataURL().split(',')[1]);
   check(await smartAction('smartReplace',new File([data],'新内容.png')),'replace png');
   check(rgba(cur().src)==='0,255,0,255'&&rgba(doc.layers[0].src)==='0,0,255,255','only independent layer updated');
   check(cur().psdSpecial.asset.data===psdBytesString(data),'exact png');
   check(await smartAction('smartEdit')&&doc.w===5&&doc.h===11,'native png dimensions');
   await smartAction('smartCancel');
   const psb=agPsd.writePsd({width:5,height:11,children:[{canvas:green,name:'PSB 图层'}]},{psb:true,noBackground:true});
   check(await smartAction('smartReplace',new File([psb],'新内容.psb')),'replace psb');
   check(await smartAction('smartEdit')&&cur().name==='PSB 图层','edit psb');
   insert(layer(solid(5,11,'yellow'),'未提交草稿'),'编辑子文档');
   check(await recoveryFlush(true),'flush child draft');
   const draft=await recoveryStorage('Read',{id:recoverySession.id,time:recoverySession.time});
   check(JSON.parse(draft).smartDraft,'child draft exists');
   await smartAction('smartCancel');
   await restore(new Blob([draft]));
   check(smartActive()&&cur().name==='未提交草稿','recovered child workspace');
   check(await smartAction('smartApply')&&rgba(cur().src)==='255,255,0,255','apply recovered child workspace');
   go(index-1);
   check(rgba(cur().src)==='0,255,0,255','undo recovered changes');
   check(errors.length===0,'unexpected messages');
   const before=cur().psdSpecial,revision=index;
   check(!await smartAction('smartReplace',new File(['invalid'],'错误.psd'))&&
    cur().psdSpecial===before&&revision===index&&errors.length===1,'invalid replacement rollback');
   const c=cn(8,8);smartDraw(c,green,[0,0,5,0,8,8,0,8]);
   check(rgba(c)==='0,255,0,255'&&rgba(c,7,0)==='0,0,0,0','perspective preview');
   return '智能对象测试通过 · 转换、编辑、取消、共享和独立副本、撤销、.gy、PSD、PNG、PSB、草稿恢复、透视与异常保护'
  }));
  page.setDefaultTimeout(4500);
  await page.locator('.row.current .picture').dblclick();
  await page.locator('#smartBar [data-a=smartCancel]').click();
  await page.locator('#smartBar').waitFor({state:'detached'});
  await page.locator('.row.current .picture').click({button:'right'});
  const pick=page.waitForEvent('filechooser');
  await page.locator('#menu [data-a=smartReplace]').click();
  const png=await page.evaluate(()=>cn(19,11).toDataURL().split(',')[1]);
  await (await pick).setFiles({name:'替换.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.waitForFunction(()=>!busy&&cur().psdSpecial.asset.name==='替换.png'&&doc.name==='回读');
  console.log('界面通过 · 双击进入、取消、右键选择文件替换，项目未切换');
  if(errors.length)throw Error(errors.join('\n'))
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
