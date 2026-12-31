// Offline integration test of path creation, mixed styles, fallback PSD data
// and intact Photoshop path frames. PATH_TYPE_PSD optionally adds a real PSD.
const {chromium}=require('playwright');
const {readFileSync,writeFileSync}=require('node:fs');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1440,height:900}});
  p.setDefaultTimeout(7000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
  await p.goto(pathToFileURL(process.env.PATH_TYPE_HTML||join(__dirname,'../光屿图片编辑器.html')).href);
  await p.waitForSelector('.row.current');
  await p.evaluate(()=>{
   const l=layer(cn(560,200),'弧线',40,90,{vector:{kind:'path',closed:false,fill:false,stroke:true,
    strokeWidth:2,strokeColor:'#ffffff',fillColor:'#ffffff',
    points:[vectorKnot(0,160,0,160,150,-40),vectorKnot(560,160,410,-40)]}});
   start({name:'曲线文字',w:640,h:420,layers:[l]});
   action('pathType')
  });
  await p.fill('#fields textarea','沿路径排字 Guāngyǔ');
  await p.fill('#fields [name=size]','32');await p.click('#submit');
  await p.evaluate(()=>{
   const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
   assert(cur().psdText&&isPathType(cur().psdText)&&doc.layers.length===2,'path created');
   const t=cur().psdText,chars=measurePathType(t)[0].runs;
   assert(chars.at(-1).angle>.18&&chars[0].angle<-.18,'tangent directions');
   assert(t.textPath.bezierCurve.controlPoints[0]===40,'board transform');
   startInline(cur())
  });
  await p.waitForSelector('#typePathOffset');
  const screen=await p.evaluate(()=>{
   const s=inlineEdit,r=stage.getBoundingClientRect();
   return [s.pathGlyphs[0],s.pathGlyphs[2]].map((g,i)=>{
    const d=i?.88:.12,h=-.35*g.style.fontSize;
    const a=s.typeMatrix.transformPoint({x:g.x+g.advance*d*Math.cos(g.angle)-h*Math.sin(g.angle),
      y:g.y+g.advance*d*Math.sin(g.angle)+h*Math.cos(g.angle)});
    return [a.x+r.left,a.y+r.top]
   })
  });
  await p.mouse.move(...screen[0]);await p.mouse.down();await p.mouse.move(...screen[1],{steps:4});await p.mouse.up();
  assert.deepEqual(await p.evaluate(()=>[inlineEdit.field.selectionStart,inlineEdit.field.selectionEnd]),[0,3]);
  await p.check('#typeBold');await p.fill('#typePathOffset','5');
  await p.check('#typePathReverse');await p.click('#inlineApply');
  const result=await p.evaluate(async capture=>{
   const check=(ok,msg)=>{if(!ok)throw Error(msg)};
   const verify=()=>{
    const t=cur().psdText;
    check(isPathType(t)&&t.pathReverse&&t.pathOffset===5,'direction and offset');
    check(t.styleRuns?.[0].length===3&&psdTextControls(t).bold,'mixed style');
   };
   verify();go(index-1);check(!cur().psdText.pathReverse,'undo');go(index+1);verify();
   startInline(cur());inlineEdit.field.value='取消';inlineEdit.field.dispatchEvent(new Event('input'));finishInline(false);verify();
   await restore(new Blob([JSON.stringify(encodeProject())]));verify();
   const out=await exportPSD(doc);
   check(out.warnings.some(w=>w.includes('路径文字')),'raster notice');
   const buf=await out.blob.arrayBuffer(),raw=agPsd.readPsd(buf);
   check(!raw.children.at(-1).text&&raw.children.at(-1).generatorSettings?.assets,'retained layout');
   const result=await importPSD(buf,'重开');
   openWorkspace(result.boards);
   id=doc.layers.find(l=>l.text)?.id;
   verify();
   startInline(cur());inlineEdit.field.value='新文字';inlineEdit.field.dispatchEvent(new Event('input'));
   check(finishInline(true)&&isPathType(cur().psdText)&&cur().text.value==='新文字','PSD re-edit');
   const pts=[0,0,50,0,100,0,150,0];
   const path={bezierCurve:{controlPoints:pts},data:{type:2,textRange:[0,1]}};
   check(isPathType({textPath:path})&&!isPathType({textPath:{...path,data:{type:1}}}),'PSD paragraph vs path');
   check(!isPathType({textPath:{...path,bezierCurve:{controlPoints:[0,0]}}}),'malformed curve');
   const imported=psdReadText({left:0,top:0,text:{text:'ABC',textPath:path,shapeType:'box',
    transform:[1,0,0,1,10,15],style:{fontSize:22}}},null,new Set());
   check(imported.src.width>20&&isPathType(imported.psdText),'uncached PSD text');
   return capture?psdBytesString(new Uint8Array(buf)):null
  },!!process.env.PATH_TYPE_CAPTURE);
  if(result)writeFileSync(join(process.env.PATH_TYPE_CAPTURE,'path-fallback.psd'),Buffer.from(result,'base64'));
  if(process.env.PATH_TYPE_PSD){
   const sample=readFileSync(process.env.PATH_TYPE_PSD).toString('base64');
   const output=await p.evaluate(async raw=>{
    const check=(ok,msg)=>{if(!ok)throw Error(msg)};
    const initial=await importPSD(psdStringBytes(raw).buffer,'样本');
    openWorkspace(initial.boards,initial.active);
    const saved=encodeProject();
    check(saved.nativePathEngine,'saved native engine');
    await restore(new Blob([JSON.stringify(saved)]));
    check(pathTypeEngine(boards),'native frame after .gy');
    const l=doc.layers.find(l=>isPathType(l.psdText));
    check(l&&editablePointType(l.psdText),'real text path');
    const original=await exportPSD(doc),bytes=await original.blob.arrayBuffer();
    const result=agPsd.readPsd(bytes);
    check(result.engineData&&result.children.some(l=>isPathType(l.text)),'original native path');
    const [,,,,tx,ty]=result.children.find(l=>isPathType(l.text)).text.transform;
    const left=l.x,top=l.y;
    l.x+=35;l.y-=20;l.w*=2;l.h*=2;
    const moved=agPsd.readPsd(await (await exportPSD(doc)).blob.arrayBuffer());
    const item=moved.children.find(l=>isPathType(l.text));
    check(item?.left===left+35&&item.top===top-20&&item.text.transform[0]===2&&
      Math.abs(item.text.transform[4]-l.x-(tx-left)*2)<.01&&Math.abs(item.text.transform[5]-l.y-(ty-top)*2)<.01,
      'moved and resized native path');
    const anchor=fromLocal(l).transformPoint({x:l.psdText.transform[4],y:l.psdText.transform[5]});
    startInline(l);inlineEdit.field.value='Hi';inlineEdit.field.dispatchEvent(new Event('input'));
    check(finishInline(true)&&cur().text.value==='Hi'&&isPathType(cur().psdText),'real type edit');
    const after=fromLocal(l).transformPoint({x:l.psdText.transform[4],y:l.psdText.transform[5]});
    check(Math.hypot(anchor.x-after.x,anchor.y-after.y)<=1,'stable path anchor');
    const changed=await exportPSD(doc);
    check(!agPsd.readPsd(await changed.blob.arrayBuffer()).engineData,'no stale frame');
    return psdBytesString(new Uint8Array(bytes))
   },sample);
   if(process.env.PATH_TYPE_CAPTURE)writeFileSync(join(process.env.PATH_TYPE_CAPTURE,'path-native.psd'),Buffer.from(output,'base64'));
  }
  assert.deepEqual(errors,[]);console.log('Path text layout, inline ranges, undo, .gy and PSD roundtrip passed')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
