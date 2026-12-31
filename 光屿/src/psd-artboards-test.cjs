// Run after node build.cjs. Set PSD_PYTHON to an interpreter with psd-tools
// and Pillow to verify the file independently and import a foreign fixture.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const python = process.env.PSD_PYTHON;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'guangyu-artboards-'));

async function test() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ offline: true });
    page.on('pageerror', e => console.error(e));
    await page.goto(pathToFileURL(path.join(__dirname, '../光屿图片编辑器.html')).href);
    await page.waitForSelector('.row', { timeout: 10000 });
    const bytes = await page.evaluate(async () => {
      const check = (ok, label) => { if (!ok) throw Error(label); };
      const same = (actual, expected, label) => check(JSON.stringify(actual) === JSON.stringify(expected),
        label + ': ' + JSON.stringify(actual));
      const pixel = (c, x, y) => [...ctx(c).getImageData(x, y, 1, 1).data];
      const solid = (w, h, color) => {
        const c = cn(w, h), g = ctx(c);
        g.fillStyle = color;
        g.fillRect(0, 0, w, h);
        return c;
      };
      const encode = file => agPsd.writePsdUint8Array(file, { noBackground: true }).slice().buffer;
      const artboard = (name, left, top, w, h, children) => ({
        name, blendMode: 'normal', children,
        artboard: { rect: { left, top, right: left + w, bottom: top + h }, backgroundType: 3 }
      });
      // The landscape artwork extends beyond the top and right of its board.
      // It must remain editable there but must not bleed into the workspace gap.
      const wide = artboard('横版海报', -24, 3, 192, 108, [
        { name: '底图', top: -2, left: -26, canvas: solid(202, 115, '#004080') },
        { name: '内容', blendMode: 'pass through', children: [
          { name: '按钮', opened: false,
            mask: { left: -13, top: 10, defaultColor: 0, canvas: solid(13, 8, 'white') },
            children: [
            { name: '点击扫码', top: 10, left: -13, canvas: solid(20, 8, '#00ffff') },
            { name: '装饰', top: 12, left: -8, hidden: true, canvas: solid(4, 4, 'red') }
          ] }
        ] }
      ]);
      const tall = artboard('竖版海报', 181, -10, 90, 134, [
        { name: '内容', children: [
          { name: '图标', left: 188, top: 6, canvas: solid(8, 5, '#ff4400'),
            mask: { left: 190, top: 7, defaultColor: 0, canvas: solid(3, 2, 'white') } }
        ] },
        { name: '备选', hidden: true, children: [
          { name: '隐藏色块', left: 181, top: -10, canvas: solid(90, 134, 'red') }
        ] }
      ]);
      const file = {
        width: 295, height: 134, artboards: { count: 2 }, children: [wide, tall]
      };
      // No composite was provided. The importer must use the layered data.
      const input = await importPSD(encode(file), '宣传稿');
      check(input.boards?.length === 2, 'Artboards were flattened into one canvas');
      check(!input.warnings.some(w => w.includes('图层组已展开')), 'Unexpected group flattening');
      function geometry(list) {
        return list.map(b => [b.title, b.bx, b.by, b.w, b.h]);
      }
      function verify(list) {
        const [a, b] = list;
        const find = (board, name) => board.layers.find(l => l.name === name);
        const base = find(a, '底图'), button = find(a, '点击扫码'), badge = find(a, '装饰');
        const logo = find(b, '图标'), alt = find(b, '隐藏色块');
        same([base.x, base.y, base.w, base.h], [-2, -5, 202, 115], 'Outside layer coordinates');
        same([button.x, button.y], [11, 7], 'Landscape coordinates');
        same(button.groups.map(g => g.name), ['内容', '按钮'], 'Nested groups');
        check(button.groups.every((g, i) => g === badge.groups[i]), 'Sibling group identity');
        check(button.groups[1].opened === false && !badge.visible, 'Collapsed folder or hidden layer lost');
        const groupMask = button.groups[1].mask;
        same([10, 11, 23, 24].map(x => pixel(groupMask, x, 7)[3]), [0, 255, 255, 0], 'Folder mask alignment');
        check(!alt.groups[0].visible && alt.visible, 'Hidden folder should not hide its children individually');
        same([logo.x, logo.y, logo.w, logo.h], [7, 16, 8, 5], 'Portrait coordinates');
        same([0, 1, 2, 3, 4, 5].map(x => pixel(logo.mask, x, 1)[3]), [0, 0, 255, 255, 255, 0],
          'Cropped mask alignment');
        same(pixel(logo.src, 0, 0), [255, 68, 0, 255], 'Masked color pixels');
      }
      same(geometry(input.boards), [['横版海报', -24, 3, 192, 108], ['竖版海报', 181, -10, 90, 134]],
        'Original positions');
      verify(input.boards);
      await readPSD(new File([encode(file)], '宣传稿.psd'), false);
      same(geometry(boards), geometry(input.boards), 'Open command should load the entire PSD');
      check(!modal.open && document.querySelectorAll('.workspaceBoard').length === 2,
        'Artboard import opened a compatibility dialog or failed to create both artboards');
      activateBoard(boards[0], true, false);
      same(pixel(image, 11, 7), [0, 255, 255, 255], 'Active artboard preview');
      const folder = () => [...document.querySelectorAll('.folderRow')].find(r => r.title === '按钮');
      const toggle = action => folder().querySelector('[data-a=' + action + ']').click();
      toggle('groupEye');
      same(pixel(image, 11, 7), [0, 64, 128, 255], 'Hide folder in editor');
      toggle('groupEye');
      same(pixel(image, 11, 7), [0, 255, 255, 255], 'Show folder in editor');
      const visibleLabels = () => [...document.querySelectorAll('.row .lname')].map(el => el.textContent);
      check(!visibleLabels().includes('点击扫码'), 'Closed folder should hide its rows');
      toggle('groupFold');
      check(visibleLabels().includes('点击扫码'), 'Open folder should reveal its rows');
      toggle('groupFold');
      const project = new File([JSON.stringify(encodeProject())], '宣传稿.gy');
      await restore(project);
      verify(boards);
      // The normal Export button must also offer a single native multi-board PSD.
      const downloadOriginal=window.download;
      let buf;
      try {
        let finish;
        const exported=new Promise(r=>finish=r);
        window.download=async (blob,name)=>{finish({blob,name});return true};
        action('export');
        const selector=document.querySelector('#fields select');
        selector.value='workspace';
        selector.dispatchEvent(new Event('change'));
        check(document.querySelector('#fields [name=name]').value==='宣传稿','PSD name');
        document.querySelector('#submit').click();
        const result=await Promise.race([exported,new Promise((_,reject)=>setTimeout(()=>reject(Error('Missing PSD download')),5000))]);
        check(result.name==='宣传稿.psd','Workspace export should use the project name');
        buf=await result.blob.arrayBuffer();
      } finally {window.download=downloadOriginal}
      const raw = agPsd.readPsd(buf);
      same([raw.width, raw.height, raw.artboards?.count], [295, 134, 2], 'Document artd');
      same(raw.children.map(a => {
        const r = a.artboard.rect;
        return [a.name, r.left, r.top, r.right, r.bottom, a.artboard.backgroundType];
      }), [['横版海报', 0, 13, 192, 121, 3], ['竖版海报', 205, 0, 295, 134, 3]], 'Layer artb');
      const iconLayer = raw.children[1].children.find(l => l.name === '内容').children[0];
      same([iconLayer.name, iconLayer.left, iconLayer.top], ['图标', 212, 16], 'PSD absolute layer coordinates');
      same(pixel(raw.canvas, 0, 13), [0, 64, 128, 255], 'Landscape origin');
      same(pixel(raw.canvas, 11, 20), [0, 255, 255, 255], 'Grouped content');
      same(pixel(raw.canvas, 24, 20), [0, 64, 128, 255], 'Folder mask clipping');
      same(pixel(raw.canvas, 214, 17), [255, 68, 0, 255], 'Portrait icon');
      for (const [x, y] of [[0, 12], [192, 20], [200, 20], [212, 17], [290, 100]]) {
        check(pixel(raw.canvas, x, y)[3] === 0, 'Unexpected bleed at ' + x + ',' + y);
      }
      const roundtrip = await importPSD(buf, '重新导入');
      same(geometry(roundtrip.boards), [['横版海报', 0, 13, 192, 108], ['竖版海报', 205, 0, 90, 134]],
        'Normalized positions');
      verify(roundtrip.boards);
      // Two disjoint, artboard-named folders are still ordinary PSD groups.
      const regular = await importPSD(encode({
        width: 295, height: 134,
        children: [wide, tall].map(({ name, children }) => ({ name: '画板 ' + name, children }))
      }), '普通文件');
      check(regular.boards.length === 1 && regular.doc.w === 295 && regular.doc.h === 134,
        'Ordinary PSD was incorrectly split');
      const regularCopy = agPsd.readPsd(await (await exportPSD(regular.doc)).blob.arrayBuffer());
      check(!regularCopy.artboards && !regularCopy.children.some(l => l.artboard), 'Ordinary PSD gained artboard tags');
      same(regularCopy.children.filter(l => l.children).map(l => l.name), ['画板 横版海报', '画板 竖版海报'],
        'Ordinary folder names');
      // Artboard backgrounds are metadata, independent of pixel layers.
      const blanks = [1, 2, 3, 4].map((type, i) => {
        const board = artboard('空白 ' + type, i * 12, 0, 10, 10, []);
        board.artboard.backgroundType = type;
        if (type === 4) board.artboard.color = { r: 40, g: 60, b: 80 };
        return board;
      });
      const blankIn = await importPSD(encode({ width: 46, height: 10, children: blanks }), '空白画板');
      check(blankIn.boards.length === 4 && blankIn.boards.every(b => b.layers.length), 'Empty boards discarded');
      const blankOut = agPsd.readPsd(await (await exportWorkspacePSD(blankIn.boards)).blob.arrayBuffer());
      same(blankOut.children.map(b => b.artboard.backgroundType), [1, 2, 3, 4], 'Background type metadata');
      same([0, 12, 24, 36].map(x => pixel(blankOut.canvas, x, 1)), [
        [255, 255, 255, 255], [0, 0, 0, 255], [0, 0, 0, 0], [40, 60, 80, 255]
      ], 'Artboard backgrounds in the merged preview');
      await readPSD(new File([encode(file)],'宣传稿.psd'),true);
      check(boards.length===4 && boards[3].bx-boards[2].bx===205,'Place lost boards or their relative positions');
      action('undo');
      check(boards.length===2,'Place should undo in one step');
      return [...new Uint8Array(buf)];
    });
    fs.writeFileSync(path.join(work, 'artboards.psd'), Buffer.from(bytes));
    console.log('Artboards, groups, global masks and clipped composite OK:', work);
    if (!python) return;

    execFileSync(python, ['-c', `
from psd_tools import PSDImage
from psd_tools.constants import Tag, Compression
from psd_tools.psd.descriptor import Descriptor, Double, Integer
from PIL import Image

psd=PSDImage.open('artboards.psd')
assert psd.size==(295,134)
assert int(psd.tagged_blocks.get_data(Tag.ARTBOARD_DATA2)[b'Cnt '])==2
assert [(a.name, a.bbox) for a in psd.artboards]==[('横版海报',(0,13,192,121)),('竖版海报',(205,0,295,134))]
for a in psd.artboards:
    assert int(a.tagged_blocks.get_data(Tag.ARTBOARD_DATA1)[b'artboardBackgroundType'])==3
layers={l.name:l for l in psd.descendants()}
assert layers['点击扫码'].parent.name=='按钮' and layers['按钮'].parent.name=='内容'
assert layers['按钮'].mask is not None
assert layers['图标'].bbox==(212,16,220,21)
mask=layers['图标'].mask
assert mask.topil().getpixel((214-mask.left,17-mask.top))==255
assert layers['隐藏色块'].visible and not layers['备选'].visible

# A second writer, mixed artb / abdd tags, no document-wide artd.
src=PSDImage.new('RGB',(96,64))
for key,name,bbox in ((Tag.ARTBOARD_DATA1,'横屏',(0,10,48,40)),(Tag.ARTBOARD_DATA3,'竖屏',(65,3,89,61))):
    group=src.create_group(name=name)
    rect=Descriptor(classID=b'classFloatRect')
    for k,v in zip((b'Left',b'Top ',b'Rght',b'Btom'),bbox):
        rect[k]=Double(v)
    group.tagged_blocks.set_data(key,classID=b'artboard')
    info=group.tagged_blocks.get_data(key)
    info[b'artboardRect']=rect
    info[b'artboardBackgroundType']=Integer(3)
    row=group.create_group(name='按钮').create_pixel_layer(
        Image.new('RGB',(5,3),'cyan'),name='扫码',left=bbox[0]+7,top=bbox[1]+8,compression=Compression.ZIP)
    row.create_mask(Image.new('L',(2,1),255),left=bbox[0]+8,top=bbox[1]+9)
src.save('foreign.psd')
`], { cwd: work, stdio: 'inherit' });
    await page.evaluate(async bytes => {
      const data = await importPSD(new Uint8Array(bytes).buffer, '外部文件');
      const size = data.boards.map(b => [b.title, b.bx, b.by, b.w, b.h]);
      if (JSON.stringify(size) !== JSON.stringify([['横屏', 0, 10, 48, 30], ['竖屏', 65, 3, 24, 58]]))
        throw Error('External artb/abdd import: ' + JSON.stringify(size));
      for (const b of data.boards) {
        const l = b.layers.find(l => l.name === '扫码');
        if (l?.groups[0].name !== '按钮' || l.x !== 7 || l.y !== 8 ||
            ctx(l.mask).getImageData(1, 1, 1, 1).data[3] !== 255) throw Error('External group / mask location');
      }
    }, [...fs.readFileSync(path.join(work, 'foreign.psd'))]);
    console.log('psd-tools artboard export and foreign artb/abdd import OK');
  } finally {
    await browser.close();
  }
}

test().catch(e => { console.error(e); process.exitCode = 1; });
