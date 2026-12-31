import Foundation

// A checkpoint is also a standalone .gy project. The first line contains
// enough information to list it without decoding any of the image data.
final class RecoveryStore {
    private let io = DispatchQueue(label: "studio.guangyu.recovery", qos: .utility)
    private let root: URL
    private let fm = FileManager.default
    private let header = "{\"autosave\":"
    private let limit = 128 * 1024 * 1024
    private let intervalKey = "GuangyuRecoveryInterval"
    private let intervals = [0, 3, 15, 60]
    #if TEST_HOST
    private var testInterval = 3
    #endif

    init() {
        #if TEST_HOST
        root = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent("TestRecovery", isDirectory: true)
        #else
        root = FileManager.default.urls(for:.applicationSupportDirectory, in:.userDomainMask)[0]
            .appendingPathComponent("studio.guangyu.editor/Recovery", isDirectory:true)
        #endif
    }

    private func error(_ reason:String) -> NSError {
        NSError(domain:"Guangyu.Recovery",code:1,userInfo:[NSLocalizedDescriptionKey:reason])
    }
    private func valid(_ id:String) -> Bool {
        id.utf8.count == 32 && id.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }
    private func location(_ id:String, _ time:Int) throws -> URL {
        guard valid(id), time>0 else {throw error("恢复副本编号无效")}
        return root.appendingPathComponent("\(id)_\(time).gy")
    }
    private func records(for session:String? = nil) throws -> [(url:URL,id:String,time:Int)] {
        if !fm.fileExists(atPath:root.path) {return []}
        let entries = try fm.contentsOfDirectory(at:root,includingPropertiesForKeys:[.isRegularFileKey,.isSymbolicLinkKey])
        var items:[(url:URL,id:String,time:Int)] = []
        for url in entries where url.pathExtension == "gy" {
            let parts = url.deletingPathExtension().lastPathComponent.components(separatedBy:"_")
            guard parts.count==2, valid(parts[0]), session==nil || session==parts[0],
                  let time=Int(parts[1]), time>0, String(time)==parts[1],
                  let props=try? url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey]),
                  props.isRegularFile==true,props.isSymbolicLink != true else {continue}
            items.append((url,parts[0],time))
        }
        return items.sorted { $0.time > $1.time }
    }
    private func list() throws -> [[String:Any]] {
        try records().map { item in
            var meta:[String:Any]=["title":"恢复副本"]
            if let file = try? FileHandle(forReadingFrom:item.url) {
                defer {try? file.close()}
                if let data=try? file.read(upToCount:8192),let end=data.firstIndex(of:10),
                   end>header.utf8.count+1,data.starts(with:header.utf8),
                   let dict=try? JSONSerialization.jsonObject(with:Data(data[header.utf8.count..<(end-1)])) as? [String:Any] {
                    meta=dict
                }
            }
            meta["id"]=item.id;meta["time"]=item.time
            return meta
        }
    }
    private func remove(_ id:String) throws {
        guard valid(id) else {throw error("恢复副本编号无效")}
        for item in try records(for:id) {try fm.removeItem(at:item.url)}
    }
    // Close waits for earlier writes, including one already in flight.
    func discardOnClose(_ id:String) throws {
        try io.sync { try remove(id) }
    }

    private func handle(_ op:String,_ body:[String:Any]) throws -> Any {
        let id=body["id"] as? String ?? ""
        let time=body["time"] as? Int ?? 0
        switch op {
        case "recoveryList":
            #if TEST_HOST
            let interval=testInterval
            #else
            let interval=UserDefaults.standard.object(forKey:intervalKey) as? Int ?? 3
            #endif
            return ["items":try list(),"interval":intervals.contains(interval) ? interval : 3] as [String:Any]
        case "recoveryInterval":
            guard let value=body["interval"] as? Int,intervals.contains(value) else {throw error("自动保存间隔无效")}
            #if TEST_HOST
            testInterval=value
            #else
            UserDefaults.standard.set(value,forKey:intervalKey)
            #endif
            return true
        case "recoveryWrite":
            let url=try location(id,time)
            guard let json=body["project"] as? String,json.hasPrefix("{\"format\":\"guangyu-2\","),json.hasSuffix("}"),
                  let title=body["title"] as? String,let count=body["count"] as? Int,let layers=body["layers"] as? Int
            else {throw error("恢复副本数据无效")}
            let record:[String:Any]=["title":String(title.prefix(255)),"count":count,"layers":layers]
            var data=Data(header.utf8)
            data.append(try JSONSerialization.data(withJSONObject:record))
            data.append(contentsOf:",\n".utf8)
            data.append(contentsOf:json.utf8.dropFirst())
            guard data.count<=limit else {throw error("恢复副本超过 128 MiB，请另存精简的工程")}
            try fm.createDirectory(at:root,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
            try data.write(to:url,options:.atomic)
            // Never remove an older version until its replacement is durable.
            for old in try records(for:id).dropFirst(2) { try fm.removeItem(at:old.url) }
            return true
        case "recoveryRead":
            let url=try location(id,time)
            let attr=try url.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey,.isSymbolicLinkKey])
            guard attr.isRegularFile==true,attr.isSymbolicLink != true,(attr.fileSize ?? 0)<=limit else {throw error("恢复副本不可用")}
            return try String(contentsOf:url,encoding:.utf8)
        case "recoveryDelete":
            try remove(id)
            return true
        default:throw error("未知的恢复操作")
        }
    }
    func request(_ op:String,_ body:[String:Any],_ reply:@escaping (Any?,String?)->Void) {
        io.async {
            do {
                let value=try self.handle(op,body)
                DispatchQueue.main.async {reply(value,nil)}
            } catch {
                DispatchQueue.main.async {reply(nil,error.localizedDescription)}
            }
        }
    }
}
