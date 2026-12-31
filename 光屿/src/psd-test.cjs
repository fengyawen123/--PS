// Run after node build.cjs. Uses Playwright and Chrome. Optionally set PSD_PYTHON
// to a Python executable with psd-tools and Pillow for two-way compatibility checks.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'guangyu-psd-'));
const python = process.env.PSD_PYTHON;
function independent(code) {
  execFileSync(python, ['-c', code], { cwd: work, stdio: 'inherit' });
}

async function test() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ offline: true });
    page.on('pageerror', e => console.error(e));
    await page.goto(pathToFileURL(path.join(__dirname, '../光屿图片编辑器.html')).href);
    await page.waitForSelector('.row', { timeout: 10000 });
    const result = await page.evaluate(async () => {
      const check = (test, label) => { if (!test) throw Error(label); };
      function solid(w, h, color) {
        const c = cn(w,h), g = ctx(c);
        g.fillStyle = color;
        g.fillRect(0, 0, w, h);
        return c;
      }
      const alpha = (c,x,y) => ctx(c).getImageData(x,y,1,1).data[3];
      const mask = solid(5, 4, 'white');
      ctx(mask).clearRect(0,0,2,4);
      ctx(mask).fillStyle = '#ff008880';
      ctx(mask).fillRect(1,0,1,4);
      const d = { name:'测试', w:12,h:10,layers:[
        layer(solid(12,10,'white'),'底色'),
        layer(solid(5,4,'#cc4400'),'飞鸟',3,2,{mode:'multiply',alpha:60,mask}),
        layer(solid(5,4,'#33aa77'),'隐藏层',-1,2,{mask,maskDisabled:true,visible:false,lock:true,q:1,w:4,h:5})
      ]};
      const saved = await exportPSD(d);
      check(saved.warnings.length===0, saved.warnings);
      const buf = await saved.blob.arrayBuffer();
      const parsed = await importPSD(buf, '读回');
      check(parsed.warnings.length===0, parsed.warnings);
      const {layers} = parsed.doc;
      check(parsed.doc.w===12 && parsed.doc.h===10 && layers.length===3, 'Document dimensions and count');
      const l=layers[1], h=layers[2];
      check(l.mode==='multiply' && l.name==='飞鸟' && l.alpha===60 && l.visible && l.x===3 && l.y===2,'Layer properties');
      check(alpha(l.mask,0,1)===0 && alpha(l.mask,1,1)===128 && alpha(l.mask,2,1)===255,'Mask values');
      check(alpha(l.src,0,1)===255, 'Layer content under mask was lost');
      check(!h.visible && h.maskDisabled && h.lock && h.x===-1 && h.w===4 && h.h===5, 'Rotated disabled mask and lock');
      check(alpha(h.mask,2,0)===0 && alpha(h.mask,2,1)===128 && alpha(h.mask,2,2)===255,'Rotated mask');
      const copy = { ...l, density: 50, maskDisabled: true };
      const withDensity = await exportPSD({ ...d, layers: [copy] });
      const baked = (await importPSD(await withDensity.blob.arrayBuffer(),'浓度')).doc.layers[0];
      check(baked.maskDisabled && Math.abs(alpha(baked.mask,0,0)-128)<2, 'Disabled mask and density');
      const blank = await exportPSD({w:4,h:4,layers:[layer(cn(4,4),'空白层')]});
      check(alpha((await importPSD(await blank.blob.arrayBuffer(),'空白')).doc.layers[0].src,2,2)===0,'Transparent document');
      for (const [offset, val] of [[0,0],[4,2],[22,16],[24,4]]) {
        const invalid = buf.slice(0); new DataView(invalid).setUint16(offset,val);
        let rejected = false;
        try { await importPSD(invalid,'错误'); } catch(e) { rejected=true; }
        check(rejected,'Invalid/unsupported header');
      }
      const sample = await exportPSD(doc);
      const roundtrip = await importPSD(await sample.blob.arrayBuffer(),'示例');
      check(roundtrip.doc.layers.length===doc.layers.length && roundtrip.doc.w===doc.w, 'Sample layers');
      return [...new Uint8Array(buf)];
    });
    fs.writeFileSync(path.join(work,'saved.psd'), Buffer.from(result));
    console.log('PSD roundtrip OK:', work);
    if (python) {
      independent(`
from psd_tools import PSDImage
from psd_tools.constants import Compression, BlendMode
from PIL import Image
psd=PSDImage.open('saved.psd')
assert psd.size==(12,10) and len(psd)==3
l=psd[1]
assert l.name=='飞鸟' and l.opacity==153 and l.blend_mode==BlendMode.MULTIPLY
assert l.bbox==(3,2,8,6) and l.mask.bbox==l.bbox
assert l.topil().convert('RGBA').getpixel((0,0))==(204,68,0,255)
assert list(l.mask.topil().tobytes()[:5])==[0,128,255,255,255]
assert not psd[2].visible and psd[2].mask.disabled
assert all(c.compression==Compression.RLE for c in l._channels)
rgb=psd.topil().convert('RGB')
assert rgb.getpixel((3,2))==(255,255,255)
assert rgb.getpixel((3,2))[1] > rgb.getpixel((4,2))[1] > rgb.getpixel((5,2))[1]
psd=PSDImage.new('RGB',(12,10),(255,255,255))
base=psd.create_pixel_layer(Image.new('RGB',(12,10),(225,230,240)),name='底层')
layer=psd.create_pixel_layer(Image.new('RGB',(7,5),(58,61,131)),name='样张',top=2,left=3,opacity=153,blend_mode=BlendMode.MULTIPLY,compression=Compression.ZIP)
mask=Image.new('L',(3,2),255)
mask.putpixel((1,0),80)
layer.create_mask(mask,top=3,left=4)
h=psd.create_pixel_layer(Image.new('RGB',(2,2),'red'),name='隐藏')
h.visible=False
psd.save('foreign.psd')
`);
      await page.evaluate(async bytes => {
        const result=await importPSD(new Uint8Array(bytes).buffer,'外部 PSD');
        const layers=result.doc.layers;
        const l=layers[1];
        if(layers.length!==3 || l.name!=='样张' || l.mode!=='multiply' || l.alpha!==60 || layers[2].visible)
          throw Error('External PSD properties do not match');
        const data=ctx(l.mask).getImageData(0,1,5,1).data;
        if ([0,255,80,255,0].some((v,i)=>data[i*4+3]!==v)) throw Error('Cropped mask offset');
        const src=ctx(l.src).getImageData(0,0,1,1).data;
        if (src[0]!==58 || src[1]!==61 || src[2]!==131) throw Error('ZIP decoding');
      }, [...fs.readFileSync(path.join(work,'foreign.psd'))]);
      console.log('Cross-check with psd-tools OK');
    }
  } finally {
    await browser.close();
  }
}
test().catch(e => { console.error(e); process.exitCode=1; });
