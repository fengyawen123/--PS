// The layer panel owns its contextual actions. The canvas and grouped tools
// keep their own handlers. Do not let WebKit offer page commands in the UI.
function closePopup(){
 menu.hidden=true;
 if(!menu.hasAttribute('data-layer-menu'))return;
 menu.removeAttribute('data-layer-menu');
 menu.removeAttribute('role');menu.removeAttribute('aria-label');
 menu.removeAttribute('tabindex');menu.replaceChildren();
 $('#side .contextTarget')?.classList.remove('contextTarget')
}
function contextPosition(e){
 const pad=7,w=menu.offsetWidth,h=menu.offsetHeight;
 // Keep the chosen layer and its thumbnails visible beside the menu.
 const beside=$('#layers').getBoundingClientRect().left-w-pad;
 const x=beside>=pad?beside:e.clientX+w+pad<=innerWidth?e.clientX+2:e.clientX-w-2;
 menu.style.left=Math.max(pad,Math.min(x,innerWidth-w-pad))+'px';
 menu.style.top=Math.max(pad,Math.min(e.clientY-6,innerHeight-h-pad))+'px'
}

// Build from plain text, never layer names as markup. Each item closes over
// the exact row/selection at invocation, including masks and nested folders.
function showLayerMenu(e,label,groups){
 closePopup();
 const owner=doc,active=id;
 menu.replaceChildren();menu.dataset.layerMenu='';
 menu.setAttribute('role','menu');menu.setAttribute('aria-label',label);menu.tabIndex=-1;
 for(const group of groups){
  const entries=group.filter(Boolean);
  if(!entries.length)continue;
  if(menu.childElementCount)menu.append(document.createElement('hr'));
  for(const [key,title,symbol,shortcut='',enabled=true,run] of entries){
   const b=document.createElement('button');
   b.type='button';b.dataset.a=key;b.disabled=!enabled;b.tabIndex=-1;
   b.setAttribute('role','menuitem');b.setAttribute('aria-label',title);
   b.innerHTML=icon(symbol,15);
   const name=document.createElement('span');name.textContent=title;b.append(name);
   if(shortcut){const k=document.createElement('kbd');k.textContent=shortcut;b.append(k)}
   b.onclick=event=>{
    event.stopPropagation();closePopup();
    if(busy||drag||modal.open||doc!==owner||id!==active)return;
    if(run)run();else action(key,b)
   };
   menu.append(b)
  }
 }
 menu.hidden=false;menu.scrollTop=0;contextPosition(e);
 menu.focus({preventScroll:true})
}

// Native macOS menu equivalents arrive via action() without a DOM keydown.
// Restrict them to commands offered for the actual right-click target.
function layerMenuShortcut(k){
 if(menu.hidden||!menu.hasAttribute('data-layer-menu'))return false;
 if(!['copy','duplicate','delete','transform','groupLayers','ungroupLayers','clipLayer','maskInvert'].includes(k))return false;
 const key=k==='copy'?'duplicate':k;
 menu.querySelector('[data-a="'+key+'"]:enabled')?.click();
 return true
}
function layerMenuKeys(e){
 if(menu.hidden||!menu.hasAttribute('data-layer-menu'))return;
 const entries=[...menu.querySelectorAll('button:enabled')];
 const i=entries.indexOf(document.activeElement);
 let n;
 switch(e.key){
  case 'ArrowDown':n=(i+1)%entries.length;break;
  case 'ArrowUp':n=(i<1?entries.length:i)-1;break;
  case 'Home':n=0;break;
  case 'End':n=entries.length-1;break;
  case 'Enter':case ' ':entries[i]?.click();break;
  // A folder or mask menu must not forward Delete to an unrelated layer.
  case 'Delete':case 'Backspace':layerMenuShortcut('delete');break;
  case 'Escape':case 'Tab':closePopup();break;
  default:
   if(e.metaKey||e.ctrlKey)return;
   if(!['Shift','Meta','Control','Alt'].includes(e.key))closePopup();
   return
 }
 e.preventDefault();e.stopImmediatePropagation();
 if(entries[n]){entries[n].focus({preventScroll:true});entries[n].scrollIntoView({block:'nearest'})}
}

function renameLayer(l){
 dialog('重命名图层',input('名称','name',l.name,'text','maxlength="255"'),v=>{
  const name=v.name.trim();if(!name)throw Error('请输入图层名称');
  if(name!==l.name){l.name=name;commit('重命名图层')}
 })
}
function rasterizeLayer(l){
 if(!writable(l))return;
 // The cached image stays layer-local. Do not bake in the artboard crop,
 // layer mask, opacity, adjustments or editable effects.
 l.src=psdVectorPixels(l,l.src);
 delete l.text;delete l.psdText;delete l.vector;delete l.psdSpecial;
 l.psdChanged=true;setTool('move');commit('栅格化图层')
}
function rasterizeLabel(l){
 if(l.text)return '栅格化文字';
 if(l.vector)return '栅格化形状';
 if(l.psdChanged||!l.psdSpecial)return;
 const s=l.psdSpecial;
 if(s.placedLayer)return '栅格化智能对象';
 return s.vectorFill||s.vectorStroke?'栅格化形状':'栅格化矢量蒙版'
}
function layerStyleItems(l,editable,full=false){
 const styled=!!l.psdEffects;
 return [
  full&&['effects','图层样式…','Fx','',editable],
  styled&&['fxToggle',hasEffects(l)?'隐藏图层效果':'显示图层效果',hasEffects(l)?'EyeOff':'Eye','',editable],
  (styled||full)&&['fxCopy','拷贝图层样式','Copy','',styled],
  (styleClipboard||full)&&['fxPaste','粘贴图层样式','Layers','',editable&&!!styleClipboard],
  (styled||full)&&['fxClear','清除图层样式','Eraser','',editable&&styled]
 ]
}
function maskMenuItems(l,editable){
 return [
  ['maskEdit','编辑图层蒙版','Brush','',editable],
  ['view-mono','查看黑白蒙版','Contrast','',editable],
  ['maskToggle',l.maskDisabled?'启用图层蒙版':'停用图层蒙版',l.maskDisabled?'Eye':'EyeOff','',editable],
  ['maskInvert','反相蒙版','RefreshCcw','⌘I',editable],
  ['maskApply','应用图层蒙版…','Check','',editable&&!l.maskDisabled&&!l.psdAdjustment],
  ['maskDelete','删除图层蒙版','Trash2','',editable]
 ]
}
function contextMaskItems(l,editable){
 if(!l.mask)return [['maskAdd',tool==='select'&&rect?'添加蒙版并显示选区':'添加图层蒙版','Mask','',editable]];
 return [['maskEdit','编辑图层蒙版','Mask','',editable],
  ['maskToggle',l.maskDisabled?'启用图层蒙版':'停用图层蒙版',l.maskDisabled?'Eye':'EyeOff','',editable]]
}
function layerContext(e,l){
 const locked=layerLocked(l),visible=layerVisible(l)&&!doc.psdArtboard?.hidden;
 const canMask=visible&&!locked&&!l.psdReference,editable=canMask&&!l.psdAdjustment;
 const smart=smartLayer(l)?[
  ['smartEdit','编辑智能对象内容…','Pencil','',editable],
  ['smartEffects','变形与智能滤镜…','Scaling','',editable],
  ['smartReplace','替换内容…','RefreshCcw','',editable],
  ['smartConvert','再嵌套一层智能对象','Layers','',editable],
  ['smartIndependent','通过拷贝新建智能对象','Copy','',editable&&roomForLayers(1)],
  ['smartExport','导出原始内容…','Download','',!!l.psdSpecial.asset?.data]
 ]:editable?[['smartConvert','转换为智能对象','Layers']]:[];
 const j=doc.layers.indexOf(l),below=doc.layers[j-1],deps=clippingDependents(l);
 const parent=l.groups?.at(-1),sameGroup=below&&parent===below.groups?.at(-1);
 const name=l.name;
 const toggle=['eye',l.visible?'隐藏图层':'显示图层',l.visible?'EyeOff':'Eye'];
 const lock=['lock',l.lock?'解锁图层':'锁定图层',l.lock?'LockKeyholeOpen':'LockKeyhole','',!parent||!l.groups.some(f=>f.lock)];
 const png=['subjectPNG','快速导出为 PNG…','Download','',visible&&!l.psdAdjustment&&l.alpha>0&&!(l.mask&&l.maskDisabled)];
 const duplicate=['duplicate','复制图层','Copy',rect?'':'⌘J',deps!=='layer'&&!l.groups?.some(f=>f.lock)&&roomForLayers(1)];
 const transform=['transform','自由变换','Scaling','⌘T',editable];
 const edit=l.text?['edit','编辑文字','Type','',editable,()=>startInline(l)]:
  (l.vector||psdShapeColor(l))&&['edit',l.vector?.kind==='path'?'编辑路径':'编辑形状','PenNib','',editable];
 const pathType=(l.text||l.vector)&&['pathType','沿路径排字…','PenNib','',editable];
 const label=rasterizeLabel(l);
 const raster=label&&['rasterize',label,'Image','',editable,()=>rasterizeLayer(l)];
 if(e.target.closest('.matte'))return showLayerMenu(e,'图层蒙版 · '+name,[maskMenuItems(l,canMask)]);
 if(e.target.closest('[data-a=effects]'))return showLayerMenu(e,'图层效果 · '+name,[layerStyleItems(l,editable,true)]);
 if(e.target.closest('[data-a=eye],[data-a=lock]'))return showLayerMenu(e,name,[[toggle,lock]]);
 if(e.target.closest('.picture')&&!l.text)return showLayerMenu(e,'图层内容 · '+name,[
  [edit,pathType,transform,duplicate,raster],smart,contextMaskItems(l,canMask),[png]
 ]);
 const canClip=l.psdClipping||(below&&(!parent||below.groups?.includes(parent)));
 showLayerMenu(e,name,[
  [edit,pathType,['effects','图层样式…','Fx','',editable],transform],
  [['renameLayer','重命名图层…','Pencil','',!locked,()=>renameLayer(l)],duplicate,
   boards.length>1&&['boardCopyLayer','复制到其他画板…','Boards','',roomForLayers(1)],png],
  [['clipLayer',l.psdClipping?'释放剪贴蒙版':'建立剪贴蒙版','Layers','⌥⌘G',canMask&&!!canClip],
   ...contextMaskItems(l,canMask),raster],
  smart,layerStyleItems(l,editable),
  [['groupLayers','建立图层组','FolderOpen','⌘G',!groupingError([l])],
   ['merge','向下合并','ArrowDown','',editable&&deps!=='layer'&&!!sameGroup&&canPickLayer(below)&&(!below.psdClipping||!!l.psdClipping)]],
  [toggle,lock,['delete','删除图层','Trash2',rect?'':'⌫',!locked&&!deps&&remainingContent(l)]]
 ])
}
function multiLayerContext(e,ls,target){
 const count=ls.length+' 个图层';
 const batch=(key,label,symbol,shortcut)=>[key,label,symbol,shortcut,canLayerBatch(key,ls),()=>runLayerBatch(key,ls)];
 showLayerMenu(e,'已选择 '+count,[
  [['transform','自由变换','Scaling','⌘T'],['groupLayers','建立图层组','FolderOpen','⌘G',!groupingError(ls)],
   batch('duplicate','复制所选图层','Copy','⌘J')],
  [batch('fxPaste','粘贴图层样式','Fx'),batch('fxClear','清除图层样式','Eraser')],
  [['pickSingle','仅选择此图层','MousePointer2','',true,()=>selectOnCanvas(target)],batch('delete','删除所选图层','Trash2','⌫')]
 ])
}
function folderContext(e,row){
 const f=doc.layers.flatMap(l=>l.groups||[]).find(g=>g.id===+row.dataset.folder);
 if(!f)return;
 const members=doc.layers.filter(l=>l.groups?.includes(f));
 const movable=members.filter(canPickLayer);
 const pick=()=>pickFolder(f,false);
 const button=k=>()=>row.querySelector('[data-a='+k+']').click();
 const canUngroup=movable.length===members.length&&f.opacity===1&&!f.mask&&!f.effects&&!f.clipping&&f.blendMode==='pass through';
 showLayerMenu(e,f.name,[
  [['pickFolder','选择组内图层','Layers','',!!movable.length,pick],
   ['transform','自由变换','Scaling','',!!movable.length,()=>{pick();action('transform')}],
   ['groupRename','重命名组…','Pencil','',!f.lock,button('groupRename')]],
  [['groupFold',folderShown(f)?'折叠组':'展开组',folderShown(f)?'ChevronUp':'ChevronDown','',true,button('groupFold')],
   ['groupEye',f.visible?'隐藏组':'显示组',f.visible?'EyeOff':'Eye','',true,button('groupEye')],
   ['ungroupLayers','取消图层组','FolderOpen','',canUngroup,()=>{pick();groupSelection(true,f)}]]
 ]);
 row.classList.add('contextTarget')
}
function boardContext(e,b,row){
 const item=(key,title,symbol,tag)=>[key,title,symbol,tag,true,()=>boardContextAction(b,key)];
 showLayerMenu(e,b.title,[
  [item('boardSettings','画板设置…','Artboard'),item('boardRename','重命名画板…','Pencil'),item('boardDuplicate','复制画板','Copy')],
  boardFileCommands.map(([key,title,tag])=>item(key,title,key==='boardPNG'?'Download':'FileImage',tag))
 ]);
 row.classList.add('contextTarget')
}
function installLayerContext(){
 document.addEventListener('contextmenu',e=>{
  if(e.target.isContentEditable||e.target.closest('textarea,input:not([type]),input[type=text],input[type=number],input[type=search]'))return;
  e.preventDefault();
  if(!menu.contains(e.target))closePopup()
 },true);
 $('#layers').addEventListener('contextmenu',e=>{
  if(busy||drag||modal.open||inlineEdit)return;
  if(penDrawing())return toast('请先完成或取消当前路径');
  const folder=e.target.closest('.folderRow');
  if(folder)return folderContext(e,folder);
  const row=e.target.closest('.row');
  if(!row){
   const header=e.target.closest('.artVisibility');
   if(header)return boardContext(e,doc,header);
   if(e.target.closest('#rows,.bar'))showLayerMenu(e,'图层面板',[
    [['add','新建空白图层','Plus','⇧⌘N'],['place','导入图片…','ImagePlus']]
   ]);
   return
  }
  const l=doc.layers.find(t=>t.id===+row.dataset.layer);
  if(!l)return;
  const specific=e.target.closest('.matte,[data-a=eye],[data-a=lock],[data-a=effects]');
  if(!specific&&selectionIds?.has(l.id))return multiLayerContext(e,selectedLayers(),l);
  const keepMask=editingMask()&&id===l.id&&e.target.closest('.matte');
  if(!keepMask&&(id!==l.id||selectionIds||compare||editingMask()||tool==='artboard')){
   if(tool==='artboard'||editingMask()||compare)setTool('move');
   selectOnCanvas(l);
   if(tool!=='move')params()
  }
  layerContext(e,l)
 });
 document.addEventListener('keydown',layerMenuKeys,true);
 window.addEventListener('resize',closePopup);
 window.addEventListener('blur',closePopup)
}
