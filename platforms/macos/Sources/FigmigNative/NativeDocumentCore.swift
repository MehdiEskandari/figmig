import CFigmigCore
import Foundation

struct NativeCamera: Equatable {
    var originX: Float
    var originY: Float
    var viewportWidth: Float
    var viewportHeight: Float
    var scale: Float
    var overscanPoints: Float

    var ffiValue: FigmigCamera {
        FigmigCamera(
            origin_x: originX,
            origin_y: originY,
            viewport_width: viewportWidth,
            viewport_height: viewportHeight,
            scale: scale,
            overscan_points: overscanPoints
        )
    }

    var visibleWorldBounds: NativeBounds {
        let safeScale = max(scale, 0.000_001)
        return NativeBounds(
            minX: originX,
            minY: originY,
            maxX: originX + viewportWidth / safeScale,
            maxY: originY + viewportHeight / safeScale
        )
    }

    var preparedWorldBounds: NativeBounds {
        let safeScale = max(scale, 0.000_001)
        let margin = max(overscanPoints, 0) / safeScale
        let visible = visibleWorldBounds
        return NativeBounds(
            minX: visible.minX - margin,
            minY: visible.minY - margin,
            maxX: visible.maxX + margin,
            maxY: visible.maxY + margin
        )
    }

    func canReuseVisibility(
        preparedBounds: NativeBounds,
        preparedScale: Float,
        maximumScaleRatio: Float = 2
    ) -> Bool {
        let safePreparedScale = max(preparedScale, 0.000_001)
        let ratio = max(scale, 0.000_001) / safePreparedScale
        let safeMaximumRatio = max(maximumScaleRatio, 1)
        return ratio >= 1 / safeMaximumRatio
            && ratio <= safeMaximumRatio
            && preparedBounds.contains(visibleWorldBounds)
    }
}

struct NativeBounds: Equatable {
    var minX: Float
    var minY: Float
    var maxX: Float
    var maxY: Float

    init(minX: Float, minY: Float, maxX: Float, maxY: Float) {
        self.minX = minX
        self.minY = minY
        self.maxX = maxX
        self.maxY = maxY
    }

    init(_ bounds: FigmigBounds) {
        self.init(
            minX: bounds.min_x,
            minY: bounds.min_y,
            maxX: bounds.max_x,
            maxY: bounds.max_y
        )
    }

    var width: Float { max(0, maxX - minX) }
    var height: Float { max(0, maxY - minY) }

    func contains(_ other: NativeBounds) -> Bool {
        minX <= other.minX && minY <= other.minY && maxX >= other.maxX && maxY >= other.maxY
    }
}

struct NativeCoreStatistics: Equatable {
    let logicalNodeCount: Int
    let renderItemCount: Int
    let textLayoutItemCount: Int
    let imageLayoutItemCount: Int
    let paintItemCount: Int
    let pageCount: Int
    let activePageIndex: Int
    let unsupportedVisibleNodeCount: Int
    let renderItemBytes: Int
    let textLayoutItemBytes: Int
    let imageLayoutItemBytes: Int
    let paintItemBytes: Int
    let documentGraphBytes: Int
    let spatialIndexBytes: Int
    let scratchCapacityBytes: Int
    let spatialRefitLeafEvents: Int
    let spatialRebuildRecommended: Bool
    let revision: UInt64
    let topologyRevision: UInt64
}

struct NativeAffineTransform: Equatable, Sendable {
    let m00: Float
    let m01: Float
    let m02: Float
    let m10: Float
    let m11: Float
    let m12: Float

    init(_ value: FigmigAffineTransform) {
        m00 = value.m00
        m01 = value.m01
        m02 = value.m02
        m10 = value.m10
        m11 = value.m11
        m12 = value.m12
    }
}

enum NativeTextVerticalAlignment: UInt8, Sendable, Equatable {
    case top = 0
    case center = 1
    case bottom = 2
}

struct NativeTextLayoutInput: Equatable, Sendable {
    let id: UInt64
    let transform: NativeAffineTransform
    let localWidth: Float
    let localHeight: Float
    let text: String
    let fontFamily: String
    let fontStyle: String
    let rgba8: UInt32
    let fontSize: Float
    let lineHeight: Float?
    let letterSpacing: Float
    let decodedBaselineX: Float?
    let decodedBaselineY: Float?
    let decodedLineWidth: Float?
    let fontWeight: Int
    let horizontalAlignment: NativeTextAlignment
    let verticalAlignment: NativeTextVerticalAlignment
    let autoWidth: Bool
    let autoHeight: Bool

    var coreTextRequest: NativeTextLayoutRequest {
        let decodedLineOriginX: CGFloat? = {
            guard let baselineX = decodedBaselineX,
                  let lineWidth = decodedLineWidth,
                  baselineX.isFinite,
                  lineWidth.isFinite,
                  lineWidth >= 0,
                  baselineX >= -0.5,
                  autoWidth || baselineX + lineWidth <= localWidth + 0.5 else {
                return nil
            }
            return CGFloat(baselineX)
        }()
        return NativeTextLayoutRequest(
            text: text,
            fontFamily: fontFamily,
            fontStyle: fontStyle.isEmpty ? nil : fontStyle,
            fontWeight: fontWeight,
            fontSize: CGFloat(fontSize),
            letterSpacing: CGFloat(letterSpacing),
            lineHeight: lineHeight.map(CGFloat.init),
            maximumWidth: autoWidth ? nil : CGFloat(localWidth),
            alignment: horizontalAlignment,
            decodedFirstLineOriginX: decodedLineOriginX,
            decodedFirstBaseline: decodedBaselineY.map(CGFloat.init)
        )
    }
}

struct NativeTextLayoutSnapshot: Sendable {
    let inputs: [NativeTextLayoutInput]
    let revision: UInt64
    let topologyRevision: UInt64
}

enum NativeImageScaleMode: UInt16, Sendable, Equatable {
    case fill = 0
    case stretch = 1
}

struct NativeImageLayoutInput: Sendable, Equatable {
    let id: UInt64
    let transform: NativeAffineTransform
    let localWidth: Float
    let localHeight: Float
    let assetRef: String
    let assetURL: URL
    let paintTransform: NativeAffineTransform
    let opacity: Float
    let cornerRadius: Float
    let originalWidth: Int
    let originalHeight: Int
    let scaleMode: NativeImageScaleMode
    let flags: UInt16
}

struct NativeImageLayoutSnapshot: Sendable {
    let inputs: [NativeImageLayoutInput]
    let revision: UInt64
    let topologyRevision: UInt64
}

struct NativeSceneUpdateFields: OptionSet, Sendable {
    let rawValue: UInt32

    static let geometry = NativeSceneUpdateFields(rawValue: 1 << 0)
    static let appearance = NativeSceneUpdateFields(rawValue: 1 << 1)
}

struct NativeSceneItemUpdate: Equatable, Sendable {
    let id: UInt64
    let fields: NativeSceneUpdateFields
    var x: Float = 0
    var y: Float = 0
    var width: Float = 0
    var height: Float = 0
    var rgba8: UInt32 = 0
    var cornerRadius: Float = 0

    var ffiValue: FigmigSceneItemUpdate {
        FigmigSceneItemUpdate(
            id: id,
            field_mask: fields.rawValue,
            rgba8: rgba8,
            x: x,
            y: y,
            width: width,
            height: height,
            corner_radius: cornerRadius,
            reserved: 0
        )
    }
}

struct NativeDirtyRange: Equatable, Sendable {
    let firstItem: Int
    let itemCount: Int

    init(_ range: FigmigDirtyRange) {
        firstItem = Int(range.first_item)
        itemCount = Int(range.item_count)
    }
}

struct NativePrimitiveRange: Equatable, Sendable {
    let first: Int
    let count: Int

    init(first: Int, count: Int) {
        self.first = first
        self.count = count
    }

    init(_ range: FigmigPrimitiveRange) {
        first = Int(range.first)
        count = Int(range.count)
    }
}

enum NativeDocumentCoreError: LocalizedError {
    case manifestReadFailed(URL, Error)
    case manifestRejected(String)
    case invalidTextLayoutBatch(String)
    case invalidImageLayoutBatch(String)
    case vectorJobCreationFailed
    case invalidVectorMesh(String)

    var errorDescription: String? {
        switch self {
        case let .manifestReadFailed(url, error):
            return "Could not map Figmig manifest at \(url.path): \(error.localizedDescription)"
        case let .manifestRejected(message):
            return "Figmig native document load failed: \(message)"
        case let .invalidTextLayoutBatch(message):
            return "Figmig native text-layout batch is invalid: \(message)"
        case let .invalidImageLayoutBatch(message):
            return "Figmig native image-layout batch is invalid: \(message)"
        case .vectorJobCreationFailed:
            return "Figmig native core could not snapshot a vector tessellation job."
        case let .invalidVectorMesh(message):
            return "Figmig native vector mesh is invalid: \(message)"
        }
    }
}

struct NativeVectorMesh {
    let vertices: [FigmigVectorVertex]
    let ranges: [NativePrimitiveRange]
    let sourcePathCount: Int
    let failedPathCount: Int
    let tolerance: Float
    let revision: UInt64
    let topologyRevision: UInt64
}

final class NativeVectorMeshJob: @unchecked Sendable {
    private let handle: UnsafeMutableRawPointer

    init(handle: UnsafeMutableRawPointer) {
        self.handle = handle
    }

    deinit {
        figmig_vector_job_destroy(handle)
    }

    func tessellate() throws -> NativeVectorMesh {
        guard figmig_vector_job_tessellate(handle) else {
            throw NativeDocumentCoreError.invalidVectorMesh("worker tessellation failed")
        }
        var batch = FigmigVectorMeshBatch(
            vertices: nil,
            ranges: nil,
            vertex_count: 0,
            range_count: 0,
            source_path_count: 0,
            failed_path_count: 0,
            tolerance: 0,
            _padding: 0,
            revision: 0,
            topology_revision: 0
        )
        guard figmig_vector_job_get_batch(handle, &batch), batch.vertex_count.isMultiple(of: 3) else {
            throw NativeDocumentCoreError.invalidVectorMesh(
                "triangle vertex count is unavailable or not divisible by three"
            )
        }
        let vertices = Array(UnsafeBufferPointer(
            start: batch.vertices,
            count: batch.vertex_count
        ))
        let ranges = UnsafeBufferPointer(start: batch.ranges, count: batch.range_count)
            .map(NativePrimitiveRange.init)
        guard ranges.allSatisfy({ range in
            range.first >= 0
                && range.count >= 0
                && range.count.isMultiple(of: 3)
                && range.first <= vertices.count
                && range.count <= vertices.count - range.first
        }) else {
            throw NativeDocumentCoreError.invalidVectorMesh("node triangle range is out of bounds")
        }
        return NativeVectorMesh(
            vertices: vertices,
            ranges: ranges,
            sourcePathCount: batch.source_path_count,
            failedPathCount: batch.failed_path_count,
            tolerance: batch.tolerance,
            revision: batch.revision,
            topologyRevision: batch.topology_revision
        )
    }
}

struct NativeFramePacket {
    let allItems: UnsafeBufferPointer<FigmigRenderItem>
    let visibleIndices: UnsafeBufferPointer<UInt32>
    let allPaintItems: UnsafeBufferPointer<FigmigPaintItem>
    let visiblePaintIndices: UnsafeBufferPointer<UInt32>
    let selectedItem: UnsafePointer<FigmigRenderItem>?
    let dirtyRanges: [NativeDirtyRange]
    let totalNodeCount: Int
    let revision: UInt64
    let deltaBaseRevision: UInt64
    let topologyRevision: UInt64
    let documentBounds: NativeBounds

    var visibleCount: Int { visibleIndices.count }
    var visiblePaintCount: Int { visiblePaintIndices.count }

    var firstVisibleItem: FigmigRenderItem? {
        guard let index = visibleIndices.first else { return nil }
        return allItems[Int(index)]
    }
}

final class NativeDocumentCore {
    private let handle: UnsafeMutableRawPointer
    private let manifestDirectoryURL: URL?

    private init(handle: UnsafeMutableRawPointer, manifestDirectoryURL: URL? = nil) {
        self.handle = handle
        self.manifestDirectoryURL = manifestDirectoryURL
        precondition(
            figmig_core_render_item_size() == MemoryLayout<FigmigRenderItem>.stride,
            "Rust/C render item ABI mismatch"
        )
        precondition(
            figmig_core_paint_item_size() == MemoryLayout<FigmigPaintItem>.stride,
            "Rust/C paint item ABI mismatch"
        )
        precondition(
            figmig_core_scene_item_update_size() == MemoryLayout<FigmigSceneItemUpdate>.stride,
            "Rust/C scene item update ABI mismatch"
        )
        precondition(
            figmig_core_text_layout_item_size() == MemoryLayout<FigmigTextLayoutItem>.stride,
            "Rust/C text layout item ABI mismatch"
        )
        precondition(
            figmig_core_image_layout_item_size() == MemoryLayout<FigmigImageLayoutItem>.stride,
            "Rust/C image layout item ABI mismatch"
        )
        precondition(
            figmig_core_vector_vertex_size() == MemoryLayout<FigmigVectorVertex>.stride,
            "Rust/C vector vertex ABI mismatch"
        )
        precondition(
            figmig_core_primitive_range_size() == MemoryLayout<FigmigPrimitiveRange>.stride,
            "Rust/C primitive range ABI mismatch"
        )
    }

    convenience init(syntheticNodeCount: Int, seed: UInt64) {
        precondition(syntheticNodeCount >= 0)
        guard let handle = figmig_core_create_synthetic(syntheticNodeCount, seed) else {
            fatalError("Rust Figmig core allocation failed")
        }
        self.init(handle: handle, manifestDirectoryURL: nil)
    }

    convenience init(manifestURL: URL) throws {
        let data: Data
        do {
            data = try Data(contentsOf: manifestURL, options: [.mappedIfSafe, .uncached])
        } catch {
            throw NativeDocumentCoreError.manifestReadFailed(manifestURL, error)
        }
        try self.init(
            manifestData: data,
            manifestDirectoryURL: manifestURL.deletingLastPathComponent()
        )
    }

    convenience init(manifestData: Data) throws {
        try self.init(manifestData: manifestData, manifestDirectoryURL: nil)
    }

    private convenience init(manifestData: Data, manifestDirectoryURL: URL?) throws {
        var errorBuffer = [CChar](repeating: 0, count: 2_048)
        let handle = errorBuffer.withUnsafeMutableBufferPointer { errorPointer in
            manifestData.withUnsafeBytes { bytes in
                figmig_core_create_from_manifest_json(
                    bytes.bindMemory(to: UInt8.self).baseAddress,
                    bytes.count,
                    errorPointer.baseAddress,
                    errorPointer.count
                )
            }
        }
        guard let handle else {
            let message = errorBuffer.withUnsafeBufferPointer { pointer in
                guard let baseAddress = pointer.baseAddress else { return "unknown manifest error" }
                return String(cString: baseAddress)
            }
            throw NativeDocumentCoreError.manifestRejected(message)
        }
        self.init(handle: handle, manifestDirectoryURL: manifestDirectoryURL)
    }

    deinit {
        figmig_core_destroy(handle)
    }

    func withFramePacket<T>(camera: NativeCamera, _ body: (NativeFramePacket) throws -> T) rethrows -> T {
        var packet = FigmigFramePacket(
            all_items: nil,
            visible_indices: nil,
            all_paint_items: nil,
            visible_paint_indices: nil,
            selected_item: nil,
            dirty_ranges: nil,
            visible_count: 0,
            total_node_count: 0,
            visible_paint_count: 0,
            total_paint_item_count: 0,
            dirty_range_count: 0,
            revision: 0,
            delta_base_revision: 0,
            topology_revision: 0,
            document_bounds: FigmigBounds(min_x: 0, min_y: 0, max_x: 0, max_y: 0)
        )
        precondition(figmig_core_prepare_frame(handle, camera.ffiValue, &packet))
        let allItems = UnsafeBufferPointer(start: packet.all_items, count: packet.total_node_count)
        let visibleIndices = UnsafeBufferPointer(
            start: packet.visible_indices,
            count: packet.visible_count
        )
        let allPaintItems = UnsafeBufferPointer(
            start: packet.all_paint_items,
            count: packet.total_paint_item_count
        )
        let visiblePaintIndices = UnsafeBufferPointer(
            start: packet.visible_paint_indices,
            count: packet.visible_paint_count
        )
        let dirtyRanges = UnsafeBufferPointer(
            start: packet.dirty_ranges,
            count: packet.dirty_range_count
        ).map(NativeDirtyRange.init)
        return try body(NativeFramePacket(
            allItems: allItems,
            visibleIndices: visibleIndices,
            allPaintItems: allPaintItems,
            visiblePaintIndices: visiblePaintIndices,
            selectedItem: packet.selected_item,
            dirtyRanges: dirtyRanges,
            totalNodeCount: packet.total_node_count,
            revision: packet.revision,
            deltaBaseRevision: packet.delta_base_revision,
            topologyRevision: packet.topology_revision,
            documentBounds: NativeBounds(packet.document_bounds)
        ))
    }

    func hitTest(worldX: Float, worldY: Float) -> UInt64? {
        let id = figmig_core_hit_test(handle, worldX, worldY)
        return id == 0 ? nil : id
    }

    @discardableResult
    func select(id: UInt64?) -> Bool {
        figmig_core_set_selected(handle, id ?? 0)
    }

    @discardableResult
    func applySceneUpdates(_ updates: [NativeSceneItemUpdate]) -> Bool {
        let ffiUpdates = updates.map(\.ffiValue)
        return ffiUpdates.withUnsafeBufferPointer { buffer in
            figmig_core_apply_scene_updates(handle, buffer.baseAddress, buffer.count)
        }
    }

    @discardableResult
    func runIdleMaintenance() -> Bool {
        figmig_core_run_idle_maintenance(handle)
    }

    func textLayoutSnapshot() throws -> NativeTextLayoutSnapshot {
        var batch = FigmigTextLayoutBatch(
            items: nil,
            item_count: 0,
            string_bytes: nil,
            string_byte_count: 0,
            revision: 0,
            topology_revision: 0
        )
        guard figmig_core_get_text_layout_batch(handle, &batch) else {
            throw NativeDocumentCoreError.invalidTextLayoutBatch("core rejected the batch request")
        }
        let items = UnsafeBufferPointer(start: batch.items, count: batch.item_count)
        let strings = UnsafeBufferPointer(
            start: batch.string_bytes,
            count: batch.string_byte_count
        )

        func string(offset: UInt32, length: UInt32, label: String) throws -> String {
            let start = Int(offset)
            let count = Int(length)
            guard start >= 0,
                  count >= 0,
                  start <= strings.count,
                  count <= strings.count - start else {
                throw NativeDocumentCoreError.invalidTextLayoutBatch(
                    "\(label) span \(start)..<\(start + count) exceeds \(strings.count) UTF-8 bytes"
                )
            }
            let bytes = UnsafeBufferPointer(
                rebasing: strings[start..<(start + count)]
            )
            guard let value = String(bytes: bytes, encoding: .utf8) else {
                throw NativeDocumentCoreError.invalidTextLayoutBatch("\(label) is not valid UTF-8")
            }
            return value
        }

        let inputs = try items.map { item in
            let flags = item.flags
            let horizontalAlignment: NativeTextAlignment = switch item.horizontal_alignment {
            case 1: .center
            case 2: .trailing
            default: .leading
            }
            let verticalAlignment = NativeTextVerticalAlignment(
                rawValue: item.vertical_alignment
            ) ?? .top
            return NativeTextLayoutInput(
                id: item.id,
                transform: NativeAffineTransform(item.transform),
                localWidth: item.local_width,
                localHeight: item.local_height,
                text: try string(
                    offset: item.text_offset,
                    length: item.text_length,
                    label: "text"
                ),
                fontFamily: try string(
                    offset: item.font_family_offset,
                    length: item.font_family_length,
                    label: "font family"
                ),
                fontStyle: try string(
                    offset: item.font_style_offset,
                    length: item.font_style_length,
                    label: "font style"
                ),
                rgba8: item.rgba8,
                fontSize: item.font_size,
                lineHeight: item.line_height > 0 ? item.line_height : nil,
                letterSpacing: item.letter_spacing,
                decodedBaselineX: flags & (1 << 2) != 0 ? item.decoded_baseline_x : nil,
                decodedBaselineY: flags & (1 << 3) != 0 ? item.decoded_baseline_y : nil,
                decodedLineWidth: flags & (1 << 4) != 0 ? item.decoded_line_width : nil,
                fontWeight: Int(item.font_weight),
                horizontalAlignment: horizontalAlignment,
                verticalAlignment: verticalAlignment,
                autoWidth: flags & (1 << 0) != 0,
                autoHeight: flags & (1 << 1) != 0
            )
        }
        return NativeTextLayoutSnapshot(
            inputs: inputs,
            revision: batch.revision,
            topologyRevision: batch.topology_revision
        )
    }

    func textLayoutInputs() throws -> [NativeTextLayoutInput] {
        try textLayoutSnapshot().inputs
    }

    func imageLayoutSnapshot() throws -> NativeImageLayoutSnapshot {
        var batch = FigmigImageLayoutBatch(
            items: nil,
            item_count: 0,
            string_bytes: nil,
            string_byte_count: 0,
            revision: 0,
            topology_revision: 0
        )
        guard figmig_core_get_image_layout_batch(handle, &batch) else {
            throw NativeDocumentCoreError.invalidImageLayoutBatch(
                "core rejected the batch request"
            )
        }
        let items = UnsafeBufferPointer(start: batch.items, count: batch.item_count)
        let strings = UnsafeBufferPointer(
            start: batch.string_bytes,
            count: batch.string_byte_count
        )

        func string(offset: UInt32, length: UInt32, label: String) throws -> String {
            let start = Int(offset)
            let count = Int(length)
            guard start >= 0,
                  count >= 0,
                  start <= strings.count,
                  count <= strings.count - start else {
                throw NativeDocumentCoreError.invalidImageLayoutBatch(
                    "\(label) span \(start)..<\(start + count) exceeds \(strings.count) UTF-8 bytes"
                )
            }
            let bytes = UnsafeBufferPointer(rebasing: strings[start..<(start + count)])
            guard let value = String(bytes: bytes, encoding: .utf8) else {
                throw NativeDocumentCoreError.invalidImageLayoutBatch(
                    "\(label) is not valid UTF-8"
                )
            }
            return value
        }

        let inputs = try items.map { item in
            let assetRef = try string(
                offset: item.asset_ref_offset,
                length: item.asset_ref_length,
                label: "image asset reference"
            )
            let assetURLString = try string(
                offset: item.asset_url_offset,
                length: item.asset_url_length,
                label: "image asset URL"
            )
            let assetURL = try resolveImageAssetURL(
                assetRef: assetRef,
                mappedURL: assetURLString
            )
            guard let scaleMode = NativeImageScaleMode(rawValue: item.scale_mode) else {
                throw NativeDocumentCoreError.invalidImageLayoutBatch(
                    "image \(assetRef) has unsupported scale mode \(item.scale_mode)"
                )
            }
            return NativeImageLayoutInput(
                id: item.id,
                transform: NativeAffineTransform(item.transform),
                localWidth: item.local_width,
                localHeight: item.local_height,
                assetRef: assetRef,
                assetURL: assetURL,
                paintTransform: NativeAffineTransform(item.paint_transform),
                opacity: item.opacity,
                cornerRadius: item.corner_radius,
                originalWidth: Int(item.original_width),
                originalHeight: Int(item.original_height),
                scaleMode: scaleMode,
                flags: item.flags
            )
        }
        return NativeImageLayoutSnapshot(
            inputs: inputs,
            revision: batch.revision,
            topologyRevision: batch.topology_revision
        )
    }

    private func resolveImageAssetURL(assetRef: String, mappedURL: String) throws -> URL {
        if let manifestDirectoryURL {
            let mappedFilename = URL(string: mappedURL)?.lastPathComponent ?? ""
            let filename = mappedFilename.isEmpty ? assetRef : mappedFilename
            let localURL = manifestDirectoryURL
                .appendingPathComponent("assets/images", isDirectory: true)
                .appendingPathComponent(filename, isDirectory: false)
            if FileManager.default.fileExists(atPath: localURL.path) {
                return localURL
            }
        }
        if mappedURL.hasPrefix("/") {
            return URL(fileURLWithPath: mappedURL)
        }
        if let url = URL(string: mappedURL), url.scheme != nil {
            return url
        }
        throw NativeDocumentCoreError.invalidImageLayoutBatch(
            "image \(assetRef) has no resolvable asset URL"
        )
    }

    func makeVectorMeshJob(tolerance: Float) throws -> NativeVectorMeshJob {
        guard let job = figmig_core_create_vector_job(handle, tolerance) else {
            throw NativeDocumentCoreError.vectorJobCreationFailed
        }
        return NativeVectorMeshJob(handle: job)
    }

    @discardableResult
    func activatePage(at index: Int) -> Bool {
        guard index >= 0 else { return false }
        return figmig_core_set_active_page(handle, index)
    }

    var statistics: NativeCoreStatistics {
        var stats = FigmigCoreStats(
            logical_node_count: 0,
            render_item_count: 0,
            text_layout_item_count: 0,
            image_layout_item_count: 0,
            paint_item_count: 0,
            page_count: 0,
            active_page_index: 0,
            unsupported_visible_node_count: 0,
            render_item_bytes: 0,
            text_layout_item_bytes: 0,
            image_layout_item_bytes: 0,
            paint_item_bytes: 0,
            document_graph_bytes: 0,
            spatial_index_bytes: 0,
            scratch_capacity_bytes: 0,
            spatial_refit_leaf_events: 0,
            spatial_rebuild_recommended: 0,
            _padding: 0,
            revision: 0,
            topology_revision: 0
        )
        precondition(figmig_core_get_stats(handle, &stats))
        return NativeCoreStatistics(
            logicalNodeCount: stats.logical_node_count,
            renderItemCount: stats.render_item_count,
            textLayoutItemCount: stats.text_layout_item_count,
            imageLayoutItemCount: stats.image_layout_item_count,
            paintItemCount: stats.paint_item_count,
            pageCount: stats.page_count,
            activePageIndex: stats.active_page_index,
            unsupportedVisibleNodeCount: stats.unsupported_visible_node_count,
            renderItemBytes: stats.render_item_bytes,
            textLayoutItemBytes: stats.text_layout_item_bytes,
            imageLayoutItemBytes: stats.image_layout_item_bytes,
            paintItemBytes: stats.paint_item_bytes,
            documentGraphBytes: stats.document_graph_bytes,
            spatialIndexBytes: stats.spatial_index_bytes,
            scratchCapacityBytes: stats.scratch_capacity_bytes,
            spatialRefitLeafEvents: stats.spatial_refit_leaf_events,
            spatialRebuildRecommended: stats.spatial_rebuild_recommended != 0,
            revision: stats.revision,
            topologyRevision: stats.topology_revision
        )
    }
}
