import CFigmigCore
import Metal
import XCTest
@testable import FigmigNative

final class NativeVerticalSliceTests: XCTestCase {
    func testRustAndCLayoutsAgree() {
        XCTAssertEqual(figmig_core_render_item_size(), MemoryLayout<FigmigRenderItem>.stride)
        XCTAssertEqual(MemoryLayout<FigmigRenderItem>.stride, 40)
        XCTAssertEqual(figmig_core_paint_item_size(), MemoryLayout<FigmigPaintItem>.stride)
        XCTAssertEqual(MemoryLayout<FigmigPaintItem>.stride, 32)
        XCTAssertEqual(figmig_core_scene_item_update_size(), MemoryLayout<FigmigSceneItemUpdate>.stride)
        XCTAssertEqual(MemoryLayout<FigmigSceneItemUpdate>.stride, 40)
        XCTAssertEqual(MemoryLayout<FigmigDirtyRange>.stride, 8)
        XCTAssertEqual(MemoryLayout<FigmigAffineTransform>.stride, 24)
        XCTAssertEqual(figmig_core_text_layout_item_size(), MemoryLayout<FigmigTextLayoutItem>.stride)
        XCTAssertEqual(MemoryLayout<FigmigTextLayoutItem>.stride, 104)
        XCTAssertEqual(MemoryLayout<FigmigTextLayoutBatch>.stride, 48)
        XCTAssertEqual(figmig_core_vector_vertex_size(), MemoryLayout<FigmigVectorVertex>.stride)
        XCTAssertEqual(MemoryLayout<FigmigVectorVertex>.stride, 16)
        XCTAssertEqual(figmig_core_primitive_range_size(), MemoryLayout<FigmigPrimitiveRange>.stride)
        XCTAssertEqual(MemoryLayout<FigmigPrimitiveRange>.stride, 8)
        XCTAssertEqual(MemoryLayout<FigmigVectorMeshBatch>.stride, 72)
        XCTAssertEqual(MemoryLayout<FigmigCamera>.stride, 24)
    }

    func testCoreCullsAndSelectsWithoutProjectingObjectsIntoSwift() {
        let core = NativeDocumentCore(syntheticNodeCount: 100_000, seed: 42)
        let camera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 800,
            viewportHeight: 600,
            scale: 1,
            overscanPoints: 0
        )
        var firstItem: FigmigRenderItem?
        var visibleCount = 0
        core.withFramePacket(camera: camera) { packet in
            visibleCount = packet.visibleCount
            firstItem = packet.firstVisibleItem
            XCTAssertEqual(packet.totalNodeCount, 100_000)
        }
        XCTAssertGreaterThan(visibleCount, 0)
        XCTAssertLessThan(visibleCount, 100_000)

        let item = try! XCTUnwrap(firstItem)
        let selected = core.hitTest(
            worldX: item.x + item.width * 0.5,
            worldY: item.y + item.height * 0.5
        )
        XCTAssertNotNil(selected)
        XCTAssertTrue(core.select(id: selected))
        core.withFramePacket(camera: camera) { packet in
            XCTAssertNotNil(packet.selectedItem)
            XCTAssertEqual(packet.revision, 2)
        }
    }

    func testTypedManifestLoadsPagesAndStableNativeScene() throws {
        let json = #"""
        {
          "schemaVersion": 1,
          "pages": [{"id":"p1","name":"One"},{"id":"p2","name":"Two"}],
          "nodes": [
            {"id":"p1","type":"CANVAS","name":"One"},
            {"id":"a","pageId":"p1","parentId":"p1","type":"ROUNDED_RECTANGLE","name":"Card","x":10,"y":20,"width":120,"height":80,"fills":[{"type":"SOLID","color":"rgba(255, 0, 128, 1)"}],"cornerRadius":8},
            {"id":"p2","type":"CANVAS","name":"Two"},
            {"id":"b","pageId":"p2","parentId":"p2","type":"ELLIPSE","name":"Dot","x":200,"y":300,"width":40,"height":40,"fills":[{"type":"SOLID","color":"#00ff00"}]}
          ],
          "imageMap": {}
        }
        """#
        let core = try NativeDocumentCore(manifestData: Data(json.utf8))
        XCTAssertEqual(core.statistics.logicalNodeCount, 4)
        XCTAssertEqual(core.statistics.renderItemCount, 1)
        XCTAssertEqual(core.statistics.pageCount, 2)
        XCTAssertEqual(core.statistics.activePageIndex, 0)
        XCTAssertGreaterThan(core.statistics.documentGraphBytes, 0)

        let firstCamera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 400,
            viewportHeight: 400,
            scale: 1,
            overscanPoints: 0
        )
        XCTAssertNotNil(core.hitTest(worldX: 20, worldY: 30))
        core.withFramePacket(camera: firstCamera) { packet in
            XCTAssertEqual(packet.totalNodeCount, 1)
            XCTAssertEqual(packet.documentBounds, NativeBounds(minX: 10, minY: 20, maxX: 130, maxY: 100))
        }

        XCTAssertTrue(core.activatePage(at: 1))
        XCTAssertEqual(core.statistics.activePageIndex, 1)
        XCTAssertEqual(core.statistics.revision, 2)
        XCTAssertNil(core.hitTest(worldX: 20, worldY: 30))
        XCTAssertNotNil(core.hitTest(worldX: 220, worldY: 320))
    }

    func testTypedManifestRejectsUnsafeSchema() {
        let invalid = Data(#"{"schemaVersion":99,"pages":[{"id":"p"}],"nodes":[],"imageMap":{}}"#.utf8)
        XCTAssertThrowsError(try NativeDocumentCore(manifestData: invalid)) { error in
            XCTAssertTrue(error.localizedDescription.contains("schema version"))
        }
    }

    func testTypedTextBatchFeedsCoreTextWithoutEnteringTheFramePacket() throws {
        let json = #"""
        {
          "schemaVersion": 1,
          "pages": [{"id":"p","name":"Page"}],
          "nodes": [
            {"id":"p","type":"CANVAS","name":"Page"},
            {"id":"t","pageId":"p","parentId":"p","type":"TEXT","name":"Label",
             "text":"Active users","fontFamily":"Inter","fontStyle":"Medium",
             "fontWeight":500,"fontSize":14,"lineHeight":20,"lineHeightUnit":"PIXELS",
             "letterSpacing":10,"letterSpacingUnit":"PERCENT","textAlignHorizontal":"CENTER",
             "textAlignVertical":"CENTER","textAutoResize":"HEIGHT","localWidth":83,
             "localHeight":20,"absoluteTransform":{"m00":1,"m01":0,"m02":599.5,"m10":0,"m11":1,"m12":6338},
             "textLineBaselineX":0.08,"textLineBaselineY":15.09,"textLineWidth":82.84,
             "fills":[{"type":"SOLID","opacity":1,"color":"rgba(83, 88, 98, 1)"}]}
          ],
          "imageMap": {}
        }
        """#
        let core = try NativeDocumentCore(manifestData: Data(json.utf8))
        let inputs = try core.textLayoutInputs()
        XCTAssertEqual(inputs.count, 1)
        let input = try XCTUnwrap(inputs.first)
        XCTAssertEqual(core.statistics.textLayoutItemCount, 1)
        XCTAssertEqual(input.text, "Active users")
        XCTAssertEqual(input.fontFamily, "Inter")
        XCTAssertEqual(input.fontStyle, "Medium")
        XCTAssertEqual(input.fontWeight, 500)
        XCTAssertEqual(input.letterSpacing, 1.4, accuracy: 0.000_1)
        XCTAssertEqual(input.decodedBaselineX, 0.08)
        XCTAssertEqual(input.decodedBaselineY, 15.09)
        XCTAssertEqual(input.decodedLineWidth, 82.84)
        XCTAssertEqual(input.transform.m02, 599.5)
        XCTAssertEqual(input.transform.m12, 6338)
        XCTAssertEqual(input.horizontalAlignment, .center)
        XCTAssertEqual(input.verticalAlignment, .center)
        XCTAssertFalse(input.autoWidth)
        XCTAssertTrue(input.autoHeight)

        let layout = try CoreTextLayoutEngine().layout(input.coreTextRequest)
        XCTAssertEqual(layout.glyphCount, 12)
        XCTAssertEqual(layout.lines[0].baselineY, 15.09, accuracy: 0.000_1)
    }

    func testPresentationCameraUsesPreparedOverscanBeforeRecull() {
        let camera = NativeCamera(
            originX: 100,
            originY: 200,
            viewportWidth: 800,
            viewportHeight: 600,
            scale: 2,
            overscanPoints: 400
        )
        XCTAssertTrue(camera.preparedWorldBounds.contains(camera.visibleWorldBounds))

        var moved = camera
        moved.originX += 50
        XCTAssertTrue(moved.canReuseVisibility(
            preparedBounds: camera.preparedWorldBounds,
            preparedScale: camera.scale
        ))

        moved.originX += 1_000
        XCTAssertFalse(moved.canReuseVisibility(
            preparedBounds: camera.preparedWorldBounds,
            preparedScale: camera.scale
        ))

        var deeplyZoomed = camera
        deeplyZoomed.scale *= 2.01
        XCTAssertFalse(deeplyZoomed.canReuseVisibility(
            preparedBounds: camera.preparedWorldBounds,
            preparedScale: camera.scale
        ))
    }

    func testMetalAnalyticVerticalSliceCompletes() throws {
        guard MTLCreateSystemDefaultDevice() != nil else {
            throw XCTSkip("Metal is unavailable")
        }
        let core = NativeDocumentCore(syntheticNodeCount: 10_000, seed: 7)
        let renderer = try MetalSceneRenderer()
        let camera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 640,
            viewportHeight: 480,
            scale: 0.2,
            overscanPoints: 0
        )
        core.withFramePacket(camera: camera) { packet in
            renderer.updateScene(packet)
        }
        let texture = try renderer.makeOffscreenTexture(width: 640, height: 480)
        let measurement = try renderer.renderAndWait(texture: texture, camera: camera)
        let firstChecksum = try renderer.renderChecksum(texture: texture, camera: camera)
        let secondChecksum = try renderer.renderChecksum(texture: texture, camera: camera)
        XCTAssertGreaterThan(renderer.retainedItemCount, 0)
        XCTAssertGreaterThan(measurement.cpuSubmitToCompleteNanoseconds, 0)
        XCTAssertEqual(firstChecksum, secondChecksum)
        XCTAssertNotEqual(firstChecksum, "0000000000000000")
    }

    func testOneItemSceneDeltaRefitsCoreAndUploadsOnlyOneMetalItem() throws {
        guard MTLCreateSystemDefaultDevice() != nil else {
            throw XCTSkip("Metal is unavailable")
        }
        let core = NativeDocumentCore(syntheticNodeCount: 100, seed: 71)
        let renderer = try MetalSceneRenderer()
        let camera = NativeCamera(
            originX: -100,
            originY: -100,
            viewportWidth: 2_000,
            viewportHeight: 2_000,
            scale: 1,
            overscanPoints: 0
        )
        var firstItem: FigmigRenderItem!
        core.withFramePacket(camera: camera) { packet in
            firstItem = packet.allItems[0]
            XCTAssertEqual(packet.dirtyRanges, [NativeDirtyRange(
                FigmigDirtyRange(first_item: 0, item_count: 100)
            )])
            renderer.updateScene(packet)
        }
        XCTAssertEqual(renderer.lastItemUploadBytes, 100 * MemoryLayout<FigmigRenderItem>.stride)

        let texture = try renderer.makeOffscreenTexture(width: 512, height: 512)
        _ = try renderer.renderAndWait(texture: texture, camera: camera)
        let before = try renderer.renderChecksum(texture: texture, camera: camera)

        XCTAssertTrue(core.applySceneUpdates([
            NativeSceneItemUpdate(
                id: firstItem.id,
                fields: .appearance,
                rgba8: firstItem.rgba8 ^ 0x0000_FFFF,
                cornerRadius: firstItem.corner_radius
            ),
        ]))
        core.withFramePacket(camera: camera) { packet in
            XCTAssertEqual(packet.revision, 2)
            XCTAssertEqual(packet.deltaBaseRevision, 1)
            XCTAssertEqual(packet.topologyRevision, 1)
            XCTAssertEqual(packet.dirtyRanges.count, 1)
            XCTAssertEqual(packet.dirtyRanges[0].firstItem, 0)
            XCTAssertEqual(packet.dirtyRanges[0].itemCount, 1)
            renderer.updateScene(packet)
        }
        XCTAssertEqual(renderer.lastItemUploadBytes, MemoryLayout<FigmigRenderItem>.stride)
        _ = try renderer.renderAndWait(texture: texture, camera: camera)
        let after = try renderer.renderChecksum(texture: texture, camera: camera)
        XCTAssertNotEqual(before, after)
    }
}
