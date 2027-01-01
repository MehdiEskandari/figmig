import XCTest
@testable import FigmigNative

final class NativePanelControllerTests: XCTestCase {
    func testLayerSearchProjectionKeepsOnlyMatchingAncestorPath() {
        let page = NativeLayerIdentifier(1)
        let frame = NativeLayerIdentifier(2)
        let title = NativeLayerIdentifier(3)
        let sibling = NativeLayerIdentifier(4)
        let snapshot = NativeLayerOutlineSnapshot(
            generation: 7,
            rootLayerIdentifiers: [page],
            rows: [
                NativeLayerRowSnapshot(identifier: page, title: "Page 1", kind: .page),
                NativeLayerRowSnapshot(identifier: frame, parentIdentifier: page, title: "Hero", kind: .frame),
                NativeLayerRowSnapshot(identifier: title, parentIdentifier: frame, title: "Welcome title", kind: .text),
                NativeLayerRowSnapshot(identifier: sibling, parentIdentifier: page, title: "Footer", kind: .frame),
            ]
        )

        let projection = NativeLayerOutlineProjection(provider: snapshot, query: "welcome")
        XCTAssertEqual(projection.sourceGeneration, 7)
        XCTAssertEqual(projection.rootIdentifiers, [page])
        XCTAssertTrue(projection.contains(page))
        XCTAssertTrue(projection.contains(frame))
        XCTAssertTrue(projection.contains(title))
        XCTAssertFalse(projection.contains(sibling))
        XCTAssertEqual(projection.childIdentifiers(of: page, provider: snapshot), [frame])
        XCTAssertEqual(projection.childIdentifiers(of: frame, provider: snapshot), [title])
    }

    func testLayerEmptySearchDoesNotMaterializeFilterSet() {
        let root = NativeLayerIdentifier(1)
        let child = NativeLayerIdentifier(2)
        let snapshot = NativeLayerOutlineSnapshot(
            generation: 2,
            rootLayerIdentifiers: [root],
            rows: [
                NativeLayerRowSnapshot(identifier: root, title: "Canvas", kind: .page),
                NativeLayerRowSnapshot(identifier: child, parentIdentifier: root, title: "Rectangle", kind: .vector),
            ]
        )
        let projection = NativeLayerOutlineProjection(provider: snapshot, query: "  ")
        XCTAssertTrue(projection.contains(root))
        XCTAssertTrue(projection.contains(child))
        XCTAssertEqual(projection.childIdentifiers(of: root, provider: snapshot), [child])
    }

    func testInspectorSectionsFlattenIntoTypedRowsAndPreserveUnits() {
        let snapshot = NativeInspectorSnapshot(
            generation: 11,
            sections: [
                NativeInspectorSectionSnapshot(
                    identifier: "geometry",
                    title: "Geometry",
                    properties: [
                        NativeInspectorPropertyRowSnapshot(
                            identifier: "width",
                            label: "Width",
                            value: .number(144.5, unit: "px")
                        ),
                        NativeInspectorPropertyRowSnapshot(
                            identifier: "visible",
                            label: "Visible",
                            value: .boolean(true)
                        ),
                    ]
                ),
            ]
        )
        XCTAssertEqual(snapshot.rows.count, 3)
        guard case let .property(width) = snapshot.rows[1] else {
            return XCTFail("Expected width property")
        }
        XCTAssertEqual(width.identifier, "width")
        XCTAssertEqual(width.value.displayText, "144.5 px")
    }
}
