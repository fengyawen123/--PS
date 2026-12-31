// Use the native text input for IME, selection, clipboard and text undo.
// The canvas remains the only renderer, including PSD skew, effects and masks.
let inlineEdit=null;
function reshapeText(original,t,ranges) {
  const next=psdEditText(original,t,ranges)||textLayer(t,0,0);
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
  id=l.id;pickedId=id;handles=showLayerControls;leaveMask();rect=null;compare=false;tool='move';space=false;
  revealLayer(l);
  const field=document.createElement('textarea');
  field.id='inlineText';field.rows=1;field.wrap='off';field.spellcheck=false;
  field.autocomplete='off';field.setAttribute('autocorrect','off');field.setAttribute('autocapitalize','off');
  field.setAttribute('aria-label','画布文字');field.placeholder='输入文字';
  field.value=l.text.value;field.maxLength=Math.max(16384,field.value.length);
  const bar=document.createElement('div');
  bar.id='typeOptions';
  bar.innerHTML='<div class="typeSettings">'+icon('Type',19)+
    '<select id="typeFont" aria-label="字体">'+opts(psdTextFonts(l),l.text.font)+'</select>'+
    '<label>字号<input type="number" id="typeSize" min="1" max="3000" step="any" required></label>'+
    '<label>字距<input type="number" id="typeSpacing" min="-500" max="500" step="any" required></label>'+
    '<label class="typeWeight"><input id="typeBold" type="checkbox"><b>加粗</b></label>'+
    '<input type="color" id="typeColor" aria-label="文字颜色" title="文字颜色">'+
    '<span id="typeNote"></span></div>'+
    '<button id="inlineCancel" title="取消修改 Esc">'+icon('X',16)+'取消</button>'+
    '<button class="primary" id="inlineApply" title="完成编辑 ⌘Enter">'+icon('Check',16)+'完成</button>';
  stage.append(field);$('#options').append(bar);
  const face=psdLocalFaces.get(l.text.font);
  $('#typeNote').textContent=face===null?'本机缺少该字体，改字时会替换':'回车换行 · ⌘Enter 完成';
  $('#typeSize').value=l.text.size;$('#typeSpacing').value=l.text.spacing;
  $('#typeBold').checked=l.text.bold;$('#typeColor').value=l.text.color;
  inlineEdit={l,previous,original:{...l},ranges:l.psdText,rangeHistory:new Map(),fresh,field,bar,wasDirty:dirty};
  document.body.classList.add('typing');
  field.oninput=bar.oninput=updateInline;
  field.oncompositionstart=()=>{
    if(!inlineEdit)return;
    inlineEdit.composing=true;
    inlineEdit.compositionBase=inlineEdit.ranges;
  };
  field.oncompositionend=()=>{
    if(!inlineEdit)return;
    updateInline();
    inlineEdit.composing=false;
    inlineEdit.compositionBase=null;
  };
  bar.onchange=e=>{
    if(!inlineEdit)return;
    updateInline();
    if(!e.target.matches('input[type=number]'))field.focus({preventScroll:true});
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

function updateInline(event){
  const s=inlineEdit;
  if(!s)return;
  const {l,original,field,bar}=s;
  const t={value:field.value,font:$('#typeFont').value,size:$('#typeSize').valueAsNumber,
    spacing:$('#typeSpacing').valueAsNumber,color:$('#typeColor').value,bold:$('#typeBold').checked};
  const invalid=bar.querySelector(':invalid');
  $('#inlineApply').disabled=!!invalid;
  if(invalid)return;
  const unchanged=psdTextUnchanged(original.text,t);
  try{
    // Keep successive splices independent, but resolve every transient IME
    // candidate against the same pre-composition ranges.
    if(original.psdText&&t.value.trim()){
      const base=s.compositionBase||s.ranges;
      const caret=event?.target===field&&!s.composing?field.selectionStart:undefined;
      // The native textarea undoes text only. Remember recent range layouts
      // so undoing deletion also restores the deleted character's own style.
      const history=s.rangeHistory;
      const restored=event?.inputType==='historyUndo'||event?.inputType==='historyRedo'
        ? history.get(t.value) : null;
      s.ranges=t.value===original.text.value?original.psdText:restored||psdTextRanges(base,t.value,caret);
      if(base!==s.ranges&&(base.styleRuns||base.paragraphStyleRuns)){
        history.set(base.text.replace(/\u0003|\r/g,'\n'),base);
        if(history.size>32)history.delete(history.keys().next().value);
      }
    }
    // Always derive from the original to avoid accumulating rounding error
    // or resampling a mask on every keystroke. Unchanged type keeps its cache.
    if(unchanged)Object.assign(l,original);
    else if(!t.value.trim()){
      Object.assign(l,original,{text:t,src:cn(original.src.width,original.src.height)});
    }else if(s.fresh){
      const created=textLayer(t,0,0);
      Object.assign(l,{text:t,src:created.src,w:created.w,h:created.h,name:created.name,
        x:original.x,y:original.y});
    }else Object.assign(l,reshapeText(original,t,s.ranges));
    s.error=null;
  }catch(e){
    s.error=e.message;$('#inlineApply').disabled=true;toast(s.error);return;
  }
  s.changed=!unchanged;dirty=s.wasDirty||s.changed;
  syncWindow();draw();
  const label=$('.row.current .lname');
  if(label)label.textContent=l.name;
}

// Position a transparent native selection and caret over the rendered layer.
// Re-evaluate after zoom, pan, a size change or a transform.
function positionInline(){
  const s=inlineEdit;
  if(!s)return;
  const {l,field}=s,t=l.text;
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
  let matrix=new DOMMatrix().translate(ox,oy).scale(zoom).multiply(fromLocal(l));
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
    toast(s.error||'请检查字号和字距，或按 Esc 取消');
    return false;
  }
  const {l,original}=s;
  const save=apply&&s.changed&&!!l.text.value.trim();
  inlineEdit=null;
  s.field.remove();s.bar.remove();document.body.classList.remove('typing');
  if(save){
    commit(s.fresh?'添加文字':'编辑文字',false);
  }else{
    if(s.fresh){doc.layers.splice(doc.layers.indexOf(l),1);id=s.previous;}
    else Object.assign(l,original);
    dirty=s.wasDirty;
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
  if(k==='escape'){e.preventDefault();finishInline(false)}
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
