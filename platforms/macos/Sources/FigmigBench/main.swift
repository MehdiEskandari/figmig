import FigmigNative
import Foundation

do {
    if CommandLine.arguments.contains("--paint-manifest")
        || CommandLine.arguments.contains("--paint-stress-items") {
        exit(try FigmigPaintBenchmarkCLI.run(arguments: CommandLine.arguments))
    }
    if CommandLine.arguments.contains("--text-manifest") {
        exit(try FigmigTextBenchmarkCLI.run(arguments: CommandLine.arguments))
    }
    exit(try FigmigBenchmarkCLI.run(arguments: CommandLine.arguments))
} catch {
    FileHandle.standardError.write(Data("FigmigBench failed: \(error.localizedDescription)\n".utf8))
    exit(1)
}
