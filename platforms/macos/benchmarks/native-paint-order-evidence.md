# Native global paint-order and Metal command evidence

Date: 2026-08-11
Machine: Mac14,14 (M2 Ultra), 64 GiB, arm64, macOS 26.5.1
Build: Swift/Rust release; 1,440 x 900 offscreen sRGB target

## Decision

The native core owns one node-level paint list in exact authored order across
analytic shapes, conservative vectors, and CoreText glyph resources. The same
ordered list drives BVH culling, topmost hit testing, selection bounds, and the
Metal schedule. Swift receives only compact visible paint indices and resource
ranges; it does not sort document objects each frame.

Metal uses coalesced direct draw runs below 2,048 visible runs. At or above that
gate, four revision-tagged ICB slots are prepared on a cancelable worker and
published only at a frame boundary. Until the matching ICB is complete, the
correct direct schedule remains active, so camera/input work never waits for ICB
construction and stale schedules cannot replace a newer revision.

## Fresh results

| Workload | Items / runs | Mode | Schedule work on caller | ICB worker build | CPU encode p95 | GPU p95 | Submit p95 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Real 64.2 MB page | 168 / 67 | direct | 0.001 ms | - | 0.043 ms | 0.041 ms | 0.453 ms |
| Real 540.2 MB largest page | 28,617 / 774 | direct | 0.171 ms | - | 0.134 ms | 0.294 ms | 1.065 ms |
| Maximally interleaved stress | 10,000 / 10,000 | direct, forced | 0.031 ms | - | 1.390 ms | 0.152 ms | 3.704 ms |
| Same interleaved stress | 10,000 / 10,000 | ICB | 0.035 ms | 8.481 ms | 0.018 ms | 0.606 ms | 1.269 ms |

The forced-direct and ICB stress renders both produced checksum
`634e9ed3683a2269`. The ordinary and large real pages retained their earlier
checksums `45adf03ed3e99fea` and `10253718a124cc27` after the argument-buffer and
worker-publication changes.

The ICB moves CPU submission cost to revision work rather than pretending it is
free: constructing four 10,000-command schedules still costs 8.481 ms on this
machine. That work is measured and off-main. The product threshold remains a
benchmark parameter and must be re-established on lower Apple Silicon tiers.

## Repeatable commands

```sh
platforms/macos/.build/release/FigmigBench \
  --paint-manifest apps/converter_app/jobs/9910de45c716431ba05af3b35e9a9f94/manifest.json \
  --page-index 0 --metal-samples 120 \
  --output platforms/macos/benchmarks/native-paint-order-m2-ultra.json

platforms/macos/.build/release/FigmigBench \
  --paint-manifest apps/converter_app/jobs/672513453a184caeb1cefcaebc13fbe2/manifest.json \
  --page-index 3 --metal-samples 120 \
  --output platforms/macos/benchmarks/native-paint-order-large-m2-ultra.json

platforms/macos/.build/release/FigmigBench \
  --paint-stress-items 10000 --paint-icb-threshold 9223372036854775807 \
  --metal-samples 120 \
  --output platforms/macos/benchmarks/native-paint-order-stress-10k-m2-ultra.json

platforms/macos/.build/release/FigmigBench \
  --paint-stress-items 10000 --metal-samples 120 \
  --output platforms/macos/benchmarks/native-paint-order-stress-10k-icb-m2-ultra.json
```

## Correctness guards

- Rust tests pin ancestor-first preorder, sibling order, and Auto Layout
  `FIRST_ON_TOP` reversal.
- Swift tests pin ordered A/V/T/A culling, topmost hit testing, the final visible
  pixel, node-to-glyph ranges, and direct-versus-ICB checksum equality.
- Text textures and samplers travel through one Metal argument buffer so direct
  and indirect commands use the same resource contract.
- ICB pipeline states explicitly opt into indirect-command support; Metal
  command-buffer failures are surfaced rather than counted as zero-duration GPU
  success.

## What this does not prove

- Correct ordering across image, gradient, stroke, clip/mask, opacity/blend
  isolation, backdrop, filter, or effect scopes; those are not implemented yet.
- Production large-page residency. The benchmark still eagerly tessellates and
  uploads all 26,219 admitted vector nodes; its 81.7 ms vector build is evidence
  for visible-region mesh jobs, not permission for full-page work.
- Stable 120 Hz on all Apple Silicon. These numbers are one M2 Ultra and the
  crossover must be measured on the minimum supported machines.
- Figma parity or superiority. Correct paired documents and input-to-present
  traces remain required.
