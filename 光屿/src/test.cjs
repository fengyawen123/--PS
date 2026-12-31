process.chdir(require('path').join(__dirname,'..'));
const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict'),path=require('path');
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
const context=await browser.newContext({offline:true,viewport:{width:1440,height:900},acceptDownloads:true});
const p=await context.newPage();const errors=[];
p.on('pageerror',e=>{console.error(e);errors.push(e)});p.on('requestfailed',req=>errors.push(req.url().slice(0,60)));
p.on('dialog',async d=>{console.log('dialog',d.message());await d.accept()})
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'lightisle-'));console.log(dir);
fs.copyFileSync('光屿图片编辑器.html',dir+'/index.html');
await p.goto('file://'+dir+'/index.html');await p.waitForSelector('.row',{timeout:15000});
let snap=async n=>{await p.waitForTimeout(220);await p.screenshot({path:dir+'/gy'+n+'.png'})};
await snap(1);


await p.setViewportSize({width:1280,height:720});await snap(2);
await p.setViewportSize({width:390,height:844});await snap(3);
await p.setViewportSize({width:1440,height:900});
const c=sel=>p.locator(sel).first().click({timeout:2000}),a=k=>c('[data-a="'+k+'"]'),tool=k=>c('[data-tool="'+k+'"]'),ev=code=>p.evaluate(code);
const drag=async(x,y,xx,yy)=>{await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(xx,yy,{steps:5});await p.mouse.up()};
const download=async(k,save,fmt='png')=>{const event=p.waitForEvent('download',{timeout:15000});await a(k);if(k==='export'){await p.selectOption('#fields select',fmt);await c('#submit')}const dl=await event;await dl.saveAs(dir+'/'+save);console.log(save,fs.statSync(dir+'/'+save).size)};
const open=async(file,place=false)=>{const event=p.waitForEvent('filechooser');await a(place?'place':'open');await (await event).setFiles(file);await p.waitForTimeout(450)};
const state=()=>ev('[doc.w,doc.h,doc.layers.length,cur().name,index]');
console.log(await state());
await c('[data-adj="0"][type="range"]');await p.keyboard.press('ArrowRight');await a('undo');await a('redo');
await c('[data-tab="filters"]');await c('[data-filter="retro"]');await snap(4);await a('undo');
await p.locator('.row .lname').nth(1).dblclick({timeout:2000});await p.fill('#inlineText','SUMMIT',{timeout:2000});await c('#inlineApply');assert.equal((await state())[3],'SUMMIT');
await a('nav文件');await download('save','test.gy');await download('export','test.png');
await download('export','test.jpg','jpeg');await download('export','test.webp','webp');
assert.equal(fs.readFileSync(dir+'/test.jpg').readUInt16BE(0),0xffd8);assert.equal(fs.readFileSync(dir+'/test.webp').toString('ascii',8,12),'WEBP');
await open(dir+'/test.png');assert.equal((await state())[2],1);
await a('add');await tool('brush');await drag(350,350,550,350);assert.deepEqual(await ev('[...ctx(image).getImageData(...Object.values(pt({clientX:450,clientY:350})),1,1).data]'),[112,228,194,255]);
await tool('erase');await drag(410,350,490,350);assert.equal(await ev('ctx(cur().src).getImageData(...Object.values(pt({clientX:450,clientY:350})),1,1).data[3]'),0);
await a('undo');await a('redo');
await tool('shape');await drag(300,300,450,400);await tool('select');await drag(320,320,360,360);await a('copy');console.log(await state());
await tool('crop');
// Fit changes with the available height, including the document strip.
// Check both crop dimensions against the image as actually displayed.
const frame=await p.locator('#image').boundingBox();
const x=px=>Math.round((px-frame.x)*1536/frame.width),y=px=>Math.round((px-frame.y)*1024/frame.height);
await drag(330,330,700,550);await a('apply');console.log(await state());
assert.deepEqual((await state()).slice(0,2),[x(700)-x(330),y(550)-y(330)]);
await a('undo');assert.equal((await state())[0],1536);await a('redo');
await open(dir+'/test.png',true);console.log(await state());
await open(dir+'/test.gy');assert.equal((await state())[3],'SUMMIT');assert.equal((await state())[2],4);await snap(5);
await c('#handles');await drag(560,245,630,265);await a('undo');await a('redo');await a('eye');await a('undo');
await a('nav图层');await a('duplicate');assert.equal((await state())[2],5);await a('delete');assert.equal((await state())[2],4);
await c('[data-tab="history"]');await c('[data-go="0"]');await c('[data-tab="adjust"]');
await a('compare');await a('compare');await a('in');await a('fit');

await a('nav文件');await a('new');await c('#submit');assert.deepEqual((await state()).slice(0,3),[1920,1080,1]);await tool('fill');await p.mouse.click(350,350);await tool('text');await p.mouse.click(350,350);await p.fill('#inlineText','新标题');await c('#inlineApply');assert.equal((await state())[3],'新标题');await a('nav图像');await a('right');console.log(await state());assert.equal((await state())[0],1080);
assert.equal(errors.length,0);console.log('PASS')
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
