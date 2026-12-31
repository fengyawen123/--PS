// Use the native text input for IME, selection, clipboard and text undo.
// The canvas remains the only renderer, including PSD skew, effects and masks.
let inlineEdit=null;
function reshapeText(original,t,ranges) {
  const next=ranges?.transform?layoutTypeLayer(original,{...ranges,bounds:undefined,boundingBox:undefined},t):
    psdEditText(original,t,ranges)||textLayer(t,0,0);
  const {src,psdText}=next, rotated=original.q%2;
  const w=Math.max(1,round((rotated?src.height:src.width)*original.w/(rotated?original.src.height:original.src.width)));
  const h=Math.max(1,round((rotated?src.width:src.height)*original.h/(rotated?original.src.width:original.src.height)));
  // Deleting the first run can change the face and spacing the inspector shows.
  const text=psdText?.styleRuns?.length?psdTextControls(psdText):t;
  return {...original,src,psdText,text,w,h,name:next.name,
    x:psdText?next.x:round(original.x+(original.w-w)/2),
    y:psdText?next.y:round(original.y+(original.h-h)/2),
    mask:original.mask?scaled(original.mask,src.width,src.height):undefined};
}
function startInline(l,point) {
  if(inlineEdit||busy||modal.open||doc.psdArtboard?.hidden)return;
  if(l&&(!l.text||!writable(l)))return;
  selectionIds=null;boxPick=false;
  const previous=id, fresh=!l;
  if(fresh){
    const size=clamp(round(doc.w/22),12,180);
    const text={value:'',font:'PingFang SC',bold:false,size,spacing:0,color:fore};
    l=layer(cn(1,round(size*1.3)),'文字',point.x,round(point.y-size*.65),{text});
    // Start above the current group if a hidden/locked folder is selected.
    const selected=cur();
    let i=doc.layers.indexOf(selected)+1;
    if(layerVisible(selected)&&!layerLocked(selected))l.groups=selected.groups;
    else i=doc.layers.length;
    doc.layers.splice(i,0,l);
  }
  id=l.id;pickedId=id;handles=showLayerControls;leaveMask();rect=null;compare=false;
  if(tool!=='direct')tool='move';
  space=false;
  revealLayer(l);
  const field=document.createElement('textarea');
  field.id='inlineText';field.rows=1;field.wrap='off';field.spellcheck=false;
  field.autocomplete='off';field.setAttribute('autocorrect','off');field.setAttribute('autocapitalize','off');
  field.setAttribute('aria-label','画布文字');field.placeholder='输入文字';
  field.value=l.text.value;field.maxLength=Math.max(16384,field.value.length);
  const bar=document.createElement('div');
  bar.id='typeOptions';
  const toggle=(key,label,mark)=>'<label class="typeToggle" title="'+label+'"><input id="'+key+'" type="checkbox" aria-label="'+label+'"><b>'+mark+'</b></label>';
  bar.innerHTML='<div class="typeSettings">'+icon('Type',18)+
    (isPathType(l.psdText)?pathTypeControls(l.psdText):'')+
    '<select id="typeFont" aria-label="字体" title="字体">'+opts(psdTextFonts(l),l.text.font)+'</select>'+
    '<label>字号<input type="number" id="typeSize" min="1" max="3000" step="any" required></label>'+
    '<label>字距<input type="number" id="typeSpacing" min="-500" max="500" step="any" required></label>'+
    '<input type="color" id="typeColor" aria-label="文字颜色" title="文字颜色">'+
    '<div class="typeFlags">'+toggle('typeBold','加粗 ⌘B','B')+toggle('typeItalic','斜体 ⌘I','I')+
      toggle('typeUnderline','下划线 ⌘U','U')+toggle('typeStrike','删除线','S')+'</div>'+
    '<i></i><label title="所选段落的行距（px），留空自动"><span>行距</span><input id="typeLeading" type="number" min="0.1" max="12000" step="any" placeholder="自动"></label>'+
    '<select id="typeAlign" aria-label="段落对齐" title="所选段落的对齐方式">'+opts({left:'左对齐',center:'居中',right:'右对齐'},'left')+'</select>'+
    '<label title="基线偏移（px），正值上移">基线<input id="typeShift" type="number" min="-3000" max="3000" step="any" required></label>'+
    '<span id="typeNote"></span></div>'+
    '<button id="inlineCancel" title="取消修改 Esc">'+icon('X',16)+'取消</button>'+
    '<button class="primary" id="inlineApply" title="完成编辑 ⌘Enter">'+icon('Check',16)+'完成</button>';
  const overlay=document.createElement('div');
  overlay.id='typeSelection';overlay.setAttribute('aria-hidden','true');
  stage.append(field,overlay);$('#options').append(bar);
  const initial=editablePointType(l.psdText)?l.psdText:initialTypeData(l,fresh);
  const s=inlineEdit={l,previous,original:{...l,psdText:l.psdText},ranges:initial,initial,
   rangeHistory:new Map(),fresh,field,bar,overlay,wasDirty:dirty};
  document.body.classList.add('typing');
  syncTypeSettings(s);bindTypeSelection(s);addTypeFamilies($('#typeFont'));
  if(l.psdText&&initial!==l.psdText)toast('修改后将转换为横排点文字，复杂排版可能改变');
  field.oninput=updateInline;
  field.oncompositionstart=()=>{
    s.composing=true;s.compositionBase=s.ranges
  };
  field.oncompositionend=()=>{
    if(inlineEdit!==s)return;
    s.composing=false;updateInline();s.compositionBase=null
  };
  bar.oninput=updateInline;
  bar.onchange=e=>{
    if(!inlineEdit)return;
    if(e.target.type!=='number')field.focus({preventScroll:true});
    syncTypeSettings(s)
  };
  $('#inlineCancel').onclick=()=>finishInline(false);
  $('#inlineApply').onclick=()=>finishInline(true);
  render();
  $('.row.current')?.scrollIntoView({block:'nearest'});
  const bounds=screenBoard(doc), centerX=bounds.x+(l.x+l.w/2)*zoom,centerY=bounds.y+(l.y+l.h/2)*zoom;
  if(!point&&(centerX<0||centerY<0||centerX>stage.clientWidth||centerY>stage.clientHeight)){
    panX+=stage.clientWidth/2-centerX;panY+=stage.clientHeight/2-centerY;fitted=false;layout();
  }
  field.focus({preventScroll:true});field.select();
}

function syncTypeSettings(s){
  const t=typeSelection(s.ranges,s.field);
  const font=$('#typeFont');
  if(font.value!==t.font){
    font.value=t.font;
    if(!font.value)font.add(new Option(t.font,t.font,false,true))
  }
  for(const k of ['Size','Spacing','Leading','Color','Shift']) {
    const input=$('#type'+k);
    const value=t[k.toLowerCase()];
    // Only round the display. Untouched PSD run values keep their precision.
    if(input!==document.activeElement)input.value=typeof value==='number'?+value.toFixed(2):value
  }
  for(const k of ['Bold','Italic','Underline','Strike'])$('#type'+k).checked=t[k.toLowerCase()];
  $('#typeAlign').value=t.align;
  const {selectionStart:a,selectionEnd:b,value}=s.field;
  const mixed=a!==b&&typeRunAt(s.ranges.styleRuns,a)!==typeRunAt(s.ranges.styleRuns,b-1);
  if(s.pathGlyphs){
    const offset=$('#typePathOffset');
    if(offset!==document.activeElement)offset.value=s.ranges.pathOffset??0;
    if($('#typePathFull'))$('#typePathFull').checked=!!s.ranges.pathFull;
    $('#typePathReverse').checked=s.ranges.pathReverse??!!s.ranges.textPath?.data?.pathData?.reversed
  }
  const scope=a!==b&&b-a<value.length?'选中文字':'整层文字';
  $('#typeNote').textContent=s.pathGlyphs&&s.lines.overflow?'文字超出路径':psdLocalFaces.get(t.face)===null?'本机缺少当前字体':
    scope+(mixed?' · 混合样式':' · ⌘Enter 完成');
}
function updateInline(event){
  const s=inlineEdit;if(!s)return;
  const {l,original,field,bar}=s;
  const invalid=bar.querySelector(':invalid');
  $('#inlineApply').disabled=!!invalid;
  if(invalid)return;
  const control=event?.target!==field&&event?.target;
  const base=s.compositionBase||s.ranges;
  const value=field.value;
  let data=base;
  if(control){
    const v=control.type==='checkbox'?control.checked:
      control.type==='number'&&control.value!==''?control.valueAsNumber:control.value;
    const start=field.selectionStart,end=field.selectionEnd;
    data=formatTypeRange(base,control.id,v,start,end);
    if(host&&(control.id==='typeFont'||control.id==='typeBold')){
      const font=$('#typeFont').value,bold=$('#typeBold').checked;
      const key=font+'|'+bold;
      if(!systemTypeFaces.has(key)&&!Object.hasOwn(psdFontNames,font)){
        loadTypeFace(font,bold).then(()=>{
          if(inlineEdit!==s||s.ranges!==data||!systemTypeFaces.get(key))return;
          const a=field.selectionStart,b=field.selectionEnd;
          if(a!==start||b!==end)return;
          s.ranges=base;updateInline(event)
        })
      }
    }
    s.formatted=true
  }else{
    const history=s.rangeHistory,prev=base.text.replace(/[\r\u0003]/g,'\n');
    const restored=event?.inputType==='historyUndo'||event?.inputType==='historyRedo'
        ?history.get(value):null;
    if(!s.formatted&&value===original.text.value)data=s.initial;
    else if(restored)data=restored;
    else if(prev!==value){
      const caret=event?.target===field&&!s.composing?field.selectionStart:undefined;
      const mapped=psdTextRanges(base,value,caret);
      data={...base,...mapped};
      if(!value)data.style={...base.style,...base.styleRuns?.[0]?.style}
    }
    if(prev!==value){
      history.set(prev,base);
      if(history.size>32)history.delete(history.keys().next().value)
    }
  }
  s.ranges=data;
  const unchanged=data===s.initial;
  try{
    // Rebuild from the original pixels and baseline. Intermediate previews
    // must not re-sample the mask or accumulate pixel rounding errors.
    if(unchanged)Object.assign(l,original);
    else if(!value.trim()){
      Object.assign(l,original,{text:psdTextControls(data),psdText:undefined,src:cn(original.src.width,original.src.height)});
    }else{
      const next=reshapeText(original,psdTextControls(data),data);
      if(value===original.text.value)next.name=original.name;
      Object.assign(l,next)
    }
    s.error=null;
  }catch(e){
    s.error=e.message;$('#inlineApply').disabled=true;toast(s.error);return
  }
  s.changed=!unchanged;dirty=s.wasDirty||s.changed;
  if(!s.composing)syncTypeSettings(s);
  syncWindow();draw();
  if(!s.composing&&value.trim())recoveryChanged();
  const label=$('.row.current .lname');if(label)label.textContent=l.name;
}
// Position a transparent native selection and caret over the rendered layer.
// Re-evaluate after zoom, pan, a size change or a transform.
function positionInline(){
  const s=inlineEdit;
  if(!s)return;
  const {l,field}=s,t=l.text;
  const viewport=new DOMMatrix().translate(ox,oy).scale(zoom).multiply(fromLocal(l));
  if(placeTypeSelection(s,viewport))return;
  s.typeMatrix=null;s.overlay.replaceChildren();field.classList.remove('typeMeasured');
  const ps=l.psdText, font=psdLocalFaces.get(t.font)?.family||t.font;
  const face=String(font).replace(/["\\\r\n]/g,'');
  const isPoint=ps&&ps.shapeType!=='box'&&ps.orientation!=='vertical';
  const style={...ps?.style,...ps?.styleRuns?.[0]?.style};
  const size=isPoint?(style.fontSize||t.size):t.size;
  const line=isPoint?(!style.autoLeading&&style.leading||size*(ps.paragraphStyle?.autoLeading||1.2)):size*1.3;
  const spacing=isPoint?(style.tracking||0)*size/1000:t.spacing;
  const fontStyle=(style.fauxItalic?'italic ':'')+(t.bold?700:400)+' '+size+'px "'+face+'",sans-serif';
  const context=ctx(cn(1,1));context.font=fontStyle;context.letterSpacing=spacing+'px';
  const lines=(t.value||field.placeholder).split('\n');
  let width=0;
  for(const line of lines)width=Math.max(width,context.measureText(line).width);
  width=Math.ceil(width+Math.max(4,size*.12));
  const height=Math.ceil(line*lines.length+2);
  let matrix=viewport;
  let align='center';
  if(isPoint){
    const just=ps.paragraphStyleRuns?.[0]?.style.justification??ps.paragraphStyle?.justification;
    align=just==='right'||just==='center'?just:'left';
    const anchor=align==='left'?0:align==='right'?1:.5;
    const metrics=context.measureText('国Mg');
    const baseline=line/2+((metrics.fontBoundingBoxAscent-metrics.fontBoundingBoxDescent)/2||size*.35);
    matrix=matrix.multiply(new DOMMatrix(ps.transform)).scale(style.horizontalScale||1,style.verticalScale||1)
      .translate(-anchor*width,-baseline);
  }else{
    if(!t.value)align='left';
    matrix=matrix.translate(t.value?(l.src.width-width)/2:0,0);
  }
  Object.assign(field.style,{font:fontStyle,lineHeight:line+'px',letterSpacing:spacing+'px',textAlign:align,
    width:width+'px',height:height+'px',transform:matrix.toString()});
  field.scrollTop=0;field.scrollLeft=0;
}
function finishInline(apply,keepTargets=false){
  const s=inlineEdit;if(!s)return true;
  if(apply&&(s.error||s.bar.querySelector(':invalid'))){
    toast(s.error||'请检查文字排版参数，或按 Esc 取消');
    return false;
  }
  const {l,original}=s;
  const save=apply&&s.changed&&!!l.text.value.trim();
  inlineEdit=null;
  s.overlay.remove();s.field.remove();s.bar.remove();document.body.classList.remove('typing');
  if(save){
    commit(s.fresh?'添加文字':'编辑文字',false);
  }else{
    if(s.fresh){doc.layers.splice(doc.layers.indexOf(l),1);id=s.previous;}
    else Object.assign(l,original);
    dirty=s.wasDirty;
    if(s.changed)recoveryChanged();
    if(apply&&s.changed&&!s.fresh)toast('内容为空，已保留原文字');
  }
  if(keepTargets){
    // Keep the target of the pending click alive (including layer rows).
    if(s.fresh&&!save)$('#rows [data-layer="'+l.id+'"]')?.remove();
    const name=$('.row.current .lname');if(name&&!s.fresh)name.textContent=l.name;
    for(const row of $$('.row'))row.classList.toggle('current',+row.dataset.layer===id);
    $('#count').textContent=doc.layers.length;draw();status();histogram();
  }else render();
  return true;
}
function inlineKey(e){
  if(e.isComposing||e.keyCode===229||inlineEdit.composing)return;
  const mod=e.metaKey||e.ctrlKey,k=e.key.toLowerCase();
  if(mod&&e.target===inlineEdit.field&&['b','i','u'].includes(k)){
    e.preventDefault();
    $('#type'+({b:'Bold',i:'Italic',u:'Underline'})[k]).click()
  }else if(k==='escape'){e.preventDefault();finishInline(false)}
  else if(k==='enter'&&(mod||e.target!==inlineEdit.field)){
    e.preventDefault();
    if(mod)finishInline(true);else inlineEdit.field.focus({preventScroll:true});
  }else if(mod&&['s','o','p'].includes(k)){
    e.preventDefault();
    if(finishInline(true))action(k==='s'?(e.shiftKey?'export':'save'):k==='o'?'open':'psd');
  }
}
document.addEventListener('pointerdown',e=>{
  if(!inlineEdit||e.target===inlineEdit.field||inlineEdit.bar.contains(e.target))return;
  if(!finishInline(true,true)){e.stopPropagation();e.preventDefault()}
},true);
