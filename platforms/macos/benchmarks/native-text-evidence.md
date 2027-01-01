# Native CoreText to Metal evidence

Date: 2026-08-11
Machine: Mac14,14 (M2 Ultra), 64 GiB, arm64, macOS 26.5.1
Build: Swift/Rust release; runtime-compiled benchmark shader library
Fixture: 64,217,118-byte real converter manifest, page 0

## Decision

CoreText shaping, line breaking, glyph-path rasterization, and atlas packing are
revision work and must run on a text worker. They are never allowed inside the
display-link callback. A completed immutable text resource set is published
atomically; the renderer keeps the previous complete set while replacement work
is pending.

The retained Metal representation is accepted for the next slice: one private
64-byte affine instance per painted glyph, one private `r8Unorm` texture-array
coverage atlas, and one instanced draw for the complete prepared text pass.

## Fresh result

The active page produced 94 typed text records, 1,014 painted glyph instances,
and 220 unique coverage glyphs. Deduplication fit them into one 1,024 x 1,024
atlas page.

| Measurement | Result |
| --- | ---: |
| Typed Rust-to-Swift batch projection | 0.067 ms |
| Cold CoreText layout + complete atlas build | 10.355 ms |
| Warm complete rebuild p50 / p95 (5 samples) | 2.908 / 3.145 ms |
| CPU staging/private-resource preparation | 0.195 ms |
| First atlas upload + render completion | 2.125 ms |
| Steady CPU Metal encoding p50 / p95 (120 frames) | 0.009 / 0.017 ms |
| Steady GPU duration p50 / p95 | 0.034 / 0.037 ms |
| Submit-to-complete p50 / p95 | 0.324 / 0.887 ms |
| Atlas / instance bytes | 1,048,576 / 64,896 B |
| Total retained Metal bytes, including analytic scene | 1,116,288 B |

The shaping result exceeds an 8.33 ms 120 Hz interval when cold even on the M2
Ultra. Moving that work to the render callback would therefore violate the
latency architecture. Conversely, steady encoding and GPU work are far below
the current frame budgets on this modest text fixture, so a retained instanced
pass is justified while larger and more complex workloads are added.

## Command

```sh
platforms/macos/.build/arm64-apple-macosx/release/FigmigBench \
  --text-manifest apps/converter_app/jobs/9910de45c716431ba05af3b35e9a9f94/manifest.json \
  --page-index 0 \
  --text-build-samples 5 \
  --metal-samples 120 \
  --output platforms/macos/benchmarks/native-text-m2-ultra.json
```

Raw machine-readable output is in
[`native-text-m2-ultra.json`](native-text-m2-ultra.json).

## What this proves

- Real manifest text can travel through the typed Rust/C boundary, CoreText
  fallback runs, coverage generation, private Metal resources, and a stable
  offscreen render without a browser or JavaScript runtime.
- Repeated glyphs reuse atlas storage while each placement retains its own
  affine instance.
- Text resource preparation and steady frame encoding have materially different
  latency profiles and must remain separate scheduling lanes.

## What this does not prove

- Settled Figma text parity. The fixture may use host fallback fonts where its
  exact embedded faces have not yet been registered with CoreText.
- Correct global paint order, viewport culling, masks, clips, blend modes,
  color-font/emoji rendering, high-zoom coverage buckets, or vector fallback.
- Large-text performance. This page has only 94 text records and 1,014 painted
  glyphs; 10K/100K-line mixed-script workloads remain mandatory.
- Input-to-present latency or superiority over Figma. No paired interaction was
  measured here.
