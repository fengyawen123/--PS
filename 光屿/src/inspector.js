// Non-destructive bounds for older full-canvas brush and shape layers.
// Keep the original pixels, registration, and masks intact in projects and PSDs.
const contentBoxes=new WeakMap();
function contentBox(c){
 if(contentBoxes.has(c))return contentBoxes.get(c);
 const g=c.getContext('2d'),w=c.width,h=c.height;
 let left=w,right=0,top=h,bottom=0;
 // Read a strip at a time. A large transparent border should not require
 // allocating another full-size RGBA buffer on every drag.
 const step=Math.max(1,Math.floor(262144/w));
 for(let y=0;y<h;y+=step){
  const rows=Math.min(h-y,step);
  const a=g.getImageData(0,y,w,rows).data;
  for(let r=0;r<rows;r++){
   const first=4*r*w+3;
   let x=0;
   while(x<w&&!a[first+4*x])x++;
   if(x===w)continue;
   top=Math.min(top,y+r);bottom=y+r+1;
   left=Math.min(left,x);
   if(right<w){
    let last=w-1;
    while(last>x&&!a[first+4*last])last--;
    right=Math.max(right,last+1)
   }
  }
 }
 const box=right>left?{left,right,top,bottom}:null;
 contentBoxes.set(c,box);return box
}
function layerFrame(l){
 const {x,y,w,h}=l,full={x,y,w,h};
 if(l.text||(l.vector&&!l.psdSpecial)||l.psdAdjustment||drag?.kind==='paint'||drag?.kind==='mask')return full;
 const src=masked(l),r=contentBox(src);
 if(!r||(!r.left&&!r.top&&r.right===src.width&&r.bottom===src.height))return full;
 const m=fromLocal(l),a=m.transformPoint({x:r.left,y:r.top}),b=m.transformPoint({x:r.right,y:r.bottom});
 const px=n=>Math.round(n*1e6)/1e6;
 return {x:px(Math.min(a.x,b.x)),y:px(Math.min(a.y,b.y)),w:px(Math.abs(a.x-b.x)),h:px(Math.abs(a.y-b.y))}
}
function fitLayerFrame(l,old,frame,next){
 const w=clamp(round(old.w*next.w/frame.w),1,24000),h=clamp(round(old.h*next.h/frame.h),1,24000);
 const x=round(next.x-(frame.x-old.x)*w/old.w),y=round(next.y-(frame.y-old.y)*h/old.h);
 Object.assign(l,{x,y,w,h})
}
Object.assign(icons,{
 PenNib:'<path d="m4 20 3-13 8 2 2 8-13 3Zm0 0 6-6M7 7l3-4 11 11-4 3"/><circle cx="11.4" cy="12.6" r="1.9"/>',
 ArrowNE:'<path d="M4 20 19 5M7 5h12v12" stroke-width="2.25"/>',
 Direct:'<path d="M5 3 20 14l-7 1-4 6z"/>',
 Fx:'<path d="M15 5c-2-3-5-1-5.5 2L7 18q-.7 3-4 2m2-10h8m0 3 6 7m1-7-8 7" stroke-width="2"/>',
 Chain:'<path d="m9 15 6-6m-4-3 1-1a5 5 0 1 1 7 7l-2 2m-4 4-1 1a5 5 0 0 1-7-7l2-2"/>'
});
let inspectorRatio=true,styleClipboard=null;
function syncInspector(){
 const form=$('#layerInfo');
 if(!form)return;
 const box=layerFrame(cur());
 for(const el of form.querySelectorAll('[data-position]')){
  if(document.activeElement!==el)el.value=round(box[el.dataset.position])
 }
}
function layerInspector(panel,l){
 if(l.psdAdjustment&&!l.psdChanged)return psdAdjustmentPanel(panel,l);
 const kind=l.vector?'矢量形状':l.text?'文字':smartLayer(l)?'智能对象':l.psdSpecial?.vectorFill?'PSD 形状':'像素';
 const field=(key,min,max)=>'<label>'+key.toUpperCase()+'<input title="'+({w:'宽度',h:'高度',x:'水平位置',y:'垂直位置'})[key]+' (px)" data-position="'+key+'" type="number" step="1" min="'+min+'" max="'+max+'"></label>';
 const locked=layerLocked(l)||!layerVisible(l)||doc.psdArtboard?.hidden;
 panel.innerHTML='<div id="layerInfo"><div class="infoTitle">'+icon(l.vector?'PenNib':l.text?'Type':'Layers',15)+'<b>'+kind+'图层</b><span>'+esc(l.name)+'</span></div>'+
  '<fieldset '+(locked?'disabled':'')+'>'+
  (smartLayer(l)?'<div class="smartProperties"><small>'+esc(l.psdSpecial.placedLayer.external?'外部链接':'嵌入内容')+' · '+smartInstances(l).length+' 个实例</small>'+
   btn('smartEdit','Pencil','编辑智能对象的内部文档','编辑内容')+btn('smartReplace','RefreshCcw','从本地文件替换内容','替换内容')+
   btn('smartEffects','Scaling','编辑该实例的变形与智能滤镜','变形与智能滤镜'+(l.psdSpecial.placedLayer.filter?.list?.length?' · '+l.psdSpecial.placedLayer.filter.list.length:''))+'</div>':'')+
  '<div class="infoTitle">变换 <small>像素</small></div>'+
  '<div class="infoGrid">'+field('w',1,24000)+btn('inspectRatio','Chain','锁定宽高比')+field('h',1,24000)+field('x',-120000,120000)+'<span></span>'+field('y',-120000,120000)+'</div>'+
  '<div class="infoButtons">'+btn('inspectLeft','RotateCcw','逆时针旋转图层 90°')+btn('inspectRight','RotateCw','顺时针旋转图层 90°')+btn('inspectFlip','FlipHorizontal2','水平翻转图层')+btn('inspectFlipY','FlipVertical2','垂直翻转图层')+
  (l.vector?btn('inspectVector','PenNib','编辑矢量形状','编辑形状'):l.text?btn('inspectType','Type','在画布上编辑','编辑文字'):btn('transform','Scaling','显示变换控件','变换'))+'</div>'+
  '<div class="infoStyle"><button data-a="effects" title="图层效果">'+icon('Fx',17)+(l.psdEffects?'编辑图层效果':'添加图层效果')+'</button>'+
  (l.psdEffects?btn('fxToggle',hasEffects(l)?'Eye':'EyeOff','显示或隐藏图层效果')+btn('fxClear','Trash2','清除图层效果'):'')+'</div></fieldset></div>';
 const ratio=$('[data-a=inspectRatio]');
 ratio.classList.toggle('active',inspectorRatio);ratio.setAttribute('aria-pressed',inspectorRatio);
 syncInspector()
}
function inspectorChange(el){
 const l=cur(),k=el.dataset.position;
 if(!el.value||!el.checkValidity()||!writable(l)){el.value=round(layerFrame(l)[k]);return}
 const v=Number(el.value),a=layerFrame(l);
 if(round(a[k])===v)return;
 if(k==='w'||k==='h'){
  const next={...a,[k]:v};
  if(inspectorRatio){
   const other=k==='w'?'h':'w';
   next[other]=clamp(round(a[other]*v/a[k]),1,24000)
  }
  fitLayerFrame(l,l,a,next);
  if(l.vector)resizeVector(l)
 }else l[k]+=v-round(a[k]);
 commit('变换图层')
}
function inspectorAction(k){
 const l=cur();
 if(k==='fxCopy'){
  if(!l.psdEffects)return toast('当前图层没有样式');
  styleClipboard={effects:structuredClone(l.psdEffects),patterns:l.fxPatterns};toast('已拷贝图层样式');return
 }
 if(k==='inspectRatio'){inspectorRatio=!inspectorRatio;properties();return}
 if(!writable())return;
 if(k==='effects'){if(compare){compare=false;draw();status()}return editEffects(l)}
 if(k==='inspectVector')return vectorEdit(l);
 if(k==='inspectType')return startInline(l);
 if(k==='fxPaste'){
  if(!styleClipboard)return toast('请先拷贝图层样式');
  l.psdEffects=structuredClone(styleClipboard.effects);l.fxPatterns=styleClipboard.patterns;commit('粘贴图层样式');return
 }
 if(k==='fxClear'||k==='fxToggle'){
  if(!l.psdEffects)return toast('当前图层没有样式');
  if(k==='fxClear')delete l.psdEffects;
  else l.psdEffects={...l.psdEffects,disabled:!l.psdEffects.disabled};
  commit(k==='fxClear'?'清除图层样式':'切换图层效果');return
 }
 const before=layerFrame(l);
 if(k==='inspectLeft'||k==='inspectRight'){
  l.q=(l.q+(k==='inspectLeft'?3:1))%4;[l.w,l.h]=[l.h,l.w]
 }else if(k==='inspectFlip'||k==='inspectFlipY'){
  l.flip=!l.flip;l.q=((k==='inspectFlip'?4:6)-l.q)%4
 }else return;
 const after=layerFrame(l);
 l.x+=round(before.x-after.x+(before.w-after.w)/2);
 l.y+=round(before.y-after.y+(before.h-after.h)/2);
 commit('旋转 / 翻转图层')
}

// The alternate tools stay available from a right click or a long press
// even if the options strip is scrolled on a smaller display.
function installToolGroups(){
 let hold,held;
 const toolMenu=b=>{
  if(busy||drag||modal.open)return;
  const items=['shape','arrow'].includes(b.dataset.tool)?
   [...Object.entries(vectorNames).map(([key,name])=>['choose-'+key,name+'工具','U']),[],['choose-arrow','箭头工具','L']]:
   [['choose-pen','钢笔工具','P'],['choose-direct','直接选择工具','D']];
  popup(items,b);
  const {right,top}=b.getBoundingClientRect();
  Object.assign(menu.style,{left:right+4+'px',top:clamp(top,6,innerHeight-menu.offsetHeight-6)+'px'})
 };
 const cancel=()=>clearTimeout(hold);
 for(const b of $$('#tools [data-tool]')){
  if(!['shape','arrow','pen','direct'].includes(b.dataset.tool))continue;
  b.classList.add('groupTool');b.title+=' · 右键或长按选择工具';
  b.oncontextmenu=e=>{cancel();e.preventDefault();toolMenu(b)};
  b.onpointerdown=e=>{
   held=null;if(e.button!==0)return;
   hold=setTimeout(()=>{held=b;toolMenu(b)},420)
  };
  b.onpointerleave=cancel;
  b.onclick=e=>{if(held===b){e.stopPropagation();held=null}}
 }
 document.addEventListener('pointerup',cancel);document.addEventListener('pointercancel',cancel);
 window.addEventListener('blur',cancel)
}
function chooseDrawingTool(k){
 const choice=k.slice(7);
 if(Object.hasOwn(vectorNames,choice)){
  setTool('shape');
  const select=$('#shape');if(!select)return;
  select.value=choice;vectorInput(select,{type:'change'});bounds()
 }else setTool(choice)
}
