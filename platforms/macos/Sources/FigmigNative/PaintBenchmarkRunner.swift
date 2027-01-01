import Darwin
import Foundation
import Metal

private struct PaintBenchmarkDistribution: Codable {
    let p50Milliseconds: Double
    let p95Milliseconds: Double
    let p99Milliseconds: Double
    let maximumMilliseconds: Double
    let sampleCount: Int

    init(_ samples: [UInt64]) {
        let sorted = samples.sorted()
        sampleCount = sorted.count
        p50Milliseconds = Self.percentile(sorted, 0.50)
        p95Milliseconds = Self.percentile(sorted, 0.95)
        p99Milliseconds = Self.percentile(sorted, 0.99)
        maximumMilliseconds = Double(sorted.last ?? 0) / 1_000_000
    }

    private static func percentile(_ sorted: [UInt64], _ fraction: Double) -> Double {
        guard !sorted.isEmpty else { return 0 }
        let index = min(sorted.count - 1, max(0, Int(ceil(Double(sorted.count) * fraction)) - 1))
        return Double(sorted[index]) / 1_000_000
    }
}

private struct NativePaintBenchmarkReport: Codable {
    let schemaVersion: Int
    let generatedAt: String
    let workload: String
    let measurementState: String
    let machineModel: String
    let operatingSystem: String
    let metalDevice: String
    let manifestBytes: Int
    let pageIndex: Int
    let logicalNodeCount: Int
    let supportedPaintItemCount: Int
    let visiblePaintItemCount: Int
    let visibleAnalyticItemCount: Int
    let textNodeCount: Int
    let glyphInstanceCount: Int
    let vectorNodeCount: Int
    let vectorTriangleCount: Int
    let paintRunCount: Int
    let paintEncodingMode: String
    let indirectPaintRunThreshold: Int
    let meanVisibleItemsPerRun: Double
    let retainedMetalBytes: Int
    let residentProcessBytes: UInt64
    let manifestLoadMilliseconds: Double
    let textBuildMilliseconds: Double
    let vectorBuildMilliseconds: Double
    let finalPaintScheduleBuildMilliseconds: Double
    let indirectCommandBuildMilliseconds: Double
    let firstUploadAndRenderMilliseconds: Double
    let steadyCPUEncoding: PaintBenchmarkDistribution
    let steadyGPURendering: PaintBenchmarkDistribution
    let steadySubmitToComplete: PaintBenchmarkDistribution
    let renderChecksum: String
    let decisionBoundary: String
}

public enum FigmigPaintBenchmarkCLI {
    public static func run(arguments: [String]) throws -> Int32 {
        let manifestPath = value(after: "--paint-manifest", arguments: arguments)
        let stressItemCount = value(after: "--paint-stress-items", arguments: arguments)
            .flatMap(Int.init)
        guard manifestPath != nil || stressItemCount != nil else {
            throw NativeDocumentCoreError.manifestRejected(
                "--paint-manifest requires a path, or use --paint-stress-items"
            )
        }
        let pageIndex = stressItemCount == nil
            ? value(after: "--page-index", arguments: arguments).flatMap(Int.init) ?? 0
            : 0
        let frameSamples = max(
            20,
            value(after: "--metal-samples", arguments: arguments).flatMap(Int.init) ?? 120
        )
        let outputPath = value(after: "--output", arguments: arguments)
        let indirectPaintRunThreshold = max(
            value(after: "--paint-icb-threshold", arguments: arguments).flatMap(Int.init)
                ?? MetalSceneRenderer.defaultIndirectPaintRunThreshold,
            1
        )
        let loadStarted = DispatchTime.now().uptimeNanoseconds
        let core: NativeDocumentCore
        let manifestBytes: Int
        let workload: String
        if let stressItemCount {
            let boundedCount = min(max(stressItemCount, 3), 100_000)
            let data = stressManifest(itemCount: boundedCount)
            manifestBytes = data.count
            workload = "synthetic maximally interleaved analytic/vector/text: \(boundedCount) items"
            core = try NativeDocumentCore(manifestData: data)
        } else if let manifestPath {
            let manifestURL = URL(fileURLWithPath: manifestPath)
            manifestBytes = (try FileManager.default.attributesOfItem(
                atPath: manifestURL.path
            )[.size] as? NSNumber)?.intValue ?? 0
            workload = "real converter manifest"
            core = try NativeDocumentCore(manifestURL: manifestURL)
        } else {
            preconditionFailure("validated paint benchmark source disappeared")
        }
        guard core.activatePage(at: pageIndex) || pageIndex == 0 else {
            throw NativeDocumentCoreError.manifestRejected("page index \(pageIndex) is unavailable")
        }
        let manifestLoadNanoseconds = DispatchTime.now().uptimeNanoseconds - loadStarted

        let textSnapshot = try core.textLayoutSnapshot()
        let textStarted = DispatchTime.now().uptimeNanoseconds
        let textScene = try NativeMetalTextSceneBuilder().build(
            inputs: textSnapshot.inputs,
            revision: textSnapshot.revision,
            topologyRevision: textSnapshot.topologyRevision
        )
        let textNanoseconds = DispatchTime.now().uptimeNanoseconds - textStarted

        let vectorJob = try core.makeVectorMeshJob(tolerance: 0.1)
        let vectorStarted = DispatchTime.now().uptimeNanoseconds
        let vectorMesh = try vectorJob.tessellate()
        let vectorNanoseconds = DispatchTime.now().uptimeNanoseconds - vectorStarted

        guard let device = MTLCreateSystemDefaultDevice() else {
            throw MetalSceneRendererError.noMetalDevice
        }
        let renderer = try MetalSceneRenderer(
            device: device,
            indirectPaintRunThreshold: indirectPaintRunThreshold
        )
        let camera = fittedCamera(core: core, width: 1_440, height: 900)
        var visiblePaintItemCount = 0
        core.withFramePacket(camera: camera) { packet in
            visiblePaintItemCount = packet.visiblePaintCount
            renderer.updateScene(packet)
        }
        try renderer.updateTextScene(textScene)
        try renderer.updateVectorScene(vectorMesh)
        guard renderer.waitForIndirectPaintPreparation(timeout: 10) else {
            throw MetalSceneRendererError.indirectPaintPreparationFailed
        }

        let texture = try renderer.makeOffscreenTexture(width: 1_440, height: 900)
        let firstStarted = DispatchTime.now().uptimeNanoseconds
        _ = try renderer.renderAndWait(texture: texture, camera: camera)
        let firstNanoseconds = DispatchTime.now().uptimeNanoseconds - firstStarted
        for _ in 0 ..< 8 {
            _ = try renderer.renderAndWait(texture: texture, camera: camera)
        }

        var cpuEncode: [UInt64] = []
        var gpuRender: [UInt64] = []
        var submit: [UInt64] = []
        cpuEncode.reserveCapacity(frameSamples)
        gpuRender.reserveCapacity(frameSamples)
        submit.reserveCapacity(frameSamples)
        for _ in 0 ..< frameSamples {
            let measurement = try renderer.renderAndWait(texture: texture, camera: camera)
            cpuEncode.append(measurement.cpuEncodeNanoseconds)
            gpuRender.append(measurement.gpuNanoseconds)
            submit.append(measurement.cpuSubmitToCompleteNanoseconds)
        }

        let stats = core.statistics
        let runCount = renderer.retainedPaintRunCount
        let report = NativePaintBenchmarkReport(
            schemaVersion: 3,
            generatedAt: ISO8601DateFormatter().string(from: Date()),
            workload: workload,
            measurementState: "release; fitted full-page camera; eight GPU warmups; hybrid direct/ICB ordered encoding",
            machineModel: paintSysctlString("hw.model") ?? "unknown",
            operatingSystem: ProcessInfo.processInfo.operatingSystemVersionString,
            metalDevice: device.name,
            manifestBytes: manifestBytes,
            pageIndex: pageIndex,
            logicalNodeCount: stats.logicalNodeCount,
            supportedPaintItemCount: stats.paintItemCount,
            visiblePaintItemCount: visiblePaintItemCount,
            visibleAnalyticItemCount: renderer.retainedItemCount,
            textNodeCount: textScene.ranges.count,
            glyphInstanceCount: textScene.instances.count,
            vectorNodeCount: vectorMesh.ranges.count,
            vectorTriangleCount: vectorMesh.vertices.count / 3,
            paintRunCount: runCount,
            paintEncodingMode: renderer.paintEncodingMode,
            indirectPaintRunThreshold: indirectPaintRunThreshold,
            meanVisibleItemsPerRun: Double(visiblePaintItemCount) / Double(max(runCount, 1)),
            retainedMetalBytes: renderer.retainedBytes,
            residentProcessBytes: paintResidentMemoryBytes(),
            manifestLoadMilliseconds: Double(manifestLoadNanoseconds) / 1_000_000,
            textBuildMilliseconds: Double(textNanoseconds) / 1_000_000,
            vectorBuildMilliseconds: Double(vectorNanoseconds) / 1_000_000,
            finalPaintScheduleBuildMilliseconds: Double(
                renderer.lastPaintScheduleBuildNanoseconds
            ) / 1_000_000,
            indirectCommandBuildMilliseconds: Double(
                renderer.lastIndirectPaintBuildNanoseconds
            ) / 1_000_000,
            firstUploadAndRenderMilliseconds: Double(firstNanoseconds) / 1_000_000,
            steadyCPUEncoding: PaintBenchmarkDistribution(cpuEncode),
            steadyGPURendering: PaintBenchmarkDistribution(gpuRender),
            steadySubmitToComplete: PaintBenchmarkDistribution(submit),
            renderChecksum: try renderer.renderChecksum(texture: texture, camera: camera),
            decisionBoundary: "Direct encoding is used below 2048 visible paint runs; revision-built ICB encoding is used at or above that measured crossover. Re-benchmark the threshold on each supported Apple Silicon performance tier."
        )

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        let data = try encoder.encode(report)
        if let outputPath {
            let outputURL = URL(fileURLWithPath: outputPath)
            try FileManager.default.createDirectory(
                at: outputURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            try data.write(to: outputURL, options: .atomic)
            Swift.print("Paint benchmark JSON: \(outputURL.path)")
        } else if let json = String(data: data, encoding: .utf8) {
            Swift.print(json)
        }
        return 0
    }

    private static func fittedCamera(
        core: NativeDocumentCore,
        width: Float,
        height: Float
    ) -> NativeCamera {
        var camera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: width,
            viewportHeight: height,
            scale: 1,
            overscanPoints: 0
        )
        var bounds = NativeBounds(minX: 0, minY: 0, maxX: 1, maxY: 1)
        core.withFramePacket(camera: camera) { bounds = $0.documentBounds }
        camera.scale = min(max(min(
            (width - 80) / max(bounds.width, 1),
            (height - 80) / max(bounds.height, 1)
        ), 0.000_1), 16)
        camera.originX = bounds.minX - max(0, width / camera.scale - bounds.width) * 0.5
        camera.originY = bounds.minY - max(0, height / camera.scale - bounds.height) * 0.5
        return camera
    }

    private static func value(after name: String, arguments: [String]) -> String? {
        guard let index = arguments.firstIndex(of: name),
              arguments.indices.contains(index + 1) else { return nil }
        return arguments[index + 1]
    }

    private static func stressManifest(itemCount: Int) -> Data {
        var json = #"{"schemaVersion":1,"pages":[{"id":"p","name":"Paint stress"}],"nodes":[{"id":"p","type":"CANVAS","name":"Paint stress","visible":true}"#
        json.reserveCapacity(itemCount * 420)
        for index in 0 ..< itemCount {
            let column = index % 200
            let row = index / 200
            let x = column * 14
            let y = row * 14
            json += ","
            switch index % 3 {
            case 0:
                json += #"{"id":"a"# + String(index)
                    + #"","pageId":"p","parentId":"p","index":"# + String(index + 1)
                    + #", "type":"RECTANGLE","x":"# + String(x)
                    + #", "y":"# + String(y)
                    + #", "width":12,"height":12,"fills":[{"type":"SOLID","color":"rgba(245,70,110,1)"}]}"#
            case 1:
                json += #"{"id":"v"# + String(index)
                    + #"","pageId":"p","parentId":"p","index":"# + String(index + 1)
                    + #", "type":"VECTOR","localWidth":12,"localHeight":12,"absoluteTransform":{"m00":1,"m01":0,"m02":"#
                    + String(x) + #", "m10":0,"m11":1,"m12":"# + String(y)
                    + #"},"fills":[{"type":"SOLID","color":"rgba(40,210,170,1)"}],"vectorPaths":[{"windingRule":"NONZERO","svgPath":"M 0 0 L 12 0 L 6 12 Z"}]}"#
            default:
                json += #"{"id":"t"# + String(index)
                    + #"","pageId":"p","parentId":"p","index":"# + String(index + 1)
                    + #", "type":"TEXT","text":"A","fontFamily":".AppleSystemUIFont","fontWeight":500,"fontSize":10,"lineHeight":12,"lineHeightUnit":"PIXELS","localWidth":12,"localHeight":12,"absoluteTransform":{"m00":1,"m01":0,"m02":"#
                    + String(x) + #", "m10":0,"m11":1,"m12":"# + String(y)
                    + #"},"fills":[{"type":"SOLID","color":"rgba(255,255,255,1)"}]}"#
            }
        }
        json += #"],"imageMap":{}}"#
        return Data(json.utf8)
    }
}

private func paintSysctlString(_ name: String) -> String? {
    var size = 0
    guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 1 else { return nil }
    var value = [CChar](repeating: 0, count: size)
    guard sysctlbyname(name, &value, &size, nil, 0) == 0 else { return nil }
    return String(cString: value)
}

private func paintResidentMemoryBytes() -> UInt64 {
    var info = mach_task_basic_info()
    var count = mach_msg_type_number_t(
        MemoryLayout<mach_task_basic_info_data_t>.size / MemoryLayout<natural_t>.size
    )
    let result = withUnsafeMutablePointer(to: &info) { pointer in
        pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { rebound in
            task_info(
                mach_task_self_,
                task_flavor_t(MACH_TASK_BASIC_INFO),
                rebound,
                &count
            )
        }
    }
    return result == KERN_SUCCESS ? UInt64(info.resident_size) : 0
}
