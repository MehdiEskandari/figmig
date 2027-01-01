import CoreText
import XCTest
@testable import FigmigNative

final class CoreTextLayoutTests: XCTestCase {
    func testCoreTextProducesCompactPositionedGlyphRuns() throws {
        let engine = CoreTextLayoutEngine()
        let layout = try engine.layout(NativeTextLayoutRequest(
            text: "Active users",
            fontFamily: "Inter",
            fontStyle: "Medium",
            fontWeight: 500,
            fontSize: 14,
            lineHeight: 20,
            maximumWidth: 83,
            alignment: .center,
            decodedFirstBaseline: 15.09
        ))

        XCTAssertEqual(layout.lines.count, 1)
        XCTAssertEqual(layout.glyphCount, 12)
        XCTAssertEqual(layout.lines[0].baselineY, 15.09, accuracy: 0.000_1)
        XCTAssertEqual(layout.typographicBounds.height, 20, accuracy: 0.000_1)
        XCTAssertFalse(layout.resolvedPrimaryPostScriptName.isEmpty)
        XCTAssertEqual(
            layout.lines[0].runs.reduce(into: 0) { $0 += $1.positions.count },
            layout.glyphCount
        )
        XCTAssertTrue(layout.lines[0].runs.allSatisfy {
            $0.glyphs.count == $0.positions.count
                && $0.glyphs.count == $0.advances.count
                && $0.glyphs.count == $0.stringIndices.count
        })
    }

    func testCoreTextWrapsByUtf16RangeAndKeepsFallbackFontsPerRun() throws {
        let engine = CoreTextLayoutEngine()
        let text = "Figmig فارسی سریع 🚀 native text layout"
        let layout = try engine.layout(NativeTextLayoutRequest(
            text: text,
            fontFamily: "Helvetica Neue",
            fontWeight: 400,
            fontSize: 16,
            lineHeight: 22,
            maximumWidth: 120,
            maximumLines: 10,
            alignment: .leading
        ))

        XCTAssertGreaterThan(layout.lines.count, 1)
        XCTAssertGreaterThan(layout.glyphCount, 0)
        XCTAssertTrue(layout.lines.allSatisfy { !$0.runs.isEmpty })
        let coveredUtf16 = layout.lines.reduce(into: 0) { $0 += $1.stringRange.length }
        XCTAssertEqual(coveredUtf16, text.utf16.count)
        XCTAssertTrue(layout.lines.flatMap(\.runs).allSatisfy { !$0.postScriptName.isEmpty })
    }

    func testEmptyTextRetainsOneEditableLineMetric() throws {
        let engine = CoreTextLayoutEngine()
        let layout = try engine.layout(NativeTextLayoutRequest(
            text: "",
            fontFamily: ".AppleSystemUIFont",
            fontSize: 18,
            lineHeight: 24
        ))

        XCTAssertEqual(layout.lines.count, 1)
        XCTAssertEqual(layout.glyphCount, 0)
        XCTAssertEqual(layout.typographicBounds.height, 24, accuracy: 0.000_1)
        XCTAssertGreaterThan(layout.lines[0].baselineY, 0)
    }

    func testInvalidTextMetricsFailClosed() {
        let engine = CoreTextLayoutEngine()
        XCTAssertThrowsError(try engine.layout(NativeTextLayoutRequest(
            text: "x",
            fontFamily: "Helvetica",
            fontSize: 0
        )))
        XCTAssertThrowsError(try engine.layout(NativeTextLayoutRequest(
            text: "x",
            fontFamily: "Helvetica",
            fontSize: 12,
            maximumWidth: -.infinity
        )))
    }
}
