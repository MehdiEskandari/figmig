# Prototype parity priority queue

Matrix version: `1.0.0`

Official source review: `2026-07-28`

This queue is ordered by user impact, fixture availability, implementation
risk, and how many matrix rows a single evidence batch can resolve.

Latest recursive audit (`2026-08-01`): TRIG-011 / ANIM-003 now has paired
in-flight evidence for Videos `1534:2746 → 1534:2749`. The exact SVG Trigger
and Action menus, `408×384` runtime-root preservation, nested replay scaling,
and live DOM-video ownership are closed. The retained source canvas exposes
`virtual:1534:2800:1534:2746` instead of fading an opaque document-plane hole
over the video. Screenshot completion latency is recorded separately for live
and local; arbitrary-node Smart Animate and exact paired reload pixels remain
open, so Batch 1 stays `in_progress`.

TRIG-012 now has its missing positive archive and assembled proof. The official
Product Education video resource was copied and exported intact, then a
disposable live edit authored `When video ends -> Frame 2` on its exact
14.5145-second MP4. Live Figma and Figmig match the authoring row, exact SVGs,
wire, natural terminal navigation, and replay reset. The recursive Inline
Preview failure is fixed by recognizing a fully live-video-owned frame without
loosening readiness for mixed raster content. Evidence:
`trash/figma-live-inspection/prototype-trig-012-video-ends-2026-08-01/closure.md`.

TRIG-003 now has fresh assembled Inspector and physical pointer evidence on
Videos PopUp `919:5837`. Live Figma and Figmig match the compact Hover row,
exact 24px SVG, Smart Animate destination/easing/duration, terminal video-owned
hover state, stable-inside retention, and automatic leave return. Recursion
found that the expanded Trigger field incorrectly reused the compact `Hover`
label and that its selected-row carrier and control weight drifted from UI3.
The focused split-label/CSS fix restores `While hovering`, the full expanded
trigger taxonomy, 1px/5px summary carrier, transparent selected-row background,
and weight 450 controls. A common-timestamp in-flight pixel pair and visible
component-set wire remain open. Evidence:
`trash/figma-live-inspection/prototype-trig-003-hover-2026-08-01/closure.md`.

TRIG-004 now has fresh paired Inspector and physical primary-mouse evidence on
Community Card `94:1411`. Live Figma and Figmig match the full While pressing
editor, exact 24px matching-interactions SVG, two-object matching selection,
dotted purple handle-free canvas chrome, one-history batch editing, settled
pressed state, and release return. The playback recursion also found and fixed
100% Android Large overflow positioning: an over-height `393 × 830` device now
pins to the presentation aperture at `y=60` instead of clipping its top at
`y=-55`; Fit remains unchanged. Touch, pen, paired hard-reload pixels, the
off-canvas wire, and a common-timestamp in-flight pair remain open. Evidence:
`trash/figma-live-inspection/prototype-trig-004-while-pressing-2026-08-01/closure.md`.

ACT-013 now closes every distinct pointer-driven Mute/Unmute branch in the
Videos fixture. Video player controls, Chapters, and Do more with video have
paired authoring plus physical live/local `volume → muted → volume` playback;
the videos remain playing and their playheads do not reset. Recursive selector
inspection also fixed the media fields' owned-listbox, active-descendant, and
Escape lifecycle. A real VoiceOver/NVDA/JAWS activation remains the only
ACT-013 gate. The same pass reproduced and fixed a separate P0 Present lifecycle
defect: a mismatched reload snapshot or active hash route could retain the old
Chapters scene after routing to Do more. Explicit pages/starting frames now
supersede stale continuity, both full-reload and hash-only routes are browser-
verified, and Back to editor restores the routed selection. Evidence:
`trash/figma-live-inspection/prototype-act-013-mute-unmute-2026-08-01/closure.json`
and
`trash/figma-live-inspection/prototype-present-cross-page-stale-2026-08-01/reproduction.json`.

The same recursion now closes the Videos Chapters Presentation shell. Live and
local expose the same `2 / 2` direct-flow history, 1280 × 720 framing, title and
header controls, exact SVG paths, five-mode URL contract and `Z` cycle,
Recommended/Other scale ordering, Options/Advanced geometry, shortcut and hint
parameters, accessibility settings, offline status, and Hide UI lifecycle.
Hide UI removes both chrome bars, writes `hide-ui=1`, presents the exact
shortcut alert and `Copy sharing link` action, and restores through the physical
platform shortcut. The final live/local state is Actual size with UI visible,
default shortcuts and hints enabled, and screen-reader adaptation off. Evidence:
`trash/figma-live-inspection/prototype-present-shell-chapters-2026-08-01/closure.json`.

| Batch | Scope | Matrix rows | Status | Evidence and completion gate |
| --- | --- | --- | --- | --- |
| 0 | Official Help inventory and versioned matrix contract | all | passed | Official source set, atomic lane mapping, plan tags, explicit unsupported/unverified statuses, and validator |
| 1 | Core transition families and Smart Animate properties | `ANIM-002`–`ANIM-009` | in_progress | ANIM-002 Videos page `1313:2612` play-toggle instance `1499:2732` now has fresh paired authoring and assembled terminal playback evidence: live Figma and local expose the same Click Change to Play, Dissolve, Custom bezier, `250ms / [0.7,0,0.3,1]` record beside the Click Play/Pause action, and both Present surfaces complete Pause ↔ Play. The local transition audit proves one captured 29.6×29.6 source owner over the already-published destination with exact duration/easing and terminal cleanup. Fresh recursion also closes both decoded timed overlay lanes: live and local match Video hits at `7.00s → Carousel overlay / 450ms Linear Dissolve` and `3.00s → overlay / 500ms Linear Dissolve`, and same-viewport playback reaches the same manual-positioned terminal overlay geometry after autoplay. Browser action/screenshot latency still prevents an honest common-timestamp opacity sample for the 250ms, 450ms, and 500ms windows; corpus-absent NAVIGATE Dissolve also remains open. The second overlay pair exposed and fixed a separate frame-stepper defect, restoring Figma's `19 / 28` row-major ordinal from Figmig's former `15 / 28`. Authoring history, exact reverse, repeat cancellation, reload without animation replay, Restart cleanup, the sibling media action, and Smart/non-SWAP exclusions pass deterministic contracts. ANIM-003 Videos `524:1748` now interpolates matched opacity and a single solid fill in the same authored 300ms custom-eased frame; Videos `1583:2832` retains matched nested-instance position interpolation for `root/call out[0]`; Audio Message `927:2798` interpolates the topology-stable `root/Player[0]/Audio bars[0]/play[0]` box from width `7` to `173` over the decoded 7s linear swap, with deterministic reverse coverage. Ant Design page `4006:71522` variants `6466:4532 → 6466:4534` now interpolate the clipped matched knob at `root/switch-nob/default[0]` from `16×16 → 18×16` over decoded `180ms / OUT_CUBIC`; the checked pair `6466:4540 → 6466:4542` composes the same scale with local X `14 → 12`, and reverse/cancel/reload/Restart/fallback contracts are deterministic. Community Card `94:1411` now interpolates its matched image from `156×156 @ (0,0)` to `170×170 @ (-7,-14)`, corner radius `4 → 12`, and container stroke weight `1 → 0` over the decoded 300ms InOut cubic hover transition; start/midpoint/settled/reverse, image-identity fail-closed, hover reload, and Restart contracts are deterministic. Its single paired browser attempt loaded the Figma shell without retaining the node and left the local route at `about:blank`, so assembled/live pixels remain unverified. The one bounded local attempt for Ant timed out in `Page.navigate` before the 273MB manifest hydrated, so assembled and live Figma playback of that switch slice also remain unverified. Scrolling Nav Swap now adds a paired live/local `TOP_CENTER` Move-from-top chain and an assembled overlay Smart-Animate swap/terminal path; a common-timestamp in-flight interpolation capture is still open. ANIM-006 now has fresh paired authoring and physical live/local playback for Videos page `32:1262`: Figma completes `Social/1 → Social/2 → Social/3 → Social/1`, and boundary evidence separates greater-than-4px gesture activation from the strict greater-than-20px authored-axis commit rule. That exposed Figmig's half-frame release defect; the smallest runtime fix now rejects 20px and cross-axis drags, commits 21px with decoded 300ms Push Up geometry/easing, and cleans up deterministically. A common-timestamp in-flight live/local Push pair remains open. ANIM-009 records Up as verified positive evidence while left/right/down remain unverified because no registered fixture contains them. The registered corpus has no Move out, Slide in, or Slide out record, so ANIM-005/007/008 remain unsupported rather than synthetic. The official Day 7 Slide-in Community candidate reached a private draft but the single Save-local attempt produced no file; preserve the exact blocker and acceptance criteria in `fixture-acquisition-transition-families.md`, then acquire a real archive before implementing the absent transition families. |
| 2 | Continuous and reversible triggers | `TRIG-002`–`TRIG-004` | in_progress | TRIG-002 Videos page `32:1262` now has fresh paired authoring and physical mouse evidence for all three decoded On-drag Push Up sources. Live Figma completes the three-frame loop; short axial drags through 20px reject, 21px and longer commit, and a 35px cross-axis drag rejects. This separates greater-than-4px gesture activation from the strict greater-than-20px authored-axis release threshold. The same 110px drag exposed Figmig's stale half-frame rule; after the bounded fix, local 20px and cross-axis paths revert while 21px commits with decoded geometry, easing, cleanup, reload, and Restart behavior. Touch, pen, pointer-up outside, and live subthreshold media-click arbitration remain open. TRIG-003 has paired Inspector, UI3 CSS, exact icon, enter, stable-inside, terminal video paint, and leave-return proof on PopUp `919:5837`; common-timestamp in-flight pixels and the off-canvas component-set wire remain open. TRIG-004 now matches the Community Card's full While pressing editor, exact matching-interactions control, two-object dotted selection chrome, batch edit/one-undo lifecycle, settled physical mouse press, and release return. Touch, pen, off-canvas wire, exact in-flight pixels, and paired hard-reload remain open. Evidence: `trash/figma-live-inspection/prototype-push-paired-2026-08-01/closure.md`, `trash/figma-live-inspection/prototype-trig-003-hover-2026-08-01/closure.md`, and `trash/figma-live-inspection/prototype-trig-004-while-pressing-2026-08-01/closure.md`. |
| 3 | Overlay lifecycle | `ACT-009`–`ACT-011`, `OVER-001`–`OVER-006` | in_progress | Fresh paired Community playback now proves `94:1456 → 94:1750`: live and local expose focused `Card`, `Image`, both arrow identities, five stars, content, and `close-cross` in the same order; explicit Close returns focus to `Login`. Figmig previously retained `Login`, omitted images, and leaked `state=default`/`Frame 5`/`Cross` plus nested Navbar master names. The shared semantic owner now uses the top overlay destination, semantic leaf-derived control names, image roles, and stable nested instance source-owner names. The overlay is now recaptured through the verified Android Large Grey owner: live and local match the device shell, exact manual placement/backdrop, fixed FAB/Navbar, explicit Close, and physical mouse-outside dismissal. That recursion found and fixed a hidden persisted-ruler `20px` playback inset plus device-viewport omission of fixed-branch constraint positioning while preserving unreflowed scrolling content. A fresh physical-pointer pair also completes all three decoded Instant Swap replacements while retaining one manual-positioned card, the same backdrop/base frame, and fixed chrome; no additional discrepancy reproduced. The newly accepted Scrolling Nav Swap archive adds decoded and paired `TOP_CENTER` placement through a `CUSTOM 1440 × 800` viewport. Live and local preserve the `0,-800` matching-frame scroll offset and settle the same sticky white navigation; Figmig's former `0,0` range was fixed by making the viewport aperture own scroll bounds. All 59 canonical job manifests were then scanned: seven jobs contain Open actions, but their three unique inventories contain zero nested Open chains, so `OVER-005` remains a proven fixture gap. Live touch outside-dismiss, positive nested Open acquisition, all preset positions, and authoring edit/delete remain next. Evidence: `trash/figma-live-inspection/prototype-overlay-paired-2026-07-31/closure.md` and `trash/figma-live-inspection/prototype-scrolling-nav-overlay-2026-08-01/closure.md`. |
| 4 | Overflow, Scroll-to and state management | `SCROLL-001`, `ACT-004`, `STATE-001`–`STATE-006` | in_progress | SCROLL-001 Videos Product Gallery frame `927:4072` contains decoded horizontal Gallery `1045:2234`, a clipped `580×386` frame with four direct `580px` preview children and exact range `0…−1740`. Wheel/trackpad scrolling retains the nested owner at either bound; touch now captures that same deepest owner after a `4px` authored-axis threshold, updates the shared offset path, suppresses the synthetic click without dispatching On-drag, restores on hard reload, and clears transient pointer/offset state on Restart. The one bounded attempt reached Figma but its deep link normalized without the node and local navigation timed out blank, so exact Inspector paint and assembled touch playback remain visually unverified. ACT-004 Videos Product gallery has four decoded click Scroll-to actions from thumbnails `1045:2092`, `1045:2096`, `1045:2098`, and `1045:2099` outside Gallery to its direct preview children; Inspector and Canvas discovery, 500ms custom-eased runtime offsets, persistence, reload, and Restart contracts pass, with assembled authoring/wire/playback still visually unverified. STATE-001 real-node memorization and deterministic matching-frame sharing/reload/Restart contracts remain source/test verified with archived live Figma offset restoration; exact live cross-frame sharing remains unavailable because the registered file lacks a natural matching pair. STATE-006 is now verified by exact live/local Change-to authoring, the single Reset video states row, a two-pass physical reset cycle, fresh reload, and reset after reload; the direct autoplay policy fallback now matches Figma without mutating authored sound. Continue the remaining component-state rows. |
| 5 | Flow and section navigation | `SECT-001`, `FLOW-001`–`FLOW-010` | in_progress | FLOW-001 automatic creation and screen-scaled canvas marker source/fixture contracts passed; archived live Figma evidence confirms the marker carrier, while a current assembled check remains unverified. FLOW-003 Videos page `32:1261` lists its three decoded starting points in decoded position order with keyboard-focusable Select frame, Preview, and Copy link actions. Fresh presentation-header recursion now gives Figmig Figma's exact closed `Open flows list` accessible name and `24px` arrowed-panel SVG; Comment, title chevron, Options, and Full screen were already exact. The live panel-open input timed out, so opened-state paint is explicitly still open. FLOW-009/010 deep links arm one bounded readiness controller and publish the exact flow mode and startFrameId only after viewer readiness. Fresh paired live Figma and service-worker-controlled local evidence now proves Shift-Space activation, child navigation, painted ready, exact-flow ownership, vertical scroll and Restart for Community flow `94:1498`; the latest retained child reached ready in `1166ms`. The recursively discovered product-title overlap is closed: decoded ENDING truncation now retires the third baseline before the price row in both SVG-raster and GPU-atlas owners. The flows-list Preview click, clipboard activation, opened-panel pixels, and remaining section routing still require visual acceptance. Evidence: `trash/figma-live-inspection/prototype-inline-preview-child-2026-07-31/` and `trash/figma-live-inspection/prototype-flow-list-control-2026-08-01/closure.md`. |
| 6 | Paid advanced prototyping | `ACT-006`–`ACT-008`, `VAR-001`–`VAR-003`, `CONN-012` | pending | Upgrade-tagged variables, modes, expressions, conditionals, and ordered multiple actions |
| 7 | Accessible presentation semantics | `A11Y-001`–`A11Y-003` | in_progress | A11Y-002 has paired live/local keyboard evidence: Figma and Figmig use a focusable frame article, expose internal Navigate as a button with role link, accept Enter and Space, and transfer focus to the destination article. Pause omits its decoded actionless video record; Resources exposes pexels.com before Read the article with the current external URLs, `_blank`, and Figma's exact `noopener` relationship. A11Y-003 now has fixture and fresh assembled Present evidence for Figma's recursive root article, linked and plain paragraphs, nested component articles, topmost freeform order, and container-owned Auto Layout order. The root is the only focusable article, then Tab advances to pexels.com and Read the article. Social/1 additionally proves seven empty component articles are intentional and named from their owning instances (`Icon` ×5, `Comment1`, `Heart1`) before the `Video 1` button; Figmig now matches that live tree instead of leaking materialized master names. The top-level semantic main now precedes Pages navigation and the extra persistent status paragraph stays hidden, matching Figma's controls → content → navigation order. Exact local DOM and playback pixels are preserved in the evidence bundle; only real VoiceOver/NVDA/JAWS announcements remain open. The pristine manifest and restore-disabled document agree on the current Help Center URL, while the default local document still restores an older URL from persisted document state. |
| 8 | Device, Inline Preview and Present framing | `SET-002`–`SET-004`, `PLAY-001` | in_progress | The exact Figma Android Large package is captured locally: Silver/Grey `1179 × 2490` 3× frames, `143 × 300` thumbnails, shared hit-target SVG, `360 × 800` content preset, and `15 × 15` inset all have source hashes and checksum validation. Raw fig-kiwi `prototypeDevice` imports canonically, page history/realtime/reload preserve it, and the Inspector resolves both Android Large style identifiers without label inference. Fresh paired portrait evidence matches live Present at Fit, including the footer device menu, scale actions, nested Show device frame toggle, and fixed Navbar/Fab behavior after scroll. Fresh live Inspector evidence pins the separate `100 × 24` Model combobox, `100 × 24` Rotation radiogroup, Silver/Grey options, `208 × 130` preview, and `-90deg` landscape thumbnail. Local Chrome verifies Silver and Landscape authoring, the rotated preview, landscape Silver Present, hard-reload persistence, and restoration to Grey/Portrait. A fresh signed-in `1482 × 768` pair now closes Silver Portrait Present too: live and hard-reloaded local have the same `290px` bright-shell width and `113px` top edge, with a one-row terminal antialias difference; the observed `92px` center delta matches half of Figma's open `185px` flows sidebar. Both files were restored to Grey/Portrait. Fresh paired Inline Preview evidence composes the Grey bezel at `306.81 × 648` around a `281.05 × 624.58` aperture, commits the service-worker-controlled child, preserves the authored `360 × 2218` frame under a `360 × 800` clipping/scroll owner, scrolls vertically, resets on Restart, and resizes to `375 × 791.98` with a `343.5 × 763.34` aperture. Fresh `1280 × 720` live/local 100% evidence now also matches the exact `393 × 830` Grey device: over-height 100% pins to the `y=60` aperture rather than clipping its bezel at `y=-55`, while Fit and landscape remain unchanged. The future-client service-worker deadlock, terminal 15-second timeout, generic-fit camera overwrite, device-child reflow, resize lifecycle, decoded ENDING-truncation overlap, and physical header/control drag lifecycle are fixed and covered by focused contracts plus retained browser evidence. Custom Present now also has fresh paired `1440 × 800` evidence from Scrolling Nav Swap: the aperture, initial camera, `0…−2179` overflow range, cross-frame `−800` offset, and fixed/sticky branches match live Figma after the viewport-range repair. Presentation Full now has paired Videos Chapters evidence for `2 / 2` history, 1280 × 720 framing, header/title/icons, all five scale modes and exact URL parameters, live scale recommendation ordering, Options/Advanced panels, accessibility, offline status, and Hide UI. Custom Inline Preview remains open. `SET-004` is verified; real VoiceOver remains the only gate in this bundle and keeps `PLAY-001` partial. Evidence: `trash/figma-live-inspection/prototype-device-android-large-2026-07-31/`, `trash/figma-live-inspection/prototype-device-style-authoring-2026-07-31/`, `trash/figma-live-inspection/prototype-inline-preview-child-2026-07-31/`, `trash/figma-live-inspection/prototype-present-shell-chapters-2026-08-01/closure.json`, `trash/figma-live-inspection/prototype-scrolling-nav-overlay-2026-08-01/closure.md`, and `trash/figma-live-inspection/prototype-trig-004-while-pressing-2026-08-01/closure.md`. |

## Registered fixtures

### Videos in prototypes playground

- Figma: `<local-reference-url>`
- Local: `http://127.0.0.1:8123/design/?doc=019f9fdb-0812-7f11-b286-c8ac04808200#page=32-1260`
- Strengths: video fills, media actions, interaction inspector, connection
  geometry, scroll, overlays, component states.
- Limitation: a passing video fixture cannot certify all Prototype capability
  rows.

### iOS 16 UI Kit for Figma

- Figma: `<local-reference-url>`
- Local: `http://127.0.0.1:8123/design/?doc=019fa71b-a2ee-74f2-820d-e2c4807c2853#page=1002-6666`
- Status: registered and manifest-audited. First live target:
  `Lockscreen` (`36:6685`).
- Expansion: Design inspector, Layers, component/variant inheritance, Auto
  Layout, masks, effects, and high-density production UI geometry.
- Explicit limit: no decoded variable bindings were found, so this fixture
  cannot verify Variables parity.
- Audit:
  `docs/parity/corpus-fixtures/v1.0.0/ios16-ui-kit-manifest-audit.md`.

## Queue rules

- A fixture is evidence only for rows it actually exercises.
- Source/unit tests may move a lane to `implemented-tested`, never directly to
  `verified`.
- Plan-gated rows stay in the queue with their official plan tag.
- A detected mismatch must be fixed and rechecked before advancing.
- Every batch updates `matrix.tsv`, this queue, and the saved evidence paths.
