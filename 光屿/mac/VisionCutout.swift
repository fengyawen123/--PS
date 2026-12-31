import Foundation
import Vision
import CoreVideo
import ImageIO
import UniformTypeIdentifiers

private enum CutoutFailure: LocalizedError {
    case unreadable, noSubject, invalidMask, encoding, vision(Error)

    var errorDescription: String? {
        switch self {
        case .unreadable: return "无法读取当前图层，请检查图片尺寸和内容。"
        case .noSubject: return "没有识别到明显的主体，请换用主体更清晰的图层，或手动绘制蒙版。"
        case .invalidMask: return "系统返回的蒙版格式或尺寸不正确。"
        case .encoding: return "无法生成透明蒙版，请尝试缩小图层尺寸。"
        case .vision(let error): return "系统未能完成主体识别。\(error.localizedDescription)"
        }
    }
}

/// Call off the main thread. Canvas PNGs arrive in upright pixel coordinates.
@available(macOS 14.0, *)
func foregroundMask(png: Data) throws -> Data {
    try autoreleasepool {
        guard let source = CGImageSourceCreateWithData(png as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
              image.width <= 12_000, image.height <= 12_000,
              image.width * image.height <= 24_000_000 else { throw CutoutFailure.unreadable }
        do {
            if let mask = try subjectBuffer(image) {
                return try whiteAlphaPNG(mask, width: image.width, height: image.height)
            }
            // A distant object can be too small for the full-frame pass. Ask Vision
            // for a salient region and run the same precision model on that crop.
            guard let region = try salientRegion(image),
                  let crop = image.cropping(to: region),
                  let mask = try subjectBuffer(crop) else { throw CutoutFailure.noSubject }
            return try whiteAlphaPNG(mask, width: image.width, height: image.height,
                                     offsetX: Int(region.minX), offsetY: Int(region.minY))
        } catch let error as CutoutFailure {
            throw error
        } catch {
            throw CutoutFailure.vision(error)
        }
    }
}

@available(macOS 14.0, *)
private func subjectBuffer(_ image: CGImage) throws -> CVPixelBuffer? {
    let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
    let request = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([request])
    guard let observation = request.results?.first, !observation.allInstances.isEmpty else { return nil }
    let mask = try observation.generateScaledMaskForImage(
        forInstances: observation.allInstances, from: handler)
    guard CVPixelBufferGetWidth(mask) == image.width,
          CVPixelBufferGetHeight(mask) == image.height else { throw CutoutFailure.invalidMask }
    return mask
}

private func salientRegion(_ image: CGImage) throws -> CGRect? {
    let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
    let request = VNGenerateObjectnessBasedSaliencyImageRequest()
    try handler.perform([request])
    guard let subject = request.results?.first?.salientObjects?.max(by: { $0.confidence < $1.confidence })
    else { return nil }
    // Vision normalized coordinates start at bottom left. CGImage crops from top left.
    let bounds = CGRect(x: 0, y: 0, width: image.width, height: image.height)
    let normalized = subject.boundingBox
    let box = CGRect(x: normalized.minX * bounds.width, y: (1 - normalized.maxY) * bounds.height,
                     width: normalized.width * bounds.width, height: normalized.height * bounds.height)
    let margin = max(box.width, box.height) * 0.75
    let crop = box.insetBy(dx: -margin, dy: -margin).integral.intersection(bounds)
    return crop.width >= 48 && crop.height >= 48 && crop != bounds ? crop : nil
}

private func whiteAlphaPNG(_ buffer: CVPixelBuffer, width: Int, height: Int,
                           offsetX: Int = 0, offsetY: Int = 0) throws -> Data {
    let patchWidth = CVPixelBufferGetWidth(buffer), patchHeight = CVPixelBufferGetHeight(buffer)
    guard offsetX >= 0, offsetY >= 0, offsetX + patchWidth <= width, offsetY + patchHeight <= height
    else { throw CutoutFailure.invalidMask }
    let format = CVPixelBufferGetPixelFormatType(buffer)
    guard format == kCVPixelFormatType_OneComponent32Float || format == kCVPixelFormatType_OneComponent8,
          CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else {
        throw CutoutFailure.invalidMask
    }
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { throw CutoutFailure.invalidMask }
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    var rgba = Data(count: width * height * 4)
    var nonEmpty = false
    // Copy rows in their original order, including fractional coverage at edges.
    // Premultiplied white has R=G=B=A, independent of byte order.
    rgba.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) in
        let out = raw.bindMemory(to: UInt32.self)
        for y in 0..<patchHeight {
            let row = base.advanced(by: y * stride)
            for x in 0..<patchWidth {
                let alpha: UInt32
                if format == kCVPixelFormatType_OneComponent32Float {
                    let a = row.assumingMemoryBound(to: Float.self)[x]
                    alpha = a.isFinite ? UInt32((max(0, min(1, a)) * 255).rounded()) : 0
                } else {
                    alpha = UInt32(row.assumingMemoryBound(to: UInt8.self)[x])
                }
                out[(y + offsetY) * width + x + offsetX] = alpha * 0x01010101
                if alpha > 0 { nonEmpty = true }
            }
        }
    }
    guard nonEmpty else { throw CutoutFailure.noSubject }
    let png = NSMutableData()
    guard let provider = CGDataProvider(data: rgba as CFData),
          let white = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32,
                              bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                              bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                              provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent),
          let dest = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil) else {
        throw CutoutFailure.encoding
    }
    CGImageDestinationAddImage(dest, white, nil)
    guard CGImageDestinationFinalize(dest) else { throw CutoutFailure.encoding }
    return png as Data
}
