import AppKit
import XCTest
@testable import FigmigNative

@MainActor
final class NativeAssetsPanelControllerTests: XCTestCase {
    func testSnapshotApplyPreservesSelectionByStableID() {
        let selectedID = NativeAssetID("component-20")
        let initial = makeSnapshot(count: 40)
        let controller = NativeAssetsPanelController(snapshot: initial)
        controller.loadView()
        controller.view.frame = NSRect(x: 0, y: 0, width: 280, height: 320)
        controller.view.layoutSubtreeIfNeeded()
        controller.selectAsset(id: selectedID)

        let inserted = NativeAssetDescriptor(
            id: NativeAssetID("component-new"),
            name: "Inserted",
            kind: .component
        )
        controller.apply(snapshot: NativeAssetSnapshot(
            revision: 2,
            items: [inserted] + initial.items
        ))

        XCTAssertEqual(controller.selectedAssetIDs, [selectedID])
        XCTAssertEqual(controller.displayedItems.count, 41)
    }

    func testSnapshotApplyPreservesVisibleScrollAnchorWhenRowsAreInserted() {
        let initial = makeSnapshot(count: 80)
        let controller = NativeAssetsPanelController(snapshot: initial)
        controller.loadView()
        controller.view.frame = NSRect(x: 0, y: 0, width: 280, height: 320)
        controller.view.layoutSubtreeIfNeeded()
        controller.tableView.scrollRowToVisible(30)
        controller.view.layoutSubtreeIfNeeded()

        let beforeRows = controller.tableView.rows(in: controller.tableView.visibleRect)
        let beforeTopID = initial.items[beforeRows.location].id
        let inserted = NativeAssetDescriptor(
            id: NativeAssetID("component-before-visible-content"),
            name: "Inserted",
            kind: .component
        )
        controller.apply(snapshot: NativeAssetSnapshot(
            revision: 2,
            items: [inserted] + initial.items
        ))

        let afterRows = controller.tableView.rows(in: controller.tableView.visibleRect)
        XCTAssertEqual(controller.displayedItems[afterRows.location].id, beforeTopID)
    }

    func testSearchUsesSnapshotDataWithoutChangingSourceSnapshot() {
        let controller = NativeAssetsPanelController(snapshot: NativeAssetSnapshot(
            revision: 7,
            items: [
                NativeAssetDescriptor(id: NativeAssetID("button"), name: "Primary Button", kind: .component),
                NativeAssetDescriptor(id: NativeAssetID("logo"), name: "Brand Logo", kind: .asset),
            ]
        ))
        controller.loadView()
        controller.setSearchQuery("button")

        XCTAssertEqual(controller.displayedItems.map(\.id), [NativeAssetID("button")])
        XCTAssertEqual(controller.snapshot.items.count, 2)
        XCTAssertEqual(controller.searchField.stringValue, "button")
    }

    func testActivationIsAnOutboundCallbackOnly() {
        let id = NativeAssetID("card")
        let controller = NativeAssetsPanelController(snapshot: NativeAssetSnapshot(
            revision: 1,
            items: [NativeAssetDescriptor(id: id, name: "Card", kind: .component)]
        ))
        controller.loadView()
        controller.selectAsset(id: id)

        var activatedID: NativeAssetID?
        controller.onAssetActivated = { activatedID = $0 }
        controller.activateSelectedAsset()

        XCTAssertEqual(activatedID, id)
        XCTAssertEqual(controller.snapshot.revision, 1)
    }

    func testPanelAndSearchListExposeAccessibilityLabels() {
        let controller = NativeAssetsPanelController()
        controller.loadView()

        XCTAssertEqual(controller.view.accessibilityLabel(), "Assets and components")
        XCTAssertEqual(controller.searchField.accessibilityLabel(), "Search assets and components")
        XCTAssertEqual(controller.tableView.accessibilityLabel(), "Assets and components")
    }

    private func makeSnapshot(count: Int) -> NativeAssetSnapshot {
        NativeAssetSnapshot(
            revision: 1,
            items: (0..<count).map { index in
                NativeAssetDescriptor(
                    id: NativeAssetID("component-\(index)"),
                    name: "Component \(index)",
                    kind: .component,
                    subtitle: "Library"
                )
            }
        )
    }
}
