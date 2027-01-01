import AppKit
import XCTest
@testable import FigmigNative

@MainActor
final class NativeWorkspaceControllerTests: XCTestCase {
    func testWorkspaceKeepsOneInjectedCanvasAndStableChrome() {
        let canvas = NSView(frame: .zero)
        let controller = NativeWorkspaceController(canvasView: canvas)
        controller.loadView()
        controller.view.frame = NSRect(x: 0, y: 0, width: 1_280, height: 800)
        controller.view.layoutSubtreeIfNeeded()

        XCTAssertTrue(controller.canvasView === canvas)
        XCTAssertTrue(canvas.superview === controller.canvasContainer)
        XCTAssertEqual(controller.headerView.frame.height, NativeWorkspaceLayout.headerHeight)
        XCTAssertEqual(controller.statusBarView.frame.height, NativeWorkspaceLayout.statusHeight)
        XCTAssertEqual(controller.leftRailView.frame.width, 57, accuracy: 0.5)
        XCTAssertEqual(controller.leftSidebarView.frame.width, 240, accuracy: 0.5)
        XCTAssertEqual(controller.fileHeaderView.frame.height, 64, accuracy: 0.5)
        XCTAssertEqual(controller.leftPaneContainer.frame.width, 298, accuracy: 0.5)
        XCTAssertEqual(controller.rightPaneContainer.frame.width, 241, accuracy: 0.5)
        XCTAssertGreaterThan(controller.canvasContainer.frame.width, 0)
        XCTAssertGreaterThan(controller.canvasContainer.frame.height, 0)
    }

    func testPaneContentCanBeReplacedAndCollapsedWithoutTouchingCanvas() {
        let canvas = NSView(frame: .zero)
        let controller = NativeWorkspaceController(canvasView: canvas)
        controller.loadView()
        let layers = NSView(frame: .zero)
        let inspector = NSView(frame: .zero)

        controller.install(contentView: layers, in: .left)
        controller.install(contentView: inspector, in: .right)
        XCTAssertTrue(layers.superview === controller.leftPaneContentHost)
        XCTAssertTrue(inspector.superview === controller.rightPaneContentHost)

        controller.setPaneCollapsed(.left, collapsed: true)
        controller.setPaneCollapsed(.right, collapsed: true)
        XCTAssertTrue(controller.leftPaneCollapsed)
        XCTAssertTrue(controller.rightPaneCollapsed)
        XCTAssertTrue(controller.leftPaneContainer.isHidden)
        XCTAssertTrue(controller.rightPaneContainer.isHidden)
        XCTAssertTrue(canvas.superview === controller.canvasContainer)

        controller.togglePane(.left)
        XCTAssertFalse(controller.leftPaneCollapsed)
        XCTAssertFalse(controller.leftPaneContainer.isHidden)
    }
}
