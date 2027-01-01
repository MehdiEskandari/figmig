# Prototype transition fixture acquisition

## Current outcome

Acquisition date: 2026-07-28

Highest missing matrix row: `ANIM-005` Move out (`P0`).

The signed-in Figma Community search for `move out prototype transition`
returned no file result, so no public Move out file was selected or treated as
evidence.

One official fallback candidate was attempted for the next missing P0 family:

- Title: **Day 7: On Drag**
- Creator: Ana Boyer
- Public Community URL:
  `https://www.figma.com/community/file/1039945339081565894/day-7-on-drag`
- Official provenance: Figma's **The Figma prototype challenge: 15 tips in
  15 days**, Day 7, which describes On Drag with Slide in and matching-layer
  animation.
- License boundary: the candidate is a public Figma Community resource governed
  by Figma's Community terms. The page did not expose a separate license label,
  so this audit does not assert an additional license.
- Private draft created by the normal **Open in Figma** flow:
  `<local-reference-url>`
- Observed pages: `Cover image`, `🛠 Workspace`, `👀Built out prototype`, and
  `⭐️Community examples`.
- Reference mutation: none. The public Community source stayed read-only; the
  private draft was not edited.

The single **Save local copy...** attempt did not yield a usable fixture. The
browser download event timed out after 30 seconds, and a bounded filesystem
check found no new `.fig` or `.figma` file in `Downloads` or `Desktop`.
Therefore there is no local path, byte count, SHA-256, converter job, document
ID, or decoded manifest. The candidate is rejected as runtime/import evidence
until a real file lands.

## Official behavior contract

The Figma Prototype animations documentation defines:

- **Move in / Move out**: move the destination frame into or out of view above
  the original frame, preserving the authored easing, direction, and duration.
- **Slide in / Slide out**: move the destination frame into or out of view while
  the other frame slowly offsets and dissolves.

For the missing `ANIM-005` fixture, the minimum accepted interaction is a
top-level `Navigate to` action with an actual decoded Move out transition. The
source frame must exit in the authored direction while the destination is
revealed behind it. Do not substitute Push, Move in, Smart Animate, a video, or
synthetic JSON.

## Acquisition checklist

1. Record the public Community title, creator, exact URL, Community file ID,
   visible license/terms boundary, and why the file is expected to contain the
   target transition.
2. Keep the public source read-only. Use **Open in Figma** only to create a
   private draft, then use **File > Save local copy...** once.
3. Record the downloaded absolute path, byte count, SHA-256, and acquisition
   timestamp. Reject an absent, zero-byte, or partially downloaded file.
4. Import that exact file through Figmig and record the converter job ID, local
   document ID, manifest path, document title, page ID/name, source node ID/name,
   destination node ID/name, and both frame dimensions.
5. Prove the raw archive and generated manifest preserve:
   trigger, navigation type, destination ID, transition type, direction,
   duration, easing type/function, matching-layers flag, and preserve-scroll
   state.
6. For the Day 7 fallback, accept it for `ANIM-007` only if the raw archive
   actually decodes a Slide in record. Its title and official tutorial text are
   not decoder evidence.
7. Lock playback at start, a differentiated midpoint, and completion. Record
   source/destination geometry, z-order, clipping, dissolve/opacity behavior,
   duration, and easing.
8. Validate reverse navigation when authored, mid-flight cancellation,
   navigation away, Restart, hard reload, cleanup of stale animation carriers,
   and persistence of the authoring record.
9. Keep unsupported topology on the existing fail-closed fallback. Do not
   enable a transition family from documentation alone.

## Current verification boundary

- Official transition semantics: verified from Figma documentation.
- Public candidate identity and editor access: verified live.
- Local `.fig` acquisition, decoder record, Figmig import, runtime pixels, and
  reload behavior: unverified because no file landed.
- `ANIM-005`, `ANIM-007`, and `ANIM-008` remain unsupported in the registered
  corpus; no synthetic fixture or runtime implementation was added.
