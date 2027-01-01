// swift-tools-version: 5.10

import Foundation
import PackageDescription

let packageRoot = URL(fileURLWithPath: #filePath).deletingLastPathComponent().path
let rustLibraryPath = "\(packageRoot)/Core/target/release"

let package = Package(
    name: "FigmigMac",
    platforms: [
        .macOS(.v14),
    ],
    products: [
        .executable(name: "Figmig", targets: ["FigmigApp"]),
        .executable(name: "FigmigBench", targets: ["FigmigBench"]),
        .library(name: "FigmigNative", targets: ["FigmigNative"]),
    ],
    targets: [
        .target(
            name: "CFigmigCore",
            path: "Sources/CFigmigCore",
            publicHeadersPath: "include",
            linkerSettings: [
                .unsafeFlags(["-L\(rustLibraryPath)"]),
                .linkedLibrary("figmig_mac_core"),
            ]
        ),
        .target(
            name: "FigmigNative",
            dependencies: ["CFigmigCore"],
            path: "Sources/FigmigNative",
            resources: [
                .copy("Shaders"),
            ],
            linkerSettings: [
                .linkedFramework("AppKit"),
                .linkedFramework("CoreText"),
                .linkedFramework("ImageIO"),
                .linkedFramework("Metal"),
                .linkedFramework("QuartzCore"),
            ]
        ),
        .executableTarget(
            name: "FigmigApp",
            dependencies: ["FigmigNative"],
            path: "Sources/FigmigApp"
        ),
        .executableTarget(
            name: "FigmigBench",
            dependencies: ["FigmigNative"],
            path: "Sources/FigmigBench"
        ),
        .testTarget(
            name: "FigmigTests",
            dependencies: ["FigmigNative", "CFigmigCore"],
            path: "Tests/FigmigTests"
        ),
    ]
)
