import CFigmigCore
import CoreGraphics
import ImageIO
import Metal
import UniformTypeIdentifiers
import XCTest
@testable import FigmigNative

final class MetalImageSceneTests: XCTestCase {
    func testImageIODecodeDeduplicatesDigestAndPreservesTopLeftOrientation() throws {
        let temporary = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: temporary, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let imageURL = temporary.appendingPathComponent("quadrants.png")
        try writeQuadrantPNG(to: imageURL)

        let core = try NativeDocumentCore(
            manifestData: try imageManifest(imageURL: imageURL, nodeCount: 2)
        )
        let snapshot = try core.imageLayoutSnapshot()
        let scene = try NativeMetalImageSceneBuilder(configuration: .init(
            pixelsPerPoint: 2,
            maximumPixelDimension: 256,
            maximumTextureCount: 16
        )).build(
            inputs: snapshot.inputs,
            revision: snapshot.revision,
            topologyRevision: snapshot.topologyRevision
        )

        XCTAssertEqual(MemoryLayout<FigmigImageLayoutItem>.stride, 104)
        XCTAssertEqual(MemoryLayout<NativeMetalImageInstance>.stride, 64)
        XCTAssertEqual(snapshot.inputs.count, 2)
        XCTAssertEqual(scene.instances.count, 2)
        XCTAssertEqual(scene.images.count, 1)
        XCTAssertEqual(scene.ranges, [
            NativePrimitiveRange(first: 0, count: 1),
            NativePrimitiveRange(first: 1, count: 1),
        ])
        XCTAssertEqual(scene.images[0].width, 4)
        XCTAssertEqual(scene.images[0].height, 4)
        XCTAssertEqual(Array(scene.images[0].pixelsBGRA8.prefix(4)), [0, 0, 255, 255])
    }

    func testImagePipelineRendersCorrectQuadrantsAndMatchesICB() throws {
        guard let device = MTLCreateSystemDefaultDevice() else {
            throw XCTSkip("Metal is unavailable")
        }
        let temporary = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: temporary, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let imageURL = temporary.appendingPathComponent("quadrants.png")
        try writeQuadrantPNG(to: imageURL)

        let core = try NativeDocumentCore(manifestData: try imageManifest(imageURL: imageURL))
        let snapshot = try core.imageLayoutSnapshot()
        let imageScene = try NativeMetalImageSceneBuilder(configuration: .init(
            pixelsPerPoint: 2,
            maximumPixelDimension: 256,
            maximumTextureCount: 16
        )).build(
            inputs: snapshot.inputs,
            revision: snapshot.revision,
            topologyRevision: snapshot.topologyRevision
        )
        let direct = try MetalSceneRenderer(device: device, indirectPaintRunThreshold: .max)
        let indirect = try MetalSceneRenderer(device: device, indirectPaintRunThreshold: 1)
        let camera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 64,
            viewportHeight: 64,
            scale: 1,
            overscanPoints: 0
        )
        core.withFramePacket(camera: camera) { packet in
            XCTAssertEqual(packet.visiblePaintCount, 1)
            XCTAssertEqual(packet.allPaintItems[Int(packet.visiblePaintIndices[0])].kind, 4)
            direct.updateScene(packet)
            indirect.updateScene(packet)
        }
        try direct.updateImageScene(imageScene)
        try indirect.updateImageScene(imageScene)
        XCTAssertTrue(indirect.waitForIndirectPaintPreparation())

        let directTexture = try direct.makeOffscreenTexture(width: 64, height: 64)
        let indirectTexture = try indirect.makeOffscreenTexture(width: 64, height: 64)
        XCTAssertEqual(
            try direct.renderPixelRGBA8(texture: directTexture, camera: camera, x: 16, y: 16),
            SIMD4<UInt8>(255, 0, 0, 255)
        )
        XCTAssertEqual(
            try direct.renderPixelRGBA8(texture: directTexture, camera: camera, x: 48, y: 16),
            SIMD4<UInt8>(0, 255, 0, 255)
        )
        XCTAssertEqual(
            try direct.renderPixelRGBA8(texture: directTexture, camera: camera, x: 16, y: 48),
            SIMD4<UInt8>(0, 0, 255, 255)
        )
        XCTAssertEqual(
            try direct.renderPixelRGBA8(texture: directTexture, camera: camera, x: 48, y: 48),
            SIMD4<UInt8>(255, 255, 255, 255)
        )
        XCTAssertEqual(
            try indirect.renderChecksum(texture: indirectTexture, camera: camera),
            try direct.renderChecksum(texture: directTexture, camera: camera)
        )
        XCTAssertEqual(direct.retainedImageTextureCount, 1)
        XCTAssertEqual(direct.retainedImageInstanceCount, 1)
    }

    func testTruncatedAssetFailsClosedBeforePublication() throws {
        let temporary = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: temporary, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let completeURL = temporary.appendingPathComponent("complete.png")
        let truncatedURL = temporary.appendingPathComponent("truncated.png")
        try writeQuadrantPNG(to: completeURL)
        let complete = try Data(contentsOf: completeURL)
        try complete.prefix(max(complete.count / 2, 1)).write(to: truncatedURL)
        let core = try NativeDocumentCore(manifestData: try imageManifest(imageURL: truncatedURL))
        let snapshot = try core.imageLayoutSnapshot()

        XCTAssertThrowsError(try NativeMetalImageSceneBuilder().build(inputs: snapshot.inputs))
    }

    private func imageManifest(imageURL: URL, nodeCount: Int = 1) throws -> Data {
        var nodes: [[String: Any]] = [["id": "p", "type": "CANVAS", "name": "Page"]]
        for index in 0 ..< nodeCount {
            nodes.append([
                "id": "image-\(index)",
                "pageId": "p",
                "parentId": "p",
                "index": index,
                "type": "RECTANGLE",
                "localWidth": 64,
                "localHeight": 64,
                "absoluteTransform": [
                    "m00": 1, "m01": 0, "m02": index * 80,
                    "m10": 0, "m11": 1, "m12": 0,
                ],
                "fills": [[
                    "type": "IMAGE",
                    "imageRef": "quadrants",
                    "imageScaleMode": "STRETCH",
                    "originalImageWidth": 4,
                    "originalImageHeight": 4,
                    "transform": [
                        "m00": 1, "m01": 0, "m02": 0,
                        "m10": 0, "m11": 1, "m12": 0,
                    ],
                ]],
            ])
        }
        return try JSONSerialization.data(withJSONObject: [
            "schemaVersion": 1,
            "pages": [["id": "p", "name": "Page"]],
            "nodes": nodes,
            "imageMap": ["quadrants": imageURL.absoluteString],
        ])
    }

    private func writeQuadrantPNG(to url: URL) throws {
        let width = 4
        let height = 4
        var rgba = [UInt8](repeating: 0, count: width * height * 4)
        let colors: [SIMD4<UInt8>] = [
            SIMD4(255, 0, 0, 255),
            SIMD4(0, 255, 0, 255),
            SIMD4(0, 0, 255, 255),
            SIMD4(255, 255, 255, 255),
        ]
        for y in 0 ..< height {
            for x in 0 ..< width {
                let color = colors[(y >= 2 ? 2 : 0) + (x >= 2 ? 1 : 0)]
                let offset = (y * width + x) * 4
                rgba[offset] = color.x
                rgba[offset + 1] = color.y
                rgba[offset + 2] = color.z
                rgba[offset + 3] = color.w
            }
        }
        let image = try rgba.withUnsafeBytes { bytes -> CGImage in
            guard let provider = CGDataProvider(data: Data(bytes) as CFData),
                  let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
                  let image = CGImage(
                      width: width,
                      height: height,
                      bitsPerComponent: 8,
                      bitsPerPixel: 32,
                      bytesPerRow: width * 4,
                      space: colorSpace,
                      bitmapInfo: CGBitmapInfo.byteOrder32Big.union(
                          CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue)
                      ),
                      provider: provider,
                      decode: nil,
                      shouldInterpolate: false,
                      intent: .defaultIntent
                  ) else {
                throw NativeMetalImageSceneError.bitmapContextCreationFailed(url)
            }
            return image
        }
        guard let destination = CGImageDestinationCreateWithURL(
            url as CFURL,
            UTType.png.identifier as CFString,
            1,
            nil
        ) else {
            throw NativeMetalImageSceneError.bitmapContextCreationFailed(url)
        }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else {
            throw NativeMetalImageSceneError.bitmapContextCreationFailed(url)
        }
    }
}
