// Real file chooser, drag-and-drop, recovery store and downloads in a fresh offline profile.
const { chromium } = require('playwright');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(10000);
    const errors = [], alerts = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => { alerts.push(d.message()); return d.accept(); });
    await page.goto(pathToFileURL(join(__dirname, '../光屿图片编辑器.html')).href);
    await page.waitForFunction(() => recoverySession && !recoveryLoading && doc);

    const tabs = page.locator('#documentTabs button[role=tab]');
    const close = page.locator('#documentTabs button[data-close-document]');
    const decision = value => page.click('[data-document-decision=' + value + ']');
    const ready = count => page.waitForFunction(n =>
      !busy && !openingFiles && !closingDocuments && !modal.open &&
      document.querySelectorAll('#documentTabs button[role=tab]').length === n, count);
    async function active(i) {
      assert.equal(await page.locator('#documentTabs [role=tab][aria-selected=true]').count(), 1);
      assert.equal(await tabs.nth(i).getAttribute('aria-selected'), 'true');
    }
    async function select(i) {
      await tabs.nth(i).click();
      await page.waitForFunction(j => !busy &&
        document.querySelectorAll('#documentTabs button[role=tab]')[j]?.getAttribute('aria-selected') === 'true', i);
    }
    async function open(files, count) {
      const pending = page.waitForEvent('filechooser');
      await page.click('header [data-a=open]');
      const chooser = await pending;
      assert.ok(chooser.isMultiple(), '打开对话框应支持多选');
      await chooser.setFiles(files);
      await ready(count);
      await active(count - 1);
    }
    async function drop(files, target = '#stage') {
      await page.evaluate(({payloads,target}) => {
        const dataTransfer = new DataTransfer();
        for (const { name, mimeType, data } of payloads)
          dataTransfer.items.add(new File([psdStringBytes(data)], name, { type: mimeType }));
        document.querySelector(target).dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      }, {target, payloads: files.map(({ name, mimeType, buffer }) => ({ name, mimeType, data: buffer.toString('base64') }))});
    }
    const state = () => page.evaluate(() => ({
      size: [doc.w, doc.h], pixel: [...ctx(image).getImageData(5, 5, 1, 1).data],
      board: boards.indexOf(doc), count: boards.length, layers: doc.layers.length, selected: cur().id,
      zoom, panX, panY, rect, index, history: hist.length, dirty, session: recoverySession.id
    }));
    const copies = () => page.evaluate(async () => (await recoveryStorage('List')).items.map(i => i.id));

    const [red, blue, psd] = await page.evaluate(() => {
      function solid(w, h, color) {
        const canvas = cn(w, h), g = ctx(canvas);
        g.fillStyle = color;
        g.fillRect(0, 0, w, h);
        return canvas;
      }
      const board = (name, left, w, h) => ({
        name, blendMode: 'normal', children: [{ name: '底图', top: 0, left, canvas: solid(w, h, 'green') }],
        artboard: { rect: { left, top: 0, right: left + w, bottom: h }, backgroundType: 3 }
      });
      const file = { width: 320, height: 160, artboards: { count: 2 },
        children: [board('横版', 0, 200, 120), board('竖版', 220, 100, 160)] };
      return [solid(500, 300, 'red').toDataURL().split(',')[1], solid(260, 420, 'blue').toDataURL().split(',')[1],
        psdBytesString(agPsd.writePsdUint8Array(file, { noBackground: true }))];
    });
    const png = data => ({ name: '同名.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') });
    const poster = { name: '海报.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: Buffer.from(psd, 'base64') };
    await open([png(red), png(blue), poster], 3);
    assert.notEqual(await tabs.nth(0).textContent(), await tabs.nth(1).textContent());
    assert.equal((await state()).count, 2);
    await page.evaluate(() => activateBoard(boards[1], true, false));
    const posterState = await state();
    assert.deepEqual(posterState.size, [100, 160]);
    const project = { name: '工程.gy', mimeType: 'application/octet-stream',
      buffer: Buffer.from(await page.evaluate(() => JSON.stringify({ ...encodeProject(), name: '工程' }))) };

    await select(0);
    assert.deepEqual((await state()).pixel, [255, 0, 0, 255]);
    await page.evaluate(() => { action('add'); action('selectAll'); scaleTo(.85, 31, 15); });
    const a = await state();
    assert.deepEqual(a.rect, { x: 0, y: 0, w: 500, h: 300 });
    assert.equal(a.layers, 2);
    assert.equal(a.zoom, .85);
    assert.ok(await tabs.nth(0).evaluate(t => t.parentElement.classList.contains('dirty')));
    assert.match(await tabs.nth(0).getAttribute('aria-label'), /未保存/);

    await select(1);
    const original = await state();
    assert.deepEqual(original.pixel, [0, 0, 255, 255]);
    assert.deepEqual(original.size, [260, 420]);
    assert.equal(original.dirty, false);
    assert.equal(original.rect, null);
    assert.equal(original.index, 0);
    assert.notEqual(original.session, a.session);
    await page.evaluate(() => { action('add'); action('add'); scaleTo(.6); });
    const b = await state();
    assert.equal(b.layers, 3);
    await select(2);
    assert.deepEqual(await state(), posterState);

    // Both documents were backgrounded before the default autosave delay.
    const sessions = [a.session, b.session];
    await page.waitForFunction(ids => ids.every(id => documentSessions().some(s => s.id === id && s.time)), sessions);
    assert.deepEqual(await page.evaluate(async ids => {
      const { items } = await recoveryStorage('List');
      return Promise.all(ids.map(async id => {
        const copy = JSON.parse(await recoveryStorage('Read', items.find(i => i.id === id)));
        return [copy.boards[0].w, copy.boards[0].layers.length];
      }));
    }, sessions), [[500, 2], [260, 3]]);

    await select(0);
    assert.deepEqual(await state(), a);
    await page.evaluate(() => action('undo'));
    assert.equal((await state()).layers, 1);
    await select(1);
    assert.deepEqual(await state(), b);
    await select(0);
    await page.evaluate(() => action('redo'));
    assert.equal((await state()).layers, 2);
    await close.nth(0).click();
    await decision('cancel');
    await ready(3);
    await active(0);
    assert.equal((await state()).dirty, true);
    assert.ok((await copies()).includes(a.session));
    await close.nth(0).click();
    await decision('discard');
    await ready(2);
    assert.deepEqual([...new Set(await copies())], [b.session]);
    await select(0);
    assert.deepEqual(await state(), b);
    // Saving an inactive tab must use that tab's contents and leave the poster selected.
    await select(1);
    await close.nth(0).click();
    const download = page.waitForEvent('download');
    await decision('save');
    const saved = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
    assert.deepEqual([saved.boards[0].w, saved.boards[0].layers.length], [260, 3]);
    await ready(1);
    assert.deepEqual(await copies(), []);
    assert.deepEqual(await state(), posterState);
    await close.first().click();
    await ready(0);
    assert.ok(await page.isHidden('#documentTabs'));
    await open([poster], 1);
    await page.evaluate(() => activateBoard(boards[1], true, false));
    const reopenedPoster = await state();

    await page.evaluate(() => action('new'));
    await page.fill('#fields [name=name]', '新画布');
    await page.fill('#fields [name=w]', '350');
    await page.fill('#fields [name=h]', '120');
    await page.click('#submit');
    await ready(2);
    await active(1);
    assert.deepEqual((await state()).size, [350, 120]);
    await drop([png(red)]);
    await page.waitForFunction(() => !busy && doc.layers.length === 2);
    assert.equal(await tabs.count(), 2);
    const placed = await state();
    await drop([png(red), png(blue)]);
    await ready(4);
    await active(3);
    assert.deepEqual((await state()).size, [260, 420]);
    await select(2);
    assert.deepEqual((await state()).size, [500, 300]);
    await select(1);
    assert.deepEqual(await state(), placed);

    assert.deepEqual(alerts, []);

    await open([project, { ...poster, name: '损坏.psd', buffer: Buffer.from('invalid') }, png(red)], 6);
    assert.deepEqual((await state()).size, [500, 300]);
    assert.equal(alerts.length, 1);
    assert.match(alerts[0], /损坏/);
    await select(4);
    assert.deepEqual(await page.evaluate(() => [doc.name, boards.length, boards.indexOf(doc)]), ['工程', 2, 1]);
    await select(0);
    assert.deepEqual(await state(), reopenedPoster);
    await open([png(blue)], 7);
    assert.deepEqual((await state()).size, [260, 420]);

    // Switch between a nested smart-object draft and an uncommitted pen path.
    for (const command of ['smartConvert', 'smartConvert', 'smartEdit', 'smartEdit'])
      assert.ok(await page.evaluate(key => smartAction(key), command), command);
    await page.evaluate(() => { action('add'); scaleTo(.8); });
    const draft = await state();
    await select(5);
    assert.equal(await page.evaluate(() => smartActive()), false);
    assert.equal(await page.locator('#smartBar').count(), 0);
    await page.evaluate(() => setTool('pen'));
    const canvas = await page.locator('#image').boundingBox();
    await page.mouse.click(canvas.x + 60, canvas.y + 50);
    await page.mouse.click(canvas.x + 150, canvas.y + 105);
    const points = await page.evaluate(() => penState.draft);
    assert.equal(points.length, 2);
    assert.equal((await state()).layers, 1);
    await select(6);
    assert.deepEqual(await page.evaluate(() => [smartChain().length, penState.draft.length]), [2, 0]);
    assert.equal(await page.locator('#smartBar').count(), 1);
    assert.deepEqual(await state(), draft);
    assert.ok(await page.evaluate(() => smartAction('smartApplyAll')));
    assert.deepEqual((await state()).pixel, [0, 0, 255, 255]);
    await select(5);
    assert.ok(await page.evaluate(() => penDrawing()));
    assert.deepEqual(await page.evaluate(() => penState.draft), points);
    assert.equal((await state()).layers, 1);
    await page.click('[data-a=penEnd]');
    assert.deepEqual(await page.evaluate(() => [doc.layers.length, cur().vector.points.length]), [2, 2]);
    await select(1);
    assert.deepEqual(await state(), placed);

    // Canceling a later quit prompt must preserve earlier unsaved documents and backups.
    assert.ok(await page.evaluate(() => recoveryFlush(true)));
    const quit = page.evaluate(() => prepareDocumentQuit());
    await decision('discard');
    await decision('cancel');
    assert.equal(await quit, false);
    await ready(7);
    await active(1);
    assert.deepEqual(await state(), placed);
    assert.ok((await copies()).includes(placed.session));

    await close.nth(5).click();
    await decision('discard');
    await ready(6);
    await active(1);
    assert.deepEqual(await state(), placed);
    await page.setViewportSize({width:990,height:650});
    await drop([{...png(blue),name:'<横版> & "测试"'.repeat(8)+'.png'}], '#documentTabs');
    await ready(7);
    await active(6);
    await page.keyboard.press('Control+Shift+BracketRight');
    await active(0);
    await page.keyboard.press('Control+Shift+BracketLeft');
    await active(6);
    const last = await tabs.nth(6).boundingBox();
    assert.ok(last.x >= 0 && last.x + last.width <= 990, '活动标签应滚入视野');
    await page.setViewportSize({width:1280,height:800});
    await page.click('#listDocuments');
    await page.click('#menu [data-a="document-1"]');
    await active(1);
    assert.deepEqual(await state(), placed);

    // Restoring a backup of an already open tab must not share its session.
    await page.evaluate(async () => {
      const {items}=await recoveryStorage('List');
      await recoveryOpen(items.find(item=>item.id===recoverySession.id));
    });
    await ready(8);
    await active(7);
    const restored = await state();
    assert.notEqual(restored.session, placed.session);
    assert.deepEqual(restored.size, placed.size);
    assert.equal(restored.layers, placed.layers);
    await close.nth(7).click();
    await decision('discard');
    await ready(7);
    assert.ok((await copies()).includes(placed.session));
    await select(1);
    assert.deepEqual(await state(), placed);
    const chooserReady = page.waitForEvent('filechooser');
    await page.click('[data-a=nav文件]');
    await page.click('#menu [data-a=place]');
    const placement = await chooserReady;
    assert.ok(placement.isMultiple());
    await placement.setFiles([png(red),png(blue)]);
    await page.waitForFunction(() => !openingFiles && !busy && doc.layers.length===4);
    await ready(7);
    await active(1);
    await select(0);
    assert.deepEqual(await state(), reopenedPoster);
    assert.equal(alerts.length, 1);
    assert.deepEqual(errors, []);
    console.log('多文件打开、同名标签、画板、撤销、自动保存、关闭与拖放测试通过');
  } finally {
    await browser.close();
  }
}

run().catch(e => { console.error(e); process.exitCode = 1; });
