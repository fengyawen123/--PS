// Offline test of the real editing controls, glyph hit-testing and PSD output.
const {chromium}=require('playwright');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
async function test(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(join(__dirname,'../光屿图片编辑器.html')).href);
  await page.waitForSelector('.row.current');
  await page.evaluate(()=>{
   const l=textLayer({value:'ABCD\nEFGH',size:36,font:'Arial',bold:false,color:'#ffffff',spacing:0},320,150);
   start({name:'排版',w:640,h:420,layers:[l]});
   startInline(l)
  });
  const dragText=async(line,a,b)=>{
   const [p,q]=await page.evaluate(([i,a,b])=>{
    const s=inlineEdit,r=stage.getBoundingClientRect(),line=s.lines[i];
    return [a,b].map(i=>{
     const p=s.typeMatrix.transformPoint({x:typeX(line,i),y:(line.top+line.bottom)/2});
     return [p.x+r.left,p.y+r.top]
    });
   },[line,a,b]);
   await page.mouse.move(...p);
   await page.mouse.down();
   await page.mouse.move(...q,{steps:4});
   await page.mouse.up();
   assert.deepEqual(await page.evaluate(()=>[inlineEdit.field.selectionStart,inlineEdit.field.selectionEnd]),[a,b]);
  };
  await dragText(0,1,3);
  await page.fill('#typeSize','52');
  await page.fill('#typeSpacing','2');
  await page.selectOption('#typeFont','Georgia');
  await page.check('#typeBold');
  await page.keyboard.press('Meta+i');
  assert.ok(await page.isChecked('#typeItalic'));
  await page.check('#typeUnderline');
  await page.fill('#typeShift','6');
  await page.locator('#typeColor').evaluate(el=>{
   el.value='#ff2211';el.dispatchEvent(new Event('input',{bubbles:true}))
  });
  await dragText(1,5,9);
  await page.selectOption('#typeAlign','right');
  await page.fill('#typeLeading','80');
  if(process.env.TYPE_SCREENSHOT)await page.screenshot({path:process.env.TYPE_SCREENSHOT});
  await page.click('#inlineApply');
  await page.evaluate(async()=>{
   const check=(value,message)=>{if(!value)throw Error(message)};
   function verify(d){
    const at=i=>({...d.style,...typeRunAt(d.styleRuns,i)});
    const target=at(1);
    check(d.text==='ABCD\nEFGH','Text');
    check(at(0).font.name==='ArialMT'&&at(3).fontSize===36&&at(3).fillColor.g===255,'Adjacent styles');
    check(target.font.name==='Georgia-Bold'&&target.fontSize===52&&at(2).tracking===38,'Font and tracking');
    check(target.fillColor.r===255&&Math.round(target.fillColor.g)===34&&Math.round(target.fillColor.b)===17,'Color '+JSON.stringify(target.fillColor));
    check(target.fauxItalic&&target.underline&&target.baselineShift===6,'Decorations');
    check(at(5).leading===80&&!at(5).autoLeading,'Leading');
    check(measurePointText(d)[1].base===80,'Rendered leading');
    const align=i=>({...d.paragraphStyle,...typeRunAt(d.paragraphStyleRuns,i)}).justification;
    check(align(0)==='center'&&align(5)==='right','Paragraphs')
   }
   const l=doc.layers[0];
   verify(l.psdText);
   const old=l.psdText,pixels=l.src;
   startInline(l);
   $('#typeSize').value=50;
   $('#typeSize').dispatchEvent(new InputEvent('input',{bubbles:true}));
   finishInline(false);
   check(l.psdText===old&&l.src===pixels,'Cancel');
   await restore(new File([JSON.stringify(encodeProject())],'layout.gy'));
   verify(doc.layers[0].psdText);
   const ps=agPsd.readPsd(await (await exportPSD(doc)).blob.arrayBuffer()).children[0].text;
   verify(ps);
   const emoji=formatTypeRange({...old,text:'A🌅Z',styleRuns:undefined},'typeUnderline',true,1,2);
   check(emoji.styleRuns.map(r=>r.length).join()==='1,2,1','Emoji split')
  });
  assert.deepEqual(errors,[]);
  console.log('Mixed text selection, font, decorations, baseline, paragraphs, cancel, GY and PSD OK')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});
