// Exercise the secondary-click menus and decode the files downloaded by Chrome.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

async function run() {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    const p = await browser.newPage({offline:true, acceptDownloads:true, viewport:{width:1280, height:850}});
    const errors = [];
    p.setDefaultTimeout(7000);
    p.on('pageerror', e => errors.push(e.message));
    p.on('dialog', d => { errors.push(d.message()); return d.dismiss(); });
    await p.goto(pathToFileURL(join(__dirname, '../光屿图片编辑器.html')).href);
    await p.waitForFunction(() => doc && !recoveryLoading);
    await p.evaluate(() => {
      function solid(w,h,color) {
        const c=cn(w,h), g=ctx(c);
        g.fillStyle=color; g.fillRect(0,0,w,h);
        return c;
      }
      function board(title,bx,w,h,color) {
        const mask=whiteCanvas(w,h);
        ctx(mask).clearRect(0,0,20,h);
        return {name:'整份工程',title,bx,w,h,psdArtboard:{backgroundType:3},layers:[
          layer(solid(w,h,color),'底图',0,0,{mask}),
          layer(solid(24,24,'#00ff00'),'按钮',w/2-12,h/2-12),
          layer(whiteCanvas(w,h),'隐藏层',0,0,{visible:false})
        ]};
      }
      openWorkspace([board('横版',0,160,96,'#ff0000'),board('竖版/广告:海报',190,88,144,'#0000ff')]);
    });
    const state = () => p.evaluate(() => ({
      board:doc.bid, id, tool, index, history:hist.length, dirty, session:recoverySession.id,
      revision:recoverySession.revision, project:JSON.stringify(encodeProject())
    }));
    const download = async selector => {
      const result = p.waitForEvent('download');
      await p.click(selector);
      const file = await result;
      const bytes = readFileSync(await file.path());
      await p.waitForFunction(() => !busy && !modal.open && menu.hidden);
      return {name:file.suggestedFilename(),bytes};
    };
    const pixels = (file, type) => p.evaluate(async url => {
      const c=await decode(url), g=ctx(c);
      const pixel=(x,y)=>[...g.getImageData(x,y,1,1).data];
      return [[c.width,c.height],pixel(5,5),pixel(40,20),pixel(c.width/2,c.height/2)];
    }, 'data:image/'+type+';base64,'+file.bytes.toString('base64'));
    const checkPNG = async portrait => {
      const file = await download('#menu [data-a=boardPNG]');
      assert.equal(file.name, portrait?'竖版_广告_海报.png':'横版.png');
      assert.equal(file.bytes.toString('ascii',1,4),'PNG');
      assert.deepEqual(await pixels(file,'png'),[
        portrait?[88,144]:[160,96], [0,0,0,0], portrait?[0,0,255,255]:[255,0,0,255], [0,255,0,255]
      ]);
    };

    // The screenshot shows the artboard header in the layer panel.
    const header = p.locator('#rows .artVisibility .lname');
    const initial = await state();
    await header.click({button:'right'});
    await checkPNG(false);
    assert.deepEqual(await state(),initial);

    // Right-clicking overlapping artwork must retain the layer picker.
    await p.evaluate(() => action('add'));
    const edited = await state();
    assert.ok(edited.dirty);
    const r = await p.locator('#image').boundingBox();
    await p.mouse.click(r.x+r.width/2,r.y+r.height/2,{button:'right'});
    assert.ok(await p.locator('#menu [data-a^="pickLayer-"]').count() >= 2);
    await checkPNG(false);
    assert.deepEqual(await state(),edited);

    // The neighboring canvas has the same layer names, but different layer IDs.
    const portraitId = await p.evaluate(() => boards[1].layers[1].id);
    const portraitClick = async () => {
      const frame = await p.locator('.workspaceBoard:not(.activeBoard)').boundingBox();
      await p.mouse.click(frame.x+frame.width/2,frame.y+frame.height/2,{button:'right'});
      const button = p.locator('#menu [data-a="pickLayer-'+portraitId+'"]');
      assert.ok(await button.isVisible(),'The layer picker must reference the clicked board');
      return button;
    };
    await portraitClick();
    assert.deepEqual(await state(),edited);
    await checkPNG(true);
    assert.deepEqual(await state(),edited);

    // A board list context action targets that row without switching to it.
    await p.click('[data-tool=artboard]');
    const before = await state();
    const other = p.locator('.boardEntry').nth(1);
    await other.click({button:'right'});
    await checkPNG(true);
    assert.deepEqual(await state(),before);
    await other.click({button:'right'});
    await p.click('#menu [data-a=boardExport]');
    const formats = await p.locator('#fields [name=format] option').evaluateAll(opts=>opts.map(o=>o.value));
    assert.deepEqual(formats.sort(),['jpeg','png','psd','webp']);
    await p.selectOption('#fields [name=format]','jpeg');
    const jpg = await download('#submit');
    assert.equal(jpg.name,'竖版_广告_海报.jpg');
    assert.equal(jpg.bytes.readUInt16BE(0),0xffd8);
    const [size,background,blue] = await pixels(jpg,'jpeg');
    assert.deepEqual(size,[88,144]);
    assert.ok(Math.min(...background)>245 && blue[2]>240 && blue[0]<15);
    assert.deepEqual(await state(),before);
    for (const type of ['webp','psd']) {
      await other.click({button:'right'});
      await p.click('#menu [data-a=boardExport]');
      await p.selectOption('#fields [name=format]', type);
      const file = await download('#submit');
      assert.equal(file.name,'竖版_广告_海报.'+type);
      if(type==='webp'){
        assert.equal(file.bytes.toString('ascii',8,12),'WEBP');
        assert.deepEqual((await pixels(file,'webp'))[0],[88,144]);
      } else {
        const result = await p.evaluate(data=>{
          const psd=agPsd.readPsd(psdStringBytes(data));
          return [psd.width,psd.height,psd.children.map(l=>l.name),!!psd.children[0].mask];
        },file.bytes.toString('base64'));
        assert.deepEqual(result,[88,144,['底图','按钮','隐藏层'],true]);
      }
      assert.deepEqual(await state(),before);
    }
    // A cancelled save panel must not claim success or leave the app busy.
    await other.click({button:'right'});
    await p.evaluate(()=>{
      window.originalDownload=download;
      download=async()=>false;
      document.querySelector('#toast').hidden=true;
    });
    await p.click('#menu [data-a=boardPNG]');
    await p.waitForFunction(()=>!busy);
    assert.ok(await p.isHidden('#toast'));
    await p.evaluate(()=>{download=window.originalDownload;delete window.originalDownload});
    assert.deepEqual(await state(),before);
    // An explicit layer choice should activate the target without editing it.
    await p.click('[data-tool=move]');
    const target = await portraitClick();
    await target.click();
    assert.deepEqual(await p.evaluate(() => [boards.indexOf(doc),id,cur().name,index,dirty,menu.hidden]),
      [1,portraitId,'按钮',before.index,before.dirty,true]);
    assert.deepEqual(errors,[]);
    console.log('Artboard context save PASS · layer header, canvas picker, inactive board, PNG, JPG, WebP, PSD and cancel');
  } finally {
    await browser.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
