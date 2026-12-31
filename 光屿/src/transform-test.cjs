// Real pointer gestures, including the sub-pixel hit regions at high zoom.
const { chromium }=require('playwright');
const { join }=require('node:path');
const { pathToFileURL }=require('node:url');
const assert=require('node:assert/strict');

async function run(p){
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(5000);
 await p.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
 await p.waitForSelector('.row.current');
 const ev=(fn,v)=>p.evaluate(fn,v);
 const drag=async([x,y],dx,dy,kind)=>{
  await p.mouse.move(x,y);
  await p.mouse.down();
  assert.equal(await ev(()=>drag?.kind),kind);
  await p.mouse.move(x+dx,y+dy,{steps:6});await p.mouse.up();
 };
 const position=()=>ev(()=>[cur().x,cur().y,cur().w,cur().h]);
 const point=(x,y,i=0)=>ev(([x,y,i])=>{
  const r=stage.getBoundingClientRect(),b=screenBoard(boards[i]);
  return [r.left+b.x+x*zoom,r.top+b.y+y*zoom]
 },[x,y,i]);
 const square=async(w,z)=>ev(([w,z])=>{
  const l=layer(whiteCanvas(w,w),'标志',120,110);
  const b=blankBoard('测试画板',400,350,'#122b3a');
  b.layers.push(l);start({...b,name:'测试'},l.id);scaleTo(z);selectOnCanvas(l)
 },[w,z]);
 for(const [w,z] of [[8,1],[32,.25],[32,1],[32,.125]]){
  await square(w,z);
  const center=await point(120+w/2,110+w/2);
  await p.mouse.move(...center);
  assert.equal(await ev(()=>stage.style.cursor),'move');
  await drag(center,30,20,'move');
  assert.deepEqual(await position(),[120+30/z,110+20/z,w,w]);
  await p.keyboard.press('Meta+z');assert.deepEqual(await position(),[120,110,w,w]);
  const corner=await p.locator('#box em').nth(4).boundingBox();
  const grip=[corner.x+corner.width/2,corner.y+corner.height/2];
  await p.mouse.move(...grip);
  assert.equal(await ev(()=>stage.style.cursor),'nwse-resize');
  await drag(grip,10,10,'resize');
  assert.deepEqual(await position(),[120,110,w+10/z,w+10/z]);
  await p.keyboard.press('Meta+z');assert.deepEqual(await position(),[120,110,w,w]);
 }
 await ev(()=>{
  const b=blankBoard('像素',30,30,'white');
  b.layers.push(layer(whiteCanvas(1,1),'像素图层',15,15));
  start({...b,name:'像素'});scaleTo(16)
 });
 const [x,y]=await point(15,15);
 for(const d of [8,15,1]){
  await ev(()=>action('deselect'));
  await p.mouse.click(x+d,y+d);
  assert.equal(await ev(()=>cur().name),'像素图层');
 }
 await p.mouse.click(x+15,y+15,{button:'right'});
 assert.equal(await p.locator('#menu [data-a^=pickLayer-]').count(),2);
 await p.keyboard.press('Escape');
 await ev(()=>{
  const b=blankBoard('镂空',300,300,'#ffffff');
  const ring=whiteCanvas(80,80);ctx(ring).clearRect(8,8,64,64);
  const group={name:'标志组',visible:true,opened:true,opacity:1,mode:'source-over',blendMode:'pass through',id:++uid};
  b.layers.push(layer(ring,'镂空',100,100,{groups:[group]}));
  start({...b,name:'镂空'},b.layers[1].id);scaleTo(1)
 });
 const hole=await point(140,140);
 await p.mouse.click(...await point(104,140),{button:'right'});
 const row=p.locator('#menu [data-a^=pickLayer-]').first();
 await row.hover();
 assert.match(await row.innerText(),/标志组/);
 assert.equal(await p.locator('.pickPreview').isVisible(),true);
 await row.click();
 await ev(()=>action('transform'));
 assert.equal(await p.locator('[data-a=endTransform]').isVisible(),true);
 await drag(hole,30,10,'move');
 assert.deepEqual(await position(),[130,110,80,80]);
 await p.keyboard.press('Enter');
 await p.mouse.click(...await point(170,150));
 assert.equal(await ev(()=>cur().name),'背景');
 await ev(()=>{
  const b=blankBoard('遮挡',300,300,'#fff');
  const label=textLayer({value:'TEST',font:'Arial',size:30,spacing:0,color:'#000000'},150,150);
  const cover=layer(whiteCanvas(100,100),'上层',100,100);
  b.layers.push(label,cover);start({...b,name:'遮挡'});scaleTo(1)
 });
 await p.mouse.dblclick(...await point(150,150));
 assert.deepEqual(await ev(()=>[cur().name,!!inlineEdit]),['上层',false]);
 await ev(()=>{
  const b=blankBoard('锁定',300,300,'#fff');
  const group={name:'锁定组',visible:true,lock:true,opened:true,opacity:1,mode:'source-over',blendMode:'pass through',id:++uid};
  b.layers.push(layer(whiteCanvas(50,50),'锁定图层',100,100,{groups:[group]}));
  start({...b,name:'锁定'},b.layers[1].id);
  action('down');action('delete');moveLayerRow(0,1);
 });
 assert.deepEqual(await ev(()=>[index,doc.layers.map(l=>l.name),$('.row.current').draggable]),[0,['背景','锁定图层'],false]);
 await ev(()=>{
  const make=bx=>({...blankBoard('测试',300,300,'white'),bx,name:'横竖版'});
  openWorkspace([make(0),make(350)])
 });
 await p.locator('#auto').uncheck();
 await drag(await point(150,150,1),16,12,undefined);
 assert.deepEqual(await ev(()=>[activeBoardIndex(),cur().x,cur().y,index]),[1,0,0,0]);
 assert.deepEqual(errors,[]);
 console.log('Move and resize zones, 1 px picking, layer menu, free transform, occlusion, locks and manual board switch OK')
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await run(await browser.newPage({offline:true,viewport:{width:1440,height:900}}))}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
