import Foundation

/// Stable identity for an item in the native assets browser.  The browser never
/// retains a document node or renderer object; callers can resolve this ID in
/// their own domain when an activation or drag intent is received.
public struct NativeAssetID: Hashable, Codable, Sendable, CustomStringConvertible {
    public let rawValue: String

    public init(_ rawValue: String) {
        self.rawValue = rawValue
    }

    public var description: String { rawValue }
}

public enum NativeAssetKind: String, Codable, CaseIterable, Sendable {
    case component
    case componentSet
    case asset

    public var accessibilityDescription: String {
        switch self {
        case .component: "Component"
        case .componentSet: "Component set"
        case .asset: "Asset"
        }
    }
}

public enum NativeAssetArtwork: String, Codable, Sendable {
    case none
    case ios
    case material
    case simple
}

public enum NativeAssetBrowserMode: String, Codable, Sendable {
    case automatic
    case libraries
    case components
}

/// Lightweight, immutable row data.  All values are copied into a snapshot so
/// AppKit can virtualize rows without keeping document/rendering state alive.
public struct NativeAssetDescriptor: Identifiable, Hashable, Codable, Sendable {
    public let id: NativeAssetID
    public let name: String
    public let kind: NativeAssetKind
    public let subtitle: String?
    public let variantCount: Int
    public let artwork: NativeAssetArtwork

    public init(
        id: NativeAssetID,
        name: String,
        kind: NativeAssetKind,
        subtitle: String? = nil,
        variantCount: Int = 0,
        artwork: NativeAssetArtwork = .none
    ) {
        self.id = id
        self.name = name
        self.kind = kind
        self.subtitle = subtitle
        self.variantCount = max(0, variantCount)
        self.artwork = artwork
    }

    public var searchableText: String {
        [name, kind.accessibilityDescription, subtitle].compactMap { $0 }.joined(separator: " ")
    }
}

/// Immutable input boundary for the panel. IDs must be unique within a
/// snapshot; this makes selection restoration and row diffs deterministic.
public struct NativeAssetSnapshot: Equatable, Codable, Sendable {
    public let revision: UInt64
    public let mode: NativeAssetBrowserMode
    public let items: [NativeAssetDescriptor]

    public init(
        revision: UInt64,
        mode: NativeAssetBrowserMode = .automatic,
        items: [NativeAssetDescriptor]
    ) {
        precondition(
            Set(items.map(\.id)).count == items.count,
            "NativeAssetSnapshot items must have unique IDs"
        )
        self.revision = revision
        self.mode = mode
        self.items = items
    }

    public static let empty = NativeAssetSnapshot(revision: 0, items: [])
}

/// Drag notifications intentionally describe intent only. The panel never
/// inserts, moves, or mutates a document as a result of a drag.
public enum NativeAssetDragIntent: Equatable, Sendable {
    case began
    case ended(cancelled: Bool)
}
