
// Keep only the selected layer's colour, but respect every clipping base
// and folder mask on its path. A hidden base gives an empty selection.
function paintSubjectLayer(g,l){
 paint(g,l,false,'source-over');
 if(!l.psdClipping&&!l.groups?.length)return;
 function constrainAlpha(source,opacity=1){
  g.save();g.globalCompositeOperation='destination-in';g.globalAlpha=opacity;
  if(source)g.drawImage(source,0,0);else g.fillRect(0,0,doc.w,doc.h);
  g.restore()
 }
 let nodes=layerTree(doc.layers);
 for(const target of [...(l.groups||[]),l]){
  const i=nodes.findIndex(n=>(n.layer||n.folder)===target);
  if(i<0)break;
  const run=clippingRuns(nodes).find(r=>r.clips.includes(nodes[i]));
  if(run){
   const {folder,layer}=run.base;
   const c=cn(doc.w,doc.h);
   if(folder){
    const layers=doc.layers.filter(a=>a.groups?.includes(folder))
     .map(a=>({...a,groups:a.groups.slice(a.groups.indexOf(folder))}));
    paintStack(ctx(c),{layers})
   }else if(layer.visible){
    const base=ctx(c);base.globalAlpha=layer.alpha/100;paint(base,layer,true)
   }
   constrainAlpha(c);c.width=0
  }
  if(target===l)break;
  const mask=target.mask&&!target.maskDisabled?effectiveMask(target):null;
  if(mask||target.opacity<1)constrainAlpha(mask,target.opacity);
  nodes=nodes[i].children
 }
}

// Export only the active layer at document resolution, clipped to the canvas.
// Keep the original source, its mask and all document geometry unchanged.
function subjectPixels(l){
 if(doc.psdArtboard?.hidden||!layerVisible(l)||!l.alpha)throw Error('请先显示当前图层并检查不透明度。');
 const pixels=cn(doc.w,doc.h),g=ctx(pixels);
 paintSubjectLayer(g,l);
 let left=doc.w,right=-1,top=doc.h,bottom=-1;
 const data=g.getImageData(0,0,doc.w,doc.h).data;
 for(let y=0,i=3;y<doc.h;y++)for(let x=0;x<doc.w;x++,i+=4){
  if(!data[i])continue;
  if(left>x)left=x;if(top>y)top=y;if(right<x)right=x;if(bottom<y)bottom=y
 }
 if(right<0)throw Error('图层在画布内完全透明，请确认蒙版或图层位置。');
 const w=right-left+1,h=bottom-top+1;
 return {left,top,w,h,pixels}
}
async function exportSubject(){
 const l=cur();
 if(l.maskDisabled&&l.mask)return toast('请先启用图层蒙版');
 try{
  const {left,top,w,h,pixels}=subjectPixels(l),c=cn(w,h);
  ctx(c).drawImage(pixels,-left,-top);
  await exportPixels(c,{format:'png',name:l.name+'-主体',quality:100})
 }catch(e){toast(e.message)}
}
function fitSubject(){
 try{
  const {left,top,w,h}=subjectPixels(cur());
  zoom=clamp(Math.min((stage.clientWidth-110)/w,(stage.clientHeight-155)/h),.01,12);
  fitted=false;panX=(doc.w/2-left-w/2)*zoom;panY=(doc.h/2-top-h/2)*zoom;layout()
 }catch(e){toast(e.message)}
}

