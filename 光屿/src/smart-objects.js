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

function smartEnter(l,result){
 smartSession={boards,doc,id,hist,index,origin,dirty,tab,tool,zoom,panX,panY,fitted,compare,rect,auto,
  handles,pending,boardGap,pickedId,transformOwner,maskID,tintMode,selectionIds,boxPick,revealedBoard,revealedFolders,
  targets:smartInstances(l),name:smartName(l.psdSpecial.asset.name||l.name)};
 try{
  const bar=document.createElement('div');bar.id='smartBar';
  bar.innerHTML='<strong>智能对象</strong><span>'+esc(doc.name)+'  ›  '+esc(l.name)+'</span>'+
   '<small>应用后嵌入分层 PSD · 同步 '+smartSession.targets.length+' 个实例</small>'+
   '<button data-a="smartCancel">取消</button><button class="primary" data-a="smartApply">应用并返回 ⌘S</button>';
  $('header').after(bar);document.body.classList.add('smartEditing');
  transformOwner=null;
  openWorkspace(result.boards,result.active,result.gap);
  smartSession.initial=result.recovered?null:hist[index]
 }catch(e){smartLeave();throw e}
}
function smartLeave(applying=false){
 penCancel();leaveMask();clearGuides();
 ({boards,doc,id,hist,index,origin,dirty,tab,tool,zoom,panX,panY,fitted,compare,rect,auto,
   handles,pending,boardGap,pickedId,transformOwner,maskID,tintMode,selectionIds,boxPick,revealedBoard,revealedFolders}=smartSession);
 smartSession=null;$('#smartBar')?.remove();document.body.classList.remove('smartEditing');
 render();if(!applying)recoveryChanged()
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
 // ag-psd writes an identity 4x4 mesh for unwarped smart objects.
 return warp.style!=='custom'||points?.length!==16||!points.every(({x,y},i)=>
   Math.abs(x-i%4*p.width/3)<.001&&Math.abs(y-Math.floor(i/4)*p.height/3)<.001)
}
function smartUpdate(l,source,asset,budget){
 const s=l.psdSpecial,p=s.placedLayer,quad=p.nonAffineTransform||p.transform;
 if(![p.transform,quad].every(v=>Array.isArray(v)&&v.length===8&&v.every(Number.isFinite)))
  throw Error('智能对象缺少有效的变换数据');
 const xs=[quad[0],quad[2],quad[4],quad[6]],ys=[quad[1],quad[3],quad[5],quad[7]];
 // Photoshop caches can be cropped to opaque pixels. Expand the cache when
 // formerly transparent margins are filled, keeping the mask registered.
 const left=Math.min(s.left,Math.floor(Math.min(...xs)+1e-6)),top=Math.min(s.top,Math.floor(Math.min(...ys)+1e-6));
 const w=Math.max(s.left+l.src.width,Math.ceil(Math.max(...xs)-1e-6))-left;
 const h=Math.max(s.top+l.src.height,Math.ceil(Math.max(...ys)-1e-6))-top;
 if(!validSize(w,h))throw Error(psdSizeMessage);
 budget.pixels+=w*h*(l.mask?2:1);
 if(budget.pixels>psdMaxPixels)throw Error('关联实例过多，请先缩小智能对象或创建独立副本');
 const src=cn(w,h),width=source.width,height=source.height;
 smartDraw(src,source,quad.map((n,i)=>n-(i%2?top:left)));
 const placedLayer={...p,id:asset.id,type:'raster',width,height};
 delete placedLayer.external;
 if(!smartHasWarp(p))delete placedLayer.warp;
 else if(width!==p.width||height!==p.height)throw Error('自定义变形网格要求替换文件与原件尺寸相同，请保持 '+p.width+' × '+p.height+' px。');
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
function smartInstall(targets,source,asset,apply){
 const warnings=[];
 if(targets.some(t=>t.psdSpecial.placedLayer.filter?.enabled||smartHasWarp(t.psdSpecial.placedLayer)))
  warnings.push('将保留智能滤镜或自定义网格参数，光屿的缓存预览暂不呈现这些效果。');
 if(targets.some(t=>layerLocked(t)))warnings.push('关联的锁定实例也会更新内容，位置和锁定状态不变。');
 if(!smartConfirm(warnings))return false;
 const budget={pixels:0},changes=targets.map(l=>smartUpdate(l,source,asset,budget));
 if(apply)smartLeave(true);
 targets.forEach((t,i)=>Object.assign(t,changes[i]));
 for(const b of boards)boardPreviews.delete(b);
 commit(apply?'编辑智能对象内容':'替换智能对象内容');
 toast('已更新 '+targets.length+' 个智能对象实例');return true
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
  if(k==='smartApply'){
   if(!smartSession)return false;
   if(hist[index]===smartSession.initial&&!pending){smartLeave();return true}
   begin('正在应用智能对象…');await delayPaint();
   const {targets,name}=smartSession,asset=await smartEncode(boards,name);
   return !!asset&&smartInstall(targets,smartCanvas(boards),asset,true)
  }
  if(selectionIds||l.psdReference||l.psdAdjustment)throw Error('请选择单个普通内容图层');
  if(k!=='smartExport'&&!writable(l))return false;
  if(k==='smartConvert'){
   if(smartLayer(l))throw Error('此图层已经是智能对象');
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
   return smartInstall(targets,smartCanvas(result.boards),asset,false)
  }
  const bytes=smartOriginal(l),name=smartName(l.psdSpecial.asset.name||l.name);
  if(k==='smartExport'){
   begin('正在导出原始内容…');
   return await download(new Blob([bytes]),name+'.'+smartFormat(bytes))
  }
  if(k!=='smartEdit')return false;
  if(smartActive())throw Error('请先返回父项目。嵌套对象可通过「导出原件」与「替换内容」编辑。');
  if(!await recoveryFlush()&&
     !confirm('父项目暂时无法创建恢复点，仍要编辑智能对象吗？'))return false;
  if(doc!==owner||cur()!==l||!smartLayer(l)||busy||drag||modal.open||smartActive())return false;
  begin('正在打开智能对象…');
  const result=await smartRead(bytes,name);
  if(!smartConfirm(result.warnings))return false;
  smartEnter(l,result);return true
 }catch(e){alert('智能对象 · '+e.message);return false}
 finally{if(working)progress()}
}
