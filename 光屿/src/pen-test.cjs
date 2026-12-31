// Run after node src/build.cjs. The test draws on disposable, in-memory boards.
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
 await page.evaluate(()=>start({...blankBoard('钢笔',600,400,'none'),name:'钢笔检查'}));
 const press=k=>page.keyboard.press(k);
 const at=(x,y)=>page.evaluate(([x,y])=>{
  const r=board.getBoundingClientRect();
  return [r.left+x*zoom,r.top+y*zoom]
 },[x,y]);
 const click=async(x,y)=>page.mouse.click(...await at(x,y));
 const drag=async(x,y,u,v,cancel=false)=>{
  await page.mouse.move(...await at(x,y));await page.mouse.down();
  await page.mouse.move(...await at(u,v),{steps:5});
  if(cancel)await press('Escape');
  await page.mouse.up()
 };
 const state=()=>page.evaluate(()=>[doc.layers.length,index,penState.draft.length]);
 const vertices=()=>page.evaluate(()=>penTransform(cur().vector.points,fromLocal(cur())));
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1.1,a+' was not near '+b);
 const pos=(p,x,y)=>{near(p.x,x);near(p.y,y)};

 // A draft never edits the layer underneath it, including during undo.
 await press('p');await click(100,100);await click(200,200);
 await page.mouse.move(...await at(240,170));
 assert.equal(await page.locator('#penOverlay').isVisible(),true);
 assert.deepEqual(await state(),[1,0,2]);
 await press('Backspace');assert.deepEqual(await state(),[1,0,1]);
 await press('Meta+Shift+z');assert.deepEqual(await state(),[1,0,2]);
 await press('Meta+z');assert.deepEqual(await state(),[1,0,1]);
 await press('Escape');assert.deepEqual(await state(),[1,0,0]);
 await press('Backspace');assert.deepEqual(await state(),[1,0,0]);
 assert.equal(await page.locator('#penOverlay').isVisible(),false);

 // Check shape geometry, the non-empty rendered curve, and one undo step.
 await drag(80,180,130,100);await drag(260,180,310,260);await click(470,180);await press('Enter');
 assert.deepEqual(await state(),[2,1,0]);
 assert.deepEqual(await page.evaluate(()=>[cur().vector.kind,cur().vector.closed]),['path',false]);
 const first=await vertices();
 pos(first[0],80,180);near(first[0].ox,130);near(first[0].oy,100);
 pos(first[1],260,180);near(first[1].ix,210);near(first[1].iy,100);
 assert.ok(await page.evaluate(()=>ctx(image).getImageData(161,112,18,16).data.some((v,i)=>i%4===3&&v)));
 await press('Meta+z');assert.deepEqual(await state(),[1,0,0]);
 await press('Meta+Shift+z');assert.deepEqual(await vertices(),first);

 // A new anchor on a cubic must not change its silhouette.
 await press('d');await click(170,120);
 const split=await vertices();
 assert.equal(split.length,4);pos(split[1],170,120);
 near(split[0].ox,105);near(split[2].ix,235);
 await drag(170,120,150,95,true);
 assert.deepEqual(await vertices(),split);
 await drag(170,120,180,95);
 const moved=await vertices();pos(moved[1],180,95);pos(moved[2],260,180);
 near(moved[1].ox,split[1].ox+10);
 await drag(moved[1].ox,moved[1].oy,220,115);
 const handles=await vertices();near(handles[1].ox,220);near(handles[1].oy,115);
 await page.locator('[data-a=penCorner]').click();
 const corner=(await vertices())[1];assert.equal(corner.ox,corner.x);assert.equal(corner.iy,corner.y);
 await page.locator('[data-a=penSmooth]').click();
 assert.notEqual((await vertices())[1].ox,corner.x);
 await press('Shift+ArrowDown');pos((await vertices())[1],180,105);
 await press('Delete');assert.equal((await vertices()).length,3);
 // Extending from the first point reverses both anchor and handle order.
 const old=await vertices();
 await click(old[0].x,old[0].y);await page.locator('[data-a=penExtend]').click();
 await click(35,235);await press('Escape');assert.deepEqual(await vertices(),old);
 await press('d');await click(old[0].x,old[0].y);await page.locator('[data-a=penExtend]').click();
 await click(35,235);await press('Enter');
 const extended=await vertices();assert.equal(extended.length,4);
 pos(extended[3],35,235);near(extended[2].ix,old[0].ox);
 assert.equal(await page.evaluate(()=>doc.layers.length),2);
 await press('d');
 await page.locator('[data-a=penToggle]').click();
 assert.equal(await page.evaluate(()=>cur().vector.closed),true);
 await press('p');await click(160,245);await click(390,290);await click(310,355);await click(160,245);
 assert.deepEqual(await page.evaluate(()=>[doc.layers.length,cur().vector.closed,cur().vector.points.length]),[3,true,3]);
 const triangle=await vertices();
 await page.evaluate(()=>restore(new Blob([JSON.stringify(encodeProject())])));
 assert.deepEqual(await vertices(),triangle);
 await press('d');
 await drag(390,290,450,315);
 pos((await vertices())[1],450,315);
 await press('Meta+z');assert.deepEqual(await vertices(),triangle);
 // The source-pixel coordinate system may be rotated and mirrored on stage.
 await page.evaluate(()=>newMask(cur()));await press('d');
 await page.locator('[data-a=inspectRight]').click();
 await page.locator('[data-a=inspectFlip]').click();
 const rotated=await vertices(),a=rotated[0];
 await drag(a.x,a.y,a.x+20,a.y-30);
 const changed=await vertices();pos(changed[0],a.x+20,a.y-30);
 for(const i of [1,2])pos(changed[i],rotated[i].x,rotated[i].y);
 assert.ok(await page.evaluate(()=>cur().mask.width===cur().src.width&&cur().mask.height===cur().src.height));
 await press('Meta+z');assert.deepEqual(await vertices(),rotated);

 // A pen mask clips the current layer and intersects an existing mask.
 await page.evaluate(()=>start({...blankBoard('蒙版',600,400,'#ffffff'),name:'蒙版检查'}));
 const alpha=()=>page.evaluate(()=>[90,230,390].map(x=>ctx(image).getImageData(x,180,1,1).data[3]));
 await press('p');await click(50,80);await click(320,80);await click(320,300);await click(50,300);
 await page.locator('[data-a=penMask]').click();
 assert.deepEqual(await alpha(),[255,255,0]);assert.deepEqual(await state(),[1,1,0]);
 await press('p');await click(180,120);await click(460,120);await click(460,275);await click(180,275);
 await press('Meta+Enter');
 assert.deepEqual(await alpha(),[0,255,0]);assert.deepEqual(await state(),[1,2,0]);
 await press('Meta+z');assert.deepEqual(await alpha(),[255,255,0]);
 assert.deepEqual(errors,[]);
 console.log('Pen drafts, Bézier handles, curve splitting, direct selection, closure, masking, undo and project persistence OK')
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await run(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
