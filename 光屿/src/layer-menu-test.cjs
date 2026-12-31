// Exercise real secondary clicks on the built offline editor.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');

async function run(browser){
 const p=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
 p.setDefaultTimeout(4800);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 await p.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
 await p.waitForSelector('.row.current');
 await p.evaluate(()=>document.addEventListener('contextmenu',e=>window.lastContext=e,true));
 const text='CANADIAN ROCKIES',other='WANDER';
 const row=name=>p.locator('.row').filter({has:p.getByText(name,{exact:true})});
 const popup=p.locator('#menu[data-layer-menu]');
 const item=k=>popup.locator('[data-a="'+k+'"]');
 const key=k=>p.keyboard.press(k);
 const undo=()=>key('Meta+z');
 const choose=k=>item(k).click();
 const rightClick=async target=>{
  await target.click({button:'right'});
  assert.ok(await p.evaluate(()=>lastContext.defaultPrevented),'page menu suppressed');
  assert.ok(await popup.isVisible(),'missing layer menu');
  assert.ok(await popup.evaluate(node=>{
   const r=node.getBoundingClientRect();
   return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&
    r.right<=document.querySelector('#layers').getBoundingClientRect().left&&
    !node.textContent.includes('undefined')
  }),'menu covers the layer list, overflows or lacks icons')
 };
 const open=(name,part='.lname')=>rightClick(row(name).locator(part));
 const state=()=>p.evaluate(()=>[cur().name,cur().text?.value,doc.layers.length,index]);
 const multi=async()=>{
  await row(text).locator('.lname').click();
  await row(other).locator('.lname').click({modifiers:['Shift']});
  assert.equal(await p.locator('.row.chosen').count(),2)
 };
 await open(text);
 assert.deepEqual(await state(),[text,text,4,0]);
 assert.ok(await item('edit').isEnabled()&&await item('effects').isEnabled());
 await key('ArrowDown');
 assert.ok(await item('edit').evaluate(b=>document.activeElement===b));
 await key('Escape');
 assert.ok(await popup.isHidden()&&await p.evaluate(()=>!dirty&&index===0));
 await open(text,'.picture');await key('ArrowDown');await key('Enter');
 assert.equal(await p.inputValue('#inlineText'),text);
 await p.locator('#inlineText').click({button:'right'});
 assert.ok(await p.evaluate(()=>lastContext.target.id==='inlineText'&&!lastContext.defaultPrevented));
 await key('Escape');
 await open(text);await choose('renameLayer');
 await p.fill('#fields input[name=name]','标题');await p.click('#submit');
 assert.deepEqual(await state(),['标题',text,4,1]);
 await undo();
 await open(text);await choose('rasterize');
 assert.deepEqual(await state(),[text,undefined,4,1]);
 await undo();
 assert.deepEqual(await state(),[text,text,4,0]);
 await open(other);await choose('duplicate');
 assert.deepEqual(await state(),[other+' 副本',other,5,1]);
 await undo();
 await open(text,'[data-a=eye]');
 assert.equal(await popup.locator('button').count(),2);
 await choose('lock');await open(text);
 assert.ok(await item('delete').isDisabled()&&await item('edit').isDisabled());
 await choose('lock');
 await open(text);await choose('maskAdd');
 await open(text,'.matte');assert.ok(await item('maskApply').isEnabled());
 await key('Escape');assert.ok(await p.evaluate(()=>editingMask()));
 await open(text,'.matte');await choose('maskToggle');
 await open(text,'.matte');assert.ok(await item('maskApply').isDisabled());
 await choose('maskDelete');
 assert.equal(await row(text).locator('.matte').count(),0);
 await undo();assert.ok(await p.evaluate(()=>cur().mask&&cur().maskDisabled));
 await open(text,'.matte');await choose('maskToggle');
 await open(text);await choose('effects');
 await p.click('#fxItems [data-effect=stroke]');await p.click('#submit');
 await open(text,'[data-a=effects]');
 assert.ok(await item('fxClear').isEnabled()&&await item('delete').count()===0);
 await choose('fxCopy');await open(other);await choose('fxPaste');
 assert.ok(await p.evaluate(()=>hasEffects(cur())));
 await multi();await open(text,'[data-a=effects]');await choose('fxClear');
 assert.ok(await p.evaluate(()=>!cur().psdEffects&&hasEffects(doc.layers[2])));
 await undo();
 await multi();await open(text);
 assert.equal(await p.locator('.row.chosen').count(),2);
 await choose('fxClear');
 assert.ok(await p.evaluate(()=>selectedLayers().every(l=>!l.psdEffects)));
 await undo();assert.ok(await p.evaluate(()=>selectedLayers().every(hasEffects)));
 await open(text);await choose('pickSingle');
 assert.ok(await p.evaluate(()=>!selectionIds&&cur().name==='CANADIAN ROCKIES'));
 await multi();await open(text);await choose('duplicate');
 assert.ok(await p.evaluate(()=>doc.layers.length===6&&selectedLayers().length===2));
 await key('Backspace');assert.equal((await state())[2],4);
 await undo();assert.equal((await state())[2],6);
 await undo();await multi();await key('Meta+j');assert.equal((await state())[2],6);
 await open(other+' 副本');await choose('delete');assert.equal((await state())[2],4);
 await multi();await open(text);await choose('groupLayers');
 const folder=p.locator('.folderRow .lname');
 await rightClick(folder);await choose('groupRename');
 await p.fill('#fields input[name=name]','标题组');await p.click('#submit');
 assert.equal(await folder.innerText(),'标题组');
 await row('湖畔日落').locator('.lname').click();
 const outside=await state();
 await rightClick(folder);await key('Meta+j');await key('Backspace');
 await p.evaluate(()=>desktopCommand('groupLayers'));
 assert.deepEqual(await state(),outside,'group menu edited unrelated layer');
 await key('Escape');
 await rightClick(folder);await choose('ungroupLayers');
 assert.equal(await folder.count(),0);
 await open('湖畔日落','.picture');
 assert.ok(await item('subjectPNG').isEnabled()&&await item('edit').count()===0);
 const downloaded=p.waitForEvent('download');await choose('subjectPNG');
 assert.match((await downloaded).suggestedFilename(),/^湖畔日落.*\.png$/);
 await p.setViewportSize({width:1150,height:450});
 await open(text);await key('End');assert.ok(await item('delete').evaluate(b=>document.activeElement===b));
 await p.locator('#stage').click({button:'right',position:{x:4,y:4}});
 assert.ok(await popup.isHidden()&&await p.evaluate(()=>lastContext.defaultPrevented));
 await p.evaluate(()=>{
  const make=(name,props)=>layer(whiteCanvas(24,24),name,0,0,props);
  start({name:'剪贴',w:100,h:100,layers:[make('背景'),make('基底'),make('照片',{psdClipping:true})]})
 });
 await open('基底');
 for(const k of ['duplicate','delete','merge'])assert.ok(await item(k).isDisabled(),k);
 await key('Escape');await key('Backspace');await key('Meta+j');
 assert.deepEqual(await state(),['基底',undefined,3,0]);
 await p.evaluate(()=>{
  const base=cur(),f={id:++uid,name:'基底组',visible:true,opened:true,opacity:1,blendMode:'pass through',mode:'source-over'};
  base.groups=[f];render()
 });
 await open('基底');assert.ok(await item('delete').isDisabled());
 await key('Escape');
 await p.evaluate(()=>start({name:'参考',w:100,h:100,layers:[
  layer(whiteCanvas(64,64),'唯一内容'),layer(whiteCanvas(64,64),'合成参考',0,0,{psdReference:true,visible:false,lock:true})
 ]}));
 await open('唯一内容');assert.ok(await item('delete').isDisabled());
 await key('Escape');await key('Backspace');
 assert.deepEqual(await state(),['唯一内容',undefined,2,0]);
 assert.deepEqual(errors,[]);
 console.log('Layer context clicks, keyboard, text, masks, styles, groups, multi-selection, undo and PNG OK')
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await run(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
