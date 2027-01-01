import AppKit
import XCTest
@testable import FigmigNative

@MainActor
final class NativeToolPaletteControllerTests: XCTestCase {
    func testCatalogMirrorsCurrentWebToolbarOrderAndGroups() {
        XCTAssertEqual(
            NativeToolbarCommandCatalog.groups.map(\.primary.tool),
            [.move, .frame, .shape, .pen, .text]
        )
        XCTAssertEqual(
            NativeToolbarCommandCatalog.standaloneCommands.map(\.id),
            [.comment, .actions]
        )
        XCTAssertEqual(
            NativeToolbarCommandCatalog.groups.map(\.id),
            ["move-tools", "region-tools", "shape-tools", "creation-tools", "type-tools"]
        )
        XCTAssertEqual(
            NativeToolbarCommandCatalog.commands.map(\.id),
            [.move, .frame, .shape, .pen, .text, .comment, .actions]
        )
    }

    func testCommandIDsShortcutsAndWebSVGAssetsAreStable() {
        let commands = NativeToolbarCommandCatalog.commands
        XCTAssertEqual(commands.map(\.shortcut!.displayValue), ["V", "F", "R", "P", "T", "C", "⌘K"])
        XCTAssertEqual(Set(commands.map(\.id)).count, commands.count)
        XCTAssertTrue(NativeToolbarCommandCatalog.command(for: .move).iconSVG.contains("M4.586 4.586"))
        XCTAssertTrue(NativeToolbarCommandCatalog.command(for: .shape).iconSVG.contains("M18 5H6"))
        XCTAssertTrue(NativeToolbarCommandCatalog.command(for: .text).iconSVG.contains("M4 5.5"))
        XCTAssertTrue(NativeToolbarIconCatalog.chevron.contains("M9.146 11.146"))
    }

    func testPaletteBuilds48PointToolbarWithAccessibleControls() throws {
        let controller = NativeToolPaletteController()
        controller.loadView()

        XCTAssertEqual(controller.view.frame.height, 0, "Auto Layout owns the frame until hosted")
        XCTAssertEqual(controller.stackView.arrangedSubviews.count, 9)
        XCTAssertEqual(NativeWorkspaceLayout.floatingToolbarWidth, 512)
        XCTAssertEqual(NativeWorkspaceLayout.floatingToolbarHeight, 48)
        XCTAssertEqual(controller.view.accessibilityRole(), .toolbar)
        XCTAssertEqual(controller.view.accessibilityLabel(), "Editor")

        for command in NativeToolbarCommandCatalog.commands {
            let button = try XCTUnwrap(controller.button(for: command.id))
            XCTAssertEqual(button.identifier?.rawValue, command.id.rawValue)
            XCTAssertEqual(button.accessibilityLabel(), command.accessibilityLabel)
            XCTAssertEqual(button.toolTip, command.accessibilityHelp)
            XCTAssertTrue(button.target === controller)
            XCTAssertNotNil(button.image)
        }
    }

    func testSelectionAndCommandCallbacksAreEmittedOncePerChange() {
        let controller = NativeToolPaletteController()
        controller.loadView()
        let observer = PaletteSelectionObserver()
        controller.delegate = observer

        var tools: [NativeEditorTool] = []
        var commands: [NativeToolbarCommandID] = []
        controller.onToolSelected = { tools.append($0) }
        controller.onCommandSelected = { commands.append($0) }

        controller.selectTool(.pen)
        controller.selectTool(.pen)
        controller.selectTool(.hand)

        XCTAssertEqual(controller.selectedTool, .hand)
        XCTAssertEqual(controller.button(for: NativeEditorTool.pen)?.state, .off)
        XCTAssertEqual(observer.selections, [.pen, .hand])
        XCTAssertEqual(tools, [.pen, .hand])
        XCTAssertEqual(commands, [.pen, .hand])
    }
}

@MainActor
private final class PaletteSelectionObserver: NativeToolPaletteDelegate {
    private(set) var selections: [NativeEditorTool] = []

    func toolPalette(_ palette: NativeToolPaletteController, didSelect tool: NativeEditorTool) {
        selections.append(tool)
    }
}
