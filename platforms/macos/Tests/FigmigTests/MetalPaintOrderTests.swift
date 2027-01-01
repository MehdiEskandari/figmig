import CFigmigCore
import Metal
import XCTest
@testable import FigmigNative

final class MetalPaintOrderTests: XCTestCase {
    func testGlobalPaintOrderDrivesCullingHitTestingAndDirectMetal() throws {
        guard MTLCreateSystemDefaultDevice() != nil else {
            throw XCTSkip("Metal is unavailable")
        }
        let core = try NativeDocumentCore(manifestData: interleavedManifest)
        let renderer = try MetalSceneRenderer(indirectPaintRunThreshold: .max)
        var orderedKinds: [UInt16] = []
        var topmostID: UInt64 = 0
        core.withFramePacket(camera: camera) { packet in
            orderedKinds = packet.visiblePaintIndices.map {
                packet.allPaintItems[Int($0)].kind
            }
            topmostID = packet.allPaintItems[Int(packet.visiblePaintIndices.last!)].id
            renderer.updateScene(packet)
        }
        try renderer.updateTextScene(makeTextScene(core: core))
        try renderer.updateVectorScene(try core.makeVectorMeshJob(tolerance: 0.1).tessellate())

        XCTAssertEqual(orderedKinds, [1, 2, 3, 1])
        XCTAssertEqual(core.hitTest(worldX: 60, worldY: 60), topmostID)
        XCTAssertEqual(renderer.retainedPaintRunCount, 4)
        XCTAssertEqual(renderer.paintEncodingMode, "direct")

        let texture = try renderer.makeOffscreenTexture(width: 128, height: 128)
        let pixel = try renderer.renderPixelRGBA8(
            texture: texture,
            camera: camera,
            x: 60,
            y: 60
        )
        XCTAssertEqual(pixel, SIMD4<UInt8>(0, 255, 0, 255))
    }

    func testIndirectAndDirectPaintEncodingArePixelIdentical() throws {
        guard let device = MTLCreateSystemDefaultDevice() else {
            throw XCTSkip("Metal is unavailable")
        }
        let core = try NativeDocumentCore(manifestData: interleavedManifest)
        let text = try makeTextScene(core: core)
        let vector = try core.makeVectorMeshJob(tolerance: 0.1).tessellate()
        let direct = try MetalSceneRenderer(
            device: device,
            indirectPaintRunThreshold: .max
        )
        let indirect = try MetalSceneRenderer(
            device: device,
            indirectPaintRunThreshold: 1
        )
        core.withFramePacket(camera: camera) { packet in
            direct.updateScene(packet)
            indirect.updateScene(packet)
        }
        for renderer in [direct, indirect] {
            try renderer.updateTextScene(text)
            try renderer.updateVectorScene(vector)
        }
        XCTAssertTrue(indirect.waitForIndirectPaintPreparation())

        let directTexture = try direct.makeOffscreenTexture(width: 128, height: 128)
        let indirectTexture = try indirect.makeOffscreenTexture(width: 128, height: 128)
        let directChecksum = try direct.renderChecksum(texture: directTexture, camera: camera)
        let indirectChecksum = try indirect.renderChecksum(texture: indirectTexture, camera: camera)

        XCTAssertEqual(direct.paintEncodingMode, "direct")
        XCTAssertEqual(indirect.paintEncodingMode, "icb")
        XCTAssertEqual(direct.retainedPaintRunCount, indirect.retainedPaintRunCount)
        XCTAssertEqual(indirectChecksum, directChecksum)
    }

    private var camera: NativeCamera {
        NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 128,
            viewportHeight: 128,
            scale: 1,
            overscanPoints: 0
        )
    }

    private func makeTextScene(core: NativeDocumentCore) throws -> NativeMetalTextScene {
        let snapshot = try core.textLayoutSnapshot()
        return try NativeMetalTextSceneBuilder(configuration: .init(
            pageSize: 256,
            rasterPixelsPerPoint: 2,
            paddingPixels: 2
        )).build(
            inputs: snapshot.inputs,
            revision: snapshot.revision,
            topologyRevision: snapshot.topologyRevision
        )
    }

    private var interleavedManifest: Data {
        Data(#"""
        {"schemaVersion":1,"pages":[{"id":"p","name":"Page"}],"nodes":[
          {"id":"p","type":"CANVAS","name":"Page"},
          {"id":"a","pageId":"p","parentId":"p","index":0,"type":"RECTANGLE",
           "x":0,"y":0,"width":120,"height":120,
           "fills":[{"type":"SOLID","color":"#ff0000"}]},
          {"id":"b","pageId":"p","parentId":"p","index":1,"type":"VECTOR",
           "localWidth":120,"localHeight":120,
           "absoluteTransform":{"m00":1,"m01":0,"m02":0,"m10":0,"m11":1,"m12":0},
           "fills":[{"type":"SOLID","color":"#0000ff"}],
           "vectorPaths":[{"windingRule":"NONZERO","svgPath":"M 0 0 L 120 0 L 60 120 Z"}]},
          {"id":"c","pageId":"p","parentId":"p","index":2,"type":"TEXT","text":"Figmig",
           "fontFamily":".AppleSystemUIFont","fontWeight":500,"fontSize":24,
           "lineHeight":29,"lineHeightUnit":"PIXELS","localWidth":100,"localHeight":40,
           "absoluteTransform":{"m00":1,"m01":0,"m02":10,"m10":0,"m11":1,"m12":10},
           "fills":[{"type":"SOLID","color":"#ffffff"}]},
          {"id":"d","pageId":"p","parentId":"p","index":3,"type":"RECTANGLE",
           "x":40,"y":40,"width":40,"height":40,
           "fills":[{"type":"SOLID","color":"#00ff00"}]}
        ],"imageMap":{}}
        """#.utf8)
    }
}
