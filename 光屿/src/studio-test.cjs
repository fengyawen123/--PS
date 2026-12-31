// Regression for transparent layers in 3.2 projects, multi-board editing and
// combined path, styling and mask data in a single exported PSD.
const { chromium } = require('playwright');
const { join } = require('node:path');
const { pathToFileURL }=require('node:url');
const assert=require('node:assert/strict');
async function test(browser){
 const p=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
 p.setDefaultTimeout(4800);
 await p.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
 await p.waitForSelector('.row.current');
 await p.evaluate(async()=>{
  const b=blankBoard('横版',1120,632,'#15265b'),r=blankBoard('竖版',520,780,'#000047');
  const c=cn(1120,632),g=ctx(c);g.fillStyle='#70e4c2';g.fillRect(530,160,210,80);
  const shape=layer(c,'形状图层',340,-130);
  b.layers.push(shape);
  openWorkspace([{...b,last:shape.id,bx:0,by:74},{...r,bx:1200,by:0}]);
  await restore(new Blob([JSON.stringify(encodeProject())]))
 });
 const pos=(x,y,i=0)=>p.evaluate(([x,y,i])=>{
  const a=stage.getBoundingClientRect(),b=screenBoard(boards[i]);
  return [a.left+b.x+x*zoom,a.top+b.y+y*zoom]
 },[x,y,i]);
 const drag=async(a,b)=>{
  await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...b,{steps:6});await p.mouse.up()
 };
 const frame=()=>p.evaluate(()=>Object.values(layerFrame(cur())).map(round));
 const near=(a,b)=>a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<3,JSON.stringify([a,b])));
 await p.mouse.click(...await pos(920,61),{button:'right'});
 assert.equal(await p.locator('#menu [data-a^=pickLayer-]').count(),2);
 await p.locator('#menu [data-a^=pickLayer-]').first().click();
 assert.equal(await p.evaluate(()=>cur().name),'形状图层');
 await p.mouse.click(...await pos(920,61));
 assert.deepEqual(await frame(),[870,30,210,80]);
 assert.deepEqual(await p.evaluate(()=>[round(parseFloat(box.style.width)/zoom),round(parseFloat(box.style.height)/zoom)]),[210,80]);
 await drag(await pos(1080,70),await pos(990,70));near(await frame(),[870,30,120,80]);
 await p.keyboard.press('Meta+z');assert.deepEqual(await frame(),[870,30,210,80]);
 await p.locator('[data-tab=info]').click();
 await p.locator('[data-a=inspectRight]').click();near(await frame(),[935,-35,80,210]);
 await p.locator('[data-a=inspectFlip]').click();near(await frame(),[935,-35,80,210]);
 await p.keyboard.press('Meta+z');await p.keyboard.press('Meta+z');
 await p.locator('[data-tool=shape]').click({button:'right'});
 await p.locator('[data-a=choose-roundRect]').click();
 await drag(await pos(60,55,1),await pos(310,160,1));
 assert.deepEqual(await p.evaluate(()=>[activeBoardIndex(),cur().vector.kind]),[1,'roundRect']);
 near(await frame(),[60,55,250,105]);
 await drag(await pos(310,106,1),await pos(360,106,1));near(await frame(),[60,55,300,105]);
 await drag(await pos(135,100,1),await pos(155,110,1));near(await frame(),[80,65,300,105]);
 await p.locator('#layers .bar [data-a=effects]').click();
 for(const k of ['dropShadow','gradientOverlay','stroke','patternOverlay'])await p.locator('[data-effect='+k+']').click();
 await p.locator('#submit').click();
 await p.waitForSelector('dialog',{state:'hidden'});
 await p.evaluate(()=>action('fxCopy'));
 await p.keyboard.press('p');
 await drag(await pos(80,230),await pos(195,85));
 await drag(await pos(500,245),await pos(635,410));
 await p.keyboard.press('Enter');
 assert.deepEqual(await p.evaluate(()=>[activeBoardIndex(),cur().vector.kind]),[0,'path']);
 const result=await p.evaluate(async()=>{
  action('fxPaste');
  if(!hasEffects(cur()))throw Error('Missing pasted effects');
  action('fxToggle');
  if(hasEffects(cur()))throw Error('Hide fx');
  action('fxToggle');
  cur().mask=whiteCanvas(cur().src.width,cur().src.height);
  const originals=boards.map(b=>b.layers.at(-1));
  const controls=originals.map(l=>penTransform(l.vector.points,fromLocal(l)));
  const {blob}=await exportWorkspacePSD(boards);
  const saved=await importPSD(await blob.arrayBuffer(),'路径样式');
  if(saved.warnings.length||saved.boards.some(b=>b.layers.some(l=>l.psdReference)))throw Error('Unexpected style warning '+saved.warnings);
  if(!needsEffectReference({stroke:[{enabled:true,fillType:'gradient'}]}))throw Error('Unsupported stroke must warn');
  const read=saved.boards.map(b=>b.layers.find(l=>l.vector));
  for(const [i,l] of read.entries()){
   if(!l||!hasEffects(l)||!l.psdEffects?.stroke||!l.psdEffects?.gradientOverlay||!l.psdEffects?.dropShadow)throw Error('Lost editable path/style');
   const asset=l.fxPatterns?.[0];
   if(!asset||asset.id!==l.psdEffects.patternOverlay.pattern.id||
       !ctx(tileCanvas(asset)).getImageData(8,8,1,1).data[3])throw Error('Pattern pixels');
   const knots=penTransform(l.vector.points,fromLocal(l));
   for(const [j,a] of knots.entries())for(const key of Object.keys(a)){
    if(Math.abs(a[key]-controls[i][j][key])>.02)throw Error('Misaligned path at '+[i,j,key,a[key],controls[i][j][key]])
   }
  }
  openWorkspace(saved.boards,saved.active);
  const result=encodeProject();
  if(result.psdAssets.length!==1)throw Error('Expected shared pattern data');
  await restore(new Blob([JSON.stringify(result)]));
  if(!boards.every(b=>b.layers.some(l=>l.fxPatterns?.[0]?.data)))throw Error('Missing project patterns');
  const path=read[0];
  if(!path.mask||path.vector.closed||!path.vector.stroke||!read[1].vector.closed)throw Error('Mask or closure');
  const pts=path.vector.points.map(p=>({...p}));pts[1].x+=10;
  updateVectorPath(path,pts,false);
  const file=agPsd.readPsd(await (await exportWorkspacePSD(saved.boards)).blob.arrayBuffer(),{skipLayerImageData:true,skipCompositeImageData:true});
  if(file.patterns?.length!==1)throw Error('Pattern table');
  const edited=file.children.find(item=>item.name==='横版').children.find(l=>l.vectorMask);
  if(!edited?.vectorStroke?.strokeEnabled||!edited.effects?.stroke)throw Error('Lost edited path');
  return Math.round(edited.vectorMask.paths[0].knots[1].points[2])
 });
 assert.ok(Math.abs(result-510)<2,String(result));
 assert.deepEqual(errors,[]);
 console.log('Legacy visible bounds, grouped tools, cross-board curves, masks, styles, editable PSD roundtrip OK')
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await test(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
