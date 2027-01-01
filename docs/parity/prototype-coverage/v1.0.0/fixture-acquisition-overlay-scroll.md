# Prototype overlay and scroll fixture acquisition

## Accepted fixture

Acquired: 2026-07-31

Revalidated: 2026-08-01

- Title: **Scrolling Nav Swap (Community)**
- Creator: Kylie LaCour
- Public Community URL:
  `https://www.figma.com/community/file/1276430111769651136/scrolling-nav-swap`
- Private draft:
  `<local-reference-url>`
- Accepted local file:
  `apps/converter_app/jobs/23154e26298443cdbe6f24dd0f52ab64/input/Scrolling Nav Swap (Community).fig`
- Bytes: `9,657,438`
- SHA-256: `eab2bd50f988a2f6fae3c5021bd1391b697e530da91f85861b538ec2d0c5b033`
- Fresh converter job: `a0a7e4225b6042f3aad118cef7e9932e`
- Fresh manifest:
  `apps/converter_app/jobs/a0a7e4225b6042f3aad118cef7e9932e/manifest.json`
- Viewer URL:
  `http://127.0.0.1:8123/design/?manifest=%2Fjobs%2Fa0a7e4225b6042f3aad118cef7e9932e%2Fmanifest.json`

The earlier partial-download rejection is superseded. The accepted archive is
non-zero, hash-pinned, decodes with the current parser, and reproduces in both
live Figma and Figmig. The public Community source was not edited.

## Decoded behavior inventory

Raw fig-kiwi and the fresh manifest agree that page `2:336` owns a
`CUSTOM 1440 × 800` prototype device. This is the presentation aperture over
the authored `1440 × 2979` frames; it is not a request to resize their children.

The first positive overlay/scroll chain is:

1. `Desktop/1` source `2:346` fires `MOUSE_IN`.
2. It opens `Nav Overlay > Sticky Nav` (`2:382`) at `TOP_CENTER` with
   `MOVE_FROM_TOP`, `400ms`, `OUT_CUBIC [0,0,0.58,1]`.
3. The overlay has no background and no outside-click dismissal.
4. After `1ms`, it navigates to `Desktop/2` (`2:352`).
5. The matching root scroll offset transfers to `Desktop/2`; its `Nav`
   (`2:366`) is `STICKY_SCROLLS`.

The second chain is:

1. `Desktop/2` hero `2:365` fires `MOUSE_IN` and navigates to `Desktop/3`
   (`2:496`).
2. `Desktop/3` fires `MOUSE_IN` and opens `Nav Overlay > Nav Out` (`2:622`)
   at `TOP_CENTER`.
3. After `1ms`, the overlay swaps to `Nav Out` (`2:531`) with
   `SMART_ANIMATE`, `400ms`, `IN_CUBIC [0.42,0,1,1]`.
4. The only matched animated layer is `Nav`: `2:623` at local `y=0` maps to
   `2:532` at local `y=-90`.
5. After the swap, the fixture navigates back to `Desktop/1` (`2:337`).

## Live/local discrepancy and fix

Live Figma presented the file through the decoded `1440 × 800` aperture,
scrolled to Section 1, opened the top-center overlay, retained the scroll
position, and settled with the white sticky navigation at the viewport top.

Figmig initially fitted the full `1440 × 2979` frame, then—after the custom
aperture was restored—still calculated its scroll range from the authored
2979px root. The live audit therefore reported `range=0,0` and could not
scroll. Figmig now:

- treats Custom and Fit-width presentation roots as clipped viewport apertures;
- leaves ordinary authored children unreflowed;
- constrains only fixed direct branches to the aperture;
- derives the camera from the aperture dimensions; and
- uses the aperture rect for scroll range while retaining authored descendants
  as the scroll extent.

The revalidated runtime reports root `2:337`, range `0,-2179`, offset
`0,-620`, then matching-frame root `2:352`, range `0,-2179`, offset `0,-800`.
At that state, live Figma and Figmig have the same aperture, top-center sticky
navigation, white content registration, and terminal navigation behavior.

## Evidence and remaining boundary

Evidence is retained under:
`trash/figma-live-inspection/prototype-scrolling-nav-overlay-2026-08-01/`.

This fixture closes positive acquisition and exercises one of the seven preset
overlay positions (`TOP_CENTER`), one Move-in direction (`MOVE_FROM_TOP`),
matching-frame scroll transfer, sticky positioning, and one overlay Smart
Animate chain. It does not contain a nested `OPEN_OVERLAY` inside an already
open overlay. The 59-manifest corpus scan still found zero such chains, so
nested Open stacking remains a fixture-acquisition gap rather than a completed
runtime claim. The other six preset positions and pixel-timed in-flight
interpolation frames also remain open.

## Official behavior contract

Figma's **Create overlays in your prototypes** documentation defines overlay
position, background interaction, outside-click dismissal, and animation
settings. Figma's **Introducing overlays** article explicitly documents support
for multiple overlays. Those requirements remain authoritative, but only the
decoded and paired behavior listed above is credited to this fixture.
