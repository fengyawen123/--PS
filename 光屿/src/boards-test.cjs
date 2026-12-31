
const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'gyboards-'));console.log(dir);
const root=path.join(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1440,height:900},acceptDownloads:true});
  const errors=[];
  p.setDefaultTimeout(4500);p.on('pageerror',err=>{errors.push(err.message);console.log(err.message)});
  p.on('dialog',async d=>{if(d.type()==='alert'){errors.push(d.message());console.log(d.message())}await d.accept()});
  const click=s=>p.locator(s).first().click(),act=k=>click(`[data-a="${k}"]:visible`),ev=code=>p.evaluate(code);
  const drag=async(x,y,a,b)=>{await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(a,b,{steps:6});await p.mouse.up()};
  const snap=async n=>{await p.waitForTimeout(160);await p.screenshot({path:dir+'/'+n+'.png'})};
  const save=async(fn,name)=>{const dl=p.waitForEvent('download',{timeout:15000});await fn();await (await dl).saveAs(path.join(dir,name))};
  const open=async filepath=>{const picker=p.waitForEvent('filechooser');await act('open');await (await picker).setFiles(filepath);await p.waitForTimeout(500)};
  await p.goto(pathToFileURL(path.join(root,'光屿图片编辑器.html')).href);await p.waitForSelector('.row.current');
  await act('nav画板');await act('boardSample');await snap('Overview');
  assert.deepEqual(await ev('boards.map(b=>[b.w,b.h,b.layers.length])'),[[1536,1024,4],[576,1024,7],[1024,1024,8]]);
  await save(()=>p.keyboard.press('Meta+s'),'boards.gy');
  await act('boardBatch');await snap('export');
  await save(()=>click('#submit'),'boards.zip');
  await p.setViewportSize({width:1024,height:720});await snap('Small');await p.setViewportSize({width:1440,height:900});await p.waitForTimeout(180);
  const rect=await p.locator('#image').boundingBox();const x=rect.x+60,y=rect.y+90;
  await drag(x,y,x-32,y+73);assert.ok(await ev('doc.bx<0&&doc.by>0'));
  await act('undo');assert.deepEqual(await ev('[doc.bx,doc.by]'),[0,0]);await act('redo');assert.ok(await ev('doc.bx<0'));await act('undo');
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-50,y+2,{steps:5});
  assert.ok(await ev('doc.by===0&&$("#guides").children.length>0'));await snap('snap');
  await p.keyboard.press('Escape');await p.mouse.up();assert.deepEqual(await ev('[doc.bx,doc.by]'),[0,0]);
  await drag(rect.x+rect.width,rect.y+rect.height,rect.x+rect.width-39,rect.y+rect.height+20);
  assert.ok(await ev('doc.w<1536&&doc.h>1024&&doc.layers[0].w===1536'));
  await act('undo');
  await drag(260,164,430,230);assert.equal(await ev('boards.length'),4);
  await act('boardDelete');assert.equal(await ev('boards.length'),3);await act('undo');assert.equal(await ev('boards.length'),4);await act('redo');
  await act('boardNew');await p.selectOption('#fields select[name=preset]','1');await p.fill('[name=title]','手机 01');await click('#submit');
  assert.deepEqual(await ev('[doc.w,doc.h,doc.title,boards.length]'),[390,844,'手机 01',4]);
  await act('boardDuplicate');assert.equal(await ev('boards.length'),5);
  await act('boardArrange');await p.selectOption('#fields select[name=layout]','grid');await p.fill('[name=cols]','2');await p.fill('[name=gap]','65');await click('#submit');
  assert.deepEqual(await ev('[boards[1].bx,boards[2].by,boardGap]'),[1601,1089,65]);
  await click(".chosenBoard [data-a=boardRename]");await p.fill('#fields [name=title]','图文详情');await click('#submit');
  assert.equal(await ev('doc.title'),'图文详情');
  await act('boardEdit');await p.keyboard.press('b');
  const r=await p.locator('#image').boundingBox();await drag(r.x+40,r.y+40,r.x+80,r.y+75);
  assert.equal(await ev('boards[3].layers[0].src===cur().src'),false);
  await act('nav图层');await act('boardCopyLayer');await click('#submit');
  assert.deepEqual(await ev('[doc.title,doc.layers.length]'),['横版海报',5]);
  await act('undo');assert.equal(await ev('boards[0].layers.length'),4);
  await save(()=>p.keyboard.press('Meta+s'),'layout.gy');
  await open(path.join(dir,'boards.gy'));assert.deepEqual(await ev('[boards.length,boards[2].layers[1].mask.width,!!doc.layers[2].text]'),[3,1536,true]);
  const phone=await p.locator('.workspaceBoard').nth(1).boundingBox();
  await p.mouse.dblclick(phone.x+20,phone.y+40);
  assert.deepEqual(await ev('[doc.title,tool]'),['手机竖版','move']);
  await p.keyboard.press('a');await act('boardFit');await p.locator('.boardEntry').nth(2).click();
  assert.deepEqual(await ev('[doc.title,doc.layers.length]'),['方形社媒卡',8]);
  await act('boardDuplicate');assert.equal(await ev('boards.length'),4);
  await click('.matte');await act('maskInvert');
  assert.deepEqual(await ev('[ctx(boards[2].layers[1].mask).getImageData(0,0,1,1).data[3],ctx(boards[3].layers[1].mask).getImageData(0,0,1,1).data[3]]'),[0,255]);
  await act('undo');assert.equal(await ev('ctx(boards[3].layers[1].mask).getImageData(0,0,1,1).data[3]'),0);
  await p.keyboard.press('a');await act('boardFit');
  const cap=p.locator('.activeBoard .boardCap');await cap.dblclick();
  assert.equal(await ev("$('#caption').textContent"),'重命名画板');
  await p.keyboard.press('Escape');
  await open(path.join(dir,'layout.gy'));assert.deepEqual(await ev('[boards.length,boardGap,boards[4].title,boards[1].bx]'),[5,65,'图文详情',1601]);
  // Version 1 used inline PNGs. Build a fixture without the local sample pack.
  const legacy=await p.evaluate(()=>{
   const doc=sampleDoc(whiteCanvas(32,24)),base=doc.layers[0];
   const mask=whiteCanvas(32,24);ctx(mask).clearRect(0,0,8,8);
   return JSON.stringify({...doc,format:'guangyu-1',id:base.id,
    layers:doc.layers.map(l=>({...l,src:l.src.toDataURL(),mask:l===base?mask.toDataURL():undefined}))})
  });
  await open({name:'legacy.gy',mimeType:'application/json',buffer:Buffer.from(legacy)});
  assert.deepEqual(await ev('[boards.length,!!cur().mask,!!doc.layers[2].text,ctx(cur().mask).getImageData(0,0,1,1).data[3]]'),[1,true,true,0]);
  assert.deepEqual(errors,[]);console.log('ARTBOARD WORKFLOW PASS')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})

