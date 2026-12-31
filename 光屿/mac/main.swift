import AppKit
import WebKit
import CoreText
import UniformTypeIdentifiers

typealias Reply = (Any?, String?) -> Void
let projectType = UTType(exportedAs: "studio.guangyu.project", conformingTo: .data)
let extensions = ["gy","psd","png","jpg","jpeg","webp","avif","gif","bmp","heic","heif"]
let maxBytes = 128 * 1024 * 1024

@MainActor
final class Editor: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    // Resolve PostScript names locally. Some documents use the full face
    // name with hyphens even though the installed font has a different ID.
    // Accept only a unique full-name match including the weight and style.
    private var fontCatalog: [String: [String:String]] = [:]
    private var fontAliases: [String:[String]] = [:]
    private func lookupFaces(_ requested: [String]) -> [String:[String:String]] {
        func key(_ name:String) -> String {
            name.lowercased().filter { !" -_".contains($0) }
        }
        if fontCatalog.isEmpty {
            for ps in CTFontManagerCopyAvailablePostScriptNames() as! [String] {
                let font = CTFontCreateWithName(ps as CFString, 12, nil)
                let full = CTFontCopyFullName(font) as String
                fontCatalog[ps] = ["name":ps, "family":CTFontCopyFamilyName(font) as String, "full":full]
                fontAliases[key(full),default:[]].append(ps)
            }
        }
        var result: [String:[String:String]] = [:]
        for input in requested {
            if let exact = fontCatalog[input] { result[input]=exact }
            else if let matches=fontAliases[key(input)], matches.count==1 {
                result[input]=fontCatalog[matches[0]]
            }
        }
        return result
    }
    var window: NSWindow!
    var web: WKWebView!
    private(set) var pendingFiles: [(url: URL, place: Bool, batch: Bool)] = []
    private var delivering = false
    var ready = false
    var closing = false
    var processing = false
    let recovery = RecoveryStore()
    var interrupted = false
    var entry: URL { Bundle.main.url(forResource: "Editor", withExtension: "html")! }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.appearance = NSAppearance(named: .darkAqua)
        let bounds = NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1440,height:900)
        let size = NSSize(width: min(1550,bounds.width-56),height:min(990,bounds.height-60))
        window = NSWindow(contentRect: NSRect(origin:.zero,size:size),styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed = false
        window.title = "光屿"
        window.minSize = NSSize(width: 990, height: 650)
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("GuangyuWorkspace")
        window.backgroundColor = NSColor(calibratedWhite:0.11,alpha:1)
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        cfg.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"desktop")
        web = WKWebView(frame:window.contentView!.bounds,configuration:cfg)
        web.underPageBackgroundColor = window.backgroundColor
        web.uiDelegate = self
        web.navigationDelegate = self
        web.allowsLinkPreview = false
        window.contentView = web
        buildMenus([])
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        web.loadFileURL(entry,allowingReadAccessTo:entry)
    }
    func application(_ application: NSApplication, open urls: [URL]) {
        enqueueFiles(urls)
    }
    func enqueueFiles(_ urls: [URL], place: Bool = false) {
        let files = urls.filter { $0.isFileURL && extensions.contains($0.pathExtension.lowercased()) }
        guard !files.isEmpty else { return }
        let batch = files.count > 1 || !pendingFiles.isEmpty
        pendingFiles.append(contentsOf: files.map { ($0, place, batch) })
        if ready { window.makeKeyAndOrderFront(nil) }
        deliverFiles()
    }
    // Finder may send separate events before WebKit is ready or while an
    // earlier batch is loading. Keep only one encoded file in transit.
    private func deliverFiles() {
        guard ready, !delivering, !processing, !closing, !pendingFiles.isEmpty else { return }
        delivering = true
        Task {
            defer { delivering = false }
            while ready, !processing, !closing, let item = pendingFiles.first {
                do {
                    var file: [String: Any] = try await Task.detached(priority: .userInitiated) {
                        try self.readFile(item.url)
                    }.value
                    guard ready, !closing else { return }
                    file["batch"] = item.batch || pendingFiles.count > 1
                    // Retry inside the same WebKit request while a dialog or a
                    // gesture blocks opening, without resending a large PSD.
                    _ = try await web.callAsyncJavaScript("""
                    while ((await receiveFinderFile(file, place)) === false) {
                        await new Promise(resolve => setTimeout(resolve, 200));
                    }
                    """, arguments:["file":file,"place":item.place], contentWorld:.page)
                } catch {
                    if ready { report("无法打开“"+item.url.lastPathComponent+"”\n"+error.localizedDescription) }
                }
                pendingFiles.removeFirst()
            }
        }
    }
    nonisolated func readFile(_ url:URL) throws -> [String:String] {
        let attr = try url.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey])
        guard attr.isRegularFile == true, (attr.fileSize ?? 0) <= maxBytes else {
            throw NSError(domain:"Editor",code:1,userInfo:[NSLocalizedDescriptionKey:"请选择不超过 128 MB 的本地文件。"])
        }
        let data = try Data(contentsOf:url,options:[.mappedIfSafe])
        return ["data":data.base64EncodedString(),"name":url.lastPathComponent]
    }
    private func confirmDocumentClose(_ title: String, smart: Bool) -> String {
        #if TEST_HOST
        return "cancel"
        #else
        let alert = NSAlert()
        if smart {
            alert.messageText = "应用所有智能对象并保存“"+title+"”？"
            alert.informativeText = "关闭将同时结束所有嵌套对象和主项目的编辑。选择全部放弃也会删除该项目的恢复副本。"
            alert.addButton(withTitle:"应用并保存项目")
        } else {
            alert.messageText = "保存对“"+title+"”的修改？"
            alert.informativeText = "保存光屿项目可保留图层、文字和蒙版。选择不保存会删除该项目的恢复副本。"
            alert.addButton(withTitle:"保存项目")
        }
        alert.addButton(withTitle:"取消").keyEquivalent="\u{1b}"
        alert.addButton(withTitle:smart ? "全部放弃" : "不保存")
        switch alert.runModal() {
        case .alertFirstButtonReturn: return "save"
        case .alertThirdButtonReturn: return "discard"
        default: return "cancel"
        }
        #endif
    }
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        // Closing the single window and quitting must check every tab.
        if !closing { NSApp.terminate(nil) }
        return false
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool { true }
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
        guard window != nil, ready else { return .terminateNow }
        guard !closing, window.attachedSheet == nil, !processing else {
            NSSound.beep()
            return .terminateCancel
        }
        closing = true
        web.callAsyncJavaScript("return await prepareDocumentQuit()", arguments:[:], in:nil, in:.page) { result in
            let approved = (try? result.get() as? Bool) == true
            if case .failure(let error) = result { self.report(error.localizedDescription) }
            self.closing = false
            sender.reply(toApplicationShouldTerminate:approved)
            if !approved { self.deliverFiles() }
        }
        return .terminateLater
    }
    func report(_ msg:String) {
        let a = NSAlert()
        a.messageText = "光屿"
        a.informativeText = msg
        a.runModal()
    }
    @objc func command(_ sender:NSMenuItem) {
        guard let key = sender.representedObject as? String, ready, !closing else { return }
        web.callAsyncJavaScript("desktopCommand(key)",arguments:["key":key],in:nil,in:.page) { result in
            if case .failure(let e) = result { self.report(e.localizedDescription) }
        }
    }
    func buildMenus(_ menus:[[String:Any]]) {
        let main = NSMenu()
        func submenu(_ name:String) -> NSMenu {
            let top = NSMenuItem(title:name,action:nil,keyEquivalent:"")
            main.addItem(top)
            let menu = NSMenu(title:name);top.submenu = menu
            return menu
        }
        let app = submenu("光屿")
        app.addItem(withTitle:"关于光屿",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        app.addItem(.separator())
        app.addItem(withTitle:"隐藏光屿",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        app.addItem(withTitle:"退出光屿",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let shortcuts = ["new":"n","open":"o","closeDocument":"w","save":"s","export":"S","psd":"P","undo":"z","redo":"Z","add":"N","transform":"t","groupLayers":"g","ungroupLayers":"G","fit":"0","actual":"1","copy":"j","deselect":"d","selectAll":"a","maskInvert":"i","levels":"l"]
        for group in menus {
            guard let title = group["title"] as? String, let items = group["items"] as? [[String]] else { continue }
            let menu = submenu(title)
            for it in items {
                guard it.count >= 2 else { menu.addItem(.separator()); continue }
                let key = shortcuts[it[0]] ?? ""
                let mi = menu.addItem(withTitle:it[1],action:#selector(command(_:)),keyEquivalent:key.lowercased())
                mi.target = self;mi.representedObject = it[0]
                if it[0]=="boardNew" || it[0]=="boardBatch" && title=="文件" || it[0]=="clipLayer" {
                    mi.keyEquivalent=it[0]=="boardNew" ? "n" : it[0]=="clipLayer" ? "g" : "e"
                    mi.keyEquivalentModifierMask=[.command,.option]
                }
                if it[0]=="boardFit" {
                    mi.keyEquivalent="0"
                    mi.keyEquivalentModifierMask=[.command,.shift]
                }
                if it[0]=="nextDocument" || it[0]=="previousDocument" {
                    // AppKit matches the shifted character for punctuation.
                    mi.keyEquivalent=it[0]=="nextDocument" ? "}" : "{"
                    mi.keyEquivalentModifierMask=[.command,.shift]
                }
                if key != key.lowercased() { mi.keyEquivalentModifierMask = [.command,.shift] }
            }
            if title == "编辑" {
                menu.addItem(.separator())
                menu.addItem(withTitle:"剪切",action:#selector(NSText.cut(_:)),keyEquivalent:"x")
                menu.addItem(withTitle:"复制",action:#selector(NSText.copy(_:)),keyEquivalent:"c")
                menu.addItem(withTitle:"粘贴",action:#selector(NSText.paste(_:)),keyEquivalent:"v")
            }
        }
        let win = submenu("窗口")
        win.addItem(withTitle:"最小化",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m")
        win.addItem(withTitle:"缩放",action:#selector(NSWindow.performZoom(_:)),keyEquivalent:"")
        win.addItem(withTitle:"关闭窗口",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w").keyEquivalentModifierMask=[.command,.option]
        NSApp.windowsMenu = win
        NSApp.mainMenu = main
    }
    func openPanel(multiple: Bool = true) -> NSOpenPanel {
        let p = NSOpenPanel()
        p.allowedContentTypes = extensions.compactMap { $0 == "gy" ? projectType : UTType(filenameExtension:$0) }
        p.allowsMultipleSelection = multiple
        return p
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void) {
        let panel = openPanel(multiple:parameters.allowsMultipleSelection)
        if !parameters.allowsMultipleSelection, let type = UTType(filenameExtension:"psb") {panel.allowedContentTypes.append(type)}
        panel.beginSheetModal(for:window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }
    func webView(_ webView:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ()->Void){
        report(message)
        completionHandler()
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping (Bool)->Void){
        let a = NSAlert()
        a.messageText = message
        a.addButton(withTitle:"继续")
        a.addButton(withTitle:"取消").keyEquivalent="\u{1b}"
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        // Only bootstrap the bundled editor, including after process recovery.
        // WebKit reload/history commands must never replace a live document.
        let bootstrap = !ready && action.navigationType == .other &&
            action.targetFrame?.isMainFrame == true &&
            action.request.url?.standardizedFileURL == entry.standardizedFileURL
        decisionHandler(bootstrap ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){
        ready = false
        interrupted = true
        webView.loadFileURL(entry,allowingReadAccessTo:entry)
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler reply:@escaping Reply) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.standardizedFileURL == entry.standardizedFileURL,
              let body=message.body as? [String:Any],let op=body["op"] as? String else { reply(nil,"非编辑器请求");return }
        switch op {
        case "ready":
            ready = true
            buildMenus(body["menus"] as? [[String:Any]] ?? [])
            reply(["interrupted":interrupted,"opening":!pendingFiles.isEmpty],nil)
            interrupted = false
            deliverFiles()
            #if TEST_HOST
            runSmokeTests(self)
            #endif
        case "recoveryWrite","recoveryRead","recoveryList","recoveryDelete","recoveryInterval":
            recovery.request(op,body,reply)
        case "fontFamilies":
            reply(NSFontManager.shared.availableFontFamilies.sorted { $0.localizedStandardCompare($1) == .orderedAscending },nil)
        case "fontFaceForFamily":
            var traits:NSFontTraitMask = []
            if body["bold"] as? Bool == true {traits.insert(.boldFontMask)}
            if body["italic"] as? Bool == true {traits.insert(.italicFontMask)}
            guard let family=body["family"] as? String,family.count<=255,
                  let font=NSFontManager.shared.font(withFamily:family,traits:traits,weight:traits.contains(.boldFontMask) ? 9 : 5,size:16)
            else {reply(NSNull(),nil);return}
            reply(["name":font.fontName,"family":font.familyName ?? family,"full":font.displayName ?? font.fontName],nil)
        case "fontFaces":
            guard let names=body["names"] as? [String], names.count<=5000,
                  names.allSatisfy({ $0.count<=255 }) else {reply(nil,"字体名称无效"); return}
            reply(lookupFaces(names),nil)
        case "state":
            let status = body["title"] as? String ?? "光屿"
            window.title = status+" — 光屿"
            window.isDocumentEdited = body["dirty"] as? Bool ?? false
            reply(true,nil)
        case "fullscreen":
            window.toggleFullScreen(nil); reply(true,nil)
        case "confirmDocumentClose":
            reply(confirmDocumentClose(body["title"] as? String ?? "未命名",smart:body["smart"] as? Bool ?? false),nil)
        case "open":
            #if TEST_HOST
            reply(false,nil)
            #else
            guard !closing, window.attachedSheet == nil else { reply(false,nil); return }
            let panel = openPanel(multiple:true)
            let place = body["place"] as? Bool ?? false
            if place { panel.allowedContentTypes.removeAll { $0 == projectType } }
            panel.beginSheetModal(for:window) { response in
                guard response == .OK else { reply(false,nil); return }
                self.enqueueFiles(panel.urls,place:place)
                reply(true,nil)
            }
            #endif
        case "save":
            guard let name = body["name"] as? String, let b64 = body["data"] as? String,let data = Data(base64Encoded:b64) else {reply(nil,"文件编码失败");return}
            let panel = NSSavePanel()
            let file = URL(fileURLWithPath:name).lastPathComponent
            let ext = (file as NSString).pathExtension.lowercased()
            guard ["png","jpg","jpeg","gif","webp","gy","psd","psb","zip"].contains(ext), data.count <= maxBytes else {reply(nil,"保存格式无效或文件超过 128 MB");return}
            if let type = ext == "gy" ? projectType : UTType(filenameExtension:ext) { panel.allowedContentTypes=[type] }
            panel.nameFieldStringValue = file
            panel.canCreateDirectories = true
            func save(to url:URL) {
                do { try data.write(to:url,options:.atomic); reply(true,nil) }
                catch {reply(nil,error.localizedDescription)}
            }
            #if TEST_HOST
            save(to:Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent(file))
            #else
            panel.beginSheetModal(for:window) { response in
                guard response == .OK,let url = panel.url else {reply(false,nil);return}
                save(to:url)
            }
            #endif
        case "cutout":
            guard !processing,let b64=body["data"] as? String,let png=Data(base64Encoded:b64) else {reply(nil,"无法读取当前图层");return}
            processing = true
            DispatchQueue.global(qos:.userInitiated).async {
                let result = Result { try foregroundMask(png:png).base64EncodedString() }
                DispatchQueue.main.async {
                    self.processing = false
                    switch result {
                    case .success(let data): reply(data,nil)
                    case .failure(let error): reply(nil,error.localizedDescription)
                    }
                    self.deliverFiles()
                }
            }
        default:reply(nil,"未知操作")
        }
    }
}
MainActor.assumeIsolated {
let app = NSApplication.shared
let delegate = Editor()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
}
