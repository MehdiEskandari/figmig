import AppKit
import UniformTypeIdentifiers

let pointSizes = [16, 32, 128, 256, 512]
let source = URL(fileURLWithPath: CommandLine.arguments[1])
let destination = URL(fileURLWithPath: CommandLine.arguments[2])
guard let image = NSImage(contentsOf: source) else { throw CocoaError(.fileReadCorruptFile) }
guard let icon = CGImageDestinationCreateWithURL(
    destination as CFURL, UTType.icns.identifier as CFString, pointSizes.count * 2, nil
) else { throw CocoaError(.fileWriteUnknown) }

for points in pointSizes {
    for scale in [1, 2] {
        let size = points * scale
        guard let context = CGContext(
            data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { throw CocoaError(.fileWriteUnknown) }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
        image.draw(in: CGRect(x: 0, y: 0, width: size, height: size))
        NSGraphicsContext.restoreGraphicsState()
        guard let raster = context.makeImage() else { throw CocoaError(.fileWriteUnknown) }

        // ImageIO uses DPI to distinguish 1x and 2x icons of the same pixel size.
        let dpi = scale * 72
        CGImageDestinationAddImage(icon, raster, [
            kCGImagePropertyDPIWidth: dpi, kCGImagePropertyDPIHeight: dpi
        ] as CFDictionary)
    }
}
guard CGImageDestinationFinalize(icon) else { throw CocoaError(.fileWriteUnknown) }
