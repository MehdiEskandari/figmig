import Foundation

struct NativeEditorFrameStatus {
    let logicalNodeCount: Int
    let visibleItemCount: Int
    let textGlyphCount: Int
    let imageInstanceCount: Int
    let imageTextureCount: Int
    let vectorTriangleCount: Int
    let paintRunCount: Int
    let selectedID: UInt64?
    let revision: UInt64
    let cullNanoseconds: UInt64
    let cpuEncodeNanoseconds: UInt64
    let retainedBytes: Int
}

final class NativeEditorScene {
    let core: NativeDocumentCore
    let renderer: MetalSceneRenderer
    private(set) var camera: NativeCamera
    private(set) var documentBounds = NativeBounds(minX: 0, minY: 0, maxX: 1, maxY: 1)
    private var preparedBounds: NativeBounds?
    private var preparedScale: Float?
    private var needsScenePreparation = true
    private var hasFitInitialDocument = false
    private let textPreparationQueue = DispatchQueue(
        label: "io.figmig.macos.text-preparation",
        qos: .userInitiated
    )
    private var textPreparationGeneration: UInt64 = 0
    private let vectorPreparationQueue = DispatchQueue(
        label: "io.figmig.macos.vector-preparation",
        qos: .userInitiated
    )
    private var vectorPreparationGeneration: UInt64 = 0
    private let imagePreparationQueue = DispatchQueue(
        label: "io.figmig.macos.image-preparation",
        qos: .userInitiated
    )
    private var imagePreparationGeneration: UInt64 = 0
    private(set) var lastCullNanoseconds: UInt64 = 0
    private(set) var selectedID: UInt64?

    init(core: NativeDocumentCore, renderer: MetalSceneRenderer) {
        self.core = core
        self.renderer = renderer
        camera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 1,
            viewportHeight: 1,
            scale: 1,
            overscanPoints: 384
        )
    }

    func prepareTextResources(
        completion: @escaping (Result<Void, Error>) -> Void
    ) throws {
        let snapshot = try core.textLayoutSnapshot()
        textPreparationGeneration &+= 1
        let generation = textPreparationGeneration
        textPreparationQueue.async { [weak self] in
            let result = Result {
                try NativeMetalTextSceneBuilder().build(
                    inputs: snapshot.inputs,
                    revision: snapshot.revision,
                    topologyRevision: snapshot.topologyRevision
                )
            }
            DispatchQueue.main.async { [weak self] in
                guard let self, generation == self.textPreparationGeneration else { return }
                switch result {
                case let .success(textScene):
                    let statistics = self.core.statistics
                    guard textScene.revision == statistics.revision,
                          textScene.topologyRevision == statistics.topologyRevision else {
                        completion(.failure(NativeDocumentCoreError.invalidTextLayoutBatch(
                            "discarded stale revision \(textScene.revision)/\(textScene.topologyRevision)"
                        )))
                        return
                    }
                    do {
                        try self.renderer.updateTextScene(textScene)
                        completion(.success(()))
                    } catch {
                        completion(.failure(error))
                    }
                case let .failure(error):
                    completion(.failure(error))
                }
            }
        }
    }

    func prepareVectorResources(
        tolerance: Float = 0.1,
        completion: @escaping (Result<Void, Error>) -> Void
    ) throws {
        let job = try core.makeVectorMeshJob(tolerance: tolerance)
        vectorPreparationGeneration &+= 1
        let generation = vectorPreparationGeneration
        vectorPreparationQueue.async { [weak self] in
            let result = Result { try job.tessellate() }
            DispatchQueue.main.async { [weak self] in
                guard let self, generation == self.vectorPreparationGeneration else { return }
                switch result {
                case let .success(mesh):
                    let statistics = self.core.statistics
                    guard mesh.revision == statistics.revision,
                          mesh.topologyRevision == statistics.topologyRevision else {
                        completion(.failure(NativeDocumentCoreError.invalidVectorMesh(
                            "discarded stale revision \(mesh.revision)/\(mesh.topologyRevision)"
                        )))
                        return
                    }
                    do {
                        try self.renderer.updateVectorScene(mesh)
                        completion(.success(()))
                    } catch {
                        completion(.failure(error))
                    }
                case let .failure(error):
                    completion(.failure(error))
                }
            }
        }
    }

    func prepareImageResources(
        completion: @escaping (Result<Void, Error>) -> Void
    ) throws {
        let snapshot = try core.imageLayoutSnapshot()
        imagePreparationGeneration &+= 1
        let generation = imagePreparationGeneration
        imagePreparationQueue.async { [weak self] in
            let result = Result {
                try NativeMetalImageSceneBuilder().build(
                    inputs: snapshot.inputs,
                    revision: snapshot.revision,
                    topologyRevision: snapshot.topologyRevision
                )
            }
            DispatchQueue.main.async { [weak self] in
                guard let self, generation == self.imagePreparationGeneration else { return }
                switch result {
                case let .success(imageScene):
                    let statistics = self.core.statistics
                    guard imageScene.revision == statistics.revision,
                          imageScene.topologyRevision == statistics.topologyRevision else {
                        completion(.failure(NativeDocumentCoreError.invalidImageLayoutBatch(
                            "discarded stale revision \(imageScene.revision)/\(imageScene.topologyRevision)"
                        )))
                        return
                    }
                    do {
                        try self.renderer.updateImageScene(imageScene)
                        completion(.success(()))
                    } catch {
                        completion(.failure(error))
                    }
                case let .failure(error):
                    completion(.failure(error))
                }
            }
        }
    }

    func resizeViewport(width: Float, height: Float) {
        camera.viewportWidth = max(width, 1)
        camera.viewportHeight = max(height, 1)
        if !hasFitInitialDocument {
            primeDocumentBoundsAndFit()
        }
        if let preparedBounds,
           let preparedScale,
           camera.canReuseVisibility(
               preparedBounds: preparedBounds,
               preparedScale: preparedScale
           ) {
            return
        }
        needsScenePreparation = true
    }

    func fitDocument() {
        let availableWidth = max(camera.viewportWidth - 80, 1)
        let availableHeight = max(camera.viewportHeight - 80, 1)
        let scaleX = availableWidth / max(documentBounds.width, 1)
        let scaleY = availableHeight / max(documentBounds.height, 1)
        camera.scale = min(max(min(scaleX, scaleY), 0.001), 16)
        let visibleWidth = camera.viewportWidth / camera.scale
        let visibleHeight = camera.viewportHeight / camera.scale
        camera.originX = documentBounds.minX - max(0, visibleWidth - documentBounds.width) * 0.5
        camera.originY = documentBounds.minY - max(0, visibleHeight - documentBounds.height) * 0.5
        needsScenePreparation = true
        hasFitInitialDocument = true
    }

    func pan(screenDeltaX: Float, screenDeltaY: Float) {
        let safeScale = max(camera.scale, 0.000_001)
        camera.originX -= screenDeltaX / safeScale
        camera.originY -= screenDeltaY / safeScale
        invalidateVisibilityIfNeeded()
    }

    func zoom(multiplier: Float, aroundScreenX screenX: Float, screenY: Float) {
        let oldScale = max(camera.scale, 0.000_001)
        let worldX = camera.originX + screenX / oldScale
        let worldY = camera.originY + screenY / oldScale
        camera.scale = min(max(oldScale * multiplier, 0.000_1), 256)
        camera.originX = worldX - screenX / camera.scale
        camera.originY = worldY - screenY / camera.scale
        invalidateVisibilityIfNeeded()
    }

    @discardableResult
    func select(screenX: Float, screenY: Float) -> UInt64? {
        let worldX = camera.originX + screenX / max(camera.scale, 0.000_001)
        let worldY = camera.originY + screenY / max(camera.scale, 0.000_001)
        let id = core.hitTest(worldX: worldX, worldY: worldY)
        if core.select(id: id) {
            selectedID = id
            needsScenePreparation = true
        }
        return id
    }

    func prepareSceneIfNeeded() {
        guard needsScenePreparation else { return }
        let started = DispatchTime.now().uptimeNanoseconds
        core.withFramePacket(camera: camera) { packet in
            documentBounds = packet.documentBounds
            renderer.updateScene(packet)
        }
        lastCullNanoseconds = DispatchTime.now().uptimeNanoseconds - started
        preparedBounds = camera.preparedWorldBounds
        preparedScale = camera.scale
        needsScenePreparation = false
    }

    func status(cpuEncodeNanoseconds: UInt64) -> NativeEditorFrameStatus {
        NativeEditorFrameStatus(
            logicalNodeCount: core.statistics.logicalNodeCount,
            visibleItemCount: renderer.retainedItemCount,
            textGlyphCount: renderer.retainedGlyphCount,
            imageInstanceCount: renderer.retainedImageInstanceCount,
            imageTextureCount: renderer.retainedImageTextureCount,
            vectorTriangleCount: renderer.retainedVectorTriangleCount,
            paintRunCount: renderer.retainedPaintRunCount,
            selectedID: selectedID,
            revision: renderer.retainedRevision,
            cullNanoseconds: lastCullNanoseconds,
            cpuEncodeNanoseconds: cpuEncodeNanoseconds,
            retainedBytes: renderer.retainedBytes
        )
    }

    private func primeDocumentBoundsAndFit() {
        core.withFramePacket(camera: camera) { packet in
            documentBounds = packet.documentBounds
        }
        fitDocument()
    }

    private func invalidateVisibilityIfNeeded() {
        guard let preparedBounds, let preparedScale else {
            needsScenePreparation = true
            return
        }
        if !camera.canReuseVisibility(
            preparedBounds: preparedBounds,
            preparedScale: preparedScale
        ) {
            needsScenePreparation = true
        }
    }
}
