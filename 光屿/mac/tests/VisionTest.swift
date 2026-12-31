import Foundation
import ImageIO

@main
struct VisionTest {
    static func main() {
        guard CommandLine.arguments.count == 3 else {
            print("Usage: VisionTest input.png mask.png")
            exit(1)
        }
        do {
            let url = URL(fileURLWithPath: CommandLine.arguments[1])
            let source = try Data(contentsOf: url)
            let result = try foregroundMask(png: source)
            try result.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
            let image = CGImageSourceCreateImageAtIndex(CGImageSourceCreateWithData(result as CFData, nil)!, 0, nil)!
            let w = image.width, h = image.height
            let original = CGImageSourceCreateImageAtIndex(CGImageSourceCreateWithData(source as CFData, nil)!, 0, nil)!
            precondition(w == original.width && h == original.height)
            let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w*4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            let bytes = ctx.data!.assumingMemoryBound(to: UInt8.self)
            var covered = 0, empty = 0, partial = 0
            for i in 0..<(w*h) {
                let alpha = bytes[4*i+3]
                precondition((0...2).allSatisfy { bytes[4*i+$0] == alpha })
                if alpha == 0 { empty += 1 } else if alpha == 255 { covered += 1 } else { partial += 1 }
            }
            print("Size \(w)x\(h); foreground \(covered), background \(empty), edges \(partial)")
            if url.lastPathComponent == "lake.png" {
                func alpha(_ x: Int, _ y: Int) -> UInt8 { bytes[4*(x+y*w)+3] }
                print("Paddler alpha \(alpha(975,820)), sky alpha \(alpha(975,203))")
                precondition(alpha(975,820) > 127 && alpha(975,203) < 128 && partial > 0)
            }
        } catch {
            print(error.localizedDescription)
            exit(2)
        }
    }
}
