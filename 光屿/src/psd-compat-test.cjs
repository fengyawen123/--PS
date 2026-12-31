// Offline integration checks. All PSD and project data stays in memory.
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({offline:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
    await page.waitForSelector('.row.current',{timeout:10000});
    await page.evaluate(async()=>{
      const check=(ok,why)=>{if(!ok)throw Error(why)};
      const pixel=(c,x,y,expected)=>{
        const actual=ctx(c).getImageData(x,y,1,1).data;
        check(expected.every((n,i)=>Math.abs(actual[i]-n)<=1),'Pixel '+x+','+y+' got '+actual+' expected '+expected);
      };
      const solid=(w,h,color)=>{
        const c=cn(w,h),g=ctx(c);g.fillStyle=color;g.fillRect(0,0,w,h);return c;
      };
      const base=solid(8,6,'rgb(40,110,210)');
      const on=[215,145,45,255],off=[40,110,210,255];
      const original={width:8,height:6,children:[
        {name:'原图',canvas:base},
        {name:'反相',adjustment:{type:'invert'},mask:{left:2,top:1,defaultColor:0,canvas:whiteCanvas(3,3)}}
      ]};
      const input=agPsd.writePsd(original,{noBackground:true});
      const result=await importPSD(input,'测试');
      check(!result.warnings.length&&result.doc.layers.length===2,'invert import '+result.warnings);
      openWorkspace(result.boards);
      pixel(image,0,0,off);pixel(image,2,1,on);pixel(image,5,4,off);
      const l=doc.layers[1];
      l.visible=false;draw();pixel(image,2,1,off);
      l.visible=true;l.alpha=50;draw();pixel(image,2,1,[128,128,128,255]);
      l.alpha=100;l.maskDisabled=true;draw();pixel(image,0,0,on);
      l.maskDisabled=false;draw();pixel(image,0,0,off);
      await restore(new Blob([JSON.stringify(encodeProject())]));
      pixel(image,0,0,off);pixel(image,2,1,on);
      const out=await exportPSD(doc);
      const buf=await out.blob.arrayBuffer(),file=agPsd.readPsd(buf);
      check(!out.warnings.length&&file.children[1].adjustment.type==='invert','native export');
      pixel(file.canvas,2,1,on);pixel(file.children[0].canvas,2,1,off);
      const roundTrip=await importPSD(buf,'读回');
      openWorkspace(roundTrip.boards);
      pixel(image,0,0,off);pixel(image,2,1,on);
      const preview=cn(10,10);
      const backdrop=layer(whiteCanvas(10,10),'底图');
      const clipped=layer(solid(3,3,'rgb(40,110,210)'),'基底',3,3);
      const adj=layer(cn(1,1),'调整',0,0,{psdClipping:true,psdAdjustment:{type:'invert'}});
      paintStack(ctx(preview),{layers:[backdrop,clipped,adj]});
      pixel(preview,0,0,[255,255,255,255]);pixel(preview,3,3,on);
      adj.mode='multiply';
      paintStack(ctx(preview),{layers:[backdrop,clipped,adj]});
      pixel(preview,3,3,[34,63,37,255]);
      const sample=(a,expected)=>{
        const b={layers:[clipped,{...adj,mode:'source-over',psdAdjustment:a}]};
        paintStack(ctx(preview),b);pixel(preview,3,3,expected);
      };
      sample({type:'levels',channels:[{shadowInput:40,highlightInput:210}]},[0,105,255]);
      sample({type:'curves',channels:[[{input:0,output:255},{input:255,output:0}]]},on);
      sample({type:'posterize',levels:2},[0,0,255]);
      sample({type:'threshold',level:200},[0,0,0]);
      sample({type:'brightness/contrast',brightness:30,useLegacy:true},[70,140,240]);
      sample({type:'black & white'},[102,102,102]);
      sample({type:'exposure',exposure:0},off);
      const issue=doc.layers[1];
      issue.name='<img onerror="throw 1">';issue.feather=2;
      const other={...doc,title:'第二画板',bx:12};
      const report=[];
      await makeBoardZip([doc,other],'psd',.93,undefined,report);
      check(report.length===2&&report[1].board===other.title,'batch diagnostics');
      const oldConfirm=window.confirm;
      let confirmation;
      try{
        window.confirm=message=>{confirmation=message;return false};
        progress('正在导出');
        check(!confirmPsdExport(report,[],true)&&confirmation.includes('第二画板'),'batch refusal');
        check(!$('#progress').hidden&&busy,'restored progress indicator');
      }finally{progress();window.confirm=oldConfirm}
      showPsdCheck(boards);
      check(!$('.psdReport img')&&$('.psdReport').textContent.includes(issue.name),'escaped name');
      $('[data-psd-target]').click();
      check(!modal.open&&cur()===issue,'go to affected layer');
      const workspace=await exportWorkspacePSD([doc,other]);
      check(workspace.report.length===2&&workspace.warnings.length===1,'per-board diagnostics');
      const unsupported=agPsd.writePsd({width:8,height:6,children:[
        {name:'底图',canvas:base},{name:'待复核',adjustment:{type:'vibrance',vibrance:10,saturation:5}}
      ]},{noBackground:true});
      const parsed=await importPSD(unsupported,'预警');
      check(parsed.report.some(r=>r.id===parsed.doc.layers[1].id&&r.path==='待复核'),'import warning target');
      const copy=agPsd.readPsd(await (await exportPSD(parsed.doc)).blob.arrayBuffer());
      check(copy.children[1].adjustment.vibrance===10,'unsupported parameter preservation');
      const lev={name:'原生色阶',adjustment:{type:'levels',channels:[{shadowInput:40,highlightInput:210}]}};
      const levelFile=agPsd.writePsd({width:8,height:6,children:[original.children[0],lev]},{noBackground:true});
      const levels=await importPSD(levelFile,'色阶');
      openWorkspace(levels.boards);
      selectOnCanvas(doc.layers[1]);
      const control=$('#native-shadowInput');
      check(control&&+control.value===40,'native adjustment control');
      control.value='0';
      control.dispatchEvent(new Event('input',{bubbles:true}));
      control.dispatchEvent(new Event('change',{bubbles:true}));
      pixel(image,2,1,[49,134,255]);
      const layerOut=agPsd.readPsd(await (await exportPSD(doc)).blob.arrayBuffer()).children[1];
      check(layerOut.adjustment.channels[0].shadowInput===0,'edited native descriptor');
      action('undo');pixel(image,2,1,[0,105,255]);
      selectOnCanvas(doc.layers[1]);maskAction('maskHide');
      check(cur().mask.width===doc.w&&cur().mask.height===doc.h,'full mask extent');
      pixel(image,2,1,off);
      maskAction('maskInvert');pixel(image,2,1,[0,105,255]);
      maskAction('maskApply');check(cur().mask&&!cur().psdChanged,'protected adjustment descriptor');
      maskAction('maskDone');
      const before=cur().id;
      action('transform');check(!transformOwner,'adjustment transform guard');
      action('merge');check(doc.layers.length===2&&cur().id===before,'adjustment merge guard');
      action('clipLayer');check(cur().psdClipping,'adjustment can clip to content');
      action('clipLayer');check(!cur().psdClipping,'release adjustment clip');
      insert(layer(whiteCanvas(8,6),'上层'),'测试');
      action('clipLayer');check(!cur().psdClipping,'adjustment is not a clipping base');
      action('merge');check(doc.layers.length===3,'cannot merge onto adjustment');
      const psb=agPsd.writePsd(original,{psb:true,noBackground:true});
      check(new DataView(psb).getUint16(4)===2,'PSB fixture');
      check((await importPSD(psb,'嵌入',{embedded:true})).doc.layers.length===2,'embedded PSB');
      let rejected=false;
      try{await importPSD(psb,'顶层')}catch{rejected=true}
      check(rejected,'standalone PSB guard');
    });
    if(errors.length)throw Error(errors.join('\n'));
    console.log('PSD adjustments, embedded PSB, diagnostic navigation and ZIP checks passed');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
