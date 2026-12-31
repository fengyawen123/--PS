// A content editor borrows the regular workspace so layers, masks and undo
// work exactly as in a normal document. The parent stays untouched until
// all instances have a valid replacement and can be committed together.
let smartSession=null;
function smartActive(){return !!smartSession}
function smartLayer(l){return !!l?.psdSpecial?.placedLayer&&!l.psdChanged}
function smartInstances(l,list=boards){
 const asset=l?.psdSpecial?.asset;
 return list.flatMap(b=>b.layers).filter(t=>t===l||asset&&smartLayer(t)&&t.psdSpecial.asset===asset)
}
function smartName(name){
 return String(name||'').replace(/^.*[\\/:]/,'').replace(/\.[^.]*$/,'').replace(/[\u0000-\u001f]/g,'').trim().slice(0,80)||'智能对象'
}
function smartFormat(bytes){
 if(bytes.length>psdMaxBytes)throw Error(psdLimitMessage);
 const magic=String.fromCharCode(...bytes.subarray(0,12));
 if(magic.startsWith('8BPS'))return bytes[5]===2?'psb':'psd';
 if(magic.startsWith('\x89PNG'))return 'png';
 if(magic.startsWith('\xff\xd8\xff'))return 'jpg';
 if(magic.startsWith('GIF8'))return 'gif';
 if(magic.startsWith('RIFF')&&magic.slice(8)==='WEBP')return 'webp';
 throw Error('暂不能读取此格式的智能对象。可用「替换内容」嵌入 PSD、PSB、PNG、JPEG、GIF 或 WebP。')
}
function smartOriginal(l){
 const s=l.psdSpecial;
 if(s.asset?.linkedFile||s.placedLayer.external)throw Error('外链文件不会自动读取。请选择「替换内容」手动嵌入文件，原磁盘文件不会被写入。');
 if(!s.asset?.data)throw Error('此智能对象只有预览。请用「替换内容」重新嵌入源文件。');
 if(s.asset.data.length>Math.ceil(psdMaxBytes/3)*4)throw Error(psdLimitMessage);
 return psdStringBytes(s.asset.data)
}
async function smartRead(bytes,name){
 const ext=smartFormat(bytes);
 if(ext==='psd'||ext==='psb')return importPSD(bytes.buffer,name,{embedded:true});
 const url=URL.createObjectURL(new Blob([bytes],{type:'image/'+(ext==='jpg'?'jpeg':ext)}));
 try{
  const src=await decode(url);
  return {boards:[{name,w:src.width,h:src.height,layers:[layer(src,name)]}],active:0,
    warnings:ext==='gif'||ext==='webp'?['动画只预览一帧，编辑后将保存为静态分层 PSD。']:[]}
 }finally{URL.revokeObjectURL(url)}
}
function smartConfirm(warnings){
 return !warnings.length||confirm('智能对象兼容性提示\n\n'+warnings.join('\n')+'\n\n是否继续？')
}
function smartCanvas(list){
 const frames=list.filter(b=>!b.psdOutside);
 if(!frames.length)throw Error('智能对象至少需要一个画板');
 const x=Math.min(...frames.map(b=>round(b.bx||0))),y=Math.min(...frames.map(b=>round(b.by||0)));
 const w=Math.max(...frames.map(b=>round(b.bx||0)+b.w))-x,h=Math.max(...frames.map(b=>round(b.by||0)+b.h))-y;
 if(!validSize(w,h))throw Error('智能对象的画板范围超限，请先缩小尺寸或间距');
 const c=cn(w,h);
 for(const b of list){
  const frame=cn(b.w,b.h);
  paintStack(ctx(frame),b);
  ctx(c).drawImage(frame,(b.psdOutside?0:round(b.bx||0))-x,(b.psdOutside?0:round(b.by||0))-y);
  frame.width=frame.height=0
 }
 return c
}
async function smartEncode(list,name){
 const {blob,warnings}=list.length>1||list[0].psdArtboard?await exportWorkspacePSD(list):await exportPSD(list[0]);
 if(!smartConfirm(warnings))return;
 return {id:psdInstanceID(),name:name+'.psd',type:'8BPS',data:await blobData(blob)}
}
async function smartConvert(l){
 const w=l.src.width,h=l.src.height,name=smartName(l.name);
 const content={...l,x:0,y:0,w,h,q:0,flip:false,visible:true,lock:false,mode:'source-over',alpha:100,
  groups:undefined,psdClipping:false,mask:undefined,psdEffects:undefined};
 const asset=await smartEncode([{name,w,h,layers:[content]}],name);
 if(!asset)return false;
 const placedLayer={id:asset.id,placed:psdInstanceID(),type:'raster',width:w,height:h,transform:[0,0,w,0,w,h,0,h]};
 Object.assign(l,{src:psdVectorPixels(l,pixels(l)),text:undefined,psdText:undefined,vector:undefined,
  psdChanged:false,filter:'none',adj:emptyAdj(),levels:null,psdSpecial:{left:0,top:0,placedLayer,asset}});
 commit('转换为智能对象');return true
}
function smartIndependent(l){
 if(!roomForLayers(1))throw Error('项目最多保存 500 个图层');
 if(clippingDependents(l)==='layer')throw Error('请先释放依赖此图层的剪贴蒙版');
 const s=l.psdSpecial;
 if(!s.asset?.data||s.asset.linkedFile)throw Error('请先通过「替换内容」嵌入源文件');
 const asset={...s.asset,id:psdInstanceID()};
 const placedLayer={...s.placedLayer,id:asset.id,placed:psdInstanceID()};
 insert({...l,id:++uid,name:l.name+' 独立副本',adj:[...l.adj],psdSpecial:{...s,asset,placedLayer}},'创建独立智能对象副本');
 return true
}

// Each suspended workspace is immutable while a descendant is being edited.
function smartChain(session=smartSession){
 const result=[];
 for(let frame=session;frame;frame=frame.parent)result.push(frame);
 return result.reverse()
}
function smartNavigation(){
 $('#smartBar')?.remove();
 document.body.classList.toggle('smartEditing',smartActive());
 if(!smartActive())return;
 const chain=smartChain(),bar=document.createElement('div');
 bar.id='smartBar';
 const names=[chain[0].doc.name,...chain.map(f=>f.label)];
 const trail=names.map((name,i)=>i===chain.length?
  '<b aria-current="page" title="'+esc(name)+'">'+esc(name)+'</b>':
  '<button data-a="smartBack-'+i+'" title="应用修改并返回「'+esc(name)+'」">'+esc(name)+'</button><span aria-hidden="true">›</span>').join('');
 bar.innerHTML='<strong>智能对象 · '+chain.length+' 层</strong><div class="smartTrail" aria-label="编辑路径">'+trail+'</div>'+
  '<small>同步 '+smartSession.targets.length+' 个实例</small>'+
  '<button data-a="smartCancel" title="放弃当前层修改，返回上一层">取消</button>'+
  (chain.length>1?'<button data-a="smartApplyAll" class="outlined" title="应用所有层并返回主项目">全部应用</button>':'')+
  '<button class="primary" data-a="smartApply">应用并返回 ⌘S</button>';
 $('header').after(bar);
 const strip=bar.querySelector('.smartTrail');
 strip.scrollLeft=strip.scrollWidth
}
function smartEnter(l,result){
 smartSession={parent:smartSession,label:l.name,...captureWorkspace(),
  targets:smartInstances(l),name:smartName(l.psdSpecial.asset?.name||l.name)};
 try{
  smartNavigation();
  transformOwner=null;
  openWorkspace(result.boards,result.active,result.gap);
  smartSession.initial=result.recovered?null:hist[index]
 }catch(e){smartLeave();throw e}
}
function smartLeave(applying=false,frame=smartSession){
 penCancel();leaveMask();clearGuides();
 loadWorkspaceState(frame);
 smartSession=frame.parent;smartNavigation();
 if(!applying){render();recoveryChanged()}
}
function smartChoose(l){
 const input=document.createElement('input'),owner=doc;
 input.type='file';input.hidden=true;input.accept='.psd,.psb,.png,.jpg,.jpeg,.gif,.webp';
 input.onchange=()=>{
  const file=input.files[0];input.remove();
  if(file&&owner===doc&&cur()===l)smartAction('smartReplace',file)
 };
 input.oncancel=()=>input.remove();
 document.body.append(input);input.click()
}

// Map the four corners stored in PlLd/SoLd into the cached layer bitmap.
// Affine instances use Canvas. For perspective, invert the homography and
// interpolate premultiplied samples, avoiding seams across the diagonal.
function smartDraw(cache,source,[x0,y0,x1,y1,x2,y2,x3,y3]){
 const dx=x0-x1+x2-x3,dy=y0-y1+y2-y3,g=ctx(cache),w=source.width,h=source.height;
 if(Math.abs(dx)+Math.abs(dy)<1e-6){
  if(Math.abs((x1-x0)*(y3-y0)-(x3-x0)*(y1-y0))<1e-8)throw Error('智能对象变换无效');
  g.setTransform((x1-x0)/w,(y1-y0)/w,(x3-x0)/h,(y3-y0)/h,x0,y0);
  g.drawImage(source,0,0);g.resetTransform();return
 }
 const a=x1-x2,b=x3-x2,c=y1-y2,d=y3-y2,det=a*d-b*c;
 const u=(dx*d-b*dy)/det,v=(a*dy-dx*c)/det;
 const m=new DOMMatrix([x1*(1+u)-x0,y1*(1+u)-y0,0,u,
    x3*(1+v)-x0,y3*(1+v)-y0,0,v,0,0,1,0,x0,y0,0,1]).inverse();
 if(!Number.isFinite(m.m11)||Math.min(1+u,1+v,1+u+v)<=0)throw Error('暂不支持此透视变换，请检查智能对象的四角');
 const data=ctx(source).getImageData(0,0,w,h).data,im=g.createImageData(cache.width,cache.height),out=im.data;
 for(let j=0;j<cache.height;j++)for(let i=0;i<cache.width;i++){
  const x=i+.5,y=j+.5,z=x*m.m14+y*m.m24+m.m44;
  if(z<=0)continue;
  const s=(x*m.m11+y*m.m21+m.m41)/z,t=(x*m.m12+y*m.m22+m.m42)/z;
  if(s<0||s>=1||t<0||t>=1)continue;
  const px=clamp(s*w-.5,0,w-1),py=clamp(t*h-.5,0,h-1);
  const ix=Math.floor(px),iy=Math.floor(py),fx=px-ix,fy=py-iy;
  const p=4*(iy*w+ix),q=p+(ix+1<w?4:0),r=p+(iy+1<h?4*w:0),k=r+q-p;
  const A=(1-fx)*(1-fy)*data[p+3],B=fx*(1-fy)*data[q+3],C=(1-fx)*fy*data[r+3],D=fx*fy*data[k+3];
  const alpha=A+B+C+D,offset=4*(j*cache.width+i);
  if(!alpha)continue;
  out[offset+3]=alpha;
  for(let channel=0;channel<3;channel++)
   out[offset+channel]=(A*data[p+channel]+B*data[q+channel]+C*data[r+channel]+D*data[k+channel])/alpha
 }
 g.putImageData(im,0,0)
}
function smartHasWarp(p){
 const warp=p.warp,points=warp?.customEnvelopeWarp?.meshPoints;
 if(!warp||warp.style==='none')return false;
 if(warp.gyStyle)return true;
 // ag-psd writes an identity 4x4 mesh for unwarped smart objects.
 return warp.style!=='custom'||!Array.isArray(points)||points.length!==16||!points.every((point,i)=>
   Math.abs(point?.x-i%4*p.width/3)<.001&&Math.abs(point?.y-Math.floor(i/4)*p.height/3)<.001)
}
function smartUpdate(l,source,asset,budget,override){
 const s=l.psdSpecial,p=s.placedLayer;
 // Changing a warp or a filter edits this instance only. Replacement changes
 // the embedded asset, with its mesh rescaled into the new source space.
 let placedLayer=override?{...override}:{...p,id:asset.id,type:'raster',
  warp:smartResizeWarp(p,source.width,source.height),width:source.width,height:source.height};
 if(!override)delete placedLayer.external;
 const grid=smartSurface(placedLayer);
 if(override){
  let old;
  try{old=smartSurface(p)}catch{ /* Explicitly removing an unsupported warp. */ }
  placedLayer=smartWarpPlacement(placedLayer,old,grid)
 }
 const quad=placedLayer.nonAffineTransform||placedLayer.transform;
 smartProjection(placedLayer.transform);
 const projection=smartProjection(quad);
 const xs=[quad[0],quad[2],quad[4],quad[6]],ys=[quad[1],quad[3],quad[5],quad[7]];
 // Grow the cached bitmap when a curved edge protrudes. Keep its old origin
 // and mask registered, even on rotated, flipped or cropped instances.
 const left=Math.min(s.left,Math.floor(Math.min(...xs)+1e-6)),top=Math.min(s.top,Math.floor(Math.min(...ys)+1e-6));
 const w=Math.max(s.left+l.src.width,Math.ceil(Math.max(...xs)-1e-6))-left;
 const h=Math.max(s.top+l.src.height,Math.ceil(Math.max(...ys)-1e-6))-top;
 if(!validSize(w,h))throw Error(psdSizeMessage);
 budget.pixels+=w*h*(l.mask?2:1);
 if(budget.pixels>psdMaxPixels)throw Error('关联实例过多，请先缩小智能对象或创建独立副本');
 const src=cn(w,h),filtered=smartApplyFilters(source,placedLayer);
 try{
  if(grid){
   const b=grid.box;
   smartDrawSurface(src,filtered,grid,(x,y)=>{
    const [px,py]=projection((x-b.left)/(b.right-b.left),(y-b.top)/(b.bottom-b.top));
    return [px-left,py-top]
   })
  }else smartDraw(src,filtered,quad.map((n,i)=>n-(i%2?top:left)))
 }finally{if(filtered!==source)filtered.width=0}
 const result={src,psdSpecial:{...s,left,top,placedLayer,asset}};
 if(w!==l.src.width||h!==l.src.height){
  const center=fromLocal(l).transformPoint({x:left-s.left+w/2,y:top-s.top+h/2});
  const sx=w/l.src.width,sy=h/l.src.height;
  result.w=round(l.w*(l.q%2?sy:sx));result.h=round(l.h*(l.q%2?sx:sy));
  if(!validSize(result.w,result.h))throw Error(psdSizeMessage);
  result.x=round(center.x-result.w/2);result.y=round(center.y-result.h/2);
  if(l.mask){
   result.mask=cn(w,h);
   ctx(result.mask).drawImage(l.mask,s.left-left,s.top-top)
  }
 }
 return result
}
function smartChanges(targets,source,asset){
 const warnings=new Set();
 for(const l of targets){
  if(layerLocked(l))warnings.add('关联的锁定实例也会更新内容，位置和锁定状态不变。');
  for(const note of smartRenderNotes(l.psdSpecial.placedLayer))warnings.add(note)
 }
 if(!smartConfirm([...warnings]))return;
 const budget={pixels:0};
 return new Map(targets.map(l=>[l,smartUpdate(l,source,asset,budget)]))
}
function smartCommitChanges(changes,label){
 for(const [l,change] of changes)Object.assign(l,change);
 for(const b of boards)boardPreviews.delete(b);
 commit(label);
 toast('已更新 '+changes.size+' 个智能对象实例');return true
}
// Prepare every replacement off-screen. Returning several levels either
// commits one change at the destination or leaves every open draft intact.
async function smartApplyTo(destination){
 const chain=smartChain(),frame=chain[destination];
 if(!frame)return false;
 let list=boards,changes,changed=hist[index]!==smartSession.initial||pending;
 for(let i=chain.length-1;i>=destination;i--){
  const f=chain[i];
  if(changed){
   const asset=await smartEncode(list,f.name);
   if(!asset)return false;
   changes=smartChanges(f.targets,smartCanvas(list),asset);
   if(!changes)return false
  }
  if(i===destination)break;
  list=changes?f.boards.map(b=>({...b,layers:b.layers.map(l=>changes.has(l)?{...l,...changes.get(l)}:l)})):f.boards;
  changed=changed||f.hist[f.index]!==f.parent.initial||f.pending
 }
 smartLeave(!!changes,frame);
 if(changes)return smartCommitChanges(changes,chain.length-destination>1?'应用嵌套智能对象':'编辑智能对象内容');
 return true
}

async function smartAction(k,file){
 if(busy||drag||modal.open)return false;
 closePopup();
 if(k==='smartCancel'&&smartSession){
  if((hist[index]!==smartSession.initial||pending||penHasDraft()||inlineEdit?.changed)&&
     !confirm('放弃本次智能对象修改并返回父项目？'))return false;
  finishInline(false);smartLeave();return true
 }
 if(!finishInline(true)||penDrawing()&&!penFinish(false))return false;
 const l=cur(),owner=doc;
 let working=false;
 const begin=message=>{working=true;progress(message)};
 try{
  if(k==='smartApply'||k==='smartApplyAll'||k.startsWith('smartBack-')){
   if(!smartSession)return false;
   const destination=k==='smartApply'?smartChain().length-1:k==='smartApplyAll'?0:Number(k.slice(10));
   begin('正在应用智能对象…');await delayPaint();
   return await smartApplyTo(destination)
  }
  if(selectionIds||l.psdReference||l.psdAdjustment)throw Error('请选择单个普通内容图层');
  if(k!=='smartExport'&&!writable(l))return false;
  if(k==='smartConvert'){
   begin('正在嵌入分层内容…');await delayPaint();return await smartConvert(l)
  }
  if(!smartLayer(l))throw Error('请先选择智能对象图层');
  if(k==='smartIndependent')return smartIndependent(l);
  if(k==='smartReplace'){
   if(!file){smartChoose(l);return false}
   if(file.size>psdMaxBytes)throw Error(psdLimitMessage);
   begin('正在替换智能对象…');
   const bytes=new Uint8Array(await file.arrayBuffer()),name=smartName(file.name),ext=smartFormat(bytes);
   const result=await smartRead(bytes,name),targets=smartInstances(l);
   if(targets.length>1)result.warnings.push('将同步替换 '+targets.length+' 个实例。若要单独编辑，请先创建独立副本。');
   if(l.psdSpecial.placedLayer.external)result.warnings.push('此外链将变为嵌入内容，不会修改磁盘原文件。');
   if(!smartConfirm(result.warnings))return false;
   const asset={id:psdInstanceID(),name:name+'.'+ext,data:psdBytesString(bytes)};
   const changes=smartChanges(targets,smartCanvas(result.boards),asset);
   return !!changes&&smartCommitChanges(changes,'替换智能对象内容')
  }
  const bytes=smartOriginal(l),name=smartName(l.psdSpecial.asset.name||l.name);
  if(k==='smartEffects'){
   begin('正在载入智能对象预览…');
   const result=await smartRead(bytes,name);
   if(!smartConfirm(result.warnings))return false;
   const source=smartCanvas(result.boards);
   progress();working=false;
   return editSmartEffects(l,source)
  }
  if(k==='smartExport'){
   begin('正在导出原始内容…');
   return await download(new Blob([bytes]),name+'.'+smartFormat(bytes))
  }
  if(k!=='smartEdit')return false;
  const frame=smartSession;
  if(!await recoveryFlush()&&
     !confirm('父项目暂时无法创建恢复点，仍要编辑智能对象吗？'))return false;
  if(doc!==owner||cur()!==l||!smartLayer(l)||busy||drag||modal.open||frame!==smartSession)return false;
  begin('正在打开智能对象…');
  const result=await smartRead(bytes,name);
  if(!smartConfirm(result.warnings))return false;
  smartEnter(l,result);return true
 }catch(e){alert('智能对象 · '+e.message);return false}
 finally{if(working)progress()}
}
