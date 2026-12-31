'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const icon=(name,n=17)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n)), round=Math.round;
const btn=(a,i,t,label='')=>`<button data-a="${a}" title="${t}">${i?icon(i):''}${label}</button>`;
const opts=(o,v)=>Object.entries(o).map(([k,t])=>`<option value="${k}" ${k==v?'selected':''}>${t}</option>`).join('');
const tools={
 move:['Move','移动','V'],artboard:['Artboard','画板','A'],select:['SquareDashed','矩形选框','M'],wand:['WandSparkles','魔棒','W'],crop:['Crop','裁剪','C'],pick:['Pipette','吸管','I'],
 brush:['Brush','画笔','B'],erase:['Eraser','橡皮擦','E'],fill:['PaintBucket','油漆桶','G'],
 pen:['PenNib','钢笔','P'],direct:['Direct','直接选择','D'],text:['Type','文字','T'],shape:['Square','形状','U'],arrow:['ArrowNE','箭头','L'],hand:['Hand','抓手','H'],zoom:['ZoomIn','缩放','Z']
};
const menus={
 文件:[['new','新建画布'],['open','打开图片或项目…（可多选）','⌘O'],['place','导入为图层'],['sample','打开示例'],['closeDocument','关闭当前文档','⌘W'],[],['rename','重命名项目'],['save','保存光屿项目…','⌘S'],['recovery','自动保存与恢复…'],[],['psdCheck','PSD 兼容性检查…'],['psd','导出完整 PSD…','⇧⌘P'],['subjectPNG','导出当前图层为透明 PNG…'],['export','导出图片或画板…','⇧⌘S'],['boardBatch','批量导出画板…','⌥⌘E']],
 编辑:[['undo','撤销','⌘Z'],['redo','重做','⇧⌘Z'],[],['copy','复制选区为图层','⌘J'],['clear','清除像素','Delete'],['deselect','取消选区','⌘D'],['selectAll','全选','⌘A']],
 图像:[['levels','色阶…','⌘L'],['resize','图像大小'],['crop','裁剪','C'],['left','逆时针旋转 90°'],['right','顺时针旋转 90°'],['flip','水平翻转图像'],['flipY','垂直翻转图像'],['reset','重置图层色彩']],
 画板:[['boardMode','画板工具','A'],['boardNew','新建画板…','⌥⌘N'],['boardDuplicate','复制画板'],['boardRename','重命名画板…'],['boardSettings','画板设置…'],['boardDelete','删除画板'],[],['boardArrange','排列与间距…'],['boardFit','显示全部画板','⇧⌘0'],['boardEdit','编辑当前画板'],['boardCopyLayer','复制图层到画板…'],[],...boardFileCommands,['boardBatch','批量导出画板…'],['boardSample','打开多画板示例']],
 图层:[['add','新建空白图层','⇧⌘N'],['newAdjustment','新建调整图层…'],['pathType','沿路径排字…'],['place','导入图片'],['duplicate','复制图层'],['boardCopyLayer','复制到其他画板…'],['edit','编辑文字 / 图层名称'],['transform','自由变换','⌘T'],['groupLayers','建立图层组','⌘G'],['ungroupLayers','取消图层组','⇧⌘G'],['clipLayer','建立 / 释放剪贴蒙版','⌥⌘G'],['effects','图层效果…'],['fxCopy','拷贝图层样式'],['fxPaste','粘贴图层样式'],['fxClear','清除图层样式'],[],['up','上移一层'],['down','下移一层'],['merge','向下合并'],['delete','删除图层']],
 智能对象:[['smartConvert','转换为智能对象'],['smartEdit','编辑内容…'],['smartEffects','变形与智能滤镜…'],['smartReplace','替换内容…'],['smartIndependent','通过拷贝新建智能对象'],['smartExport','导出原始内容…']],
 蒙版:[['cutout','智能抠图'],['wand','魔棒工具','W'],[],['maskAdd','添加蒙版 / 显示选区'],['maskHide','隐藏全部 / 隐藏选区'],['maskEdit','编辑蒙版'],['maskInvert','反相蒙版','⌘I'],['maskToggle','启用 / 停用蒙版'],['maskApply','应用蒙版'],['maskDelete','删除蒙版'],[],['fitSubject','放大查看主体'],['subjectPNG','导出主体 PNG…']],
 视图:[['previousDocument','上一个文档','⇧⌘['],['nextDocument','下一个文档','⇧⌘]'],[],['in','放大','+'],['out','缩小','−'],['fit','适合窗口','⌘0'],['actual','实际大小','⌘1'],['compare','对比原图'],['fullscreen','切换全屏']],
 帮助:[['help','快捷键与操作说明','?']]
};
const modes={'source-over':'正常',multiply:'正片叠底',screen:'滤色',overlay:'叠加','soft-light':'柔光','hard-light':'强光',darken:'变暗',lighten:'变亮','color-burn':'颜色加深','color-dodge':'颜色减淡',difference:'差值',exclusion:'排除',hue:'色相',saturation:'饱和度',color:'颜色',luminosity:'明度'};
const filters={none:['原图'],cinema:['电影',-4,16,-18,-14,3],fresh:['清新',9,4,18,-6,-4],sunny:['暖阳',5,8,12,32,2],bw:['黑白',0,19,-100,0,0],retro:['复古',3,-11,-37,25,9],cool:['冷调',0,8,-5,-35,3],vivid:['浓郁',-4,25,32,0,0],pink:['柔粉',11,-14,-12,7,23]};
const controls=[['亮度','#373a41,#f7f7f7'],['对比度','#686a70,#dadddf'],['饱和度','#73767b,#df7066'],['色温','#659ef8,#f5f0dc,#ffb54c'],['色调','#5ed7a2,#d6ccd5,#d683e7']];
const fonts={Arial:'无衬线',Georgia:'衬线',monospace:'等宽','PingFang SC':'苹方','Songti SC':'宋体'};
const stage=$('#stage'),board=$('#board'),image=$('#image'),box=$('#box'),menu=$('#menu'),modal=$('dialog');
const cn=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h}),ctx=c=>c.getContext('2d');
function scaled(src,w,h){const c=cn(w,h);ctx(c).drawImage(src,0,0,w,h);return c}
function thumb(src,w,h){let s=Math.min(w/src.width,h/src.height),c=cn(w,h);ctx(c).drawImage(src,(w-src.width*s)/2,(h-src.height*s)/2,src.width*s,src.height*s);return c}
let uid=0,doc,id,hist=[],index=-1,origin,dirty=false,tab='adjust',tool='move',zoom=1,panX=0,panY=0,fitted=true,compare=false,drag,rect=null,space=false,auto=true,handles=false,brush=30,flow=100,fore='#70e4c2',back='#ffffff',pending=false,showTimer;
const cur=()=>doc.layers.find(l=>l.id===id)||doc.layers.at(-1);
const emptyAdj=()=>[0,0,0,0,0];
function layer(src,name,x=0,y=0,extra={}){return {id:++uid,src,name,x,y,w:src.width,h:src.height,visible:true,lock:false,alpha:100,mode:'source-over',adj:emptyAdj(),filter:'none',q:0,flip:false,...extra}}
function textLayer(t,x,y){
 const c=cn(1,1),g=ctx(c),lines=t.value.split('\n'),font=`${t.bold?700:400} ${t.size}px "${t.font}",sans-serif`;
 g.font=font;g.letterSpacing=t.spacing+'px';
 const w=Math.ceil(Math.max(...lines.map(l=>g.measureText(l).width))+t.size*.26),h=Math.ceil(lines.length*t.size*1.3);
 if(!validSize(w,h))throw Error('文字图层过大，请缩小字号或减少内容');
 c.width=w;c.height=h;g.font=font;g.letterSpacing=t.spacing+'px';g.fillStyle=t.color;g.textAlign='center';g.textBaseline='middle';
 lines.forEach((s,i)=>g.fillText(s,(w+t.spacing)/2,(i+.53)*1.3*t.size));
 return layer(c,t.value.trim().slice(0,36),round(x-w/2),round(y-h/2),{text:t})
}
function sampleDoc(img){
 const title=(value,size,spacing,bold,y)=>textLayer({value,size,spacing,bold,font:'Arial',color:'#ffffff'},768,y);
 const mark=cn(104,48),g=ctx(mark);g.strokeStyle='white';g.lineWidth=4;g.lineJoin='round';g.lineCap='round';
 g.stroke(new Path2D('M4 42 30 13 41 26 M28 42 60 4 99 42 M48 20 59 24 67 17'));
 return {name:'山野漫游',w:1536,h:1024,layers:[layer(img,'湖畔日落'),title('CANADIAN ROCKIES',21,9,false,264),title('WANDER',116,27,true,170),layer(mark,'山峰标志',716,52)]}
}
function toast(s){let t=$('#toast');t.textContent=s;t.hidden=false;clearTimeout(showTimer);showTimer=setTimeout(()=>t.hidden=true,2300)}
function validSize(w,h){return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=12000&&h<=12000&&w*h<=24000000}
function clone(d){return {...d,layers:d.layers.map(l=>({...l,adj:[...l.adj]}))}}
function start(d,selected=d.layers[0].id){openWorkspace([{...d,last:selected}])}
function commit(label,refresh=true){
 if(tool==='direct'&&pickedId!=null&&pickedId!==id)pickedId=canPickLayer(cur())?id:null;
 pending=false;compare=false;hist.splice(index+1);hist.push(boardSnapshot(label));dirty=true;
 // Unchanged pixel buffers are shared between revisions.
 let seen=new Set(),pixels=0;
 for(let i=hist.length-1;i>=0;i--){
  for(const b of hist[i].list)for(let l of b.layers)for(const src of [l.src,l.mask])if(src&&!seen.has(src)){seen.add(src);pixels+=src.width*src.height}
  if((pixels>60000000&&i<hist.length-2)||hist.length-i>41){hist.splice(0,i+1);break}
 }
 index=hist.length-1;refresh?render():status();if(index>0)recoveryChanged()
}
function go(n){if(hist[n]){restoreSnapshot(n);recoveryChanged()}}
function insert(l,label){leaveMask();l.groups??=cur().groups;doc.layers.splice(doc.layers.indexOf(cur())+1,0,l);id=l.id;commit(label);$('.row.current')?.scrollIntoView({block:'nearest'})}
function writable(l=cur(),allowAdjustment=false){
 if(l.psdAdjustment&&!allowAdjustment){toast('请在调整面板编辑参数，或选择蒙版绘制');return false}
 if(layerLocked(l)||!layerVisible(l)||doc.psdArtboard?.hidden){toast(layerLocked(l)?'请先解锁图层或图层组':'请先显示图层、图层组或画板');return false}return true}
function tone(c,l){
 const a=l.adj.map((x,i)=>x+(filters[l.filter][i+1]||0));if(!l.levels&&a.every(v=>!v))return c;
 const [b,k,s,w,t]=a,p=ctx(c),im=p.getImageData(0,0,c.width,c.height),d=im.data,
 contrast=1+k*.009,sat=Math.max(0,1+s*.01),offset=128*(1-contrast)+b*1.65;
 for(let i=0;i<d.length;i+=4){
  let r=d[i],g=d[i+1],bl=d[i+2],m=(.2126*r+.7152*g+.0722*bl)*(1-sat)*contrast+offset;
  d[i]=r*sat*contrast+m+w*.62+t*.24;d[i+1]=g*sat*contrast+m-t*.5;d[i+2]=bl*sat*contrast+m-w*.62+t*.24
 }
 if(l.levels){
  const lut=Uint8ClampedArray.from({length:256},(_,i)=>levelChannel(i,l.levels));
  for(let i=0;i<d.length;i+=4){d[i]=lut[d[i]];d[i+1]=lut[d[i+1]];d[i+2]=lut[d[i+2]]}
 }
 p.putImageData(im,0,0);return c
}
let cache=new WeakMap();
function pixels(l){
 if(!l.levels&&l.filter==='none'&&l.adj.every(v=>!v))return l.src;
 let key=l.filter+l.adj.join()+'|'+l.levels,item=cache.get(l.src);
 if(item?.key===key)return item.c;
 let c=tone(scaled(l.src,l.src.width,l.src.height),l);cache.set(l.src,{key,c});return c
}
function paint(g,l,raw=false,mode=l.mode,source=null){
 if(!raw&&!l.visible)return;g.save();
 if(!raw){g.globalAlpha=l.alpha*.01;g.globalCompositeOperation=mode}
 g.translate(l.x+l.w/2,l.y+l.h/2);g.rotate(l.q*Math.PI/2);if(l.flip)g.scale(-1,1);
 let [w,h]=l.q%2?[l.h,l.w]:[l.w,l.h];const src=source||masked(l);
 if(!raw&&hasEffects(l))drawEffects(g,l,src,w,h);
 else g.drawImage(src,-w/2,-h/2,w,h);
 g.restore()
}
function raster(l){let c=cn(doc.w,doc.h);paint(ctx(c),l,true);return c}
function bake(l,c){if(l.mask)l.mask=maskOnCanvas(l,l.mask);Object.assign(l,{src:c,levels:null,x:0,y:0,w:c.width,h:c.height,text:undefined,psdText:undefined,vector:undefined,psdChanged:true,q:0,flip:false,adj:emptyAdj(),filter:'none'})}
function draw(){
 const d=compare?origin:doc;
 if(image.width!==d.w||image.height!==d.h){image.width=d.w;image.height=d.h}
 let g=ctx(image);g.clearRect(0,0,d.w,d.h);
 if(!compare&&editingMask()&&tintMode==='red'&&!cur().psdAdjustment)paint(g,{...cur(),mask:null},true);
 else paintStack(g,d);
 maskPreview(g);layout()
}
function render(){if(maskID!==null&&!editingMask())leaveMask();draw();status();rows();properties();params();refreshBoards()}
function status(){syncWindow();
 $('#name').innerHTML='<span>'+esc(doc.name)+'</span>'+icon('Pencil',13);
 $('#dimensions').innerHTML=icon('Scaling',13)+doc.w+' × '+doc.h+' px';
 $('[data-a=undo]').disabled=index<=0;$('[data-a=redo]').disabled=index===hist.length-1;
 $('[data-a=compare]').classList.toggle('active',compare);$('#original').hidden=!compare
}
function fitZoom(){return Math.min((stage.clientWidth- Math.min(90,stage.clientWidth*.1))/doc.w,(stage.clientHeight-112)/doc.h)}
function fit(){zoom=Math.max(.01,fitZoom());fitted=true;panX=panY=0;layout()}
function scaleTo(v,x=0,y=0){
 v=clamp(v,.000001,Math.max(16,fitZoom()));panX=x+(panX-x)*v/zoom;panY=y+(panY-y)*v/zoom;zoom=v;fitted=false;layout()
}
let ox,oy,scale;
function layout(){
 let w=image.width,h=image.height;scale=compare?Math.min(zoom*doc.w/w,zoom*doc.h/h):zoom;
 ox=round((stage.clientWidth-w*scale)/2+panX);oy=round((stage.clientHeight-h*scale)/2+panY-12);
 Object.assign(board.style,{width:w*scale+'px',height:h*scale+'px',left:ox+'px',top:oy+'px'});
 $('#percent').innerHTML=+(scale*100).toFixed(scale<.001?4:scale<.1?1:0)+'% '+icon('ChevronDown',12);bounds();placeBoards();positionInline();penLayout();if(tab==='info'&&drag)syncInspector()
}
const points=[[0,0],[.5,0],[1,0],[1,.5],[1,1],[.5,1],[0,1],[0,.5]];
box.innerHTML=points.map(([x,y])=>`<em style="left:${x*100}%;top:${y*100}%"></em>`).join('');
let showLayerControls=true,pickedId=null,transformOwner=null;
function endTransform(){
 transformOwner=null;
 $('#params [data-a=endTransform]')?.remove()
}
function target(){
 if(inlineEdit)return null;
 if(tool==='artboard')return {x:0,y:0,w:doc.w,h:doc.h};
 if(tool==='direct'&&pickedId===id&&!cur().vector&&canPickLayer(cur()))return layerFrame(cur());
 if((tool==='shape'||tool==='arrow')&&vectorTarget())return layerFrame(cur());
 return rect||(tool==='move'&&handles&&!cur().psdAdjustment&&layerVisible(cur())&&!layerLocked(cur())&&!doc.psdArtboard?.hidden?selectionFrame():null)
}
function bounds(){
 let l=target();
 const outline=!l&&!inlineEdit&&tool==='move'&&pickedId===id&&!cur().psdAdjustment&&layerVisible(cur())&&!doc.psdArtboard?.hidden;
 if(outline)l=selectionFrame();
 if(!l||compare){box.style.display='none';return}
 if(selectionIds)syncSelectionSize(l);
 box.className=rect?tool:tool==='artboard'?'':outline?'picked outlineOnly':'picked';
 box.classList.toggle('narrow',l.w*zoom<20);
 box.classList.toggle('short',l.h*zoom<20);
 Object.assign(box.style,{display:'block',left:l.x*zoom+'px',top:l.y*zoom+'px',width:l.w*zoom+'px',height:l.h*zoom+'px'})
}
function histogram(){
 const c=$('#hist');if(!c)return;
 const g=ctx(c),t=scaled(image,280,170),d=ctx(t).getImageData(0,0,280,170).data;
 g.clearRect(0,0,c.width,c.height);g.fillStyle='#ffffff10';
 for(let j=1;j<4;j++){g.fillRect(128*j,0,2,180);g.fillRect(0,45*j,512,2)}
 let sets=Array.from({length:3},()=>Array(256).fill(0));
 for(let i=0;i<d.length;i+=4)if(d[i+3])for(let j=0;j<3;j++)sets[j][d[i+j]]++;
 let max=Math.max(1,...sets.flat());g.globalCompositeOperation='screen';
 sets.forEach((a,j)=>{
  g.beginPath();g.moveTo(0,180);a.forEach((n,i)=>g.lineTo(i*2,180-168*Math.pow(n/max,.67)));g.lineTo(512,180);g.closePath();
  g.fillStyle=['#ed5351b0','#36d783b0','#4673f9dc'][j];g.fill()
 });g.globalCompositeOperation='source-over'
}
function properties(){
 const l=cur(),p=$('#properties');$$('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));
 if(tab==='info'){const ls=selectedLayers();if(ls.length>1)multiInspector(p,ls);else layerInspector(p,l);return}
 if(tab==='mask'){maskProperties(p,l);return}
 if(tab==='adjust'){
 if(l.psdAdjustment&&!l.psdChanged)return psdAdjustmentPanel(p,l);
 p.innerHTML='<canvas width="512" height="180" id="hist" title="RGB 直方图"></canvas><div id="adjustments">'+controls.map(([n,colors],i)=>`<div class="control"><label for="v${i}">${n}</label><input type="number" min="-100" max="100" data-adj="${i}" id="v${i}" value="${l.adj[i]}"><input type="range" aria-label="${n}" data-adj="${i}" min="-100" max="100" value="${l.adj[i]}" style="--track:linear-gradient(90deg,${colors})"></div>`).join('')+'</div>';histogram()
 }else if(tab==='filters'){
 p.innerHTML=(smartLayer(l)?'<div class="soFilterEntry">'+btn('smartEffects','SlidersHorizontal','编辑当前实例的智能滤镜','变形与智能滤镜…')+
  '<small>下方调色预设会在导出 PSD 时写入像素。</small></div>':'')+'<div id="filters"></div>';for(const [k,[name]] of Object.entries(filters)){
 const b=document.createElement('button');b.dataset.filter=k;b.className=l.filter===k?'active':'';
 b.append(tone(thumb(l.src,150,115),{adj:l.adj,filter:k}),name);$('#filters').append(b)
 }
 }else{
 p.innerHTML=hist.map(({label},i)=>`<button class="history ${i===index?'current':''}" data-go="${i}">${icon('History',15)}${esc(label)}</button>`).join('');
 p.scrollTop=Math.max(0,index*34-100)
 }
}
function rows(){
 $('#mode').value=cur().mode;$('#opacity').value=cur().alpha;$('#count').textContent=doc.layers.length;
 const list=$('#rows');list.replaceChildren();
 if(doc.psdArtboard){
  const toggle=document.createElement('button');
  toggle.className='artVisibility';
  const hidden=doc.psdArtboard.hidden;
  toggle.title=hidden?'显示画板':'隐藏画板';
  toggle.innerHTML=icon(hidden?'EyeOff':'Eye',16)+icon('Artboard',15)+'<span class="lname">'+esc(doc.title)+'</span>';
  toggle.onclick=()=>{if(busy||drag)return;doc.psdArtboard={...doc.psdArtboard,hidden:!hidden};commit('切换画板可见性')};
  list.append(toggle)
 }
 renderLayerTree(list,layerTree(doc.layers),l=>{
  let b=document.createElement('div');b.className='row'+(l===cur()?' current':'');b.dataset.layer=l.id;b.draggable=!layerLocked(l);
  b.innerHTML=btn('eye',l.visible?'Eye':'EyeOff',l.visible?'隐藏':'显示')+'<div class="thumb"></div><span class="lname" title="双击编辑，拖动排序">'+esc(l.name)+'</span><button class="'+(l.lock?'':'unlocked')+'" data-a="lock" title="'+(l.lock?'解锁':'锁定')+'">'+icon(l.lock?'LockKeyhole':'LockKeyholeOpen',14)+'</button>';
  if(l.text)b.querySelector('.thumb').innerHTML=icon('Type',18);else b.querySelector('.thumb').append(thumb(pixels(l),80,60));maskThumb(l,b);
  if(smartLayer(l))b.querySelector('.picture').title='双击编辑智能对象内容';
  if(l.vector)b.querySelector('.thumb').classList.add('vectorThumb');
  if(l.psdEffects)b.lastElementChild.insertAdjacentHTML('beforebegin',btn('effects','Fx','编辑图层效果'));
  return b
 });selectionStatus()
}
function params(){
 showSwatches();let [i,n]=tools[tool],s=icon(i,18)+'<b>'+n+'工具</b><i></i>';
 if(transformOwner){
  if(tool!=='move'||!handles||cur()!==transformOwner||layerLocked(cur())||!layerVisible(cur())||inlineEdit)endTransform();
  else s+=btn('endTransform','Check','结束自由变换 (Enter)','完成变换')
 }
 const check=(k,label,v)=>`<label><input id="${k}" type="checkbox" ${v?'checked':''}>${label}</label>`;
 const numeric=(k,label,v,max)=>`<label>${label}<input id="${k}" type="number" value="${v}" min="1" max="${max}">${k==='size'?'px':'%'}</label>`;
 if(tool==='artboard')s+=boardParameters();
 if(tool==='move')s+=btn('boardMode','Artboard','画板工具 A','画板')+'<i></i>'+check('auto','自动选择',auto)+
 '<select id="pickMode" aria-label="自动选择范围">'+opts({layer:'图层',group:'组'},pickMode)+'</select>'+
 btn('pickBox','SquareDashed','拖出矩形框选图层，Shift 可追加','框选')+
 check('snapLayers','智能吸附',snapLayers)+check('handles','变换控件',handles)+'<i></i>'+['左对齐','水平居中','右对齐','顶对齐','垂直居中','底对齐'].map((t,i)=>btn('align'+i,'Align'+['Start','Center','End'][i%3]+(i<3?'Vertical':'Horizontal'),t)).join('');
 if(tool==='shape'||tool==='arrow')s+=vectorParams();
 if(tool==='pen'||tool==='direct')s+=penParams();
 if(tool==='brush'||tool==='erase'){
 s+=numeric('size','大小',brush,1500)+numeric('flow','不透明度',flow,100)
 }
 if(editingMask()&&['brush','erase','wand'].includes(tool))s+='<i></i><b class="accent">正在编辑蒙版</b>'+btn('swap','RefreshCcw','交换前景和背景色','交换颜色 X')+btn('maskDone','Check','返回图层','完成');
 if(tool==='crop')s+=btn('apply','Check','应用裁剪','应用裁剪')+btn('deselect','X','取消','取消');
 if(tool==='wand')s+='<label>容差<input id="tolerance" type="number" min="0" max="255" value="'+tolerance+'"></label><select id="wandMode">'+opts({hide:'隐藏相近色',show:'恢复相近色'},wandMode)+'</select> 点击取样 · Option 临时反转';
 if(tool==='select')s+=btn('maskAdd','Mask','选区生成图层蒙版','建立蒙版')+btn('copy','Copy','复制为新图层','复制为图层')+btn('clear','Eraser','清除','清除')+btn('deselect','X','取消选区','取消选区');
 if(tool==='hand'||tool==='zoom')s+=btn('fit','Scan','适合窗口','适合窗口')+btn('actual','','实际大小','100%');
 if(tool==='text')s+=btn('pathType','PenNib','沿钢笔路径或形状排字','沿路径排字…')+'单击文字直接修改，单击空白处添加文字';
 if(tool==='fill')s+='点击填充相连的同色区域';
 if(tool==='pick')s+='点击画布拾取前景色';
 $('#params').innerHTML=s;
 if(tool==='move')$('[data-a=pickBox]').classList.toggle('active',boxPick);
 for(const b of $$('#tools [data-tool]')){
  const active=b.dataset.tool===tool;
  b.classList.toggle('active',active);b.setAttribute('aria-pressed',active)
 }
 cursor()
}
function setTool(k){
 endTransform();boxPick=false;
 if(k!=='move'&&selectionIds){selectionIds=null;rows();properties()}
 if(tool!==k){
  if(penDrawing()&&!penFinish(false))return;
  penCancel()
 }
 if(k==='wand'&&!cur().mask){tab='mask';properties()}
 if(editingMask()&&!['brush','erase','hand','zoom','wand'].includes(k)){leaveMask();rows();properties()}
 if(compare){compare=false;draw();histogram()}
 compare=false;tool=k;rect=k==='crop'?{x:0,y:0,w:doc.w,h:doc.h}:null;
 if(k==='direct')pickedId=canPickLayer(cur())?id:null;
 if(['pen','direct','arrow','shape'].includes(k)){tab='info';properties()}
 $('#coords').textContent='';params();draw();status();refreshBoards()
}
function cursor(h=-1){
 stage.style.cursor=space||tool==='hand'?(drag?'grabbing':'grab'):boxPick&&tool==='move'?'crosshair':h>=0?['nwse','ns','nesw','ew'][h%4]+'-resize':({artboard:'crosshair',move:'move',direct:'default',text:'text',zoom:'zoom-in'}[tool]||'crosshair');
 if(!['brush','erase'].includes(tool))$('#ring').style.display='none'
}
// Hit-test controls in screen space, sample the pixel underneath the pointer,
// and keep the integer grid used by drawing tools separate from both.
function pointerPoint(e){
 const r=stage.getBoundingClientRect();
 return {x:(e.clientX-r.left-ox)/scale,y:(e.clientY-r.top-oy)/scale}
}
function gridPoint(p,snap=round){return {x:snap(p.x),y:snap(p.y)}}
function pt(e){return gridPoint(pointerPoint(e))}
function inside(p,l){return l&&p.x>=l.x&&p.x<l.x+l.w&&p.y>=l.y&&p.y<l.y+l.h}
function selectOnCanvas(l,ls=[l]){
 endTransform();selectionIds=ls.length>1?new Set(ls.map(t=>t.id)):null;
 id=l.id;pickedId=id;handles=showLayerControls;
 if(l.vector)tab='info';
 revealLayer(l);for(const t of ls)for(const f of t.groups||[])revealedFolders.add(f);
 rows();properties();bounds();
 if(tool==='direct')penRefresh();
 const control=$('#handles');if(control)control.checked=handles;
 $('.row.current')?.scrollIntoView({block:'nearest'});
}
function handle(p){
 const l=target();if(!l)return -1;
 const layerBox=!rect&&tool!=='artboard';
 const narrow=layerBox&&l.w*zoom<20,short=layerBox&&l.h*zoom<20;
 // On small layers the corners are drawn 4 CSS px outside the short
 // dimension. An interior press always belongs to the layer, even at 1 px.
 if((narrow||short)&&inside(p,l))return -1;
 let near=-1,distance=layerBox&&inside(p,l)?5:8;
 points.forEach(([x,y],i)=>{
  if((narrow||short)&&(x===.5||y===.5))return;
  const dx=(p.x-l.x-l.w*x)*zoom-(narrow?(2*x-1)*4:0);
  const dy=(p.y-l.y-l.h*y)*zoom-(short?(2*y-1)*4:0);
  const d=Math.hypot(dx,dy);
  if(d<distance){near=i;distance=d}
 });
 return near
}
function constrain(p){return {x:clamp(p.x,0,doc.w),y:clamp(p.y,0,doc.h)}}
function area(a,b){return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(b.x-a.x),h:Math.abs(b.y-a.y)}}
function stroke(g,a,p,first=false){
 g.save();g.lineCap='round';g.lineJoin='round';g.strokeStyle=g.fillStyle=drag?.kind==='mask'?'#ffffff':fore;g.lineWidth=brush;
 g.beginPath();if(first){g.arc(a.x,a.y,brush/2,0,Math.PI*2);g.fill()}else{g.moveTo(a.x,a.y);g.lineTo(p.x,p.y);g.stroke()}
 g.restore()
}
function flood(c,p){
 const g=ctx(c),im=g.getImageData(0,0,c.width,c.height),v=new Uint32Array(im.data.buffer),w=c.width;
 const sw=cn(1,1),s=ctx(sw);s.fillStyle=fore;s.fillRect(0,0,1,1);
 const to=new Uint32Array(s.getImageData(0,0,1,1).data.buffer)[0],start=p.y*w+p.x,from=v[start];if(from===to)return;
 let q=new Int32Array(v.length),n=0;
 function put(i){if(v[i]===from){v[i]=to;q[n++]=i}}
 put(start);while(n){let i=q[--n];if(i%w)put(i-1);if(i%w<w-1)put(i+1);put(i-w);put(i+w)}
 g.putImageData(im,0,0)
}
function dab(p,first){
 const d=drag,l=cur(),g=ctx(l.src),pen=ctx(d.ink);
 stroke(pen,d.last,p,first);d.last=p;
 g.clearRect(0,0,doc.w,doc.h);g.drawImage(d.base,0,0);g.save();g.globalAlpha=flow/100;
 if(tool==='erase')g.globalCompositeOperation='destination-out';g.drawImage(d.ink,0,0);g.restore();draw()
}
stage.onpointerdown=e=>{
 if(busy||inlineEdit||e.target.closest('button,#zooms,#inlineText')||drag||e.button>1)return;
 e.preventDefault();stage.setPointerCapture(e.pointerId);
 if(document.activeElement.matches('input,select,textarea'))document.activeElement.blur();
 if(penDrawing()&&!space&&!e.button&&overBoard(e)&&overBoard(e)!==doc&&!penFinish(false))return;
 // A click on a neighbouring board has to pick its layer in this same
 // gesture. Recompute the point and drag snapshot in the new local space.
 if(!compare&&!space&&e.button===0&&!penDrawing()&&['move','text','shape','arrow','pen','direct'].includes(tool)&&!e.target.closest('.boardCap')){
  const b=overBoard(e);
  if(b&&b!==doc){
   const activeTool=tool;activateBoard(b,false,false);
   if(activeTool==='move'&&!boxPick&&!auto&&!e.metaKey&&!e.ctrlKey&&!e.altKey)return;
   if(activeTool!=='move')setTool(activeTool);
   // A neighbouring board's previous selection had no visible handles.
   if(activeTool==='direct')pickedId=null
  }
 }
 const point=pointerPoint(e),p=gridPoint(point),pixel=gridPoint(point,Math.floor),h=handle(point);
 let d={p,last:p,startX:e.clientX,startY:e.clientY,panX,panY,pointer:e.pointerId,old:rect&&{...rect},before:clone(doc),oldId:id,oldSelection:selectionIds,oldPick:pickedId,oldHandles:handles};
 if(space||tool==='hand'||e.button===1){drag={...d,kind:'pan'};cursor();return}
 if(compare){action('compare');return}
 if(boardDown(e,d,h))return;
 if(tool==='pen')return penDown(e,p,d);
 if(tool==='direct')return penDown(e,point,d,h);
 if(tool==='shape'||tool==='arrow'){
  // The handles and geometry shown while drawing must remain operable.
  if(h>=0){drag={...d,kind:'resize',h,old:{...cur()},frame:layerFrame(cur())};return}
  if(vectorTarget()&&inside(pixel,cur())&&(e.metaKey||hitLayers(pixel).includes(cur()))){
   drag={...d,kind:'move',old:{...cur()}};return
  }
  return vectorDown(e,p,d)
 }
 if(tool==='zoom'){scaleTo(zoom*(e.altKey?.8:1.25),panX+(p.x-doc.w/2)*zoom,panY+(p.y-doc.h/2)*zoom);return}
 if(['select','crop'].includes(tool)){
 d.p=constrain(p);d.kind=h>=0?'resize':inside(p,rect)&&(rect.w<doc.w||rect.h<doc.h)?'shift':'select';d.h=h;
 if(d.kind==='select')rect=area(d.p,d.p);drag=d;bounds();return
 }
 if(tool==='move')return moveToolDown(e,point,pixel,h,d);
 if(tool==='text'){
  if(inside(pixel,{x:0,y:0,w:doc.w,h:doc.h}))startInline(hit(pixel,{textOnly:true}),pixel);
  return
 }
 if(p.x<0||p.y<0||p.x>=doc.w||p.y>=doc.h)return;
 if(tool==='pick'){const a=ctx(image).getImageData(p.x,p.y,1,1).data;fore='#'+[...a.slice(0,3)].map(n=>n.toString(16).padStart(2,'0')).join('');$('#fore').value=fore;toast('前景色 '+fore.toUpperCase());return}
 let l=cur();
 if(tool==='wand')return wand(l,p,(wandMode==='show')!==e.altKey);
 if(editingMask()&&['brush','erase'].includes(tool))return beginMaskPaint(l,d,p);
 if(smartLayer(l))return toast('双击智能对象编辑内容，或先在图层菜单中栅格化');
 if((l.text||l.vector)&&tool==='erase'){toast('请使用图层蒙版隐藏文字或矢量图层的局部');return}
 if(l.text||l.vector||(tool==='brush'&&l.lock)){
  l=layer(cn(doc.w,doc.h),tools[tool][1]+'图层',0,0,{groups:layerVisible(l)&&!layerLocked(l)?l.groups:undefined});doc.layers.splice(doc.layers.indexOf(cur())+1,0,l);id=l.id
 }
 if(!writable())return;
 const base=raster({...l,mask:null});bake(l,cn(doc.w,doc.h));
 if(tool==='fill'){flood(base,p);l.src=base;commit('油漆桶填充');return}
 drag={...d,kind:'paint',base,ink:cn(doc.w,doc.h)};dab(p,true)
};
stage.onpointermove=e=>{
 if(inlineEdit)return;
 const point=pointerPoint(e),p=gridPoint(point),d=drag;$('#coords').textContent='X  '+p.x+'    Y  '+p.y;
 if(['brush','erase'].includes(tool)&&!space){
 const r=stage.getBoundingClientRect(),n=Math.max(2,brush*zoom)+'px';
 Object.assign($('#ring').style,{display:e.target===stage?'block':'none',width:n,height:n,left:e.clientX-r.left+'px',top:e.clientY-r.top+'px'})
 }
 if(d&&e.pointerId!==d.pointer)return;
 if((tool==='pen'||tool==='direct')&&(!d||d.kind.startsWith('pen'))&&!space)return penMotion(e,tool==='direct'?point:p,d);
 if(!d){
  const other=boards.length>1&&tool!=='artboard'&&overBoard(e);
  cursor(other&&other!==doc||tool==='move'&&e.altKey?-1:handle(point));return
 }
 if(d.kind==='layerBox')return layerBoxMotion(d,p);
 if(d.kind.startsWith('vector'))return vectorMotion(e,p,d);
 if(d.kind.startsWith('board'))return boardMotion(e,d);
 if(d.kind==='pan'){panX=d.panX+e.clientX-d.startX;panY=d.panY+e.clientY-d.startY;fitted=false;layout();return}
 const transformLayer=d.kind==='move'||(d.kind==='resize'&&!rect);
 const dx=transformLayer?round((e.clientX-d.startX)/zoom):p.x-d.p.x;
 const dy=transformLayer?round((e.clientY-d.startY)/zoom):p.y-d.p.y,l=cur(),a=d.old;
 if(!d.changed&&transformLayer&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<2)return;
 if(!dx&&!dy&&!d.changed)return;d.changed=true;
 if(d.kind==='mask'){maskStroke(p);return}
 if(d.kind==='paint'){dab(p);return}
 if(d.kind==='select')rect=area(d.p,constrain(p));
 if(d.kind==='shift'){rect.x=clamp(a.x+dx,0,doc.w-a.w);rect.y=clamp(a.y+dy,0,doc.h-a.h)}
 if(d.kind==='move'){if(d.members)moveSelection(d,dx,dy,e.altKey);else{l.x=a.x+dx;l.y=a.y+dy}}
 if(d.kind==='resize'){
 const [u,v]=points[d.h],a=rect?d.old:d.frame;
 let w=clamp(a.w+(2*u-1)*dx,1,24000),h=clamp(a.h+(2*v-1)*dy,1,24000);
 if(!rect&&!e.shiftKey&&u!==.5&&v!==.5){let s=Math.max(w/a.w,h/a.h);w=Math.max(1,round(a.w*s));h=Math.max(1,round(a.h*s))}
 if(rect){w=Math.min(w,u===0?a.x+a.w:doc.w-a.x);h=Math.min(h,v===0?a.y+a.h:doc.h-a.y)}
 const frame={w,h,x:a.x+(u===0?a.w-w:0),y:a.y+(v===0?a.h-h:0)};
 if(rect)Object.assign(rect,frame);else if(d.members)applySelectionFrame(d,frame);else fitLayerFrame(l,d.old,a,frame)
 }
 if(rect)bounds();else draw()
};
stage.onpointerleave=()=>{$('#coords').textContent='';$('#ring').style.display='none'};
function endDrag(cancel=false){
 const d=drag;if(!d)return;drag=null;cursor();
 if(d.kind==='layerBox')return layerBoxEnd(d,cancel);
 if(d.snapCandidates)clearGuides();
 if(d.kind.startsWith('vector'))return vectorUp(d,cancel);
 if(d.kind.startsWith('pen'))return penUp(d,cancel);
 if(d.kind.startsWith('board'))return boardUp(d,cancel);
 if(cancel){Object.assign(doc,d.before);id=d.oldId;if(d.members){selectionIds=d.oldSelection;pickedId=d.oldPick;handles=d.oldHandles}rect=['select','crop'].includes(tool)?d.old:null;panX=d.panX;panY=d.panY;render();return}
 if(d.kind==='pan')return;
 if(rect){if(rect.w<1||rect.h<1){rect=d.old;bounds()}return}
 if(d.kind==='mask'){commit('绘制蒙版');return}
 if(!d.changed&&d.pickOnRelease){const {unit,l}=d.pickOnRelease;pickMembers(unit,l);return}
 if(d.changed&&d.kind==='move'&&d.members?.every(({l,old})=>l.x===old.x&&l.y===old.y)){
  for(const {l,old} of d.members)l.groups=old.groups;render();return
 }
 if(d.changed&&d.kind==='resize')for(const l of selectedLayers())if(l.vector)resizeVector(l);
 if(d.changed&&d.members?.length>1)return commit(d.kind==='resize'?'变换多个图层':'移动多个图层');
 if(d.kind==='paint'||d.changed)commit(d.kind==='resize'?'变换图层':d.kind==='move'?'移动图层':tools[tool][1]+'操作')
}
stage.onpointerup=e=>{if(e.pointerId===drag?.pointer)endDrag()};
stage.onpointercancel=()=>endDrag(true);
stage.onwheel=e=>{
 e.preventDefault();if(drag)return;
 const r=stage.getBoundingClientRect();
 scaleTo(zoom*Math.exp(-clamp(e.deltaY,-100,100)*.0025),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2+12)
};
function dialog(title,html,fn,ok='确定'){
 $('#caption').textContent=title;$('#fields').innerHTML=html;$('#submit').textContent=ok;
 $('#actions [data-a=cancel]').hidden=!fn;
 $('#form').onsubmit=e=>{e.preventDefault();try{if(fn?.(Object.fromEntries(new FormData(e.target)))!==false)modal.close()}catch(err){alert(err.message)}};
 modal.showModal();let el=$('#fields input,#fields textarea');if(el){el.focus();if(el.type==='text'||el.tagName==='TEXTAREA')el.select()}
}
function input(label,k,value,type='text',attrs=''){return `<label>${label}<input required name="${k}" type="${type}" value="${esc(value)}" ${attrs}></label>`}
function select(label,k,options,v){return `<label>${label}<select name="${k}">${opts(options,v)}</select></label>`}
function editText(l,p){
 if(l&&!writable(l))return;
 const t=l?.text||{value:'输入文字',size:Math.max(12,round(doc.w/18)),bold:true,font:'Arial',spacing:0,color:fore};
 dialog(l?'编辑文字':'添加文字',`<textarea required name="value" maxlength="1000">${esc(t.value)}</textarea>`+
 psdFontNote(l)+
 select('字体','font',psdTextFonts(l),t.font)+input('字号 (px)','size',t.size,'number','min="1" max="3000" step="any"')+input('字距 (px)','spacing',t.spacing,'number','min="-500" max="500" step="any"')+input('颜色','color',t.color,'color')+'<label>加粗<input type="checkbox" name="bold" '+(t.bold?'checked':'')+'></label>',v=>{
 if(!v.value.trim())throw Error('请输入文字');
 const nextText={...v,size:+v.size,spacing:+v.spacing,bold:!!v.bold};
 if(l?.psdText&&psdTextUnchanged(l.text,nextText))return;

 if(l){
 Object.assign(l,reshapeText(l,nextText));id=l.id;commit('编辑文字')
 }else{
 const newL=textLayer(nextText,p?.x||0,p?.y||0);
 newL.x=clamp(newL.x,0,Math.max(0,doc.w-newL.w));newL.y=clamp(newL.y,0,Math.max(0,doc.h-newL.h));insert(newL,'添加文字')
 }setTool('move')
 })
}
function dimensions(create){
 dialog(create?'新建画布':'图像大小',(create?input('项目名称','name','未命名','text','maxlength="80"'):'')+input('宽度 (px)','w',create?1920:doc.w,'number','min="1" max="12000"')+input('高度 (px)','h',create?1080:doc.h,'number','min="1" max="12000"')+(create?select('背景','bg',{white:'白色',none:'透明',black:'黑色'},'white'):'<label>锁定宽高比<input type="checkbox" id="ratio" checked></label>'),v=>{
 let w=+v.w,h=+v.h;if(!validSize(w,h))throw Error('请选择不超过 2400 万像素的画布');
 if(create){let c=cn(w,h),g=ctx(c);if(v.bg!=='none'){g.fillStyle=v.bg;g.fillRect(0,0,w,h)}newDocument(()=>start({name:v.name,w,h,layers:[layer(c,'背景')]}));return}
 for(let l of doc.layers){l.x=round(l.x*w/doc.w);l.y=round(l.y*h/doc.h);l.w=Math.max(1,round(l.w*w/doc.w));l.h=Math.max(1,round(l.h*h/doc.h));if(l.vector)resizeVector(l)}
 doc.w=w;doc.h=h;rect=null;commit('修改图像大小');fit();setTool('move')
 });
 if(!create)for(const k of ['w','h'])$('#fields [name='+k+']').oninput=e=>{const other=k==='w'?'h':'w';if($('#ratio').checked)$('#fields [name='+other+']').value=Math.max(1,round(e.target.value*doc[other]/doc[k]))}
}
function transform(k){
 let {w,h}=doc;
 for(let l of doc.layers){
 let a={...l};
 if(k==='left'||k==='right'){
 l.w=a.h;l.h=a.w;l.q=(l.q+(k==='left'?3:1))%4;
 l.x=k==='left'?a.y:h-a.y-a.h;l.y=k==='left'?w-a.x-a.w:a.x
 }else{l.flip=!l.flip;l.q=((k==='flip'?4:6)-a.q)%4;if(k==='flip')l.x=w-a.x-a.w;else l.y=h-a.y-a.h}
 }
 if(k==='left'||k==='right'){doc.w=h;doc.h=w}rect=null;commit('旋转 / 翻转图像');fit();setTool('move')
}
function exportImage(boardOnly=null){
 const target=boardOnly||doc;
 const multi=boards.length>1||target.psdArtboard,workspace=multi&&!boardOnly;
 const single=boardOnly?boardFileName(target):activeTitle();
 const formats={png:'PNG · 支持透明',jpeg:'JPG · 白色背景',webp:'WebP',
   ...(workspace?{workspace:'PSD · 全部画板保存在一个文件'}:{}),psd:workspace?'PSD · 仅当前画板':'PSD · 保留图层和蒙版'};
 dialog(boardOnly||multi?'导出画板':'导出图片',input('文件名','name',single)+select('格式','format',formats,'png')+
   input('质量 (%)','quality',93,'number','min="1" max="100"')+'<p id="outputNote"></p>',v=>{
   if(boardOnly)v.name=boardArchive.safeName(v.name,single);
   if(v.format==='workspace'||v.format==='psd'){writePSD(v.name,v.format==='workspace',target);return}
   exportBoardPixels(target,v)
 },'导出');
 const f=$('#fields select'),name=$('#fields [name=name]'),quality=$('#fields [name=quality]');
 let suggested=single;
 (f.onchange=()=>{
  const all=f.value==='workspace';
  quality.parentElement.hidden=quality.disabled=!['jpeg','webp'].includes(f.value);
  const nextName=all?target.name:single;
  if(name.value===suggested)name.value=nextName;
  suggested=nextName;
  $('#outputNote').textContent=all?'保留整个工作区的画板位置、图层组、常规横排文字和蒙版。':
    target.w+' × '+target.h+' px · '+(f.value==='psd'?'保留画板的组、常规横排文字和蒙版':'合并画板的可见图层')
 })()
}
async function decode(url){
 let img=new Image();img.src=url;await img.decode();
 if(!validSize(img.naturalWidth,img.naturalHeight))throw Error('图片尺寸超限，最长边 12000 px，最多 2400 万像素');
 return scaled(img,img.naturalWidth,img.naturalHeight)
}
async function loadFile(file,place,batch){
 if(file.size>128*1024*1024)throw Error('文件超过 128 MB');
 if(/\.psd$/i.test(file.name))return readPSD(file,place,batch);
 if(/\.gy$/i.test(file.name)){
  progress('正在读取分层项目…');
  return restore(file,install=>newDocument(install,file.name))
 }
 if(!/^image\/(png|jpeg|webp|avif|gif|bmp|heic|heif)$/i.test(file.type)&&!/\.(png|jpe?g|webp|avif|gif|bmp|heic|heif)$/i.test(file.name))
  throw Error('请打开 PNG、JPG、WebP、GIF、AVIF 图片、PSD 或 .gy 项目');
 progress('正在读取图片…');const url=URL.createObjectURL(file);let c;try{c=await decode(url)}finally{URL.revokeObjectURL(url)}
 let name=file.name.replace(/\.[^.]+$/,'')||'图片',l=layer(c,name);
 if(!place)newDocument(()=>start({name,w:l.w,h:l.h,layers:[l]}),file.name);
 else{const s=Math.min(1,doc.w/l.w,doc.h/l.h);l.w=Math.max(1,round(l.w*s));l.h=Math.max(1,round(l.h*s));l.x=round((doc.w-l.w)/2);l.y=round((doc.h-l.h)/2);insert(l,'导入图片');setTool('move');handles=true;params();bounds()}
}
async function openFiles(files,place=false,batch=files.length>1){
 if(!files.length||!canChangeDocument())return false;
 const errors=[];
 openingFiles=true;
 try{
  for(const file of files){
   try{await loadFile(file,place,batch)}
   catch(e){errors.push(file.name+' · '+(e.message||e))}
   finally{progress()}
  }
  if(errors.length)alert('打开失败\n'+errors.join('\n'));
  return true
 }finally{openingFiles=false}
}
function popup(items,el){
 closePopup();
 menu.innerHTML=items.map(([k,t,shortcut])=>k?`<button data-a="${k}">${t}<kbd>${shortcut||''}</kbd></button>`:'<hr>').join('');
 let r=(el.isConnected?el:$('[data-a=menu]')).getBoundingClientRect();menu.hidden=false;
 menu.style.left=clamp(r.left,6,innerWidth-menu.offsetWidth-6)+'px';menu.style.top=(r.bottom+menu.offsetHeight>innerHeight?Math.max(6,r.top-menu.offsetHeight-4):r.bottom+4)+'px'
}
function action(k,el,event){
 if(layerMenuShortcut(k))return;
 closePopup();if(k==='cancel'){modal.close();return}
 if(drag||busy||closingDocuments||openingFiles)return;
 if(k.startsWith('document-'))return switchDocument(Number(k.slice(9)));
 if(k==='closeDocument')return closeDocument();
 if(k==='previousDocument'||k==='nextDocument')return cycleDocument(k==='previousDocument'?-1:1);
 if(['copy','duplicate','boardCopyLayer','add','smartIndependent'].includes(k)&&!roomForLayers(1))
  return toast('项目最多保存 500 个图层，请先合并部分图层');
 if(k==='groupLayers'||k==='ungroupLayers'){
  if(tool!=='move')setTool('move');
  if(tool==='move')groupSelection(k==='ungroupLayers');return
 }
 if(k.startsWith('arrangeSet'))return arrangeSelection(+k.slice(-1));
 if(k==='pickBox'){boxPick=!boxPick;endTransform();params();return}
 if(k==='pickSingle'){selectOnCanvas(cur());return}
 if(k.startsWith('pickLayer-')){
  const l=doc.layers.find(l=>l.id===+k.slice(10));
  if(l){if(tool!=='direct')setTool('move');selectOnCanvas(l)}
  return
 }
 if(selectionIds&&['copy','duplicate','delete','fxPaste','fxClear'].includes(k)){
  if(!runLayerBatch(k==='copy'?'duplicate':k,selectedLayers()))toast('请检查剪贴关系、可用图层数量或图层样式');
  return
 }
 if(selectionIds&&['newAdjustment','pathType','merge','clipLayer','up','down','edit','clear','effects','fxCopy','maskAdd','maskHide','maskApply','maskDelete','cutout','boardCopyLayer'].includes(k))
  return toast('请先单击图层，恢复单选后再操作');
 if(k.startsWith('choose-'))return chooseDrawingTool(k);
 if(k.startsWith('pen'))return penAction(k);
 if(k.startsWith('vector'))return vectorAction(k);
 if(k==='newAdjustment'){
  if(penDrawing()&&!penFinish(false))return;
  if(!roomForLayers(1))return toast('已达到图层数量上限');
  return newPsdAdjustment()
 }
 if(k==='pathType')return startPathType();
 if(k==='recovery')return showRecovery();
 if(k==='psdCheck')return showPsdCheck(boards);
 if(k.startsWith('smart')){
  if(selectionIds&&!['smartApply','smartApplyAll','smartCancel'].includes(k)&&!k.startsWith('smartBack-'))return toast('请先选中单个图层');
  return smartAction(k)
 }
 if(penCommand(k))return;
 if(penDrawing()&&k!=='boardSample'&&(k.startsWith('board')||k==='effects')&&!penFinish(false))return;
 if(k==='effects'||k.startsWith('fx')||k.startsWith('inspect'))return inspectorAction(k);
 if(k.startsWith('board'))return boardAction(k,el);
 if(k.startsWith('mask')||k.startsWith('view-'))return maskAction(k,event);
 let l=cur(),ls=doc.layers,j=ls.indexOf(l);
 if(['delete','merge','duplicate'].includes(k)){
  const deps=clippingDependents(l);
  if(deps==='layer'||(deps==='folder'&&k==='delete'))
   return toast('请先释放上方的剪贴蒙版，或一起选中基底和剪贴层')
 }
 if(k.startsWith('nav'))return popup(menus[k.slice(3)],el);
 if(k==='menu')return popup(Object.keys(menus).map(n=>['nav'+n,n,'›']),el);
 if(k.startsWith('align')&&writable()){
 const z=+k.slice(-1),f=selectionFrame();
 nudgeSelection(z<3?round((doc.w-f.w)*z/2-f.x):0,z>=3?round((doc.h-f.h)*(z-3)/2-f.y):0,'对齐图层');return
 }
 if(k.startsWith('scale'))return scaleTo(+k.slice(5));
 switch(k){
 case 'psd':writePSD(doc.name,boards.length>1||!!doc.psdArtboard);break;
 case 'levels':levelsDialog();break;
 case 'cutout':cutout();break;
 case 'subjectPNG':exportSubject();break;
 case 'fitSubject':fitSubject();break;
 case 'wand':setTool('wand');break;
 case 'new':dimensions(true);break;
 case 'open':case 'place':{
  const place=k==='place';
  if(host)return openDesktop(place);
  const input=$('#file');
  input.value='';input.dataset.place=place?'yes':'';
  input.dataset.formats??=input.accept;
  input.accept=place?input.dataset.formats.replace(',.gy',''):input.dataset.formats;
  input.click();break
 }
 case 'sample':newDocument(()=>start(sampleDoc(sample)));break;
 case 'save':save();break;
 case 'export':exportImage();break;
 case 'rename':dialog('重命名项目',input('名称','name',doc.name,'text','maxlength="80"'),v=>{boards.forEach(b=>b.name=v.name);commit('重命名项目')});break;
 case 'undo':go(index-1);break;
 case 'redo':go(index+1);break;
 case 'add':insert(layer(cn(doc.w,doc.h),'图层 '+ls.length),'新建图层');break;
 case 'duplicate':insert({...l,id:++uid,adj:[...l.adj],name:l.name+' 副本',lock:false},'复制图层');break;
 case 'delete':if(layerLocked(l))return toast('请先解锁图层或图层组');if(!remainingContent(l))return toast('至少保留一个内容图层');ls.splice(j,1);id=ls[Math.max(0,j-1)].id;commit('删除图层');break;
 case 'clipLayer':toggleClipping(l);break;
 case 'up':case 'down':{
 let dst=j+(k==='up'?1:-1);if(!ls[dst])return toast('已经到达边界');moveLayerRow(j,dst);break}
 case 'merge':{
 let below=ls[j-1];if(!below)return toast('没有下方图层');if(!writable()||!writable(below))return;
 const merged=mergePair(below,l);if(!merged)return;
 ls.splice(j-1,2,merged);id=merged.id;commit('向下合并');break}
 case 'edit':if(l.text)editText(l);
 else if(l.vector)vectorEdit(l);
 else if(psdShapeColor(l)){
  if(writable())dialog('编辑形状',input('名称','name',l.name)+input('填充颜色','color',psdShapeColor(l),'color'),v=>{
   if(v.color!==psdShapeColor(l))psdSetShapeColor(l,v.color);
   l.name=v.name;commit('编辑形状')
  })
 }
 else dialog('重命名图层',input('名称','name',l.name,'text','maxlength="80"'),v=>{l.name=v.name;commit('重命名图层')});break;
 case 'transform':
  if(!writable(l))return;
  setTool('move');if(tool!=='move')return;
  selectOnCanvas(cur(),selectedLayers());handles=true;transformOwner=cur();params();bounds();break;
 case 'endTransform':endTransform();break;
 case 'eye':l.visible=!l.visible;commit('切换图层可见性');break;
 case 'lock':l.lock=!l.lock;commit(l.lock?'锁定图层':'解锁图层');break;
 case 'crop':setTool('crop');break;
 case 'apply':if(rect&&tool==='crop'){for(let a of ls){a.x-=rect.x;a.y-=rect.y}doc.w=rect.w;doc.h=rect.h;rect=null;commit('裁剪');fit();setTool('move')}break;
 case 'selectAll':setTool('select');rect={x:0,y:0,w:doc.w,h:doc.h};bounds();break;
 case 'deselect':selectionIds=null;handles=false;pickedId=null;setTool('move');rows();properties();break;
 case 'copy':{
 if(!rect)return action('duplicate');let c=cn(rect.w,rect.h);ctx(c).drawImage(raster(l),-rect.x,-rect.y);insert(layer(c,l.name+' 选区',rect.x,rect.y),'复制选区');setTool('move');break}
 case 'clear':if(smartLayer(l))return toast('请用蒙版隐藏内容，或先栅格化智能对象');if(writable()&& (rect||confirm('清除当前图层所有像素？'))){let c=raster({...l,mask:null}),r=rect||{x:0,y:0,w:doc.w,h:doc.h};ctx(c).clearRect(r.x,r.y,r.w,r.h);bake(l,c);commit('清除像素')}break;
 case 'resize':dimensions(false);break;
 case 'left':case 'right':case 'flip':case 'flipY':transform(k);break;
 case 'reset':if(tab==='mask')return maskAction('maskReset');if(l.psdAdjustment)return resetPsdAdjustment(l);if(writable()){l.levels=null;l.adj=emptyAdj();l.filter='none';commit('重置色彩')}break;
 case 'compare':compare=!compare;draw();status();histogram();break;
 case 'fit':fit();break;
 case 'actual':scaleTo(1);break;
 case 'in':scaleTo(zoom*1.25);break;
 case 'out':scaleTo(zoom*.8);break;
 case 'zoomMenu':popup([['boardFit','显示全部画板'],['fit','适合窗口'],...[.25,.5,.75,1,1.5,2,4].map(v=>['scale'+v,v*100+'%'])],el);break;
 case 'fullscreen':if(host)return callMac('fullscreen');if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen?.().catch(()=>toast('当前浏览器不支持全屏'));break;
 case 'panel':$('#side').classList.toggle('show');break;
 case 'swap':if(editingMask()){[maskColor,maskBack]=[maskBack,maskColor];params();break}[fore,back]=[back,fore];$('#fore').value=fore;$('#back').value=back;break;
 case 'help':dialog('快捷键与操作说明','<p>⌘O 可多选文件，每个文件独立打开。⇧⌘[ 和 ⇧⌘] 切换文档，⌘W 关闭当前文档。拖入多份文件可分别打开，单张图片拖到画布会作为图层，拖到标签栏会单独打开。</p><p>按 A 进入画板工具，拖动空白处新建画板，拖动画板或其名称可移动。按住 Option 暂停吸附。双击画板编辑内容。⇧⌘0 查看全部画板。</p><p>拖入或粘贴图片可新增图层。打开 PSD 可保留原生画板、图层组和横排文字。V 单击选择图层，拖动移动，按住 Option 单击可轮选重叠图层。Shift 点选可加减图层，点击「框选」拖动选择多个图层。选择「组」可整组移动，勾选「智能吸附」可沿图层边缘、中心及相等间距对齐。双击文字直接修改，⌘Enter 完成，Esc 取消。变换时拖角点等比缩放，按 Shift 自由缩放。</p><p>U 画形状，L 画箭头。P 单击加锚点，拖出曲线，点击起点闭合，回车完成。D 调整锚点和方向手柄。点击图层区的 ƒx 编辑图层效果。</p><p>双击智能对象缩略图可逐层编辑，⌘S 返回上一层，点顶部路径可应用到指定层。右键选择「变形与智能滤镜」调整网格和滤镜。图层菜单支持新建调整层和沿路径排字。文件菜单中可检查 PSD 兼容性，或管理自动保存与恢复副本。</p><p>画笔、橡皮擦及填充会把当前图片层转换为画布内的像素。保存 .gy 项目可保留图层。⇧⌘P 将所有画板一起导出为 PSD，⇧⌘S 可单独导出当前画板。</p>'+[['建立组 / 解组 / 剪贴蒙版','⌘G / ⇧⌘G / ⌥⌘G'],['魔棒 / 反相蒙版 / 色阶','W / ⌘I / ⌘L'],['移动 / 裁剪 / 选框','V / C / M'],['画笔 / 橡皮擦 / 吸管','B / E / I'],['文字 / 形状 / 箭头','T / U / L'],['钢笔 / 直接选择','P / D'],['平移 / 缩放','空格拖动 / 滚轮'],['应用裁剪 / 取消','Enter / Esc'],['撤销 / 重做','⌘Z / ⇧⌘Z'],['保存项目 / 导出','⌘S / ⇧⌘S']].map(([s,k])=>'<label>'+s+'<kbd>'+k+'</kbd></label>').join('')+'<small>Windows 使用 Ctrl 代替 ⌘</small>',null,'知道了');break
 }
}
let sample;
function init(){
 $$('[data-i]').forEach(b=>b.insertAdjacentHTML('afterbegin',icon(b.dataset.i, b.closest('footer')?15:17)));
 $('nav').innerHTML=Object.keys(menus).map(n=>btn('nav'+n,'',n,n)).join('');
 $('#tools').innerHTML=Object.entries(tools).map(([k,[i,n,key]])=>(['brush','pen','hand'].includes(k)?'<i></i>':'')+`<button data-tool="${k}" title="${n}工具 (${key})" aria-label="${n}工具">${icon(i,20)}</button>`).join('')+'<i></i><div id="colors"><input type="color" id="back" title="背景色" value="'+back+'"><input type="color" id="fore" title="前景色" value="'+fore+'"><button title="交换前景色与背景色 (X)" data-a="swap">'+icon('RefreshCcw',11)+'</button></div>';
 $('#mode').innerHTML=opts(modes,'source-over');start(sampleDoc(sample));
 setupDocumentTabs();boardEvents();installToolGroups();installLayerContext();new ResizeObserver(()=>fitted==='all'?fitBoards():fitted?fit():layout()).observe(stage);desktopReady()
}
document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))closePopup()});
document.onclick=e=>{
 if(drag)return;
 let b=e.target.closest('button'),r=e.target.closest('.row');
 if(r){
 if(busy)return;
 endTransform();
 if(penDrawing()&&!penFinish(false))return;
 if(tool==='artboard'&&!b)setTool('move');
 if(!b&&tool==='move'&&e.shiftKey){
  pickMembers([doc.layers.find(t=>t.id===+r.dataset.layer)],null,true);return
 }
 if(selectionIds){selectionIds=null;selectionStatus();properties()}
 let old=id;id=+r.dataset.layer;
 if(tool==='direct'&&!b){
  pickedId=canPickLayer(cur())?id:null;
  penState.anchor=null;bounds();penRefresh()
 }else if(old!==id&&['shape','arrow','direct','pen'].includes(tool))params();
 // Keep the thumbnail under the pointer between the two clicks of a double click.
 if((cur().vector||smartLayer(cur()))&&!editingMask()&&tab==='adjust'&&!e.target.closest('.picture')){tab='info';properties()}
 if(b?.dataset.a==='effects'&&id!==old){leaveMask();render()}
 if(!b&&tool==='move'){
  pickedId=id;handles=showLayerControls;$('#handles').checked=handles;bounds()
 }
 if((maskID!==null||tab==='mask')&&(!b||id!==old)&&b?.dataset.a!=='maskEdit'){leaveMask();render();if(!b)return}
 if(!b&&old!==id){compare=false;draw();status();properties();$('#mode').value=cur().mode;$('#opacity').value=cur().alpha;$$('.row').forEach(n=>n.classList.toggle('current',n===r))}if(!b)return}
 if(!b)return;
 const {a,tool:t,tab:s,filter:f,go:n}=b.dataset;
 if(a)action(a,b,e);else if(t)setTool(t);else if(s){
 if(selectionIds&&s!=='info'&&s!=='history')selectOnCanvas(cur());
 if(s==='mask'&&cur().mask)return maskFocus(cur());
 const was=editingMask();leaveMask();tab=s;if(was){tool='move';render()}else properties()
 }else if(f&&writable()){cur().filter=f;commit('滤镜 · '+filters[f][0])}else if(n!==undefined)go(+n)
};
$('#rows').ondblclick=e=>{
 const row=e.target.closest('.row');if(!row||e.target.closest('button')||busy||drag)return;
 id=+row.dataset.layer;
 if(smartLayer(cur())&&e.target.closest('.picture'))action('smartEdit');
 else if(cur().text)startInline(cur());else action('edit')
};
stage.ondblclick=e=>{
 if(inlineEdit||busy||drag||e.target.closest('button,#zooms'))return;
 const p=gridPoint(pointerPoint(e),Math.floor);
 if(['move','artboard','direct'].includes(tool)&&!e.target.closest('.boardCap')){
  const selected=tool==='direct'?(pickedId===id?cur():null):hit(p);
  if(smartLayer(selected)){selectOnCanvas(selected);action('smartEdit');return}
  if(selected?.vector){if(tool!=='direct')vectorEdit(selected);return}
  if(selected&&psdShapeColor(selected)){selectOnCanvas(selected);action('edit');return}
  if(selected?.text){startInline(selected,p);return}
 }
 if(tool==='artboard'){
  if(p.y<0&&p.y*zoom>=-30&&p.x>=0&&p.x<=doc.w)boardAction('boardRename');
  else if(inside(p,{x:0,y:0,w:doc.w,h:doc.h}))boardAction('boardEdit');
  return
 }
};
let moving;
function moveLayerRow(from,to){
 const l=doc.layers[from],target=doc.layers[to];
 if(!l||!target||from===to)return;
 if(layerLocked(l)||target.groups?.some(f=>f.lock))return toast('请先解锁图层或图层组');
 reorderLayer(from,to);id=l.id;commit('调整图层顺序')
}
$('#rows').ondragstart=e=>{moving=+e.target.closest('.row').dataset.layer;e.dataTransfer.setData('text/plain','layer')};
$('#rows').ondragover=e=>{e.preventDefault();$$('.drop').forEach(n=>n.classList.remove('drop'));e.target.closest('.row')?.classList.add('drop')};
$('#rows').ondragend=()=>{moving=null;$$('.drop').forEach(n=>n.classList.remove('drop'))};
$('#rows').ondrop=e=>{
 e.preventDefault();let to=+e.target.closest('.row')?.dataset.layer;if(!moving||!to||to===moving)return;
 let ls=doc.layers,dst=ls.findIndex(l=>l.id===to);moveLayerRow(ls.findIndex(l=>l.id===moving),dst);moving=null
};
document.ondragover=e=>e.preventDefault();
document.ondrop=e=>{
 e.preventDefault();
 const files=Array.from(e.dataTransfer.files);
 const place=files.length===1&&!e.target.closest('#documentTabs')&&!/\.(psd|gy)$/i.test(files[0].name);
 openFiles(files,place)
};
document.onpaste=e=>{
 if(!inlineEdit&&!modal.open&&e.clipboardData.files.length)openFiles(Array.from(e.clipboardData.files),true)
};
$('#file').onchange=e=>openFiles(Array.from(e.target.files),!!e.target.dataset.place);
document.oninput=e=>{
 const el=e.target,k=el.id,v=el.value,i=el.dataset.adj;
 if(k==='auto')auto=el.checked;
 if(k==='snapLayers'){snapLayers=el.checked;el.blur()}
 if(k==='handles'){handles=showLayerControls=el.checked;if(!handles)endTransform();bounds()}
 if(['handles','auto'].includes(k))el.blur()
 if(k==='size')brush=clamp(+v,1,1500);if(k==='flow')flow=clamp(+v,1,100);
 if(el.closest('#params')&&['shape','arrow','pen','direct'].includes(tool))vectorInput(el,e);
 if(k==='fore'){if(editingMask())maskColor=v;else fore=v}
 if(k==='back'){if(editingMask())maskBack=v;else back=v}
 if(k==='tolerance')tolerance=clamp(round(+v),0,255);
 if(k==='wandMode')wandMode=v;
 if(el.dataset.mask)maskAdjustment(el,false);
 if(k==='opacity'||i!==undefined){
 if(!writable(cur(),k==='opacity')){el.value=k==='opacity'?cur().alpha:cur().adj[i];return}
 if(k==='opacity')cur().alpha=clamp(+v,0,100);
 else{cur().adj[i]=clamp(+v,-100,100);$$('[data-adj="'+i+'"]').forEach(t=>{if(t!==el)t.value=cur().adj[i]})}
 pending=true;compare=false;draw();histogram();status()
 }
};
document.onchange=e=>{
 const el=e.target,k=el.id,i=el.dataset.adj;
 if(el.closest('#params')&&['shape','arrow','pen','direct'].includes(tool))vectorInput(el,e);
 if(k==='pickMode'){pickMode=el.value;el.blur()}
 if(el.dataset.position)inspectorChange(el);
 if(el.dataset.mask)maskAdjustment(el,true);
 if(k==='tolerance')el.value=tolerance;if(k==='wandMode')el.blur();
 if(k==='mode'){el.blur();if(writable(cur(),true)){cur().mode=el.value;commit('混合模式')}else rows()}
 if(k==='size')el.value=brush;if(k==='flow')el.value=flow;
 if(pending&&(k==='opacity'||i!==undefined)){el.value=k==='opacity'?cur().alpha:cur().adj[i];commit(k==='opacity'?'不透明度':controls[i][0],false);rows();if(tab==='history')properties()}
};
document.onkeydown=e=>{
 if(closingDocuments||openingFiles)return;
 if(!modal.open&&!e.isComposing&&(e.metaKey||e.ctrlKey)){
  if(e.shiftKey&&['BracketLeft','BracketRight'].includes(e.code)){
   e.preventDefault();cycleDocument(e.code==='BracketLeft'?-1:1);return
  }
  if(e.key.toLowerCase()==='w'&&!e.altKey&&!e.shiftKey){e.preventDefault();closeDocument();return}
 }
 if(inlineEdit)return inlineKey(e);
 if(busy||modal.open||e.isComposing)return;
 const k=e.key.toLowerCase(),cmd=e.metaKey||e.ctrlKey;
 if(e.target.matches('input,textarea,select')&&e.target.type!=='range'&&!cmd){if(k==='enter'||k==='escape')e.target.blur();return}
 if(k==='escape'&&boxPick&&!drag){boxPick=false;params();return}
 if(k==='escape'&&!menu.hidden){menu.hidden=true;e.preventDefault();return}
 if(!drag&&(tool==='pen'||tool==='direct')&&penKey(e))return;

 if(k==='escape'){menu.hidden=true;if(compare){action('compare');return}if(drag)endDrag(true);else action('deselect');return}
 if(drag)return;
 if(k==='enter'&&transformOwner){e.preventDefault();endTransform();return}
 if((k==='['||k===']')&&['brush','erase'].includes(tool)){brush=clamp(brush+(k==='['?-1:1)*Math.max(1,round(brush/8)),1,1500);params();return}
 if(k===' '){space=true;cursor();e.preventDefault();return}
 if(cmd&&e.altKey&&(k==='g'||e.code==='KeyG')){e.preventDefault();action('clipLayer');return}
 if(cmd&&!e.altKey&&k==='g'){e.preventDefault();action(e.shiftKey?'ungroupLayers':'groupLayers');return}
 if(cmd&&e.altKey&&(k==='n'||k==='e')){e.preventDefault();action(k==='n'?'boardNew':'boardBatch');return}
 if(tool==='artboard'&&['delete','backspace'].includes(k)){e.preventDefault();action('boardDelete');return}
 if(tool==='artboard'&&k.startsWith('arrow')){
  e.preventDefault();const n=e.shiftKey?10:1,cam=sceneOrigin();
  doc.bx+=k==='arrowleft'?-n:k==='arrowright'?n:0;doc.by+=k==='arrowup'?-n:k==='arrowdown'?n:0;setSceneOrigin(cam);commit('移动画板');return
 }
 let a=cmd?({i:'maskInvert',l:'levels',p:e.shiftKey?'psd':undefined,z:e.shiftKey?'redo':'undo',y:'redo',s:e.shiftKey?'export':'save',o:'open',j:'copy',d:'deselect',a:'selectAll',t:'transform','0':e.shiftKey?'boardFit':'fit','1':'actual',n:e.shiftKey?'add':'new'}[k]):({enter:tool==='artboard'?'boardEdit':'apply',backspace:editingMask()?'maskRemove':rect?'clear':'delete',delete:editingMask()?'maskRemove':rect?'clear':'delete','+':'in','=':'in','-':'out',x:'swap','?':'help'}[k]);
 if(a){e.preventDefault();action(a);return}
 if(cmd)return;
 let t=Object.keys(tools).find(t=>tools[t][2].toLowerCase()===k);
 if(t){e.preventDefault();setTool(t)}
 if(k.startsWith('arrow')&&(tool==='move'||tool==='direct'&&pickedId===id)&&e.target.type!=='range'&&writable()){
 e.preventDefault();let n=e.shiftKey?10:1;nudgeSelection(k==='arrowleft'?-n:k==='arrowright'?n:0,k==='arrowup'?-n:k==='arrowdown'?n:0,'移动图层')
 }
};
document.onkeyup=e=>{if(e.key===' '){space=false;cursor()}};
window.onblur=()=>{space=false;if(drag)endDrag(true)};
window.onbeforeunload=e=>{if(!host&&documentEntries.some(documentDirty)){e.preventDefault();e.returnValue=''}};
decode(lake).then(c=>{sample=c;init()}).catch(e=>{console.error(e);toast('示例加载失败，请重新打开文件')});
