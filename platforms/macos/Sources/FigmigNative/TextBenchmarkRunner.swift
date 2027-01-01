import AppKit
import Darwin
import Foundation
import Metal

private struct TextBenchmarkDistribution: Codable {
    let p50Milliseconds: Double
    let p95Milliseconds: Double
    let p99Milliseconds: Double
    let maximumMilliseconds: Double
    let sampleCount: Int

    init(_ values: [UInt64]) {
        let sorted = values.sorted()
        sampleCount = sorted.count
        p50Milliseconds = Self.percentile(sorted, 0.50)
        p95Milliseconds = Self.percentile(sorted, 0.95)
        p99Milliseconds = Self.percentile(sorted, 0.99)
        maximumMilliseconds = Double(sorted.last ?? 0) / 1_000_000
    }

    private static func percentile(_ sorted: [UInt64], _ percentile: Double) -> Double {
        guard !sorted.isEmpty else { return 0 }
        let index = min(
            sorted.count - 1,
            max(0, Int(ceil(Double(sorted.count) * percentile)) - 1)
        )
        return Double(sorted[index]) / 1_000_000
    }
}

private struct NativeTextBenchmarkReport: Codable {
    let schemaVersion: Int
    let generatedAt: String
    let measurementState: String
    let machineModel: String
    let operatingSystem: String
    let metalDevice: String
    let manifestBytes: Int
    let pageIndex: Int
    let logicalNodeCount: Int
    let textLayoutItemCount: Int
    let glyphInstanceCount: Int
    let uniqueCoverageGlyphCount: Int
    let unsupportedColorGlyphCount: Int
    let atlasPageSize: Int
    let atlasPageCount: Int
    let atlasBytes: Int
    let instanceBytes: Int
    let retainedMetalBytes: Int
    let residentProcessBytes: UInt64
    let manifestLoadMilliseconds: Double
    let typedBatchProjectionMilliseconds: Double
    let coldCoreTextAndAtlasMilliseconds: Double
    let warmCoreTextAndAtlas: TextBenchmarkDistribution
    let cpuTextUploadMilliseconds: Double
    let firstUploadAndRenderMilliseconds: Double
    let steadyCPUEncoding: TextBenchmarkDistribution
    let steadyGPURendering: TextBenchmarkDistribution
    let steadySubmitToComplete: TextBenchmarkDistribution
    let renderChecksum: String
    let limitation: String
}

public enum FigmigTextBenchmarkCLI {
    public static func run(arguments: [String]) throws -> Int32 {
        guard let manifestPath = value(after: "--text-manifest", arguments: arguments) else {
            throw NativeDocumentCoreError.manifestRejected("--text-manifest requires a path")
        }
        let pageIndex = value(after: "--page-index", arguments: arguments).flatMap(Int.init) ?? 0
        let buildSamples = max(
            3,
            value(after: "--text-build-samples", arguments: arguments).flatMap(Int.init) ?? 5
        )
        let frameSamples = max(
            5,
            value(after: "--metal-samples", arguments: arguments).flatMap(Int.init) ?? 40
        )
        let outputPath = value(after: "--output", arguments: arguments)
        let manifestURL = URL(fileURLWithPath: manifestPath)
        let manifestBytes = (try FileManager.default.attributesOfItem(
            atPath: manifestURL.path
        )[.size] as? NSNumber)?.intValue ?? 0

        let loadStarted = DispatchTime.now().uptimeNanoseconds
        let core = try NativeDocumentCore(manifestURL: manifestURL)
        guard core.activatePage(at: pageIndex) || pageIndex == 0 else {
            throw NativeDocumentCoreError.manifestRejected("page index \(pageIndex) is unavailable")
        }
        let manifestLoadNanoseconds = DispatchTime.now().uptimeNanoseconds - loadStarted

        let projectionStarted = DispatchTime.now().uptimeNanoseconds
        let inputs = try core.textLayoutInputs()
        let projectionNanoseconds = DispatchTime.now().uptimeNanoseconds - projectionStarted
        let builder = NativeMetalTextSceneBuilder()
        let coldStarted = DispatchTime.now().uptimeNanoseconds
        var preparedText = try builder.build(inputs: inputs)
        let coldBuildNanoseconds = DispatchTime.now().uptimeNanoseconds - coldStarted

        var warmBuildNanoseconds: [UInt64] = []
        warmBuildNanoseconds.reserveCapacity(buildSamples)
        for _ in 0 ..< buildSamples {
            let started = DispatchTime.now().uptimeNanoseconds
            preparedText = try builder.build(inputs: inputs)
            warmBuildNanoseconds.append(DispatchTime.now().uptimeNanoseconds - started)
        }

        guard let device = MTLCreateSystemDefaultDevice() else {
            throw MetalSceneRendererError.noMetalDevice
        }
        let renderer = try MetalSceneRenderer(device: device)
        let camera = fittedCamera(core: core, width: 1_440, height: 900)
        core.withFramePacket(camera: camera) { renderer.updateScene($0) }
        let uploadStarted = DispatchTime.now().uptimeNanoseconds
        try renderer.updateTextScene(preparedText)
        let uploadNanoseconds = DispatchTime.now().uptimeNanoseconds - uploadStarted
        let texture = try renderer.makeOffscreenTexture(width: 1_440, height: 900)
        let firstStarted = DispatchTime.now().uptimeNanoseconds
        _ = try renderer.renderAndWait(texture: texture, camera: camera)
        let firstFrameNanoseconds = DispatchTime.now().uptimeNanoseconds - firstStarted
        for _ in 0 ..< 5 {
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
        let report = NativeTextBenchmarkReport(
            schemaVersion: 1,
            generatedAt: ISO8601DateFormatter().string(from: Date()),
            measurementState: "release; cold build once, then warm full rebuilds; five GPU warmups",
            machineModel: textSysctlString("hw.model") ?? "unknown",
            operatingSystem: ProcessInfo.processInfo.operatingSystemVersionString,
            metalDevice: device.name,
            manifestBytes: manifestBytes,
            pageIndex: pageIndex,
            logicalNodeCount: stats.logicalNodeCount,
            textLayoutItemCount: inputs.count,
            glyphInstanceCount: preparedText.instances.count,
            uniqueCoverageGlyphCount: preparedText.uniqueCoverageGlyphCount,
            unsupportedColorGlyphCount: preparedText.unsupportedColorGlyphCount,
            atlasPageSize: preparedText.atlasPageSize,
            atlasPageCount: preparedText.atlasPages.count,
            atlasBytes: preparedText.atlasByteCount,
            instanceBytes: preparedText.instanceByteCount,
            retainedMetalBytes: renderer.retainedBytes,
            residentProcessBytes: textResidentMemoryBytes(),
            manifestLoadMilliseconds: Double(manifestLoadNanoseconds) / 1_000_000,
            typedBatchProjectionMilliseconds: Double(projectionNanoseconds) / 1_000_000,
            coldCoreTextAndAtlasMilliseconds: Double(coldBuildNanoseconds) / 1_000_000,
            warmCoreTextAndAtlas: TextBenchmarkDistribution(warmBuildNanoseconds),
            cpuTextUploadMilliseconds: Double(uploadNanoseconds) / 1_000_000,
            firstUploadAndRenderMilliseconds: Double(firstFrameNanoseconds) / 1_000_000,
            steadyCPUEncoding: TextBenchmarkDistribution(cpuEncode),
            steadyGPURendering: TextBenchmarkDistribution(gpuRender),
            steadySubmitToComplete: TextBenchmarkDistribution(submit),
            renderChecksum: try renderer.renderChecksum(texture: texture, camera: camera),
            limitation: "All active-page glyphs are drawn; unified paint order, viewport culling, color fonts, zoom buckets, and paired visual correctness are not yet implemented."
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
            Swift.print("Text benchmark JSON: \(outputURL.path)")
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
        var probe = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: width,
            viewportHeight: height,
            scale: 1,
            overscanPoints: 0
        )
        var bounds = NativeBounds(minX: 0, minY: 0, maxX: 1, maxY: 1)
        core.withFramePacket(camera: probe) { bounds = $0.documentBounds }
        let scale = min(
            (width - 80) / max(bounds.width, 1),
            (height - 80) / max(bounds.height, 1)
        )
        probe.scale = min(max(scale, 0.000_1), 16)
        probe.originX = bounds.minX - max(0, width / probe.scale - bounds.width) * 0.5
        probe.originY = bounds.minY - max(0, height / probe.scale - bounds.height) * 0.5
        return probe
    }

    private static func value(after name: String, arguments: [String]) -> String? {
        guard let index = arguments.firstIndex(of: name),
              arguments.indices.contains(index + 1) else { return nil }
        return arguments[index + 1]
    }
}

private func textSysctlString(_ name: String) -> String? {
    var size = 0
    guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 1 else { return nil }
    var value = [CChar](repeating: 0, count: size)
    guard sysctlbyname(name, &value, &size, nil, 0) == 0 else { return nil }
    return String(cString: value)
}

private func textResidentMemoryBytes() -> UInt64 {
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
