# Prototype overlay Community fixture

- Captured: 2026-07-28
- Public title: `Prototyping in figma`
- Public creator: Kirtanya
- Public Community URL: https://www.figma.com/community/file/1366386815452042795/prototyping-in-figma
- Community resource ID: `1366386815452042795`
- License shown on the Community page: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Downloaded source: `~/Downloads/Prototyping in figma (Community).fig`
- Downloaded bytes: `19327883`
- SHA-256: `e019c848ea1409b5ece9cc5fc5b1f44477feacc385213d858d06124fbd4ae75e`
- Figmig job ID: `0d3b1a4e4e5140318c71113cd6171a61`
- Figmig document ID: not created; this audit used the converter job's manifest route.
- Figmig job source: `apps/converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/input/Prototyping in figma (Community).fig`
- Canonical manifest: `apps/converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json`
- Local viewer: http://127.0.0.1:8123/design/?manifest=%2Fjobs%2F0d3b1a4e4e5140318c71113cd6171a61%2Fmanifest.json

## Runtime capability coverage

- Positive Open overlay: node `94:1456` opens `94:1750`.
- Positive manual placement: decoded action-relative offset `(-15.999893, -145.999954)`.
- Positive click-outside dismissal: destination `94:1750` owns `CLOSE_ON_CLICK_OUTSIDE`.
- Positive backdrop: destination `94:1750` owns a solid `rgba(0, 0, 0, 0.4)` background.
- Positive Swap overlay sequence: destinations `94:1773`, `94:1796`, and `94:1819`.
- Positive explicit Close actions: four decoded carriers, including `94:1771`.
- Not covered: nested Open overlay stacking. The fixture uses Swap overlay replacement rather than pushing a second overlay.

The public source was not edited. A fresh paired pass on 2026-07-31 used the
same private Figma duplicate and converter job. Live Figma:

- exposed source `94:1456` as one content-derived product-card button;
- changed the active semantic surface from article `Login` to article `Card`
  when destination `94:1750` opened;
- exposed the ordered overlay contents as `Image`, the two arrow controls,
  five stars, rating, discount, prices, title, and `close-cross`; and
- returned focus to article `Login` after explicit Close.

Figmig opened the same runtime overlay but initially kept `Login` as the
semantic root, omitted image roles, and named controls from materialized
wrappers (`state=default`, `Frame 5`, `Cross`). The shared semantic owner now
uses the top overlay destination, derives control names from semantic leaf
content, emits image roles, and preserves nested instance source-owner names.
The post-fix local tree and focus lifecycle match the live Figma open and
explicit-close states exactly. The local runtime audit retains the decoded
manual placement, `closeOnClickOutside: true`, and
`rgba(0, 0, 0, 0.4)` backdrop; a physical outside click clears the overlay
while retaining frame `94:1453`.

The exact `Android Large` Grey device owner is now imported and paired locally.
Fresh live/local playback matches the shell, manual card placement, backdrop,
fixed FAB/Navbar, explicit Close, and physical mouse outside-dismiss. The same
pair completes all three decoded Instant Swap replacements while retaining one
overlay owner and the same placement/chrome. The browser harness still does
not expose a trusted touch dispatch, and this fixture still has no positive
nested Open-overlay stack. Evidence:
`trash/figma-live-inspection/prototype-overlay-paired-2026-07-31/closure.md`.

## Current canonical-corpus nested Open audit

A fresh bounded scan on 2026-07-31 covered all 59 canonical `manifest.json`
files under `apps/converter_app/jobs` (5,255,506,601 bytes). Only seven jobs
contain an Open-overlay action, collapsing to three unique action inventories:
Videos media-hit overlays, this Community card overlay, and Scrolling Nav Swap
hover overlays. For every Open destination, the audit walked every other Open
source through its `parentId` ancestry. No destination owns another Open
source, so the current corpus contains zero positive nested Open chains.

The exact jobs, source/destination ids, counts, and claim boundary are retained
in
`trash/figma-live-inspection/prototype-overlay-paired-2026-07-31/nested-open-overlay-corpus-audit-2026-07-31.json`.
This is negative fixture evidence, not runtime verification; `OVER-005` remains
open until a real source is acquired.

## Runtime continuity fix

Present hyperlink hit testing previously included base-frame and lower-overlay hyperlinks while an overlay was open. That allowed covered content to win a link hit before the top overlay handled the click. Runtime hyperlink entries now accept only the current top input layer: the base frame when no overlay is open, or the top overlay's even-numbered playback layer when one is open. Lower overlays and covered base content remain painted but cannot receive hyperlink input.

## Supplied local fixture inventory — not used

- Document ID: `019fa866-c47e-7cb0-95c0-f6bc89b3d420`
- Document title: `Figma's Variables Design System_Preview (Community)`
- Requested page/root node: `0:1` — `Cover`
- Manifest job ID: `b68a9dce45fd43458f39613e73678b1e`
- Manifest inventory: 21 pages and 6,313 nodes.
- Prototype overlay inventory: 0 Open overlay actions, 0 Swap overlay actions, and 0 Close actions.
- Covered overlay capability: none.

The supplied document does not fill the remaining nested Open-overlay evidence gap, so it was not used as an overlay runtime fixture and was not modified.

## Rejected public nested-overlay candidates

- `Multi action prototype` by Luis Ouriach
  - Community URL: https://www.figma.com/community/file/873561148034668673/multi-action-prototype
  - Community resource ID: `873561148034668673`
  - License shown on the Community page: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
  - Private read-only duplicate: `WiMMq30qUPHh4r5T9LE0FL`
  - Rejection: Figma's `Save local copy` download remained pending for the single bounded 30-second attempt and no `.fig` appeared in Downloads. No source manifest was available to prove a nested Open-overlay chain.
- `TUTO • Prototyper 1` by Anne-Marie Deblois
  - Community URL: https://www.figma.com/community/file/1488569814663108253/tuto-prototyper-1
  - Community resource ID: `1488569814663108253`
  - License shown on the Community page: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
  - Rejection: the Fatstack duplicate action was accepted, but no duplicate design tab opened and no `.fig` appeared in Downloads during the bounded handoff check. The public page advertises Open-overlay instruction, but without an exported source it cannot prove nested stacking.
- `Day 13: Overlay` by Ana Boyer
  - Community URL: https://www.figma.com/community/file/1042849811068780332/day-13-overlay
  - Community resource ID: `1042849811068780332`
  - License shown on the Community page: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
  - Public description: the official Figma Prototype Challenge tooltip-overlay exercise, with a built reference prototype.
  - Rejection: the single bounded `Open in Figma` attempt created neither a duplicate design tab nor a `.fig` download. The source could not be decoded, so its tooltip sequence cannot fill the required nested Open-overlay proof.

No public source was modified. All three failures are acquisition-path failures, not runtime behavior failures. After the third bounded candidate, public fixture acquisition was stopped as required.
