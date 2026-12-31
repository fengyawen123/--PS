// Run after build.cjs. CANVAS_PROJECT can point to the two-board 扫码按钮
// .gy or .psd fixture. All gestures and undo operations stay in memory.
const { chromium }=require('playwright');
const { join }=require('node:path');
const { pathToFileURL }=require('node:url');
const assert=require('node:assert/strict');

async function exercise(browser,file){
 const page=await browser.newPage({offline:true,viewport:{width:1440,height:900}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
 page.setDefaultTimeout(6000);
 await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
 await page.waitForSelector('.row.current');
 const ev=(fn,v)=>page.evaluate(fn,v);
 const mode=page.locator('#pickMode');
 const revision=()=>ev(()=>index);
 const positions=()=>ev(()=>boards.flatMap(b=>b.layers.map(l=>[b.bid,l.id,l.x,l.y,l.w,l.h])));
 const point=(x,y,i=0)=>ev(([x,y,i])=>{
  const stageRect=stage.getBoundingClientRect(),boardRect=screenBoard(boards[i]);
  return [stageRect.left+boardRect.x+zoom*x,stageRect.top+boardRect.y+zoom*y]
 },[x,y,i]);
 const click=async(x,y,shift=false)=>{
  if(shift)await page.keyboard.down('Shift');
  try{await page.mouse.click(...await point(x,y))}
  finally{if(shift)await page.keyboard.up('Shift')}
 };
 const drag=async([x,y],dx,dy,cancel=false)=>{
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+dx,y+dy,{steps:6});
  if(cancel){
   assert.equal(await ev(()=>!!drag?.changed),true,'Esc must interrupt a live drag');
   await page.keyboard.press('Escape')
  }
  await page.mouse.up()
 };
 const selected=async(...ids)=>{
  const state=await ev(()=>({
   primary:cur().id,current:$$('.row.current').map(r=>+r.dataset.layer),
   chosen:$$('.row.chosen').map(r=>+r.dataset.layer)
  }));
  assert.ok(ids.includes(state.primary),'Unexpected active layer '+state.primary);
  assert.deepEqual(state.current,[state.primary]);
  if(ids.length>1)assert.deepEqual(state.chosen.sort(),ids.sort(),'Selection and layer rows disagree');
  else assert.ok(state.chosen.every(id=>id===state.primary),'Old selection still highlighted')
 };
 const frame=async expected=>{
  const actual=await ev(()=>{
   const r=box.getBoundingClientRect(),b=board.getBoundingClientRect();
   return [r.left-b.left,r.top-b.top,r.width,r.height].map(n=>Math.round(n/zoom))
  });
  assert.deepEqual(actual,expected,'Transform box must enclose visible content only')
 };
 const moveTogether=async(ids,at,dx,dy)=>{
  const before=await positions(),n=await revision(),z=await ev(()=>zoom);
  await drag(at,dx,dy);
  await selected(...ids);
  const expected=before.map(([board,id,x,y,w,h])=>ids.includes(id)
   ?[board,id,x+Math.round(dx/z),y+Math.round(dy/z),w,h]:[board,id,x,y,w,h]);
  assert.deepEqual(await positions(),expected,'Only selected layers should translate, once each');
  assert.equal(await revision(),n+1);
  await page.keyboard.press('Meta+z');
  assert.deepEqual(await positions(),before,'One undo should restore every member on every board');
  assert.equal(await revision(),n)
 };
 if(file){
  const picker=page.waitForEvent('filechooser');
  await page.locator('header [data-a=open]').click();
  await (await picker).setFiles(file);
  await page.waitForFunction(()=>!busy&&boards.length===2,null,{timeout:15000});
  await mode.selectOption('group');
  const targets=await ev(()=>boards.map((b,i)=>{
   const members=b.layers.filter(l=>l.groups?.at(-1)?.name==='扫码按钮');
   const t=members.find(l=>l.text);
   return {i,ids:members.map(l=>l.id),center:t&&[t.x+t.w/2,t.y+t.h/2]}
  }));
  for(const {i,ids,center} of targets){
   assert.equal(ids.length,2,'Expected one title and one button base');
   assert.ok(center,'Button text must remain editable');
   await moveTogether(ids,await point(...center,i),18,10);
   assert.equal(await ev(()=>activeBoardIndex()),i)
  }
 }else{
  const [a,b,c,d]=await ev(()=>{
   const scene=blankBoard('测试',640,380,'#142330');
   const group=name=>({id:++uid,name,visible:true,opened:true,opacity:1,lock:false,
    mode:'source-over',blendMode:'pass through'});
   const outer=group('海报'),inner=group('按钮'),other=group('按钮');
   // A has transparent padding, B a layer mask. Their visible union is
   // (80,70) to (280,170), not the union of the underlying pixel buffers.
   const padded=cn(100,80),mask=cn(80,60);
   ctx(padded).drawImage(whiteCanvas(60,40),20,20);
   ctx(mask).drawImage(whiteCanvas(60,40),0,0);
   const layers=[
    layer(padded,'A',60,50,{groups:[outer,inner]}),
    layer(whiteCanvas(80,60),'B',220,130,{groups:[outer,inner],mask}),
    layer(whiteCanvas(60,40),'C',400,70,{groups:[outer]}),
    layer(whiteCanvas(50,40),'D',430,240,{groups:[other]})
   ];
   scene.layers.push(...layers);start({...scene,name:'多选'});scaleTo(1);
   return layers.map(l=>l.id)
  });
  await page.keyboard.press('v');
  assert.equal(await page.locator('#auto').isChecked(),true);
  assert.equal(await mode.inputValue(),'layer');
  await click(110,90);await selected(a);await frame([80,70,60,40]);
  await click(250,150,true);await selected(a,b);await frame([80,70,200,100]);
  await click(110,90,true);await selected(b);await frame([220,130,60,40]);
  await click(110,90,true);await selected(a,b);
  const initial=await positions();
  await drag(await point(250,150),23,13,true);
  assert.deepEqual(await positions(),initial,'Cancel did not restore initial coordinates');
  assert.equal(await revision(),0,'Selecting and cancelling should not add undo steps');
  await selected(a,b);
  await moveTogether([a,b],await point(250,150),23,13);

  await click(430,90);await selected(c);
  await mode.selectOption('group');
  await click(250,150);await selected(a,b);await frame([80,70,200,100]);
  const grip=await page.locator('#box em').nth(4).boundingBox();
  await drag([grip.x+grip.width/2,grip.y+grip.height/2],100,5);
  const after=await positions();
  const ratio=after.find(row=>row[1]===a)[4]/100;
  assert.ok(ratio>1.05,'Dragging a corner should enlarge both members');
  for(const [i,row] of initial.entries()){
   if(![a,b].includes(row[1])){assert.deepEqual(after[i],row);continue}
   const [,id,x,y,w,h]=row;
   const expected=[80+(x-80)*ratio,70+(y-70)*ratio,w*ratio,h*ratio];
   expected.forEach((v,j)=>assert.ok(Math.abs(after[i][j+2]-v)<=1,
    'Layer '+id+' did not scale around the shared top-left corner'))
  }
  assert.equal(await revision(),1);
  await page.keyboard.press('Meta+z');assert.deepEqual(await positions(),initial);
  await mode.selectOption('layer');
  await click(455,260);await selected(d);
  const folder=page.locator('.folderRow[title="海报"]');
  await folder.locator('.lname').click();await selected(a,b,c);await frame([80,70,380,100]);
  await moveTogether([a,b,c],await point(110,90),16,12);
  await click(455,260);
  const fold=folder.locator('[data-a=groupFold]');
  await fold.click();assert.equal(await page.locator('.row[data-layer="'+a+'"]').count(),0);
  await fold.click();assert.equal(await page.locator('.row[data-layer="'+a+'"]').count(),1)
  const ids=await ev(()=>{
   const scene=blankBoard('智能吸附',600,350,'#142330');
   const items=[[100,80],[160,80],[25,40]].map(([x,y],i)=>layer(whiteCanvas(40,20),'图层 '+i,x,y));
   scene.layers.push(...items);start({...scene,name:'间距'});scaleTo(1);
   return items.map(l=>l.id)
  });
  await page.locator('#snapLayers').check();
  const [x,y]=await point(45,50);
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+192,y+43,{steps:6});
  assert.deepEqual(await ev(()=>[cur().x,cur().y,$$('.measure').length]),[220,80,2]);
  await page.keyboard.down('Alt');await page.mouse.move(x+193,y+43);
  assert.deepEqual(await ev(()=>[cur().x,cur().y,$$('#guides>*').length]),[218,83,0]);
  await page.keyboard.up('Alt');await page.mouse.move(x+192,y+43);await page.mouse.up();
  assert.equal(await page.locator('#guides>*').count(),0);
  const boxButton=page.locator('[data-a=pickBox]');
  await boxButton.click();
  await drag(await point(80,65),200,50,true);
  assert.equal(await revision(),1);
  await boxButton.click();
  await drag(await point(80,65),200,50);await selected(...ids);
  await frame([100,80,160,20]);
  await page.keyboard.press('Meta+g');
  assert.equal(await page.locator('.folderRow').count(),1);
  assert.equal(await revision(),2);
  await page.keyboard.press('Shift+ArrowRight');
  await frame([110,80,160,20]);
  await page.keyboard.press('Meta+z');await frame([100,80,160,20]);
  await page.keyboard.press('Meta+Shift+g');
  assert.equal(await page.locator('.folderRow').count(),0);
  await ev(()=>{doc.layers[2].x+=10;doc.layers[2].y+=5;commit('偏移')});
  await page.locator('[data-a=arrangeSet6]').click();
  await page.locator('[data-a=arrangeSet3]').click();
  assert.deepEqual(await ev(()=>doc.layers.slice(1).map(l=>[l.x,l.y])),[[100,80],[160,80],[220,80]]);
  await page.keyboard.press('Meta+z');await page.keyboard.press('Meta+z');
  assert.deepEqual(await ev(()=>[doc.layers[2].x,doc.layers[2].y]),[170,85]);
  await page.locator('[data-a=pickSingle]').click();
  assert.equal(await page.locator('.row.chosen').count(),0);
  await ev(async()=>{
   const mask=cn(200,150);ctx(mask).drawImage(whiteCanvas(40,60),20,30);
   const folder={id:++uid,name:'蒙版',mask,visible:true,opened:true,opacity:1,lock:false,
     mode:'source-over',blendMode:'normal'};
   const ls=[30,60].map(y=>layer(whiteCanvas(80,30),'子图层',10,y,{groups:[folder]}));
   start({name:'边界',w:200,h:150,layers:ls});
   pickFolder(folder,false);nudgeSelection(-80,0,'移出画板');
   if(hit({x:25,y:35}))throw Error('Moved folder mask');
   await restore(new Blob([JSON.stringify(encodeProject())]));
   pickFolder(cur().groups[0],false);nudgeSelection(90,0,'移回画板');
   if(hit({x:25,y:35})||!hit({x:35,y:35}))throw Error('Group mask source clipped');
   const bytes=await (await exportPSD(doc)).blob.arrayBuffer();
   const copy=await importPSD(bytes,'回读');
   const alpha=x=>ctx(copy.doc.layers[0].groups[0].mask).getImageData(x,35,1,1).data[3];
   if(alpha(25)||!alpha(35))throw Error('Group mask PSD location')
  });
 }
 assert.deepEqual(errors,[]);
 await page.close();
 console.log(file?'Both artboards: button groups, independent movement and undo OK':
  'Multi-select, group identity, masked bounds, resize, cancel, undo and folder controls OK')
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  await exercise(browser);
  if(process.env.CANVAS_PROJECT)await exercise(browser,process.env.CANVAS_PROJECT)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
