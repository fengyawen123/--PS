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
    func mouse(_ type:NSEvent.EventType, _ xy:[Double]) {
        let point = NSPoint(x:xy[0], y:web.isFlipped ? xy[1] : web.bounds.height - xy[1])
        guard let event = NSEvent.mouseEvent(with:type, location:web.convert(point,to:nil), modifierFlags:[],
            timestamp:ProcessInfo.processInfo.systemUptime, windowNumber:app.window.windowNumber,
            context:nil, eventNumber:0, clickCount:1, pressure:1) else { fatalError("Missing mouse event") }
        // A background NSWindow consumes the first left click to gain focus.
        // Send it to WebKit without taking focus from the user's active app.
        switch type {
        case .leftMouseDown: web.mouseDown(with:event)
        case .leftMouseUp: web.mouseUp(with:event)
        case .leftMouseDragged: web.mouseDragged(with:event)
        default: app.window.sendEvent(event)
        }
    }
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
        mouse(.rightMouseDown,target);mouse(.rightMouseUp,target)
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
    func boardSaveMenuTest() async throws {
        let row = try await check("""
        const visible=boards.filter(b=>b.psdArtboard&&!b.psdArtboard.hidden);
        const target=visible.find(b=>b.w===520&&b.h===780)||visible[0];
        if(!target)throw Error('Missing a visible PSD artboard');
        activateBoard(target,false,false);fitBoards();
        const label=doc.layers.find(l=>l.text?.value==='点击扫码'&&layerVisible(l)&&!layerLocked(l));
        if(label)selectOnCanvas(label);
        const row=document.querySelector('#rows .artVisibility');
        row.scrollIntoView({block:'nearest',behavior:'instant'});
        window.boardSaveProbe={doc,id,dirty,index,revision:hist[index],tool,zoom,recoverySession};
        row.addEventListener('contextmenu',e=>boardSaveProbe.event=e,{once:true});
        const r=row.getBoundingClientRect();
        return [r.x+r.width/2,r.y+r.height/2]
        """) as! [Double]
        mouse(.rightMouseDown,row);mouse(.rightMouseUp,row)
        try await snap("board-save-menu")
        let button = try await check("""
        const button=menu.querySelector('button[data-a=boardPNG]:enabled');
        if(!boardSaveProbe.event?.isTrusted||!boardSaveProbe.event.defaultPrevented||menu.hidden||!button)
          throw Error('Missing artboard PNG save command');
        button.addEventListener('click',e=>boardSaveProbe.clicked=e.isTrusted,{once:true});
        const r=button.getBoundingClientRect();
        return [r.x+r.width/2,r.y+r.height/2]
        """) as! [Double]
        mouse(.leftMouseDown,button);mouse(.leftMouseUp,button)
        let expected = try await check("""
        const state=boardSaveProbe,start=Date.now();
        while((!state.clicked||busy)&&Date.now()-start<10000)await delayPaint();
        if(!state.clicked||busy||!menu.hidden||modal.open)throw Error('Artboard PNG save did not finish');
        if(doc!==state.doc||id!==state.id||dirty!==state.dirty||index!==state.index||
           hist[index]!==state.revision||tool!==state.tool||zoom!==state.zoom||recoverySession!==state.recoverySession)
          throw Error('Saving an artboard changed the editor state');
        delete window.boardSaveProbe;
        return [boardArchive.safeName(doc.title,'画板')+'.png',doc.w,doc.h]
        """) as! [Any]
        // TEST_HOST writes only beside the temporary test bundle.
        let output = root.appendingPathComponent(expected[0] as! String)
        let data = try Data(contentsOf:output)
        guard data.starts(with:[137,80,78,71,13,10,26,10]), let bitmap=NSBitmapImageRep(data:data),
              bitmap.pixelsWide == expected[1] as? Int, bitmap.pixelsHigh == expected[2] as? Int else {
            throw NSError(domain:"BoardSave",code:1,userInfo:[NSLocalizedDescriptionKey:"Wrong artboard PNG format or size"])
        }
        print("NATIVE BOARD SAVE PASS",output.lastPathComponent,bitmap.pixelsWide,bitmap.pixelsHigh)
    }
    func toolbarTest() async throws {
        _ = try await check("""
        start({w:600,h:400,layers:[layer(scaled(sample,600,400),'湖畔日落')],name:'工具栏验证'});
        window.toolProbe={
          clicked:null,
          async waitFor(ready){
            const start=Date.now();
            while(!ready()&&Date.now()-start<1500)await delayPaint()
          },
          point(x,y){
            const b=board.getBoundingClientRect();
            return [b.left+x*zoom,b.top+y*zoom]
          },
          anchors(){return penTransform(cur().vector.points,fromLocal(cur()))}
        };
        return true
        """)
        func clickTool(_ key:String) async throws {
            let xy = try await check("""
            const button=document.querySelector('#tools [data-tool="'+key+'"]');
            if(!button)throw Error('Missing tool '+key);
            button.scrollIntoView({block:'nearest',behavior:'instant'});
            const r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
            if(!button.contains(document.elementFromPoint(x,y)))throw Error('Obscured '+key);
            toolProbe.clicked=null;
            button.addEventListener('click',e=>{if(e.isTrusted)toolProbe.clicked=key},{once:true});
            return [x,y]
            """,arguments:["key":key]) as! [Double]
            mouse(.leftMouseDown,xy);mouse(.leftMouseUp,xy)
            _ = try await check("""
            await toolProbe.waitFor(()=>toolProbe.clicked);
            const active=document.querySelectorAll('#tools [data-tool].active');
            if(toolProbe.clicked!==key||tool!==key||active.length!==1||active[0].dataset.tool!==key)
              throw Error('Toolbar click failed for '+key+' / current '+tool);
            return true
            """,arguments:["key":key])
        }
        for key in ["artboard","move","select","wand","crop","pick","brush","erase","fill",
                    "pen","text","arrow","hand","zoom","shape"] {
            try await clickTool(key)
        }
        let corners = try await check("""
        if(index!==0||doc.layers.length!==1)throw Error('Tool switch edited the document');
        return [toolProbe.point(120,120),toolProbe.point(430,290)]
        """) as! [[Double]]
        mouse(.leftMouseDown,corners[0]);mouse(.leftMouseDragged,corners[1]);mouse(.leftMouseUp,corners[1])
        _ = try await check("""
        await toolProbe.waitFor(()=>index!==0);
        if(index!==1||doc.layers.length!==2||!penUsable(cur()))throw Error('Shape drag did not create a path');
        return true
        """)
        try await clickTool("direct")
        let points = try await check("""
        if(!penState.overlay||penState.overlay.hidden)throw Error('Direct selection overlay missing');
        toolProbe.before=toolProbe.anchors();
        const a=toolProbe.before[0];
        return [toolProbe.point(a.x,a.y),toolProbe.point(a.x+24,a.y-35)]
        """) as! [[Double]]
        mouse(.leftMouseDown,points[0]);mouse(.leftMouseUp,points[0])
        _ = try await check("""
        await toolProbe.waitFor(()=>penSelection()===0);
        if(penSelection()!==0||index!==1)throw Error('Anchor selection failed');
        return true
        """)
        mouse(.leftMouseDown,points[0]);mouse(.leftMouseDragged,points[1]);mouse(.leftMouseUp,points[1])
        _ = try await check("""
        await toolProbe.waitFor(()=>index!==1);
        const old=toolProbe.before,now=toolProbe.anchors(),a=old[0],b=now[0];
        if(index!==2||Math.abs(b.x-a.x-24)>2||Math.abs(b.y-a.y+35)>2||
           now.length!==old.length||now.some((p,i)=>i&&Math.hypot(p.x-old[i].x,p.y-old[i].y)>.01))
          throw Error('Direct selection did not move just the chosen anchor');
        return true
        """)
        try await snap("direct-selection")
        _ = try await check("""
        action('undo');
        if(JSON.stringify(toolProbe.anchors())!==JSON.stringify(toolProbe.before))throw Error('Anchor undo');
        return true
        """)
        try await clickTool("direct")
        let photo = try await check("""
        return [toolProbe.point(475,317),toolProbe.point(522,352)]
        """) as! [[Double]]
        mouse(.leftMouseDown,photo[0]);mouse(.leftMouseUp,photo[0])
        _ = try await check("""
        await toolProbe.waitFor(()=>cur()===doc.layers[0]&&!drag);
        const b=board.getBoundingClientRect(),frame=box.getBoundingClientRect();
        if(tool!=='direct'||cur()!==doc.layers[0]||+document.querySelector('.row.current')?.dataset.layer!==id||
           !penState.overlay.hidden||index!==1||['x','y','width','height'].some(k=>Math.abs(b[k]-frame[k])>1))
          throw Error('Direct selection failed to show the photo frame');
        return true
        """)
        try await snap("direct-photo")
        mouse(.leftMouseDown,photo[0]);mouse(.leftMouseDragged,photo[1]);mouse(.leftMouseUp,photo[1])
        print(try await check("""
        await toolProbe.waitFor(()=>index!==1);
        const alpha=()=>ctx(image).getImageData(2,2,1,1).data[3];
        if(index!==2||Math.abs(cur().x-47)>2||Math.abs(cur().y-35)>2||alpha()!==0)
          throw Error('Direct selection photo drag failed');
        action('undo');
        if(index!==1||doc.layers[0].x||doc.layers[0].y||alpha()!==255)throw Error('Photo move undo');
        delete window.toolProbe;
        return 'NATIVE TOOLBAR PASS · 16 tools, shape drag, direct selection, anchor and photo drags, undo'
        """))
    }
    func documentsTest() async throws {
        guard app.openPanel(multiple:true).allowsMultipleSelection,
              !app.openPanel(multiple:false).allowsMultipleSelection else {
            throw NSError(domain:"Documents",code:1,userInfo:[NSLocalizedDescriptionKey:"Wrong file panel selection mode"])
        }
        // TEST_HOST saves these two fixtures beside the isolated test bundle.
        let names = ["湖畔暖霞.png","山间暮色.png"]
        _ = try await check("""
        window.documentProbe={previous:activeDocument,first:documentEntries.length};
        for(const [i,name] of names.entries()){
          const c=scaled(sample,i?720:480,i?480:320),g=ctx(c);
          g.fillStyle=i?'#0b45902b':'#fb713143';g.fillRect(0,0,c.width,c.height);
          if(!await download(await encodePixels(c,'png',1),name))throw Error('Missing multi-file fixture')
        }
        return true
        """,arguments:["names":names])
        app.application(NSApp,open:names.map { root.appendingPathComponent($0) })
        for _ in 0..<200 {
            if app.pendingFiles.isEmpty { break }
            try await Task.sleep(nanoseconds:50_000_000)
        }
        guard app.pendingFiles.isEmpty else {
            throw NSError(domain:"Documents",code:2,userInfo:[NSLocalizedDescriptionKey:"Finder file queue stalled"])
        }
        _ = try await check("""
        const {first}=documentProbe,second=first+1;
        const tabs=document.querySelectorAll('#documentTabs button[role=tab]');
        if(documentEntries.length!==first+2||tabs.length!==documentEntries.length||
           !tabs[first].textContent.includes('湖畔暖霞')||!tabs[second].textContent.includes('山间暮色')||
           tabs[second].getAttribute('aria-selected')!=='true'||activeDocument!==documentEntries[second]||doc.w!==720)
          throw Error('Finder did not open two ordered document tabs');
        tabs[first].click();
        if(activeDocument!==documentEntries[first]||doc.w!==480||index!==0||dirty)throw Error('Tab click');
        insert(layer(whiteCanvas(20,20),'仅第一张'),'单独编辑');
        if(!switchDocument(second)||doc.w!==720||dirty||index!==0||doc.layers.length!==1)
          throw Error('Independent documents shared edits');
        if(await closeDocument(first)||await prepareDocumentQuit()||
           documentEntries.length!==first+2||activeDocument!==documentEntries[second])
          throw Error('Cancelled close or quit changed the active document');
        return true
        """)
        try await snap("documents")
        print(try await check("""
        const {first,previous}=documentProbe;
        if(!await closeDocument(first+1)||documentEntries.length!==first+1||
           activeDocument!==documentEntries[first]||index!==1||!dirty||cur().name!=='仅第一张')
          throw Error('Closing clean tab lost edits in its neighbor');
        action('undo');
        if(index!==0||doc.layers.length!==1||!switchDocument(documentEntries.indexOf(previous))||
           activeDocument!==previous||doc.name!=='工具栏验证'||index!==1)
          throw Error('Per-document undo or previous workspace lost');
        delete window.documentProbe;
        return 'NATIVE DOCUMENTS PASS · Finder batch, tab switching, independent undo, cancel and close'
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
                 for(let i=0;i<3;i++)if(!await smartAction('smartConvert'))throw Error('wrap nested layer');
                 for(let i=0;i<3;i++)if(!await smartAction('smartEdit'))throw Error('open nested layer');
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
                 if(!dirty||smartChain().length!==3||doc.layers.length!==2||cur().name!=='未应用图层')
                   throw Error('missing nested draft');
                 if(!await smartAction('smartApplyAll')||!smartLayer(cur())||doc.name!=='自动恢复测试')
                   throw Error('parent not restored');
                 if(!await save()||dirty||(await recoveryStorage('List')).items.length)throw Error('save and cleanup');
                 if(!await smartAction('smartEffects'))throw Error('missing smart controls');
                 const menu=document.querySelector('#soPreset');
                 menu.value='flag';menu.dispatchEvent(new Event('change'));
                 document.querySelector('#soAdd').click();
                 document.querySelector('#submit').click();
                 if(modal.open||!smartHasWarp(cur().psdSpecial.placedLayer)||
                    cur().psdSpecial.placedLayer.filter?.list[0].type!=='gaussian blur')throw Error('smart FX');
                 action('newAdjustment');
                 document.querySelector('#submit').click();
                 if(!document.querySelector('.nativeCurve')||cur().psdAdjustment.type!=='curves')throw Error('curve panel');
                 cur().psdAdjustment={type:'curves',channels:[[{input:0,output:0},{input:90,output:118},{input:255,output:255}]]};
                 commit('曲线');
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
                 const path=layer(cn(480,240),'弧线',40,40,{vector:{kind:'path',closed:false,fill:false,stroke:true,
                    strokeWidth:2,strokeColor:'#ffffff',fillColor:'#ffffff',
                    points:[vectorKnot(0,180,0,180,130,0),vectorKnot(480,180,350,0)]}});
                 start({name:'路径文字',w:560,h:320,layers:[path]});
                 action('pathType');
                 document.querySelector('#fields textarea').value='光屿 Path';
                 document.querySelector('#submit').click();
                 if(!isPathType(cur().psdText))throw Error('path text creation');
                 const copy=await exportPSD(doc);
                 const result=await importPSD(await copy.blob.arrayBuffer(),'路径文字');
                 if(!result.doc.layers.some(l=>isPathType(l.psdText)))throw Error('path text PSD reopen');
                 await save();
                 return 'NATIVE RECOVERY RESTART PASS · 3 levels, warp, smart filters, curves, path type'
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
             try await boardSaveMenuTest()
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
         try await toolbarTest()
         try await documentsTest()
         print("NATIVE PASS",root.path)
         fflush(stdout); exit(0)
       }catch{print("FAIL",(error as NSError).userInfo);fflush(stdout);exit(1)}
    }
}
