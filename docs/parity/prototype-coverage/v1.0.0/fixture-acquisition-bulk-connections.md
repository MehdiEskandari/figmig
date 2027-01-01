# Prototype bulk-connection fixture boundary

## Current outcome

Audit date: 2026-07-29

Target: `CONN-009`, creating connections from multiple selected hotspots to
one destination in a single authoring operation.

The registered local corpus is unexercised for this authoring path. A refreshed
focused scan covered all 55 registered `manifest.json` jobs:

- 47 ordinary manifests parsed directly.
- Four oversized manifests were audited through 420 `manifest-nodes` shards.
- The remaining four oversized, unsharded manifests exceeded Node's maximum
  string length, but a streaming token scan found zero `NAVIGATE` actions in
  them.

The 51 structurally parsed manifests contained 2,073,295 nodes, 11,395
prototype interaction records, and 43 `NAVIGATE` actions. None formed a group
where distinct source nodes share the same trigger, destination, and
transition. Existing repeated `SWAP_STATE` records are not a positive
substitute: component inheritance, instance expansion, duplication, and
individually authored interactions can all produce the same decoded
post-state.

A manifest does not retain the canvas selection or gesture that created its
interaction records. Therefore even a matching post-state would need
authoring provenance before it could prove bulk creation, single-step history,
or one atomic realtime publication.

No product code or synthetic fixture was added.

## Official behavior contract

Figma's **Connect your prototype** documentation defines both bulk entry
points:

- Shift-click or marquee-select multiple starting objects.
- Drag the plus icon from one selected object to a destination frame, or add
  the interaction through the Prototype panel.
- The operation creates multiple connections to the same destination.

Figma's **Guide to prototyping in Figma** repeats the canvas contract: select
multiple starting hotspots, then drag the connection icon to one destination.

Figma's **Create a photo gallery prototype** tutorial supplies a concrete
example: Shift-select the Back buttons in three expanded frames, drag the plus
from the selection to the gallery frame, then configure On click, Navigate to,
and Smart Animate.

These official sources establish product semantics, but they do not establish
a positive decoded corpus record or Figmig's history/realtime lifecycle.

## Current local owner boundary

The existing Figmig canvas path is single-source:

- `prototypeCanvasConnectionOverlayMarkup` begins from `selectedNode()` and
  emits one create handle carrying that node ID.
- `beginPrototypeCanvasConnectionDrag` stores one `sourceNodeId`.
- `finishPrototypeCanvasConnectionDrag` calls
  `createPrototypeCanvasConnection` once.
- `createPrototypeCanvasConnection` mutates one node's interactions.
- `renderPrototypePanel` resolves one `selectionTarget`, and
  `renderPrototypeNodePanel` renders the interaction rows for that node only.
- `mutatePrototypeInteractions` creates one node history entry, persistence
  snapshot, and realtime publication.

The repository already has multi-selection state and multi-record mutation
owners, but choosing how they compose with Prototype selection, Inspector
editing, flow creation, history, persistence, and realtime publication would
be new product semantics without an authoring-proven fixture. The documented
single-source connection geometry, action reorder, Flow, media, and canvas
realtime owners remain untouched.

## Positive fixture requirement

Before implementation:

1. Acquire a small real Figma file with at least two independently authored
   hotspot nodes and one top-level destination frame.
2. Record the selected node IDs and whether the connection starts from an
   individual selected object edge or a selection carrier.
3. Perform one bulk canvas drag and save the exact resulting per-source
   interaction IDs, trigger, action, destination, transition, duration, and
   easing.
4. Prove that one Undo removes every created interaction and one Redo restores
   every record without changing the multi-selection.
5. Save and decode the file, reload it, and verify the Canvas, Inspector, and
   Layers surfaces remain synchronized.
6. Capture one sender/receiver realtime operation and prove the whole batch is
   published and applied atomically.
7. Repeat the Inspector-plus entry point separately; do not infer it from the
   canvas-drag result.

## Current verification boundary

- Official bulk-selection and same-destination behavior: documented.
- Registered corpus positive authoring fixture: absent across all 55 jobs.
- Existing local canvas create owner: source-audited as single-source.
- Bulk Canvas/Inspector/Layers synchronization, atomic history, reload, and
  realtime: unverified and intentionally unimplemented.
- One bounded live Figma observation opened no existing tabs and reached only
  the Help/zoom toolbar, status, and alert shell. It exposed no editable canvas,
  selection carrier, or connection handle, so live pixels and gestures are
  explicitly unverified and were not retried.

Evidence:
`trash/figma-live-inspection/prototype-conn-009-bulk-connections-2026-07-29/`.
