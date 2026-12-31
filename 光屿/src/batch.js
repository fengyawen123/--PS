// A ZIP32 store archive keeps already-compressed image data intact. The desktop
// host limits each download to 128 MiB, so neither ZIP64 nor temporary files are needed.
const boardArchive = (() => {
  const maxSize = 128 * 1024 * 1024;
  const utf8 = new TextEncoder();
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  async function crc32(blob) {
    let crc = -1;
    for (let from = 0; from < blob.size; from += 1048576) {
      const bytes = new Uint8Array(await blob.slice(from, from + 1048576).arrayBuffer());
      for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    }
    return (crc ^ -1) >>> 0;
  }
  function safeName(raw, fallback) {
    let s = String(raw ?? '').normalize('NFC')
      .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g, '_')
      .replace(/^[.\s]+|[.\s]+$/g, '');
    // Reserve space for extensions and duplicate suffixes even with four-byte characters.
    s = Array.from(s).slice(0, 55).join('').replace(/[.\s]+$/g, '');
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(s)) s = '_' + s;
    return s || fallback;
  }
  function uniqueName(used, title, ext) {
    const base = safeName(title, '画板');
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = base + '-' + i;
    used.add(name.toLowerCase());
    return utf8.encode(name + '.' + ext);
  }
  function header(filename, size, crc, date, time, offset) {
    const directory = offset !== undefined;
    const length = directory ? 46 : 30;
    const view = new DataView(new ArrayBuffer(length + filename.length));
    const u16 = (p, v) => view.setUint16(p, v, true);
    const u32 = (p, v) => view.setUint32(p, v, true);
    u32(0, directory ? 0x02014b50 : 0x04034b50);
    if (directory) {
      u16(4, 20); // version made by
      u32(42, offset);
    }
    const p = directory ? 6 : 4;
    u16(p, 20);
    u16(p + 2, 0x0800); // filename uses UTF-8
    u16(p + 4, 0); // ZIP_STORED
    u16(p + 6, time);
    u16(p + 8, date);
    u32(p + 10, crc);
    u32(p + 14, size);
    u32(p + 18, size);
    u16(p + 22, filename.length);
    new Uint8Array(view.buffer, length).set(filename);
    return view.buffer;
  }
  async function encode(b, format, quality, report) {
    if (!validSize(b.w, b.h)) throw Error('尺寸超出限制，请调整画板大小。');
    if (format === 'psd') {
      const result = await exportPSD(b);
      report.push(...result.report);
      return result.blob;
    }
    const c = cn(b.w, b.h);
    try {
      const g = ctx(c);
      paintStack(g,b);
      if (format === 'jpeg') {
        g.globalCompositeOperation = 'destination-over';
        g.fillStyle = '#fff';
        g.fillRect(0, 0, b.w, b.h);
      }
      return await encodePixels(c, format, quality);
    } finally {
      // Release the bitmap before allocating a canvas for the next board.
      c.width = c.height = 0;
    }
  }
  async function build(items, format, quality, onProgress, report = []) {
    if (!items.length) throw Error('请至少选择一个画板。');
    if (items.length > 65534) throw Error('画板数量过多，请分批导出。');
    if (format === 'jpg') format = 'jpeg';
    if (!['png', 'jpeg', 'webp', 'psd'].includes(format)) throw Error('不支持此导出格式。');
    const ext = format === 'jpeg' ? 'jpg' : format;
    const used = new Set(), entries = [], directory = [];
    const now = new Date();
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    let offset = 0, dirSize = 0;
    for (const [i, b] of items.entries()) {
      await onProgress?.(i + 1, items.length);
      const name = uniqueName(used, b.title, ext);
      let blob;
      try { blob = await encode(b, format, quality, report); }
      catch (e) { throw Error('画板「' + b.title + '」导出失败。' + e.message); }
      if (offset + dirSize + blob.size + 76 + name.length * 2 + 22 > maxSize)
        throw Error('压缩包超过 128 MiB，请在导出窗口减少勾选的画板，分批导出。');
      const crc = await crc32(blob);
      const local = header(name, blob.size, crc, date, time);
      const central = header(name, blob.size, crc, date, time, offset);
      entries.push(local, blob);
      directory.push(central);
      offset += local.byteLength + blob.size;
      dirSize += central.byteLength;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, items.length, true);
    end.setUint16(10, items.length, true);
    end.setUint32(12, dirSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...entries, ...directory, end.buffer], { type: 'application/zip' });
  }
  return { build, safeName, encode };
})();

async function makeBoardZip(items, format = 'png', quality = .93, onProgress, report = []) {
  return boardArchive.build(items, format, quality, onProgress, report);
}

async function saveBoardZip(items, options) {
  try {
    const report = [];
    const archive = await makeBoardZip(items, options.format, +options.quality / 100, async (i, count) => {
      progress('正在导出画板 ' + i + ' / ' + count);
      await delayPaint();
    }, report);
    if (report.length && !confirmPsdExport(report, [], true)) return;
    progress('正在保存 ZIP 文件…');
    const fileName = boardArchive.safeName(options.name.replace(/\.zip$/i, ''), '全部画板') + '.zip';
    if (await download(archive, fileName)) toast('已导出 ' + items.length + ' 个画板');
  } catch (e) { alert(e.message); }
  finally { progress(); }
}

function batchDialog() {
  const items = [...boards];
  if (!items.length) return toast('请先创建画板。');
  const formats = { png: 'PNG · 支持透明', jpeg: 'JPG · 白色背景', webp: 'WebP · 支持透明', psd: 'PSD · 分层副本' };
  const choices = items.map((b, i) =>
    '<label style="min-height:30px"><input type="checkbox" data-board-choice="' + i + '" checked>' +
    '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(b.title) +
    '</span><small>' + b.w + ' × ' + b.h + '</small></label>').join('');
  dialog('批量导出画板', input('压缩包名', 'name', boardArchive.safeName(doc.name, '未命名') + '-画板', 'text', 'maxlength="80"') +
    select('文件格式', 'format', formats, 'png') + input('质量 (%)', 'quality', 93, 'number', 'min="1" max="100"') +
    '<label><input type="checkbox" id="batchAll" checked><span style="flex:1">全选</span><small id="batchCount"></small></label>' +
    '<div style="overflow:auto;max-height:23vh;border-top:1px solid var(--border);padding-top:6px">' + choices + '</div>' +
    '<p id="batchNote"></p>', values => {
      const selected = picks.filter(t => t.checked).map(t => items[+t.dataset.boardChoice]);
      if (!selected.length) return false;
      saveBoardZip(selected, values);
    }, '导出 ZIP');
  const picks = $$('#fields [data-board-choice]'), all = $('#batchAll'), format = $('#fields [name=format]');
  const update = () => {
    const count = picks.filter(t => t.checked).length;
    all.checked = count === picks.length;
    all.indeterminate = count > 0 && count < picks.length;
    $('#batchCount').textContent = '已选 ' + count + ' / ' + picks.length;
    $('#submit').disabled = !count;
  };
  all.onchange = () => { picks.forEach(t => t.checked = all.checked); update(); };
  picks.forEach(t => t.onchange = update);
  modal.addEventListener('close', () => { $('#submit').disabled = false; }, { once: true });
  format.onchange = () => {
    const quality = $('#fields [name=quality]');
    quality.parentElement.hidden = quality.disabled = ['png', 'psd'].includes(format.value);
    $('#batchNote').textContent = format.value === 'psd'
      ? '每个画板单独生成 PSD，保留图层组、常规横排文字和蒙版。复杂文字、调色和羽化可能写入像素。'
      : '各画板按原尺寸合并可见图层，打包为一个 ZIP。同名文件自动编号。';
  };
  update();
  format.onchange();
}
