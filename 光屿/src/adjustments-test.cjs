// Offline Chrome. Reference RGB triples were sampled in Photoshop 25.3.1
// using an 8-bit color ramp and isolated adjustment layers.
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const assert=require('node:assert/strict');
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1280,height:860}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6500);
  await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
  await page.waitForSelector('.row.current');
  await page.evaluate(()=>{
    const rgb=[40,110,210];
    const check=(desc,expected,limit=1,src=rgb)=>{
      const data=new Uint8ClampedArray([...src,170]);
      psdAdjustmentMap(desc)(data,0);
      if(data[3]!==170||expected.some((v,i)=>Math.abs(data[i]-v)>limit))
        throw Error(desc.type+' produced '+data+' expected '+expected);
    };
    check({type:'curves',channels:[[{input:0,output:0},{input:90,output:140},{input:255,output:255}]]},[67,163,235],0);
    check({type:'black & white',useTint:true},[115,101,69]);
    check({type:'hue/saturation',master:{hue:60}},[140,40,210]);
    check({type:'hue/saturation',master:{saturation:50}},[0,103,250],2);
    check({type:'hue/saturation',reds:{hue:90}},[127,255,0],1,[255,0,0]);
    check({type:'hue/saturation',colorize:true,colorization:{hue:25,saturation:50}},[188,114,63],2);
    check({type:'color balance',midtones:{cyanRed:50},preserveLuminosity:true},[54,94,202]);
    check({type:'channel mixer',red:{red:100,constant:30},green:{green:60,red:40},blue:{blue:100,constant:-50}},[116,82,83]);
    check({type:'channel mixer',monochrome:true},[102,102,102]);
    check({type:'brightness/contrast',brightness:50},[55,150,239],3);
    check({type:'brightness/contrast',contrast:100},[19,99,232],3);
    check({type:'posterize',levels:5},[0,127,255],0);
    check({type:'vibrance',vibrance:60},[27,107,210],10);
    check({type:'vibrance',saturation:50},[0,116,244],2);
    check({type:'exposure',exposure:.75,offset:.1,gamma:1.25},[121,177,255]);
    check({type:'threshold',level:125},[255,255,255],0,[125,125,125]);
    const c=cn(128,72),g=ctx(c);
    g.fillStyle='rgb(40,110,210)';g.fillRect(0,0,c.width,c.height);
    start({name:'调整校准',w:128,h:72,layers:[layer(c,'原图')]});
  });
  await page.click('[data-a=nav图层]');
  await page.click('[data-a=newAdjustment]');
  await page.click('#submit');
  const graph=page.locator('.nativeCurve');
  const move=async(x,y)=>{
    const box=await graph.boundingBox();
    await page.mouse.move(box.x+box.width*(14+492*x/255)/520,box.y+box.height*(322-308*y/255)/336,{steps:3});
  };
  await move(100,104);await page.mouse.down();await move(90,140);await page.mouse.up();
  assert.deepEqual(await page.evaluate(()=>[index,cur().psdAdjustment.channels[0].length,dirty]),[2,3,true]);
  await page.fill('#curve-input','90');await page.press('#curve-input','Enter');
  await page.fill('#curve-output','140');await page.press('#curve-output','Enter');
  const pixel=()=>page.evaluate(()=>Array.from(ctx(image).getImageData(2,2,1,1).data));
  assert.deepEqual(await pixel(),[67,163,235,255]);
  if(process.env.ADJUSTMENTS_SCREENSHOT)await page.screenshot({path:process.env.ADJUSTMENTS_SCREENSHOT});
  await page.click('#curve-delete');
  assert.deepEqual(await pixel(),[40,110,210,255]);
  await page.evaluate(()=>action('undo'));
  assert.deepEqual(await pixel(),[67,163,235,255]);
  await page.selectOption('.psdAdjustment select','1');
  await move(90,50);await page.mouse.down();await page.mouse.up();
  await page.evaluate(async()=>{
    const check=(ok,why)=>{if(!ok)throw Error(why)};
    const t=cur().psdAdjustment;
    check(t.channels.length===2&&t.channels[0][1].output===140&&t.channels[1].length===3,'channel isolation');
    const get=async()=>agPsd.readPsd(await (await exportPSD(doc)).blob.arrayBuffer()).children.at(-1).adjustment;
    check((await get()).channels[0][1].output===140,'curve export');
    action('reset');check(cur().psdAdjustment.channels[0].length===2,'reset');
    action('undo');check(cur().psdAdjustment.channels.length===2,'reset undo');
    cur().psdAdjustment={type:'curves',values:[Array.from({length:256},(_,i)=>255-i)]};
    commit('自由曲线');
    const el=$('#curve-output');el.value=30;el.dispatchEvent(new Event('change',{bubbles:true}));
    check((await get()).values[0][128]===30,'pencil LUT roundtrip');
    action('undo');check(cur().psdAdjustment.values[0][128]===127,'pencil undo');
    const set=(key,value)=>{
      const el=$('#native-'+key);check(el,'missing input '+key);
      el.value=value;
      for(const ev of ['input','change'])el.dispatchEvent(new Event(ev,{bubbles:true}));
    };
    const selectCh=n=>{const el=$('.psdAdjustment select');el.value=n;el.dispatchEvent(new Event('change',{bubbles:true}))};
    const add=type=>{
      action('newAdjustment');
      $('select[name=adjustment]').value=type;
      $('#submit').click();
      check(cur().psdAdjustment.type===type,'wrong type '+type);
    };
    for(const [type] of psdAdjustmentNames){
      add(type);
      switch(type){
        case 'black & white':set('tint','#0a145a');break;
        case 'hue/saturation':selectCh(1);set('hue',65);break;
        case 'vibrance':set('vibrance',45);break;
        case 'color balance':selectCh(1);set('cyanRed',20);break;
        case 'channel mixer':selectCh(2);set('red',35);break;
        case 'brightness/contrast':set('contrast',50);break;
      }
    }
    const before=doc.layers.map(l=>l.psdAdjustment);
    await restore(new Blob([JSON.stringify(encodeProject())]));
    check(JSON.stringify(before)===JSON.stringify(doc.layers.map(l=>l.psdAdjustment)),'project roundtrip');
    const out=await exportPSD(doc),read=await importPSD(await out.blob.arrayBuffer(),'读回');
    const layers=read.doc.layers.filter(l=>!l.psdReference);
    const byType=type=>layers.find(l=>l.psdAdjustment?.type===type).psdAdjustment;
    check(layers.length===before.length&&layers.every((l,i)=>l.psdAdjustment?.type===before[i]?.type),'native adjustment count');
    check(byType('black & white').useTint&&byType('black & white').tintColor.g===20,'black and white tint');
    check(byType('vibrance').vibrance===45&&byType('hue/saturation').reds.hue===65,'saturation descriptors');
    check(byType('color balance').shadows.cyanRed===20&&byType('channel mixer').blue.red===35,'color descriptors');
    check(byType('brightness/contrast').contrast===50,'contrast descriptor');
  });
  assert.deepEqual(errors,[]);
  console.log('ADJUSTMENTS PASS · 12 native types, RGB references, point curve, pencil LUT, undo, .gy and PSD');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
