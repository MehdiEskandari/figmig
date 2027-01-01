import CoreGraphics
import Foundation
import ImageIO
import simd

struct NativeMetalImageInstance: Equatable, Sendable {
    var originAndXAxis: SIMD4<Float>
    var yAxisAndUVOrigin: SIMD4<Float>
    var uvSizeAndLocalSize: SIMD4<Float>
    var metadata: SIMD4<UInt32>
}

struct NativeDecodedImage: Sendable {
    let assetRef: String
    let pixelsBGRA8: Data
    let width: Int
    let height: Int
    let sourceWidth: Int
    let sourceHeight: Int

    var byteCount: Int { pixelsBGRA8.count }
}

struct NativeMetalImageScene: Sendable {
    let instances: [NativeMetalImageInstance]
    let ranges: [NativePrimitiveRange]
    let images: [NativeDecodedImage]
    let revision: UInt64
    let topologyRevision: UInt64

    var decodedByteCount: Int {
        images.reduce(into: 0) { $0 += $1.byteCount }
    }

    var instanceByteCount: Int {
        instances.count * MemoryLayout<NativeMetalImageInstance>.stride
    }
}

struct NativeImageDecodeConfiguration: Equatable, Sendable {
    var pixelsPerPoint: Float = 2
    var maximumPixelDimension = 4_096
    var maximumTextureCount = 1_024
}

enum NativeMetalImageSceneError: LocalizedError {
    case invalidConfiguration
    case tooManyTextures(Int)
    case remoteAssetRequiresFetch(URL)
    case incompleteAsset(URL)
    case metadataUnavailable(URL)
    case decodeFailed(URL)
    case bitmapContextCreationFailed(URL)
    case conflictingDigestMapping(String)
    case invalidImageGeometry(UInt64)

    var errorDescription: String? {
        switch self {
        case .invalidConfiguration:
            return "Image decode scale, maximum dimension, and texture-table capacity must be positive."
        case let .tooManyTextures(count):
            return "The prepared image working set contains \(count) textures; split it into argument-table pages."
        case let .remoteAssetRequiresFetch(url):
            return "Image asset \(url.absoluteString) must enter the verified disk cache before ImageIO decode."
        case let .incompleteAsset(url):
            return "Image asset \(url.path) is incomplete or malformed."
        case let .metadataUnavailable(url):
            return "Image metadata is unavailable for \(url.path)."
        case let .decodeFailed(url):
            return "ImageIO could not decode \(url.path)."
        case let .bitmapContextCreationFailed(url):
            return "CoreGraphics could not create the BGRA image surface for \(url.path)."
        case let .conflictingDigestMapping(digest):
            return "Content digest \(digest) maps to more than one asset URL."
        case let .invalidImageGeometry(id):
            return "Image node \(id) has invalid geometry or UV bounds."
        }
    }
}

/// Worker-confined ImageIO decode and instance preparation. Inputs are
/// content-addressed, deduplicated, bounded to a scale-aware decode size, and
/// rejected unless ImageIO reports a complete source.
final class NativeMetalImageSceneBuilder {
    let configuration: NativeImageDecodeConfiguration

    init(configuration: NativeImageDecodeConfiguration = NativeImageDecodeConfiguration()) {
        self.configuration = configuration
    }

    func build(
        inputs: [NativeImageLayoutInput],
        revision: UInt64 = 0,
        topologyRevision: UInt64 = 0
    ) throws -> NativeMetalImageScene {
        guard configuration.pixelsPerPoint.isFinite,
              configuration.pixelsPerPoint > 0,
              configuration.maximumPixelDimension > 0,
              configuration.maximumTextureCount > 0 else {
            throw NativeMetalImageSceneError.invalidConfiguration
        }

        var requiredDimensionByDigest: [String: Int] = [:]
        var urlByDigest: [String: URL] = [:]
        for input in inputs {
            guard input.localWidth.isFinite,
                  input.localHeight.isFinite,
                  input.localWidth > 0,
                  input.localHeight > 0 else {
                throw NativeMetalImageSceneError.invalidImageGeometry(input.id)
            }
            if let existing = urlByDigest[input.assetRef], existing != input.assetURL {
                throw NativeMetalImageSceneError.conflictingDigestMapping(input.assetRef)
            }
            urlByDigest[input.assetRef] = input.assetURL
            let requested = Int(ceil(
                Double(max(input.localWidth, input.localHeight) * configuration.pixelsPerPoint)
            ))
            requiredDimensionByDigest[input.assetRef] = max(
                requiredDimensionByDigest[input.assetRef] ?? 1,
                min(max(requested, 1), configuration.maximumPixelDimension)
            )
        }
        guard requiredDimensionByDigest.count <= configuration.maximumTextureCount else {
            throw NativeMetalImageSceneError.tooManyTextures(requiredDimensionByDigest.count)
        }

        var images: [NativeDecodedImage] = []
        images.reserveCapacity(requiredDimensionByDigest.count)
        var textureIndexByDigest: [String: Int] = [:]
        for input in inputs where textureIndexByDigest[input.assetRef] == nil {
            let decoded = try decode(
                assetRef: input.assetRef,
                url: input.assetURL,
                maximumDimension: requiredDimensionByDigest[input.assetRef] ?? 1
            )
            textureIndexByDigest[input.assetRef] = images.count
            images.append(decoded)
        }

        var instances: [NativeMetalImageInstance] = []
        instances.reserveCapacity(inputs.count)
        var ranges: [NativePrimitiveRange] = []
        ranges.reserveCapacity(inputs.count)
        for input in inputs {
            guard let textureIndex = textureIndexByDigest[input.assetRef] else {
                throw NativeMetalImageSceneError.decodeFailed(input.assetURL)
            }
            let image = images[textureIndex]
            let uv = try imageUV(input: input, image: image)
            let transform = input.transform
            let width = input.localWidth
            let height = input.localHeight
            instances.append(NativeMetalImageInstance(
                originAndXAxis: SIMD4(
                    transform.m02,
                    transform.m12,
                    transform.m00 * width,
                    transform.m10 * width
                ),
                yAxisAndUVOrigin: SIMD4(
                    transform.m01 * height,
                    transform.m11 * height,
                    uv.origin.x,
                    uv.origin.y
                ),
                uvSizeAndLocalSize: SIMD4(uv.size.x, uv.size.y, width, height),
                metadata: SIMD4(
                    input.opacity.bitPattern,
                    min(max(input.cornerRadius, 0), min(width, height) * 0.5).bitPattern,
                    UInt32(textureIndex),
                    UInt32(input.flags)
                )
            ))
            ranges.append(NativePrimitiveRange(first: instances.count - 1, count: 1))
        }
        return NativeMetalImageScene(
            instances: instances,
            ranges: ranges,
            images: images,
            revision: revision,
            topologyRevision: topologyRevision
        )
    }

    private func imageUV(
        input: NativeImageLayoutInput,
        image: NativeDecodedImage
    ) throws -> (origin: SIMD2<Float>, size: SIMD2<Float>) {
        let origin: SIMD2<Float>
        let size: SIMD2<Float>
        switch input.scaleMode {
        case .stretch:
            origin = SIMD2(
                min(max(input.paintTransform.m02, 0), 1),
                min(max(input.paintTransform.m12, 0), 1)
            )
            let maximum = SIMD2<Float>(repeating: 1) - origin
            size = SIMD2(
                min(max(input.paintTransform.m00, 0), maximum.x),
                min(max(input.paintTransform.m11, 0), maximum.y)
            )
        case .fill:
            let imageWidth = Float(max(image.sourceWidth, 1))
            let imageHeight = Float(max(image.sourceHeight, 1))
            let scale = max(input.localWidth / imageWidth, input.localHeight / imageHeight)
            let uvWidth = min(max(input.localWidth / max(imageWidth * scale, 1), 0), 1)
            let uvHeight = min(max(input.localHeight / max(imageHeight * scale, 1), 0), 1)
            origin = SIMD2((1 - uvWidth) * 0.5, (1 - uvHeight) * 0.5)
            size = SIMD2(uvWidth, uvHeight)
        }
        guard origin.x.isFinite,
              origin.y.isFinite,
              size.x.isFinite,
              size.y.isFinite,
              size.x > 0,
              size.y > 0 else {
            throw NativeMetalImageSceneError.invalidImageGeometry(input.id)
        }
        return (origin, size)
    }

    private func decode(
        assetRef: String,
        url: URL,
        maximumDimension: Int
    ) throws -> NativeDecodedImage {
        guard url.isFileURL else {
            throw NativeMetalImageSceneError.remoteAssetRequiresFetch(url)
        }
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
            throw NativeMetalImageSceneError.decodeFailed(url)
        }
        guard CGImageSourceGetStatus(source) == .statusComplete,
              CGImageSourceGetCount(source) > 0 else {
            throw NativeMetalImageSceneError.incompleteAsset(url)
        }
        guard let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let sourceWidth = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
              let sourceHeight = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue,
              sourceWidth > 0,
              sourceHeight > 0 else {
            throw NativeMetalImageSceneError.metadataUnavailable(url)
        }
        let targetDimension = min(max(maximumDimension, 1), max(sourceWidth, sourceHeight))
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: targetDimension,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete else {
            throw NativeMetalImageSceneError.incompleteAsset(url)
        }
        let width = image.width
        let height = image.height
        let bytesPerRow = width * 4
        var pixels = Data(count: bytesPerRow * height)
        let rendered = pixels.withUnsafeMutableBytes { bytes -> Bool in
            guard let baseAddress = bytes.baseAddress,
                  let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
                  let context = CGContext(
                      data: baseAddress,
                      width: width,
                      height: height,
                      bitsPerComponent: 8,
                      bytesPerRow: bytesPerRow,
                      space: colorSpace,
                      bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue
                          | CGImageAlphaInfo.premultipliedFirst.rawValue
                  ) else {
                return false
            }
            context.setBlendMode(.copy)
            context.interpolationQuality = .high
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        guard rendered else {
            throw NativeMetalImageSceneError.bitmapContextCreationFailed(url)
        }
        return NativeDecodedImage(
            assetRef: assetRef,
            pixelsBGRA8: pixels,
            width: width,
            height: height,
            sourceWidth: sourceWidth,
            sourceHeight: sourceHeight
        )
    }
}
