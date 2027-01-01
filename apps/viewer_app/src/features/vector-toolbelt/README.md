# Vector toolbelts

The UI owns mutual exclusion, scalar inputs and drafts, Square/Round choices, Apply availability, keyboard and outside dismissal, and scheduled focus. Native geometry, original/preview records, record identity, Paper resources, history, realtime and persistence stay behind an opaque session. No document record, path or geometry enters Zustand.

## Active bridge

- `connectVectorToolbelt(engine)`
- `publishVectorToolbelt()`
- `openVectorToolbelt(kind, options?)`, where kind is `simplify | offset`
- `cancelVectorToolbelt(options?)`, with `quiet` and `restoreFocus`
- `confirmVectorToolbelt()`
- `readVectorToolbeltSession()`, returning `{id, kind}` or null

`src/main.tsx` mounts `VectorToolbelts` once at `#editor-vector-toolbelt-root` in Editor. Player and missing-host paths disconnect the owner and cannot invoke its native capture, preview or commit ports. The original two styled root IDs now belong only to React.

## Native ownership

`viewer-app.js` connects `createVectorToolbeltReactAdapter`, `createVectorToolbeltTransaction` and `createVectorToolbeltNativePorts`. Cheap context contains document/actor/capability identity, page identity, selection/tool/mode and page-navigation generation. It excludes the source record revision; the transaction independently requires exact identity with its last accepted preview. An A→B→A page switch cannot revive an old owner.

Preview writes use history-suppressed `syncNodeRecord`. They must return the exact accepted record before the transaction publishes the native refresh. Existing cache, persistence tracking and realtime mirroring are preserved. The combined write-and-refresh `updateNodeById` is not used as this silent port.

Apply checks the captured operation, permission and preview identity, then writes the original and final records under suppressed intermediate mirroring. One native history entry captures a real change. Only the accepted final record is mirrored, persisted and refreshed. An owned failure restores the full history cursor, including evicted entries and redo; foreign records/history remain authoritative. A publication failure cannot revoke an accepted domain result. Errors remain visible through the native report boundary.

Cancellation restores only a still-owned preview in its captured document. Source replacements are never overwritten. Replacement bootstrap disposes the previous transaction before initializing the next document. Global shortcuts and split-vector commands query the typed session rather than the retired UI flags.

## Focus and controls

These are nonmodal toolbars. Outside capture cancels before the next native action and does not steal focus. Controls retain their native range, number, radio and Tab behavior while isolating canvas shortcuts. Unmodified Enter applies, Escape cancels, and composition/modified Enter cannot apply. Initial and return focus are fenced against replacement sessions and intervening user focus. Failed edit preparation cannot capture a new vector source.
