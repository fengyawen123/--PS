// Run after node src/build.cjs. All artwork and project roundtrips stay in memory.
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

async function run(browser){
 const page=await browser.newPage({offline:true,viewport:{width:1440,height:900}});
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on('pageerror',error=>{errors.push(error.message);console.error(error)});
 page.on('dialog',async dialog=>{errors.push(dialog.message());await dialog.dismiss()});
 await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
 await page.waitForSelector('.row.current');
 await page.evaluate(()=>start({...blankBoard('形状',700,440,'none'),name:'矢量检查'}));
 const press=k=>page.keyboard.press(k);
 const pos=(x,y)=>page.evaluate(([x,y])=>{
  const r=board.getBoundingClientRect();
  return [r.left+x*zoom,r.top+y*zoom]
 },[x,y]);
 const drag=async(x,y,u,v,cancel=false)=>{
  await page.mouse.move(...await pos(x,y));await page.mouse.down();
  await page.mouse.move(...await pos(u,v),{steps:4});
  if(cancel)await press('Escape');
  await page.mouse.up()
 };
 const field=k=>page.locator('[data-vector="'+k+'"]');
 const edit=async(k,value)=>{
  await field(k).fill(String(value));await field(k).blur()
 };
 const frame=()=>page.evaluate(()=>{const {x,y,w,h}=cur();return [x,y,w,h]});
 const model=()=>page.evaluate(()=>cur().vector);
 const pixel=(x,y)=>page.evaluate(([x,y])=>[...ctx(image).getImageData(x,y,1,1).data],[x,y]);

 await press('u');
 await drag(-10,40,-5,110);
 assert.equal(await page.evaluate(()=>doc.layers.length),1);
 await drag(50,40,180,110,true);
 assert.equal(await page.evaluate(()=>doc.layers.length),1);
 await drag(50,40,180,110);
 assert.equal((await model()).kind,'rect');
 assert.deepEqual(await frame(),[50,40,130,70]);
 await press('v');
 assert.deepEqual(await page.evaluate(()=>[box.style.display,round(parseFloat(box.style.width)/zoom),round(parseFloat(box.style.height)/zoom)]),['block',130,70]);
 await page.mouse.dblclick(...await pos(90,60));
 assert.equal(await page.evaluate(()=>tool),'shape');
 await field('fillColor').evaluate(el=>{
  el.value='#e55a22';
  for(const kind of ['input','change'])el.dispatchEvent(new Event(kind,{bubbles:true}))
 });
 assert.deepEqual(await pixel(60,50),[229,90,34,255]);
 await edit('radius',20);
 assert.equal((await model()).kind,'roundRect');
 assert.equal((await pixel(50,40))[3],0);
 await edit('strokeWidth',6);
 assert.deepEqual(await frame(),[47,37,136,76]);
 await press('Meta+z');
 assert.deepEqual(await frame(),[50,40,130,70]);
 await press('Meta+Shift+z');
 assert.deepEqual(await frame(),[47,37,136,76]);
 await press('u');
 await field('stroke').uncheck();
 await field('kind').selectOption('circle');
 assert.equal((await model()).kind,'roundRect','switching tools must not convert existing layers');
 await page.keyboard.down('Shift');await drag(208,40,298,80);await page.keyboard.up('Shift');
 assert.deepEqual(await frame(),[208,40,90,90]);
 assert.equal((await pixel(208,40))[3],0);
 assert.equal((await pixel(253,85))[3],255);
 for(const [i,kind] of ['triangle','polygon','star'].entries()){
  await field('kind').selectOption(kind);
  const x=330+110*i;
  await drag(x,40,x+90,130);
  assert.equal((await model()).kind,kind);
  if(kind!=='triangle'){
   await edit('sides',7);
   assert.equal((await model()).points.length,kind==='star'?14:7)
  }
  assert.deepEqual(await frame(),[x,40,90,90])
 }
 await field('kind').selectOption('line');
 await drag(80,160,240,160);
 assert.equal((await model()).closed,false);
 assert.equal((await pixel(90,160))[3],255);
 await press('l');
 await drag(440,250,120,250);
 assert.equal((await model()).kind,'arrow');
 assert.equal((await pixel(146,240))[3],255);
 assert.equal((await pixel(414,240))[3],0);
 await field('heads').selectOption('both');
 assert.equal((await pixel(414,240))[3],255);
 assert.equal((await model()).points.length,10);
 await field('heads').selectOption('start');
 assert.equal((await pixel(146,240))[3],0);
 await edit('shaft',14);
 assert.equal((await model()).shaft,14);
 await field('heads').selectOption('both');
 await page.locator('[data-position=w]').fill('480');
 await page.locator('[data-position=w]').blur();
 assert.equal(await page.evaluate(()=>cur().src.width),480);
 const check=await page.evaluate(async()=>{
  const before=image.toDataURL();
  const p=JSON.stringify(encodeProject());
  await restore(new Blob([p]));
  return [before===image.toDataURL(),cur().vector.heads,doc.layers.map(l=>l.vector?.kind??'')];
 });
 assert.deepEqual(check,[true,'both',['','roundRect','circle','triangle','polygon','star','line','arrow']]);
 await page.locator('[data-tab=info]').click();
 await page.locator('[data-a=inspectVector]').click();
 await field('heads').selectOption('end');
 assert.equal((await model()).points.length,7);
 const bounds=await page.evaluate(()=>vectorBounds({
  points:[{x:0,y:0,oy:100},{x:100,y:0,iy:100}],closed:false,stroke:true,strokeWidth:2
 }));
 assert.deepEqual(bounds,{x:-1,y:-1,w:102,h:77});
 const imported=await page.evaluate(async()=>{
  const {blob}=await exportPSD(doc);
  const parsed=await importPSD(await blob.arrayBuffer(),'形状');
  return parsed.doc.layers.filter(l=>l.vector).map(l=>[l.vector.closed,l.vector.points.length])
 });
 assert.deepEqual(imported,[[true,8],[true,4],[true,3],[true,7],[true,14],[false,2],[true,7]]);
 assert.deepEqual(errors,[]);
 console.log('Editable vectors, fitted bounds, arrowheads, style history, high-resolution resize and project reload OK');
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
