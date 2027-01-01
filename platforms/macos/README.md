# Figmig Mac

Figmig Mac is a native Apple Silicon editor architecture, not a web-app shell.
The editor runtime is AppKit + a direct `CAMetalLayer` + Metal, backed by a
data-oriented Rust document/scene core through a coarse C ABI. There is no
WKWebView, browser engine, JavaScript runtime, DOM, Canvas, WebGL, or WebGPU in
the app's editor/render path.

The accepted architecture and performance contract are in
[`docs/architecture/Figmig-Mac-Architecture-RFC.md`](docs/architecture/Figmig-Mac-Architecture-RFC.md).
The first repeated measurements and their limitations are in
[`benchmarks/native-vertical-slice-evidence.md`](benchmarks/native-vertical-slice-evidence.md).

## What the first vertical slice proves

- a native AppKit window and `CAMetalDisplayLink` scheduler;
- direct rendering into a `CAMetalLayer` with precompiled Metal shaders;
- a Rust-owned synthetic scene with stable IDs and a packed spatial index;
- viewport culling, reverse-paint hit testing, and revisioned selection in Rust;
- retained GPU item storage plus a compact visible-index packet;
- one instanced analytic rectangle draw and a separate selection overlay;
- a presentation fast lane for pan/zoom that avoids reculling inside an
  overscanned prepared region;
- deterministic 10K, 100K, and 1M-node benchmark cases.

This slice intentionally does not yet open real Figmig documents. File type
registration will be added only after the native decoder/document adapter is
implemented; it will not route files through the browser viewer.

## Requirements

- Apple Silicon Mac
- macOS 14 or newer
- Xcode command-line tools with Swift, Metal, and `metal`/`metallib`
- Rust stable toolchain

## Build and run

From `platforms/macos`:

```bash
./scripts/build-app.sh
open build/Figmig.app
```

The packaged app contains the statically linked Rust core and a precompiled
`FigmigShaders.metallib`. It has no server or browser dependency. Override the
initial synthetic load for stress testing:

```bash
FIGMIG_MAC_NODE_COUNT=1000000 open build/Figmig.app
```

The current slice supports trackpad/mouse pan, Command/Control-scroll or pinch
zoom, click selection, and Command-0 to fit the document.

## Tests

```bash
./scripts/test-native.sh
```

This runs the optimized Rust and Swift test suites. The Swift tests include an
offscreen native Metal draw.

## Benchmarks

```bash
./scripts/run-benchmarks.sh
```

Use `--quick` for a short smoke pass, or override sample counts:

```bash
./scripts/run-benchmarks.sh \
  --cull-samples 500 \
  --hit-samples 2000 \
  --metal-samples 200
```

Reports are JSON and include machine, OS, device, power mode, logical and
visible counts, p50/p95/p99/max timings, retained bytes, and resident memory.
Synthetic rectangle throughput is subsystem evidence; it is not evidence that
the complete editor is faster than Figma. That claim requires the paired,
correctness-gated comparison specified by the RFC.
