import AppKit
import Darwin
import Foundation
import Metal

private struct BenchmarkDistribution: Codable {
    let p50Milliseconds: Double
    let p95Milliseconds: Double
    let p99Milliseconds: Double
    let maximumMilliseconds: Double
    let sampleCount: Int

    init(nanoseconds: [UInt64]) {
        let sorted = nanoseconds.sorted()
        sampleCount = sorted.count
        p50Milliseconds = Self.value(sorted, percentile: 0.50)
        p95Milliseconds = Self.value(sorted, percentile: 0.95)
        p99Milliseconds = Self.value(sorted, percentile: 0.99)
        maximumMilliseconds = Double(sorted.last ?? 0) / 1_000_000
    }

    private static func value(_ sorted: [UInt64], percentile: Double) -> Double {
        guard !sorted.isEmpty else { return 0 }
        let index = min(
            sorted.count - 1,
            max(0, Int(ceil(Double(sorted.count) * percentile)) - 1)
        )
        return Double(sorted[index]) / 1_000_000
    }
}

private struct BenchmarkCaseResult: Codable {
    let name: String
    let logicalNodeCount: Int
    let targetVisibleCount: Int
    let measuredVisibleCount: Int
    let sceneRevision: UInt64
    let generationMilliseconds: Double
    let renderItemBytes: Int
    let spatialIndexBytes: Int
    let scratchCapacityBytes: Int
    let bytesPerLogicalNode: Double
    let culling: BenchmarkDistribution
    let hitTesting: BenchmarkDistribution
    let cpuMetalEncoding: BenchmarkDistribution
    let gpuRendering: BenchmarkDistribution
    let submitToComplete: BenchmarkDistribution
    let renderChecksum: String
    let retainedMetalBytes: Int
    let residentProcessBytes: UInt64
}

private struct BenchmarkMachine: Codable {
    let model: String
    let architecture: String
    let operatingSystem: String
    let physicalMemoryBytes: UInt64
    let metalDevice: String
    let recommendedWorkingSetBytes: UInt64
    let lowPowerMode: Bool
    let displayMaximumFramesPerSecond: Int?
}

private struct BenchmarkBuild: Codable {
    let configuration: String
    let gitCommit: String
    let gitDirty: Bool
    let rustCompiler: String
    let swiftCompiler: String
    let shaderSHA256: String
}

private struct BenchmarkReport: Codable {
    let schemaVersion: Int
    let generatedAt: String
    let mode: String
    let measurementState: String
    let machine: BenchmarkMachine
    let build: BenchmarkBuild
    let cullSamplesPerCase: Int
    let hitTestSamplesPerCase: Int
    let metalSamplesPerCase: Int
    let cases: [BenchmarkCaseResult]
}

private struct BenchmarkCase {
    let name: String
    let logicalNodeCount: Int
    let targetVisibleCount: Int
}

public enum FigmigBenchmarkCLI {
    public static func run(arguments: [String]) throws -> Int32 {
        let cullSamples = integerArgument("--cull-samples", arguments: arguments) ?? 120
        let hitSamples = integerArgument("--hit-samples", arguments: arguments) ?? 2_000
        let metalSamples = integerArgument("--metal-samples", arguments: arguments) ?? 40
        let outputPath = stringArgument("--output", arguments: arguments)
        let quick = arguments.contains("--quick")

        let cases = quick
            ? [BenchmarkCase(name: "10k-analytic", logicalNodeCount: 10_000, targetVisibleCount: 10_000)]
            : [
                BenchmarkCase(name: "10k-analytic", logicalNodeCount: 10_000, targetVisibleCount: 10_000),
                BenchmarkCase(name: "100k-analytic", logicalNodeCount: 100_000, targetVisibleCount: 100_000),
                BenchmarkCase(name: "1m-logical-20k-visible", logicalNodeCount: 1_000_000, targetVisibleCount: 20_000),
            ]

        guard let device = MTLCreateSystemDefaultDevice() else {
            throw MetalSceneRendererError.noMetalDevice
        }
        let renderer = try MetalSceneRenderer(device: device)
        let texture = try renderer.makeOffscreenTexture(width: 1440, height: 900)

        var results: [BenchmarkCaseResult] = []
        for benchmarkCase in cases {
            let result = try runCase(
                benchmarkCase,
                renderer: renderer,
                texture: texture,
                cullSamples: max(cullSamples, 5),
                hitSamples: max(hitSamples, 20),
                metalSamples: max(metalSamples, 5)
            )
            results.append(result)
            printSummary(result)
        }

        let report = BenchmarkReport(
            schemaVersion: 2,
            generatedAt: ISO8601DateFormatter().string(from: Date()),
            mode: quick ? "quick" : "full",
            measurementState: "release steady-state after five warmup frames per case",
            machine: BenchmarkMachine(
                model: sysctlString("hw.model") ?? "unknown",
                architecture: architectureName,
                operatingSystem: ProcessInfo.processInfo.operatingSystemVersionString,
                physicalMemoryBytes: ProcessInfo.processInfo.physicalMemory,
                metalDevice: device.name,
                recommendedWorkingSetBytes: device.recommendedMaxWorkingSetSize,
                lowPowerMode: ProcessInfo.processInfo.isLowPowerModeEnabled,
                displayMaximumFramesPerSecond: NSScreen.main?.maximumFramesPerSecond
            ),
            build: benchmarkBuildMetadata(),
            cullSamplesPerCase: max(cullSamples, 5),
            hitTestSamplesPerCase: max(hitSamples, 20),
            metalSamplesPerCase: max(metalSamples, 5),
            cases: results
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
            Swift.print("Benchmark JSON: \(outputURL.path)")
        } else if let json = String(data: data, encoding: .utf8) {
            Swift.print(json)
        }
        return 0
    }

    private static func runCase(
        _ benchmarkCase: BenchmarkCase,
        renderer: MetalSceneRenderer,
        texture: MTLTexture,
        cullSamples: Int,
        hitSamples: Int,
        metalSamples: Int
    ) throws -> BenchmarkCaseResult {
        let generationStarted = DispatchTime.now().uptimeNanoseconds
        let core = NativeDocumentCore(
            syntheticNodeCount: benchmarkCase.logicalNodeCount,
            seed: 0xF16A_1C
        )
        let generationNanoseconds = DispatchTime.now().uptimeNanoseconds - generationStarted

        var probeCamera = NativeCamera(
            originX: 0,
            originY: 0,
            viewportWidth: 1,
            viewportHeight: 1,
            scale: 1,
            overscanPoints: 0
        )
        var documentBounds = NativeBounds(minX: 0, minY: 0, maxX: 1, maxY: 1)
        core.withFramePacket(camera: probeCamera) { packet in
            documentBounds = packet.documentBounds
        }

        let camera = cameraForTargetVisibleCount(
            benchmarkCase.targetVisibleCount,
            documentBounds: documentBounds,
            viewportWidth: 1440,
            viewportHeight: 900
        )
        probeCamera = camera

        for _ in 0..<5 {
            core.withFramePacket(camera: probeCamera) { _ in }
        }

        var cullDurations: [UInt64] = []
        cullDurations.reserveCapacity(cullSamples)
        var measuredVisibleCount = 0
        for sample in 0..<cullSamples {
            let shifted = shiftedCamera(
                camera,
                documentBounds: documentBounds,
                sample: sample
            )
            let started = DispatchTime.now().uptimeNanoseconds
            core.withFramePacket(camera: shifted) { packet in
                measuredVisibleCount = packet.visibleCount
            }
            cullDurations.append(DispatchTime.now().uptimeNanoseconds - started)
        }

        var hitDurations: [UInt64] = []
        hitDurations.reserveCapacity(hitSamples)
        for sample in 0..<hitSamples {
            let fractionX = Float((sample * 97) % 10_000) / 10_000
            let fractionY = Float((sample * 193) % 10_000) / 10_000
            let x = documentBounds.minX + documentBounds.width * fractionX
            let y = documentBounds.minY + documentBounds.height * fractionY
            let started = DispatchTime.now().uptimeNanoseconds
            _ = core.hitTest(worldX: x, worldY: y)
            hitDurations.append(DispatchTime.now().uptimeNanoseconds - started)
        }

        core.withFramePacket(camera: camera) { packet in
            measuredVisibleCount = packet.visibleCount
            renderer.updateScene(packet)
        }
        for _ in 0..<5 {
            _ = try renderer.renderAndWait(texture: texture, camera: camera)
        }

        var cpuEncodeDurations: [UInt64] = []
        var gpuDurations: [UInt64] = []
        var submitDurations: [UInt64] = []
        cpuEncodeDurations.reserveCapacity(metalSamples)
        gpuDurations.reserveCapacity(metalSamples)
        submitDurations.reserveCapacity(metalSamples)
        for _ in 0..<metalSamples {
            let measurement = try renderer.renderAndWait(texture: texture, camera: camera)
            cpuEncodeDurations.append(measurement.cpuEncodeNanoseconds)
            gpuDurations.append(measurement.gpuNanoseconds)
            submitDurations.append(measurement.cpuSubmitToCompleteNanoseconds)
        }
        let stats = core.statistics
        let ownedBytes = stats.renderItemBytes + stats.spatialIndexBytes
        let measuredResidentBytes = residentMemoryBytes()
        let renderChecksum = try renderer.renderChecksum(texture: texture, camera: camera)
        return BenchmarkCaseResult(
            name: benchmarkCase.name,
            logicalNodeCount: benchmarkCase.logicalNodeCount,
            targetVisibleCount: benchmarkCase.targetVisibleCount,
            measuredVisibleCount: measuredVisibleCount,
            sceneRevision: stats.revision,
            generationMilliseconds: Double(generationNanoseconds) / 1_000_000,
            renderItemBytes: stats.renderItemBytes,
            spatialIndexBytes: stats.spatialIndexBytes,
            scratchCapacityBytes: stats.scratchCapacityBytes,
            bytesPerLogicalNode: Double(ownedBytes) / Double(max(benchmarkCase.logicalNodeCount, 1)),
            culling: BenchmarkDistribution(nanoseconds: cullDurations),
            hitTesting: BenchmarkDistribution(nanoseconds: hitDurations),
            cpuMetalEncoding: BenchmarkDistribution(nanoseconds: cpuEncodeDurations),
            gpuRendering: BenchmarkDistribution(nanoseconds: gpuDurations),
            submitToComplete: BenchmarkDistribution(nanoseconds: submitDurations),
            renderChecksum: renderChecksum,
            retainedMetalBytes: renderer.retainedBytes,
            residentProcessBytes: measuredResidentBytes
        )
    }

    private static func cameraForTargetVisibleCount(
        _ target: Int,
        documentBounds: NativeBounds,
        viewportWidth: Float,
        viewportHeight: Float
    ) -> NativeCamera {
        let clampedTarget = max(target, 1)
        let aspect = viewportWidth / max(viewportHeight, 1)
        let targetColumns = max(1, Int(sqrt(Double(clampedTarget) * Double(aspect))))
        let targetRows = max(1, Int(ceil(Double(clampedTarget) / Double(targetColumns))))
        let targetWorldWidth = min(documentBounds.width, Float(targetColumns) * 56)
        let targetWorldHeight = min(documentBounds.height, Float(targetRows) * 56)
        let scale = min(
            viewportWidth / max(targetWorldWidth, 1),
            viewportHeight / max(targetWorldHeight, 1)
        )
        return NativeCamera(
            originX: documentBounds.minX,
            originY: documentBounds.minY,
            viewportWidth: viewportWidth,
            viewportHeight: viewportHeight,
            scale: max(scale, 0.000_001),
            overscanPoints: 0
        )
    }

    private static func shiftedCamera(
        _ camera: NativeCamera,
        documentBounds: NativeBounds,
        sample: Int
    ) -> NativeCamera {
        var shifted = camera
        let visible = camera.visibleWorldBounds
        let maxOffsetX = max(0, documentBounds.width - visible.width)
        let maxOffsetY = max(0, documentBounds.height - visible.height)
        let phaseX = Float((sample * 37) % 101) / 100
        let phaseY = Float((sample * 61) % 101) / 100
        shifted.originX = documentBounds.minX + maxOffsetX * phaseX
        shifted.originY = documentBounds.minY + maxOffsetY * phaseY
        return shifted
    }

    private static func printSummary(_ result: BenchmarkCaseResult) {
        let timing = String(
            format: "build %.2f ms | cull p95 %.3f ms | hit p95 %.3f ms | encode p95 %.3f ms | GPU p95 %.3f ms | %.1f B/node",
            result.generationMilliseconds,
            result.culling.p95Milliseconds,
            result.hitTesting.p95Milliseconds,
            result.cpuMetalEncoding.p95Milliseconds,
            result.gpuRendering.p95Milliseconds,
            result.bytesPerLogicalNode
        )
        Swift.print(
            "\(result.name): \(result.logicalNodeCount) logical / "
                + "\(result.measuredVisibleCount) visible | \(timing)"
        )
    }

    private static func integerArgument(_ name: String, arguments: [String]) -> Int? {
        stringArgument(name, arguments: arguments).flatMap(Int.init)
    }

    private static func stringArgument(_ name: String, arguments: [String]) -> String? {
        guard let index = arguments.firstIndex(of: name), arguments.indices.contains(index + 1) else {
            return nil
        }
        return arguments[index + 1]
    }
}

private func benchmarkBuildMetadata() -> BenchmarkBuild {
    let macOSDirectory = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent()
        .deletingLastPathComponent()
        .deletingLastPathComponent()
    let repositoryRoot = commandOutput(
        executable: "/usr/bin/git",
        arguments: ["-C", macOSDirectory.path, "rev-parse", "--show-toplevel"]
    )
    let gitCommit = repositoryRoot.flatMap { root in
        commandOutput(
            executable: "/usr/bin/git",
            arguments: ["-C", root, "rev-parse", "HEAD"]
        )
    } ?? "unknown"
    let dirtyOutput = repositoryRoot.flatMap { root in
        commandOutput(
            executable: "/usr/bin/git",
            arguments: ["-C", root, "status", "--porcelain", "--", "platforms/macos"]
        )
    }
    let shaderPath = macOSDirectory
        .appendingPathComponent("Sources/FigmigNative/Shaders/SceneShaders.metal")
        .path
    let shaderSHA256 = commandOutput(
        executable: "/usr/bin/shasum",
        arguments: ["-a", "256", shaderPath]
    )?.split(separator: " ").first.map(String.init) ?? "unknown"

    #if DEBUG
    let configuration = "debug"
    #else
    let configuration = "release"
    #endif

    return BenchmarkBuild(
        configuration: configuration,
        gitCommit: gitCommit,
        gitDirty: dirtyOutput == nil || !(dirtyOutput?.isEmpty ?? true),
        rustCompiler: commandOutput(
            executable: "/usr/bin/env",
            arguments: ["rustc", "--version"]
        ) ?? "unknown",
        swiftCompiler: commandOutput(
            executable: "/usr/bin/xcrun",
            arguments: ["swiftc", "--version"]
        ) ?? "unknown",
        shaderSHA256: shaderSHA256
    )
}

private func commandOutput(executable: String, arguments: [String]) -> String? {
    let process = Process()
    let output = Pipe()
    process.executableURL = URL(fileURLWithPath: executable)
    process.arguments = arguments
    process.standardOutput = output
    process.standardError = FileHandle.nullDevice
    do {
        try process.run()
        process.waitUntilExit()
    } catch {
        return nil
    }
    guard process.terminationStatus == 0 else { return nil }
    let data = output.fileHandleForReading.readDataToEndOfFile()
    guard let value = String(data: data, encoding: .utf8) else { return nil }
    return value
        .split(whereSeparator: { $0.isWhitespace })
        .joined(separator: " ")
}

private var architectureName: String {
    #if arch(arm64)
    return "arm64"
    #elseif arch(x86_64)
    return "x86_64"
    #else
    return "unknown"
    #endif
}

private func sysctlString(_ name: String) -> String? {
    var size = 0
    guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 1 else { return nil }
    var value = [CChar](repeating: 0, count: size)
    guard sysctlbyname(name, &value, &size, nil, 0) == 0 else { return nil }
    return String(cString: value)
}

private func residentMemoryBytes() -> UInt64 {
    var info = mach_task_basic_info()
    var count = mach_msg_type_number_t(MemoryLayout<mach_task_basic_info_data_t>.size / MemoryLayout<natural_t>.size)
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
