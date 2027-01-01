import AppKit
import XCTest
@testable import FigmigNative

@MainActor
final class NativeWebChromeTests: XCTestCase {
    func testMeasuredEditorChromeGeometryIsPinned() {
        XCTAssertEqual(NativeWorkspaceLayout.leftRailWidth, 57)
        XCTAssertEqual(NativeWorkspaceLayout.leftSidebarWidth, 240)
        XCTAssertEqual(NativeWorkspaceLayout.leftPaneWidth, 298)
        XCTAssertEqual(NativeWorkspaceLayout.rightPaneWidth, 241)
        XCTAssertEqual(NativeWorkspaceLayout.fileHeaderHeight, 64)
        XCTAssertEqual(NativeWorkspaceLayout.floatingToolbarWidth, 512)
        XCTAssertEqual(NativeWorkspaceLayout.floatingToolbarBottomInset, 12)
    }

    func testCanonicalWebSVGPathsAreUsedInsteadOfPlatformSymbols() {
        XCTAssertTrue(NativeWebIconCatalog.main.contains("M207.5 302.5C207.5 277.305"))
        XCTAssertTrue(NativeWebIconCatalog.main.contains("M17.5 492.5C17.5 467.304"))
        XCTAssertEqual(NativeWebIconCatalog.main.components(separatedBy: "<mask ").count - 1, 2)
        XCTAssertEqual(NativeWebIconCatalog.main.components(separatedBy: "height=\"70\" rx=\"35\"").count - 1, 2)
        XCTAssertFalse(NativeWebIconCatalog.image(NativeWebIconCatalog.main).isTemplate)
        XCTAssertTrue(NativeWebIconCatalog.image(NativeWebIconCatalog.file).isTemplate)
        XCTAssertTrue(NativeWebIconCatalog.file.contains("M12.598 5.01"))
        XCTAssertTrue(NativeWebIconCatalog.present.contains("M6 5.903"))
        XCTAssertTrue(NativeWebIconCatalog.modeDesign.contains("M12.11 13.956"))
        XCTAssertFalse(NativeWebIconCatalog.modeDev.contains("systemName"))
    }

    func testSelectedHoverAndFocusPaintTokensMatchLiveWeb() {
        assertRGB(NativeWebChromeTokens.selectedRail, red: 57, green: 67, blue: 96)
        assertRGB(NativeWebChromeTokens.selectedRailIcon, red: 124, green: 196, blue: 248)
        assertRGB(NativeWebChromeTokens.surface, red: 56, green: 56, blue: 56)
        assertRGB(NativeWebChromeTokens.accent, red: 12, green: 140, blue: 233)
    }

    private func assertRGB(_ color: NSColor, red: Int, green: Int, blue: Int) {
        if color.colorSpace.colorSpaceModel == .gray {
            let component = Int(round(color.whiteComponent * 255))
            XCTAssertEqual(component, red)
            XCTAssertEqual(component, green)
            XCTAssertEqual(component, blue)
        } else {
            XCTAssertEqual(Int(round(color.redComponent * 255)), red)
            XCTAssertEqual(Int(round(color.greenComponent * 255)), green)
            XCTAssertEqual(Int(round(color.blueComponent * 255)), blue)
        }
    }
}
