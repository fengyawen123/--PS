// Run after build.cjs. The PSD and project round trips stay in memory.
const { chromium }=require('playwright');
const { execFileSync }=require('node:child_process');
const { join }=require('node:path');
const { pathToFileURL }=require('node:url');

async function test() {
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({offline:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
    await page.waitForSelector('.row.current',{timeout:10000});
    const bytes=await page.evaluate(async()=>{
      const check=(ok,why)=>{if(!ok)throw Error(why)};
      const rgba=(c,x,y)=>[...ctx(c).getImageData(x,y,1,1).data];
      function pixel(c,x,y,expected) {
        const actual=rgba(c,x,y);
        check(expected.every((v,i)=>Math.abs(actual[i]-v)<=2),
          'At '+x+','+y+' expected '+expected+' but got '+actual);
      }
      const solid=(w,h,color)=>{
        const c=cn(w,h),g=ctx(c);g.fillStyle=color;g.fillRect(0,0,w,h);return c;
      };
      const base=layer(whiteCanvas(20,20),'基底',30,30);
      const orange=layer(solid(100,100,'#ff9944'),'剪贴层');
      const show=(layers,selected=layers.at(-1))=>start({w:100,h:100,name:'剪贴',layers},selected.id);
      const stack=(x,y)=>hitLayers({x,y}).map(l=>l.name).join('/');
      const off=[0,0,0,0],on=[255,153,68,255];
      show([base,orange]);
      action('clipLayer');
      check(cur().psdClipping && document.querySelector('.row.current [title="剪贴蒙版"]'),'toggle/indicator');
      pixel(image,5,5,off);pixel(image,35,35,on);
      const subject=subjectPixels(cur());
      check(subject.left===30&&subject.top===30&&subject.w===20&&subject.h===20,'subject crop respects base');
      check(!hit({x:5,y:5})&&!stack(29.9,30)&&stack(30,30)==='剪贴层/基底','clip hit bounds');
      action('undo');pixel(image,5,5,on);
      action('redo');pixel(image,5,5,off);
      action('clipLayer');pixel(image,5,5,on);
      action('clipLayer');action('merge');
      check(doc.layers.length===1,'merge down');
      pixel(image,5,5,off);pixel(image,35,35,on);
      action('undo');
      await restore(new Blob([JSON.stringify(encodeProject())]));
      check(doc.layers[1].psdClipping,'project lost clip');
      pixel(image,5,5,off);
      const buf=await (await exportPSD(doc)).blob.arrayBuffer();
      const file=agPsd.readPsd(buf);
      check(file.children[1].clipping,'native PSD clipping flag');
      pixel(file.canvas,5,5,off);pixel(file.canvas,35,35,on);
      pixel(file.children[1].canvas,5,5,on);
      const copy=await importPSD(buf,'读回');
      check(!copy.warnings.length&&copy.doc.layers.length===2,'unexpected warning or reference');
      show(copy.doc.layers);pixel(image,5,5,off);
      action('clipLayer');pixel(image,5,5,on);
      show([{...base,psdBlendClips:false},{...orange,psdClipping:true}]);
      await restore(new Blob([JSON.stringify(encodeProject())]));
      const special=await (await exportPSD(doc)).blob.arrayBuffer();
      check(agPsd.readPsd(special).children[0].blendClippendElements===false,'explicit PSD clbl');
      const specialCopy=await importPSD(special,'独立混合');
      check(specialCopy.doc.layers[0].psdBlendClips===false,'read PSD clbl');

      // Several clips keep one shared silhouette, even when the first clip
      // has no coverage at the point under the next one.
      const mask=solid(20,20,'#ffffff80');ctx(mask).clearRect(0,0,5,20);
      const half={...base,alpha:50,mask,lock:true};
      const strip={...orange,w:40,psdClipping:true};
      const blue=layer(solid(60,90,'#0000ff'),'蓝',40,0,{psdClipping:true});
      show([half,strip,blue]);
      pixel(image,31,35,off);pixel(image,36,35,[255,153,68,64]);pixel(image,45,35,[0,0,255,64]);
      check(!stack(31,35)&&stack(36,35)==='剪贴层'&&stack(45,35)==='蓝','locked masked base');
      show([{...half,visible:false},strip,blue]);
      pixel(image,36,35,off);check(!stack(45,35),'hidden clip base');
      show([{...half,maskDisabled:true},strip,blue]);
      pixel(image,31,35,[255,153,68,128]);
      show([{...half,src:solid(20,20,'#00ff00')},{...strip,mode:'multiply'}]);
      pixel(image,36,35,[0,153,0,64]);pixel(image,31,35,off);
      const effect={stroke:[{enabled:true,present:true,position:'outside',opacity:1,
        color:{r:255,g:255,b:255},size:{units:'Pixels',value:4}}]};
      show([{...base,psdEffects:effect},strip]);
      pixel(image,28,35,[255,255,255,255]);pixel(image,31,35,on);
      check(!stack(28,35),'effect must not enlarge the clipping silhouette');
      show([{...half,q:1,flip:true,w:40,h:40},strip,blue]);
      for (const y of [38,67]) {
        check(!!stack(36,y)===(rgba(image,36,y)[3]>0),'transformed mask hit');
      }
      const glyph=whiteCanvas(20,20);ctx(glyph).clearRect(2,0,2,20);
      show([{...base,src:glyph,text:{value:'A B'},lock:true},{...strip,text:{value:'AB'}}]);
      check(!hit({x:32,y:35},{textOnly:true})&&hit({x:35,y:35},{textOnly:true})?.id===strip.id,
        'text base clips by glyph, not editable bounds');

      const folder=(name,extra)=>({name,id:++uid,mode:'source-over',blendMode:'normal',opened:true,
        opacity:1,visible:true,...extra});
      const f=folder('基底组',{opacity:.5,mask:whiteCanvas(100,100)});
      ctx(f.mask).clearRect(30,30,3,20);
      const top=folder('剪贴组',{clipping:true});
      show([{...base,groups:[f]},{...orange,psdClipping:false,groups:[top]}]);
      check(!stack(31,35)&&stack(34,35)==='剪贴层/基底','clip group hit');
      pixel(image,31,35,off);pixel(image,34,35,[255,153,68,128]);
      const workspace=await (await exportWorkspacePSD(boards)).blob.arrayBuffer();
      const imported=await importPSD(workspace,'画板');
      check(imported.doc.layers[1].groups[0].clipping,'PSD lost folder clip');
      show(imported.doc.layers);pixel(image,31,35,off);pixel(image,34,35,[255,153,68,128]);
      show([base,{...orange,psdClipping:false,groups:[f]}]);
      action('clipLayer');
      check(!cur().psdClipping,'must not cross a folder boundary');
      show([base,{...orange,psdClipping:false,lock:true}]);
      action('clipLayer');check(!cur().psdClipping,'cannot edit locked clip');
      return [...new Uint8Array(buf)];
    });
    if(errors.length)throw Error(errors.join(', '));
    if(process.env.PSD_PYTHON)execFileSync(process.env.PSD_PYTHON,['-c',`
import io, sys
from psd_tools import PSDImage
psd = PSDImage.open(io.BytesIO(sys.stdin.buffer.read()))
assert len(psd) == 2 and not psd[0].clipping and psd[1].clipping
assert psd[0].clip_layers == [psd[1]]
assert psd[1].topil().convert('RGBA').getpixel((5, 5)) == (255, 153, 68, 255)
preview = psd.topil().convert('RGBA')
assert preview.getpixel((5, 5))[3] == 0
assert preview.getpixel((35, 35)) == (255, 153, 68, 255)
`],{input:Buffer.from(bytes)});
    console.log('Clipping, pick, merge, undo, project and PSD round trips OK');
  } finally {await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
