import AppKit
import XCTest
@testable import FigmigNative

@MainActor
final class NativeInspectorWebVisualTests: XCTestCase {
    func testWebShellGeometryAndPaintTokensAreMapped() {
        let controller = NativeInspectorController(snapshot: makeSnapshot())
        controller.view.frame = NSRect(
            x: 0,
            y: 0,
            width: NativeInspectorVisualSpec.width,
            height: 640
        )
        controller.view.layoutSubtreeIfNeeded()

        XCTAssertEqual(controller.view.frame.width, 241)
        XCTAssertEqual(
            NativeInspectorVisualSpec.toolbarHeight + NativeInspectorVisualSpec.tabsRowHeight,
            80,
            accuracy: 0.5
        )
        XCTAssertEqual(controller.designTabButton.frame.height, 24, accuracy: 0.5)
        XCTAssertEqual(controller.prototypeTabButton.frame.height, 24, accuracy: 0.5)
        XCTAssertEqual(controller.shareButton.frame.height, 32, accuracy: 0.5)
        XCTAssertEqual(controller.zoomButton.frame.height, 24, accuracy: 0.5)
        XCTAssertEqual(Int(round(NativeInspectorVisualSpec.panelBackground.whiteComponent * 255)), 44)
        XCTAssertEqual(Int(round(NativeInspectorVisualSpec.panelSurface.whiteComponent * 255)), 56)
        XCTAssertEqual(NativeInspectorVisualSpec.panelBorder.alphaComponent, 0.28, accuracy: 0.001)
        XCTAssertEqual(NativeInspectorVisualSpec.pageSectionHeight, 85)
        XCTAssertEqual(NativeInspectorVisualSpec.styleRowHeight, 26)
    }

    func testTabsAndDisclosureRowsExposeWebEquivalentStates() {
        let controller = NativeInspectorController(snapshot: makeSnapshot())
        controller.view.frame = NSRect(x: 0, y: 0, width: 241, height: 480)
        controller.view.layoutSubtreeIfNeeded()

        XCTAssertEqual(controller.selectedTab, .design)
        XCTAssertEqual(controller.tableView.numberOfRows, 4)

        controller.setActiveTab(.prototype)
        controller.setSectionExpanded("appearance", expanded: false)

        XCTAssertEqual(controller.selectedTab, .prototype)
        XCTAssertEqual(controller.tableView.numberOfRows, 3)
        XCTAssertFalse(controller.isSectionExpanded("appearance"))
    }

    func testTypedPropertyEditingAndDisabledStateRemainIntact() {
        let controller = NativeInspectorController(snapshot: makeSnapshot())
        controller.view.frame = NSRect(x: 0, y: 0, width: 241, height: 480)
        controller.view.layoutSubtreeIfNeeded()

        var edits: [NativeInspectorEdit] = []
        controller.onEdit = { edits.append($0) }
        XCTAssertEqual(controller.snapshot.generation, 4)
        XCTAssertEqual(controller.tableView.numberOfRows, 4)

        XCTAssertTrue(controller.snapshot.rows.contains {
            if case let .property(property) = $0 {
                return property.identifier == "opacity" && !property.isEditable
            }
            return false
        })
        XCTAssertTrue(edits.isEmpty)
    }

    private func makeSnapshot() -> NativeInspectorSnapshot {
        NativeInspectorSnapshot(
            generation: 4,
            sections: [
                NativeInspectorSectionSnapshot(
                    identifier: "geometry",
                    title: "Position",
                    properties: [
                        NativeInspectorPropertyRowSnapshot(
                            identifier: "x",
                            label: "X",
                            value: .number(24, unit: "px")
                        ),
                    ]
                ),
                NativeInspectorSectionSnapshot(
                    identifier: "appearance",
                    title: "Appearance",
                    properties: [
                        NativeInspectorPropertyRowSnapshot(
                            identifier: "opacity",
                            label: "Opacity",
                            value: .number(80, unit: "%"),
                            isEditable: false
                        ),
                    ]
                ),
            ]
        )
    }
}
