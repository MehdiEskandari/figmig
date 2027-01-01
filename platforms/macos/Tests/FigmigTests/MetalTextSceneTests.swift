import CFigmigCore
import Metal
import XCTest
@testable import FigmigNative

final class MetalTextSceneTests: XCTestCase {
    func testCoverageAtlasDeduplicatesGlyphsAndPacksMetalInstances() throws {
        XCTAssertEqual(MemoryLayout<NativeMetalGlyphInstance>.stride, 64)
        let scene = try NativeMetalTextSceneBuilder(configuration: .init(
            pageSize: 256,
            rasterPixelsPerPoint: 2,
            paddingPixels: 2
        )).build(inputs: [makeInput(text: "AAAA")])

        XCTAssertEqual(scene.instances.count, 4)
        XCTAssertEqual(scene.ranges, [NativePrimitiveRange(first: 0, count: 4)])
        XCTAssertEqual(scene.uniqueCoverageGlyphCount, 1)
        XCTAssertEqual(scene.unsupportedColorGlyphCount, 0)
        XCTAssertEqual(scene.atlasPages.count, 1)
        XCTAssertEqual(scene.atlasByteCount, 256 * 256)
        XCTAssertTrue(scene.atlasPages[0].contains(where: { $0 > 0 }))
        XCTAssertEqual(scene.instances[0].metadata.x, 0xffff_ffff)
        XCTAssertEqual(scene.instances[0].metadata.y, 0)
        XCTAssertGreaterThan(scene.instances[0].originAndXAxis.z, 0)
        XCTAssertGreaterThan(scene.instances[0].yAxisAndUVOrigin.y, 0)
    }

    func testCoverageGlyphsRenderThroughDedicatedMetalPipeline() throws {
        guard MTLCreateSystemDefaultDevice() != nil else {
            throw XCTSkip("Metal is unavailable")
        }
        let renderer = try MetalSceneRenderer()
        let texture = try renderer.makeOffscreenTexture(width: 256, height: 160)
        let camera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 256,
            viewportHeight: 160,
            scale: 1,
            overscanPoints: 0
        )
        let emptyChecksum = try renderer.renderChecksum(texture: texture, camera: camera)
        let textScene = try NativeMetalTextSceneBuilder(configuration: .init(
            pageSize: 256,
            rasterPixelsPerPoint: 2,
            paddingPixels: 2
        )).build(inputs: [makeInput(text: "Figmig Metal", fontSize: 32)])
        try renderer.updateTextScene(textScene)
        let firstChecksum = try renderer.renderChecksum(texture: texture, camera: camera)
        let secondChecksum = try renderer.renderChecksum(texture: texture, camera: camera)

        XCTAssertEqual(renderer.retainedGlyphCount, textScene.instances.count)
        XCTAssertEqual(
            renderer.lastTextUploadBytes,
            textScene.atlasByteCount + textScene.instanceByteCount
        )
        XCTAssertNotEqual(firstChecksum, emptyChecksum)
        XCTAssertEqual(firstChecksum, secondChecksum)
    }

    func testEditorScenePublishesTextOnlyAfterWorkerBuildCompletes() throws {
        guard MTLCreateSystemDefaultDevice() != nil else {
            throw XCTSkip("Metal is unavailable")
        }
        let manifest = Data(#"""
        {"schemaVersion":1,"pages":[{"id":"p","name":"Page"}],"nodes":[
          {"id":"p","type":"CANVAS","name":"Page"},
          {"id":"t","pageId":"p","parentId":"p","type":"TEXT","text":"Worker text",
           "fontFamily":".AppleSystemUIFont","fontWeight":500,"fontSize":24,
           "lineHeight":29,"lineHeightUnit":"PIXELS","localWidth":180,"localHeight":40,
           "absoluteTransform":{"m00":1,"m01":0,"m02":20,"m10":0,"m11":1,"m12":60},
           "fills":[{"type":"SOLID","color":"rgba(255,255,255,1)"}]}
        ],"imageMap":{}}
        """#.utf8)
        let core = try NativeDocumentCore(manifestData: manifest)
        let renderer = try MetalSceneRenderer()
        let editor = NativeEditorScene(core: core, renderer: renderer)
        let published = expectation(description: "worker text scene published")
        var publicationError: Error?

        try editor.prepareTextResources { result in
            if case let .failure(error) = result { publicationError = error }
            published.fulfill()
        }
        XCTAssertEqual(renderer.retainedGlyphCount, 0)
        wait(for: [published], timeout: 2)
        XCTAssertNil(publicationError)
        XCTAssertGreaterThan(renderer.retainedGlyphCount, 0)
    }

    private func makeInput(text: String, fontSize: Float = 24) -> NativeTextLayoutInput {
        NativeTextLayoutInput(
            id: 1,
            transform: NativeAffineTransform(
                FigmigAffineTransform(m00: 1, m01: 0, m02: 24, m10: 0, m11: 1, m12: 72)
            ),
            localWidth: 220,
            localHeight: 48,
            text: text,
            fontFamily: ".AppleSystemUIFont",
            fontStyle: "",
            rgba8: 0xffff_ffff,
            fontSize: fontSize,
            lineHeight: fontSize * 1.2,
            letterSpacing: 0,
            decodedBaselineX: nil,
            decodedBaselineY: nil,
            decodedLineWidth: nil,
            fontWeight: 500,
            horizontalAlignment: .leading,
            verticalAlignment: .top,
            autoWidth: false,
            autoHeight: true
        )
    }
}
