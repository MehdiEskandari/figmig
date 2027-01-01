# Figmig Mac Native Editor Architecture RFC

- Status: Accepted; native vertical slice, typed ingress, scene deltas, and first native text pass implemented
- Revision: 5
- Date: 2026-08-11
- Primary constraint: Maximum sustainable performance on Apple Silicon
- Initial platform floor: Apple Silicon, macOS 14 or newer

## 1. Executive decision

Figmig Mac is a native editor, not a shell around the web application. Its
primary runtime is AppKit, a retained Rust document/scene core, and a dedicated
Metal renderer presented through `CAMetalLayer`.

The Mac editor does not use WKWebView, Electron, Tauri, Chromium, DOM, Canvas,
WebGL, WebGPU, or a JavaScript runtime in its editor or render path.

The architecture optimizes for four outcomes, in this order:

1. minimum input-to-visible latency;
2. stable frame delivery under sustained interaction;
3. bounded memory and work for very large documents;
4. exact, atomic publication of one document revision across canvas and UI.

Engineering convenience and cross-platform rendering reuse are explicitly
secondary. Product semantics and protocols may be shared; renderers are not.

## 2. Goals

- Beat Figma on paired Mac interaction benchmarks where the same document,
  viewport, operation, display, and hardware can be controlled.
- Sustain 120 Hz interaction on supported ProMotion displays for workloads that
  fit the declared active-frame budget.
- Make common local edits visible without a network wait or full-scene rebuild.
- Load documents containing approximately one million logical nodes while
  materializing and rendering only the currently useful working set.
- Preserve the last complete frame until a complete newer frame is ready.
- Share platform-independent document semantics with future web and Windows
  clients without reducing the quality of the native Metal renderer.
- Make every performance claim reproducible from committed fixtures and a
  machine-readable benchmark report.

## 3. Non-goals

- Sharing the web renderer with macOS.
- Matching the web implementation's internal architecture.
- Creating an AppKit view or Core Animation layer per document node.
- Treating a high total node count as proof of large-document performance.
- Applying every low-level Metal feature before a benchmark demonstrates value.
- Sacrificing exact settled rendering for permanent low-detail output.

## 4. Performance contract

### 4.1 Measurement definitions

- `event_to_front_state`: NSEvent timestamp to publication of presentation or
  semantic state consumable by the renderer.
- `semantic_commit`: start of a local edit command to a revisioned Rust change
  set.
- `scene_prepare`: changed semantic revision to renderer-ready scene delta.
- `cpu_encode`: start to end of Metal command encoding for one frame.
- `gpu_duration`: GPU start to GPU completion for one frame.
- `event_to_present`: NSEvent timestamp to the display presentation timestamp.
- `missed_deadline`: a requested active-interaction frame not presented in its
  eligible display interval.

All reports include p50, p95, p99, maximum, sample count, warm/cold state,
hardware, OS, display refresh rate, power mode, scene revision, visible
primitive count, and resident memory.

### 4.2 Product targets

These are target budgets, not claims. The M1-class floor is measured separately
from the current development machine.

| Metric | Common direct manipulation target |
| --- | ---: |
| Presentation-only front-state update p95 | <= 0.20 ms |
| Simple semantic commit p95 | <= 0.75 ms |
| Incremental scene preparation p95 | <= 0.75 ms |
| CPU Metal encoding p95 | <= 1.25 ms |
| GPU duration p95 at 120 Hz | <= 4.00 ms |
| Internal event-to-frame-ready p95 | <= 6.50 ms |
| Input-to-present p50 on 120 Hz display | <= 8.33 ms |
| Input-to-present p95 on 120 Hz display | <= 16.67 ms |
| Main-thread stalls during active interaction | no task >= 8 ms |
| Unrelated-node recomputation after a local edit | zero |

Some mutations have an inherently large affected dependency closure. A root
Auto Layout or font change may validly affect many descendants. The contract is
therefore proportional work over the affected closure, not the impossible
promise that no operation can touch the full document.

### 4.3 Comparative target against Figma

Figmig is described as faster than Figma only after a paired test demonstrates
all of the following on the named fixture and hardware:

- p95 input-to-present no more than 0.60 times Figma's value;
- p99 hitch count no more than 0.50 times Figma's value;
- no lower settled visual or behavioral correctness;
- steady-state resident memory no more than 0.70 times Figma's value, unless a
  documented cache tradeoff produces a larger measured latency win.

Synthetic benchmarks establish subsystem capacity but never establish this
comparative claim.

## 5. System topology

```text
AppKit platform shell
  |-- windows, menus, commands, pasteboard, files, accessibility
  |-- NSEvent and NSTextInputClient
  |
  +--> Presentation Front State ------------------------------+
  |      camera, hover, marquee, transient drag, cursor        |
  |                                                           v
  +--> Rust Semantic Core --> Computed Scene --> SceneDelta --> Retained Metal Scene
              ^                    |                          |
              |                    +--> spatial queries       +--> Render Graph
              |                                               +--> CAMetalLayer
Backend/Collaboration Adapter
```

There are two latency lanes:

1. The presentation lane updates ephemeral screen state without producing a
   document transaction. Camera pan/zoom, hover, cursor, and marquee use it.
2. The semantic lane validates and commits authored changes through Rust, then
   publishes a compact revisioned delta.

The final committed presentation is atomic. A transient preview may lead the
semantic lane but cannot silently become authoritative.

## 6. Ownership boundaries

### 6.1 AppKit and Swift

AppKit owns:

- application, scene, window, menu, responder, command, and display lifecycle;
- mouse, trackpad, keyboard, tablet, pressure, tilt, and gesture ingestion;
- IME integration through a custom `NSTextInputClient`;
- clipboard, drag and drop, native file handling, accessibility, and services;
- presentation-front-state publication;
- the bridge into the native render backend and Rust C ABI.

Swift is orchestration code, not a projected object model of the document.
There is no Swift class per document node or render primitive.

### 6.2 Rust semantic core

Rust owns:

- authoritative document records and stable node identity;
- tree topology, transforms, constraints, Auto Layout, components, instances,
  variables, styles, and editing rules;
- transactions, undo/redo, operation logs, checkpoints, and deterministic
  revision assignment;
- incremental dependency tracking and dirty propagation;
- computed world transforms, bounds, spatial indices, and hit-test candidates;
- serialization and native binary snapshot ingestion;
- collaboration/CRDT state and protocol adapters where compatibility is proven;
- platform-neutral scene compilation and compact scene deltas.

The Rust core is Metal-agnostic, not rendering-semantics-agnostic. It knows
paths, fills, strokes, images, glyph runs, clips, masks, blend modes, effects,
paint order, and their invalidation dependencies. It does not know
`MTLTexture`, shaders, command encoders, or drawable timing.

### 6.3 Native Metal backend

The backend owns:

- `CAMetalLayer`, `CAMetalDisplayLink`, queues, command buffers, encoders, and
  presentation timing;
- retained GPU scene mirrors keyed by stable handle and generation;
- render and compute pipeline objects, shader libraries, depth/stencil state,
  samplers, argument tables, heaps, residency, and deferred destruction;
- the render graph, offscreen passes, transient texture allocation, compositing,
  and overlay passes;
- GPU timing, counters, labels, and capture boundaries.

The first vertical slice uses Swift Metal to minimize unrelated bridge code.
Before the renderer surface grows, identical command-stream benchmarks compare
Swift Metal against Objective-C++/metal-cpp. The backend API is deliberately
language-neutral so the faster implementation can replace it without changing
document semantics.

## 7. Document data model

The logical model uses stable 64-bit IDs mapped to dense generational slots.
Hot and cold fields are separated:

- hot structure-of-arrays: parent, first child, sibling, visibility, transform,
  local/world bounds, paint-order key, dirty bits, and revision;
- typed geometry/paint arenas: rectangles, paths, text, image references,
  strokes, gradients, and effects;
- cold property blobs: names, descriptions, plugin metadata, infrequently used
  constraints, and opaque forward-compatible fields;
- intern tables for strings, styles, fonts, variables, and asset hashes.

There is no hash table embedded in every node. Large collections are chunked so
copy-on-write, persistence, and cache eviction operate below document scale.

Undo/redo uses semantic operations plus periodic checkpoints. It does not retain
a full deep snapshot per input event.

## 8. Scene architecture

Three graphs remain distinct:

1. `DocumentGraph`: authored and collaboration-visible semantics.
2. `ComputedScene`: resolved instances, layout, transforms, world bounds, and
   dependency edges.
3. `RetainedDisplayGraph`: stable flattened paint primitives and pass
   dependencies consumed by the renderer.

A transaction returns an affected dependency closure and a monotonic revision.
Scene compilation updates only affected chunks and emits operations such as:

- insert/remove/move primitive range;
- update transform/bounds/material/resource reference;
- replace path/glyph/image payload;
- invalidate clip/effect/pass dependency;
- update spatial-index leaf;
- update selection/accessibility projection.

The renderer maintains a persistent mirror. Complete immutable snapshots are
reserved for initial attachment, crash recovery, and explicit checkpoints.

## 9. Rust/native ABI

The ABI is C-compatible and coarse grained:

- opaque core and revision handles;
- fixed-layout POD command, camera, bounds, render-item, and metric structures;
- borrowed immutable slices valid for a documented epoch;
- explicit release/acknowledgement of epochs and buffers;
- error codes plus caller-owned diagnostic buffers;
- no JSON, Codable, per-node callbacks, or language-owned object graphs in the
  frame path.

The renderer can consume a scene delta without copying its payload when the
producer and consumer share the same process and the epoch remains pinned.
Large durable snapshots use a versioned binary format suitable for memory
mapping. Wire protocols remain isolated at ingress/egress.

## 10. Render graph

The render graph is rebuilt only when pass dependencies change. A normal frame
reuses compiled pass topology and updates resources/uniforms.

Initial pass families:

1. canvas background, grid, and ruler data;
2. opaque analytic primitives;
3. ordered transparent vector/image primitives;
4. clip and mask preparation;
5. offscreen effect and backdrop-dependent branches;
6. text and color-glyph composition;
7. selected-object and interaction overlays;
8. final color-space conversion and presentation.

Paint order is authoritative. Batching may combine adjacent compatible runs but
may not reorder across transparency, blend, clip, mask, or effect dependencies.

The default strategy is full visible-viewport rasterization from retained GPU
data. `dirty` primarily means CPU computation and resource updates, not partial
drawable presentation. Pixel/tile caching is admitted only for measured
expensive subtrees and must preserve the previous complete output until the
replacement is ready.

## 11. Vector rendering

The renderer uses specialized paths rather than one universal tessellator:

- rectangles, rounded rectangles, ellipses, lines, and simple gradients use
  instanced analytic shaders;
- arbitrary fills use adaptive tessellation cached by geometry revision and
  scale bucket;
- strokes use cached stroke expansion or an analytic path where it wins;
- booleans compile into exact path geometry with source descendants suppressed;
- very large or rapidly changing paths are candidates for compute preparation
  only after CPU/GPU crossover benchmarks;
- selected/editing paths always retain exact control geometry and hit behavior.

LOD may reduce work during navigation, but settled frames and selected content
must return to exact output within a declared deadline.

## 12. Text system

Text has separate semantic, shaping, raster, and edit responsibilities:

- untouched imported text preserves plausible decoded Figma line metrics,
  baselines, and fixed-box geometry;
- a platform text-provider interface shapes changed text and returns compact
  glyph runs, clusters, advances, positions, baselines, and fallback faces;
- CoreText is the first macOS provider and supplies font discovery/fallback;
- a HarfBuzz/Rust provider is benchmarked for deterministic cross-platform
  shaping and compared on both latency and Figma fixture fidelity;
- CoreText layout objects are queue-local and cached at the correct lifetime;
- `NSTextInputClient` owns IME/marked-text integration while Metal draws text,
  selection, caret, and editor chrome;
- normal glyphs use budgeted coverage atlases;
- color fonts/emoji use color texture entries;
- high zoom can use vector outlines or a higher-resolution atlas bucket;
- glyph generation never blocks a frame that can preserve a valid previous
  glyph representation.

Text metrics that affect Auto Layout are versioned semantic inputs. A native
renderer may not silently change layout by selecting a different font fallback.

## 13. Image and asset system

Assets are content-addressed by verified digest. Image metadata is read before
decode. ImageIO provides format handling, orientation, color metadata, and
bounded thumbnails.

The pipeline supports:

- background and incremental decode;
- viewport- and scale-aware resolution selection;
- mip chains and a persistent decoded tile cache;
- sparse textures for sufficiently large supported assets;
- strict decoded, resident, transient, and disk-cache budgets;
- upload queues synchronized with render queues without CPU readback;
- revision-aware cancellation and replacement;
- sRGB/P3/ICC conversion into the document working space;
- exact source preservation for export.

Malformed or incomplete assets fail closed. A decode success callback alone is
not proof that the source bytes are complete.

## 14. GPU resource management

- Pipeline, depth/stencil, and sampler states are persistent.
- Dynamic per-frame data uses bounded in-flight ring buffers.
- Frequently CPU-written small buffers prefer the Apple Silicon default/shared
  model until a benchmark proves a private copy wins.
- Persistent GPU-only geometry and texture data may use private resources.
- Transient render targets use pooled heaps or memoryless storage when their
  access pattern and device support make it beneficial.
- Heaps, argument buffers, sparse residency, indirect command buffers, Metal I/O,
  and Metal 4 are capabilities selected by workload, not mandatory decoration.
- Resource destruction is deferred until every referencing command buffer has
  completed.
- A global budget coordinator can evict derived data, never authoritative
  document or source-asset data.

## 15. Hit testing and selection

Rust maintains a hierarchical CPU spatial index over world bounds. Pointer hit
testing is two-stage:

1. broad-phase candidate lookup;
2. exact analytic/path/text/clip/mask test in reverse paint order.

GPU ID buffers or compute selection are optional for bulk queries, not the
primary synchronous hover path because GPU readback adds latency.

Selection outlines, handles, dimensions, alignment guides, rulers, hover, and
marquee render in a dedicated Metal overlay pass. Screen-space chrome remains
constant-size under camera zoom. AppKit does not create view objects for these
overlays.

## 16. Input and frame scheduling

The main thread ingests AppKit events and performs only bounded work. Cheap
semantic commands may call Rust synchronously when this avoids a queue hop and
stays inside budget. Work is not made asynchronous merely to satisfy a threading
slogan.

Input handling rules:

- coalescible pointer motion keeps the newest sample needed for the next frame;
- pen/tablet history required for stroke quality is preserved;
- camera updates publish directly to presentation front state;
- hit queries consume an immutable current spatial epoch;
- direct manipulation may publish a provisional transform immediately, followed
  by an atomic validated semantic delta;
- cancellation restores the authoritative semantic state;
- renderer scheduling is active/display-linked during interaction and paused at
  idle when no animation or invalidation exists.

Drawable acquisition occurs late. Frame queue depth is measured and the chosen
two- or three-frame policy must minimize missed deadlines without adding hidden
latency.

## 17. Threading and scheduling

- Main/AppKit thread: input ingestion, responder chain, window/display changes,
  accessibility queries, and bounded synchronous commits.
- Semantic writer: one ordered transaction stream and monotonic revision source.
- Scene workers: dependency-closure layout, path preparation, and scene deltas.
- Text workers: queue-local shaping and glyph generation.
- Asset workers: metadata, decoding, color conversion, and disk cache.
- Render thread/run loop: display-link callback, latest complete revision,
  command encoding, and presentation.
- Collaboration/IO workers: network decode, outbox, reconciliation, persistence,
  and asset transfer.

Workers publish revision-tagged immutable results through bounded mailboxes.
Latest-wins work can be dropped; semantic transactions cannot. Background work
has explicit budgets and may not saturate performance cores during interaction.

## 18. Caching and incremental updates

Every derived cache declares:

- key and source revision;
- dependency set;
- memory cost;
- build cost;
- validity and replacement rules;
- eviction priority;
- whether an older complete value is safe to present.

Primary caches include resolved topology, transforms/bounds, layout subgraphs,
path tessellation, text shaping, glyph atlases, image mip/tile data, compiled
render passes, and GPU resources.

Cache reuse fails closed when structure, paint ownership, transform basis,
resource identity, color space, or revision changes invalidate equivalence.

## 19. Large-document strategy

One million logical nodes are not one million heavyweight runtime objects.

- Pages and large branches load as compact chunks.
- Cold fields remain memory-mapped or compressed until requested.
- Instances expand lazily into computed/render records near the working set.
- Spatial and topology indices are hierarchical and chunk-addressable.
- Viewport preparation prioritizes visible content, then near-viewport content,
  then speculative background work.
- Traversal and culling use bounded time slices during navigation.
- Visible exact output replaces placeholders atomically.
- Selection, editing, export, and settled presentation override navigation LOD.

Large-document reports state total nodes, resident semantic nodes, computed
nodes, visible primitives, path segments, glyphs, textures, and affected closure.

## 20. Collaboration and backend synchronization

Local editing is optimistic and immediate:

1. validate and apply local transaction;
2. publish local semantic revision and scene delta;
3. append durable operation to the outbox;
4. send asynchronously;
5. reconcile remote acknowledgement or concurrent operations;
6. publish a later revision if reconciliation changes visible state.

Network waits, JSON parsing, authentication refresh, asset upload, and remote
presence never run in the frame path. Existing Figmig REST, realtime, document,
and business protocols are reused through native adapters when conformance tests
prove equivalence. A Rust CRDT implementation is not assumed compatible merely
because it speaks a similar protocol.

Offline storage uses a compact snapshot plus append-only operation log and
content-addressed assets. Recovery never exposes a partially applied revision.

## 21. Coordinate and color correctness

- Authoritative geometry and CPU hit testing use sufficient precision for very
  large canvases, normally `f64`.
- GPU geometry uses camera-relative `f32` or a split-origin representation to
  retain precision far from the document origin.
- Backing scale, display movement, and zoom are explicit render inputs.
- Colors are tagged with source/document/display spaces.
- Blending semantics, premultiplication, and linear/sRGB operations are specified
  per paint/effect, not left to implicit texture defaults.
- The presentation surface supports the required sRGB/P3 path; EDR is a separate
  product decision and cannot change ordinary document colors.

## 22. Accessibility

Accessibility is virtualized. The app exposes selected, visible, focused, and
queried semantic elements on demand rather than allocating an AppKit object for
every document node. Accessibility reads the same committed semantic revision as
canvas and inspector.

## 23. Continuity and failure policy

- Never present a mixture of two document revisions as one complete frame.
- Keep the last complete frame/resource while replacement work is pending.
- Discard stale asynchronous results by revision and dependency token.
- Preserve authoritative source data when derived caches are evicted.
- Surface missing fonts/assets and unsupported effects explicitly.
- GPU device/resource failures rebuild derived state without corrupting the
  document or operation log.

## 24. Benchmark matrix

Node-count fixtures are crossed with visible and semantic complexity:

| Family | Required cases |
| --- | --- |
| Analytic | 10K, 100K, 1M logical nodes; 1K, 10K, 100K visible primitives |
| Text | 10K/100K lines; mixed scripts; fallback; emoji; edit and reflow |
| Vector | segment-count ladder; fills; variable strokes; booleans; deep clips |
| Images | thumbnail-heavy; 4K/16K; multi-gigabyte source set; color profiles |
| Layout | deep chains; wide fan-out; nested Auto Layout; component trees |
| Effects | shadows, blur, backdrop blur, masks, blend groups, nested opacity |
| Interaction | pan, zoom, drag, resize, scrub, type, lasso, undo, remote burst |

Every benchmark has a correctness checksum or rendered reference. A faster
incorrect result is a failure.

The vertical-slice benchmark initially records:

- Rust synthetic-scene generation time and bytes per logical node;
- packed spatial-index construction time;
- viewport culling p50/p95/p99 for 10K/100K/1M nodes;
- point hit-test p50/p95/p99;
- FFI frame packet count and bytes;
- one-draw analytic Metal CPU encode and GPU duration;
- steady-state resident memory;
- two-versus-three in-flight frame comparison where a display is available.

Later benchmark gates compare:

- Swift Metal versus Objective-C++/metal-cpp encoding;
- CoreText versus HarfBuzz shaping and Figma fixture fidelity;
- CPU versus compute tessellation crossover;
- CPU versus GPU visibility/ICB crossover;
- full-viewport redraw versus retained subtree/tile caching;
- default/shared versus private resource placement per resource class;
- Metal 3 versus Metal 4 backend paths on supported devices.

## 25. Instrumentation

- `os_signpost` spans correlate AppKit event IDs, semantic revisions, scene
  deltas, command buffers, and presentations.
- Metal System Trace and GPU capture validate CPU/GPU overlap, waits, occupancy,
  bandwidth, pass count, and resource churn.
- Benchmark output is versioned JSON plus a human summary.
- Each report includes git state/hash, build mode, Rust/Swift compiler versions,
  shader digest, machine identifier, memory, OS, display, refresh rate, and power
  mode.
- Benchmarks run warm and cold separately and never mix setup/shader compilation
  with steady-state frame timing.

## 26. Vertical slice acceptance

The first slice is accepted only when it contains no browser runtime and proves:

- a native AppKit window with a direct `CAMetalLayer` canvas;
- display-linked, on-demand native Metal rendering;
- a Rust-owned synthetic document with stable IDs and packed spatial index;
- a coarse C ABI returning borrowed renderer-ready visible-item packets;
- analytic instanced rectangle rendering in one draw call;
- presentation-only camera pan/zoom;
- Rust CPU hit testing and a dedicated Metal selection overlay;
- deterministic 10K, 100K, and 1M benchmark fixtures;
- machine-readable CPU/GPU/memory results;
- unit tests for ABI layout, deterministic generation, culling, hit testing, and
  revision behavior;
- an ad-hoc signed `.app` build with precompiled Metal shaders.

The slice is an architectural probe, not a claim that rectangle throughput
predicts complete editor performance.

## 27. Accepted decisions and benchmark gates

Accepted now:

- AppKit native platform layer;
- direct `CAMetalLayer` surface and `CAMetalDisplayLink` scheduling;
- Rust semantic/computed-scene core;
- retained display graph with compact revisioned deltas;
- separate presentation and semantic latency lanes;
- CPU-first synchronous hit testing;
- native platform text provider plus Metal text rendering;
- no web runtime in the Mac editor;
- Apple Silicon-first deployment.

Benchmark-gated, not guessed:

- Swift Metal or Objective-C++/metal-cpp backend implementation;
- CoreText or HarfBuzz as canonical edited-text shaper;
- CPU or compute path tessellation by workload;
- direct draw, ICB, or GPU-generated command crossover;
- two or three in-flight frames;
- partial cached raster versus full viewport rendering;
- storage modes and heap strategies;
- Metal 3 compatibility path versus Metal 4-only minimum.

## 28. Change rule

This RFC is not protected from evidence. A materially faster architecture may
replace an accepted decision when:

1. the comparison uses the same correct output and fixture;
2. the result repeats across enough samples and relevant Apple Silicon tiers;
3. latency, throughput, memory, and continuity tradeoffs are reported;
4. the change does not move work into an unmeasured path;
5. the RFC and benchmark contract are updated before product code depends on the
   new boundary.

## 29. Vertical-slice evidence

The first native slice was implemented and measured on 2026-08-11. Its source,
repeatable commands, raw reports, medians, ranges, checksums, and limitations are
recorded in
[`../../benchmarks/native-vertical-slice-evidence.md`](../../benchmarks/native-vertical-slice-evidence.md).

The evidence caused three implementation changes before this RFC revision was
closed:

1. Per-frame copying of visible render items was replaced by one retained item
   buffer plus compact visible indices.
2. Dense visibility ordering now uses epoch marks and a paint-order scan, while
   sparse visibility retains the cheaper candidate sort. This materially reduced
   dense culling time without regressing the one-million-node sparse case.
3. Camera visibility reuse is bounded by both overscanned world bounds and a 2x
   scale bucket. This preserves camera-only fast-path frames while preventing an
   initial fit-to-document overscan from retaining the full document after deep
   zoom.

The packaged slice is arm64-only, ad-hoc signed, contains a precompiled Metal
library, and links AppKit, CoreText, ImageIO, Metal, QuartzCore, and system/Swift
runtime libraries. It does not link WebKit or include a browser runtime.

This evidence accepts the vertical-slice architecture probe. It does not accept
the complete editor, validate 120 Hz input-to-present latency, or establish a
performance comparison with Figma. Those claims remain gated by real document,
text, vector, image, layout, effect, collaboration, and paired Figma workloads.

## 30. Typed real-document ingress evidence

The first converter-manifest ingress benchmark is recorded in
[`../../benchmarks/native-manifest-ingest-evidence.md`](../../benchmarks/native-manifest-ingest-evidence.md).
It accepts these additional decisions:

1. Converter JSON is a compatibility ingress format, never the retained native
   document representation or a frame-path contract.
2. The native core deserializes selected typed fields directly into stable IDs,
   compact string storage, parent/page topology, retained analytic items, and
   page-local spatial indices. Unknown cold payloads are scanned but not
   allocated merely to preserve a generic JSON tree.
3. Missing native render families fail visibly as unsupported accounting; a
   bounding-box approximation is not accepted as rendering correctness.
4. Original string IDs remain available beside stable 64-bit IDs so backend and
   collaboration adapters can preserve existing protocol identity.
5. Page and node metadata remain borrowed Rust-owned views across the C ABI;
   Swift does not materialize the complete document object graph.

After affine geometry, native text records, and source vector paths landed, a
fresh 64.2 MB comparison measured a typed-path three-run median of 78.433 ms and
102.5 MB
maximum RSS, versus 230.705 ms and 462.3 MB for retaining the same input as
`serde_json::Value`. This 2.941x / 77.82% result keeps the representation choice
closed while honestly charging the native graph for the additional source text,
metrics, and vector paths. The generic JSON baseline may still be used by offline
conversion/export tools where complete opaque-field preservation is the actual
requirement.

The current 540.2 MB, 426,165-node fixture produced a 156.5 MB retained typed
graph in a median 1,012.822 ms, and activated its 251,882-node largest page in a
median 3.915 ms. That page exposes 28,617 globally ordered supported paint
items: 1,803 analytic shapes, 595 text nodes, and 26,219 conservative vector
nodes. The extra activation work builds the complete cross-family BVH and
resource mappings. This remains an ingress/topology result, not a full-render
result: image, gradient, stroke, clip, mask, effect, opacity/blend isolation, and
general affine-shape paths remain unsupported until their dedicated correct
native pipelines land.

The same large fixture contains 79,092,000 bytes of retained SVG path payload
and peaked at 1.233 GB including the example's eager 540 MB read buffer. This
rules out all-page JSON source retention as the final residency design. The
production path must populate a versioned native binary cache with independently
loadable page/region chunks, prevalidated vector command streams, topology, and
typed text. Converter JSON remains the cache-miss and migration ingress, never
the steady-state document store.

## 31. Revisioned scene-delta and spatial maintenance evidence

The retained scene contract now distinguishes semantic/content revision,
topology revision, and the base revision of a compact dirty-range delta. Metal
keeps private retained buffers. Full snapshots and packed dirty ranges enter
through short-lived shared staging buffers and are blitted on the render command
queue before drawing. This avoids both a full item upload after a one-node edit
and unsafe CPU writes into a shared buffer that an earlier GPU frame may still
be reading.

Every computed-scene update transaction is validated completely before any
item changes. A valid transaction updates paint-order-stable items in place,
coalesces adjacent GPU ranges, refits affected BVH leaves and ancestors, and
publishes one revision. Page changes increment topology revision and force an
atomic full attachment. A renderer that missed the declared delta base fails
over to a full upload rather than composing an incomplete sequence.

The refit-versus-rebuild decision is recorded in
[`../../benchmarks/native-scene-delta-spatial-evidence.md`](../../benchmarks/native-scene-delta-spatial-evidence.md).
On the 100,000-item synthetic fixture there was no synchronous crossover: one
leaf refit measured 209 ns median versus 2.183 ms for rebuild, and refitting all
6,250 leaves measured 318.750 microseconds versus 2.096 ms. The foreground path
therefore always refits. Bounds expansion and accumulated refit events only mark
the index for idle maintenance; maintenance preserves semantic and topology
revisions.

This decision optimizes immediate edit publication. It does not yet choose the
final background scheduling mechanism. Pathological relocation and real-document
query-quality tests must determine when an immutable rebuilt index is prepared
on a worker and atomically swapped into the query lane.

## 32. First native text vertical slice

Manifest text now crosses the Rust/C boundary as a page-local typed batch with
borrowed UTF-8 spans, affine local-to-world transforms, local dimensions,
font/style/weight, normalized line height and tracking, alignment, color, and
plausibility-gated decoded baseline metrics. Text is deliberately absent from
the ordinary per-frame shape packet: shaping is revision work, not frame work.

The first macOS provider shapes and breaks lines through queue-confined
CoreText. It preserves fallback faces per run and emits structure-of-arrays
glyph IDs, positions, advances, and clusters. Repeated coverage glyphs are
deduplicated into a shelf-packed grayscale atlas. One 64-byte affine instance
per painted glyph is retained in a private Metal buffer, the atlas is retained
in a private `r8Unorm` texture array, and both are populated from shared staging
by a blit in the same command buffer that first consumes them. The complete text
pass is one instanced draw, independent of glyph count.

Focused tests pin the Rust/C/Swift ABI, decoded baseline handoff, glyph
deduplication, nonempty coverage generation, 64-byte instance stride, private
GPU upload accounting, deterministic offscreen output, and a checksum change
relative to an empty canvas.

The first real-manifest timing is recorded in
[`../../benchmarks/native-text-evidence.md`](../../benchmarks/native-text-evidence.md).
For 94 text records and 1,014 glyph instances, cold CoreText plus full atlas
construction measured 10.355 ms and the warm five-sample p95 measured 3.145 ms.
Steady Metal CPU encoding p95 was 0.017 ms and GPU duration p95 was 0.037 ms over
120 frames. This evidence closes one scheduling choice: shaping/rasterization is
worker-only revision work, while the display-link callback consumes the last
complete retained resource set. No frame may wait for a replacement atlas.

This accepts the native shaping-to-Metal boundary, not the complete text
renderer. Global paint order, spatial visibility, topmost hit testing, and
revision-matched background publication are now shared with analytic and vector
families. Before text can claim settled correctness or large-document
performance, it still needs coverage scale buckets and vector fallback at high
zoom, color glyph/emoji resources, masks/clips/blend integration, incremental
edit invalidation, and paired Figma fixtures. CoreText
versus HarfBuzz remains benchmark-gated for canonical edited-text shaping.

## 33. First native vector vertical slice

The native core now retains conservative vector source records independently of
the frame packet. A revision-tagged Rust job owns an immutable source snapshot,
parses the converter's SVG path subset, tessellates fills with Lyon, expands the
node affine transform into world-space vertices, and returns one packed triangle
batch across the C ABI. Work runs on a user-initiated worker queue. Main-thread
publication is accepted only if semantic and topology revisions still match, so
a late job cannot replace newer document output.

Metal retains the complete vector batch in one private buffer populated through
short-lived shared staging and a same-command-buffer blit. The first pass is one
triangle-list draw. Any parse or tessellation failure rejects the complete
replacement rather than publishing a partially painted document.

The CPU decision is recorded in
[`../../benchmarks/native-vector-tessellation-evidence.md`](../../benchmarks/native-vector-tessellation-evidence.md).
On the real page, 1,000 paths / 8,510 declared segments took 0.616 ms median to
parse and 0.889 ms to tessellate at tolerance 0.10. The full 10,817-path page
took 7.025 ms to parse and 13.206 ms to tessellate at the same tolerance,
producing 182,243 triangles. Therefore Lyon CPU tessellation is accepted for
bounded visible/near-visible working sets and full-page eager tessellation is
rejected. Tolerance belongs to a transform/screen-error cache bucket; GPU
compute tessellation remains gated on a measured crossover rather than assumed
superiority.

This slice is not complete vector rendering. It currently admits only VECTOR
nodes with one solid fill, safe blend state, no visible stroke/effect, and no
mask/clip ownership. Global interleaved ordering and culling with analytic and
text primitives are now closed; image integration, viewport/region job
selection, mesh reuse, incremental path editing, gradients, strokes, Boolean
composition, masks, clips, and effects remain. Those families stay fail-closed
until their dedicated pipelines and paired visual fixtures land.

## 34. Global paint order and direct/ICB crossover

The Rust core now emits one node-level paint list in authored ancestor/sibling
order across analytic, vector, and text resources. Auto Layout parents preserve
the decoded `FIRST_ON_TOP` reversal. The paint list, not an analytic-only proxy,
owns BVH culling, topmost hit testing, selection bounds, and visible-order
publication. Type-specific arrays remain compact resource tables addressed by
the paint item's stable resource index.

Swift coalesces adjacent compatible visible resources into ordered Metal runs.
For ordinary documents those runs are encoded directly. Maximally interleaved
documents revealed a real CPU submission crossover, so 2,048 visible runs is the
current measured switch to an ICB tier. Four ICB/uniform slots cover the
three-drawable `CAMetalLayer` without overwriting camera state still consumed by
the GPU. Text uses a texture/sampler argument buffer so direct and indirect
commands share one resource contract.

The evidence is recorded in
[`../../benchmarks/native-paint-order-evidence.md`](../../benchmarks/native-paint-order-evidence.md).
On the 10,000-run stress case, forced direct encoding measured 1.390 ms CPU p95
and 3.704 ms submit-to-complete p95. The ICB path measured 0.018 ms CPU p95 and
1.269 ms submit-to-complete p95 with the same rendered checksum. Constructing
four 10,000-command ICBs cost 8.481 ms, so construction is revision-tagged,
cancelable worker work. Main/caller schedule publication measured 0.035 ms; the
correct direct schedule remains active until the matching ICB is ready and it is
swapped only at a frame boundary.

This accepts the hybrid direct/ICB command strategy for the current M2 Ultra
slice. The threshold must be re-benchmarked on every supported Apple Silicon
performance tier. It does not accept all future render families: clip/effect
scopes may require render-graph nodes, offscreen passes, and different run
boundaries while preserving the same global semantic order.
