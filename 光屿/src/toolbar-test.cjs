// Real toolbar clicks and canvas gestures on an offline, disposable document.
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

async function run(page){
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
 await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
 await page.waitForSelector('.row.current');
 const icons=await page.locator('#tools [data-tool]').evaluateAll(bs=>bs.map(b=>b.dataset.tool));
 const tested=new Set();
 const button=key=>page.locator('#tools [data-tool="'+key+'"]');
 async function use(key){
  await button(key).click();
  assert.deepEqual(await page.evaluate(()=>[tool,$('#tools .active').dataset.tool,$('#params b').textContent]),
   [key,key,await button(key).getAttribute('aria-label')],key+' toolbar selection');
  assert.equal(await page.locator('#tools [aria-pressed=true]').count(),1);
  assert.equal(await button(key).getAttribute('aria-pressed'),'true');
  tested.add(key)
 }
 const reset=()=>page.evaluate(()=>{
  const b=blankBoard('测试画板',600,400,'#224466'),g=ctx(b.layers[0].src);
  g.fillStyle='#ff8800';g.fillRect(300,0,300,400);
  start({...b,name:'左侧工具测试'})
 });
 const point=(x,y)=>page.evaluate(([x,y])=>{
  const r=board.getBoundingClientRect();
  return [r.left+x*zoom,r.top+y*zoom]
 },[x,y]);
 const click=async(x,y)=>page.mouse.click(...await point(x,y));
 const drag=async(x,y,u,v)=>{
  const a=await point(x,y),b=await point(u,v);
  await page.mouse.move(...a);await page.mouse.down();
  await page.mouse.move(...b,{steps:6});await page.mouse.up()
 };
 const rgba=(x,y)=>page.evaluate(([x,y])=>Array.from(ctx(image).getImageData(x,y,1,1).data),[x,y]);
 const orange=[255,136,0,255],navy=[34,68,102,255];
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1.1,a+' expected near '+b);
 const vertices=()=>page.evaluate(()=>penTransform(cur().vector.points,fromLocal(cur())));

 // The built-in poster has no vector layers. It used to have an empty
 // options bar and no interaction at all at this window width.
 await page.setViewportSize({width:1060,height:780});
 await use('direct');
 assert.ok(await page.isVisible('#params b')&&await page.isVisible('#params .directHint'));
 assert.ok(await page.isVisible('#box'));
 await click(768,170);
 assert.deepEqual(await page.evaluate(()=>[cur().name,$('.row.current .lname').textContent,index]),['WANDER','WANDER',0]);
 const title=await page.evaluate(()=>[cur().x,cur().y,cur().w,cur().h]);
 await drag(768,170,812,196);
 const moved=await page.evaluate(()=>[cur().x,cur().y,index]);
 assert.ok(moved[0]>title[0]&&moved[1]>title[1]&&moved[2]===1);
 await page.keyboard.press('Meta+z');
 assert.deepEqual(await page.evaluate(()=>[tool,cur().x,cur().y]),['direct',...title.slice(0,2)]);
 const [right,bottom]=[title[0]+title[2],title[1]+title[3]];
 await drag(right,bottom,right+120,bottom+25);
 assert.ok(await page.evaluate(w=>cur().w>w&&cur().name==='WANDER',title[2]));
 await page.keyboard.press('Meta+z');
 await page.mouse.dblclick(...await point(768,170));
 assert.equal(await page.inputValue('#inlineText'),'WANDER');
 await page.fill('#inlineText','改字');await page.click('#inlineApply');
 assert.deepEqual(await page.evaluate(()=>[tool,cur().text.value]),['direct','改字']);
 await click(500,550);assert.equal(await page.evaluate(()=>cur().name),'湖畔日落');
 await page.setViewportSize({width:1280,height:720});
 console.log('PASS direct selection on the startup poster, narrow window, resize and text editing');

 await reset();
 await use('hand');await use('move');await drag(200,200,220,210);
 assert.deepEqual(await page.evaluate(()=>[cur().x,cur().y]),[20,10]);
 assert.equal((await rgba(5,5))[3],0);
 await use('artboard');await drag(150,120,180,130);
 assert.deepEqual(await page.evaluate(()=>[doc.bx,doc.by]),[30,10]);
 await reset();
 await use('select');await drag(60,80,200,150);
 assert.deepEqual(await page.evaluate(()=>rect),{x:60,y:80,w:140,h:70});
 await page.click('#params [data-a=copy]');
 assert.deepEqual(await page.evaluate(()=>[doc.layers.length,cur().w,cur().h]),[2,140,70]);
 await reset();
 await use('wand');await click(100,90);
 assert.deepEqual(await page.evaluate(()=>[100,500].map(x=>ctx(cur().mask).getImageData(x,90,1,1).data[3])),[0,255]);
 await page.keyboard.down('Alt');await click(100,90);await page.keyboard.up('Alt');
 assert.deepEqual(await rgba(100,90),navy);
 await use('crop');await drag(40,30,560,370);await page.click('#params [data-a=apply]');
 assert.deepEqual(await page.evaluate(()=>[doc.w,doc.h]),[520,340]);
 console.log('PASS move, artboard, marquee, wand, crop');

 await reset();
 await use('pick');await click(500,120);
 assert.equal(await page.inputValue('#fore'),'#ff8800');
 await use('brush');await drag(70,120,230,120);
 assert.deepEqual(await rgba(150,120),orange);
 await use('erase');await drag(135,120,165,120);
 assert.equal((await rgba(150,120))[3],0);
 assert.deepEqual(await rgba(100,120),orange);
 await use('fill');await click(200,250);
 assert.deepEqual(await rgba(70,360),orange);
 assert.equal((await rgba(150,120))[3],0);
 console.log('PASS eyedropper, brush, eraser, fill');

 await reset();
 await use('pen');await click(60,120);await click(160,180);await click(240,100);
 await page.click('#params [data-a=penEnd]');
 assert.deepEqual(await page.evaluate(()=>[cur().vector.kind,cur().vector.points.length]),['path',3]);
 await use('direct');
 assert.equal(await page.isVisible('#penOverlay'),true);
 await drag(160,180,175,208);
 const path=await vertices();
 near(path[1].x,175);near(path[1].y,208);near(path[0].x,60);near(path[2].x,240);
 await use('text');await click(320,75);
 await page.fill('#inlineText','山野');await page.click('#inlineApply');
 assert.equal(await page.evaluate(()=>cur().text.value),'山野');
 await use('shape');await drag(40,245,190,345);
 assert.equal(await page.evaluate(()=>cur().vector.kind),'rect');
 assert.deepEqual(await rgba(90,300),orange);
 await use('direct');await drag(40,245,75,265);
 const shape=await vertices();
 assert.ok(shape.some(a=>Math.abs(a.x-75)<1&&Math.abs(a.y-265)<1));
 assert.deepEqual(await rgba(45,250),navy);
 await use('arrow');await drag(60,225,260,225);
 assert.equal(await page.evaluate(()=>cur().vector.kind),'arrow');
 assert.deepEqual(await rgba(200,225),orange);
 console.log('PASS pen, direct selection on path and rectangle, inline text, shape, arrow');

 const [x,y,z,revision]=await page.evaluate(()=>[panX,panY,zoom,index]);
 await use('hand');await drag(250,260,295,240);
 const [px,py]=await page.evaluate(()=>[panX,panY]);
 near(px-x,45*z);near(py-y,-20*z);
 await use('zoom');await click(300,200);
 assert.ok(await page.evaluate(()=>zoom)>z);
 await page.keyboard.down('Alt');await click(300,200);await page.keyboard.up('Alt');
 assert.ok(Math.abs(await page.evaluate(()=>zoom)-z)<1e-6);
 assert.equal(await page.evaluate(()=>index),revision);
 assert.deepEqual(tested,new Set(icons));
 console.log('PASS pan, zoom in/out · '+tested.size+' toolbar icons');

 // Check the grouped menus on a second display size. Long pressing should
 // leave the menu open after release, without first switching the tool.
 await page.setViewportSize({width:1440,height:900});
 await reset();
 for(const [key,choice,expected] of [
  ['pen','direct','direct'],['direct','pen','pen'],
  ['shape','arrow','arrow'],['arrow','circle','shape']
 ]){
  await button(key).click({button:'right'});
  await page.click('#menu [data-a=choose-'+choice+']');
  assert.equal(await page.evaluate(()=>tool),expected);
  assert.equal(await page.isVisible('#menu'),false)
 }
 await drag(100,100,280,260);
 assert.equal(await page.evaluate(()=>cur().vector.kind),'circle');
 await button('direct').hover();
 await page.mouse.down();
 await page.waitForSelector('#menu [data-a=choose-direct]');
 await page.mouse.up();
 assert.equal(await page.evaluate(()=>tool),'shape');
 await page.click('#menu [data-a=choose-direct]');
 assert.equal(await page.evaluate(()=>tool),'direct');
 assert.equal(await page.isVisible('#penOverlay'),true);
 await click(360,300);
 assert.ok(await page.isVisible('#box')&&!await page.isVisible('#penOverlay'));
 await drag(190,100,215,82);
 const ellipse=await vertices();
 near(ellipse[0].x,215);near(ellipse[0].y,82);near(ellipse[1].x,280);
 await page.keyboard.press('Meta+z');
 assert.equal(await page.evaluate(()=>cur().vector.kind),'circle');
 await page.mouse.click(...await point(190,170),{button:'right'});
 await page.locator('#menu [data-a^=pickLayer-]').last().click();
 assert.deepEqual(await page.evaluate(()=>[tool,cur()===doc.layers[0]]),['direct',true]);
 await page.locator('#rows .vectorThumb').click();
 assert.equal(await page.isVisible('#penOverlay'),true);
 await click(405,280);
 assert.ok(await page.evaluate(async()=>await smartAction('smartConvert')));
 await page.mouse.dblclick(...await point(405,280));
 await page.waitForSelector('#smartBar');
 await page.click('#smartBar [data-a=smartCancel]');
 assert.deepEqual(await page.evaluate(()=>[tool,smartLayer(cur()),index]),['direct',true,2]);
 console.log('PASS grouped tools, long press, anchor pickup, overlap menu, smart object');

 await reset();await use('shape');await drag(50,50,240,220);
 await page.evaluate(()=>{
  const l=cur(),m=cn(l.src.width,l.src.height);
  ctx(m).fillRect(0,0,80,m.height);l.mask=m;
  const solid=cn(240,200);ctx(solid).fillRect(0,0,240,200);
  doc.layers.push(layer(solid,'锁定',30,30,{lock:true}),layer(solid,'隐藏',30,30,{visible:false}));
  id=doc.layers[0].id;render()
 });
 await use('direct');await click(239,110);
 assert.ok(await page.evaluate(()=>cur()===doc.layers[0]),'masked edge should not steal the hit');
 await click(95,110);
 assert.ok(await page.evaluate(()=>cur()===doc.layers[1]),'visible shape should be picked');
 await page.keyboard.down('Alt');await click(95,110);await page.keyboard.up('Alt');
 assert.ok(await page.evaluate(()=>cur()===doc.layers[0]),'cycle to background');
 await page.mouse.move(...await point(100,110));await page.mouse.down();
 await page.mouse.move(...await point(145,136),{steps:5});
 await page.keyboard.press('Escape');await page.mouse.up();
 assert.deepEqual(await page.evaluate(()=>[cur()===doc.layers[0],doc.layers[1].x,index]),[true,50,1]);
 await click(95,110);
 await page.keyboard.press('Escape');
 assert.equal(await page.isVisible('#penOverlay'),false);
 assert.equal(await page.isVisible('#box'),false);
 assert.deepEqual(errors,[]);
 console.log('PASS masked and locked layers, Option cycling, cancelled drag, deselection')
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await run(await browser.newPage({offline:true,viewport:{width:1280,height:720}}))}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
