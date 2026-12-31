// Run after build.cjs. Optionally set CANVAS_PROJECT to a two-artboard PSD
// or .gy test file with two separate text layers per board. No file is saved.
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function fixture(page) {
  const base64 = await page.evaluate(async () => {
    function make(title,bx,by,w,h) {
      const b=blankBoard(title,w,h,'#24334d');
      const group={id:++uid,name:'文字组',visible:true,opened:false,opacity:1,
        lock:false,blendMode:'pass through',mode:'source-over'};
      const label=(value,y)=>textLayer({value,font:'Arial',size:36,spacing:1,bold:true,color:'#ffffff'},w/2,y);
      b.layers.push({...label('Top title',h*.28),groups:[group]},label('Subtitle',h*.73));
      const glow=cn(w,h),g=ctx(glow);
      g.fillStyle='rgba(240,240,255,.07)';g.fillRect(0,0,w,h);
      b.layers.push(layer(glow,'光效'));
      return {...b,bx,by};
    }
    const boards=[make('Landscape',0,60,520,300),make('Portrait',600,0,280,420)];
    return blobData((await exportWorkspacePSD(boards)).blob);
  });
  return {name:'canvas.psd',mimeType:'image/vnd.adobe.photoshop',buffer:Buffer.from(base64,'base64')};
}

async function exercise(browser,project) {
  const page=await browser.newPage({offline:true,viewport:{width:1440,height:900}});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
  await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
  await page.waitForSelector('.row.current');
  const source=project||await fixture(page);
  const picker=page.waitForEvent('filechooser');
  await page.locator('header [data-a=open]').click();
  await (await picker).setFiles(source);
  await page.waitForFunction(()=>!busy&&boards.length===2,null,{timeout:15000});
  assert.deepEqual(await page.evaluate(()=>[tool,modal.open,boards.every(boardInSight)]),['move',false,true]);

  const targets=await page.evaluate(()=>[doc,boards.find(b=>b!==doc)].map(b=>{
    const editable=b.layers.filter(l=>l.text&&layerVisible(l)&&!layerLocked(l));
    // Prefer a grouped text item, including a folded folder in the generated file.
    const first=editable.filter(l=>l.groups?.length).sort((a,b)=>b.w-a.w)[0]||editable[0];
    const second=editable.find(l=>l!==first);
    return [first,second].map(l=>({bid:b.bid,id:l.id,value:l.text.value,x:l.x,y:l.y,count:b.layers.length}));
  }));
  const [[a,c],[b]]=targets;
  const point=t=>page.evaluate(({bid,id})=>{
    const b=boards.find(b=>b.bid===bid),l=b.layers.find(l=>l.id===id);
    const r=document.querySelector('.workspaceBoard[data-bid="'+bid+'"]').getBoundingClientRect();
    return [r.left+(l.x+l.w/2)*r.width/b.w, r.top+(l.y+l.h/2)*r.height/b.h];
  },t);
  const click=async t=>page.mouse.click(...await point(t));
  const press=k=>page.keyboard.press(k);
  const selected=async t=>{
    const state=await page.evaluate(()=>[doc.bid,cur().id,Number(document.querySelector('.row.current')?.dataset.layer),doc.layers.length,modal.open]);
    assert.deepEqual(state,[t.bid,t.id,t.id,t.count,false],'Canvas and layer panel selection disagree');
  };
  const covers=async (selector,t)=>{
    const [x,y]=await point(t),r=await page.locator(selector).boundingBox();
    assert.ok(r&&x>=r.x&&x<r.x+r.width&&y>=r.y&&y<r.y+r.height,
      selector+' is not positioned over the selected text');
  };
  const position=t=>page.evaluate(({bid,id})=>{
    const l=boards.find(b=>b.bid===bid).layers.find(l=>l.id===id);
    return [l.x,l.y];
  },t);
  const editor=page.locator('#inlineText');
  const checkEditor=async t=>{
    await page.waitForFunction(()=>document.activeElement?.id==='inlineText');
    assert.equal(await editor.inputValue(),t.value);
    assert.equal(await page.evaluate(()=>modal.open),false);
    await covers('#inlineText',t);
  };
  const checkDone=async()=> {
    await editor.waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>[tool,modal.open]),['move',false]);
  };
  const rightEdit=async t=>{
    const before=await page.evaluate(()=>[index,dirty]);
    await page.locator('.row[data-layer="'+t.id+'"] .lname').click({button:'right'});
    await page.locator('#menu[data-layer-menu] [data-a=edit]').click();
    await checkEditor(t);
    await press('Escape');await checkDone();await selected(t);
    assert.deepEqual(await page.evaluate(()=>[index,dirty]),before,'Cancelled layer edit changed history');
  };
  const replace=async s=>{
    await editor.selectText();
    await page.keyboard.insertText(s);
    assert.equal(await editor.inputValue(),s);
  };
  const stamp=()=>page.evaluate(()=>{
    const data=ctx(image).getImageData(0,0,image.width,image.height).data;
    let n=0;
    for(let i=0;i<data.length;i++)n=(Math.imul(31,n)+data[i])|0;
    return n;
  });

  await click(a);await selected(a);await covers('#box',a);await rightEdit(a);
  await page.locator('.row[data-layer="'+c.id+'"] .lname').click();
  await selected(c);await covers('#box',c);
  await click(b);await selected(b);await rightEdit(b);
  await click(a);await selected(a);
  const frames=()=>page.evaluate(()=>boards.map(b=>[b.bx,b.by,b.w,b.h]));
  const before=await frames();
  const [x,y]=await point(b);
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+22,y+12,{steps:5});await page.mouse.up();
  await selected(b);
  const moved=await position(b);
  assert.ok(moved[0]>b.x&&moved[1]>b.y,'First drag on the other board did not move its layer');
  assert.deepEqual(await position(a),[a.x,a.y]);
  assert.deepEqual(await frames(),before,'Layer drag moved an artboard');
  await press('Meta+z');assert.deepEqual(await position(b),[b.x,b.y]);

  await click(a);
  const baseline=await stamp(),revision=await page.evaluate(()=>index);
  await page.mouse.dblclick(...await point(a));
  await checkEditor(a);
  await replace('测试中文');
  await press('Backspace');
  assert.equal(await editor.inputValue(),'测试中');
  await page.waitForFunction(()=>cur().text?.value==='测试中');
  assert.notEqual(await stamp(),baseline,'Text changes did not update the canvas');
  assert.deepEqual(await page.evaluate(()=>[doc.layers.length,index]),[a.count,revision]);
  await press('Escape');await checkDone();await selected(a);
  assert.deepEqual(await page.evaluate(()=>[cur().text.value,index]),[a.value,revision]);
  assert.equal(await stamp(),baseline,'Cancel must restore the original glyphs');

  await press('t');await click(a);await checkEditor(a);
  await replace('画布编辑');await press('Meta+Enter');await checkDone();
  assert.deepEqual(await page.evaluate(()=>[cur().text.value,index]),['画布编辑',revision+1]);
  await press('Meta+z');assert.equal(await page.evaluate(()=>cur().text.value),a.value);
  await press('Meta+Shift+z');assert.equal(await page.evaluate(()=>cur().text.value),'画布编辑');
  await page.mouse.dblclick(...await point(a));await checkEditor({...a,value:'画布编辑'});
  await replace('新的文案');await click(c);await checkDone();await selected(c);
  assert.equal(await page.evaluate(id=>doc.layers.find(l=>l.id===id).text.value,a.id),'新的文案');
  await press('a');
  assert.equal(await page.evaluate(()=>tool),'artboard');
  await page.mouse.dblclick(...await point(b));await checkEditor(b);
  const originalSize=await page.evaluate(()=>cur().text.size);
  const nextSize=Math.ceil(originalSize)+2;
  await page.fill('#typeSize',String(nextSize));
  assert.equal(await page.evaluate(()=>cur().text.size),nextSize);
  await page.locator('#inlineCancel').click();await checkDone();
  assert.equal(await page.evaluate(()=>cur().text.size),originalSize);
  assert.deepEqual(await frames(),before);

  // Direct Selection must pick a single title even when Move is configured
  // for manual/group selection. The first drag can cross to another board.
  await page.click('#tools [data-tool=move]');
  await page.selectOption('#pickMode','group');await page.uncheck('#auto');
  await page.click('#tools [data-tool=direct]');
  const rev=await page.evaluate(()=>index);
  await click(a);await selected(a);await covers('#box',a);
  const [dx,dy]=await point(b);
  await page.mouse.move(dx,dy);await page.mouse.down();
  await page.mouse.move(dx+17,dy+9,{steps:4});await page.mouse.up();
  await selected(b);
  assert.notDeepEqual(await position(b),[b.x,b.y]);
  assert.deepEqual(await page.evaluate(()=>[index,tool,selectionIds]),[rev+1,'direct',null]);
  await press('Meta+z');assert.deepEqual(await position(b),[b.x,b.y]);
  await page.mouse.dblclick(...await point(b));await checkEditor(b);
  await press('Escape');await editor.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>[index,tool,pickMode,auto]),[rev,'direct','group',false]);
  assert.deepEqual(await frames(),before);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Canvas picking, direct drag, inline text and history OK',project?'(local project)':'(generated PSD)');
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    await exercise(browser);
    if(process.env.CANVAS_PROJECT)await exercise(browser,process.env.CANVAS_PROJECT);
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
