// Use one point-type descriptor for editing and PSD output. Unchanged imported
// layers retain their exact original descriptor and cached glyph image.
function initialTypeData(layer,fresh=false){
 const t=layer.text,g=ctx(cn(1,1));
 g.font=(t.bold?700:400)+' '+t.size+'px "'+t.font+'",sans-serif';
 g.textBaseline='middle';
 const baseline=g.measureText(t.value.split('\n')[0]||'Hg').alphabeticBaseline;
 const y=.53*1.3*t.size-(Number.isFinite(baseline)?baseline:-.35*t.size);
 return {text:t.value,shapeType:'point',antiAlias:'smooth',
   transform:[1,0,0,1,fresh?0:layer.src.width/2,y],
   paragraphStyle:{justification:fresh?'left':'center',autoLeading:1.3},
   style:{...psdTextStyle(t),autoLeading:true}}
}
function editablePointType(d){
 return d&&d.orientation!=='vertical'&&(isPathType(d)||d.shapeType!=='box'&&!d.textOnPath&&d.textPath?.data?.type!==2)&&(!d.warp?.style||d.warp.style==='none')
}
function typeRunAt(runs,index){
 let offset=0;
 for(const run of runs||[]){
  offset+=run.length;
  if(index<offset)return run.style
 }
 return runs?.at(-1)?.style
}
function typeSelection(data,field){
 const value=field.value;
 let a=field.selectionStart,b=field.selectionEnd;
 if(a===b&&a&&value[a-1]!=='\n')a--;
 const style={...data.style,...typeRunAt(data.styleRuns,a)};
 const p={...data.paragraphStyle,...typeRunAt(data.paragraphStyleRuns,field.selectionStart)};
 const t=psdTextControls({...data,style,styleRuns:undefined});
 const scale=Math.hypot(data.transform[2],data.transform[3])||1;
 return {...t,italic:!!style.fauxItalic,underline:!!style.underline,strike:!!style.strikethrough,
   align:p.justification||'left',leading:!style.autoLeading&&style.leading?+(style.leading*scale).toFixed(4):'',
   shift:+((style.baselineShift||0)*scale).toFixed(4),face:style.font?.name}
}

let systemTypeFamilies;
const systemTypeFaces=new Map();
async function addTypeFamilies(select){
 if(!host)return;
 try{
  const names=await (systemTypeFamilies??=callMac('fontFamilies'));
  if(!select.isConnected||!Array.isArray(names))return;
  const existing=new Set([...select.options].map(o=>o.value));
  const group=document.createElement('optgroup');group.label='本机字体';
  for(const name of names)if(!existing.has(name))group.append(new Option(name,name));
  select.append(group)
 }catch{systemTypeFamilies=null}
}
async function loadTypeFace(font,bold){
 const key=font+'|'+bold;
 if(!host||Object.hasOwn(psdFontNames,font)||systemTypeFaces.has(key))return;
 try{
  const family=psdLocalFaces.get(font)?.family||font;
  const face=await callMac('fontFaceForFamily',{family,bold,italic:false});
  systemTypeFaces.set(key,face);
  if(face?.name)psdLocalFaces.set(face.name,face)
 }catch{ /* Canvas can still use a family name. */ }
}
function changeTypeStyle(data,style,key,value){
 const [a,b,c,d]=data.transform,sx=Math.hypot(a,b)||1,sy=Math.hypot(c,d)||1;
 const size=style.fontSize||12;
 switch(key){
  case 'typeColor':return {fillColor:psdTextStyle({size,spacing:0,color:value}).fillColor};
  case 'typeBold':case 'typeFont':{
   const t=psdTextControls({...data,style,styleRuns:undefined});
   const font=key==='typeFont'?value:t.font,bold=key==='typeBold'?value:t.bold;
   const face=systemTypeFaces.get(font+'|'+bold);
   const formatted=psdTextStyle({...t,font,bold});
   return face?.name?{font:{name:face.name},fauxBold:bold&&!/bold|heavy|black/i.test(face.name)}:
     {font:formatted.font,fauxBold:formatted.fauxBold}
  }
  case 'typeItalic':return {fauxItalic:value};
  case 'typeUnderline':return {underline:value};
  case 'typeStrike':return {strikethrough:value};
  case 'typeLeading':return {autoLeading:value==='',leading:value===''?0:value/sy};
  case 'typeShift':return {baselineShift:value/sy};
  case 'typeSize':return {fontSize:value/sy/(style.verticalScale||1)};
  case 'typeSpacing':return {tracking:round(value*1000/(size*sx*(style.horizontalScale||1)))}
 }
}

function formatTypeRange(data,key,value,start,end){
 if(key==='typePathOffset')return {...data,pathOffset:Number(value)};
 if(key==='typePathFull')return {...data,pathFull:!!value};
 if(key==='typePathReverse')return {...data,pathReverse:!!value};
 const text=data.text.replace(/[\u0003\r]/g,'\n');
 if(key==='typeAlign'||key==='typeLeading'){
  // Paragraph styles include the terminating return, not the next paragraph.
  const last=end>start?end-1:start;
  start=text.slice(0,start).lastIndexOf('\n')+1;
  const br=text.indexOf('\n',last);
  end=br<0?text.length:br+1;
 }else if(start===end){start=0;end=text.length}
 const all=!start&&end===text.length;
 if(key==='typeAlign'){
  let pos=0;
  const paragraphs=text.split('\n').map((line,i,lines)=>{
   const length=line.length+(i+1<lines.length?1:0);
   const style=typeRunAt(data.paragraphStyleRuns,pos)||{};
   const chosen=all||pos>=start&&(pos<end||start===end);
   pos+=length;
   return {length,style:chosen?{...style,justification:value}:style}
  });
  return {...data,paragraphStyle:all?{...data.paragraphStyle,justification:value}:data.paragraphStyle,
   paragraphStyleRuns:paragraphs}
 }
 // Native offsets count UTF-16 units. Keep surrogate pairs intact even when
 // a range was set programmatically in the middle of an emoji.
 const insidePair=i=>i>0&&i<text.length&&text.codePointAt(i-1)>0xffff;
 if(insidePair(start))start--;
 if(insidePair(end))end++;
 const base=data.style||{},change=style=>changeTypeStyle(data,style,key,value);
 const next={...data};
 if(all)next.style={...base,...change({...base,...data.styleRuns?.[0]?.style})};
 if(all&&!data.styleRuns?.length)return next;
 const runs=[];let pos=0;
 const push=(length,style)=>{if(length>0)runs.push({length,style})};
 function section(length,style){
  const right=Math.min(text.length,pos+length);
  const a=Math.max(pos,start),b=Math.min(right,end);
  if(a>=b)push(right-pos,style);
  else{
   push(a-pos,style);
   push(b-a,{...style,...change({...base,...style})});
   push(right-b,style)
  }
  pos=right
 }
 for(const run of data.styleRuns||[])section(run.length,run.style);
 if(pos<text.length)section(text.length-pos,{});
 next.styleRuns=runs;
 return next
}

// A native textarea provides IME, accessibility and clipboard behavior. Its
// uniform font metrics cannot represent mixed PSD runs, so paint the selection
// and place the caret using the same measurements as the document renderer.
function typeX(line,index){
 for(const r of line.runs){
  if(index<=r.start)return r.x;
  const count=index-r.start;
  if(count>=r.value.length)continue;
  if(!r.offsets){
   const g=ctx(cn(1,1));g.font=r.font;g.letterSpacing=r.spacing+'px';
   r.offsets=new Map();r.measure=g
  }
  if(!r.offsets.has(count))r.offsets.set(count,r.measure.measureText(r.value.slice(0,count)).width);
  return r.x+r.offsets.get(count)*r.sx
 }
 return line.right
}
function typeHit(s,event){
 const rect=stage.getBoundingClientRect();
 const p=s.typeMatrix.inverse().transformPoint({x:event.clientX-rect.left,y:event.clientY-rect.top});
 if(s.pathGlyphs)return pathTypeHit(s,p);
 const dist=l=>Math.abs(p.y-(l.top+l.bottom)/2);
 const l=s.lines.reduce((a,b)=>dist(a)<dist(b)?a:b);
 let lo=l.start,hi=l.end;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(p.x>(typeX(l,mid)+typeX(l,mid+1))/2)lo=mid+1;
  else hi=mid
 }
 // Snap emoji, combining marks and joined sequences to a grapheme edge.
 if(lo>l.start&&lo<l.end&&Intl.Segmenter){
  s.segmenter??=new Intl.Segmenter();
  l.graphemes??=s.segmenter.segment(s.field.value.slice(l.start,l.end));
  const glyph=l.graphemes.containing(lo-l.start);
  if(glyph&&glyph.index!==lo-l.start){
   const a=l.start+glyph.index,b=a+glyph.segment.length;
   return p.x<(typeX(l,a)+typeX(l,b))/2?a:b
  }
 }else if(lo>0&&s.field.value.codePointAt(lo-1)>0xffff)lo++;
 return lo
}
function bindTypeSelection(s){
 const {field}=s;
 field.onpointerdown=e=>{
  if(e.button!==0||!s.typeMatrix||s.composing)return;
  e.preventDefault();
  const pos=typeHit(s,e);
  s.dragStart=e.shiftKey?(field.selectionDirection==='backward'?field.selectionEnd:field.selectionStart):pos;
  field.focus({preventScroll:true});field.setPointerCapture(e.pointerId);
  field.onpointermove(e)
 };
 field.onpointermove=e=>{
  if(s.dragStart==null||!s.typeMatrix)return;
  const a=s.dragStart,b=typeHit(s,e);
  field.setSelectionRange(Math.min(a,b),Math.max(a,b),a>b?'backward':'forward');
  paintTypeSelection(s)
 };
 field.onlostpointercapture=field.onpointerup=()=>{
  if(inlineEdit===s&&s.dragStart!=null)syncTypeSettings(s);
  s.dragStart=null
 };
 field.ondblclick=e=>{
  if(!s.typeMatrix||!Intl.Segmenter)return;
  const pos=Math.min(typeHit(s,e),field.value.length-1);
  const word=new Intl.Segmenter(undefined,{granularity:'word'}).segment(field.value).containing(pos);
  if(word)field.setSelectionRange(word.index,word.index+word.segment.length)
 };
 field.onselect=field.onkeyup=field.onselectionchange=()=>{
  if(inlineEdit!==s)return;
  if(document.activeElement===field&&!s.composing)syncTypeSettings(s);
  paintTypeSelection(s)
 }
}
function paintTypeSelection(s){
 const overlay=s.overlay;
 overlay.replaceChildren();
 if(!s.typeMatrix)return;
 const a=s.field.selectionStart,b=s.field.selectionEnd;
 const width=Math.max(.4,1.5/Math.max(.01,Math.hypot(s.typeMatrix.a,s.typeMatrix.b)));
 if(s.pathGlyphs)return paintPathSelection(s,a,b,width);
 for(const line of s.lines){
  if(a>line.end||b<line.start)continue;
  const left=typeX(line,a),right=typeX(line,b);
  const highlight=document.createElement('span');
  if(a===b)highlight.className='typeCaret';
  Object.assign(highlight.style,{left:Math.min(left,right)+'px',top:line.top+'px',
   width:Math.max(width,Math.abs(right-left))+'px',height:(line.bottom-line.top)+'px'});
  overlay.append(highlight)
 }
}
function placeTypeSelection(s,matrix){
 const {field,l,overlay}=s,data=l.psdText||s.ranges;
 if(!field.value||!editablePointType(data)||field.value.length>16384||!Array.isArray(data.transform))return false;
 if(isPathType(data))return placePathSelection(s,data,matrix);
 s.pathGlyphs=null;
 if(s.measuredData!==data){
  s.lines=measurePointText(data);s.measuredData=data
 }
 const lines=s.lines,m=matrix.multiply(new DOMMatrix(data.transform));
 if(!Number.isFinite(m.inverse().a))return false;
 const x=Math.min(...lines.map(l=>Math.min(l.left,l.right)))-2,y=Math.min(...lines.map(l=>l.top))-1;
 const w=Math.max(4,Math.max(...lines.map(l=>Math.max(l.left,l.right)))-x+2);
 const h=Math.max(4,Math.max(...lines.map(l=>l.bottom))-y+1);
 s.typeMatrix=m;overlay.style.transform=m.toString();
 field.classList.add('typeMeasured');
 const first=lines[0].runs[0];
 Object.assign(field.style,{width:w+'px',height:h+'px',font:first?.font||l.text.size+'px sans-serif',
  textAlign:'left',letterSpacing:(first?.spacing||0)+'px',lineHeight:h/lines.length+'px',
  transform:m.translate(x,y).toString()});
 paintTypeSelection(s);
 return true
}
