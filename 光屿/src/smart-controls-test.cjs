const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const assert=require('node:assert/strict');

async function test(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
  p.setDefaultTimeout(8000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
  await p.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
  await p.waitForSelector('.row.current');
  await p.evaluate(async()=>{
   const sky=layer(scaled(sample,540,360),'湖畔日落',20,25);
   start({name:'智能滤镜测试',w:600,h:410,layers:[sky]});
   if(!await smartAction('smartConvert'))throw Error('convert');
   action('duplicate');
   window.originalLayer=cur().psdSpecial;
   window.startIndex=index
  });
  const open=async()=>{
   await p.locator('.row.current .picture').click({button:'right'});
   await p.click('#menu [data-a=smartEffects]');
   await p.waitForSelector('#soPreview');
  };
  await open();
  await p.selectOption('#soPreset','wave');
  await p.fill('#so-bend','37');
  await p.check('#soVertical');
  await p.click('#soAdd');
  await p.fill('#so-radius','2.5');
  await p.selectOption('#soBlend','soft light');
  await p.selectOption('#soFilter','invert');
  await p.click('#soAdd');
  await p.fill('#so-opacity','30');
  await p.click('.soItem.selected [title=下移]');
  await p.click('.soItem.selected [title=隐藏滤镜]');
  await p.click('#submit');
  await p.waitForSelector('#smartLook',{state:'hidden'});
  await p.evaluate(async()=>{
   const assert=(v,m)=>{if(!v)throw Error(m)};
   const s=cur().psdSpecial,p=s.placedLayer,list=p.filter.list;
   assert(index===startIndex+1&&p.warp.gyStyle==='wave'&&p.warp.gyVertical,'preset applied');
   assert(layerFrame(cur()).w<cur().w||layerFrame(cur()).h<cur().h,'exclude transparent warp padding');
   assert(list.length===2&&list[0].type==='invert'&&!list[0].enabled&&list[0].opacity===.3&&
    list[1].filter.radius.value===2.5,'stack changes');
   assert(s.asset===originalLayer.asset&&doc.layers[0].psdSpecial===originalLayer,'instance-only effects');
   const bytes=await (await exportPSD(doc)).blob.arrayBuffer();
   // Photoshop enforces the ObAr count for each warp component, ag-psd's
   // own reader skips it. Check both legacy PlLd and current SoLd records.
   const view=new DataView(bytes),raw=new TextDecoder('latin1').decode(bytes);
   const counts=Array.from(raw.matchAll(/meshPointsObAr/g),m=>view.getUint32(m.index+m[0].length));
   assert(counts.filter(v=>v===12).length>=2,'PSD control count '+counts);
   const psd=await importPSD(bytes,'回读');
   assert(psd.doc.layers.some(l=>l.psdSpecial?.placedLayer?.filter?.list?.[1]?.blendMode==='soft light'),'PSD filter blend');
   action('undo');assert(cur().psdSpecial===originalLayer,'undo');
   action('redo');assert(cur().psdSpecial===s,'redo');
   await restore(new Blob([JSON.stringify(encodeProject())]));
   assert(cur().psdSpecial.placedLayer.warp.gyValue===37,'project read')
  });
  await open();
  await p.click('#soGridEdit');
  await p.waitForFunction(()=>document.querySelector('#soPreset').value==='custom'&&document.querySelector('#soHint').textContent.includes('拖动网格'));
  await p.click('#soReset');
  await p.selectOption('#soPreset','custom');
  await p.check('#soCompare');await p.uncheck('#soCompare');
  const r=await p.locator('#soPreview').boundingBox();
  const [x,y]=[r.x+(72.5+125)*r.width/520,r.y+(85+250/3)*r.height/420];
  await p.mouse.move(x,y);await p.mouse.down();
  await p.mouse.move(x+32,y-42,{steps:8});await p.mouse.up();
  if(process.env.SMART_CAPTURE)await p.screenshot({path:process.env.SMART_CAPTURE});
  await p.click('.soItem.selected [title=删除滤镜]');
  await p.click('#submit');
  await p.evaluate(()=>{
   const p=cur().psdSpecial.placedLayer;
   if(p.filter.list.length!==1||p.warp.customEnvelopeWarp.meshPoints.length!==16||
      p.warp.customEnvelopeWarp.meshPoints[5].y>=100)throw Error('mesh drag');
   window.currentLayer=cur().psdSpecial
  });
  await open();
  await p.selectOption('#soPreset','none');
  await p.uncheck('#soEnabled');
  await p.click('#actions [data-a=cancel]');
  assert.equal(await p.evaluate(()=>cur().psdSpecial===currentLayer),true);
  assert.deepEqual(errors,[]);
  console.log('PASS smart controls · presets, drag, filter order, opacity, toggle, undo, isolated instances, ObAr, PSD and .gy')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
