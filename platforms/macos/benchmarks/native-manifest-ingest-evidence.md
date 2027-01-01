# Native manifest-ingest evidence

Date: 2026-08-11
Machine: Mac14,14 (M2 Ultra), 64 GiB, arm64, macOS 26.5.1
Build: Rust release, fat LTO

## Decision

The native editor retains a typed compact `DocumentGraph`; it does not retain
the converter manifest as `serde_json::Value`. JSON is an ingress format only
and never enters the frame path.

After adding retained affine geometry, typed text/vector records, exact
ancestor/sibling paint ordering, and the globally ordered paint-item arena, the same
64,217,118-byte real Figmig manifest produced these fresh three-run medians:

| Ingest representation | Median parse/build | Median maximum RSS |
| --- | ---: | ---: |
| Typed native graph | 78.433 ms | 102,547,456 B |
| Full `serde_json::Value` baseline | 230.705 ms | 462,323,712 B |

The typed path was 2.941x faster and reduced peak resident memory by 77.82% in
this process-level comparison. Its retained document graph was 7,785,860 bytes
for 20,738 logical nodes. This is intentionally larger than the earlier
analytic/text-only representation because it now retains the SVG source needed
by the background vector-tessellation job in addition to local affine geometry
and native CoreText inputs.

The current 540,244,796-byte fixture loaded 426,165 logical nodes in a median
1,012.822 ms. The retained graph occupied 156,470,288 bytes. Switching from its
small cover page to the 251,882-node largest page took a median 3.915 ms and
materialized 28,617 globally ordered paint items: 1,803 analytic items, 595
typed text records, and 26,219 conservative vector nodes. The activation increase
is charged to the complete paint-item BVH and ordered family mappings that now
power culling and hit testing across all three supported families. The example
probe uses `std::fs::read`, so its median 1,340,309,504-byte process peak
includes the entire 540 MB input allocation. Retained vector SVG strings account
for 79,092,000 bytes of source payload in this fixture before arena and allocator
overhead. This is acceptable only as a compatibility-ingress checkpoint, not as
the final large-document residency architecture. The shipping Swift ingress uses
mapped `Data` and must be measured separately before assigning a production
cold-open gate.

The large-fixture result promotes a page-chunked native binary cache to a
near-term architecture requirement. It must store stable IDs, topology, typed
text, and prevalidated vector command streams per page/region so opening one page
does not retain every cold page's JSON SVG strings. The JSON decoder remains the
fallback for uncached and schema-migration cases.

## Commands

```sh
cargo build --manifest-path platforms/macos/Core/Cargo.toml --release --examples

/usr/bin/time -l platforms/macos/Core/target/release/examples/manifest_ingest \
  apps/converter_app/jobs/9910de45c716431ba05af3b35e9a9f94/manifest.json

/usr/bin/time -l platforms/macos/Core/target/release/examples/manifest_value_baseline \
  apps/converter_app/jobs/9910de45c716431ba05af3b35e9a9f94/manifest.json
```

Each comparison command was run three times. Raw measurements and fixture
checksums are in
[`native-manifest-ingest-m2-ultra.json`](native-manifest-ingest-m2-ultra.json).

## What this proves

- Existing converter manifests can enter a Rust-owned, stable-ID, page-aware,
  parent-linked retained graph without keeping a generic JSON tree.
- Eligible single-solid vector sources survive compatibility ingest without
  passing strings or document objects through the per-frame Swift boundary.
- Page activation builds one page-local, globally ordered paint list and packed
  spatial index for analytic, text, and vector nodes without projecting document
  objects into Swift.
- Caller-owned error buffers, borrowed page/node metadata, page switching, and
  renderer packets remain coarse C ABI operations.

## What this does not prove

- Full rendering correctness. The real-document slice emits safe single-solid
  analytic shapes, supplies typed text to a native CoreText/Metal coverage-atlas
  pass, and tessellates a conservative single-solid vector subset. Those three
  families now share global paint order, spatial culling, and topmost hit testing.
  Color fonts, images, gradients, strokes, masks,
  clips, effects, Boolean ownership, and general affine shape primitives remain
  unsupported rather than painted approximately.
- Final large-document residency. Retaining all-page raw SVG strings is a
  measured compatibility cost that the page-chunked native cache must remove.
- Backend/CRDT convergence, native `.fig` decoding, layout, editing, undo, or
  collaboration.
- Production cold-open RSS. The example's eager input read intentionally makes
  the file-buffer cost visible; the app's mapped-file path still needs its own
  repeated report.
- Performance superiority over Figma. That remains gated on paired, correct,
  input-to-present workloads.
