// Run after build.cjs. Verifies independent extraction as well as the browser UI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

(async () => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'gy-batch-'));
  const html = fs.readFileSync(path.join(__dirname, '../光屿图片编辑器.html'), 'utf8');
  const script = fs.readFileSync(path.join(__dirname, 'batch.js'), 'utf8');
  // Reuse the standalone editor's UI and raster/PSD codecs with tiny test boards.
  const bridge = '\n;(()=>{const boards=[];\n' + script +
    '\nwindow.batchTest={boards,build:makeBoardZip,show:batchDialog};})();\n';
  const pos = html.lastIndexOf('</script>');
  fs.writeFileSync(path.join(dir, 'test.html'), html.slice(0, pos) + bridge + html.slice(pos));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const p = await browser.newPage({ offline: true, acceptDownloads: true });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('dialog', d => { errors.push(d.message()); d.dismiss(); });
    await p.goto(pathToFileURL(path.join(dir, 'test.html')).href);
    await p.waitForSelector('.row.current', {timeout:7000});
    const archives = await p.evaluate(async () => {
      const titles = ['设计', '设计', '设计-2', '../路径\\:文件', '...', 'CON', 'AB', 'ab', '📱'.repeat(100)];
      for (const [i,title] of titles.entries()) {
        const w = 28+i, h = 26-i;
        const base = whiteCanvas(w,h);
        const g = ctx(base); g.fillStyle='#ffa300';g.fillRect(0,0,w,h);
        const mask = whiteCanvas(w,h);ctx(mask).clearRect(0,0,8,h);
        batchTest.boards.push({ title,w,h,layers:[layer(base,'底图',0,0,{mask}),layer(whiteCanvas(w,h),'隐藏',0,0,{visible:false})] });
      }
      const results = {};
      for(const fmt of ['png','jpeg','webp','psd']) {
        const file=await batchTest.build(batchTest.boards,fmt);
        if(file.type!=='application/zip')throw Error('Wrong MIME type');
        results[fmt]=await blobData(file);
      }
      for(const [items,fmt] of [[[],'png'],[batchTest.boards,'invalid'],[[{title:'invalid',w:0,h:999999}],'png']]){
        let caught=false;
        try{await batchTest.build(items,fmt)}catch{caught=true}
        if(!caught)throw Error('Accepted invalid input');
      }
      batchTest.show();
      return results;
    });
    for (const [fmt, b64] of Object.entries(archives))
      fs.writeFileSync(path.join(dir, fmt+'.zip'), Buffer.from(b64, 'base64'));
    await p.click('#batchAll');
    assert.equal(await p.isDisabled('#submit'), true);
    await p.click('[data-board-choice="1"]');await p.click('[data-board-choice="3"]');
    assert.equal(await p.isDisabled('#submit'), false);
    await p.fill('#fields [name="name"]','示例.zip');
    const event = p.waitForEvent('download', {timeout: 10000});
    await p.click('#submit');
    const zip = await event;
    assert.equal(zip.suggestedFilename(), '示例.zip');
    await zip.saveAs(path.join(dir,'ui.zip'));
    assert.deepEqual(errors, []);
    execFileSync('python3', ['-c', `
import struct, zipfile
for fmt in ['png','jpeg','webp','psd','ui']:
    with zipfile.ZipFile(fmt+'.zip') as z:
        assert z.testzip() is None
        files=z.namelist()
        assert len(files)==(2 if fmt=='ui' else 9)
        assert len({name.casefold() for name in files})==len(files)
        assert all(not any(c in f for c in '/\\\\:') and not f.startswith('.') and len(f.encode())<256 for f in files)
        assert files[0]=='设计.'+{'jpeg':'jpg','ui':'png'}.get(fmt,fmt)
        for i,f in enumerate(files):
            b=z.read(f)
            if fmt=='ui': i=[1,3][i]
            if fmt in ['png','ui']:
                assert b[:4]==b'\\x89PNG'
                assert struct.unpack('>II',b[16:24])==(28+i,26-i)
            if fmt=='jpeg': assert b[:2]==b'\\xff\\xd8'
            if fmt=='webp': assert b[8:12]==b'WEBP'
            if fmt=='psd':
                assert b[:4]==b'8BPS'
                assert struct.unpack('>II',b[14:22])==(26-i,28+i)
            if i==0: open('first.'+fmt,'wb').write(b)
`], {cwd:dir});
    const files = Object.fromEntries(['png','webp','jpeg','psd'].map(fmt=>[fmt,fs.readFileSync(path.join(dir,'first.'+fmt)).toString('base64')]));
    await p.evaluate(async files=>{
      for(const [fmt,src] of Object.entries(files)){
        if(fmt==='psd'){
          const {doc}=await importPSD(Uint8Array.from(atob(src),c=>c.charCodeAt(0)).buffer,'测试');
          if(doc.layers.length!==2||!doc.layers[0].mask||doc.layers[1].visible)throw Error('PSD layer lost');
        }else{
          const c=await decode('data:image/'+fmt+';base64,'+src), g=ctx(c);
          const bg=g.getImageData(1,1,1,1).data, fg=g.getImageData(20,10,1,1).data;
          if((fmt==='jpeg'?Math.min(...bg)<245:bg[3]!==0)||fg[2]>30||fg[3]!==255)throw Error(fmt+' composite error');
        }
      }
    }, files);
    console.log('ZIP batch export PASS', dir);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
