
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
 const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1340,height:812}});
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'mask-'));
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 p.on('dialog',d=>{if(d.type()==='alert')errors.push(d.message());d.accept()});
 p.setDefaultTimeout(6000);
 const click=sel=>p.locator(sel).first().click(),a=k=>click(`[data-a="${k}"]`),tool=k=>click(`[data-tool="${k}"]`),ev=code=>p.evaluate(code);
 await p.goto(pathToFileURL(path.join(__dirname,'../光屿图片编辑器.html')).href);
 await p.waitForSelector('#board canvas');
 await p.waitForSelector('.row.current');
 await ev(`const source=whiteCanvas(400,300),g=ctx(source);g.fillStyle='#768cab';g.fillRect(100,50,200,200);
 start({w:400,h:300,name:'蒙版',layers:[layer(source,'测试图层')]});window.checkA=(x,y)=>ctx(cur().mask).getImageData(x,y,1,1).data[3]`);
 const box=await p.locator('#image').boundingBox();
 const point=(x,y)=>[box.x+box.width*x/400,box.y+box.height*y/300];
 const drag=async(x,y,x2,y2)=>{await p.mouse.move(...point(x,y));await p.mouse.down();await p.mouse.move(...point(x2,y2),{steps:6});await p.mouse.up()};
 await tool('select');await drag(100,50,300,250);
 await a('maskAdd');assert.deepEqual(await ev('[editingMask(),checkA(125,100),checkA(10,10)]'),[true,255,0]);
 await drag(150,150,220,150);
 assert.equal(await ev('checkA(180,150)'),0);await a('undo');assert.deepEqual(await ev('[editingMask(),checkA(180,150)]'),[true,255]);
 await a('redo');assert.equal(await ev('checkA(180,150)'),0);
 await p.keyboard.press('x');await drag(150,150,220,150);assert.equal(await ev('checkA(180,150)'),255);
 await a('maskInvert');assert.equal(await ev('checkA(180,150)'),0);await a('maskInvert');
 await a('maskToggle');assert.equal(await ev('cur().maskDisabled'),true);
 await a('maskToggle');await a('view-mono');await a('view-red');await a('view-normal');
 for(const [k,v] of [['density','75'],['feather','3']]){
  const el=p.locator(`input[data-mask="${k}"][type=number]`);await el.fill(v);await el.press('Tab')
 }
 assert.deepEqual(await ev('[cur().density,cur().feather,ctx(effectiveMask(cur())).getImageData(10,10,1,1).data[3]]'),[75,3,64]);
 await p.screenshot({path:dir+'/panel.png'});
 const save=async(k,name)=>{
  const dl=p.waitForEvent('download');await a('nav文件');await a(k);await (await dl).saveAs(dir+'/'+name)
 };
 const open=async name=>{const picker=p.waitForEvent('filechooser');await a('open');await (await picker).setFiles(dir+'/'+name);await p.waitForTimeout(200)};
 await save('save','layer.gy');await save('psd','layer.psd');
 await open('layer.psd');assert.deepEqual(await ev('[cur().mask.width,checkA(10,10),checkA(180,150)]'),[400,64,255]);
 await open('layer.gy');assert.deepEqual(await ev('[cur().density,cur().feather,checkA(10,10)]'),[75,3,0]);
 await click('.row .matte');await a('maskDelete');
 assert.equal(await ev('!!cur().mask'),false);
 await tool('wand');await p.mouse.click(...point(50,50));assert.deepEqual(await ev('[checkA(150,150),checkA(10,10)]'),[255,0]);
 await a('maskApply');assert.deepEqual(await ev('[!!cur().mask,ctx(cur().src).getImageData(10,10,1,1).data[3]]'),[false,0]);
 await a('undo');assert.equal(await ev('!!cur().mask'),true);
 await a('nav图像');await a('levels');await click('#fields [name="v1"]');await p.keyboard.press('ArrowRight');await click('#submit');assert.ok(await ev('cur().levels[1]!==1'));
 assert.deepEqual(errors,[]);console.log('MASK / LEVELS TEST PASS',dir)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})

