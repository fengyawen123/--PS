// Run after node src/build.cjs. Uses only an in-memory image and project.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');

async function run(browser){
 const page=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)});
 page.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
 await page.goto(pathToFileURL(process.env.FX_PAGE||join(__dirname,'../光屿图片编辑器.html')).href);
 await page.waitForSelector('.row.current');
 await page.evaluate(()=>{
  const c=cn(60,48),g=ctx(c);g.fillStyle='#93b5d1';g.fillRect(0,0,60,48);
  start({name:'图层效果测试',w:160,h:120,layers:[layer(c,'测试',50,35)]});
 });
 const click=q=>page.locator(q).click();
 const open=()=>click('#layers .bar [data-a=effects]');
 const tool=k=>click('[data-effect='+k+']');
 const pixel=(x,y)=>page.evaluate(([x,y])=>[...ctx(image).getImageData(x,y,1,1).data],[x,y]);
 const fxState=()=>page.evaluate(()=>[index,hasEffects(cur()),cur().psdEffects?.stroke?.length]);
 const waitPaint=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const submit=async()=>{await click('#submit');await page.waitForSelector('#fxPanel',{state:'detached'})};
 await open();await tool('stroke');
 await page.fill('[data-fx=size]','7');
 await waitPaint();
 assert.deepEqual(await pixel(44,55),[255,255,255,255]);
 assert.deepEqual(await pixel(42,55),[0,0,0,0]);
 assert.deepEqual(await pixel(80,60),[147,181,209,255]);
 assert.equal(await page.evaluate(()=>cur().psdEffects),undefined,'preview must not update data');
 await click('#fxPreview');await waitPaint();
 assert.deepEqual(await pixel(44,55),[0,0,0,0]);
 await click('#fxPreview');await submit();
 assert.deepEqual(await fxState(),[1,true,1]);
 await open();await tool('stroke');
 await page.selectOption('[data-fx=position]','inside');
 await waitPaint();
 assert.deepEqual(await pixel(44,55),[0,0,0,0]);
 assert.deepEqual(await pixel(55,55),[255,255,255,255]);
 await click('#fxReset');
 await waitPaint();
 assert.deepEqual(await pixel(55,55),[147,181,209,255]);
 await page.keyboard.press('Escape');
 await page.waitForSelector('#fxPanel',{state:'detached'});
 assert.deepEqual(await pixel(44,55),[255,255,255,255]);
 assert.deepEqual(await fxState(),[1,true,1]);
 await page.evaluate(()=>go(index-1));
 assert.deepEqual(await pixel(44,55),[0,0,0,0]);
 await page.evaluate(()=>go(index+1));
 assert.deepEqual(await pixel(44,55),[255,255,255,255]);
 await open();await click('#fxClearAll');
 const effects=['dropShadow','innerShadow','outerGlow','innerGlow','gradientOverlay','solidFill','satin','bevel','patternOverlay','stroke'];
 for(const k of effects){
  await tool(k);await waitPaint();
  const changed=await page.evaluate(()=>{
   const c=cn(doc.w,doc.h);ctx(c).drawImage(cur().src,cur().x,cur().y);
   const a=ctx(c).getImageData(0,0,c.width,c.height).data,b=ctx(image).getImageData(0,0,c.width,c.height).data;
   return a.some((v,i)=>Math.abs(v-b[i])>12);
  });
  assert.ok(changed,'no visible effect for '+k);
  await click('[data-toggle='+k+']');
 }
 for(const k of effects){
  await tool(k);
  if(k==='patternOverlay'){
   const choices=await page.locator('[data-fx=pattern] option').count();
   assert.ok(choices>=4,'missing built-in patterns');
   await page.selectOption('[data-fx=pattern]',{index:1});
   await page.fill('[data-fx=angle]','-35');
   await page.fill('[data-fx=scale]','125');
   await page.fill('[data-fx=opacity]','70');
  }
 }
 await click('#fxAdd');await page.fill('[data-fx=size]','9');
 await submit();
 assert.deepEqual(await fxState(),[2,true,2]);
 const res=await page.evaluate(async()=>{
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const all=cur().psdEffects,source=cur().src;
  const pat=all.patternOverlay;
  check(pat.angle===-35&&pat.scale===1.25&&pat.opacity===.7,'pattern settings');
  check(pat.pattern.id===fxPatternChoices(cur())[1].id,'pattern selection');
  const {blob}=await exportPSD(doc);
  const parsed=agPsd.readPsd(await blob.arrayBuffer(),{useRawData:true,skipThumbnail:true});
  const fx=parsed.children[0].effects;
  check(fx.stroke.length===2&&fx.stroke[1].size.value===9,'multiple strokes');
  check(fx.dropShadow[0].angle===120&&fx.gradientOverlay[0].gradient.colorStops.length===2,'PSD fields');
  check(fx.satin.enabled&&fx.bevel.enabled&&fx.innerGlow.enabled&&fx.outerGlow.enabled,'effect flags');
  check(fx.patternOverlay.angle===-35&&fx.patternOverlay.scale===1.25,'PSD pattern settings');
  const pixel=(c,x,y)=>[...ctx(c).getImageData(x,y,1,1).data];
  check(!pixel(agPsd.getLayerCanvas(parsed.children[0]),0,0).every(v=>v===255),'unbaked PSD layer');
  const imported=await importPSD(await blob.arrayBuffer(),'图层效果测试');
  check(!imported.warnings.length,'Unexpected effect warning '+imported.warnings);
  check(hasEffects(imported.doc.layers.find(l=>l.name==='测试')),'reopen PSD');
  const gy=new Blob([JSON.stringify(encodeProject())]);await restore(gy);
  check(JSON.stringify(cur().psdEffects)===JSON.stringify(all),'reopen project');
  action('fxToggle');check(!hasEffects(cur()),'hide effects');
  action('fxToggle');check(hasEffects(cur()),'show effects');
  action('fxCopy');action('fxClear');check(!cur().psdEffects,'clear');
  action('fxPaste');check(cur().psdEffects.stroke.length===2,'paste');
  const m=cn(60,48);ctx(m).fillRect(0,0,24,48);
  const l=layer(source,'masked',50,35,{mask:m,alpha:50,psdEffects:{stroke:[all.stroke[0]]},
   groups:[{id:++uid,visible:true,mode:'source-over',opacity:.5}]});
  const c=cn(160,120);paintStack(ctx(c),{w:160,h:120,layers:[l]});
  check(Math.abs(pixel(c,75,60)[3]-64)<=1,'masked stroke and group opacity');
  check(pixel(c,90,60)[3]===0,'masked pixels should not cast a stroke');
  return Object.keys(fx);
 });
 const missing={id:'missing"xyz',name:'<img id="missingPattern">未找到'};
 await page.evaluate(pattern=>{
  cur().psdEffects={patternOverlay:{enabled:true,pattern,angle:13,scale:.5,opacity:.8}};
  render();
 },missing);
 await open();
 assert.ok((await page.locator('[data-fx=pattern] option:checked').textContent()).includes(missing.name));
 assert.equal(await page.locator('#missingPattern').count(),0);
 await page.fill('[data-fx=opacity]','20');await submit();
 assert.deepEqual(await page.evaluate(()=>cur().psdEffects.patternOverlay.pattern),missing);
 assert.deepEqual(await pixel(80,60),[147,181,209,255]);
 assert.deepEqual(errors,[]);
 console.log('Layer effects, preview, undo, masks and PSD roundtrip OK',res);
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await run(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
