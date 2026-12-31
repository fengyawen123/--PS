import AppKit
import WebKit

@MainActor
func runSmokeTests(_ app:Editor) {
    let web = app.web!
    let root = Bundle.main.bundleURL.deletingLastPathComponent()
    print("APP READY",app.window.title,NSApp.mainMenu!.items.map{$0.title})
    fflush(stdout)
    func check(_ code:String,arguments:[String:Any]=[:]) async throws -> Any {
        try await withCheckedThrowingContinuation { reply in web.callAsyncJavaScript(code,arguments:arguments,in:nil,in:.page) { result in reply.resume(with:result) } }
    }
    func snap(_ name:String) async throws {
        try await Task.sleep(nanoseconds:350_000_000)
        let img = try await web.takeSnapshot(configuration:nil)
        guard let data=img.tiffRepresentation,let png=NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:]) else { fatalError("missing snapshot") }
        try png.write(to:root.appendingPathComponent(name+".png"))
    }
    // Deliver real AppKit events to this test window only, with no global
    // cursor movement. A synthetic DOM event would miss WebKit's own menu.
    func layerMenuTest() async throws {
        let target = try await check("""
        const label=doc.layers.find(l=>l.text?.value==='CANADIAN ROCKIES');
        const row=document.querySelector('.row[data-layer="'+label.id+'"] .lname');
        row.scrollIntoView({block:'center'});
        window.layerMenuProbe={id:label.id,before:id,index,dirty,doc:clone(doc)};
        document.addEventListener('contextmenu',e=>layerMenuProbe.event=e,{once:true,capture:true});
        const r=row.getBoundingClientRect();
        return [r.x+r.width/2,r.y+r.height/2]
        """) as! [Double]
        let point = NSPoint(x:target[0], y:web.isFlipped ? target[1] : web.bounds.height - target[1])
        let location = web.convert(point,to:nil)
        for type in [NSEvent.EventType.rightMouseDown,.rightMouseUp] {
            guard let e = NSEvent.mouseEvent(with:type, location:location, modifierFlags:[],
                timestamp:ProcessInfo.processInfo.systemUptime, windowNumber:app.window.windowNumber,
                context:nil, eventNumber:0, clickCount:1, pressure:1) else { fatalError("Missing secondary click") }
            app.window.sendEvent(e)
        }
        try await snap("layer-menu")
        let opened = try await check("""
        const {event,id:target}=layerMenuProbe;
        return !!(event?.isTrusted && event.defaultPrevented && id===target && !menu.hidden &&
            +document.querySelector('.row.current')?.dataset.layer===target &&
            menu.querySelector('button[data-a=duplicate]') && menu.querySelector('button[data-a=effects]'));
        """) as? Bool
        for type in [NSEvent.EventType.keyDown,.keyUp] {
            guard let e = NSEvent.keyEvent(with:type, location:.zero, modifierFlags:[],
                timestamp:ProcessInfo.processInfo.systemUptime, windowNumber:app.window.windowNumber,
                context:nil, characters:"\u{1b}", charactersIgnoringModifiers:"\u{1b}", isARepeat:false,
                keyCode:53) else { fatalError("Missing escape key") }
            app.window.sendEvent(e)
        }
        guard opened==true else { throw NSError(domain:"LayerMenu",code:1,userInfo:[NSLocalizedDescriptionKey:"Missing layer context menu"]) }
        print(try await check("""
        const state=layerMenuProbe;
        if(!menu.hidden || index!==state.index || dirty!==state.dirty ||
           JSON.stringify(clone(doc))!==JSON.stringify(state.doc))throw Error('Layer menu Esc changed the document');
        selectOnCanvas(doc.layers.find(l=>l.id===state.before));
        action('deselect');
        delete window.layerMenuProbe;
        return 'NATIVE LAYER MENU PASS'
        """))
    }
    Task { @MainActor in
       do {
         if let phase=ProcessInfo.processInfo.environment["GY_RECOVERY_TEST"] {
             if phase=="write" {
                 print(try await check("""
                 window.confirm=()=>true;window.alert=s=>{throw Error(s)};
                 const families=await callMac('fontFamilies');
                 const face=await callMac('fontFaceForFamily',{family:'Helvetica',bold:true});
                 if(!families.length||!face?.name)throw Error('font resolution');
                 const l=layer(cn(64,48),'第一版');
                 ctx(l.src).fillRect(3,2,45,40);
                 start({name:'自动恢复测试',w:64,h:48,layers:[l]});
                 commit('修改');const t=Date.now();
                 while(!recoverySession.time&&Date.now()-t<8000)await delayPaint();
                 if(!recoverySession.time||!dirty)throw Error(recoverySession.error||'checkpoint timer');
                 if(!await smartAction('smartConvert')||!await smartAction('smartEdit'))throw Error('smart edit');
                 action('add');cur().name='未应用图层';commit('修改草稿');
                 if(!await recoveryFlush())throw Error(recoverySession.error||'smart checkpoint');
                 const {items}=await recoveryStorage('List');
                 if(items.length!==2||!items[0].title.includes('草稿'))throw Error('rotation or header');
                 let rejected=false;
                 try{await recoveryStorage('Delete',{id:'../outside'})}catch{rejected=true}
                 if(!rejected)throw Error('unsafe identifier');
                 return ['NATIVE RECOVERY WRITE PASS',face.name,items.map(i=>i.title)];
                 """))
                 guard app.window.isDocumentEdited else {fatalError("autosave cleared dirty flag")}
             } else {
                 print(try await check("""
                 window.confirm=()=>true;window.alert=s=>{throw Error(s)};
                 const t=Date.now();
                 while(!document.querySelector('#recoveryCenter')&&Date.now()-t<4000)await delayPaint();
                 if(document.querySelectorAll('[data-restore]').length!==2)throw Error('missing startup copies');
                 document.querySelector('[data-restore]').click();
                 while(busy&&Date.now()-t<9000)await delayPaint();
                 if(!dirty||!smartActive()||doc.layers.length!==2||cur().name!=='未应用图层')
                   throw Error('missing nested draft');
                 if(!await smartAction('smartApply')||!smartLayer(cur())||doc.name!=='自动恢复测试')
                   throw Error('parent not restored');
                 if(!await save()||dirty||(await recoveryStorage('List')).items.length)throw Error('save and cleanup');
                 const label=textLayer({value:'ABCD',size:14,font:'Arial',spacing:0,color:'#ffffff'},32,24);
                 insert(label,'文字');startInline(label);
                 inlineEdit.field.setSelectionRange(1,3);
                 const size=document.querySelector('#typeSize');
                 size.value=20;size.dispatchEvent(new Event('input',{bubbles:true}));
                 if(!finishInline(true))throw Error('type range');
                 insert(layer(cn(64,48),'Levels',0,0,{psdAdjustment:{type:'levels',channels:[
                   {shadowInput:15,highlightInput:235,midtoneInput:1.12,shadowOutput:0,highlightOutput:255}
                 ]},mask:whiteCanvas(64,48)}),'色阶');
                 const file=await exportPSD(doc);
                 if(!await download(file.blob,'Compatibility.psd'))throw Error('Adobe fixture');
                 await save();
                 return 'NATIVE RECOVERY RESTART PASS'
                 """))
             }
             // Stop without AppKit's graceful close / discard path.
             fflush(stdout);exit(0)
         }
         print(try await check("return [document.body.className,doc.w,doc.h,cur().name,doc.layers.length,typeof agPsd,cn(5,5).toDataURL('image/webp').slice(0,22)]"))
         try await snap("home")
         try await layerMenuTest()
         print(try await check("""
         const blob=await encodePixels(image,'webp',.93);
         const header=await blob.slice(8,12).text();
         if(header!=='WEBP')throw Error('Wrong WebP payload');
         return [header,blob.size]
         """))
         print(try await check("""
         const a=(c,x,y)=>ctx(c).getImageData(x,y,1,1).data[3];
         const err=[];window.alert=(s)=>err.push(s);window.confirm=()=>true;
         await cutout();
         if(!cur().mask) throw Error(err.join(',')||'cutout failed');
         if(a(image,970,825)<230||a(image,970,52)>5)throw Error('mask alignment');
         action('view-red');
         return ['mask',cur().mask.width,cur().mask.height,a(cur().mask,970,825),a(cur().mask,970,52),err]
         """))
         try await snap("overlay")
         print(try await check("""
         action('view-light');action('fitSubject');
         const {w,h}=subjectPixels(cur());
         if(w>400||h>400||w<80||h<80)throw Error('Wrong subject extent');
         document.querySelector('#toast').hidden=true;
         return ['Subject PNG',w,h]
         """))
         try await snap("detail")
         _ = try await check("action('fit');return true")
         print(try await check("""
         const original=doc.name;
         const success=await save();
         if(!success||dirty)throw Error('Save project panel failed');
         await exportSubject();
         await openDesktop(false);
         if(doc.name!==original||dirty)throw Error('Cancel open modified current project');
         return 'Native save and simulated cancel verified'
         """))
         let project=try app.readFile(root.appendingPathComponent("山野漫游.gy"))
         print(try await check("""
         await receiveDesktopFile(file);
         if(!doc.layers[0].mask||!doc.layers[2].text)throw Error('Project roundtrip failed');
         return 'Native project restored with mask and type'
         """,arguments:["file":project]))
         let encoded = try await check("""
         action('view-normal');
         const {blob}=await exportPSD(doc);
         return await blobData(blob)
         """)
         let file = root.appendingPathComponent("划船人.psd")
         try Data(base64Encoded:encoded as! String)!.write(to:file)
         print("PSD",file.path)
         let info = try app.readFile(file)
         let result = try await check("""
         await receiveDesktopFile(file);
         const photo=doc.layers[0];
         if(doc.name!=='划船人'||doc.layers.length!==4||!photo.mask||ctx(photo.mask).getImageData(970,825,1,1).data[3]<230)throw Error('open PSD lost mask');
         maskFocus(photo);action('maskInvert');action('undo');
         return [doc.name,doc.layers.length,cur().name,!!cur().mask,!!cur().maskDisabled,dirty];
         """,arguments:["file":info])
         print(result)
         if let external=ProcessInfo.processInfo.environment["ADOBE_PSD"] {
             let file=try app.readFile(URL(fileURLWithPath:external))
             print(try await check("""
             await receiveDesktopFile(file);
             const l=doc.layers.find(x=>x.name==='湖畔日落'),mask=l&&l.mask;
             if(doc.name!=='Adobe-roundtrip'||doc.layers.length!==4||!mask)throw Error('No Adobe PSD / mask');
             const a=(x,y)=>ctx(mask).getImageData(x-l.x,y-l.y,1,1).data[3];
             if(a(970,825)<230||a(970,52)>5)throw Error('Adobe mask values');
             if(modal.open)modal.close();
             maskFocus(l);action('maskInvert');action('undo');
             if(!editingMask()||cur()!==doc.layers.find(x=>x.name==='湖畔日落'))throw Error('mask undo lost focus');
             return ['ADOBE PSD PASS',doc.name,doc.layers.length,l.mask.width,l.mask.height,a(970,825),a(970,52)]
             """,arguments:["file":file]))
         }
         try await snap("reopened")
         guard NSApp.mainMenu!.items.count>6,app.window.isDocumentEdited else { fatalError("missing native status") }
         print(try await check("""
         openWorkspace(exampleBoards(sample),0,120,'artboard');
         if(boards.length!==3||tool!=='artboard'||!boards[2].layers[1].mask)throw Error('Board example');
         boards.forEach(b=>b.name='山野漫游 · 多画板');
         commit('重命名项目');
         if(!await save())throw Error('Board save');
         await saveBoardZip(boards,{format:'png',quality:100,name:'山野漫游 · PNG'});
         return [boards.length,boards.map(b=>b.title),doc.name]
         """))
         let artFile=try app.readFile(root.appendingPathComponent("山野漫游 · 多画板.gy"))
         print(try await check("""
         await receiveDesktopFile(file);
         if(boards.length!==3||boards[1].bx!==1656||!boards[2].layers[1].mask||!boards[0].layers[2].text)throw Error('Board restore');
         action('boardDuplicate');if(boards.length!==4)throw Error('Duplicate failed');
         action('undo');if(boards.length!==3)throw Error('Workspace undo failed');
         action('boardFit');document.querySelector('#toast').hidden=true;
         return ['ARTBOARDS PASS',boards.length,boards.map(b=>b.layers.length)]
         """,arguments:["file":artFile]))
         try await snap("artboards")
         if let source=ProcessInfo.processInfo.environment["ARTBOARD_PSD"] {
             // Only test-host saves are enabled here. Always write to the
             // isolated build directory, never to the user's input file.
             let sourceFile=try app.readFile(URL(fileURLWithPath:source))
             print(try await check("""
             window.fixtureState=()=>boards.map(b=>[b.title,b.w,b.h,b.bx,b.by,
               b.layers.length,b.layers.filter(l=>l.text).length,
               new Set(b.layers.flatMap(l=>l.groups||[])).size]);
             await receiveDesktopFile(file);
             if(boards.length<2 || modal.open || tool!=='move')throw Error('Unexpected dialog or lost boards');
             window.psdExpected=JSON.stringify(fixtureState());
             if(!await save())throw Error('Save imported project');
             await writePSD('PSD-roundtrip',true);
             document.querySelector('#toast').hidden=true;
             return ['MAC PSD',fixtureState(),doc.title,Array.from(psdLocalFaces)]
             """,arguments:["file":sourceFile]))
             try await snap("psd-boards")
             let hasText = try await check("""
             const layer=doc.layers.filter(l=>l.text&&layerVisible(l)&&!layerLocked(l)&&l.groups?.length)
               .sort((a,b)=>b.w-a.w)[0];
             if(!layer)return false;
             const p={x:layer.x+layer.w/2,y:layer.y+layer.h/2};
             if(hit(p)!==layer)throw Error('Layer picking missed visible type');
             selectOnCanvas(layer);
             if(+document.querySelector('.row.current').dataset.layer!==layer.id)throw Error('Selection mismatch');
             startInline(layer,p);
             if(modal.open||document.activeElement!==inlineEdit.field)throw Error('Native text input inactive');
             const field=inlineEdit.field.getBoundingClientRect();
             if(field.width<1||field.height<1)throw Error('Invisible canvas editor');
             return true
             """) as? Bool
             if hasText==true {
                 try await snap("inline")
                 print(try await check("""
                 const old=cur().text.value,source=cur().src,n=index;
                 const input=inlineEdit.field;
                 input.value='直接编辑';input.dispatchEvent(new Event('input',{bubbles:true}));
                 if(cur().text.value!==input.value||cur().src===source||index!==n)throw Error('Live text preview');
                 finishInline(false);
                 if(cur().text.value!==old||cur().src!==source||index!==n||dirty)throw Error('Inline cancel');
                 startInline(cur());
                 inlineEdit.field.value='直接编辑';
                 inlineEdit.field.dispatchEvent(new Event('input',{bubbles:true}));
                 finishInline(true);
                 if(cur().text.value!=='直接编辑'||index!==n+1)throw Error('Commit');
                 action('undo');
                 if(cur().text.value!==old||cur().src!==source)throw Error('Undo type');
                 return 'NATIVE INLINE PASS'
                 """))
             }
             print(try await check("""
             const board=boards.find(b=>b.w===1120&&b.h===632);
             const label=board?.layers.find(l=>l.text?.value.includes('APP')&&l.psdText?.styleRuns?.some(r=>r.style.tracking===-500));
             if(!label)return 'No mixed tracking fixture';
             activateBoard(board,true,false);
             const old=label.text.value;
             const ranges=t=>t.styleRuns?.map(r=>[r.length,r.style.tracking]);
             const expected=ranges(label.psdText);expected[0][0]++;
             const value='新'+old;
             startInline(label);
             inlineEdit.field.setRangeText('新',0,0,'end');
             inlineEdit.field.dispatchEvent(new Event('input',{bubbles:true}));
             if(!finishInline(true))throw Error('Mixed type commit');
             const bytes=await (await exportWorkspacePSD(boards)).blob.arrayBuffer();
             const raw=agPsd.readPsd(bytes,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});
             const types=l=>l.children?l.children.flatMap(types):l.text?[l.text]:[];
             const exported=types(raw).find(t=>t.text===value);
             if(!exported||JSON.stringify(ranges(exported))!==JSON.stringify(expected))throw Error('Lost tracking on PSD export');
             action('undo');
             if(cur().text.value!==old)throw Error('Mixed type undo');
             return ['NATIVE TYPE RUNS PASS',ranges(exported)]
             """))
             let projectFile=try app.readFile(root.appendingPathComponent(URL(fileURLWithPath:source).deletingPathExtension().lastPathComponent+".gy"))
             let psdCopy=try app.readFile(root.appendingPathComponent("PSD-roundtrip.psd"))
             print(try await check("""
             for(const file of [project,copy]){
               await receiveDesktopFile(file);
               if(modal.open || JSON.stringify(fixtureState())!==psdExpected)throw Error('PSD or project roundtrip mismatch');
             }
             action('boardEdit');
             document.querySelector('#toast').hidden=true;
             return ['NATIVE MULTI-PSD PASS',fixtureState(),cur().name,document.querySelectorAll('.folderRow').length]
             """,arguments:["project":projectFile,"copy":psdCopy]))
             try await snap("psd-layers")
             let groupReady=try await check("""
             const target=boards.find(b=>b.w===1120&&b.h===632);
             const members=target?.layers.filter(l=>l.groups?.at(-1)?.name==='扫码按钮');
             if(members?.length!==2)return false;
             activateBoard(target,false,false);fitBoards();
             const select=document.querySelector('#pickMode');
             select.value='group';select.dispatchEvent(new Event('change',{bubbles:true}));
             const label=members.find(l=>l.text);
             pickMembers(pickUnit(label),label);
             if(document.querySelectorAll('.row.chosen').length!==2)throw Error('Multi-select rows');
             const before=members.map(l=>[l.x,l.y]);
             nudgeSelection(10,12,'移动整个按钮');
             if(members.some((l,i)=>l.x!==before[i][0]+10||l.y!==before[i][1]+12))throw Error('Move group');
             const buf=await (await exportWorkspacePSD(boards)).blob.arrayBuffer();
             const reopened=await importPSD(buf,'整组验证');
             const moved=reopened.boards.find(b=>b.w===1120).layers.filter(l=>l.groups?.at(-1)?.name==='扫码按钮');
             if(moved.length!==2||!moved.some(l=>l.text)||moved.some((l,i)=>l.x!==members[i].x||l.y!==members[i].y))
               throw Error('Group PSD roundtrip');
             action('undo');
             if(selectedLayers().length!==2||selectedLayers().some((l,i)=>l.x!==before[i][0]||l.y!==before[i][1]))
               throw Error('Group undo');
             document.querySelector('#toast').hidden=true;
             return true
             """) as? Bool
             if groupReady==true {
                 try await snap("group-selection")
                 print("NATIVE MULTI-SELECTION PSD PASS")
             }
         }
         print(try await check("""
         const c=cn(50,50);
         paint(ctx(c),layer(whiteCanvas(10,10),'fx',20,20,{psdEffects:{
          stroke:[{enabled:true,position:'outside',size:{units:'Pixels',value:3},color:{r:255,g:0,b:0}}]
         }}));
         if(ctx(c).getImageData(18,25,1,1).data[0]!==255)throw Error('Native stroke');
         const fixture=boards.find(b=>b.w===1120&&b.h===632);
         if(fixture)activateBoard(fixture,true,false);
         else start({...blankBoard('横版',1120,632,'#101b39'),name:'绘图'});
         boards.forEach(b=>b.name='绘图与图层效果示例');
         id=doc.layers.at(-1).id;
         setTool('shape');
         chooseDrawingTool('choose-roundRect');
         const drawShape=(x,y,u,v)=>{
          vectorDown({},{x,y},{startX:0,startY:0,p:{x,y}});
          vectorMotion({clientX:u-x,clientY:v-y},{x:u,y:v},drag);
          endDrag()
         };
         drawShape(817,44,1027,124);
         if(cur().vector.kind!=='roundRect'||cur().w!==210||cur().h!==80)throw Error('Shape size');
         setTool('move');
         selectOnCanvas(cur());
         if(round(parseFloat(box.style.width)/zoom)!==210||round(parseFloat(box.style.height)/zoom)!==80)
          throw Error('Wrong transform handles');
         document.querySelector('#toast').hidden=true;
         return ['NATIVE BOUNDS PASS',cur().w,cur().h]
         """))
         try await snap("shape-bounds")
         print(try await check("""
         action('effects');
         document.querySelector('[data-effect=patternOverlay]').click();
         const overlay=document.querySelector('[data-fx=opacity]');
         overlay.value=28;overlay.dispatchEvent(new Event('input',{bubbles:true}));
         document.querySelector('[data-effect=gradientOverlay]').click();
         const grad=document.querySelector('[data-fx=opacity]');
         grad.value=80;grad.dispatchEvent(new Event('input',{bubbles:true}));
         document.querySelector('[data-effect=outerGlow]').click();
         document.querySelector('[data-effect=stroke]').click();
         const size=document.querySelector('[data-fx=size]');
         size.value=2;size.dispatchEvent(new Event('input',{bubbles:true}));
         return document.querySelectorAll('#fxItems .fxItem').length
         """))
         try await snap("style")
         print(try await check("""
         document.querySelector('#submit').click();
         if(!cur().psdEffects?.stroke||!hasEffects(cur()))throw Error('Native layer styles');
         setTool('arrow');
         vectorDown({},{x:535,y:143},{startX:0,startY:0,p:{x:535,y:143}});
         vectorMotion({clientX:-155,clientY:30},{x:380,y:173},drag);endDrag();
         if(cur().vector.kind!=='arrow'||cur().vector.points.length!==7)throw Error('Arrow');
         setTool('pen');
         for(const [x,y,u,v] of [[90,100,155,55],[254,72,315,87],[412,88,452,59]]){
           penDown({},{x,y},{startX:0,startY:0,p:{x,y}});
           penMotion({clientX:u-x,clientY:v-y},{x:u,y:v},drag);endDrag()
         }
         penFinish(false);setTool('direct');
         const path=cur();
         if(!penUsable(path)||path.vector.closed)throw Error('Path');
         penState.anchor={id,i:1};penRefresh();
         if(!await save())throw Error('Styles project');
         const saved=await exportWorkspacePSD(boards);
         const parsed=await importPSD(await saved.blob.arrayBuffer(),'重开矢量图层');
         if(parsed.warnings.length)throw Error('Unexpected PSD warning: '+parsed.warnings.join(', '));
         const layers=parsed.boards.find(b=>b.w===1120&&b.h===632).layers;
         if(!layers.some(l=>l.vector&&!l.vector.closed&&l.vector.points.length===3)||
            !layers.some(l=>l.vector?.points.length===7)||
            !layers.some(l=>l.vector&&hasEffects(l)&&l.fxPatterns?.length))throw Error('Missing vector or style record');
         await download(saved.blob,'绘图与图层效果示例.psd');
         document.querySelector('#toast').hidden=true;
         return 'NATIVE VECTOR AND EFFECTS PASS'
         """))
         try await snap("curves")
         print(try await check("""
         const base=layer(whiteCanvas(32,32),'基底',120,110);
         const top=layer(whiteCanvas(400,350),'剪贴');
         start({name:'交互验证',w:400,h:350,layers:[base,top]},top.id);
         desktopCommand('clipLayer');
         const alpha=(x,y)=>ctx(image).getImageData(x,y,1,1).data[3];
         if(!top.psdClipping||alpha(5,5)||hit({x:5,y:5})||alpha(130,120)!==255||hit({x:130,y:120})!==top)
           throw Error('Native clipping');
         scaleTo(.25);selectOnCanvas(base);
         if(handle({x:136,y:126})!==-1||handle({x:160,y:150})!==4)throw Error('Tiny handle zones');
         return 'NATIVE CLIP AND HANDLE PASS'
         """))
         print("NATIVE PASS",root.path)
         fflush(stdout); exit(0)
       }catch{print("FAIL",(error as NSError).userInfo);fflush(stdout);exit(1)}
    }
}
