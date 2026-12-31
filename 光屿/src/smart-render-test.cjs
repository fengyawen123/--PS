// Offline integration checks. Optional GY_SMART_FIXTURES contains local
// Photoshop-generated reference files only, never part of the distribution.
const {chromium}=require('playwright');
const {readFileSync,readdirSync}=require('node:fs');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');

async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
  await page.waitForSelector('.row',{timeout:8000});
  console.log(await page.evaluate(async()=>{
   const check=(v,why)=>{if(!v)throw Error(why)};
   const rgba=(c,x,y)=>Array.from(ctx(c).getImageData(x,y,1,1).data);
   const w=160,h=100,source=cn(w,h),g=ctx(source);
   g.fillStyle='#c80500';g.fillRect(0,0,w,h);
   g.fillStyle='#1edbc7';g.fillRect(80,0,80,h);
   const l=layer(source,'棋盘',35,70);
   start({name:'滤镜测试',w:260,h:220,layers:[l]});
   check(await smartAction('smartConvert'),'convert to smart object');
   const {asset,placedLayer:p}=l.psdSpecial;
   const stack=(...list)=>({enabled:true,list,maskEnabled:false,validAtPosition:true,maskLinked:false,maskExtendWithWhite:true});
   function apply(opts){
    return smartUpdate(l,source,asset,{pixels:0},{...p,...opts})
   }
   const presets=Object.keys(smartWarpNames);
   for(const k of presets){
    const warp=smartPresetWarp(p,k,30),points=warp.customEnvelopeWarp.meshPoints;
    const change=apply({warp});
    check(change.psdSpecial.asset===asset&&change.psdSpecial.placedLayer.placed===p.placed,'instance and file preserved');
    check(points.length===warp.uOrder*warp.vOrder&&points.every(pt=>Number.isFinite(pt.x+pt.y)),'valid lattice '+k);
    const c=smartPreview(source,{...p,warp},80,50,25);
    check(c.width===130&&c.height===100&&rgba(c,65,50)[3]>0,'mesh preview '+k)
   }
   const arch=smartPresetWarp(p,'arch',30),change=apply({warp:arch});
   const q=change.psdSpecial.placedLayer;
   check(arch.uOrder===4&&arch.vOrder===2,'arch degree');
   check(Math.abs(q.transform[1]+25.6084)<.01&&change.y===44,'projected control bounds');
   const top=change.psdSpecial.top;
   check(rgba(change.src,80,-top-10)[3]===255&&rgba(change.src,0,-top-10)[3]===0,'curved top edge');
   check(rgba(change.src,80,-top+90)[3]===0,'curved lower edge');
   check(smartHasWarp(q)&&!p.warp,'original descriptor immutable');
   const custom=smartPresetWarp(p,'custom');
   for(const pt of custom.customEnvelopeWarp.meshPoints)if(pt.x>0&&pt.x<160)pt.y+=30;
   const resized=smartUpdate({...l,...apply({warp:custom})},scaled(source,80,35),asset,{pixels:0});
   const rw=resized.psdSpecial.placedLayer.warp;
   check(rw.bounds.right.value===80&&rw.bounds.bottom.value===35&&rw.customEnvelopeWarp.meshPoints[1].y===10.5,
    'resized warp preserves normalized coordinates');
   check(custom.customEnvelopeWarp.meshPoints[1].y===30&&resized.psdSpecial.placedLayer.transform[1]===0,'resizing leaves previous lattice untouched');
   const quilt=smartPresetWarp(p,'custom');
   quilt.deformNumCols=2;quilt.deformNumRows=1;
   quilt.customEnvelopeWarp={meshPoints:Array.from({length:28},(_,i)=>({
    x:i%7<=3?i%7*10:30+(i%7-3)*130/3,y:Math.floor(i/7)*h/3
   })),quiltSliceX:[0,30,160],quiltSliceY:[0,100]};
   const preview=smartPreview(source,{...p,warp:quilt},160,100);
   check(rgba(preview,78,30)[0]===200&&rgba(preview,81,30)[0]===30,'quilt slice coordinates');
   for(let x=0;x<160;x++)check(rgba(preview,x,45)[3]===255,'seamless patches');
   const malformed={...quilt,customEnvelopeWarp:{meshPoints:[{x:NaN,y:0}]}};
   let failed=false;
   try{apply({warp:malformed})}catch{failed=true}
   check(failed&&cur()===l&&l.src===source,'malformed mesh did not mutate layer');
   const blur=smartFilterItem('gaussian blur',{radius:4}),invert=smartFilterItem('invert');
   const filters=stack(blur,invert);
   const fx=apply({filter:filters});
   check(Math.abs(rgba(fx.src,79,50)[0]-132)<4&&rgba(fx.src,0,50).join()==='55,250,255,255','Gaussian and invert');
   check(rgba(source,79,50).join()==='200,5,0,255','input pixels preserved');
   check(rgba(apply({filter:stack({...invert,opacity:.5})}).src,79,50)[0]===128,'opacity');
   check(rgba(apply({filter:stack({...invert,blendMode:'multiply'})}).src,79,50)[0]<46,'blend mode');
   check(rgba(apply({filter:stack({...invert,enabled:false})}).src,79,50)[0]===200,'bypass individual');
   check(rgba(apply({filter:{...filters,enabled:false}}).src,79,50)[0]===200,'bypass stack');
   const solar={...invert,type:'solarize'};
   check(rgba(apply({filter:stack(invert,solar)}).src,79,50)[0]===55&&
    rgba(apply({filter:stack(solar,invert)}).src,79,50)[0]===200,'native filter ordering');
   for(const key of Object.keys(smartFilterNames)){
    const filter=smartFilterItem(key,{radius:4,distance:12,cellSize:14});
    const c=apply({filter:stack(filter)}).src;
    check(rgba(c,79,50)[3]===255&&rgba(c,79,50).join()!==rgba(source,79,50).join(),'filter '+key)
   }
   const hue={...invert,type:'hue/saturation',filter:{master:{saturation:-100}}};
   const gray=rgba(apply({filter:stack(hue)}).src,79,50);
   check(gray[0]===gray[1]&&gray[1]===gray[2],'smart color adjustment');
   check(smartRenderNotes({filter:stack({type:'camera raw'})}).length,'unknown filter warning');
   Object.assign(l,apply({warp:arch,filter:filters}));
   commit('应用变形与智能滤镜');
   const expected=l.src;
   go(index-1);check(!cur().psdSpecial.placedLayer.filter,'undo filters');
   go(index+1);check(cur().src===expected,'redo pixels');
   await restore(new Blob([JSON.stringify(encodeProject())]));
   check(cur().psdSpecial.placedLayer.filter.list[0].filter.radius.value===4,'project preserves filter');
   const out=await exportPSD(doc),bytes=await out.blob.arrayBuffer();
   // A descriptor with a fixed 16-item count parses in ag-psd but fails
   // in Photoshop when the Bezier order is not 4x4. Check both PSD records.
   const ascii=new TextDecoder('latin1').decode(bytes),view=new DataView(bytes);
   for(const key of ['8BIMPlLd','8BIMSoLd']){
    const offset=ascii.indexOf('meshPointsObAr',ascii.indexOf(key));
    check(offset>=0&&view.getUint32(offset+14)===8,'native mesh count '+key)
   }
   const again=await importPSD(bytes,'回读');
   const recovered=again.doc.layers.find(smartLayer),placed=recovered.psdSpecial.placedLayer;
   check(placed.warp.customEnvelopeWarp.meshPoints.length===8&&placed.filter.list[0].type==='gaussian blur'&&
    placed.filter.list[1].type==='invert','native PSD parameters');
   check(placed.filter.list[0].filter.radius.value===4&&placed.filter.list[1].enabled,'native PSD values');
   check(smartUpdate(recovered,source,recovered.psdSpecial.asset,{pixels:0}).src.height===expected.height,'re-rendered imported bounds');
   const raw=agPsd.readPsd(bytes,{skipThumbnail:true}),obj=raw.children.find(x=>x.placedLayer);
   const extra={left:4,top:5,right:6,bottom:7,compressionMode:0,data:new Uint8Array([0,90,192,255])};
   obj.filterEffectsMasks=[{id:'filter-test',left:4,top:5,right:6,bottom:7,depth:8,channels:[undefined,undefined],extra}];
   obj.filterMask={opacity:.65,colorSpace:{r:200,g:0,b:0}};
   const masks=await importPSD(agPsd.writePsd(raw,{noBackground:true}),'滤镜蒙版');
   check(masks.warnings.some(s=>s.includes('滤镜蒙版')),'diagnostic for filter mask');
   openWorkspace(masks.boards);
   await restore(new Blob([JSON.stringify(encodeProject())]));
   const output=await exportPSD(doc);
   const layerWithMask=agPsd.readPsd(await output.blob.arrayBuffer(),{skipThumbnail:true}).children.find(x=>x.placedLayer);
   const saved=layerWithMask.filterEffectsMasks[0].extra;
   check(saved.left===4&&saved.top===5&&saved.data.join()==='0,90,192,255'&&layerWithMask.filterMask.opacity===.65,'preserve FEid and FMsk');
   return 'SMART RENDER PASS · presets, Bezier and quilt, filters, undo, .gy and PSD'
  }));
  if(process.env.GY_SMART_FIXTURES)await compareReferences(page,process.env.GY_SMART_FIXTURES);
  if(errors.length)throw Error(errors.join('\n'))
 }finally{await browser.close()}
}

async function compareReferences(page,dir){
 const read=file=>readFileSync(join(dir,file)).toString('base64');
 const src=read('source.psd');
 for(const file of readdirSync(dir).filter(name=>/^warp-.*\.psd$/.test(name)||name==='render.psd')){
  const result=await page.evaluate(async({src,data,name})=>{
   const input=await importPSD(psdStringBytes(src).buffer,'原件');
   const c=smartCanvas(input.boards);
   const layers=(await importPSD(psdStringBytes(data).buffer,name)).boards[0].layers;
   const l=layers.find(smartLayer),p=l.psdSpecial.placedLayer;
   const update=smartUpdate(l,c,l.psdSpecial.asset,{pixels:0});
   const a=ctx(l.src).getImageData(0,0,l.src.width,l.src.height).data;
   const s=update.psdSpecial;
   const b=ctx(update.src).getImageData(l.psdSpecial.left-s.left,l.psdSpecial.top-s.top,l.src.width,l.src.height).data;
   let d=0,alpha=0;
   for(let i=0;i<a.length;i+=4){
    for(let j=i;j<i+3;j++)d+=Math.abs(a[j]*a[i+3]-b[j]*b[i+3])/255;
    alpha+=Math.abs(a[i+3]-b[i+3])
   }
   const warp=smartPresetWarp(p,name,30),expected=p.warp.customEnvelopeWarp?.meshPoints;
   const max=expected?Math.max(...expected.map(({x,y},i)=>Math.hypot(
    warp.customEnvelopeWarp.meshPoints[i].x-x,warp.customEnvelopeWarp.meshPoints[i].y-y))):0;
   return {color:d/a.length*4/3,alpha:alpha/a.length*4,maxPoint:max}
  },{src,data:read(file),name:file==='render.psd'?'none':file.slice(5,6).toLowerCase()+file.slice(6,-4)});
  console.log(file,result);
  if(result.color>4||result.alpha>2||result.maxPoint>.001)throw Error('Photoshop reference mismatch: '+file)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});
