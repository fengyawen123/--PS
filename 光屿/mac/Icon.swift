// Generate the standalone application icon with 'swift mac/Icon.swift'.
// This build-time script is not part of the app executable.
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let space = CGColorSpace(name: CGColorSpace.sRGB)!
func color(_ rgb: Int, _ opacity: CGFloat = 1) -> CGColor {
    CGColor(colorSpace: space, components: [
        CGFloat((rgb >> 16) & 255) / 255, CGFloat((rgb >> 8) & 255) / 255,
        CGFloat(rgb & 255) / 255, opacity
    ])!
}

func tilePath() -> CGPath {
    // Corner curvature changes continuously between the top and the sides.
    let p = CGMutablePath()
    p.move(to: CGPoint(x: 512, y: 100))
    for i in 0...3 {
        let t = CGAffineTransform(translationX: 512, y: 512).rotated(by: CGFloat(i) * .pi/2)
        func q(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: x - 512, y: y - 512).applying(t)
        }
        p.addLine(to: q(653,100))
        p.addCurve(to: q(866,158), control1: q(788,100), control2: q(823,115))
        p.addCurve(to: q(924,371), control1: q(909,201), control2: q(924,236))
    }
    p.closeSubpath()
    return p
}

func peakPaths() -> (CGPath,CGPath) {
    let large = CGMutablePath()
    large.move(to: CGPoint(x: 236, y: 650))
    large.addLine(to: CGPoint(x: 454, y: 266))
    large.addCurve(to: CGPoint(x: 570,y: 266), control1: CGPoint(x: 480, y: 220), control2: CGPoint(x: 544,y: 220))
    large.addLine(to: CGPoint(x: 627, y: 367))
    large.addLine(to: CGPoint(x: 410, y: 751))
    large.addLine(to: CGPoint(x: 295, y: 751))
    large.addCurve(to: CGPoint(x: 236,y: 650), control1: CGPoint(x: 240,y: 751), control2: CGPoint(x: 209,y: 698))
    large.closeSubpath()
    let small = CGMutablePath()
    small.move(to: CGPoint(x: 474, y: 751))
    small.addLine(to: CGPoint(x: 659, y: 424))
    small.addLine(to: CGPoint(x: 788, y: 650))
    small.addCurve(to: CGPoint(x: 729,y: 751), control1: CGPoint(x: 815,y: 698), control2: CGPoint(x: 784,y: 751))
    small.closeSubpath()
    return (large, small)
}

func render(pixels: Int) -> CGImage {
    let g = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let s = CGFloat(pixels) / 1024
    g.translateBy(x: 0, y: CGFloat(pixels))
    g.scaleBy(x: s, y: -s)
    g.setShouldAntialias(true)
    func gradient(_ colors: [CGColor]) -> CGGradient {
        CGGradient(colorsSpace: space, colors: colors as CFArray, locations: nil)!
    }
    func inside(_ path: CGPath, _ draw: () -> Void) {
        g.saveGState()
        g.addPath(path)
        g.clip()
        draw()
        g.restoreGState()
    }
    func linear(_ start: CGPoint, _ end: CGPoint, _ colors: [CGColor]) {
        g.drawLinearGradient(gradient(colors), start: start, end: end, options: [.drawsBeforeStartLocation,.drawsAfterEndLocation])
    }
    func glow(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat, _ rgb: Int, _ opacity: CGFloat) {
        let pt = CGPoint(x: x, y: y)
        let stops = gradient([color(rgb,opacity), color(rgb,opacity * 0.45), color(rgb,0)])
        g.drawRadialGradient(stops, startCenter: pt, startRadius: 0, endCenter: pt, endRadius: radius, options: [])
    }
    func shadow(_ p: CGPath, _ offset: CGFloat, _ blur: CGFloat, _ opacity: CGFloat) {
        g.saveGState()
        g.setShadow(offset: CGSize(width: 0, height: -offset*s), blur: blur*s, color: color(0x00060e,opacity))
        g.addPath(p)
        g.setFillColor(color(0x081920))
        g.fillPath()
        g.restoreGState()
    }
    func edge(_ path: CGPath, _ width: CGFloat, _ start: CGPoint, _ end: CGPoint, _ colors: [CGColor]) {
        inside(path.copy(strokingWithWidth: width, lineCap: .round, lineJoin: .round, miterLimit: 1)) {
            linear(start, end, colors)
        }
    }
    let tile = tilePath()
    shadow(tile, 20, 26, 0.32)
    shadow(tile, 5, 8, 0.2)
    inside(tile) {
        linear(CGPoint(x: 330,y: 90), CGPoint(x: 700,y: 930), [color(0x284552), color(0x0e2731),color(0x081621),color(0x071520)])
        glow(270,230,510,0x369d99,0.29)
        glow(477,393,374,0x36ebba,0.18)
        glow(823,826,465,0x14587b,0.34)
        glow(140,75,470,0xbefff8,0.11)
        edge(tile,8,CGPoint(x: 355,y: 97),CGPoint(x: 602,y: 920),[color(0xc2ffff,0.4),color(0x4f8b99,0.06),color(0x6e9dae,0.13)])
        let (large, small) = peakPaths()
        if pixels >= 64 {
            shadow(large,16,26,0.44)
            shadow(small,16,26,0.44)
        }
        inside(large) {
            linear(CGPoint(x: 442,y: 227), CGPoint(x: 527,y: 755),[color(0xcffff4),color(0x80f6ce),color(0x44deb4),color(0x0eb39c)])
            glow(342,550,240,0x6effe0,0.45)
            linear(CGPoint(x: 499,y: 465),CGPoint(x: 676,y: 590),[color(0x00616b,0),color(0x00546b,0.52)])
            let facet = CGMutablePath()
            facet.move(to: CGPoint(x: 210,y: 737))
            facet.addCurve(to: CGPoint(x: 635,y: 349),control1: CGPoint(x: 280,y: 536),control2: CGPoint(x: 543,y: 518))
            facet.addLine(to: CGPoint(x: 600,y: 790))
            facet.addLine(to: CGPoint(x: 210,y: 790))
            facet.closeSubpath()
            inside(facet) {
                linear(CGPoint(x: 558,y: 410),CGPoint(x: 411,y: 755),[color(0x1b6988,0.33),color(0x18b6a3,0.02),color(0x8ffbea,0.32)])
            }
            edge(large,6,CGPoint(x: 361,y: 225),CGPoint(x: 634,y: 750),[color(0xffffff,0.64),color(0xabffe1,0),color(0x81ffe0,0.2)])
        }
        inside(small) {
            linear(CGPoint(x: 576,y: 464),CGPoint(x: 743,y: 760),[color(0x91fbd5),color(0x40deb4),color(0x1fa9a8),color(0x11768b)])
            glow(530,750,235,0x76ffda,0.34)
            edge(small,6,CGPoint(x: 530,y: 452),CGPoint(x: 734,y: 750),[color(0xc2fff1,0.77),color(0x73ffc4,0.04)])
        }
    }
    return g.makeImage()!
}

let fm = FileManager.default
let target = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("AppIcon.icns")
let folder = URL(fileURLWithPath: "/private/tmp").appendingPathComponent(UUID().uuidString + ".iconset")
try fm.createDirectory(at: folder, withIntermediateDirectories: false)
defer { try? fm.removeItem(at: folder) }
for side in [16,32,128,256,512] {
    for factor in [1,2] {
        let suffix = factor == 1 ? "" : "@2x"
        let out = folder.appendingPathComponent("icon_\(side)x\(side)\(suffix).png")
        let sink = CGImageDestinationCreateWithURL(out as CFURL, UTType.png.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(sink, render(pixels: side * factor), nil)
        precondition(CGImageDestinationFinalize(sink))
    }
}
let proc = Process()
proc.executableURL = URL(fileURLWithPath:"/usr/bin/iconutil")
let generated = folder.deletingPathExtension().appendingPathExtension("icns")
defer { try? fm.removeItem(at: generated) }
proc.arguments = ["-c","icns","-o",generated.path,folder.path]
try proc.run()
proc.waitUntilExit()
if proc.terminationStatus == 0 {
    try Data(contentsOf: generated).write(to: target, options: .atomic)
    print(target.path)
} else {
    FileHandle.standardError.write(Data("iconutil could not generate AppIcon.icns. Run this script from Terminal on macOS.\n".utf8))
    try? fm.removeItem(at: folder)
    exit(proc.terminationStatus)
}
