import Foundation

/// Stable document-owned identity used by native panel snapshots. It deliberately
/// carries no AppKit state, so a million-node document does not imply a million
/// `NSView` or controller allocations.
public struct NativeLayerIdentifier: Hashable, Comparable, Sendable {
    public let rawValue: UInt64

    public init(_ rawValue: UInt64) {
        self.rawValue = rawValue
    }

    public static func < (lhs: NativeLayerIdentifier, rhs: NativeLayerIdentifier) -> Bool {
        lhs.rawValue < rhs.rawValue
    }
}

public enum NativeLayerKind: String, Hashable, Sendable {
    case page
    case frame
    case group
    case component
    case instance
    case text
    case vector
    case image
    case boolean
    case section
    case unknown
}

/// Immutable, render-independent data for one row in the Layers outline.
public struct NativeLayerRowSnapshot: Hashable, Sendable {
    public let identifier: NativeLayerIdentifier
    public let parentIdentifier: NativeLayerIdentifier?
    public let title: String
    public let kind: NativeLayerKind
    public let isVisible: Bool
    public let isLocked: Bool

    public init(
        identifier: NativeLayerIdentifier,
        parentIdentifier: NativeLayerIdentifier? = nil,
        title: String,
        kind: NativeLayerKind = .unknown,
        isVisible: Bool = true,
        isLocked: Bool = false
    ) {
        self.identifier = identifier
        self.parentIdentifier = parentIdentifier
        self.title = title
        self.kind = kind
        self.isVisible = isVisible
        self.isLocked = isLocked
    }
}

/// A snapshot source can be backed directly by the Rust document graph, a compact
/// FFI bridge, or a materialized value snapshot. The outline controller asks it
/// only for rows AppKit requests; it never creates one native object per node.
public protocol NativeLayerOutlineSnapshotProviding: AnyObject {
    var layerSnapshotGeneration: UInt64 { get }
    var rootLayerIdentifiers: [NativeLayerIdentifier] { get }
    var allLayerIdentifiersInDisplayOrder: [NativeLayerIdentifier] { get }

    func layerRow(for identifier: NativeLayerIdentifier) -> NativeLayerRowSnapshot?
    func childLayerIdentifiers(of identifier: NativeLayerIdentifier?) -> [NativeLayerIdentifier]
}

/// Value-backed provider useful for detached document snapshots and tests.
public final class NativeLayerOutlineSnapshot: NativeLayerOutlineSnapshotProviding {
    public let layerSnapshotGeneration: UInt64
    public let rootLayerIdentifiers: [NativeLayerIdentifier]
    public let allLayerIdentifiersInDisplayOrder: [NativeLayerIdentifier]

    private let rowsByIdentifier: [NativeLayerIdentifier: NativeLayerRowSnapshot]
    private let childrenByParent: [NativeLayerIdentifier?: [NativeLayerIdentifier]]

    public init(
        generation: UInt64,
        rootLayerIdentifiers: [NativeLayerIdentifier],
        rows: [NativeLayerRowSnapshot],
        childrenByParent: [NativeLayerIdentifier?: [NativeLayerIdentifier]]? = nil
    ) {
        layerSnapshotGeneration = generation
        self.rootLayerIdentifiers = rootLayerIdentifiers
        rowsByIdentifier = Dictionary(uniqueKeysWithValues: rows.map { ($0.identifier, $0) })
        allLayerIdentifiersInDisplayOrder = rows.map(\.identifier)

        if let childrenByParent {
            self.childrenByParent = childrenByParent
        } else {
            var indexedChildren: [NativeLayerIdentifier?: [NativeLayerIdentifier]] = [:]
            for row in rows {
                indexedChildren[row.parentIdentifier, default: []].append(row.identifier)
            }
            self.childrenByParent = indexedChildren
        }
    }

    public func layerRow(for identifier: NativeLayerIdentifier) -> NativeLayerRowSnapshot? {
        rowsByIdentifier[identifier]
    }

    public func childLayerIdentifiers(of identifier: NativeLayerIdentifier?) -> [NativeLayerIdentifier] {
        childrenByParent[identifier] ?? []
    }
}

/// A compact filter projection. It retains only identifiers; the original source
/// remains the authority for labels and child relationships.
public struct NativeLayerOutlineProjection: Sendable {
    public let sourceGeneration: UInt64
    public let normalizedQuery: String
    public let rootIdentifiers: [NativeLayerIdentifier]

    private let includedIdentifiers: Set<NativeLayerIdentifier>?

    public init(provider: any NativeLayerOutlineSnapshotProviding, query: String) {
        sourceGeneration = provider.layerSnapshotGeneration
        normalizedQuery = query.trimmingCharacters(in: .whitespacesAndNewlines)

        guard !normalizedQuery.isEmpty else {
            includedIdentifiers = nil
            rootIdentifiers = provider.rootLayerIdentifiers
            return
        }

        var included = Set<NativeLayerIdentifier>()
        for identifier in provider.allLayerIdentifiersInDisplayOrder {
            guard let row = provider.layerRow(for: identifier),
                  row.title.localizedCaseInsensitiveContains(normalizedQuery)
            else {
                continue
            }

            var currentIdentifier: NativeLayerIdentifier? = identifier
            var visited = Set<NativeLayerIdentifier>()
            while let current = currentIdentifier, visited.insert(current).inserted {
                included.insert(current)
                currentIdentifier = provider.layerRow(for: current)?.parentIdentifier
            }
        }
        includedIdentifiers = included
        rootIdentifiers = provider.rootLayerIdentifiers.filter { included.contains($0) }
    }

    public func contains(_ identifier: NativeLayerIdentifier) -> Bool {
        includedIdentifiers?.contains(identifier) ?? true
    }

    public func childIdentifiers(
        of identifier: NativeLayerIdentifier?,
        provider: any NativeLayerOutlineSnapshotProviding
    ) -> [NativeLayerIdentifier] {
        provider.childLayerIdentifiers(of: identifier).filter(contains)
    }
}

public struct NativeInspectorColor: Hashable, Sendable {
    public let red: Float
    public let green: Float
    public let blue: Float
    public let alpha: Float

    public init(red: Float, green: Float, blue: Float, alpha: Float = 1) {
        self.red = red
        self.green = green
        self.blue = blue
        self.alpha = alpha
    }
}

public enum NativeInspectorPropertyValue: Hashable, Sendable {
    case text(String)
    case number(Double, unit: String?)
    case boolean(Bool)
    case color(NativeInspectorColor)
    case choice(selected: String, options: [String])
    case readOnly(String)

    public var displayText: String {
        switch self {
        case let .text(value), let .readOnly(value):
            return value
        case let .number(value, unit):
            let formatted = value.formatted(.number.precision(.fractionLength(0 ... 4)))
            return unit.map { "\(formatted) \($0)" } ?? formatted
        case let .boolean(value):
            return value ? "On" : "Off"
        case .color:
            return "Color"
        case let .choice(selected, _):
            return selected
        }
    }
}

public struct NativeInspectorPropertyRowSnapshot: Hashable, Sendable {
    public let identifier: String
    public let label: String
    public let value: NativeInspectorPropertyValue
    public let isEditable: Bool

    public init(
        identifier: String,
        label: String,
        value: NativeInspectorPropertyValue,
        isEditable: Bool = true
    ) {
        self.identifier = identifier
        self.label = label
        self.value = value
        self.isEditable = isEditable
    }
}

public struct NativeInspectorSectionSnapshot: Hashable, Sendable {
    public let identifier: String
    public let title: String
    public let properties: [NativeInspectorPropertyRowSnapshot]

    public init(identifier: String, title: String, properties: [NativeInspectorPropertyRowSnapshot]) {
        self.identifier = identifier
        self.title = title
        self.properties = properties
    }
}

public enum NativeInspectorRowSnapshot: Hashable, Sendable {
    case section(identifier: String, title: String)
    case property(NativeInspectorPropertyRowSnapshot)
}

public struct NativeInspectorSnapshot: Hashable, Sendable {
    public let generation: UInt64
    public let rows: [NativeInspectorRowSnapshot]

    public init(generation: UInt64, sections: [NativeInspectorSectionSnapshot]) {
        self.generation = generation
        rows = sections.flatMap { section in
            [.section(identifier: section.identifier, title: section.title)]
                + section.properties.map(NativeInspectorRowSnapshot.property)
        }
    }

    public init(generation: UInt64, rows: [NativeInspectorRowSnapshot]) {
        self.generation = generation
        self.rows = rows
    }
}

public struct NativeInspectorEdit: Hashable, Sendable {
    public let propertyIdentifier: String
    public let value: NativeInspectorPropertyValue

    public init(propertyIdentifier: String, value: NativeInspectorPropertyValue) {
        self.propertyIdentifier = propertyIdentifier
        self.value = value
    }
}
