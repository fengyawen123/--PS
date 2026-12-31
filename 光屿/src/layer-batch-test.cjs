// Offline regression for the four multi-layer context menu actions.
const { chromium }=require('playwright');
const { join }=require('node:path');
const { pathToFileURL }=require('node:url');

(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
  await p.waitForSelector('.row.current',{timeout:6000});
  await p.evaluate(async()=>{
   const check=(test,message)=>{if(!test)throw Error(message)};
   const group=(name,props={})=>({id:++uid,name,opened:true,visible:true,opacity:1,
    mode:'source-over',blendMode:'pass through',...props});
   const make=(name,props={})=>layer(whiteCanvas(20,20),name,0,0,props);
   const show=layers=>start({w:100,h:100,name:'批量',layers});
   const batch=k=>runLayerBatch(k,selectedLayers());
   const outer=group('按钮',{mask:whiteCanvas(100,100)}),inner=group('标题');
   const bg=make('背景',{lock:true}),base=make('底板',{groups:[outer],mask:whiteCanvas(20,20)});
   const clip=make('色块',{groups:[outer],psdClipping:true});
   const label=make('标题',{groups:[outer,inner]});
   show([bg,base,clip,label]);
   check(!canLayerBatch('delete',[base,label])&&!canLayerBatch('duplicate',[clip,label]),'split clip');
   check(!canLayerBatch('delete',[bg,label]),'locked layer');
   pickFolder(outer,false);
   check(batch('duplicate')&&index===1&&doc.layers.length===7,'duplicate group');
   const [a,b,c]=selectedLayers();
   check(a.mask===base.mask&&a.groups[0]!==outer&&a.groups[0].mask===outer.mask,'mask and independent group');
   check(b.psdClipping&&a.groups[0]===b.groups[0]&&b.groups[0]===c.groups[0]&&c.groups[1]!==inner,'folder tree');
   check(batch('delete')&&index===2&&doc.layers.length===4&&doc.layers[0]===bg,'delete only copies');
   action('undo');check(doc.layers.length===7,'undo deletion');
   action('undo');check(doc.layers.length===4&&!batch('delete'),'undo duplication');
   const folder=group('未全选');
   const hidden=make('保留',{visible:false,groups:[folder]});
   const first=make('第一层',{groups:[folder]}),second=make('第二层',{groups:[folder]});
   show([first,hidden,second]);
   pickMembers([first,second],second);
   check(!canLayerBatch('fxPaste',[first,second])&&!canLayerBatch('fxClear',[first,second]),'absent style');
   styleClipboard={effects:{disabled:true},patterns:[]};
   check(batch('fxPaste')&&index===1&&first.psdEffects!==second.psdEffects&&!hidden.psdEffects,'paste styles');
   check(batch('fxClear')&&!first.psdEffects&&!second.psdEffects&&index===2,'clear styles');
   action('undo');check(selectedLayers().every(l=>l.psdEffects.disabled),'undo clear');
   check(batch('duplicate')&&doc.layers.length===5&&doc.layers.every(l=>l.groups[0]===folder),'partial folder');
   await restore(new Blob([JSON.stringify(encodeProject())]));
   check(layerTree(doc.layers).length===1&&doc.layers[1].visible===false,'project structure');
   const all=doc.layers.filter(canPickLayer);
   check(!canLayerBatch('delete',doc.layers),'hidden member');
   show(all);check(!canLayerBatch('delete',all),'cannot delete last layers');
   show(Array.from({length:499},(_,n)=>make('图层 '+n)));
   check(!canLayerBatch('duplicate',doc.layers.slice(0,2))&&index===0,'layer count limit')
  });
  if(errors.length)throw Error(errors.join(', '));
  console.log('Batch commands, nested groups, clips, masks, undo and project roundtrip OK')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
