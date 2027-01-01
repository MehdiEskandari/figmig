# Videos in prototypes playground live audit

Fixture: `videos-prototypes`

Audit date: `2026-07-28`

Status: `in_progress`

This audit records only states that were locked to the same node, zoom, pan,
selection, and pointer state in live Figma and Figmig. A clean root does not
certify the rest of the page or document.

## Landing page `32:1260`

The page has three top-level roots in the audited manifest:

| Root | Type | Authored bounds | Result |
| --- | --- | --- | --- |
| `557:1757` Example: Landing page | Frame | `0, 0, 1280 × 720` | clean at matched 93% zoom and pan |
| `557:1806` Example - Landing page | Frame | `1520, 0, 1280 × 720` | clean at matched 93% zoom, pan, and neutral pointer |
| `1951:2221` Assets | Section | `1520, 800, 1280 × 1312` | clean at matched 51% zoom, pan, and neutral pointer |

### `557:1757` evidence

- The nested `1863:3002` next-link is 180 × 48 with 8 radius in both apps.
- Its subpixel-normalized artwork crop is visually clean. The JPEG crop MAE is
  2.54, so this is not recorded as pixel-exact.
- The full root matches for typography, spacing, illustration geometry,
  selection bounds, and the visible prototype connection handle/arrow.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-next-link-1863-3002-100pct-artwork-crop.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-next-link-1863-3002-100pct-artwork-crop-aligned.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-landing-root-557-1757-93pct-selected-reference.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-landing-root-557-1757-93pct-selected.jpg`

### `557:1806` evidence

- The first local capture showed a dotted outline around child `557:1814`.
  This was not a renderer defect: the local pointer was over container
  `557:1813`, which intentionally exposed its child hover outline, while the
  Figma pointer was outside the root.
- With both pointers moved to the same neutral screen coordinate, the outline
  disappeared and the full root matched, including the imported image/fill
  stack and selection chrome.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-landing-example-root-557-1806-93pct-selected-pointer-neutral-reference.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-landing-example-root-557-1806-93pct-selected-pointer-neutral.jpg`

### Scrolling homepage `557:1819` and direct Present recursion

- A fresh pristine-manifest Design comparison selected the exact nested
  instance at 100% zoom. After normalizing the application-chrome offset by
  `+5, +28`, the `648 × 488` crop has MAE `4.7038` across `862,275` RGB
  samples. Geometry, clipping, stroke, inherited video-fill stack, and resting
  selection chrome are clean; no Design renderer patch was justified.
- Direct Present at the second Landing frame exposed three shell/runtime
  defects. Figmig collapsed the no-flow page to `1 / 1`, ignored Figma's
  explicit `show-proto-sidebar=1` anonymous Flows panel, and left an orphan
  Flows header button after the panel closed. The local shell now keeps both
  authored frames (`2 / 2`), renders the `240 × 672` `Flows / No description`
  panel, and closes to the same header state as Figma: no Flows button and
  Comment at `x=48, y=1, 48 × 46`.
- A trusted wheel gesture reaches the exact materialized overflow endpoint
  `0,-644` for `virtual:557:1819:453:2266`. The purple browser header remains
  fixed, the 10-second plant video replaces the hero owner, and Previous then
  Next restores the same endpoint in both applications.
- Recursive Restart verification found a separate state mismatch. Live Figma
  preserves the settled offset for this anonymous direct-frame Present at both
  the top and bottom bounds; Figmig reset it to zero. Restart now retains the
  anonymous Present scroll maps while named-flow Restart keeps its existing
  global scroll reset contract. A served post-fix Restart remains at `0,-644`
  and paints the same bottom composition as Figma.
- Video clocks advance independently and cannot be locked to a common frame.
  The comparison therefore treats moving video pixels as dynamic state and
  closes the deterministic geometry, clipping, fixed-position, shell,
  endpoint, history, and Restart contracts.
- Evidence:
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/design-resting-before.json`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/figma-design-557-1819-aligned.png`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/local-design-557-1819-aligned-before.png`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/figma-present-shell-open-reference.jpg`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/local-present-shell-open-after.jpg`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/figma-present-sidebar-closed-reference.jpg`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/local-present-sidebar-closed-after.jpg`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/figma-present-restart-reference.jpg`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/local-present-bottom-after-restart-after.jpg`
  - `trash/figma-live-inspection/videos-scrolling-homepage-557-1819-2026-08-02/present-after.json`

### `1951:2221` evidence

- The section and its visible Scrolling homepage instance match at exact 51%
  zoom after pan normalization.
- The differing bottom toolbar overlap is application viewport chrome outside
  the authored section; it is not counted as document artwork.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-landing-assets-1951-2221-51pct-selected-reference.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-landing-assets-1951-2221-51pct-selected.jpg`

## Frame interactions `32:1261`

The page has five top-level roots in the audited manifest:

| Root | Type | Result |
| --- | --- | --- |
| `524:1790` Example: Frame interactions | Frame | clean at matched 93% zoom, pan, and neutral pointer |
| `524:1753` Example - Frame interactions | Frame | artwork clean at matched 92% zoom; instance Change-to canvas chrome verified |
| `1045:2261` Auto play | Frame | incident connection geometry and overlapping hit priority verified at matched 138% zoom |
| `1045:2265` Pause | Frame | incident connection set verified at matched 93% zoom and pan |
| `1535:2715` Assets | Section | reciprocal variant-pair wire geometry verified at matched 100% zoom |

### `524:1790` evidence

- The root matches for visible copy, play/pause illustration geometry,
  authored connector arrows, and selected-frame chrome.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-root-524-1790-93pct-selected-reference.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-root-524-1790-93pct-selected.jpg`

### Video connection `1045:2262`

- Live Figma and local Viewer were locked to node `1045:2262` at 93% zoom
  with matching pan and pointer state.
- Both draw the existing horizontal connection from the selected video's
  left-center to Pause frame `1045:2265`.
- Clicking the wire midpoint opens the interaction detail editor in both
  applications with 300 ms duration and custom cubic `0.8, 0, 0.2, 1`.
- The initial local capture lacked Figma's centered video-play selection
  control, kept resize/create chrome visible after wire selection, and anchored
  the interaction editor beside the inspector instead of the clicked wire.
- The selection chrome owner now emits the video control, suppresses transform
  and create chrome while the connection is selected, and anchors the editor
  to the canvas click. The post-fix editor box is `242 × 552` at
  `x=520, y=473.39`; the matched Figma reference begins at `x=521, y=473`.
- Targeted visual metrics:
  - play-control crop MAE: `36.9605 → 14.1785`
  - selected wire/video crop MAE: `3.7089 → 3.4448`
  - clicked interaction-popover crop MAE: `70.4743 → 9.1483`
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-video-1045-2262-93pct-prototype-wire-reference.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-video-1045-2262-93pct-wire-click-reference.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-video-1045-2262-93pct-prototype-wire-before.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-video-1045-2262-93pct-wire-click-before.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-video-1045-2262-93pct-prototype-wire-after.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-video-1045-2262-93pct-wire-click-after.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-video-1045-2262-wire-click-reference-local-after.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-video-1045-2262-wire-click-after-heatmap.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-video-1045-2262-wire-metrics.json`

### Pause incident connections `1045:2265`

- Selecting the Pause frame in live Figma paints the complete incident set:
  descendant outgoing `1045:2274 → 1045:2261`, then incoming
  `1045:2262 → 1045:2265`.
- Figmig now preserves that paint order, keeps both non-selected edges pale,
  suppresses the unrelated selected-ancestor create handle, and promotes the
  real descendant source when the overlapping incoming wire is clicked.
- The aligned frame crop MAE is `3.6876`; the sampled pale wire center is
  `[169, 214, 247]` in Figma and `[169, 210, 242]` in Figmig.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-pause-1045-2265-93pct-incident-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-pause-1045-2265-93pct-incident-final-pale.png`

### Instance Change-to canvas chrome `524:1748` / ancestor `524:1753`

- Live Figma keeps the instance-owned `SWAP_STATE` action in
  `Variant interactions / Click / Change to…`, but does not draw a canvas
  noodle from the instance to its component definition and does not show a
  connection-create handle.
- Figmig previously leaked a pale descendant wire from instance `524:1748`
  through ancestor `524:1753` to variant definition `451:2394` under Assets.
- Canvas eligibility now excludes only instance-owned `SWAP_STATE` actions.
  Import, inspector authoring, runtime behavior, and persistence remain intact.
  Inspector-only interactions also suppress the unrelated create handle.
- Served recheck:
  - child selected: `0` wire groups, `0` create handles, Change-to row retained;
  - ancestor selected: `0` wire groups, `0` create handles;
  - the former wire point hits the scene board, opens no editor, and selects no
    connection.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-child-524-1748-selected-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-child-524-1748-selected-before.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-child-524-1748-prototype-selected-final.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-root-524-1753-selected-reference-no-swap-wire.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-root-524-1753-selected-final-no-swap-wire.png`

### Aligned root artwork `524:1753`

- Figma and Figmig were aligned to the same `0.92` scale and
  `x≈400, y≈98` selected-root boundary before comparison.
- The interior document-artwork crop MAE is `4.4477`. Residual heat is
  concentrated in video/JPEG and text antialiasing rather than size, position,
  spacing, or shadow geometry.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-root-524-1753-92pct-aligned-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-root-524-1753-92pct-aligned-final.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-root-524-1753-92pct-heatmap.png`

### Auto play incident connections `1045:2261`

- At matched `1.38` scale and pan, both applications paint the same two
  overlapping incident connections with no unrelated create handle:
  descendant outgoing `1045:2262 → 1045:2265` and incoming
  `1045:2274 → 1045:2261`.
- The first local hit test opened the incoming play-button interaction, while
  Figma opened the earlier document source, video `1045:2262`, with
  destination Pause.
- Incident SVG paint order now reverses the stable document-source order so
  the first source owns an overlap hit, independent of whether it is incoming
  or descendant for the currently selected ancestor.
- Repeating the identical `x=430, y=429` click selects `1045:2262` and opens
  `Navigate to / Pause` in both applications.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-auto-play-1045-2261-138pct-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-auto-play-1045-2261-138pct-final.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-auto-play-1045-2261-overlap-hit-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-auto-play-1045-2261-overlap-hit-final.png`

### Matching-video playback `1045:2261 ⇄ 1045:2265`

- The video layers `1045:2262` and `1045:2266` share the same decoded video
  asset and layer name. The forward Navigate uses 300 ms Smart Animate, the
  play-button return uses 500 ms Smart Animate, and both keep Reset video
  position disabled.
- Live Figma and Figmig expose the same selected-video Prototype settings:
  Autoplay, Loop, and Sound are all checked.
- A paired Present cycle now matches in both applications. Auto play is
  playing and audible; clicking it preserves progress into Pause while the
  destination remains paused, audible, and at rate 1; clicking the centered
  play polygon returns to Auto play at the retained progress and resumes.
- The first local forward handoff incorrectly copied the source's playing
  state onto the paused destination. Matching-layer handoff now preserves
  progress only, while the destination's authored pause, sound, and rate own
  the new media element. Same-node reload restoration still retains the full
  runtime state.
- Recursive reverse-path verification found a second defect: the rotated play
  polygon's correct `3332.58, 173, 134.42 × 134.42` decoded box was projected
  to `3159.58, 3505.58` during vector hit testing and clipped away. Decoded
  local bounds now pass through the absolute affine matrix exactly once. The
  served audit reports the exact decoded/display/vector rectangle, resolves
  click source `1045:2274`, and handles the reverse navigation.
- Local hard reload preserved Pause at `11.309 s` with paused, sound, and rate
  unchanged; Restart cleared the retained playhead to `0`.
- Evidence:
  - `trash/figma-live-inspection/prototype-state-005-video-progress-2026-08-01/auto-play-pause-paired-closure.json`

### Matching-video settings `1045:2262` / `1045:2266`

- Current live Figma and local Figmig agree on both authored states: Auto play
  is Autoplay on, Loop on, Sound on; Pause is Autoplay off, Loop on, Sound on.
- Paired physical clicks toggled and restored Autoplay, Loop, and Sound in the
  Pause node. Both Loop states and both Sound states use byte-identical live
  Figma SVG paths in Figmig.
- Recursive visual inspection found the local controls still used old 16 px
  glyphs, one-pixel input carriers, and blue checked paint. They now use the
  current four 24 px Figma icons, 24 × 24 input carriers, and white
  `currentColor` paint. Live and local Loop/Sound carriers align at
  `1180/1208, 344` in the matched viewport.
- Local Loop off survived a hard reload. Restoring Loop on survived a second
  hard reload while Autoplay remained off and Sound remained on; live Figma
  was also restored to the original values.
- One initial live Auto play capture briefly showed a blank video carrier and
  a later Pause capture loaded the image normally. This is transient live
  asset loading, not an authored blank frame, so no renderer change was made.
- Evidence:
  - `trash/figma-live-inspection/prototype-video-002-current-2026-08-01/video-settings-current-paired-closure.json`

### Assets reciprocal variant connections `1535:2715`

- At matched 100% zoom and selected-root bounds, Figma paints the reciprocal
  `SWAP_STATE` pair between variants `451:2372` and `451:2394` as two
  pale-purple curved noodles. Each target arrow remains on the component-edge
  baseline while its source circle occupies a screen-fixed lane 14 px below.
- Figmig previously collapsed both actions onto coincident straight blue
  lines. The canvas overlay now applies the lane only when both endpoints are
  variants and each owns a reciprocal `SWAP_STATE` action. Ordinary one-way
  connections retain their existing straight geometry and blue styling.
- Final local DOM paths are mirrored cubics:
  `M 3244 2123.99 C 3184 2123.99 3184 2110 3124 2110` and
  `M 3124 2123.99 C 3184 2123.99 3184 2110 3244 2110`.
  The selected Assets root shows two connection groups and no unrelated create
  handle.
- Painted wire bounds match within one pixel:
  Figma `(922, 420)–(1053, 446)` and Figmig
  `(923, 420)–(1053, 445)`. The aligned `160 × 70` crop MAE improves from
  `16.3247` to `5.6641` (`65.3%`).
- A fresh `1045:2262 → 1045:2265` Prototype-mode recheck keeps the ordinary
  connection as one non-variant straight `L` path in both Figma and Figmig.
- Selecting the Playing-to-Paused noodle opens the same 300 ms custom-bezier
  editor in both applications. Figma labels the inspector target `Paused` and
  uses its reciprocal-arrow Change-to glyph. Figmig previously exposed the
  internal assignment `Play-Pause=Paused` beside a navigation arrow.
  The shared display resolver now extracts only the variant value while leaving
  the raw assignment untouched for authoring and persistence, and the row uses
  the exact live Figma `24 × 24` Change-to SVG path. A served recheck confirms
  target `Paused`, exact SVG path equality, selected connection state, and the
  editor still open.
- Closing either the forward or reverse connection editor with its X now clears
  the connection selection and restores the ordinary selected-variant canvas
  state. Escape remains on its separate lifecycle.
- The identical Paused post-close state exposed two additional chrome defects:
  Figmig painted a new blue prototype-create handle despite the selected
  variant already owning a visible canvas connection, and centered Add variant
  below the whole component set. The create rule now suppresses only that
  selected node's duplicate handle whenever it already owns a visible canvas
  connection. Ordinary unconnected nodes remain eligible, and the earlier
  inspector-only interaction contract remains unchanged. Add variant uses the
  selected child variant for geometry and retains the component set as its
  mutation owner.
- Fresh served-state metrics show `0` prototype-create handles, both reciprocal
  wire paths retained, Add variant centered within `0.009 px` of the selected
  variant, and its top edge exactly `27 px` below the variant.
- Opening the reverse interaction from the inspector and pressing Escape once
  closes the editor while preserving the selected Paused variant in both
  applications. A second-Escape experiment used different focused sidebar
  controls, so that state remains explicitly unverified and produced no patch.
- A separate selected-video reload check confirms that wire/editor selection is
  transient while the authored action is durable: before reload the existing
  wire is selected and its editor is open; after reload both transient states
  are clear, while one `1045:2262 → 1045:2265` wire and the `Pause` inspector
  target remain.
- Prototype Restart also once again clears both retained scroll offsets and
  media-owner runtime state before returning to the start frame. The full
  Prototype authoring contract passes `38/38`.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-assets-1535-2715-100pct-reciprocal-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-assets-1535-2715-100pct-reciprocal-before.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-assets-1535-2715-100pct-reciprocal-after-final.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-assets-reciprocal-wire-after-final-6x.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-assets-reciprocal-wire-after-final-heatmap-6x.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-assets-reciprocal-wire-metrics.json`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-video-1045-2262-one-way-regression.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-video-1045-2262-one-way-regression.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-assets-reciprocal-wire-selected-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-assets-reciprocal-wire-selected-before.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-assets-reciprocal-wire-selected-label-icon-after.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-reciprocal-editor-close-chrome-fresh-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-reciprocal-editor-close-chrome-final.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-reciprocal-editor-close-chrome-metrics.json`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-video-1045-2262-one-way-regression.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-video-1045-2262-create-handle-suppressed-final.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-video-1045-2262-create-handle-metrics.json`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-reciprocal-inspector-escape-reference.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-reciprocal-inspector-escape.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-video-1045-2262-wire-selected-before-reload.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-video-1045-2262-after-reload.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-video-1045-2262-wire-reload-metrics.json`

### Canvas connection history and deletion lifecycle `524:1790 → 524:1753`

- A real pointer drag from the selected unconnected frame's create handle to
  the adjacent frame creates a `Navigate to` action, paints one wire, and opens
  the interaction editor.
- Undo removed the action and wire but initially left the transient
  `prototypeConnectionSelection` pointing at the deleted action. That stale
  selection suppressed the ordinary create handle, even though the selected
  source had returned to zero interactions.
- History restore now reconciles transient editor/connection references against
  the restored node action. It clears only references whose action no longer
  exists; valid references survive unchanged.
- Fresh served UI sequence:
  - create: `1` row, `1` wire, editor open, `0` create handles;
  - undo: `0` rows, `0` wires, editor closed, `1` create handle;
  - redo: `1` row, `1` wire, editor closed;
  - select wire + Delete: `0` rows, `0` wires, `1` create handle;
  - full reload + Prototype + Fit: the deleted interaction remains absent and
    the same `16 × 16` create handle returns at
    `(689.7133, 309.6027)`.
- The end state is the fixture's original no-connection state. The focused and
  full Prototype suites pass `60/60`. Figma's selected-frame artwork baseline
  is retained, but the current Figma tab could not be kept on an equivalent
  undo focus state, so the exact Figma undo keystroke subcheck is not claimed.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/figma-frame-interactions-root-524-1790-93pct-selected-reference.jpg`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-524-1790-patched-create.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-524-1790-patched-undo.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-524-1790-patched-redo.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-524-1790-patched-delete.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-frame-interactions-524-1790-patched-delete-reload.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/frame-interactions-524-1790-create-undo-redo-delete-reload-metrics.json`

### Mixed multi-interaction source `62:3072`

- The decoded `Video 1` rounded rectangle on Social media drag interactions
  owns two ordered interactions:
  `107:1368 Click → Play/Pause` and
  `92:1025 Drag → Social/2`.
  Only the Navigate action paints a canvas connection.
- In the served viewer the inspector preserves that order and paints exactly
  one `62:3072 → 62:3100` wire. Selecting that wire and pressing Delete removes
  only the Drag interaction; the Click media action remains in row zero.
- Removing the remaining Click row through its actual inspector minus control
  leaves zero interactions. The paired undo/redo sequence preserves the exact
  intermediate states:
  two rows/one wire → one row/no wire → zero rows/no wire, and the reverse.
- After two final undos and a full served reload, both original interaction IDs,
  their order, and the single wire are restored. No temporary authoring change
  remains in the fixture.
- A bounded direct Figma navigation retained `node-id=62-3072` but returned no
  canvas, so the exact live-Figma selection/delete subcheck is unavailable and
  is not reported as a visual pass.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-multi-interaction-baseline.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-after-delete-wire-only.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-after-delete-wire-undo.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-after-delete-wire-redo.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-after-remove-all.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-after-two-undos-restored.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-restored-after-reload.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/social-drag-62-3072-multi-interaction-delete-history-reload-metrics.json`

### Navigate destination eligibility and history `62:3072`

- The decoded Drag interaction `92:1025` initially targets top-level frame
  `62:3100 Social/2`.
- Its live local Destination menu contains only the seven current-page
  top-level roots. Nested frames and instances are absent, while source-owning
  frame `62:3070 Social/1` is present but disabled. The current contract also
  admits the top-level `1575:2720 Assets` section; exact Figma acceptance of
  that section remains unverified while the live reference canvas is
  unavailable.
- Choosing the actual `Social/3` option updates the inspector row and wire
  destination to `62:3130`; the path changes from the adjacent straight
  `M 3224 1399.5 L 3259 1399.5` route to the longer curved route.
- Undo restores `Social/2`, redo returns `Social/3`, and a final undo plus full
  reload retains the decoded `Social/2` destination, both interaction IDs and
  their original order. No fixture mutation remains.
- Evidence:
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-destination-menu.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-destination-social-3.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-destination-undo-social-2.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-destination-redo-social-3.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/local-social-drag-62-3072-destination-restored-reload.png`
  - `trash/figma-live-inspection/videos-prototypes-2026-07-28/social-drag-62-3072-destination-restrictions-history-reload-metrics.json`

## Layers disclosure `1863:2714`

- Live Figma and Figmig were locked to the same `Playground asset` row while
  video `1534:2746` remained selected. Both disclose and collapse the row, then
  return focus to their `role=application` input.
- Figmig's caret paths and click lifecycle were already correct. Its disclosure
  was incorrectly exposed as a separately named accessibility control, making
  the row read `Expand layer Playground asset`; it also used 38% white and
  local centering/padding metadata instead of Figma's resting icon contract.
- The disclosure now has `aria-hidden=true`, no independent accessible name,
  Figma's exact 16 px SVG metadata and fill expression, 40% resting white,
  `0 4px` padding, normal flex justification, and zero minimum size. The row's
  accessible name is exactly `Playground asset` in both applications.
- Fresh paired row crops and DOM/computed-style checks validate the resting
  icon placement, paint, semantics, both SVG paths, expansion state, and focus
  transfer. The pointer transport did not establish DOM `:hover`, but the live
  CSSOM closes the paint question directly: the disclosure keeps
  `--color-icon-tertiary` at 40% white and the hover rule changes only the row
  background. Figmig's unsupported 62% hover/focus/active override was removed.
- Evidence:
  - `trash/figma-live-inspection/layers-disclosure-parity-2026-08-01/figma-step-1-disclosure.json`
  - `trash/figma-live-inspection/layers-disclosure-parity-2026-08-01/local-before-step-1-disclosure.json`
  - `trash/figma-live-inspection/layers-disclosure-parity-2026-08-01/local-after-step-1-disclosure.json`
  - `trash/figma-live-inspection/layers-disclosure-parity-2026-08-01/closure.md`

## Layers row actions `1534:2746`

- The selected `video` row was held in the same live Figma and Figmig state.
  Figma hides the normal lock/visibility action container at rest and reveals
  it as `display:flex` on row hover with no opacity, transform, or width
  animation.
- Figmig previously translated the controls by 2 px and animated the container,
  spacer, and buttons over 120 ms. The controls were removed from keyboard tab
  order, used abbreviated titles, painted at 89.8% white, had square corners,
  and exposed the opposite visibility checkbox state.
- Normal concrete, virtual, and local Layers rows now use immediate reveal,
  two 24 px controls with an 8 px right inset, 5 px radii, `tabindex=0`, exact
  `Toggle layer locking` / `Toggle layer visibility` tooltips, Figma's exact
  SVG fill expression and white paint, `#4a5878` hover, 10% white active, and a
  1 px `#0c8ce9` focus-visible outline offset by 1 px.
- Visibility now follows the live native checkbox contract: unchecked means the
  layer is visible and checked means it is hidden. Paired live/local keyboard
  evidence closes hide, undo, redo, and show with the exact 16 px hidden SVG,
  selected hidden component color, preserved selection, and local reload.
- The paired lock lifecycle now also closes lock, undo, redo, and unlock. The
  exact 16 px lock SVG persists in Layers; the selected video keeps its purple
  component outline while every resize handle and dimension badge disappears.
  Effective-lock badge suppression is shared by the DOM frame, settled chrome
  snapshot, document preview, and interactive Inspector preview owners.
- Evidence:
  - `trash/figma-live-inspection/layers-row-actions-parity-2026-08-01/figma-step-1-disclosure-hover.json`
  - `trash/figma-live-inspection/layers-row-actions-parity-2026-08-01/local-before-step-1-disclosure-hover.json`
  - `trash/figma-live-inspection/layers-row-actions-parity-2026-08-01/local-after-step-1-disclosure-hover.json`
  - `trash/figma-live-inspection/layers-row-actions-parity-2026-08-01/figma-step-2-row-actions.json`
  - `trash/figma-live-inspection/layers-row-actions-parity-2026-08-01/local-before-step-2-row-actions.json`
  - `trash/figma-live-inspection/layers-row-actions-parity-2026-08-01/local-after-step-2-row-actions.json`
  - `trash/figma-live-inspection/layers-row-actions-parity-2026-08-01/closure.md`
  - `trash/figma-live-inspection/layers-mutation-parity-2026-08-01/video-layer-visibility-crop-lock.json`

## Video Layers, Inspector, and Crop `1534:2746`

- The imported video now owns Figma's exact 16 px Layers video SVG, the
  `Video` Inspector title, and the resting three-action header: Select matching
  layers, Crop image, and More. The resting bottom Crop pill is absent.
- Crop opens the bottom toolbar and Video paint picker together, collapses the
  Inspector header to its active Crop action, disables rotate and both flip
  actions, changes selection chrome to blue, and removes the `Video` suffix
  from the `300 × 282` badge. The first Escape closes Crop but retains the
  picker; the second Escape closes the picker.
- Resting component selection uses the purple `300 × 282 · Video` badge. A
  direct hidden state retains selection with Figma's exact hidden SVG and
  tertiary component paint. A direct lock retains only the purple rectangular
  outline and exact lock SVG while removing handles and the badge across every
  selection-chrome owner.
- Two-client propagation is now paired for direct and inherited visibility and
  locking. A parent mutation reaches the selected video in the second client
  within the 900 ms observation window. The inherited child uses Figma's exact
  16 px center-dot SVG in the affected visibility or lock column, while the
  parent retains the direct hidden or lock SVG. Hidden descendants use the
  component-tertiary row tone; locked descendants retain the component tone,
  purple outline, and video play control while suppressing handles and the
  dimension badge. Every live and local mutation was restored.
- Evidence:
  - `trash/figma-live-inspection/layers-mutation-parity-2026-08-01/video-layer-visibility-crop-lock.json`
  - `trash/figma-live-inspection/layers-realtime-peer-parity-2026-08-01/video-parent-visibility-lock-peer-propagation.json`

## Reset-positive video state `1534:2770`

- Live Figma and Figmig expose the same nested Change-to authoring state on
  `Component 7/play`: On click, destination `start`, Smart animate, Ease in
  and out, `500ms`, legacy state management, and one checked
  `Reset video states` row.
- Recursive panel inspection found that Figmig also exposed
  `Reset scroll position` for this legacy Change-to action. Figma does not.
  Legacy `SWAP_STATE` authoring now suppresses only that unrelated row; modern
  state management and Navigate reset-scroll behavior remain unchanged.
- A clean direct Present run reproduced Chromium rejecting the authored
  unmuted autoplay with `NotAllowedError`. Figma keeps this direct autoplay
  moving muted, then a real Play Again click resets to zero and plays unmuted.
  Figmig now retries muted only for that policy rejection, without changing
  the authored sound state.
- The paired physical cycle now closes in both applications: the start video
  crosses four seconds, the paused end variant exposes `Play Again?`, the
  click resets to zero and resumes unmuted, and the second crossing restores
  the same terminal end variant. A fresh local reload retains the end state,
  and the reset remains functional after reload.
- Evidence:
  - `trash/figma-live-inspection/prototype-video-reset-positive-2026-08-01/reset-positive-paired-closure.json`

## Mute/Unmute action `1499:2751 → 1426:2603`

- Live Figma and Figmig expose the same selected-control authoring state on
  page `1313:2612`: `Click / Mute/Unmute`, target `video`, behavior `Toggle`,
  plus the inherited `Click / Change to…` variant interaction.
- Recursive dialog inspection found that Figmig reused an older Close glyph
  and named the control `Close interaction editor`. The dialog now uses the
  current Figma 24 px Close SVG byte-for-byte and the exact accessible name
  `Close`; the rest of the visible field order, values, spacing, and icons
  match in the paired screenshots.
- Recursive keyboard inspection also found that Figma's `Video` and
  `Behavior` selectors are owned listboxes: focus remains on the field while
  Arrow keys move `aria-activedescendant`, selection changes only on commit,
  and Escape closes the selector without closing the Interaction dialog.
  Figmig previously exposed combobox buttons, focused popup options, and let
  capture-phase Escape close the whole dialog. It now matches Figma's roles,
  ownership, active-descendant, commit, and Escape lifecycle; the local
  closed/open/ArrowDown/Escape sequence was rechecked in the browser.
- Paired physical playback now closes on this branch. Live changes `volume →
  muted → volume`; a true coordinate click on Figmig's visible 32 × 32 control
  changes the playing video to `muted=true`, then restores `muted=false`
  without pausing or resetting its playhead.
- Enabling screen-reader adaptation exposed an additional functional defect:
  Figmig rendered the same semantic `volume` button, but its zero-geometry
  semantic tree was a sibling of the viewport and activation was only handled
  inside the viewport listener. The tree now owns a direct click listener and
  delegates hyperlink or `ON_CLICK` activation through one exactly-once helper.
- The browser wrapper cannot physically activate that clipped semantic button:
  locator press and physical Enter or Space can focus it but emit no native
  click in this backend. Pure dispatch and direct-listener contracts are
  green, but one real VoiceOver/NVDA/JAWS activation remains a manual gate.
  The temporary screen-reader setting was restored off after the audit.
- The distinct Chapters `1575:2743 → 1575:2735` and Do more with video
  `1616:2761 → 1616:2753` placements now have the same paired authoring and
  physical playback proof. Both live Figma and Figmig complete `volume →
  muted → volume`; local playback remains active and loop-aware playhead
  measurements prove that neither click resets the video. All three physical
  branches are closed. ACT-013 remains partial only for the real assistive-
  technology activation gate.
- Recursion exposed and closed a separate Present lifecycle defect: changing
  the local same-document route from Chapters to Do more while Present was
  active changed the URL but retained the Chapters playback scene. Reload
  continuity now defers to an explicitly routed page or resolved starting
  frame, and hash-only navigation restarts the active session on the routed
  frame. Browser revalidation closes both route shapes and proves that Back to
  editor restores the routed selection.
- The recursive Chapters Present-shell audit now closes the former history and
  framing discrepancies. Live Figma and Figmig both expose `2 / 2`, the same
  1280 × 720 Fill geometry, and the same direct-flow chrome. The five scale
  modes use Figma's exact URL parameters and `Z` cycle; Actual size and Fit
  width and height are Recommended, while Fit width, Fill screen, and
  Responsive are Other scaling options. Options and Advanced menus match their
  live row geometry, focus rules, check and chevron SVG paths, shortcut and
  hint URL state, accessibility dialog, and offline status surface. Hide UI
  removes both header and footer, adds `hide-ui=1`, emits Figma's transient
  `Press ⌘\\ to show the Figma UI again` alert with `Copy sharing link`, and
  restores through the physical platform shortcut. Both Present surfaces were
  returned to Actual size with UI visible and temporary accessibility settings
  off after the audit.
- Evidence:
  - `trash/figma-live-inspection/prototype-act-013-mute-unmute-2026-08-01/closure.json`
  - `trash/figma-live-inspection/prototype-present-cross-page-stale-2026-08-01/reproduction.json`
  - `trash/figma-live-inspection/prototype-present-shell-chapters-2026-08-01/closure.json`

## Open queue

1. Complete ACT-013 with one native assistive-technology activation of the
   semantic control; all pointer-driven authoring and playback branches are closed.
2. Audit the local application-toolbar vertical position separately from
   document artwork; it overlaps the selected root higher than Figma.
3. Return to the iOS MessageThread child `1136:10747` when the live Figma
   reference can render it; it remains unverified, not passed.
