// Requires Chrome + Playwright. Set PSD_PYTHON to verify with psd-tools too.
const {chromium}=require('playwright');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');

async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({offline:true});
    await page.goto(pathToFileURL(path.join(__dirname,'../光屿图片编辑器.html')).href);
    await page.waitForSelector('.row');
    const out=await page.evaluate(async()=>{
      const check=(ok,msg)=>{if (!ok) throw Error(msg)};
      const solid=(w,h,color)=>{
        const c=cn(w,h),g=ctx(c);
        g.fillStyle=color;g.fillRect(0,0,w,h);return c;
      };
      const rgba=(c,x,y)=>Array.from(ctx(c).getImageData(x,y,1,1).data).join();
      const rect=(x,y,w,h,operation='combine')=>({operation,open:false,fillRule:'even-odd',
        knots:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(p=>({linked:false,points:[...p,...p,...p]}))});
      const assetId='20953ddb-9391-11ec-b4f1-c15674f50bc4';
      const icon=solid(12,8,'#47889f'),data=psdStringBytes(icon.toDataURL().split(',')[1]);
      const file={width:128,height:64,linkedFiles:[{id:assetId,name:'小图标.png',data}],children:[
        {name:'标志',left:8,top:12,canvas:icon,placedLayer:{id:assetId,type:'raster',width:12,height:8,
         transform:[8,12,20,12,20,20,8,20],nonAffineTransform:[8,12,19,12,20,20,8,20]}},
        {name:'矢量形状',vectorFill:{type:'color',color:{r:17,g:204,b:153}},
         vectorMask:{paths:[rect(28,16,30,24),rect(32,20,10,6,'subtract')]}},
        {name:'矢量蒙版',left:64,top:12,canvas:solid(22,16,'#119988'),vectorMask:{paths:[rect(67,14,12,9)]}}
      ]};
      const warnings=new Set(),decode=buf=>agPsd.readPsd(buf,{useRawData:true,skipThumbnail:true});
      const buf=agPsd.writePsdUint8Array(file,{noBackground:true});
      const input=decode(buf);
      const layers=input.children.map(item=>{
        const props=psdReadSpecial(input,item,agPsd.getLayerCanvas(item),warnings);
        return layer(props.src,item.name,item.left,item.top,props);
      });
      const [obj,shape,maskedImage]=layers;
      check(shape.w===30&&shape.h===24&&shape.x===28&&shape.y===16,'missing shape cache bounds');
      check(rgba(shape.src,2,2)==='17,204,153,255'&&rgba(shape.src,9,6)==='0,0,0,0','fill and boolean subtraction');
      check(psdShapeColor(shape)==='#11cc99','shape color');
      const old={...shape};
      check(psdSetShapeColor(shape,'#fe1234')&&rgba(shape.src,2,2)==='254,18,52,255','shape recolor');
      check(rgba(old.src,2,2)==='17,204,153,255'&&psdShapeColor(old)==='#11cc99','unchanged history');
      const preview=psdVectorPixels(maskedImage,maskedImage.src);
      check(rgba(preview,0,0)==='0,0,0,0'&&rgba(preview,6,5)==='17,153,136,255','mask clipping');
      check(rgba(maskedImage.src,0,0)==='17,153,136,255','raw source');
      layers.push({...obj,x:86,y:24,q:1,w:8,h:12});
      const assets=[],saved=JSON.stringify({layers:layers.map(l=>psdPackSpecial(l.psdSpecial,assets)),assets});
      const loaded=JSON.parse(saved);
      check(loaded.assets.length===1&&loaded.layers[3].asset===0,'one asset after roundtrip');
      layers.forEach((l,i)=>{l.psdSpecial=psdRestoreSpecial(loaded.layers[i],loaded.assets)});
      const output={width:164,height:80,children:[]};
      for(const l of layers){
        const item={name:l.name,canvas:psdLocalCanvas(l,null),left:l.x+10,top:l.y+3};
        psdWriteSpecial(l,item,output,warnings);
        output.children.push(item);
      }
      check(!warnings.size,[...warnings].join('\n'));
      check(output.linkedFiles.length===1,'one embedded source');
      const encoded=agPsd.writePsdUint8Array(output,{noBackground:true}),read=decode(encoded);
      check(read.linkedFiles.length===1&&read.linkedFiles[0].data.join()===data.join(),'embedded file');
      const [logo,form,pic,copy]=read.children;
      check(logo.placedLayer.transform.join()==='18,15,30,15,30,23,18,23','translate');
      check(logo.placedLayer.nonAffineTransform[2]===29,'perspective');
      check(copy.placedLayer.transform.join()==='104,27,104,39,96,39,96,27','rotate');
      check(copy.placedLayer.placed!==logo.placedLayer.placed,'distinct instances');
      check(form.vectorFill.color.r===254&&form.vectorMask.paths.length===2,'native shape');
      check(Math.abs(form.vectorMask.paths[0].knots[0].points[0]-38)<.001,'path translated');
      check(rgba(agPsd.getLayerCanvas(pic),0,0)==='17,153,136,255','unclipped cache');
      const baked={};psdWriteSpecial({...obj,psdChanged:true},baked,output,warnings);
      check(!baked.placedLayer&&warnings.size===1,'edited source must be rasterized');
      const imported=await importPSD(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),'测试');
      openWorkspace(imported.boards);
      check(doc.layers.some(l=>l.psdSpecial?.placedLayer)&&doc.layers.some(l=>psdShapeColor(l)==='#11cc99'),'full import');
      await restore(new Blob([JSON.stringify(encodeProject())]));
      const savedPSD=await exportPSD(doc);
      const reimported=decode(await savedPSD.blob.arrayBuffer());
      check(reimported.linkedFiles[0].data.join()===data.join(),'editor project embedded file');
      check(reimported.children.some(x=>x.vectorFill?.color?.g===204),'editor project shape');
      cloneArtboard();
      const project=encodeProject();
      check(project.psdAssets.length===1,'artboard asset reuse');
      await restore(new Blob([JSON.stringify(project)]));
      const multi=await exportWorkspacePSD(boards);
      const restored=await importPSD(await multi.blob.arrayBuffer(),'多画板');
      const copyBoard=restored.boards[1],movedSmart=copyBoard.layers.find(l=>l.psdSpecial?.placedLayer);
      check(movedSmart.x===8&&movedSmart.psdSpecial.placedLayer.transform[0]===copyBoard.bx+8,'workspace smart transform');
      const single=decode(await (await exportPSD(copyBoard)).blob.arrayBuffer());
      check(single.children[0].placedLayer.transform[0]===8,'standalone transform');
      check(Math.abs(single.children[1].vectorMask.paths[0].knots[0].points[0]-28)<.001,'standalone path');
      check(single.linkedFiles[0].data.join()===data.join(),'standalone asset');
      const generated={width:16,height:16,children:[{name:'形状缓存',left:0,top:0,canvas:solid(16,16,'#11cc99'),
        vectorFill:{type:'color',color:{r:17,g:204,b:153}},vectorMask:{paths:[rect(4,4,8,8)]},
        mask:{left:4,top:4,fromVectorData:true,canvas:solid(8,8,'white')}}]};
      const generatedFile=agPsd.writePsd(generated,{noBackground:true});
      const first=await importPSD(generatedFile,'形状缓存');
      check(!first.doc.layers[0].mask&&rgba(masked(first.doc.layers[0]),0,0)==='0,0,0,0','vector cache preview');
      const second=await importPSD(await (await exportPSD(first.doc)).blob.arrayBuffer(),'形状缓存');
      const regenerated=second.doc.layers[0];
      check(regenerated.psdSpecial.vectorMask.paths.length===1 && rgba(regenerated.src,0,0)==='0,0,0,0' &&
        rgba(regenerated.src,7,7)==='17,204,153,255','preserved generated mask with native path');
      return psdBytesString(encoded);
    });
    console.log('Smart objects and editable vectors OK');
    if(process.env.PSD_PYTHON) {
      execFileSync(process.env.PSD_PYTHON,['-c',`
import sys, io
from psd_tools import PSDImage
p=PSDImage.open(io.BytesIO(sys.stdin.buffer.read()))
assert p[0].kind=='smartobject' and p[3].kind=='smartobject'
assert p[0].smart_object.data[:8]==bytes.fromhex('89504e470d0a1a0a')
assert p[0].smart_object.data==p[3].smart_object.data
assert p[1].kind=='shape' and p[1].has_vector_mask() and p[2].has_vector_mask()
assert tuple(p[0].smart_object.transform_box)==(18,15,30,15,30,23,18,23)
print('psd-tools smart object and vector records OK')
`],{input:Buffer.from(out,'base64'),stdio:['pipe','inherit','inherit']});
    }
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
