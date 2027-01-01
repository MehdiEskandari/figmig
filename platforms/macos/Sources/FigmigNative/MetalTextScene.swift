import CoreGraphics
import CoreText
import Foundation
import simd

struct NativeMetalGlyphInstance: Equatable, Sendable {
    var originAndXAxis: SIMD4<Float>
    var yAxisAndUVOrigin: SIMD4<Float>
    var uvSizeAndPadding: SIMD4<Float>
    var metadata: SIMD4<UInt32>
}

struct NativeMetalTextScene: Sendable {
    let instances: [NativeMetalGlyphInstance]
    let ranges: [NativePrimitiveRange]
    let atlasPages: [[UInt8]]
    let atlasPageSize: Int
    let uniqueCoverageGlyphCount: Int
    let unsupportedColorGlyphCount: Int
    let revision: UInt64
    let topologyRevision: UInt64

    var atlasByteCount: Int {
        atlasPages.reduce(into: 0) { $0 += $1.count }
    }

    var instanceByteCount: Int {
        instances.count * MemoryLayout<NativeMetalGlyphInstance>.stride
    }
}

struct NativeGlyphAtlasConfiguration: Equatable, Sendable {
    var pageSize = 1_024
    var rasterPixelsPerPoint: CGFloat = 2
    var paddingPixels = 2
}

enum NativeMetalTextSceneError: LocalizedError {
    case invalidAtlasConfiguration
    case glyphExceedsAtlas(Int, Int)
    case bitmapContextCreationFailed

    var errorDescription: String? {
        switch self {
        case .invalidAtlasConfiguration:
            return "The glyph atlas requires a 256-byte-aligned page size, positive scale, and nonnegative padding."
        case let .glyphExceedsAtlas(width, height):
            return "A \(width) x \(height) glyph does not fit in the configured atlas page."
        case .bitmapContextCreationFailed:
            return "CoreGraphics could not create the glyph coverage bitmap."
        }
    }
}

/// Builds an immutable, revision-local coverage atlas and one packed Metal
/// instance per visible glyph. The builder is worker-confined; no locks or
/// AppKit objects enter shaping, rasterization, or the frame encoder.
final class NativeMetalTextSceneBuilder {
    private struct GlyphKey: Hashable {
        let postScriptName: String
        let pointSizeBits: UInt64
        let glyph: CGGlyph
    }

    private struct CachedGlyph {
        let page: Int
        let atlasX: Int
        let atlasY: Int
        let pixelWidth: Int
        let pixelHeight: Int
        let pixelMinX: Int
        let pixelMaxY: Int
    }

    private struct AtlasPage {
        var pixels: [UInt8]
        var cursorX = 0
        var cursorY = 0
        var shelfHeight = 0

        init(size: Int) {
            pixels = [UInt8](repeating: 0, count: size * size)
        }

        mutating func allocate(width: Int, height: Int, pageSize: Int) -> (x: Int, y: Int)? {
            if cursorX + width > pageSize {
                cursorX = 0
                cursorY += shelfHeight
                shelfHeight = 0
            }
            guard cursorY + height <= pageSize else { return nil }
            let allocation = (cursorX, cursorY)
            cursorX += width
            shelfHeight = max(shelfHeight, height)
            return allocation
        }

        mutating func write(
            _ source: [UInt8],
            width: Int,
            height: Int,
            x: Int,
            y: Int,
            pageSize: Int
        ) {
            pixels.withUnsafeMutableBufferPointer { destination in
                source.withUnsafeBufferPointer { source in
                    guard let destinationBase = destination.baseAddress,
                          let sourceBase = source.baseAddress else { return }
                    for row in 0 ..< height {
                        destinationBase
                            .advanced(by: (y + row) * pageSize + x)
                            .update(from: sourceBase.advanced(by: row * width), count: width)
                    }
                }
            }
        }
    }

    let configuration: NativeGlyphAtlasConfiguration
    private let layoutEngine: CoreTextLayoutEngine

    init(
        configuration: NativeGlyphAtlasConfiguration = NativeGlyphAtlasConfiguration(),
        layoutEngine: CoreTextLayoutEngine = CoreTextLayoutEngine()
    ) {
        self.configuration = configuration
        self.layoutEngine = layoutEngine
    }

    func build(
        inputs: [NativeTextLayoutInput],
        revision: UInt64 = 0,
        topologyRevision: UInt64 = 0
    ) throws -> NativeMetalTextScene {
        guard configuration.pageSize >= 256,
              configuration.pageSize.isMultiple(of: 256),
              configuration.rasterPixelsPerPoint.isFinite,
              configuration.rasterPixelsPerPoint > 0,
              configuration.paddingPixels >= 0 else {
            throw NativeMetalTextSceneError.invalidAtlasConfiguration
        }

        var pages: [AtlasPage] = []
        var glyphCache: [GlyphKey: CachedGlyph] = [:]
        var instances: [NativeMetalGlyphInstance] = []
        var ranges: [NativePrimitiveRange] = []
        ranges.reserveCapacity(inputs.count)
        var unsupportedColorGlyphCount = 0

        for input in inputs {
            let firstInstance = instances.count
            let layout = try layoutEngine.layout(input.coreTextRequest)
            let verticalOffset = textVerticalOffset(input: input, layout: layout)
            for line in layout.lines {
                for run in line.runs {
                    for glyphIndex in run.glyphs.indices {
                        var glyph = run.glyphs[glyphIndex]
                        var bounds = CGRect.zero
                        CTFontGetBoundingRectsForGlyphs(
                            run.font,
                            .default,
                            &glyph,
                            &bounds,
                            1
                        )
                        guard bounds.width.isFinite,
                              bounds.height.isFinite,
                              bounds.width > 0,
                              bounds.height > 0 else {
                            continue
                        }

                        let key = GlyphKey(
                            postScriptName: run.postScriptName,
                            pointSizeBits: Double(CTFontGetSize(run.font)).bitPattern,
                            glyph: glyph
                        )
                        let cached: CachedGlyph
                        if let existing = glyphCache[key] {
                            cached = existing
                        } else {
                            guard let path = CTFontCreatePathForGlyph(run.font, glyph, nil) else {
                                unsupportedColorGlyphCount += 1
                                continue
                            }
                            cached = try appendGlyph(
                                path: path,
                                bounds: bounds,
                                pages: &pages
                            )
                            glyphCache[key] = cached
                        }

                        let position = run.positions[glyphIndex]
                        instances.append(makeInstance(
                            input: input,
                            position: CGPoint(x: position.x, y: position.y + verticalOffset),
                            glyph: cached
                        ))
                    }
                }
            }
            ranges.append(NativePrimitiveRange(
                first: firstInstance,
                count: instances.count - firstInstance
            ))
        }

        return NativeMetalTextScene(
            instances: instances,
            ranges: ranges,
            atlasPages: pages.map(\.pixels),
            atlasPageSize: configuration.pageSize,
            uniqueCoverageGlyphCount: glyphCache.count,
            unsupportedColorGlyphCount: unsupportedColorGlyphCount,
            revision: revision,
            topologyRevision: topologyRevision
        )
    }

    private func textVerticalOffset(
        input: NativeTextLayoutInput,
        layout: NativeTextLayout
    ) -> CGFloat {
        // Decoded baselines can already contain Figma's box-relative vertical
        // alignment. Applying center/bottom again would double the offset.
        guard input.decodedBaselineY == nil else { return 0 }
        let slack = max(0, CGFloat(input.localHeight) - layout.typographicBounds.height)
        switch input.verticalAlignment {
        case .top: return 0
        case .center: return slack * 0.5
        case .bottom: return slack
        }
    }

    private func appendGlyph(
        path: CGPath,
        bounds: CGRect,
        pages: inout [AtlasPage]
    ) throws -> CachedGlyph {
        let scale = configuration.rasterPixelsPerPoint
        let padding = configuration.paddingPixels
        let pixelMinX = Int(floor(bounds.minX * scale)) - padding
        let pixelMinY = Int(floor(bounds.minY * scale)) - padding
        let pixelMaxX = Int(ceil(bounds.maxX * scale)) + padding
        let pixelMaxY = Int(ceil(bounds.maxY * scale)) + padding
        let width = max(pixelMaxX - pixelMinX, 1)
        let height = max(pixelMaxY - pixelMinY, 1)
        guard width <= configuration.pageSize, height <= configuration.pageSize else {
            throw NativeMetalTextSceneError.glyphExceedsAtlas(width, height)
        }

        let raster = try rasterize(
            path: path,
            width: width,
            height: height,
            pixelMinX: pixelMinX,
            pixelMinY: pixelMinY
        )
        var pageIndex = pages.count - 1
        var allocation: (x: Int, y: Int)?
        if pageIndex >= 0 {
            allocation = pages[pageIndex].allocate(
                width: width,
                height: height,
                pageSize: configuration.pageSize
            )
        }
        if allocation == nil {
            pages.append(AtlasPage(size: configuration.pageSize))
            pageIndex = pages.count - 1
            allocation = pages[pageIndex].allocate(
                width: width,
                height: height,
                pageSize: configuration.pageSize
            )
        }
        guard let allocation else {
            throw NativeMetalTextSceneError.glyphExceedsAtlas(width, height)
        }
        pages[pageIndex].write(
            raster,
            width: width,
            height: height,
            x: allocation.x,
            y: allocation.y,
            pageSize: configuration.pageSize
        )
        return CachedGlyph(
            page: pageIndex,
            atlasX: allocation.x,
            atlasY: allocation.y,
            pixelWidth: width,
            pixelHeight: height,
            pixelMinX: pixelMinX,
            pixelMaxY: pixelMaxY
        )
    }

    private func rasterize(
        path: CGPath,
        width: Int,
        height: Int,
        pixelMinX: Int,
        pixelMinY: Int
    ) throws -> [UInt8] {
        var pixels = [UInt8](repeating: 0, count: width * height)
        let created = pixels.withUnsafeMutableBytes { bytes -> Bool in
            guard let context = CGContext(
                data: bytes.baseAddress,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width,
                space: CGColorSpaceCreateDeviceGray(),
                bitmapInfo: CGImageAlphaInfo.none.rawValue
            ) else {
                return false
            }
            context.setAllowsAntialiasing(true)
            context.setShouldAntialias(true)
            context.setAllowsFontSmoothing(false)
            context.setShouldSmoothFonts(false)
            context.setFillColor(gray: 1, alpha: 1)
            context.concatenate(CGAffineTransform(
                a: configuration.rasterPixelsPerPoint,
                b: 0,
                c: 0,
                d: configuration.rasterPixelsPerPoint,
                tx: -CGFloat(pixelMinX),
                ty: -CGFloat(pixelMinY)
            ))
            context.addPath(path)
            context.fillPath()
            return true
        }
        guard created else { throw NativeMetalTextSceneError.bitmapContextCreationFailed }
        return pixels
    }

    private func makeInstance(
        input: NativeTextLayoutInput,
        position: CGPoint,
        glyph: CachedGlyph
    ) -> NativeMetalGlyphInstance {
        let scale = Float(configuration.rasterPixelsPerPoint)
        let localX = Float(position.x) + Float(glyph.pixelMinX) / scale
        let localY = Float(position.y) - Float(glyph.pixelMaxY) / scale
        let localWidth = Float(glyph.pixelWidth) / scale
        let localHeight = Float(glyph.pixelHeight) / scale
        let transform = input.transform
        let worldOriginX = transform.m00 * localX + transform.m01 * localY + transform.m02
        let worldOriginY = transform.m10 * localX + transform.m11 * localY + transform.m12
        let pageSize = Float(configuration.pageSize)
        let uvOriginX = (Float(glyph.atlasX) + 0.5) / pageSize
        let uvOriginY = (Float(glyph.atlasY) + 0.5) / pageSize
        let uvWidth = Float(max(glyph.pixelWidth - 1, 0)) / pageSize
        let uvHeight = Float(max(glyph.pixelHeight - 1, 0)) / pageSize
        return NativeMetalGlyphInstance(
            originAndXAxis: SIMD4(
                worldOriginX,
                worldOriginY,
                transform.m00 * localWidth,
                transform.m10 * localWidth
            ),
            yAxisAndUVOrigin: SIMD4(
                transform.m01 * localHeight,
                transform.m11 * localHeight,
                uvOriginX,
                uvOriginY
            ),
            uvSizeAndPadding: SIMD4(uvWidth, uvHeight, 0, 0),
            metadata: SIMD4(input.rgba8, UInt32(glyph.page), 0, 0)
        )
    }
}
