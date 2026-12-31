
let maskID = null, tintMode = 'normal', maskColor = '#000000', maskBack = '#ffffff', tolerance=32, wandMode='hide';
const editingMask = () => maskID === id && !!cur().mask;
const adjustedMasks = new WeakMap(), composites = new WeakMap();
icons.Mask='<rect x="2" y="4" width="20" height="16" rx="2"/><circle cx="12" cy="12" r="4"/>';
function whiteCanvas(w,h){
 const c=cn(w,h),g=ctx(c);g.fillStyle='#fff';g.fillRect(0,0,w,h);return c
}
function negativeMask(m){
 const c=whiteCanvas(m.width,m.height),g=ctx(c);g.globalCompositeOperation='destination-out';g.drawImage(m,0,0);return c
}
// Three separable box passes approximate a Gaussian while preserving solid edges at the layer bounds.
function blurMask(m,radius){
 const {width:w,height:h}=m,c=cn(w,h),g=ctx(c),img=ctx(m).getImageData(0,0,w,h),d=img.data;
 const a=new Uint8ClampedArray(w*h),b=new Uint8ClampedArray(w*h);
 for(let n=0;n<a.length;n++)a[n]=d[n*4+3];
 function pass(src,out,num,len,stride,step,r){
  for(let j=0,start=0;j<num;j++,start+=step){
   const end=start+(len-1)*stride;let sum=src[start]*(r+1);
   for(let k=1;k<=r;k++)sum+=src[Math.min(start+k*stride,end)];
   for(let i=start;i<=end;i+=stride){
    out[i]=sum/(2*r+1);
    sum+=src[Math.min(end,i+(r+1)*stride)]-src[Math.max(start,i-r*stride)]
   }
  }
 }
 for(let i=0;i<3;i++){
  const r=Math.max(1,round(radius-(i===0?0:1)));
  pass(a,b,h,w,1,w,r);pass(b,a,w,h,w,1,r)
 }
 for(let n=0;n<a.length;n++){const i=n*4;d[i]=d[i+1]=d[i+2]=255;d[i+3]=a[n]}
 g.putImageData(img,0,0);return c
}
// Folder masks use artboard coordinates. Keep their source immutable across
// gestures, including portions translated off the board and back again.
const placedMasks=new WeakMap();
function effectiveMask(l){
 const src=filteredMask(l),t=l.maskPlacement;
 if(!t||!src)return src;
 const cached=placedMasks.get(src);
 if(cached?.placement===t)return cached.canvas;
 const canvas=cn(src.width,src.height),g=ctx(canvas);
 g.setTransform(t.sx,0,0,t.sy,t.x,t.y);g.drawImage(src,0,0);
 placedMasks.set(src,{placement:t,canvas});
 return canvas
}
function filteredMask(l){
 if(!l.mask)return null;
 const density=l.density??100,feather=l.feather||0;
 if(!feather&&density===100)return l.mask;
 const old=adjustedMasks.get(l.mask);
 if(old&&old.density===density&&old.feather===feather)return old.c;
 const c=feather?blurMask(l.mask,feather):scaled(l.mask,l.mask.width,l.mask.height);
 if(density<100){let g=ctx(c);g.fillStyle='rgba(255,255,255,'+(1-density/100)+')';g.fillRect(0,0,c.width,c.height)}
 adjustedMasks.set(l.mask,{c,density,feather});return c
}
function masked(l){
 const src=psdVectorPixels(l,pixels(l));
 if(!l.mask||l.maskDisabled)return src;
 const m=effectiveMask(l),old=composites.get(m);
 if(old?.src===src)return old.c;
 const c=scaled(src,src.width,src.height),g=ctx(c);
 g.globalCompositeOperation='destination-in';g.drawImage(m,0,0);g.globalCompositeOperation='source-over';
 composites.set(m,{src,c});return c
}
function fromLocal(l){
 const [w,h]=l.q%2?[l.h,l.w]:[l.w,l.h];
 return new DOMMatrix().translate(l.x+l.w/2,l.y+l.h/2).rotate(l.q*90).scale((l.flip?-1:1)*w/l.src.width,h/l.src.height).translate(-l.src.width/2,-l.src.height/2)
}
function maskOnCanvas(l,m){
 const c=cn(doc.w,doc.h),g=ctx(c);g.setTransform(fromLocal(l));g.drawImage(m,0,0);return c
}
function maskPreview(g){
 if(compare||!editingMask()||tintMode==='normal')return;
 const l=cur(),m=effectiveMask(l);g.save();
 if(tintMode==='mono'){
  g.fillStyle='black';g.fillRect(0,0,doc.w,doc.h);
  g.setTransform(fromLocal(l));g.drawImage(m,0,0)
 }else if(tintMode==='dark'||tintMode==='light'){
  if(l.psdAdjustment){
   g.setTransform(fromLocal(l));g.globalCompositeOperation='destination-in';g.drawImage(m,0,0);
   g.resetTransform();g.globalCompositeOperation='destination-over'
  }
  g.fillStyle=tintMode==='dark'?'#101010':'white';g.fillRect(0,0,doc.w,doc.h);
  if(!l.psdAdjustment)paint(g,{...l,mode:'source-over'})
 }else{
  const c=negativeMask(m),overlay=ctx(c);overlay.globalCompositeOperation='source-in';overlay.fillStyle='#ff3459';overlay.fillRect(0,0,c.width,c.height);
  g.setTransform(fromLocal(l));g.globalAlpha=.58;g.drawImage(c,0,0)
 }
 g.restore()
}
function showSwatches(){
 $('#fore').value=editingMask()?maskColor:fore;$('#back').value=editingMask()?maskBack:back
}
function leaveMask(){
 maskID=null;tintMode='normal';if(tab==='mask')tab='adjust'
}
function maskFocus(l,view='normal',brushOn=true){
 id=l.id;maskID=id;tintMode=view;tab='mask';compare=false;
 if(brushOn||!['brush','erase','wand','hand','zoom'].includes(tool))setTool('brush');render()
}
function setMask(l,m,label){
 Object.assign(l,{mask:m,maskDisabled:false,density:100,feather:0});
 maskID=l.id;tab='mask';tintMode='normal';rect=null;tool='brush';maskColor='#000000';maskBack='#ffffff';commit(label)
}
function newMask(l,hide=false){
 // Native adjustment layers have no raster extent until a mask is created.
 if(l.psdAdjustment&&!l.mask&&!l.psdSpecial?.vectorMask)
  Object.assign(l,{src:cn(doc.w,doc.h),x:0,y:0,w:doc.w,h:doc.h,q:0,flip:false});
 const {width:w,height:h}=l.src;
 let c=cn(w,h);
 if(tool==='select'&&rect){
  const g=ctx(c);g.setTransform(fromLocal(l).inverse());g.fillStyle='#fff';g.fillRect(rect.x,rect.y,rect.w,rect.h)
 }else c=whiteCanvas(w,h);
 setMask(l,hide?negativeMask(c):c,rect?'从选区创建蒙版':'添加图层蒙版')
}
function maskThumb(l,b){
 let t=b.querySelector('.thumb');t.classList.add('picture');t.title='编辑图层内容';
 if(!l.mask)return;
 const m=document.createElement('button');m.className='thumb matte'+(l.maskDisabled?' disabled':'');
 if(l.id===id)(editingMask()?m:t).classList.add('chosen');
 m.title='编辑蒙版 · Shift 点按停用 · Option 点按查看黑白蒙版';
 m.dataset.a='maskEdit';
 const c=thumb(effectiveMask(l),80,60),g=ctx(c);g.globalCompositeOperation='destination-over';g.fillStyle='black';g.fillRect(0,0,80,60);
 m.append(c);t.after(m)
}
function maskProperties(p,l){
 if(!l.mask){
  p.innerHTML='<div class="maskInfo">'+icon('Mask',30)+'<b>图层蒙版</b><span>隐藏部分图层，同时保留原图。可先用矩形选框圈出要保留的范围。</span>'+btn('maskAdd','Mask','添加图层蒙版','添加蒙版')+(l.psdAdjustment?'':btn('cutout','Sparkles','识别主体','智能抠图'))+'</div>';return
 }
 let s='<div class="maskActions">'+btn('maskEdit','Brush','编辑蒙版','修边')+btn('maskInvert','Contrast','反相','反相')+btn('maskToggle',l.maskDisabled?'Eye':'EyeOff','切换蒙版',l.maskDisabled?'启用':'停用')+'</div>';
 s+='<div class="maskView">'+[['normal','合成'],['mono','黑白'],['red','叠加'],['light','白底'],['dark','黑底']].map(([v,t])=>`<button class="${tintMode===v?'active':''}" data-a="view-${v}">${t}</button>`).join('')+'</div>';
 for(const [k,name,v] of [['density','浓度 (%)',l.density??100],['feather','羽化 (px)',l.feather??0]]){
 s+=`<div class="control"><label>${name}</label><input type="number" data-mask="${k}" min="0" max="100" value="${v}"><input type="range" data-mask="${k}" min="0" max="100" aria-label="${name}" value="${v}"></div>`
 }
 s+='<small>'+(l.maskDisabled?'蒙版已停用，启用后可继续修边。':'黑色隐藏，白色恢复。按 X 交换颜色。')+'</small><div class="maskActions">'+(l.psdAdjustment?'':btn('maskApply','Check','合并到像素','应用蒙版'))+btn('maskDelete','Trash2','保留原图','删除蒙版')+'</div>';
 if(!l.psdAdjustment)s+='<div class="maskActions subjectRow">'+btn('fitSubject','ZoomIn','缩放至主体','看细节')+btn('subjectPNG','Download','导出当前图层并裁掉透明边缘','导出主体 PNG')+'</div>';
 p.innerHTML='<div id="maskPanel">'+s+'</div>'
}
function maskAdjustment(el,final){
 const l=cur(),k=el.dataset.mask;if(!l.mask)return;
 if(!writable(l,true)){properties();return}
 l[k]=clamp(round(+el.value),0,100);
 $$('[data-mask="'+k+'"]').forEach(t=>{if(t!==el||final)t.value=l[k]});
 compare=false;
 if(final)commit(k==='density'?'蒙版浓度':'羽化蒙版',false);
 draw();if(final)rows()
}
function maskAction(k,e){
 const l=cur();
 if(k==='maskEdit'&&e?.shiftKey)k='maskToggle';
 if(k==='maskEdit'&&e?.altKey)return maskFocus(l,tintMode==='mono'&&editingMask()?'normal':'mono',false);
 if(k.startsWith('view-'))return maskFocus(l,k.slice(5),false);
 if(k==='maskDone'){leaveMask();setTool('move');render();return}
 if(k==='maskRemove'){if(!confirm('删除当前蒙版并保留原图？'))return;k='maskDelete'}
 if(k==='maskAdd'&&l.mask&&!(rect&&tool==='select'))k='maskEdit';
 if(k==='maskEdit'&&l.mask)return maskFocus(l);
 if(l.psdAdjustment&&k==='maskApply')return toast('调整图层请保留可编辑蒙版');
 if(!writable(l,true))return;
 if(k==='maskAdd'||k==='maskHide'){
  if(l.mask&&!confirm('用新蒙版替换现有蒙版？'))return;
  return newMask(l,k==='maskHide'||e?.altKey)
 }
 if(!l.mask)return toast('请先添加图层蒙版');
 switch(k){
 case 'maskToggle':l.maskDisabled=!l.maskDisabled;tintMode='normal';commit(l.maskDisabled?'停用蒙版':'启用蒙版');break;
 case 'maskInvert':l.mask=negativeMask(l.mask);commit('反相蒙版');break;
 case 'maskReset':l.density=100;l.feather=0;commit('重置蒙版参数');break;
 case 'maskApply':case 'maskDelete':
 if(k==='maskApply'){
  if(l.maskDisabled)return toast('请先启用蒙版');
  if(!confirm('将蒙版写入图层像素？文字将栅格化，隐藏的像素会被清除。'))return;
  l.src=masked(l);l.adj=emptyAdj();l.filter='none';l.levels=null;l.text=undefined;l.psdText=undefined;l.vector=undefined;l.psdChanged=true
 }
 delete l.mask;l.density=100;l.feather=0;l.maskDisabled=false;leaveMask();setTool('move');commit(k==='maskApply'?'应用蒙版':'删除蒙版');break
 }
}
function grayValue(hex){let n=parseInt(hex.slice(1),16);return ((n>>16)*.2126+((n>>8)&255)*.7152+(n&255)*.0722)/255}
function maskStroke(p,first){
 const l=cur(),d=drag,g=ctx(l.mask),ink=ctx(d.ink);
 ink.save();ink.setTransform(fromLocal(l).inverse());stroke(ink,d.last,p,first);ink.restore();d.last=p;
 g.clearRect(0,0,l.mask.width,l.mask.height);g.drawImage(d.base,0,0);
 g.save();g.globalAlpha=flow/100;g.globalCompositeOperation='destination-out';g.drawImage(d.ink,0,0);
 g.globalAlpha=flow/100*grayValue(tool==='erase'?maskBack:maskColor);g.globalCompositeOperation='lighter';g.drawImage(d.ink,0,0);g.restore();
 adjustedMasks.delete(l.mask);composites.delete(l.mask);draw()
}
function beginMaskPaint(l,d,p){
 if(l.maskDisabled)return toast('蒙版已停用，请先启用');
 if(!writable(l,true))return;
 const {width:w,height:h}=l.src;
 drag={...d,kind:'mask',base:l.mask,ink:cn(w,h)};l.mask=cn(w,h);maskStroke(p,true)
}
// Contiguous color selection. Option toggles between revealing and hiding.
function wand(l,p,restore){
 if(!writable())return;
 const s=fromLocal(l).inverse().transformPoint(p),x=Math.floor(s.x),y=Math.floor(s.y),src=pixels(l),w=src.width,h=src.height;
 if(x<0||y<0||x>=w||y>=h)return toast('请点击当前图层内的颜色');
 const c=l.mask?scaled(l.mask,w,h):whiteCanvas(w,h),g=ctx(c),m=g.getImageData(0,0,w,h);
 const data=ctx(src).getImageData(0,0,w,h).data,offset=(x+y*w)*4;
 const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
 let count=0;
 function add(i){
  if(i<0||i>=seen.length||seen[i])return;
  seen[i]=1;
  for(let k=0;k<4;k++)if(Math.abs(data[i*4+k]-data[offset+k])>tolerance)return;
  queue[count++]=i
 }
 add(x+y*w);
 while(count){
  let i=queue[--count];m.data[i*4]=m.data[i*4+1]=m.data[i*4+2]=255;m.data[i*4+3]=restore?255:0;
  if(i%w)add(i-1);if(i%w<w-1)add(i+1);add(i-w);add(i+w)
 }
 g.putImageData(m,0,0);l.mask=c;l.maskDisabled=false;maskID=id;tab='mask';commit(restore?'魔棒恢复':'魔棒隐藏')
}

