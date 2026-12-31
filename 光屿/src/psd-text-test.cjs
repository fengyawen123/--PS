// Offline regression test. PSD_TEXT_FILE can be an existing PSD for an
// additional in-memory roundtrip. No source document is modified or saved.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');

async function test() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ offline: true });
    await page.goto(pathToFileURL(process.env.PSD_TEXT_HTML || join(__dirname, '../光屿图片编辑器.html')).href);
    await page.waitForSelector('.row', { timeout: 10000 });
    const file = process.env.PSD_TEXT_FILE;
    const result = await page.evaluate(async input => {
      const check = (condition, message) => { if (!condition) throw Error(message); };
      const same = (a,b) => a.length === b.length && a.every((v,i) => Math.abs(v-b[i]) < 1e-6);
      const hasInk = c => ctx(c).getImageData(0,0,c.width,c.height).data.some((v,i) => i%4 === 3 && v);
      const warnings = new Set();
      const title = textLayer({ value:'横版 A\n标题', size:32, font:'PingFang SC', bold:true, spacing:2, color:'#ff2266' }, 180,85);
      const record = { left:title.x, top:title.y, canvas:title.src, name:'标题' };
      psdWriteText(title,record,warnings);
      check(record.text.style.font.name === 'PingFangSC-Semibold', 'Native type font');
      check(record.text.transform[4] === title.x + title.w / 2, 'Centered baseline');
      check(record.text.transform[5] > title.y && record.text.transform[5] < title.y + 42, 'First baseline');
      const encode = (children,width,height) => agPsd.writePsdUint8Array({width,height,children}, {
        noBackground:true, invalidateTextLayers:true
      }).slice();
      const bytes = encode([record],360,180);
      const generated = agPsd.readPsd(bytes.buffer).children[0];
      const read = psdReadText(generated,generated.canvas,warnings);
      // PSD stores tracking in integer thousandths of an em.
      check(Math.abs(read.text.spacing-title.text.spacing) <= title.text.size/2000 + 1e-5, 'New type tracking');
      check(psdTextUnchanged(read.text,{...title.text,spacing:read.text.spacing}) && !!read.psdText,
        'New type attributes: '+JSON.stringify(read.text));
      check(!warnings.size && read.src === generated.canvas, 'Source bitmap must be retained');
      const fallback = psdReadText(generated,null,new Set());
      check(hasInk(fallback.src) && fallback.text.value === title.text.value, 'Uncached text');
      const turned = { ...title, w:title.h, h:title.w, q:1 };
      const rotated = { left:10, top:20 };
      psdWriteText(turned,rotated,warnings);
      check(same(rotated.text.transform.slice(0,4),[0,1,-1,0]), 'Rotated type matrix');
      for (const item of [{ orientation:'vertical' }, { textOnPath:{} }]) {
        const copy = {}, notes = new Set();
        psdWriteText({ ...title, psdText:item },copy,notes);
        check(!copy.text && notes.size === 1, 'Unsafe type should degrade with a notice');
      }
      const angled = {
        ...generated,
        text: {
          ...generated.text, text:'ABCD', transform:[1,0,-.12,.993,58.5,96.2],
          styleRuns:[{ length:2, style:{tracking:-20} }, { length:2, style:{tracking:40} }],
          paragraphStyle:{ justification:'left' }
        }
      };
      // Point type with a separately tracked closing quote, as found in a
      // multi-artboard banner. No access to a customer document is required.
      const mixed = {
        ...angled.text, text:'山野漫游”APP',
        styleRuns:[[3,-20],[1,-30],[1,-500],[3,-20]].map(([length,tracking])=>({length,style:{tracking}}))
      };
      const tracks = d => d.styleRuns?.map(r=>[r.length,r.style.tracking]);
      const verify = (d, expected, msg) => check(JSON.stringify(tracks(d))===JSON.stringify(expected),
        msg+' '+JSON.stringify(tracks(d)));
      const inserted = [[4,-20],[1,-30],[1,-500],[3,-20]];
      verify(psdTextRanges(mixed,'新山野漫游”APP'),inserted,'Insert before mixed title');
      verify(psdTextRanges(mixed,'山间漫游”APP'),tracks(mixed),'Equal-length replacement');
      verify(psdTextRanges(mixed,'山野游”APP'),[[2,-20],[1,-30],[1,-500],[3,-20]],'Delete');
      verify(psdTextRanges(mixed,'山野漫游记”APP'),[[3,-20],[2,-30],[1,-500],[3,-20]],'Insert inside');
      verify(psdTextRanges(mixed,'山野漫游”应用'),[[3,-20],[1,-30],[1,-500],[2,-20]],'Replace English');
      verify(psdTextRanges(mixed,'📱山野漫游”APP'),[[5,-20],[1,-30],[1,-500],[3,-20]],'UTF-16 insertion');
      const repeats={text:'QQ',styleRuns:[{length:1,style:{tracking:10}},{length:1,style:{tracking:30}}]};
      verify(psdTextRanges(repeats,'Q',0),[[1,30]],'Repeated letters at caret');
      const paragraphs=psdTextRanges({text:'A\u0003B',paragraphStyleRuns:[
        {length:2,style:{justification:'right'}},{length:1,style:{justification:'left'}}]},'A\n中\nB');
      check(paragraphs.text==='A\u0003中\nB' && paragraphs.paragraphStyleRuns.map(r=>r.length).join()==='2,2,1' &&
        paragraphs.paragraphStyleRuns[2].style.justification==='left','Soft breaks and paragraph runs');
      const mixedLayer=layer(generated.canvas,'Title',0,0,{psdText:mixed,text:psdTextControls(mixed)});
      start({...blankBoard('标题',480,220,'#223344'),layers:[mixedLayer]});
      startInline(mixedLayer);
      const field=document.querySelector('#inlineText');
      const splice=(start,end,value)=>{
        field.setRangeText(value,start,end,'end');
        field.dispatchEvent(new InputEvent('input',{bubbles:true}));
      };
      field.dispatchEvent(new CompositionEvent('compositionstart'));
      splice(0,0,'xin');
      splice(0,3,'新');
      field.dispatchEvent(new CompositionEvent('compositionend'));
      verify(mixedLayer.psdText,inserted,'IME insertion');
      splice(5,6,'');
      field.setRangeText('”',5,5,'end');
      field.dispatchEvent(new InputEvent('input',{inputType:'historyUndo',bubbles:true}));
      verify(mixedLayer.psdText,inserted,'Undo deletion of separately tracked character');
      splice(field.value.length,field.value.length,' 2');
      const ends=[[4,-20],[1,-30],[1,-500],[5,-20]];
      verify(mixedLayer.psdText,ends,'Separated inline edits');
      check(finishInline(true),'Commit mixed edit');
      await restore(new File([JSON.stringify(encodeProject())],'mixed.gy'));
      verify(doc.layers[0].psdText,ends,'Project roundtrip');
      const editedMixed=agPsd.readPsd(await (await exportPSD(doc)).blob.arrayBuffer()).children[0].text;
      verify(editedMixed,ends,'PSD mixed edit roundtrip');
      check(editedMixed.text==='新山野漫游”APP 2','PSD mixed edit content');
      verify(mixed,[[3,-20],[1,-30],[1,-500],[3,-20]],'Original descriptor mutated');
      const originals = [];
      let width = 360, height = 180;
      if (input) {
        const data = Uint8Array.fromBase64 ? Uint8Array.fromBase64(input) :
          Uint8Array.from(atob(input),c=>c.charCodeAt(0));
        const raw = agPsd.readPsd(data.buffer,{ useRawData:true, skipLinkedFilesData:true, skipThumbnail:true });
        width=raw.width; height=raw.height;
        const walk = children => children.forEach(i => {
          if (i.children) walk(i.children);
          if (i.text) originals.push({ ...i, canvas:agPsd.getLayerCanvas(i) });
        });
        walk(raw.children);
        check(originals.length, 'No type in supplied PSD');
      } else originals.push(angled);
      const copies = originals.map(i => {
        const x = psdReadText(i,i.canvas,warnings);
        check(x.text.value === i.text.text && x.src === i.canvas, 'Type or cache mismatch');
        check(Object.hasOwn(psdTextFonts(x), x.text.font), 'Font selection');
        const l = layer(i.canvas,'文字',i.left-90,i.top-50,{ text:x.text, psdText:JSON.parse(JSON.stringify(x.psdText)) });
        const out = { left:l.x+90, top:l.y+50, name:l.name, canvas:l.src };
        psdWriteText(l,out,warnings);
        check(same(out.text.transform,i.text.transform), 'Baseline moved across artboard');
        const edit = psdEditText(l,{...x.text,value:'A'+x.text.value.slice(1),color:'#1166ff'});
        check(edit && hasInk(edit.src), 'Point text redraw failed');
        const changed = { left:edit.x+90, top:edit.y+50, canvas:edit.src };
        psdWriteText({ ...l, ...edit, w:edit.src.width, h:edit.src.height },changed,warnings);
        check(same(changed.text.transform,i.text.transform), 'Edit moved baseline or lost original skew');
        check(changed.text.text === edit.text.value && changed.text.style.fillColor.b === 255, 'Edit discarded');
        check(edit.psdText.styleRuns?.length === i.text.styleRuns?.length, 'Style runs lost on edit');
        check(psdEditText(l,{...x.text,value:'修改后的另一段标题'}).src.width>1,'Longer title');
        return out;
      });
      const reopened = agPsd.readPsd(encode(copies,width,height).buffer);
      reopened.children.forEach((r,i) => {
        const t = r.text, source = originals[i].text;
        check(same(t.transform,source.transform), 'Roundtrip type transform');
        check(t.style.font.name === source.style.font.name && t.style.fontSize === source.style.fontSize, 'Roundtrip font');
        check(t.text === source.text, 'Roundtrip content');
        const runs = d => JSON.stringify(d.styleRuns?.map(x => [x.length,x.style.tracking]));
        check(runs(t) === runs(source), 'Roundtrip tracking');
      });
      check(!warnings.size,[...warnings].join(' / '));
      // Exercise the actual editor, including project persistence, selecting
      // imported fonts, zero-change confirmation and editing via the form.
      const saved = await importPSD(encode(copies,width,height).buffer,'排版测试');
      openWorkspace(saved.boards,saved.active);
      await restore(new File([JSON.stringify(encodeProject())],'排版测试.gy'));
      check(doc.layers.length === originals.length, 'Layer count after project save');
      for (const [i,l] of doc.layers.entries()) {
        const src = l.src, descriptor = l.psdText;
        check(descriptor && descriptor.text === originals[i].text.text, 'Project lost descriptor');
        editText(l);
        const form = document.querySelector('#form');
        check(modal.open && form.checkValidity() && form.elements.font.value === l.text.font,
          'Imported font, fractional size or negative spacing rejected');
        form.requestSubmit();
        check(!modal.open && src === l.src && descriptor === l.psdText, 'Unchanged confirmation reflowed text');
        editText(l);
        form.elements.value.value = 'B' + l.text.value.slice(1);
        form.requestSubmit();
        check(!modal.open && src !== l.src && l.psdText.text.startsWith('B'), 'Editor form change failed');
      }
      const exported = await exportPSD(doc);
      const edited = agPsd.readPsd(await exported.blob.arrayBuffer());
      edited.children.forEach((item,i) => {
        check(item.text.text === doc.layers[i].text.value,'Editor PSD reverted a text edit');
        check(same(item.text.transform,originals[i].text.transform),'Editor PSD lost skew or baseline');
      });
      return { sample:[...bytes], checked:originals.length };
    }, file ? readFileSync(file).toString('base64') : null);
    if (process.env.PSD_PYTHON) execFileSync(process.env.PSD_PYTHON, ['-c', `
import io,sys
from psd_tools import PSDImage
p=PSDImage.open(io.BytesIO(sys.stdin.buffer.read()))
assert p[0].kind == 'type' and p[0].text.replace(chr(13),chr(10))=='横版 A\\n标题'
assert abs(p[0].transform[4]-180)<1
assert p[0].topil().getbbox() is not None
`], { input:Buffer.from(result.sample) });
    console.log('PSD text tests OK, imported type layers:',result.checked);
  } finally {
    await browser.close();
  }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
