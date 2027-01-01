import CFigmigCore
import Foundation
import Metal
import QuartzCore
import simd

enum MetalSceneRendererError: LocalizedError {
    case noMetalDevice
    case commandQueueCreationFailed
    case shaderLibraryMissing
    case shaderFunctionMissing(String)
    case pipelineCreationFailed(Error)
    case textureCreationFailed
    case commandBufferCreationFailed
    case commandBufferExecutionFailed(String)
    case renderEncoderCreationFailed
    case blitEncoderCreationFailed
    case resourceBufferCreationFailed
    case samplerCreationFailed
    case invalidTextAtlas
    case invalidVectorMesh
    case invalidImageScene
    case indirectPaintPreparationFailed

    var errorDescription: String? {
        switch self {
        case .noMetalDevice:
            return "This Mac does not expose a Metal device."
        case .commandQueueCreationFailed:
            return "Metal command queue creation failed."
        case .shaderLibraryMissing:
            return "The Figmig Metal shader library could not be loaded."
        case let .shaderFunctionMissing(name):
            return "The Figmig Metal shader function \(name) is missing."
        case let .pipelineCreationFailed(error):
            return "Metal pipeline creation failed: \(error.localizedDescription)"
        case .textureCreationFailed:
            return "Metal render texture creation failed."
        case .commandBufferCreationFailed:
            return "Metal command buffer creation failed."
        case let .commandBufferExecutionFailed(message):
            return "Metal command buffer execution failed: \(message)"
        case .renderEncoderCreationFailed:
            return "Metal render encoder creation failed."
        case .blitEncoderCreationFailed:
            return "Metal checksum blit encoder creation failed."
        case .resourceBufferCreationFailed:
            return "Metal retained resource buffer creation failed."
        case .samplerCreationFailed:
            return "Metal glyph-atlas sampler creation failed."
        case .invalidTextAtlas:
            return "The prepared text scene contains an invalid glyph atlas."
        case .invalidVectorMesh:
            return "The prepared vector scene is incomplete or invalid."
        case .invalidImageScene:
            return "The prepared image scene is incomplete, invalid, or exceeds one texture table."
        case .indirectPaintPreparationFailed:
            return "The revision-matched Metal indirect paint schedule did not become ready."
        }
    }
}

struct MetalFrameMeasurement {
    let cpuEncodeNanoseconds: UInt64
    let cpuSubmitToCompleteNanoseconds: UInt64
    let gpuNanoseconds: UInt64
}

private struct MetalSceneUniforms {
    var viewportSize: SIMD2<Float>
    var cameraOrigin: SIMD2<Float>
    var cameraScale: Float
    var backingScale: Float
    var padding: SIMD2<Float> = .zero
}

private struct RetainedMetalScene {
    let itemBuffer: MTLBuffer?
    let allItemCount: Int
    let visibleIndexBuffer: MTLBuffer?
    let visibleCount: Int
    let visiblePaintItems: [FigmigPaintItem]
    let selectedItemBuffer: MTLBuffer?
    let hasSelection: Bool
    let revision: UInt64
    let topologyRevision: UInt64
    let retainedBytes: Int
}

private struct RetainedMetalTextScene {
    let instanceBuffer: MTLBuffer?
    let instanceCount: Int
    let coverageAtlas: MTLTexture?
    let argumentBuffer: MTLBuffer?
    let ranges: [NativePrimitiveRange]
    let revision: UInt64
    let topologyRevision: UInt64
    let retainedBytes: Int
}

private struct RetainedMetalVectorScene {
    let vertexBuffer: MTLBuffer?
    let vertexCount: Int
    let ranges: [NativePrimitiveRange]
    let revision: UInt64
    let topologyRevision: UInt64
    let retainedBytes: Int
}

private struct RetainedMetalImageScene {
    let instanceBuffer: MTLBuffer?
    let instanceCount: Int
    let textures: [MTLTexture]
    let argumentBuffer: MTLBuffer?
    let ranges: [NativePrimitiveRange]
    let revision: UInt64
    let topologyRevision: UInt64
    let retainedBytes: Int
}

private enum MetalPaintRunKind {
    case analytic
    case vector
    case text
    case image
}

private struct MetalPaintRun: Equatable {
    let kind: MetalPaintRunKind
    var first: Int
    var count: Int
}

private struct MetalIndirectPaintSlot {
    let commands: MTLIndirectCommandBuffer
    let uniforms: MTLBuffer
}

private struct MetalIndirectPaintBuildResources {
    let itemBuffer: MTLBuffer?
    let visibleIndexBuffer: MTLBuffer?
    let vectorBuffer: MTLBuffer?
    let glyphBuffer: MTLBuffer?
    let textArgumentBuffer: MTLBuffer?
    let imageInstanceBuffer: MTLBuffer?
    let imageArgumentBuffer: MTLBuffer?
    let imageTextures: [MTLTexture]
}

private struct MetalIndirectPaintBuildResult {
    let generation: UInt64
    let slots: [MetalIndirectPaintSlot]
    let buildNanoseconds: UInt64
}

private struct MetalUploadCopy {
    let sourceOffset: Int
    let destinationOffset: Int
    let length: Int
}

private struct MetalPendingUpload {
    let stagingBuffer: MTLBuffer
    let destinationBuffer: MTLBuffer
    let copies: [MetalUploadCopy]

    var byteCount: Int {
        copies.reduce(into: 0) { $0 += $1.length }
    }
}

private struct MetalPendingAtlasUpload {
    let stagingBuffer: MTLBuffer
    let destinationTexture: MTLTexture
    let pageSize: Int
    let pageCount: Int

    var byteCount: Int { pageSize * pageSize * pageCount }
}

private struct MetalImageTextureCopy {
    let texture: MTLTexture
    let sourceOffset: Int
    let sourceBytesPerRow: Int
    let width: Int
    let height: Int
}

private struct MetalPendingImageTextureUpload {
    let stagingBuffer: MTLBuffer
    let copies: [MetalImageTextureCopy]
    let byteCount: Int
}

final class MetalSceneRenderer {
    static let pixelFormat: MTLPixelFormat = .bgra8Unorm_srgb
    static let defaultIndirectPaintRunThreshold = 2_048
    private static let indirectUniformSlotCount = 4

    let device: MTLDevice
    let commandQueue: MTLCommandQueue
    private let indirectPaintRunThreshold: Int
    private let scenePipeline: MTLRenderPipelineState
    private let vectorPipeline: MTLRenderPipelineState
    private let textPipeline: MTLRenderPipelineState
    private let imagePipeline: MTLRenderPipelineState
    private let selectionPipeline: MTLRenderPipelineState
    private let textSampler: MTLSamplerState
    private let imageSampler: MTLSamplerState
    private let textArgumentEncoder: MTLArgumentEncoder
    private let imageArgumentEncoder: MTLArgumentEncoder
    private let selectionIndexBuffer: MTLBuffer
    private var scene = RetainedMetalScene(
        itemBuffer: nil,
        allItemCount: 0,
        visibleIndexBuffer: nil,
        visibleCount: 0,
        visiblePaintItems: [],
        selectedItemBuffer: nil,
        hasSelection: false,
        revision: 0,
        topologyRevision: 0,
        retainedBytes: 0
    )
    private var pendingItemUpload: MetalPendingUpload?
    private var pendingVisibleIndexUpload: MetalPendingUpload?
    private var pendingSelectionUpload: MetalPendingUpload?
    private var textScene = RetainedMetalTextScene(
        instanceBuffer: nil,
        instanceCount: 0,
        coverageAtlas: nil,
        argumentBuffer: nil,
        ranges: [],
        revision: 0,
        topologyRevision: 0,
        retainedBytes: 0
    )
    private var pendingTextInstanceUpload: MetalPendingUpload?
    private var pendingTextAtlasUpload: MetalPendingAtlasUpload?
    private var vectorScene = RetainedMetalVectorScene(
        vertexBuffer: nil,
        vertexCount: 0,
        ranges: [],
        revision: 0,
        topologyRevision: 0,
        retainedBytes: 0
    )
    private var pendingVectorUpload: MetalPendingUpload?
    private var imageScene = RetainedMetalImageScene(
        instanceBuffer: nil,
        instanceCount: 0,
        textures: [],
        argumentBuffer: nil,
        ranges: [],
        revision: 0,
        topologyRevision: 0,
        retainedBytes: 0
    )
    private var pendingImageInstanceUpload: MetalPendingUpload?
    private var pendingImageTextureUpload: MetalPendingImageTextureUpload?
    private var paintRuns: [MetalPaintRun] = []
    private var indirectPaintSlots: [MetalIndirectPaintSlot] = []
    private var nextIndirectPaintSlot = 0
    private let indirectPreparationQueue = DispatchQueue(
        label: "io.figmig.macos.indirect-paint-preparation",
        qos: .userInitiated
    )
    private let indirectBuildLock = NSLock()
    private let indirectBuildSemaphore = DispatchSemaphore(value: 0)
    private var indirectBuildGeneration: UInt64 = 0
    private var pendingIndirectPaintBuild: MetalIndirectPaintBuildResult?
    private(set) var lastItemUploadBytes = 0
    private(set) var lastSceneUploadBytes = 0
    private(set) var lastTextUploadBytes = 0
    private(set) var lastVectorUploadBytes = 0
    private(set) var lastImageUploadBytes = 0
    private(set) var lastPaintScheduleBuildNanoseconds: UInt64 = 0
    private(set) var lastIndirectPaintBuildNanoseconds: UInt64 = 0

    init(
        device: MTLDevice? = MTLCreateSystemDefaultDevice(),
        indirectPaintRunThreshold: Int = MetalSceneRenderer.defaultIndirectPaintRunThreshold
    ) throws {
        guard let device else { throw MetalSceneRendererError.noMetalDevice }
        guard let commandQueue = device.makeCommandQueue() else {
            throw MetalSceneRendererError.commandQueueCreationFailed
        }
        self.device = device
        self.commandQueue = commandQueue
        self.indirectPaintRunThreshold = max(indirectPaintRunThreshold, 1)
        var zeroIndex: UInt32 = 0
        guard let selectionIndexBuffer = device.makeBuffer(
            bytes: &zeroIndex,
            length: MemoryLayout<UInt32>.stride,
            options: .storageModeShared
        ) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        self.selectionIndexBuffer = selectionIndexBuffer

        let library = try Self.makeShaderLibrary(device: device)
        guard let vertex = library.makeFunction(name: "sceneVertex") else {
            throw MetalSceneRendererError.shaderFunctionMissing("sceneVertex")
        }
        guard let sceneFragment = library.makeFunction(name: "sceneFragment") else {
            throw MetalSceneRendererError.shaderFunctionMissing("sceneFragment")
        }
        guard let selectionFragment = library.makeFunction(name: "selectionFragment") else {
            throw MetalSceneRendererError.shaderFunctionMissing("selectionFragment")
        }
        guard let glyphVertex = library.makeFunction(name: "glyphVertex") else {
            throw MetalSceneRendererError.shaderFunctionMissing("glyphVertex")
        }
        guard let glyphFragment = library.makeFunction(name: "glyphFragment") else {
            throw MetalSceneRendererError.shaderFunctionMissing("glyphFragment")
        }
        textArgumentEncoder = glyphFragment.makeArgumentEncoder(bufferIndex: 0)
        guard let imageVertex = library.makeFunction(name: "imageVertex") else {
            throw MetalSceneRendererError.shaderFunctionMissing("imageVertex")
        }
        guard let imageFragment = library.makeFunction(name: "imageFragment") else {
            throw MetalSceneRendererError.shaderFunctionMissing("imageFragment")
        }
        imageArgumentEncoder = imageFragment.makeArgumentEncoder(bufferIndex: 0)
        guard let vectorVertex = library.makeFunction(name: "vectorVertex") else {
            throw MetalSceneRendererError.shaderFunctionMissing("vectorVertex")
        }
        guard let vectorFragment = library.makeFunction(name: "vectorFragment") else {
            throw MetalSceneRendererError.shaderFunctionMissing("vectorFragment")
        }

        do {
            scenePipeline = try Self.makePipeline(
                device: device,
                vertex: vertex,
                fragment: sceneFragment,
                label: "Figmig analytic scene",
                supportsIndirectCommands: true
            )
            selectionPipeline = try Self.makePipeline(
                device: device,
                vertex: vertex,
                fragment: selectionFragment,
                label: "Figmig selection overlay"
            )
            textPipeline = try Self.makePipeline(
                device: device,
                vertex: glyphVertex,
                fragment: glyphFragment,
                label: "Figmig CoreText coverage glyphs",
                supportsIndirectCommands: true
            )
            vectorPipeline = try Self.makePipeline(
                device: device,
                vertex: vectorVertex,
                fragment: vectorFragment,
                label: "Figmig native vector triangles",
                supportsIndirectCommands: true
            )
            imagePipeline = try Self.makePipeline(
                device: device,
                vertex: imageVertex,
                fragment: imageFragment,
                label: "Figmig content-addressed images",
                supportsIndirectCommands: true
            )
        } catch {
            throw MetalSceneRendererError.pipelineCreationFailed(error)
        }
        let samplerDescriptor = MTLSamplerDescriptor()
        samplerDescriptor.label = "Figmig glyph coverage sampler"
        samplerDescriptor.minFilter = .linear
        samplerDescriptor.magFilter = .linear
        samplerDescriptor.mipFilter = .notMipmapped
        samplerDescriptor.supportArgumentBuffers = true
        samplerDescriptor.sAddressMode = .clampToZero
        samplerDescriptor.tAddressMode = .clampToZero
        guard let textSampler = device.makeSamplerState(descriptor: samplerDescriptor) else {
            throw MetalSceneRendererError.samplerCreationFailed
        }
        self.textSampler = textSampler
        let imageSamplerDescriptor = MTLSamplerDescriptor()
        imageSamplerDescriptor.label = "Figmig image mip sampler"
        imageSamplerDescriptor.minFilter = .linear
        imageSamplerDescriptor.magFilter = .linear
        imageSamplerDescriptor.mipFilter = .linear
        imageSamplerDescriptor.maxAnisotropy = 8
        imageSamplerDescriptor.supportArgumentBuffers = true
        imageSamplerDescriptor.sAddressMode = .clampToEdge
        imageSamplerDescriptor.tAddressMode = .clampToEdge
        guard let imageSampler = device.makeSamplerState(descriptor: imageSamplerDescriptor) else {
            throw MetalSceneRendererError.samplerCreationFailed
        }
        self.imageSampler = imageSampler
        commandQueue.label = "Figmig native render queue"
    }

    var retainedItemCount: Int { scene.visibleCount }
    var retainedGlyphCount: Int { textScene.instanceCount }
    var retainedVectorTriangleCount: Int { vectorScene.vertexCount / 3 }
    var retainedImageInstanceCount: Int { imageScene.instanceCount }
    var retainedImageTextureCount: Int { imageScene.textures.count }
    var retainedPaintRunCount: Int { paintRuns.count }
    var paintEncodingMode: String {
        consumeCompletedIndirectPaintBuild()
        return indirectPaintSlots.isEmpty ? "direct" : "icb"
    }
    var retainedRevision: UInt64 { scene.revision }
    var retainedBytes: Int {
        scene.retainedBytes + textScene.retainedBytes + vectorScene.retainedBytes
            + imageScene.retainedBytes
            + indirectPaintSlots.reduce(into: 0) {
                $0 += $1.commands.size + $1.uniforms.length
            }
    }

    func updateScene(_ packet: NativeFramePacket) {
        let itemLength = packet.allItems.count * MemoryLayout<FigmigRenderItem>.stride
        let itemBuffer = retainedPrivateBuffer(
            existing: scene.itemBuffer,
            requiredLength: itemLength,
            label: "Figmig retained scene items"
        )
        let itemBufferChanged = itemBuffer !== scene.itemBuffer
        let revisionChanged = scene.revision != packet.revision
        let topologyChanged = scene.topologyRevision != packet.topologyRevision
        let canApplyDelta = revisionChanged
            && !topologyChanged
            && !itemBufferChanged
            && scene.allItemCount == packet.allItems.count
            && scene.revision == packet.deltaBaseRevision
            && pendingItemUpload == nil
            && !packet.dirtyRanges.isEmpty
            && dirtyRangesAreValid(packet.dirtyRanges, itemCount: packet.allItems.count)
        if revisionChanged || itemBufferChanged {
            if canApplyDelta {
                pendingItemUpload = makePackedItemUpload(
                    items: packet.allItems,
                    ranges: packet.dirtyRanges,
                    destination: itemBuffer
                )
            } else {
                pendingItemUpload = makeFullUpload(
                    source: packet.allItems.baseAddress,
                    length: itemLength,
                    destination: itemBuffer
                )
            }
        }

        let visibleIndexLength = packet.visibleIndices.count * MemoryLayout<UInt32>.stride
        let visibleIndexBuffer = retainedPrivateBuffer(
            existing: scene.visibleIndexBuffer,
            requiredLength: visibleIndexLength,
            label: "Figmig retained visible indices"
        )
        let visibleIndexBufferChanged = visibleIndexBuffer !== scene.visibleIndexBuffer
        pendingVisibleIndexUpload = makeFullUpload(
            source: packet.visibleIndices.baseAddress,
            length: visibleIndexLength,
            destination: visibleIndexBuffer
        )

        let selectedItemBuffer: MTLBuffer?
        let hasSelection: Bool
        if let selectedItem = packet.selectedItem {
            selectedItemBuffer = retainedPrivateBuffer(
                existing: scene.selectedItemBuffer,
                requiredLength: MemoryLayout<FigmigRenderItem>.stride,
                label: "Figmig retained selected item"
            )
            pendingSelectionUpload = makeFullUpload(
                source: selectedItem,
                length: MemoryLayout<FigmigRenderItem>.stride,
                destination: selectedItemBuffer
            )
            hasSelection = true
        } else {
            selectedItemBuffer = scene.selectedItemBuffer
            pendingSelectionUpload = nil
            hasSelection = false
        }

        lastItemUploadBytes = pendingItemUpload?.byteCount ?? 0
        lastSceneUploadBytes = [pendingItemUpload, pendingVisibleIndexUpload, pendingSelectionUpload]
            .compactMap { $0 }
            .reduce(into: 0) { $0 += $1.byteCount }

        let visiblePaintItems = packet.visiblePaintIndices.map { paintIndex in
            packet.allPaintItems[Int(paintIndex)]
        }

        scene = RetainedMetalScene(
            itemBuffer: itemBuffer,
            allItemCount: packet.allItems.count,
            visibleIndexBuffer: visibleIndexBuffer,
            visibleCount: packet.visibleIndices.count,
            visiblePaintItems: visiblePaintItems,
            selectedItemBuffer: selectedItemBuffer,
            hasSelection: hasSelection,
            revision: packet.revision,
            topologyRevision: packet.topologyRevision,
            retainedBytes: (itemBuffer?.length ?? 0)
                + (visibleIndexBuffer?.length ?? 0)
                + (selectedItemBuffer?.length ?? 0)
        )
        rebuildPaintRuns(
            forceIndirectRebuild: itemBufferChanged || visibleIndexBufferChanged || topologyChanged
        )
    }

    func updateTextScene(_ prepared: NativeMetalTextScene) throws {
        guard prepared.instances.isEmpty == prepared.atlasPages.isEmpty,
              prepared.atlasPageSize > 0,
              prepared.atlasPages.allSatisfy({
                  $0.count == prepared.atlasPageSize * prepared.atlasPageSize
              }),
              prepared.ranges.allSatisfy({ range in
                  range.first >= 0
                      && range.count >= 0
                      && range.first <= prepared.instances.count
                      && range.count <= prepared.instances.count - range.first
              }) else {
            throw MetalSceneRendererError.invalidTextAtlas
        }
        guard !prepared.instances.isEmpty else {
            pendingTextInstanceUpload = nil
            pendingTextAtlasUpload = nil
            lastTextUploadBytes = 0
            textScene = RetainedMetalTextScene(
                instanceBuffer: nil,
                instanceCount: 0,
                coverageAtlas: nil,
                argumentBuffer: nil,
                ranges: prepared.ranges,
                revision: prepared.revision,
                topologyRevision: prepared.topologyRevision,
                retainedBytes: 0
            )
            rebuildPaintRuns(forceIndirectRebuild: true)
            return
        }

        let instanceLength = prepared.instanceByteCount
        guard let instanceBuffer = retainedPrivateBuffer(
            existing: nil,
            requiredLength: instanceLength,
            label: "Figmig retained glyph instances"
        ) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        pendingTextInstanceUpload = prepared.instances.withUnsafeBufferPointer { instances in
            makeFullUpload(
                source: instances.baseAddress,
                length: instanceLength,
                destination: instanceBuffer
            )
        }
        guard pendingTextInstanceUpload != nil else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }

        let descriptor = MTLTextureDescriptor()
        descriptor.textureType = .type2DArray
        descriptor.pixelFormat = .r8Unorm
        descriptor.width = prepared.atlasPageSize
        descriptor.height = prepared.atlasPageSize
        descriptor.depth = 1
        descriptor.mipmapLevelCount = 1
        descriptor.arrayLength = prepared.atlasPages.count
        descriptor.sampleCount = 1
        descriptor.storageMode = .private
        descriptor.usage = [.shaderRead]
        guard let atlas = device.makeTexture(descriptor: descriptor),
              let atlasStaging = device.makeBuffer(
                  length: prepared.atlasByteCount,
                  options: .storageModeShared
              ) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        atlas.label = "Figmig private CoreText coverage atlas"
        atlasStaging.label = "Figmig glyph atlas staging"
        let pageByteCount = prepared.atlasPageSize * prepared.atlasPageSize
        for (pageIndex, page) in prepared.atlasPages.enumerated() {
            page.withUnsafeBytes { bytes in
                guard let source = bytes.baseAddress else { return }
                atlasStaging.contents().advanced(by: pageIndex * pageByteCount).copyMemory(
                    from: source,
                    byteCount: pageByteCount
                )
            }
        }
        pendingTextAtlasUpload = MetalPendingAtlasUpload(
            stagingBuffer: atlasStaging,
            destinationTexture: atlas,
            pageSize: prepared.atlasPageSize,
            pageCount: prepared.atlasPages.count
        )
        guard let argumentBuffer = device.makeBuffer(
            length: textArgumentEncoder.encodedLength,
            options: .storageModeShared
        ) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        argumentBuffer.label = "Figmig glyph texture argument buffer"
        textArgumentEncoder.setArgumentBuffer(argumentBuffer, offset: 0)
        textArgumentEncoder.setTexture(atlas, index: 0)
        textArgumentEncoder.setSamplerState(textSampler, index: 1)
        lastTextUploadBytes = instanceLength + prepared.atlasByteCount
        textScene = RetainedMetalTextScene(
            instanceBuffer: instanceBuffer,
            instanceCount: prepared.instances.count,
            coverageAtlas: atlas,
            argumentBuffer: argumentBuffer,
            ranges: prepared.ranges,
            revision: prepared.revision,
            topologyRevision: prepared.topologyRevision,
            retainedBytes: instanceBuffer.length + prepared.atlasByteCount + argumentBuffer.length
        )
        rebuildPaintRuns(forceIndirectRebuild: true)
    }

    func updateVectorScene(_ mesh: NativeVectorMesh) throws {
        guard mesh.failedPathCount == 0, mesh.vertices.count.isMultiple(of: 3) else {
            throw MetalSceneRendererError.invalidVectorMesh
        }
        guard !mesh.vertices.isEmpty else {
            pendingVectorUpload = nil
            lastVectorUploadBytes = 0
            vectorScene = RetainedMetalVectorScene(
                vertexBuffer: nil,
                vertexCount: 0,
                ranges: mesh.ranges,
                revision: mesh.revision,
                topologyRevision: mesh.topologyRevision,
                retainedBytes: 0
            )
            rebuildPaintRuns(forceIndirectRebuild: true)
            return
        }
        let length = mesh.vertices.count * MemoryLayout<FigmigVectorVertex>.stride
        guard let buffer = retainedPrivateBuffer(
            existing: nil,
            requiredLength: length,
            label: "Figmig retained vector triangles"
        ) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        pendingVectorUpload = mesh.vertices.withUnsafeBufferPointer { vertices in
            makeFullUpload(
                source: vertices.baseAddress,
                length: length,
                destination: buffer
            )
        }
        guard pendingVectorUpload != nil else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        lastVectorUploadBytes = length
        vectorScene = RetainedMetalVectorScene(
            vertexBuffer: buffer,
            vertexCount: mesh.vertices.count,
            ranges: mesh.ranges,
            revision: mesh.revision,
            topologyRevision: mesh.topologyRevision,
            retainedBytes: buffer.length
        )
        rebuildPaintRuns(forceIndirectRebuild: true)
    }

    func updateImageScene(_ prepared: NativeMetalImageScene) throws {
        guard prepared.images.count <= 1_024,
              prepared.ranges.count == prepared.instances.count,
              prepared.ranges.allSatisfy({ range in
                  range.first >= 0
                      && range.count == 1
                      && range.first < prepared.instances.count
              }),
              prepared.images.allSatisfy({ image in
                  image.width > 0
                      && image.height > 0
                      && image.pixelsBGRA8.count == image.width * image.height * 4
              }) else {
            throw MetalSceneRendererError.invalidImageScene
        }
        guard !prepared.instances.isEmpty else {
            pendingImageInstanceUpload = nil
            pendingImageTextureUpload = nil
            lastImageUploadBytes = 0
            imageScene = RetainedMetalImageScene(
                instanceBuffer: nil,
                instanceCount: 0,
                textures: [],
                argumentBuffer: nil,
                ranges: prepared.ranges,
                revision: prepared.revision,
                topologyRevision: prepared.topologyRevision,
                retainedBytes: 0
            )
            rebuildPaintRuns(forceIndirectRebuild: true)
            return
        }

        let instanceLength = prepared.instanceByteCount
        guard let instanceBuffer = retainedPrivateBuffer(
            existing: nil,
            requiredLength: instanceLength,
            label: "Figmig retained image instances"
        ) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        pendingImageInstanceUpload = prepared.instances.withUnsafeBufferPointer { instances in
            makeFullUpload(
                source: instances.baseAddress,
                length: instanceLength,
                destination: instanceBuffer
            )
        }
        guard pendingImageInstanceUpload != nil else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }

        var textures: [MTLTexture] = []
        textures.reserveCapacity(prepared.images.count)
        var copies: [MetalImageTextureCopy] = []
        copies.reserveCapacity(prepared.images.count)
        var stagingLength = 0
        var sourceByteCount = 0
        for image in prepared.images {
            let descriptor = MTLTextureDescriptor.texture2DDescriptor(
                pixelFormat: .bgra8Unorm_srgb,
                width: image.width,
                height: image.height,
                mipmapped: true
            )
            descriptor.storageMode = .private
            descriptor.usage = [.shaderRead]
            guard let texture = device.makeTexture(descriptor: descriptor) else {
                throw MetalSceneRendererError.resourceBufferCreationFailed
            }
            texture.label = "Figmig image \(image.assetRef)"
            let sourceBytesPerRow = Self.aligned(image.width * 4, to: 256)
            stagingLength = Self.aligned(stagingLength, to: 256)
            copies.append(MetalImageTextureCopy(
                texture: texture,
                sourceOffset: stagingLength,
                sourceBytesPerRow: sourceBytesPerRow,
                width: image.width,
                height: image.height
            ))
            stagingLength += sourceBytesPerRow * image.height
            sourceByteCount += image.byteCount
            textures.append(texture)
        }
        guard let textureStaging = device.makeBuffer(
            length: stagingLength,
            options: .storageModeShared
        ) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        textureStaging.label = "Figmig packed image staging"
        for (image, copy) in zip(prepared.images, copies) {
            image.pixelsBGRA8.withUnsafeBytes { bytes in
                guard let source = bytes.baseAddress else { return }
                for row in 0 ..< image.height {
                    textureStaging.contents()
                        .advanced(by: copy.sourceOffset + row * copy.sourceBytesPerRow)
                        .copyMemory(
                            from: source.advanced(by: row * image.width * 4),
                            byteCount: image.width * 4
                        )
                }
            }
        }
        pendingImageTextureUpload = MetalPendingImageTextureUpload(
            stagingBuffer: textureStaging,
            copies: copies,
            byteCount: sourceByteCount
        )

        guard let argumentBuffer = device.makeBuffer(
            length: imageArgumentEncoder.encodedLength,
            options: .storageModeShared
        ) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        argumentBuffer.label = "Figmig image texture argument table"
        argumentBuffer.contents().initializeMemory(
            as: UInt8.self,
            repeating: 0,
            count: argumentBuffer.length
        )
        imageArgumentEncoder.setArgumentBuffer(argumentBuffer, offset: 0)
        for (index, texture) in textures.enumerated() {
            imageArgumentEncoder.setTexture(texture, index: index)
        }
        imageArgumentEncoder.setSamplerState(imageSampler, index: 1_024)

        lastImageUploadBytes = instanceLength + sourceByteCount
        imageScene = RetainedMetalImageScene(
            instanceBuffer: instanceBuffer,
            instanceCount: prepared.instances.count,
            textures: textures,
            argumentBuffer: argumentBuffer,
            ranges: prepared.ranges,
            revision: prepared.revision,
            topologyRevision: prepared.topologyRevision,
            retainedBytes: instanceBuffer.length
                + argumentBuffer.length
                + textures.reduce(into: 0) { $0 += $1.allocatedSize }
        )
        rebuildPaintRuns(forceIndirectRebuild: true)
    }

    func encodeFrame(
        texture: MTLTexture,
        camera: NativeCamera,
        backingScale: Float,
        clearColor: MTLClearColor = MTLClearColor(red: 0.075, green: 0.078, blue: 0.09, alpha: 1)
    ) throws -> (commandBuffer: MTLCommandBuffer, cpuEncodeNanoseconds: UInt64) {
        consumeCompletedIndirectPaintBuild()
        let started = DispatchTime.now().uptimeNanoseconds
        guard let commandBuffer = commandQueue.makeCommandBuffer() else {
            throw MetalSceneRendererError.commandBufferCreationFailed
        }
        commandBuffer.label = "Figmig native frame r\(scene.revision)"
        try encodePendingUploads(commandBuffer: commandBuffer)

        let pass = MTLRenderPassDescriptor()
        pass.colorAttachments[0].texture = texture
        pass.colorAttachments[0].loadAction = .clear
        pass.colorAttachments[0].storeAction = .store
        pass.colorAttachments[0].clearColor = clearColor
        guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: pass) else {
            throw MetalSceneRendererError.renderEncoderCreationFailed
        }
        encoder.label = "Figmig analytic document and selection"

        var uniforms = MetalSceneUniforms(
            viewportSize: SIMD2(max(camera.viewportWidth, 1), max(camera.viewportHeight, 1)),
            cameraOrigin: SIMD2(camera.originX, camera.originY),
            cameraScale: max(camera.scale, 0.000_001),
            backingScale: max(backingScale, 1)
        )

        encoder.setVertexBytes(
            &uniforms,
            length: MemoryLayout<MetalSceneUniforms>.stride,
            index: 1
        )
        if !encodeIndirectPaintRuns(encoder: encoder, uniforms: uniforms) {
            for run in paintRuns {
                switch run.kind {
                case .analytic:
                    guard let itemBuffer = scene.itemBuffer,
                          let visibleIndexBuffer = scene.visibleIndexBuffer else { continue }
                    encoder.setRenderPipelineState(scenePipeline)
                    encoder.setVertexBuffer(itemBuffer, offset: 0, index: 0)
                    encoder.setVertexBuffer(
                        visibleIndexBuffer,
                        offset: run.first * MemoryLayout<UInt32>.stride,
                        index: 2
                    )
                    encoder.drawPrimitives(
                        type: .triangle,
                        vertexStart: 0,
                        vertexCount: 6,
                        instanceCount: run.count
                    )
                case .vector:
                    guard let vectorBuffer = vectorScene.vertexBuffer else { continue }
                    encoder.setRenderPipelineState(vectorPipeline)
                    encoder.setVertexBuffer(
                        vectorBuffer,
                        offset: run.first * MemoryLayout<FigmigVectorVertex>.stride,
                        index: 0
                    )
                    encoder.drawPrimitives(
                        type: .triangle,
                        vertexStart: 0,
                        vertexCount: run.count
                    )
                case .text:
                    guard let glyphBuffer = textScene.instanceBuffer,
                          let argumentBuffer = textScene.argumentBuffer else { continue }
                    encoder.setRenderPipelineState(textPipeline)
                    encoder.setVertexBuffer(
                        glyphBuffer,
                        offset: run.first * MemoryLayout<NativeMetalGlyphInstance>.stride,
                        index: 0
                    )
                    encoder.setFragmentBuffer(argumentBuffer, offset: 0, index: 0)
                    encoder.drawPrimitives(
                        type: .triangle,
                        vertexStart: 0,
                        vertexCount: 6,
                        instanceCount: run.count
                    )
                case .image:
                    guard let imageBuffer = imageScene.instanceBuffer,
                          let argumentBuffer = imageScene.argumentBuffer else { continue }
                    encoder.setRenderPipelineState(imagePipeline)
                    encoder.setVertexBuffer(
                        imageBuffer,
                        offset: run.first * MemoryLayout<NativeMetalImageInstance>.stride,
                        index: 0
                    )
                    encoder.setFragmentBuffer(argumentBuffer, offset: 0, index: 0)
                    encoder.drawPrimitives(
                        type: .triangle,
                        vertexStart: 0,
                        vertexCount: 6,
                        instanceCount: run.count
                    )
                }
            }
        }

        if scene.hasSelection, let selectionBuffer = scene.selectedItemBuffer {
            encoder.setRenderPipelineState(selectionPipeline)
            encoder.setVertexBuffer(selectionBuffer, offset: 0, index: 0)
            encoder.setVertexBytes(&uniforms, length: MemoryLayout<MetalSceneUniforms>.stride, index: 1)
            encoder.setVertexBuffer(selectionIndexBuffer, offset: 0, index: 2)
            encoder.setFragmentBytes(&uniforms, length: MemoryLayout<MetalSceneUniforms>.stride, index: 1)
            encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 6)
        }

        encoder.endEncoding()
        let ended = DispatchTime.now().uptimeNanoseconds
        return (commandBuffer, ended - started)
    }

    private func rebuildPaintRuns(forceIndirectRebuild: Bool = false) {
        let started = DispatchTime.now().uptimeNanoseconds
        defer {
            lastPaintScheduleBuildNanoseconds = DispatchTime.now().uptimeNanoseconds - started
        }
        var nextRuns: [MetalPaintRun] = []
        nextRuns.reserveCapacity(scene.visiblePaintItems.count)
        if scene.revision == 0, scene.visiblePaintItems.isEmpty {
            if vectorScene.vertexCount > 0 {
                nextRuns.append(MetalPaintRun(
                    kind: .vector,
                    first: 0,
                    count: vectorScene.vertexCount
                ))
            }
            if textScene.instanceCount > 0 {
                nextRuns.append(MetalPaintRun(
                    kind: .text,
                    first: 0,
                    count: textScene.instanceCount
                ))
            }
            if imageScene.instanceCount > 0 {
                nextRuns.append(MetalPaintRun(
                    kind: .image,
                    first: 0,
                    count: imageScene.instanceCount
                ))
            }
            let runsChanged = paintRuns != nextRuns
            paintRuns = nextRuns
            if runsChanged || forceIndirectRebuild {
                rebuildIndirectPaintSlots()
            }
            return
        }
        var analyticCursor = 0
        let textTopologyMatches = textScene.topologyRevision == 0
            || textScene.topologyRevision == scene.topologyRevision
        let vectorTopologyMatches = vectorScene.topologyRevision == 0
            || vectorScene.topologyRevision == scene.topologyRevision
        let imageTopologyMatches = imageScene.topologyRevision == 0
            || imageScene.topologyRevision == scene.topologyRevision

        func append(kind: MetalPaintRunKind, first: Int, count: Int) {
            guard count > 0 else { return }
            if let lastIndex = nextRuns.indices.last,
               nextRuns[lastIndex].kind == kind,
               nextRuns[lastIndex].first + nextRuns[lastIndex].count == first {
                nextRuns[lastIndex].count += count
            } else {
                nextRuns.append(MetalPaintRun(kind: kind, first: first, count: count))
            }
        }

        for paintItem in scene.visiblePaintItems {
            switch paintItem.kind {
            case 1: // FIGMIG_PAINT_KIND_ANALYTIC
                append(kind: .analytic, first: analyticCursor, count: 1)
                analyticCursor += 1
            case 2: // FIGMIG_PAINT_KIND_VECTOR
                let index = Int(paintItem.resource_index)
                guard vectorTopologyMatches, vectorScene.ranges.indices.contains(index) else {
                    continue
                }
                let range = vectorScene.ranges[index]
                append(kind: .vector, first: range.first, count: range.count)
            case 3: // FIGMIG_PAINT_KIND_TEXT
                let index = Int(paintItem.resource_index)
                guard textTopologyMatches, textScene.ranges.indices.contains(index) else {
                    continue
                }
                let range = textScene.ranges[index]
                append(kind: .text, first: range.first, count: range.count)
            case 4: // FIGMIG_PAINT_KIND_IMAGE
                let index = Int(paintItem.resource_index)
                guard imageTopologyMatches, imageScene.ranges.indices.contains(index) else {
                    continue
                }
                let range = imageScene.ranges[index]
                append(kind: .image, first: range.first, count: range.count)
            default:
                continue
            }
        }
        let runsChanged = paintRuns != nextRuns
        paintRuns = nextRuns
        if runsChanged || forceIndirectRebuild {
            rebuildIndirectPaintSlots()
        }
    }

    private func rebuildIndirectPaintSlots() {
        indirectPaintSlots.removeAll(keepingCapacity: false)
        nextIndirectPaintSlot = 0
        indirectBuildLock.lock()
        indirectBuildGeneration &+= 1
        let generation = indirectBuildGeneration
        pendingIndirectPaintBuild = nil
        indirectBuildLock.unlock()
        guard paintRuns.count >= indirectPaintRunThreshold else { return }

        let runs = paintRuns
        let resources = MetalIndirectPaintBuildResources(
            itemBuffer: scene.itemBuffer,
            visibleIndexBuffer: scene.visibleIndexBuffer,
            vectorBuffer: vectorScene.vertexBuffer,
            glyphBuffer: textScene.instanceBuffer,
            textArgumentBuffer: textScene.argumentBuffer,
            imageInstanceBuffer: imageScene.instanceBuffer,
            imageArgumentBuffer: imageScene.argumentBuffer,
            imageTextures: imageScene.textures
        )
        indirectPreparationQueue.async { [weak self] in
            guard let self else { return }
            guard self.isIndirectBuildCurrent(generation) else {
                self.indirectBuildSemaphore.signal()
                return
            }
            let started = DispatchTime.now().uptimeNanoseconds
            let slots = Self.makeIndirectPaintSlots(
                device: self.device,
                runs: runs,
                resources: resources,
                scenePipeline: self.scenePipeline,
                vectorPipeline: self.vectorPipeline,
                textPipeline: self.textPipeline,
                imagePipeline: self.imagePipeline,
                shouldContinue: { [weak self] in
                    self?.isIndirectBuildCurrent(generation) == true
                }
            ) ?? []
            let elapsed = DispatchTime.now().uptimeNanoseconds - started
            self.indirectBuildLock.lock()
            if self.indirectBuildGeneration == generation {
                self.pendingIndirectPaintBuild = MetalIndirectPaintBuildResult(
                    generation: generation,
                    slots: slots,
                    buildNanoseconds: elapsed
                )
            }
            self.indirectBuildLock.unlock()
            self.indirectBuildSemaphore.signal()
        }
    }

    private static func makeIndirectPaintSlots(
        device: MTLDevice,
        runs: [MetalPaintRun],
        resources: MetalIndirectPaintBuildResources,
        scenePipeline: MTLRenderPipelineState,
        vectorPipeline: MTLRenderPipelineState,
        textPipeline: MTLRenderPipelineState,
        imagePipeline: MTLRenderPipelineState,
        shouldContinue: () -> Bool
    ) -> [MetalIndirectPaintSlot]? {
        guard shouldContinue() else { return nil }

        let descriptor = MTLIndirectCommandBufferDescriptor()
        descriptor.commandTypes = .draw
        descriptor.inheritBuffers = false
        descriptor.inheritPipelineState = false
        descriptor.maxVertexBufferBindCount = 3
        descriptor.maxFragmentBufferBindCount = 1

        var slots: [MetalIndirectPaintSlot] = []
        slots.reserveCapacity(Self.indirectUniformSlotCount)
        for slotIndex in 0 ..< Self.indirectUniformSlotCount {
            guard shouldContinue() else { return nil }
            guard let uniforms = device.makeBuffer(
                length: MemoryLayout<MetalSceneUniforms>.stride,
                options: .storageModeShared
            ), let commands = device.makeIndirectCommandBuffer(
                descriptor: descriptor,
                maxCommandCount: runs.count,
                options: []
            ) else {
                return nil
            }
            uniforms.label = "Figmig ICB camera uniforms \(slotIndex)"
            commands.label = "Figmig ordered paint ICB \(slotIndex)"

            for (commandIndex, run) in runs.enumerated() {
                if commandIndex.isMultiple(of: 256), !shouldContinue() {
                    return nil
                }
                let command = commands.indirectRenderCommandAt(commandIndex)
                command.setVertexBuffer(uniforms, offset: 0, at: 1)
                switch run.kind {
                case .analytic:
                    guard let itemBuffer = resources.itemBuffer,
                          let visibleIndexBuffer = resources.visibleIndexBuffer else {
                        return nil
                    }
                    command.setRenderPipelineState(scenePipeline)
                    command.setVertexBuffer(itemBuffer, offset: 0, at: 0)
                    command.setVertexBuffer(
                        visibleIndexBuffer,
                        offset: run.first * MemoryLayout<UInt32>.stride,
                        at: 2
                    )
                    command.drawPrimitives(
                        .triangle,
                        vertexStart: 0,
                        vertexCount: 6,
                        instanceCount: run.count,
                        baseInstance: 0
                    )
                case .vector:
                    guard let vectorBuffer = resources.vectorBuffer else {
                        return nil
                    }
                    command.setRenderPipelineState(vectorPipeline)
                    command.setVertexBuffer(
                        vectorBuffer,
                        offset: run.first * MemoryLayout<FigmigVectorVertex>.stride,
                        at: 0
                    )
                    command.drawPrimitives(
                        .triangle,
                        vertexStart: 0,
                        vertexCount: run.count,
                        instanceCount: 1,
                        baseInstance: 0
                    )
                case .text:
                    guard let glyphBuffer = resources.glyphBuffer,
                          let argumentBuffer = resources.textArgumentBuffer else {
                        return nil
                    }
                    command.setRenderPipelineState(textPipeline)
                    command.setVertexBuffer(
                        glyphBuffer,
                        offset: run.first * MemoryLayout<NativeMetalGlyphInstance>.stride,
                        at: 0
                    )
                    command.setFragmentBuffer(argumentBuffer, offset: 0, at: 0)
                    command.drawPrimitives(
                        .triangle,
                        vertexStart: 0,
                        vertexCount: 6,
                        instanceCount: run.count,
                        baseInstance: 0
                    )
                case .image:
                    guard let imageBuffer = resources.imageInstanceBuffer,
                          let argumentBuffer = resources.imageArgumentBuffer else {
                        return nil
                    }
                    command.setRenderPipelineState(imagePipeline)
                    command.setVertexBuffer(
                        imageBuffer,
                        offset: run.first * MemoryLayout<NativeMetalImageInstance>.stride,
                        at: 0
                    )
                    command.setFragmentBuffer(argumentBuffer, offset: 0, at: 0)
                    command.drawPrimitives(
                        .triangle,
                        vertexStart: 0,
                        vertexCount: 6,
                        instanceCount: run.count,
                        baseInstance: 0
                    )
                }
            }
            slots.append(MetalIndirectPaintSlot(commands: commands, uniforms: uniforms))
        }
        return slots
    }

    private func isIndirectBuildCurrent(_ generation: UInt64) -> Bool {
        indirectBuildLock.lock()
        defer { indirectBuildLock.unlock() }
        return indirectBuildGeneration == generation
    }

    private func consumeCompletedIndirectPaintBuild() {
        indirectBuildLock.lock()
        let result = pendingIndirectPaintBuild
        let generation = indirectBuildGeneration
        if result?.generation == generation {
            pendingIndirectPaintBuild = nil
        }
        indirectBuildLock.unlock()
        guard let result, result.generation == generation else { return }
        indirectPaintSlots = result.slots
        nextIndirectPaintSlot = 0
        lastIndirectPaintBuildNanoseconds = result.buildNanoseconds
    }

    @discardableResult
    func waitForIndirectPaintPreparation(timeout: TimeInterval = 5) -> Bool {
        consumeCompletedIndirectPaintBuild()
        guard paintRuns.count >= indirectPaintRunThreshold else { return true }
        guard indirectPaintSlots.isEmpty else { return true }
        let deadline = DispatchTime.now() + max(timeout, 0)
        while indirectBuildSemaphore.wait(timeout: deadline) == .success {
            consumeCompletedIndirectPaintBuild()
            if !indirectPaintSlots.isEmpty { return true }
        }
        consumeCompletedIndirectPaintBuild()
        return !indirectPaintSlots.isEmpty
    }

    private func encodeIndirectPaintRuns(
        encoder: MTLRenderCommandEncoder,
        uniforms: MetalSceneUniforms
    ) -> Bool {
        guard !indirectPaintSlots.isEmpty, !paintRuns.isEmpty else { return false }
        let slot = indirectPaintSlots[nextIndirectPaintSlot % indirectPaintSlots.count]
        nextIndirectPaintSlot = (nextIndirectPaintSlot + 1) % indirectPaintSlots.count
        var uniforms = uniforms
        withUnsafeBytes(of: &uniforms) { bytes in
            guard let source = bytes.baseAddress else { return }
            slot.uniforms.contents().copyMemory(from: source, byteCount: bytes.count)
        }

        encoder.useResource(slot.uniforms, usage: .read, stages: .vertex)
        if let itemBuffer = scene.itemBuffer {
            encoder.useResource(itemBuffer, usage: .read, stages: .vertex)
        }
        if let visibleIndexBuffer = scene.visibleIndexBuffer {
            encoder.useResource(visibleIndexBuffer, usage: .read, stages: .vertex)
        }
        if let vectorBuffer = vectorScene.vertexBuffer {
            encoder.useResource(vectorBuffer, usage: .read, stages: .vertex)
        }
        if let glyphBuffer = textScene.instanceBuffer {
            encoder.useResource(glyphBuffer, usage: .read, stages: .vertex)
        }
        if let argumentBuffer = textScene.argumentBuffer {
            encoder.useResource(argumentBuffer, usage: .read, stages: .fragment)
        }
        if let coverageAtlas = textScene.coverageAtlas {
            encoder.useResource(coverageAtlas, usage: .read, stages: .fragment)
        }
        if let imageBuffer = imageScene.instanceBuffer {
            encoder.useResource(imageBuffer, usage: .read, stages: .vertex)
        }
        if let imageArgumentBuffer = imageScene.argumentBuffer {
            encoder.useResource(imageArgumentBuffer, usage: .read, stages: .fragment)
        }
        for texture in imageScene.textures {
            encoder.useResource(texture, usage: .read, stages: .fragment)
        }
        encoder.executeCommandsInBuffer(
            slot.commands,
            range: 0 ..< paintRuns.count
        )
        return true
    }

    private func retainedPrivateBuffer(
        existing: MTLBuffer?,
        requiredLength: Int,
        label: String
    ) -> MTLBuffer? {
        guard requiredLength > 0 else { return nil }
        if let existing, existing.length >= requiredLength {
            return existing
        }
        let buffer = device.makeBuffer(length: requiredLength, options: .storageModePrivate)
        buffer?.label = label
        return buffer
    }

    private func makeFullUpload<T>(
        source: UnsafePointer<T>?,
        length: Int,
        destination: MTLBuffer?
    ) -> MetalPendingUpload? {
        guard length > 0, let source, let destination else { return nil }
        guard let staging = device.makeBuffer(
            bytes: source,
            length: length,
            options: .storageModeShared
        ) else {
            return nil
        }
        staging.label = "Figmig full scene upload"
        return MetalPendingUpload(
            stagingBuffer: staging,
            destinationBuffer: destination,
            copies: [MetalUploadCopy(sourceOffset: 0, destinationOffset: 0, length: length)]
        )
    }

    private func dirtyRangesAreValid(_ ranges: [NativeDirtyRange], itemCount: Int) -> Bool {
        ranges.allSatisfy { range in
            range.firstItem >= 0
                && range.itemCount > 0
                && range.firstItem <= itemCount
                && range.itemCount <= itemCount - range.firstItem
        }
    }

    private func makePackedItemUpload(
        items: UnsafeBufferPointer<FigmigRenderItem>,
        ranges: [NativeDirtyRange],
        destination: MTLBuffer?
    ) -> MetalPendingUpload? {
        guard let sourceItems = items.baseAddress, let destination else { return nil }
        let stride = MemoryLayout<FigmigRenderItem>.stride
        let byteCount = ranges.reduce(into: 0) { $0 += $1.itemCount * stride }
        guard byteCount > 0,
              let staging = device.makeBuffer(length: byteCount, options: .storageModeShared) else {
            return nil
        }
        staging.label = "Figmig packed scene delta"
        var copies: [MetalUploadCopy] = []
        copies.reserveCapacity(ranges.count)
        var sourceOffset = 0
        for range in ranges {
            let length = range.itemCount * stride
            staging.contents().advanced(by: sourceOffset).copyMemory(
                from: sourceItems.advanced(by: range.firstItem),
                byteCount: length
            )
            copies.append(MetalUploadCopy(
                sourceOffset: sourceOffset,
                destinationOffset: range.firstItem * stride,
                length: length
            ))
            sourceOffset += length
        }
        return MetalPendingUpload(
            stagingBuffer: staging,
            destinationBuffer: destination,
            copies: copies
        )
    }

    private func encodePendingUploads(commandBuffer: MTLCommandBuffer) throws {
        let uploads = [
            pendingItemUpload,
            pendingVisibleIndexUpload,
            pendingSelectionUpload,
            pendingTextInstanceUpload,
            pendingVectorUpload,
            pendingImageInstanceUpload,
        ]
            .compactMap { $0 }
        guard !uploads.isEmpty
                || pendingTextAtlasUpload != nil
                || pendingImageTextureUpload != nil else { return }
        guard let blit = commandBuffer.makeBlitCommandEncoder() else {
            throw MetalSceneRendererError.blitEncoderCreationFailed
        }
        blit.label = "Figmig atomic retained-scene uploads"
        for upload in uploads {
            for copy in upload.copies {
                blit.copy(
                    from: upload.stagingBuffer,
                    sourceOffset: copy.sourceOffset,
                    to: upload.destinationBuffer,
                    destinationOffset: copy.destinationOffset,
                    size: copy.length
                )
            }
        }
        if let atlasUpload = pendingTextAtlasUpload {
            let pageByteCount = atlasUpload.pageSize * atlasUpload.pageSize
            for pageIndex in 0 ..< atlasUpload.pageCount {
                blit.copy(
                    from: atlasUpload.stagingBuffer,
                    sourceOffset: pageIndex * pageByteCount,
                    sourceBytesPerRow: atlasUpload.pageSize,
                    sourceBytesPerImage: pageByteCount,
                    sourceSize: MTLSize(
                        width: atlasUpload.pageSize,
                        height: atlasUpload.pageSize,
                        depth: 1
                    ),
                    to: atlasUpload.destinationTexture,
                    destinationSlice: pageIndex,
                    destinationLevel: 0,
                    destinationOrigin: MTLOrigin(x: 0, y: 0, z: 0)
                )
            }
        }
        if let imageUpload = pendingImageTextureUpload {
            for copy in imageUpload.copies {
                blit.copy(
                    from: imageUpload.stagingBuffer,
                    sourceOffset: copy.sourceOffset,
                    sourceBytesPerRow: copy.sourceBytesPerRow,
                    sourceBytesPerImage: copy.sourceBytesPerRow * copy.height,
                    sourceSize: MTLSize(width: copy.width, height: copy.height, depth: 1),
                    to: copy.texture,
                    destinationSlice: 0,
                    destinationLevel: 0,
                    destinationOrigin: MTLOrigin(x: 0, y: 0, z: 0)
                )
                blit.generateMipmaps(for: copy.texture)
            }
        }
        blit.endEncoding()
        pendingItemUpload = nil
        pendingVisibleIndexUpload = nil
        pendingSelectionUpload = nil
        pendingTextInstanceUpload = nil
        pendingTextAtlasUpload = nil
        pendingVectorUpload = nil
        pendingImageInstanceUpload = nil
        pendingImageTextureUpload = nil
    }

    func makeOffscreenTexture(width: Int, height: Int) throws -> MTLTexture {
        let descriptor = MTLTextureDescriptor.texture2DDescriptor(
            pixelFormat: Self.pixelFormat,
            width: max(width, 1),
            height: max(height, 1),
            mipmapped: false
        )
        descriptor.storageMode = .private
        descriptor.usage = [.renderTarget]
        guard let texture = device.makeTexture(descriptor: descriptor) else {
            throw MetalSceneRendererError.textureCreationFailed
        }
        texture.label = "Figmig benchmark render target"
        return texture
    }

    func renderAndWait(
        texture: MTLTexture,
        camera: NativeCamera,
        backingScale: Float = 1
    ) throws -> MetalFrameMeasurement {
        let submitStarted = DispatchTime.now().uptimeNanoseconds
        let encoded = try encodeFrame(texture: texture, camera: camera, backingScale: backingScale)
        encoded.commandBuffer.commit()
        encoded.commandBuffer.waitUntilCompleted()
        if encoded.commandBuffer.status == .error {
            throw MetalSceneRendererError.commandBufferExecutionFailed(
                encoded.commandBuffer.error?.localizedDescription ?? "unknown GPU error"
            )
        }
        let completed = DispatchTime.now().uptimeNanoseconds
        let gpuSeconds = max(0, encoded.commandBuffer.gpuEndTime - encoded.commandBuffer.gpuStartTime)
        return MetalFrameMeasurement(
            cpuEncodeNanoseconds: encoded.cpuEncodeNanoseconds,
            cpuSubmitToCompleteNanoseconds: completed - submitStarted,
            gpuNanoseconds: UInt64(gpuSeconds * 1_000_000_000)
        )
    }

    func renderChecksum(texture: MTLTexture, camera: NativeCamera) throws -> String {
        _ = try renderAndWait(texture: texture, camera: camera)

        let logicalBytesPerRow = texture.width * 4
        let alignedBytesPerRow = (logicalBytesPerRow + 255) & ~255
        let byteCount = alignedBytesPerRow * texture.height
        guard let readback = device.makeBuffer(length: byteCount, options: .storageModeShared) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        guard let commandBuffer = commandQueue.makeCommandBuffer() else {
            throw MetalSceneRendererError.commandBufferCreationFailed
        }
        guard let blit = commandBuffer.makeBlitCommandEncoder() else {
            throw MetalSceneRendererError.blitEncoderCreationFailed
        }
        blit.copy(
            from: texture,
            sourceSlice: 0,
            sourceLevel: 0,
            sourceOrigin: MTLOrigin(x: 0, y: 0, z: 0),
            sourceSize: MTLSize(width: texture.width, height: texture.height, depth: 1),
            to: readback,
            destinationOffset: 0,
            destinationBytesPerRow: alignedBytesPerRow,
            destinationBytesPerImage: byteCount
        )
        blit.endEncoding()
        commandBuffer.commit()
        commandBuffer.waitUntilCompleted()

        let bytes = readback.contents().assumingMemoryBound(to: UInt8.self)
        var hash: UInt64 = 0xcbf2_9ce4_8422_2325
        for row in 0..<texture.height {
            let rowStart = row * alignedBytesPerRow
            for columnByte in 0..<logicalBytesPerRow {
                hash ^= UInt64(bytes[rowStart + columnByte])
                hash &*= 0x0000_0100_0000_01b3
            }
        }
        return String(format: "%016llx", hash)
    }

    func renderPixelRGBA8(
        texture: MTLTexture,
        camera: NativeCamera,
        x: Int,
        y: Int
    ) throws -> SIMD4<UInt8> {
        precondition(texture.width > 0 && texture.height > 0)
        let sourceX = min(max(x, 0), texture.width - 1)
        let sourceY = min(max(y, 0), texture.height - 1)
        _ = try renderAndWait(texture: texture, camera: camera)

        let bytesPerRow = 256
        guard let readback = device.makeBuffer(length: bytesPerRow, options: .storageModeShared) else {
            throw MetalSceneRendererError.resourceBufferCreationFailed
        }
        guard let commandBuffer = commandQueue.makeCommandBuffer() else {
            throw MetalSceneRendererError.commandBufferCreationFailed
        }
        guard let blit = commandBuffer.makeBlitCommandEncoder() else {
            throw MetalSceneRendererError.blitEncoderCreationFailed
        }
        blit.copy(
            from: texture,
            sourceSlice: 0,
            sourceLevel: 0,
            sourceOrigin: MTLOrigin(x: sourceX, y: sourceY, z: 0),
            sourceSize: MTLSize(width: 1, height: 1, depth: 1),
            to: readback,
            destinationOffset: 0,
            destinationBytesPerRow: bytesPerRow,
            destinationBytesPerImage: bytesPerRow
        )
        blit.endEncoding()
        commandBuffer.commit()
        commandBuffer.waitUntilCompleted()
        if commandBuffer.status == .error {
            throw MetalSceneRendererError.commandBufferExecutionFailed(
                commandBuffer.error?.localizedDescription ?? "pixel readback failed"
            )
        }
        let bgra = readback.contents().assumingMemoryBound(to: UInt8.self)
        return SIMD4(bgra[2], bgra[1], bgra[0], bgra[3])
    }

    private static func makePipeline(
        device: MTLDevice,
        vertex: MTLFunction,
        fragment: MTLFunction,
        label: String,
        supportsIndirectCommands: Bool = false
    ) throws -> MTLRenderPipelineState {
        let descriptor = MTLRenderPipelineDescriptor()
        descriptor.label = label
        descriptor.vertexFunction = vertex
        descriptor.fragmentFunction = fragment
        descriptor.supportIndirectCommandBuffers = supportsIndirectCommands
        descriptor.colorAttachments[0].pixelFormat = pixelFormat
        descriptor.colorAttachments[0].isBlendingEnabled = true
        descriptor.colorAttachments[0].sourceRGBBlendFactor = .one
        descriptor.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
        descriptor.colorAttachments[0].sourceAlphaBlendFactor = .one
        descriptor.colorAttachments[0].destinationAlphaBlendFactor = .oneMinusSourceAlpha
        do {
            return try device.makeRenderPipelineState(descriptor: descriptor)
        } catch {
            throw NSError(
                domain: "io.figmig.macos.metal-pipeline",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "\(label): \(error.localizedDescription)"]
            )
        }
    }

    private static func aligned(_ value: Int, to alignment: Int) -> Int {
        precondition(alignment > 0 && alignment.nonzeroBitCount == 1)
        return (value + alignment - 1) & ~(alignment - 1)
    }

    private static func makeShaderLibrary(device: MTLDevice) throws -> MTLLibrary {
        if let metallib = Bundle.main.url(forResource: "FigmigShaders", withExtension: "metallib"),
           let library = try? device.makeLibrary(URL: metallib) {
            return library
        }

        let candidateURLs = [
            Bundle.module.url(forResource: "SceneShaders", withExtension: "metal", subdirectory: "Shaders"),
            Bundle.module.url(forResource: "SceneShaders", withExtension: "metal"),
        ].compactMap { $0 }
        for sourceURL in candidateURLs {
            if let source = try? String(contentsOf: sourceURL, encoding: .utf8),
               let library = try? device.makeLibrary(source: source, options: nil) {
                return library
            }
        }
        throw MetalSceneRendererError.shaderLibraryMissing
    }
}
