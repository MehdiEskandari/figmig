# Native vector tessellation evidence

Date: 2026-08-11
Machine: Mac14,14 (M2 Ultra), 64 GiB, arm64, macOS 26.5.1
Build: Rust release, fat LTO
Fixture: real converter manifest page `0:2`

## Decision

Lyon CPU fill tessellation is accepted as the first exact native vector worker
for bounded visible/near-visible working sets. SVG parsing and tessellation are
never performed in the frame callback. A revision-tagged independent job owns
its path strings, runs off the semantic/render threads, and publishes one
complete private Metal triangle buffer only after all eligible paths succeed.

Full-page eager tessellation is rejected. The 10,817-path page takes materially
more than one 120 Hz interval even on M2 Ultra. Vector preparation must be
spatially requested, budgeted in chunks, cached by geometry/tolerance bucket,
and atomically upgraded from a valid older representation.

GPU/compute tessellation remains benchmark-gated. These results justify a CPU
baseline for ordinary working sets; they do not show the crossover for massive
visible path closures or continuous path editing.

## Fresh results

All three repeated runs parsed and tessellated every selected path without a
failure.

| Working set | SVG parse median | Tessellate 0.25 | Tessellate 0.10 | Tessellate 0.05 |
| --- | ---: | ---: | ---: | ---: |
| 1,000 paths / 8,510 segments | 0.616 ms | 0.718 ms | 0.889 ms | 1.112 ms |
| 5,000 paths / 59,350 segments | 4.084 ms | 6.337 ms | 7.824 ms | 9.484 ms |
| 10,817 paths / 108,856 segments | 7.025 ms | 10.712 ms | 13.206 ms | 16.179 ms |

At tolerance 0.10, the three working sets generated 15,059, 95,910, and
182,243 triangles respectively. Tolerance is not a hardcoded product value: it
must be derived from camera scale and the local-to-world transform, then placed
in a bounded quality bucket. Navigation may consume a coarser complete mesh;
settled output upgrades to the required screen-space error without mixing two
revisions.

## Command

```sh
cargo build --manifest-path platforms/macos/Core/Cargo.toml \
  --release --example vector_tessellation

platforms/macos/Core/target/release/examples/vector_tessellation \
  apps/converter_app/jobs/9910de45c716431ba05af3b35e9a9f94/manifest.json 1 1000
```

The final argument was repeated with `5000` and omitted for the full page. Raw
medians and geometry counts are in
[`native-vector-tessellation-m2-ultra.json`](native-vector-tessellation-m2-ultra.json).

## What this proves

- The real converter SVG subset, including relative commands, smooth curves,
  quadratics, arcs, close paths, and both winding rules, can enter a tested Rust
  parser and Lyon tessellator.
- A 1,000-path working set is tractable as background CPU work on this machine.
- Quality tolerance materially affects both work and retained triangle count,
  so it belongs in the cache key and benchmark matrix.

## What this does not prove

- Correct global paint order, clipping, masks, strokes, gradients, Boolean
  ownership, blend modes, or effects. The product job currently admits only
  conservative single-solid, no-stroke/no-effect vector fills.
- Viewport culling or incremental cache reuse; the probe selects the first N
  page paths.
- M1-class performance, GPU compute crossover, continuous pen/path editing, or
  paired Figma visual correctness.
