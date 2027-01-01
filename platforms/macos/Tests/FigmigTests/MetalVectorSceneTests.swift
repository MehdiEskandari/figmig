import CFigmigCore
import Metal
import XCTest
@testable import FigmigNative

final class MetalVectorSceneTests: XCTestCase {
    func testTypedVectorJobTessellatesAndRendersOffscreen() throws {
        guard MTLCreateSystemDefaultDevice() != nil else {
            throw XCTSkip("Metal is unavailable")
        }
        XCTAssertEqual(figmig_core_vector_vertex_size(), MemoryLayout<FigmigVectorVertex>.stride)
        XCTAssertEqual(MemoryLayout<FigmigVectorVertex>.stride, 16)
        XCTAssertEqual(MemoryLayout<FigmigVectorMeshBatch>.stride, 72)

        let core = try NativeDocumentCore(manifestData: triangleManifest)
        let job = try core.makeVectorMeshJob(tolerance: 0.1)
        let mesh = try job.tessellate()
        XCTAssertEqual(mesh.sourcePathCount, 1)
        XCTAssertEqual(mesh.failedPathCount, 0)
        XCTAssertEqual(mesh.vertices.count, 3)
        XCTAssertEqual(mesh.ranges, [NativePrimitiveRange(first: 0, count: 3)])
        XCTAssertEqual(mesh.revision, core.statistics.revision)
        XCTAssertTrue(mesh.vertices.allSatisfy {
            $0.x >= 40 && $0.x <= 120 && $0.y >= 30 && $0.y <= 110
        })

        let renderer = try MetalSceneRenderer()
        let camera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 160,
            viewportHeight: 140,
            scale: 1,
            overscanPoints: 0
        )
        let texture = try renderer.makeOffscreenTexture(width: 160, height: 140)
        let emptyChecksum = try renderer.renderChecksum(texture: texture, camera: camera)
        try renderer.updateVectorScene(mesh)
        let vectorChecksum = try renderer.renderChecksum(texture: texture, camera: camera)
        XCTAssertEqual(renderer.retainedVectorTriangleCount, 1)
        XCTAssertEqual(renderer.lastVectorUploadBytes, 3 * MemoryLayout<FigmigVectorVertex>.stride)
        XCTAssertNotEqual(vectorChecksum, emptyChecksum)
    }

    func testEditorScenePublishesRevisionMatchedVectorMeshFromWorker() throws {
        guard MTLCreateSystemDefaultDevice() != nil else {
            throw XCTSkip("Metal is unavailable")
        }
        let core = try NativeDocumentCore(manifestData: triangleManifest)
        let renderer = try MetalSceneRenderer()
        let editor = NativeEditorScene(core: core, renderer: renderer)
        let published = expectation(description: "worker vector scene published")
        var publicationError: Error?
        try editor.prepareVectorResources { result in
            if case let .failure(error) = result { publicationError = error }
            published.fulfill()
        }
        XCTAssertEqual(renderer.retainedVectorTriangleCount, 0)
        wait(for: [published], timeout: 2)
        XCTAssertNil(publicationError)
        XCTAssertEqual(renderer.retainedVectorTriangleCount, 1)
    }

    private var triangleManifest: Data {
        Data(#"""
        {"schemaVersion":1,"pages":[{"id":"p","name":"Page"}],"nodes":[
          {"id":"p","type":"CANVAS","name":"Page"},
          {"id":"v","pageId":"p","parentId":"p","type":"VECTOR","name":"Triangle",
           "localWidth":80,"localHeight":80,
           "absoluteTransform":{"m00":1,"m01":0,"m02":40,"m10":0,"m11":1,"m12":30},
           "fills":[{"type":"SOLID","color":"rgba(0,180,255,1)"}],
           "vectorPaths":[{"windingRule":"NONZERO","svgPath":"M 0 0 L 80 0 L 40 80 Z"}]}
        ],"imageMap":{}}
        """#.utf8)
    }
}
