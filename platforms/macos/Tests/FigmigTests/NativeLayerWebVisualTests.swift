import AppKit
import XCTest
@testable import FigmigNative

final class NativeLayerWebVisualTests: XCTestCase {
    func testAsideTokensMatchWebPagesLayersGeometryAndPaint() {
        XCTAssertEqual(NativeLayerAsideVisualTokens.panelWidth, 240)
        XCTAssertEqual(NativeLayerAsideVisualTokens.sectionHeaderHeight, 40)
        XCTAssertEqual(NativeLayerAsideVisualTokens.pageTabsHeight, 180)
        XCTAssertEqual(NativeLayerAsideVisualTokens.pageRowHeight, 24)
        XCTAssertEqual(NativeLayerAsideVisualTokens.pagesLayersResizerHeight, 8)
        XCTAssertEqual(NativeLayerAsideVisualTokens.layerRowHeight, 32)
        XCTAssertEqual(NativeLayerAsideVisualTokens.selectionHeight, 24)
        XCTAssertEqual(NativeLayerAsideVisualTokens.rowGap, 4)
        XCTAssertEqual(NativeLayerAsideVisualTokens.indentationPerLevel, 24)
        XCTAssertEqual(NativeLayerAsideVisualTokens.iconSize, 16)
        XCTAssertEqual(Int(round(NativeLayerAsideVisualTokens.panelBackground.whiteComponent * 255)), 44)
        XCTAssertEqual(Int(round(NativeLayerAsideVisualTokens.divider.whiteComponent * 255)), 68)
        assertRGB(NativeLayerAsideVisualTokens.selectedBackground, red: 57, green: 67, blue: 96)
        assertRGB(NativeLayerAsideVisualTokens.selectedDescendantBackground, red: 50, green: 57, blue: 77)
    }

    func testControllerBuildsPagesThenLayersHierarchyWithoutMaterializingDocumentRows() {
        let pageOne = NativeLayerIdentifier(1)
        let pageTwo = NativeLayerIdentifier(2)
        let child = NativeLayerIdentifier(3)
        let provider = NativeLayerOutlineSnapshot(
            generation: 4,
            rootLayerIdentifiers: [pageOne, pageTwo],
            rows: [
                NativeLayerRowSnapshot(identifier: pageOne, title: "Page 1", kind: .page),
                NativeLayerRowSnapshot(identifier: pageTwo, title: "Page 2", kind: .page),
                NativeLayerRowSnapshot(identifier: child, parentIdentifier: pageOne, title: "Hero", kind: .frame),
            ]
        )
        let controller = NativeLayerOutlineController(provider: provider)

        XCTAssertEqual(controller.pageTabsStackView.arrangedSubviews.count, 2)
        XCTAssertEqual(controller.selectedPageIdentifier, pageOne)
        XCTAssertTrue(controller.pagesHeaderView.superview != nil)
        XCTAssertTrue(controller.pageTabsScrollView.superview != nil)
        XCTAssertTrue(controller.layersHeaderView.superview != nil)
        XCTAssertTrue(controller.scrollView.superview != nil)
        XCTAssertEqual(controller.outlineView.rowHeight, NativeLayerAsideVisualTokens.layerRowHeight)
        XCTAssertEqual(controller.outlineView.indentationPerLevel, NativeLayerAsideVisualTokens.indentationPerLevel)
        // The Pages hierarchy is owned by the upper list. The Layers outline
        // starts at the selected page's direct document children.
        XCTAssertEqual(controller.outlineView.numberOfRows, 1)
        XCTAssertEqual(controller.outlineView.view(atColumn: 0, row: 0, makeIfNecessary: true) as? NSTableCellView != nil, true)
    }

    func testPageSelectionAndLayerVisibilityRemainObservable() {
        let page = NativeLayerIdentifier(1)
        let layer = NativeLayerIdentifier(2)
        let provider = NativeLayerOutlineSnapshot(
            generation: 9,
            rootLayerIdentifiers: [page],
            rows: [
                NativeLayerRowSnapshot(identifier: page, title: "Page 1", kind: .page),
                NativeLayerRowSnapshot(identifier: layer, parentIdentifier: page, title: "Hidden frame", kind: .frame, isVisible: false),
            ]
        )
        let controller = NativeLayerOutlineController(provider: provider)
        var selectedPage: NativeLayerIdentifier?
        var visibility: (NativeLayerIdentifier, Bool)?
        controller.onPageSelectionChanged = { selectedPage = $0 }
        controller.onVisibilityToggle = { visibility = ($0, $1) }

        controller.setSelectedPage(page)
        XCTAssertEqual(selectedPage, page)
        controller.outlineView.selectRowIndexes(IndexSet(integer: 0), byExtendingSelection: false)
        XCTAssertEqual(controller.outlineView.selectedRow, 0)
        XCTAssertNil(visibility)
    }

    private func assertRGB(_ color: NSColor, red: Int, green: Int, blue: Int, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(Int(round(color.redComponent * 255)), red, file: file, line: line)
        XCTAssertEqual(Int(round(color.greenComponent * 255)), green, file: file, line: line)
        XCTAssertEqual(Int(round(color.blueComponent * 255)), blue, file: file, line: line)
    }
}
