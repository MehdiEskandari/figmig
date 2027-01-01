# Native vertical-slice benchmark evidence

- Date: 2026-08-11
- Machine: Mac14,14, Apple M2 Ultra, 64 GB
- OS: macOS 26.5.1 (25F80)
- Architecture: arm64
- Display exposed to the benchmark: 60 Hz
- Low Power Mode: off
- Build: release; Rust `--release`; statically linked Rust core
- Swift: 6.3.3
- Rust: 1.97.0
- Render target: 1440 x 900, BGRA8 sRGB, offscreen Metal texture
- Per run/case: five warmups, 300 culls, 5,000 hit tests, 120 Metal frames
- Repetitions: three independent full benchmark processes

The raw version-2 reports are:

- [`native-vertical-slice-m2-ultra-final-run1.json`](native-vertical-slice-m2-ultra-final-run1.json)
- [`native-vertical-slice-m2-ultra-final-run2.json`](native-vertical-slice-m2-ultra-final-run2.json)
- [`native-vertical-slice-m2-ultra-final-run3.json`](native-vertical-slice-m2-ultra-final-run3.json)

Every report records the git state, compilers, shader SHA-256, device, OS, power
mode, display rate, scene revision, visible count, memory, distributions, and a
GPU readback checksum. Checksum readback runs after timed samples and is excluded
from CPU/GPU timing.

## Repeated results

Values below are the median of each run's p95; parentheses show the minimum and
maximum p95 across the three runs. Build is the median full Rust synthetic-scene
generation and packed-index construction time.

| Case | Build ms | Cull p95 ms | Hit p95 ms | CPU encode p95 ms | GPU p95 ms | Core B/node | GPU checksum |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 10K logical / 8,000 visible | 0.263 | 0.0267 (0.0266-0.0274) | 0.000375 | 0.0169 | 0.0401 | 54.55 | `64188bda2ea5c8bc` |
| 100K logical / 79,250 visible | 2.551 | 0.278 (0.273-0.280) | 0.000625 | 0.0160 | 0.163 | 53.24 | `5b296be2c232ed2c` |
| 1M logical / 20,453 visible | 29.947 | 0.371 (0.363-0.374) | 0.00129 | 0.0183 | 0.0603 | 52.19 | `074f33fc6d7e4e83` |

Median retained Metal bytes were 432,000; 4,317,000; and 40,081,812 for the
three cases. Median process RSS was approximately 20.1 MB, 35.8 MB, and 131.2 MB.
RSS is a conservative benchmark-process measurement: later cases retain Metal
driver/allocation high-water effects from earlier timed and checksum passes, so
it is not an isolated per-document memory floor.

`targetVisibleCount` is a camera construction target. Aspect ratio and document
bounds produce the measured counts shown above; the report never substitutes
the target for the actual visible count.

## Benchmark-driven decisions

The historical reports preserve each tested implementation:

- [`native-vertical-slice-m2-ultra-v1-copied-items.json`](native-vertical-slice-m2-ultra-v1-copied-items.json)
  copied visible `RenderItem` records into each frame packet.
- [`native-vertical-slice-m2-ultra-v2-visible-indices.json`](native-vertical-slice-m2-ultra-v2-visible-indices.json)
  retained all items and transferred visible indices.
- [`native-vertical-slice-m2-ultra-v3-adaptive-order.json`](native-vertical-slice-m2-ultra-v3-adaptive-order.json)
  added adaptive dense paint-order recovery.

For the dense 100K case, culling p95 moved from 1.191 ms in v1 to 1.030 ms in
v2, then 0.364 ms in the first adaptive run. The final repeated median is
0.278 ms. The adaptive strategy costs four visibility-mark bytes per logical
node. The sparse 1M/20K case stayed effectively flat versus v1 (0.377 ms versus
0.371 ms final median), which supports retaining the sparse sort path.

The live AppKit application also demonstrated:

- direct `CAMetalLayer` publication through `CAMetalDisplayLink`;
- a 100K-node initial frame;
- zoom-triggered visibility compaction from 100,000 to 21,629 retained indices;
- Rust point hit testing selecting stable node ID `48334`;
- a dedicated Metal selection overlay;
- scroll/pan frames reusing the prepared overscan region.

## What this does not prove

This is an analytic rectangle and spatial-query probe. It excludes real Figmig
decode, scene deltas, paths, text shaping/atlases, images, clips, masks, effects,
layout, collaboration, undo, accessibility projection, and inspector work. The
GPU times are therefore evidence of retained one-draw overhead and headroom,
not a forecast for complete document rendering.

The offscreen benchmark does not measure event-to-present or missed display
deadlines, and the attached display is 60 Hz. No paired Figma benchmark was run.
Consequently these results do not support a claim that Figmig Mac is already
faster than Figma; they support proceeding with this native architecture to the
real-document slice.
