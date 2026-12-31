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

// Re-render only when a cached channel is absent or the user changes the
// actual text. Honor point alignment, per-run tracking and affine transforms.
function psdRenderPoint(data) {
  const [a,b,c,d,tx,ty] = data.transform;
  const t = data.text.replace(/\u0003/g, '\n');
  if (t.length > 16384) throw Error('文字过长，请缩短内容');
  const canvas = cn(1,1), g = ctx(canvas), lines = [[]];
  let start = 0;
  function segment(end, style) {
    const parts = t.slice(start, end).split('\n');
    for (const [i,value] of parts.entries()) {
      if (i) lines.push([]);
      if (value) lines.at(-1).push({ value, style });
    }
    start = end;
  }
  for (const run of data.styleRuns || []) {
    if (start >= t.length) break;
    if (run.length > 0) segment(start + run.length, { ...data.style, ...run.style });
  }
  if (start < t.length) segment(t.length, data.style || {});
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, base = 0;
  function include(x,y) {
    const u = a*x + c*y + tx, v = b*x + d*y + ty;
    x0 = Math.min(x0,u); y0 = Math.min(y0,v);
    x1 = Math.max(x1,u); y1 = Math.max(y1,v);
  }
  for (const [index,line] of lines.entries()) {
    const paragraph = { ...data.paragraphStyle, ...data.paragraphStyleRuns?.[index]?.style };
    const align = paragraph.justification === 'right' ? 1 : paragraph.justification === 'center' ? .5 : 0;
    let advance = 0;
    for (const r of line) {
      const s = r.style, size = clamp(s.fontSize || 12, .1, 12000);
      const face = String(s.font?.name || 'Arial').replace(/["\\\x00-\x1f]/g, '');
      // PSD uses PostScript names, but CoreText and Canvas use family names.
      const local=psdLocalFaces.get(face);
      const family = local?.family || ({ PingFangSC: 'PingFang SC', STSongti: 'Songti SC',
        NotoSansSC: 'Noto Sans SC', ArialMT: 'Arial' })[face.split('-')[0]] || face.split('-')[0];
      const weight = s.fauxBold || /bold|black|heavy/i.test(local?.full||face) ? 700 : 400;
      g.font = (s.fauxItalic ? 'italic ' : '') + weight + ' ' + size + 'px "' + face + '","' + family + '",sans-serif';
      r.font = g.font;
      r.spacing = (s.tracking || 0) * size / 1000;
      g.letterSpacing = r.spacing + 'px';
      r.sx = s.horizontalScale || 1; r.sy = s.verticalScale || 1;
      r.x = advance; r.y = base - (s.baselineShift || 0);
      r.m = g.measureText(r.value);
      advance += r.m.width * r.sx;
    }
    for (const r of line) {
      r.x -= align * (advance - line.at(-1).spacing);
      for (const dx of [-r.m.actualBoundingBoxLeft, r.m.actualBoundingBoxRight])
        for (const dy of [-r.m.actualBoundingBoxAscent, r.m.actualBoundingBoxDescent])
          include(r.x + dx*r.sx, r.y + dy*r.sy);
    }
    const s = line[0]?.style || data.style || {};
    base += s.leading && !s.autoLeading ? s.leading : (s.fontSize || 12) * (paragraph.autoLeading || 1.2);
  }
  const left = Math.floor(x0) - 1, top = Math.floor(y0) - 1;
  const w = Math.ceil(x1) - left + 1, h = Math.ceil(y1) - top + 1;
  if (!validSize(w,h)) throw Error('文字图层过大或内容为空，请检查文字和字号');
  canvas.width = w; canvas.height = h;
  const transform = [a,b,c,d,tx-left,ty-top];
  for (const line of lines) for (const r of line) {
    g.setTransform(...transform);
    g.translate(r.x,r.y); g.scale(r.sx,r.sy);
    g.font = r.font; g.letterSpacing = r.spacing + 'px';
    g.fillStyle = psdTextColor(r.style.fillColor);
    g.fillText(r.value,0,0);
  }
  return { src: canvas, left, top, psdText: { ...data, transform } };
}

function psdReadText(item, src, warnings) {
  if (typeof item.text?.text !== 'string') return { src };
  const { transform, ...rest } = item.text;
  const left = item.left || 0, top = item.top || 0;
  const m = Array.isArray(transform) && transform.length === 6 && transform.every(Number.isFinite)
    ? transform.slice() : [1,0,0,1,left,top];
  const data = { ...rest, transform: m };
  const text = psdTextControls(data);
  if (!src?.width || !src.height) {
    try {
      const p = psdRenderPoint(data);
      warnings.add('缺少缓存的文字已用本机字体重绘，排版可能略有差异');
      return { src: p.src, text, psdText: p.psdText,
        offsetX: m[4] || m[5] ? p.left - left : 0,
        offsetY: m[4] || m[5] ? p.top - top : 0 };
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
  if (!old || old.orientation === 'vertical' || old.shapeType === 'box' ||
      old.textOnPath || (old.warp?.style && old.warp.style !== 'none')) return null;
  const next = psdTextStyle(text), changes = {};
  const [a,b,c,d,tx,ty] = old.transform;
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
  const anchor = fromLocal(l).transformPoint({ x: tx, y: ty });
  const { src, psdText } = psdRenderPoint(updated);
  const [sx,sy] = [src.width / l.src.width, src.height / l.src.height];
  const w = Math.max(1,round(l.w * (l.q % 2 ? sy : sx)));
  const h = Math.max(1,round(l.h * (l.q % 2 ? sx : sy)));
  const nextAnchor = fromLocal({ ...l, x:0, y:0, w,h,src })
    .transformPoint({ x:psdText.transform[4], y:psdText.transform[5] });
  return { src, text, psdText, name: text.value.trim().slice(0,36),
    x: round(anchor.x - nextAnchor.x), y: round(anchor.y - nextAnchor.y) };
}

function psdWriteText(l, item, warnings) {
  if (!l.text) return;
  if (l.levels || l.filter !== 'none' || l.adj.some(Boolean)) {
    warnings.add('调色或滤镜处理过的文字将导出为像素图层');
    return;
  }
  let data = l.psdText;
  if (data?.orientation === 'vertical' || data?.textOnPath) {
    // ag-psd cannot safely write vertical type or reconstruct path resources.
    warnings.add('竖排或路径文字将导出为像素图层，请用光屿项目保留原文字');
    return;
  }
  if (!data) {
    const t = l.text, g = ctx(cn(1,1));
    g.font = (t.bold ? 700 : 400) + ' ' + t.size + 'px "' + t.font + '",sans-serif';
    g.textBaseline = 'middle';
    const baseline = g.measureText(t.value.split('\n')[0] || 'Hg').alphabeticBaseline;
    // textLayer() centers the first line at 0.53 * line height.
    const y = .53 * 1.3 * t.size - (Number.isFinite(baseline) ? baseline : -.35 * t.size);
    data = { text: t.value, shapeType: 'point', antiAlias: 'smooth',
      transform: [1,0,0,1,l.src.width/2,y], paragraphStyle: { justification: 'center' },
      style: { ...psdTextStyle(t), autoLeading: false, leading: t.size * 1.3 } };
  }
  const m = fromLocal({ ...l, x:item.left, y:item.top }).multiply(new DOMMatrix(data.transform));
  item.text = { ...data, style:psdExportStyle(data.style),
    styleRuns:data.styleRuns?.map(r=>({...r,style:psdExportStyle(r.style)})), transform: [m.a,m.b,m.c,m.d,m.e,m.f] };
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
