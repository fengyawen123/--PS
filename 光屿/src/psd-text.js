// The Photoshop text transform maps a baseline to document pixels. Store its
// translation relative to the source bitmap so artboard changes, duplicates
// and transforms don't require modifying any shared text descriptors.
const psdFontNames = {
  Arial: ['ArialMT', 'Arial-BoldMT'],
  Georgia: ['Georgia', 'Georgia-Bold'],
  monospace: ['Menlo-Regular', 'Menlo-Bold'],
  'PingFang SC': ['PingFangSC-Regular', 'PingFangSC-Semibold'],
  'Songti SC': ['STSongti-SC-Regular', 'STSongti-SC-Bold']
};
function psdTextFonts(l) {
  const name = l?.text?.font;
  if (!name || Object.hasOwn(fonts, name)) return fonts;
  // opts() uses the keys and values as HTML.
  return { ...fonts, [esc(name)]: esc(name) };
}
function psdTextUnchanged(a, b) {
  return ['value', 'color', 'size', 'spacing', 'font', 'bold'].every(k => a[k] === b[k]);
}
function psdTextColor(c) {
  let rgb;
  if (c && 'r' in c) rgb = [c.r, c.g, c.b];
  else if (c && 'c' in c) rgb = [c.c, c.m, c.y].map(v => (255 - v) * (1 - c.k / 255));
  else rgb = Array(3).fill(c?.k ?? 0);
  return '#' + rgb.map(v => clamp(round(v) || 0, 0, 255).toString(16).padStart(2, '0')).join('');
}
function psdTextStyle(t) {
  const pair = Object.hasOwn(psdFontNames, t.font) && psdFontNames[t.font];
  const name = pair ? pair[+!!t.bold] : t.font;
  const rgb = parseInt(t.color.slice(1), 16);
  return {
    font: { name }, fontSize: t.size, fauxBold: !!t.bold && !/bold|black|heavy/i.test(name),
    fillColor: { r: rgb >> 16, g: rgb >> 8 & 255, b: rgb & 255 },
    tracking: round(t.spacing / t.size * 1000)
  };
}
function psdTextControls(data) {
  const s = { ...data.style, ...data.styleRuns?.[0]?.style };
  const [a,b,c,d] = data.transform;
  const name = String(s.font?.name || 'Arial').replace(/["<>\\&\x00-\x1f]/g, '').slice(0, 180);
  const font = Object.keys(psdFontNames).find(k => psdFontNames[k].includes(name)) || name || 'Arial';
  const size = (s.fontSize || 12) * Math.hypot(c,d) * (s.verticalScale || 1);
  const spacing = (s.tracking || 0) * (s.fontSize || 12) * Math.hypot(a,b) * (s.horizontalScale || 1) / 1000;
  return {
    value: data.text.replace(/\r\n?|\u0003/g, '\n'), font, bold: !!s.fauxBold || /bold|black|heavy/i.test(name),
    size: clamp(+size.toFixed(5), 1, 3000), spacing: clamp(+spacing.toFixed(5), -500, 500),
    color: psdTextColor(s.fillColor)
  };
}

// The canvas, text caret and range highlight share a baseline and the same
// run measurements. Keep positions in type space until the final transform.
function measurePointText(data) {
  const t = data.text.replace(/[\r\u0003]/g,'\n');
  if(t.length>16384)throw Error('文字过长，请缩短内容');
  const lines=[{start:0,runs:[]}],g=ctx(cn(1,1));
  let pos=0;
  function segment(end,style){
    for(const [i,value] of t.slice(pos,end).split('\n').entries()){
      if(i)lines.push({start:++pos,runs:[]});
      const line=lines.at(-1);
      line.style??=style;
      if(value)line.runs.push({start:pos,value,style});
      pos+=value.length;
    }
  }
  for(const run of data.styleRuns||[]){
    if(pos>=t.length)break;
    if(run.length>0)segment(pos+run.length,{...data.style,...run.style})
  }
  if(pos<t.length)segment(t.length,data.style||{});
  let base=0,paragraphEnd=0,paragraphIndex=0;
  for(const [index,line] of lines.entries()){
    line.end=(lines[index+1]?.start??(t.length+1))-1;
    // Soft returns advance a line but can stay inside one PSD paragraph.
    const paragraphs=data.paragraphStyleRuns;
    while(paragraphIndex+1<paragraphs?.length &&
      line.start>=paragraphEnd+paragraphs[paragraphIndex].length)
      paragraphEnd+=paragraphs[paragraphIndex++].length;
    const paragraph={...data.paragraphStyle,...paragraphs?.[paragraphIndex]?.style};
    const align=paragraph.justification==='right'?1:paragraph.justification==='center'?.5:0;
    const fallback=line.style||data.style||{};
    let advance=0,leading=0,asc=0,desc=0;
    for(const r of line.runs){
      const s=r.style, size=clamp(s.fontSize||12,.1,12000);
      const face=String(s.font?.name||'Arial').replace(/["\\\x00-\x1f]/g,'');
      const local=psdLocalFaces.get(face);
      const family=local?.family||({PingFangSC:'PingFang SC',STSongti:'Songti SC',
        NotoSansSC:'Noto Sans SC',ArialMT:'Arial'})[face.split('-')[0]]||face.split('-')[0];
      const weight=s.fauxBold||/bold|black|heavy/i.test(local?.full||face)?700:400;
      g.font=(s.fauxItalic?'italic ':'')+weight+' '+size+'px "'+face+'","'+family+'",sans-serif';
      r.font=g.font;r.spacing=(s.tracking||0)*size/1000;
      g.letterSpacing=r.spacing+'px';
      r.sx=s.horizontalScale||1;r.sy=s.verticalScale||1;
      r.x=advance;r.y=base-(s.baselineShift||0);
      r.m=g.measureText(r.value);advance+=r.m.width*r.sx;
      leading=Math.max(leading,s.leading&&!s.autoLeading?s.leading:size*r.sy*(paragraph.autoLeading||1.2));
      asc=Math.max(asc,Math.max(.8*size,r.m.actualBoundingBoxAscent)*r.sy+base-r.y);
      desc=Math.max(desc,Math.max(.2*size,r.m.actualBoundingBoxDescent)*r.sy+r.y-base);
    }
    const last=line.runs.at(-1),size=fallback.fontSize||12;
    const left=-align*(advance-(last?last.spacing*last.sx:0));
    // Explicit leading is the baseline distance from the previous line.
    // With automatic leading keep room for a larger preceding line too.
    const step=leading||(fallback.leading&&!fallback.autoLeading?fallback.leading:size*(paragraph.autoLeading||1.2));
    const manual=line.runs.length?line.runs.some(r=>r.style.leading&&!r.style.autoLeading):
      fallback.leading&&!fallback.autoLeading;
    if(index){
      const prev=lines[index-1];
      const delta=manual?step:Math.max(step,prev.bottom-base+asc);
      base+=delta;
      for(const r of line.runs)r.y+=delta
    }
    for(const r of line.runs)r.x+=left;
    Object.assign(line,{base,align,left,right:left+advance,top:base-(asc||size*.8),bottom:base+(desc||size*.2)});
  }
  return lines
}
function psdRenderPoint(data) {
  const [a,b,c,d,tx,ty]=data.transform,lines=isPathType(data)?measurePathType(data):measurePointText(data);
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  function include(x,y){
    const u=a*x+c*y+tx,v=b*x+d*y+ty;
    x0=Math.min(x0,u); y0=Math.min(y0,v);
    x1=Math.max(x1,u); y1=Math.max(y1,v)
  }
  for(const line of lines)for(const r of line.runs){
    if(r.clipped)continue;
    const cos=Math.cos(r.angle||0),sin=Math.sin(r.angle||0);
    const bound=(x,y)=>include(r.x+x*r.sx*cos-y*r.sy*sin,r.y+x*r.sx*sin+y*r.sy*cos);
    for(const dx of [-r.m.actualBoundingBoxLeft,r.m.actualBoundingBoxRight])
      for(const dy of [-r.m.actualBoundingBoxAscent,r.m.actualBoundingBoxDescent])
        bound(dx,dy);
    r.rules=[];
    const size=r.style.fontSize||12;
    if(r.style.underline)r.rules.push(size*.1);
    if(r.style.strikethrough)r.rules.push(-size*.3);
    for(const y of r.rules)for(const x of [0,r.m.width])
      for(const dy of [0,Math.max(1,size*.06)])bound(x,y+dy)
  }
  if(!Number.isFinite(x0)&&lines.overflow)throw Error('文字超出路径，请减小字号或调整偏移');
  const left=Math.floor(x0)-1,top=Math.floor(y0)-1;
  const w=Math.ceil(x1)-left+1,h=Math.ceil(y1)-top+1;
  if(!validSize(w,h))throw Error('文字图层过大或内容为空，请检查文字和字号');
  const canvas=cn(w,h),g=ctx(canvas);
  const transform=[a,b,c,d,tx-left,ty-top];
  for(const line of lines)for(const r of line.runs){
    if(r.clipped)continue;
    g.setTransform(...transform);
    g.translate(r.x,r.y);
    if(r.angle)g.rotate(r.angle);
    g.scale(r.sx,r.sy);
    g.font=r.font;g.letterSpacing=r.spacing+'px';
    g.fillStyle=psdTextColor(r.style.fillColor);
    g.fillText(r.value,0,0);
    for(const y of r.rules)g.fillRect(0,y,r.m.width,Math.max(1,(r.style.fontSize||12)*.06))
  }
  return {src:canvas,left,top,overflow:!!lines.overflow,psdText:{...data,transform}}
}

function psdReadText(item, src, warnings) {
  if (typeof item.text?.text !== 'string') return { src };
  const { transform, ...rest } = item.text;
  const left = item.left || 0, top = item.top || 0;
  const m = Array.isArray(transform) && transform.length === 6 && transform.every(Number.isFinite)
    ? transform.slice() : [1,0,0,1,left,top];
  const data = { ...rest, transform: m };
  const text = psdTextControls(data);
  if((data.textOnPath||data.textPath?.data?.type===2)&&!isPathType(data))
    warnings.add('缺少可读取的文字路径。已保留预览，改字会转换为横排点文字');
  if (!src?.width || !src.height) {
    try {
      const p = psdRenderPoint(data);
      warnings.add('缺少缓存的文字已用本机字体重绘，排版可能略有差异');
      const placed=isPathType(data)||m[4]||m[5];
      return { src: p.src, text, psdText: p.psdText,
        offsetX: placed ? p.left - left : 0,
        offsetY: placed ? p.top - top : 0 };
    } catch {
      warnings.add('部分文字缺少缓存且无法重绘，已保留可编辑文字');
      src = cn(1,1);
    }
  }
  m[4] -= left; m[5] -= top;
  return { src, text, psdText: data };
}

// Remap one text splice. PSD run lengths and textarea offsets both count
// UTF-16 units. The caret disambiguates edits inside repeated characters.
function psdTextRanges(source, value, caret) {
  const raw = source.text, prev = raw.replace(/\u0003|\r/g, '\n');
  if (prev === value) return source;
  const delta = value.length - prev.length;
  const limit = Math.min(prev.length, value.length, (caret ?? value.length) - Math.max(delta, 0));
  let start = 0, end = prev.length;
  while (start < limit && prev[start] === value[start]) start++;
  while (end > start && end + delta > start && prev[end-1] === value[end+delta-1]) end--;
  // Preserve soft returns outside the edit. A replacement inherits its first
  // character's style. Inserting at a caret inherits the preceding character,
  // or the next one at the beginning of a paragraph.
  const text = raw.slice(0,start) + value.slice(start,end+delta) + raw.slice(end);
  const inherit = end > start || !start || prev[start-1] === '\n' ? start : start-1;
  function walk(runs) {
    let index = 0, boundary = runs[0].length;
    return pos => {
      const oldPos = !delta || pos < start ? pos : pos >= end + delta ? pos - delta : inherit;
      while (oldPos >= boundary && index+1 < runs.length) boundary += runs[++index].length;
      return runs[index];
    };
  }
  let styleRuns, paragraphStyleRuns;
  if (source.styleRuns?.length) {
    const at = walk(source.styleRuns);
    styleRuns = [];
    let last, offset = 0;
    // Never create a run boundary between the two halves of a surrogate pair.
    for (const char of text) {
      const run = at(offset);
      if (run === last) styleRuns.at(-1).length += char.length;
      else styleRuns.push({ ...run, length:char.length });
      last = run;
      offset += char.length;
    }
  }
  if (source.paragraphStyleRuns?.length) {
    const at = walk(source.paragraphStyleRuns);
    let offset = 0;
    paragraphStyleRuns = value.split('\n').map((line,i,lines) => {
      const length = line.length + (i+1 < lines.length ? 1 : 0);
      const run = at(offset);
      offset += length;
      return { ...run, length };
    });
  }
  return { text, styleRuns, paragraphStyleRuns };
}

function psdEditText(l, text, ranges) {
  const old = l?.psdText;
  if (!editablePointType(old)) return null;
  const next = psdTextStyle(text), changes = {};
  const [a,b,c,d] = old.transform;
  const oldStyle = { ...old.style, ...old.styleRuns?.[0]?.style };
  if (text.font !== l.text.font || text.bold !== l.text.bold) {
    changes.font = next.font; changes.fauxBold = next.fauxBold;
  }
  if (text.color !== l.text.color) changes.fillColor = next.fillColor;
  if (text.size !== l.text.size)
    changes.fontSize = text.size / ((Math.hypot(c,d) || 1) * (oldStyle.verticalScale || 1));
  if (text.spacing !== l.text.spacing || (changes.fontSize && !old.styleRuns?.length))
    changes.tracking = round(text.spacing * 1000 / ((changes.fontSize || oldStyle.fontSize || 12) *
      (Math.hypot(a,b) || 1) * (oldStyle.horizontalScale || 1)));
  const mapped = ranges || psdTextRanges(old, text.value);
  const updated = { ...old, text: mapped.text, style: { ...old.style, ...changes },
    styleRuns: mapped.styleRuns?.map(r => ({ ...r, style: { ...r.style, ...changes } })),
    paragraphStyleRuns: mapped.paragraphStyleRuns, bounds: undefined, boundingBox: undefined };
  return layoutTypeLayer(l,updated,text);
}

function layoutTypeLayer(l,updated,text){
  const [,,,,tx,ty]=updated.transform;
  const anchor=fromLocal(l).transformPoint({x:tx,y:ty});
  const { src, psdText } = psdRenderPoint(updated);
  const [sx,sy] = [src.width / l.src.width, src.height / l.src.height];
  const w = Math.max(1,round(l.w * (l.q % 2 ? sy : sx)));
  const h = Math.max(1,round(l.h * (l.q % 2 ? sx : sy)));
  const nextAnchor = fromLocal({ ...l, x:0, y:0, w,h,src })
    .transformPoint({ x:psdText.transform[4], y:psdText.transform[5] });
  return { src, text, psdText, name: text.value.trim().slice(0,36),
    x: round(anchor.x - nextAnchor.x), y: round(anchor.y - nextAnchor.y) };
}

function psdWriteText(l, item, warnings, engine) {
  if (!l.text) return;
  if (l.levels || l.filter !== 'none' || l.adj.some(Boolean)) {
    warnings.add('调色或滤镜处理过的文字将导出为像素图层');
    return;
  }
  let data = l.psdText;
  const warning=pathTypeWarning(data,engine);
  if(warning) {
    warnings.add(warning);
    if(isPathType(data)&&data.orientation!=='vertical')storePathTypeMetadata(l,item,warnings);
    return
  }
  if (!data) data=initialTypeData(l);
  const m = fromLocal({ ...l, x:item.left, y:item.top }).multiply(new DOMMatrix(data.transform));
  const style=engine?s=>s:psdExportStyle;
  item.text = { ...data, style:style(data.style),
    styleRuns:data.styleRuns?.map(r=>({...r,style:style(r.style)})), transform: [m.a,m.b,m.c,m.d,m.e,m.f] };
}

// Font lookups are scoped to names in the document and stay on this Mac.
// Never replace an unavailable font with a different face on export.
const psdLocalFaces=new Map();
async function psdMatchFonts(items) {
  if(!host)return;
  const names=new Set();
  function visit(layers,depth=0) {
    if(depth>50)return;
    for(const l of layers) {
      if(l.children)visit(l.children,depth+1);
      const data=l.psdText||l.text;
      if(!data)continue;
      for(const style of [data.style,...(data.styleRuns||[]).map(r=>r.style)]){
        const name=style?.font?.name;
        if(typeof name==='string' && name.length && name.length<=255)names.add(name);
      }
    }
  }
  visit(items);
  if(!names.size || names.size>5000)return;
  try {
    const result=await callMac('fontFaces',{names:[...names]});
    for(const name of names)psdLocalFaces.set(name,Object.hasOwn(result,name)?result[name]:null);
  }catch(e){console.warn('无法核对字体',e.message)}
}
function psdFontNote(l) {
  if(!l?.psdText)return '';
  const style={...l.psdText.style,...l.psdText.styleRuns?.[0]?.style};
  const name=style.font?.name,face=psdLocalFaces.get(name);
  if(face===null)return '<p>本机缺少 '+esc(name)+'。未修改时保留原字形预览和字体名。改字前可先选择已安装字体。</p>';
  const note=face&&name!==face.name?'已匹配本机字体 '+esc(face.full)+'。':'';
  return '<p>'+note+'修改文字时，复杂段落和混排可能重新排版。</p>';
}
function psdExportStyle(style) {
  const face=psdLocalFaces.get(style?.font?.name);
  return face && face.name!==style.font.name ? {...style,font:{...style.font,name:face.name}} : style;
}
