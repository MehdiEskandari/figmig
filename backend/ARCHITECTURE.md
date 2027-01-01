# Figmig backend architecture

**Status**: ratified. Reference for Phase 4 implementation.
**Stack (no substitutions)**: Rust 1.85+ · Tokio 1.x · Axum 0.8 · Yrs 0.21 · PostgreSQL 16 · Redis 7 · NATS JetStream 2.10 · Cloudflare R2 (S3 API)

---

## 1. Service topology

```
            Browser / mobile
                 │ HTTPS + WSS
                 ▼
         Cloudflare  (CDN · WAF · DDoS · DNS · TLS termination for HTTPS)
                 │
        ┌────────┴────────────────────────────────┐
        │ HTTPS                                   │ WSS (TCP+SNI, bypasses CF on free tier)
        ▼                                         ▼
   API LB (L7, HTTP/2)                       Realtime LB (L4, SNI-routed)
        │                                         │
        ▼                                         ▼
 ┌──────────────┐                       ┌──────────────────────────┐
 │  figma-api   │                       │   figma-realtime         │
 │  (N pods,    │                       │   standard pool: 8/16    │
 │  stateless)  │                       │   fat pool:      16/64   │
 └──────┬───────┘                       │   (room-owning, stateful)│
        │                               └────────┬─────────────────┘
        │                                        │
        │                              ┌─────────┴─────────────────┐
        │                              ▼                           ▼
        │                         NATS JetStream             local broadcast
        │                         (low-rate control          (in-pod, per room)
        │                          + jobs only)
        ▼                              │
 ┌──────────────────────────────────────────────────────────────────┐
 │  PostgreSQL 16 (primary + 2 read replicas) — metadata + WAL      │
 │  Redis 7 cluster — sessions, ACL cache, presence mirror          │
 │  Cloudflare R2 — snapshots, update rollups, assets, exports      │
 │  NATS cluster (3 nodes, JetStream RF=3) — jobs + sys.routing     │
 └──────────────────────────────────────────────────────────────────┘
                              ▲
                              │
              ┌───────────────┴──────────────────┐
              │                                  │
       ┌──────────────┐                  ┌──────────────────┐
       │ figma-worker │                  │ figma-converter  │
       │  exports,    │                  │  .fig + URL      │
       │  thumbs,     │                  │  import jobs     │
       │  rollups     │                  │  (Node helper    │
       │  (NATS-sub)  │                  │   subprocess)    │
       └──────────────┘                  └──────────────────┘
```

Four Rust binaries, one Cargo workspace, shared crates.

| Service | Pool | Statefulness | Talks to |
|---|---|---|---|
| `figma-api` | N pods, HPA on RPS | Stateless | PG (RW), Redis, NATS (pub), R2 (presigned URL minting) |
| `figma-realtime` | `standard` + `fat` pools | Stateful (in-RAM rooms) | PG (RW for updates), Redis (presence), NATS (sub: sys.routing, pub: rollup hints), R2 (snapshot read on doc-open) |
| `figma-worker` | K pods, HPA on NATS lag | Stateless | NATS (sub: jobs.*), PG, R2 |
| `figma-converter` | M pods, HPA on NATS lag | Stateless | NATS (sub: jobs.import.*), R2, subprocess to `parse_canvas.cjs` |

---

## 2. Document model — subdoc per page

### 2.1 Two-level Yrs structure

```
RootDoc            (yrs::Doc, always loaded when room is hot)
├── meta:    Y.Map { name, createdAt, lastEditedAt, schemaVersion, sizeHint }
├── pages:   Y.Array<PageRef>
│              PageRef = Y.Map { id, name, subdocGuid, nodeCount, bounds, background }
├── acl:     Y.Map  (mirror of PG document_acl; PG remains source of truth)
└── docMeta: Y.Map  (cover image, description, tags)

PageSubdoc[id]     (yrs::Doc, lazy-loaded on first viewer of this page)
├── nodes:       Y.Map<NodeId, Y.Map>
│                  node Y.Map fields:
│                    id, type, parentId, x, y, w, h, rotation,
│                    fills: Y.Array<Fill>, strokes: Y.Array<Stroke>,
│                    effects: Y.Array<Effect>,
│                    layoutMode, padding, itemSpacing, constraints,
│                    childOrder: Y.Array<NodeId>,         only when type can have children
│                    text: Y.Text,                        only when type === TEXT
│                    vectorPath: Y.Array<number>,         only when type === VECTOR
│                    componentPropDefs: Y.Map,            only on COMPONENT/COMPONENT_SET
│                    instanceOverrides: Y.Map,            only on INSTANCE
├── rootOrder:   Y.Array<NodeId>           top-level nodes for this page
├── pageMeta:    Y.Map { background, grid, guides, prototypeStart }
└── comments:    Y.Array<Comment>          comments anchored on this page
```

Coordinates are local-space (relative to parent's origin). World-space conversion is the client engine's job.

IDs: new nodes get UUIDv7. Imported `.fig` nodes preserve original IDs with a `fig:` prefix to avoid collisions across docs.

### 2.2 Loading semantics

- Cold open (no one in the room): API mints a session token → realtime pod loads RootDoc only (~50 KB).
- Page open: client sends `OPEN_SUBDOC { rootDocId, subdocGuid }`. Pod loads page subdoc from S3+PG (target p99 < 200 ms for ≤10 MB subdocs).
- Page eviction: page subdoc with zero subscribers for 5 minutes → flush, snapshot if dirty, drop from RAM.
- Root doc: never evicted while any page subdoc is loaded.

### 2.3 Cross-page node move

Moving a node from page A to page B is two writes in one client-side transaction with `ORIGIN_LOCAL_CROSS_PAGE`. Produces two Yrs updates (one per subdoc) that the client undo manager treats as one step. Atomicity across subdocs is eventual; a client receiving the delete before the insert sees the node missing for one frame. The API ensures both subdocs of a doc land on the same realtime pod (route by `rootDocId`, not by page).

### 2.4 Schema versioning

`meta.schemaVersion: u32`. Migrations are server-emitted ops with `ORIGIN_SERVER_REPAIR`. Clients refusing the migration disconnect with `Error 4006` and reload.

---

## 3. Persistence pipeline

### 3.1 Three durability tiers

```
   Client                          Realtime pod                      PostgreSQL                R2
   ──────                          ─────────────                     ──────────                ──
   SYNC_UPDATE ─────────────────►  apply to Y.Doc (subdoc)
                                   ├── broadcast immediately
                                   │   (queued for 60Hz batch flush)
                                   └── enqueue persistence batch
                                          │
                                          │  flush every 1 s OR 256 ops
                                          │  (debounced; whichever first)
                                          ▼
                                   merge into single Yrs update bytes
                                          │
                                          │  INSERT INTO document_updates
                                          │  (doc_id, page_id, batch_seq, payload BYTEA)
                                          ▼
                                                                       ◄────── PG ack
                                          │
   ◄────────── ACK_SEQ {batch_seq} ───────┘
                                                                       │
                                                                       │  background rollup worker
                                                                       │  (figma-worker) every 60 s per page:
                                                                       │   1. SELECT updates since last rollup
                                                                       │   2. zstd-compress concatenated bytes
                                                                       │   3. PUT R2 rollup object
                                                                       │   4. UPDATE documents.latest_rollup_seq
                                                                       │   5. DELETE rolled-up PG rows
                                                                       └──────────────────────────────────► PUT
                                                                                                            │
                                                                                                            ▼
                                                                                                  s3://docs/{wsid}/
                                                                                                    {docid}/{pageid}/
                                                                                                    updates/
                                                                                                    {rollup_seq:020d}.zst
```

### 3.2 ACK timing — broadcast and durability are independent

Critical invariant: **broadcast to other clients happens immediately after `apply_update` returns** on the server (queued into the per-page 60 Hz outgoing batcher; flushed within ≤16 ms). The `ACK_SEQ` to the originating client is sent **only after PG flush completes**.

Consequence: collaboration latency for peers is bounded by `apply_time + ≤16 ms batch interval`, **NOT** by PG flush time. If PG slows down (e.g. transient lock contention), peers continue to see updates at line rate; only the originating sender sees deferred ACKs. The originating client treats unacked updates as in-flight; on disconnect, the Yrs state-vector reconnect protocol replays them deterministically.

### 3.3 Durability contract

- ACK rule above.
- Crash window: ≤1 s of in-RAM updates that were broadcast but not yet flushed to PG. On pod kill, surviving clients reconnect, re-sync from last PG-durable state, and resend unacked frames.
- PG retention: 7 days of raw update rows, partitioned daily, then `DETACH PARTITION` and drop.
- R2 retention: rollups deleted at snapshot time; snapshots 30 days standard then archive tier.

### 3.4 Cold-open protocol

```
On OPEN_SUBDOC arriving at the realtime pod:
  1. SELECT latest_snapshot_seq, latest_rollup_seq FROM documents WHERE id = $1
  2. Parallel:
       a. GET R2 snapshots/{latest_snapshot_seq}.bin
       b. LIST R2 updates/ WHERE seq > latest_snapshot_seq
       c. SELECT payload FROM document_updates WHERE doc_id AND page_id ORDER BY batch_seq
  3. doc = yrs::Doc::with_options({ skip_gc: false, ..default })
  4. apply_update_v2(snapshot)
  5. for each rollup in (b): apply_update_v2(rollup)
  6. for each pg_row in (c): apply_update_v2(pg_row.payload)
  7. Doc hot; accept WS clients.
```

Target p99 cold-open: < 200 ms for ≤10 MB snapshot + ≤200 unrolled-up updates.

### 3.5 Snapshot / compaction trigger policy

Compaction runs when ANY of the following is true for a given `(doc_id, page_id)`:

- `updates_since_snapshot >= 500`, OR
- `(now - last_snapshot_time) >= 5 minutes` AND `updates_since_snapshot > 0` (skip pure-quiet docs), OR
- `subdoc_live_bytes > 80 MiB` (memory pressure escape valve)

Quiet docs never compact. Active docs compact frequently. Bloated docs compact eagerly to release RAM.

Mechanism per snapshot:
1. Acquire Redis lock `snapshot:{doc}:{page}` (EX 120s, NX). If held, skip — another pod is compacting.
2. `let snapshot = doc.encode_state_as_update_v2(StateVector::default());`
3. PUT to R2.
4. UPDATE `documents.latest_snapshot_seq, documents.size_hint`.
5. Enqueue async GC job (delete superseded rollups + PG rows).
6. Release lock.

Compaction runs on the pod that owns the doc (doc is already hot in RAM; no double load).

---

## 4. Realtime pod pools

### 4.1 Two-pool fleet

| Pool | Pod spec | Capacity targets | Selection criteria |
|---|---|---|---|
| `realtime-standard` | 8 vCPU / 16 GiB | 10k conns + ~150 active page subdocs (avg page ≤ 50 MB) | Default for new sessions. Docs where `max(page sizeHint) ≤ 100 MB` AND `current_viewer_count ≤ 50`. |
| `realtime-fat` | 16 vCPU / 64 GiB | 5k conns + ~50 large/hot subdocs | Docs with any page sizeHint > 100 MB OR current_viewer_count > 50 OR explicit tenant flag. |

Pools are separate Kubernetes Deployments with separate HPAs. SNI-based LB routing.

### 4.2 Pool selection (in `figma-api` at session-create)

```rust
fn select_pool(doc: &DocumentMeta, room: &RoomStats) -> RealtimePool {
    let max_page_bytes = doc.size_hint.values().max().copied().unwrap_or(0);
    let viewers       = room.active_viewers;

    let needs_fat = max_page_bytes > 100 * MB
                 || viewers > 50
                 || doc.tenant_flags.contains(TenantFlag::ForceFatPool);

    if needs_fat { RealtimePool::Fat } else { RealtimePool::Standard }
}
```

### 4.3 Pool promotion / demotion (post-MVP)

- Promote (std → fat) when threshold crossed: source pod publishes `sys.routing.promote { doc_id, target_pool: fat }`. API reassigns via rendezvous-hash over fat pool. Source issues `MIGRATE` to all clients.
- Demote (fat → std) when `viewers < 25` for `> 10 min` AND `max page sizeHint < 80 MB` (hysteresis prevents flapping).
- MVP: standard pool only; fat-pool routing feature-flagged off.

### 4.4 Ownership lease (table exists from M3)

```sql
CREATE TABLE document_owners (
    document_id  UUID PRIMARY KEY,
    pool         TEXT NOT NULL,          -- 'standard' | 'fat'
    node_id      TEXT NOT NULL,          -- pod hostname
    lease_until  TIMESTAMPTZ NOT NULL    -- renewed every 5 s
);
CREATE INDEX ON document_owners (lease_until);
```

MVP runs the renewal loop on the single realtime pod so the M6 multi-node step is a small change, not a refactor.

---

## 5. Realtime room manager — in-memory model

### 5.1 Structure

```
DocRoom (one per open document)
├── doc_id:          Uuid
├── root_doc:        yrs::Doc                    always loaded
├── root_awareness:  Awareness                   file-level presence (opt-in)
├── clients:         HashMap<ClientId, ClientHandle>
├── subdocs:         HashMap<PageId, PageSubdocRoom>
├── owner_lease:     OwnerLeaseRenewer           5s timer, even in MVP
├── presence_pub:    PresencePublisher           publishes to Redis room:{doc_id}
├── root_persistence: PersistenceQueue           tiny queue for page-list edits
└── last_activity:   Instant

PageSubdocRoom (one per opened page within a doc)
├── page_id:             String
├── doc:                 yrs::Doc                 the page subdoc
├── awareness:           Awareness                page-level cursors / selections
├── subscribers:         HashSet<ClientId>        who has OPEN_SUBDOC'd
├── outgoing_batcher:    OutgoingBatcher          60 Hz flush
├── awareness_coalescer: AwarenessCoalescer       30 Hz flush
├── persistence_queue:   PersistenceQueue         1 s / 256-op flush
├── last_persist_seq:    u64
├── last_snapshot_seq:   u64
├── live_bytes_estimate: AtomicU64                informs §3.5 pressure trigger
└── last_activity:       Instant
```

### 5.2 Per-subdoc background tasks

Spawned at subdoc room creation, joined on eviction:

- Outgoing batch flush loop — 60 Hz tokio timer
- Awareness coalesce loop — 30 Hz tokio timer
- Persistence flush loop — 1 s timer + 256-op trigger
- Snapshot trigger check — every 30 s timer

### 5.3 Per-doc background tasks

- Owner lease renewer — 5 s timer (MVP runs this too; lease infrastructure ready for M6)
- Doc-level idle eviction check — 60 s timer
- Subdoc idle eviction check — 60 s timer; subdoc is idle when zero subscribers for 5 min

### 5.4 Scope rules (locked)

- **Persistence**: page subdoc level. The 1 s / 256-op flush operates per `(doc_id, page_id)`. Root doc has its own (small) persistence queue for page-list edits.
- **Outgoing batching**: page subdoc level. Each subdoc has its own 60 Hz batcher; root doc broadcasts immediately (rare events).
- **Awareness**: page subdoc level for cursors / selections / viewport / tool. Root-doc-level awareness is opt-in for files-app file-presence rendering and uses Redis mirror.
- **Snapshots**: page subdoc level. Each page is compacted independently.

---

## 6. Batching strategy

### 6.1 Outgoing update batching (per page, per pod)

```rust
struct PageOutgoingBatcher {
    pending: Vec<Bytes>,            // queued Yrs updates this tick
    last_flush: Instant,
    flush_interval: Duration,       // 16 ms (60 Hz)
}
```

Every 16 ms, if `pending` is non-empty:
1. Concatenate via `yrs::merge_updates_v2(&pending)` → single merged update.
2. Emit `SYNC_UPDATE_BATCH { doc_id, subdoc_guid, payload }` to every connected client in the subdoc except origin.
3. Clear `pending`.

A room with 500 editors generating 5 ops/s each (2,500 ops/s into the room) emits at most 60 broadcast events/s.

### 6.2 Awareness coalescing (per client, per pod)

```rust
struct AwarenessCoalescer {
    latest: HashMap<ClientId, Bytes>,    // most recent state per client
    flush_interval: Duration,            // 33 ms (30 Hz)
}
```

Every 33 ms, flush all updated entries as one `AWARENESS` frame per recipient. Drops in-flight duplicates from rapid cursor moves.

### 6.3 Selective awareness subscription

```
SUBSCRIBE_AWARENESS { doc_id, subdoc_guid, max_others: u16 }
```

Server keeps awareness state for everyone but only forwards updates from the top-N nearest clients (Euclidean distance in viewport center). Defaults: 200 (desktop), 50 (mobile). `u16::MAX` means "all" (default).

### 6.4 Backpressure & slow consumer

Per-connection write queue cap: 256 frames OR 4 MB. On overflow, in order:
1. Drop all queued `AWARENESS` frames.
2. Drop `SYNC_UPDATE_BATCH` frames older than 500 ms.
3. If still over after 1 s, close with `Close { reason: "slow_consumer" }`.
4. Client reconnects; full state-vector sync recovers.

Per-pod global cap: 50,000 connections.

---

## 7. MVP eviction & cold-reload

Single-node MVP eviction is the same algorithm we'll keep at scale, minus migration:

1. **Page subdoc idle eviction**: 5 minutes with zero subscribers triggers flush → snapshot-if-dirty → drop `yrs::Doc` + tokio tasks.
2. **Root doc**: never evicted while any subdoc is loaded; evicted 60 s after the last subdoc unloads.
3. **Re-open**: cold-load via §3.4 (snapshot + rollups + PG updates). No migration logic (deferred to M6).
4. **Memory pressure backstop**: if total pod resident set crosses 80% of cgroup limit, the eviction task force-evicts the LRU 10% of page subdocs irrespective of idle time. Logged as a metric for alerting.

---

## 8. Operation protocol — wire format

### 8.1 WebSocket framing

All frames binary. JSON forbidden at WS layer.

Frame header (3 bytes):

```
┌──────────┬──────────┬─────────────┐
│ ver: u8  │ typ: u8  │ payload …    │
├──────────┼──────────┼─────────────┤
│ 0x01     │ 0x00…    │ varuint+...  │
└──────────┴──────────┴─────────────┘
```

### 8.2 Frame types

| typ | Name | Direction | Payload |
|---|---|---|---|
| `0x00` | `AUTH` | C→S | `jwt: bytes` |
| `0x01` | `OPEN_DOC` | C→S | `doc_id: uuid` |
| `0x02` | `OPEN_SUBDOC` | C→S | `doc_id: uuid, subdoc_guid: str, state_vector: bytes` |
| `0x03` | `CLOSE_SUBDOC` | C→S | `doc_id: uuid, subdoc_guid: str` |
| `0x04` | `SYNC_UPDATE` | C↔S | `doc_id: uuid, subdoc_guid: str, update: bytes, client_seq: u32` |
| `0x05` | `SYNC_UPDATE_BATCH` | S→C | `doc_id: uuid, subdoc_guid: str, merged_update: bytes` |
| `0x06` | `ACK_SEQ` | S→C | `doc_id: uuid, subdoc_guid: str, client_id: u64, client_seq: u32` |
| `0x07` | `AWARENESS` | C↔S | `doc_id: uuid, subdoc_guid: str, awareness_state: bytes` |
| `0x08` | `SUBSCRIBE_AWARENESS` | C→S | `doc_id: uuid, subdoc_guid: str, max_others: u16` |
| `0x09` | `SUBSCRIBE_COMMENTS` | C→S | `doc_id: uuid, since_seq: u64` |
| `0x0A` | `COMMENT_EVENT` | S→C | `doc_id: uuid, event: bytes (CBOR)` |
| `0x0B` | `PING` | C↔S | empty |
| `0x0C` | `PONG` | C↔S | empty |
| `0x0D` | `ERROR` | S→C | `code: u16, msg: str` |
| `0x0E` | `CLOSE` | C↔S | `reason: str` |
| `0x0F` | `MIGRATE` | S→C | `new_url: str, token: str` |

Encoding: `varuint` = LEB128. Strings UTF-8 with varuint length prefix. `update`/`state_vector`/`awareness_state`/`merged_update` are raw Yrs bytes — wire-compatible with `yjs` via `y-protocols/sync` and `y-protocols/awareness`.

### 8.3 Frame-level invariants

- First frame after upgrade MUST be `AUTH`. Anything else → close 4001.
- `SYNC_UPDATE` on a subdoc the client hasn't `OPEN_SUBDOC`'d → drop + `ERROR 4007`.
- Server never sends `SYNC_UPDATE` (singular client-send form) — always `SYNC_UPDATE_BATCH`.
- Server never echoes a client's own update back via `SYNC_UPDATE_BATCH`. The `ACK_SEQ` is the client's confirmation.

---

## 9. Frontend operation vocabulary

The frontend's only mutation entry point is `applyOp(op: DocOp)`. The CRDT adapter wraps it in a Yrs transaction whose update becomes a `SYNC_UPDATE` frame.

```typescript
type DocOp =
  // Pages (operate on RootDoc.pages)
  | { kind: 'page.create';       id: PageId; name: string; index: number; bounds?: Rect }
  | { kind: 'page.delete';       id: PageId }
  | { kind: 'page.rename';       id: PageId; name: string }
  | { kind: 'page.reorder';      id: PageId; toIndex: number }
  | { kind: 'page.set_meta';     id: PageId; patch: PageMetaPatch }

  // Node lifecycle (operate on PageSubdoc.nodes + childOrder)
  | { kind: 'node.create';       page: PageId; parent: NodeId|null; index: number; node: NodeInit }
  | { kind: 'node.delete';       page: PageId; ids: NodeId[] }
  | { kind: 'node.duplicate';    page: PageId; ids: NodeId[]; offset: Vec2 }
  | { kind: 'node.move';         page: PageId; id: NodeId;
                                 toParent: NodeId|null; toPage?: PageId; toIndex: number }
  | { kind: 'node.reorder';      page: PageId; id: NodeId; toIndex: number }

  // Node properties
  | { kind: 'node.set';          page: PageId; id: NodeId; patch: NodePatch }
  | { kind: 'node.transform';    page: PageId; id: NodeId;
                                 x?: number; y?: number; w?: number; h?: number; rotation?: number }

  // Paint stacks
  | { kind: 'node.fills.set';    page: PageId; id: NodeId; fills: Fill[] }
  | { kind: 'node.fills.insert'; page: PageId; id: NodeId; index: number; fill: Fill }
  | { kind: 'node.fills.remove'; page: PageId; id: NodeId; index: number }
  | { kind: 'node.fills.update'; page: PageId; id: NodeId; index: number; patch: Partial<Fill> }
  // analogous: strokes.*, effects.*

  // Text (Y.Text)
  | { kind: 'node.text.replace'; page: PageId; id: NodeId; from: number; to: number; insert: string }
  | { kind: 'node.text.format';  page: PageId; id: NodeId; from: number; to: number; attrs: TextAttrs }

  // Vector path
  | { kind: 'node.vector.set_points';    page: PageId; id: NodeId; points: number[] }
  | { kind: 'node.vector.update_point';  page: PageId; id: NodeId; index: number; x: number; y: number }

  // Layout
  | { kind: 'node.layout.set';   page: PageId; id: NodeId; patch: LayoutPatch }

  // Components & instances
  | { kind: 'component.create_from';     sourceId: NodeId; sourcePage: PageId; name: string }
  | { kind: 'instance.swap';             page: PageId; instanceId: NodeId; componentId: string }
  | { kind: 'instance.override.set';     page: PageId; instanceId: NodeId; path: string[]; value: unknown }
  | { kind: 'instance.override.reset';   page: PageId; instanceId: NodeId; path: string[] }

  // Comments
  | { kind: 'comment.create';    id: string; page: PageId; anchor: Vec2; threadId?: string; body: string }
  | { kind: 'comment.reply';     id: string; threadId: string; body: string }
  | { kind: 'comment.resolve';   threadId: string }
  | { kind: 'comment.delete';    id: string }

  // Document meta
  | { kind: 'doc.rename';        name: string }
;

// Server-only (clients receive but never send)
type ServerOnlyOp =
  | { kind: 'doc.schema_migrate'; targetVersion: number }
  | { kind: 'node.system_repair'; page: PageId; id: NodeId; patch: NodePatch }
  | { kind: 'comment.author_redacted'; authorId: string }
;

// Ephemeral (awareness channel)
type AwarenessOp =
  | { kind: 'cursor.set';        page: PageId; world: Vec2 }
  | { kind: 'selection.set';     page: PageId; ids: NodeId[] }
  | { kind: 'viewport.set';      page: PageId; rect: Rect; zoom: number }
  | { kind: 'tool.set';          tool: 'move'|'frame'|'rect'|'ellipse'|'text'|'pen'|'comment'|'hand' }
  | { kind: 'user.update';       displayName?: string; color?: string; avatarUrl?: string }
;
```

### 9.1 Origin tags

```typescript
const ORIGIN_LOCAL            = Symbol('local');
const ORIGIN_LOCAL_DRAG       = Symbol('local-drag');        // coalesced into one undo step
const ORIGIN_LOCAL_TEXT       = Symbol('local-text');        // distinct undo grain
const ORIGIN_LOCAL_CROSS_PAGE = Symbol('local-cross-page');  // groups two-subdoc moves
const ORIGIN_REMOTE           = Symbol('remote');
const ORIGIN_BOOT             = Symbol('boot');              // initial sync, NOT in undo
const ORIGIN_SERVER_REPAIR    = Symbol('server-repair');
```

### 9.2 Drag coalescing

`node.transform` ops with the same `(id, page)` within the same `requestAnimationFrame` tick coalesce client-side into one Yrs transaction. Caps drag update rate at frame rate, not input rate.

### 9.3 Server-side validation

| Check | Failure |
|---|---|
| JWT valid, scope `realtime`, doc_id match | close 4001 |
| ACL role ≥ `editor` (cached 30 s Redis) | drop + ERROR 4003 |
| Update bytes ≤ 256 KB | drop + ERROR 4005 |
| Update rate ≤ 100 frames/s/client (token bucket) | drop + ERROR 4008 |
| Doc not deleted / not locked | drop + ERROR 4004 |
| Schema version match | ERROR 4006, force reload |

We do NOT semantically validate op contents. Yrs guarantees convergence; bad updates leave dangling references that snapshot-time GC cleans up.

---

## 10. Storage schemas

### 10.1 PostgreSQL

```sql
-- Identity
CREATE TABLE users (
    id              UUID PRIMARY KEY,
    email           CITEXT UNIQUE NOT NULL,
    password_hash   BYTEA,
    display_name    TEXT NOT NULL,
    avatar_url      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    id              UUID PRIMARY KEY,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_hash    BYTEA NOT NULL,
    user_agent      TEXT,
    last_seen_ip    INET,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at      TIMESTAMPTZ NOT NULL
);

-- Tenancy
CREATE TABLE workspaces (
    id           UUID PRIMARY KEY,
    name         TEXT NOT NULL,
    plan         TEXT NOT NULL DEFAULT 'free',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE workspace_members (
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role         TEXT NOT NULL,
    added_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE projects (
    id            UUID PRIMARY KEY,
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Documents
CREATE TABLE documents (
    id                    UUID PRIMARY KEY,
    workspace_id          UUID NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    project_id            UUID REFERENCES projects(id) ON DELETE SET NULL,
    name                  TEXT NOT NULL,
    owner_user_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    schema_version        INT  NOT NULL DEFAULT 1,
    latest_snapshot_seq   BIGINT NOT NULL DEFAULT 0,
    latest_rollup_seq     BIGINT NOT NULL DEFAULT 0,
    size_hint             JSONB NOT NULL DEFAULT '{}'::jsonb,
    storage_bucket        TEXT NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at            TIMESTAMPTZ
);
CREATE INDEX ON documents (workspace_id, deleted_at, updated_at DESC);

CREATE TABLE document_acl (
    document_id    UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    principal_type TEXT NOT NULL,
    principal_id   UUID NOT NULL,
    role           TEXT NOT NULL,
    PRIMARY KEY (document_id, principal_type, principal_id)
);

-- Per-subdoc durability buffer (PARTITIONED daily)
CREATE TABLE document_updates (
    document_id   UUID    NOT NULL,
    page_id       TEXT    NOT NULL,
    batch_seq     BIGINT  NOT NULL,
    client_id     BIGINT  NOT NULL,
    payload       BYTEA   NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, page_id, batch_seq, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE document_snapshots (
    document_id   UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page_id       TEXT NOT NULL,
    snapshot_seq  BIGINT NOT NULL,
    s3_key        TEXT NOT NULL,
    byte_len      INT  NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, page_id, snapshot_seq)
);

-- Realtime ownership
CREATE TABLE document_owners (
    document_id  UUID PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    pool         TEXT NOT NULL,
    node_id      TEXT NOT NULL,
    lease_until  TIMESTAMPTZ NOT NULL
);
CREATE INDEX ON document_owners (lease_until);

-- Comments (indexed mirror; canonical state inside Yrs)
CREATE TABLE comments (
    id            UUID PRIMARY KEY,
    document_id   UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    thread_id     UUID NOT NULL,
    page_id       TEXT NOT NULL,
    anchor_x      DOUBLE PRECISION,
    anchor_y      DOUBLE PRECISION,
    author_id     UUID NOT NULL REFERENCES users(id),
    body          TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at   TIMESTAMPTZ,
    deleted_at    TIMESTAMPTZ
);

-- Assets
CREATE TABLE assets (
    hash          BYTEA PRIMARY KEY,
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    mime          TEXT NOT NULL,
    byte_len      BIGINT NOT NULL,
    s3_key        TEXT NOT NULL,
    uploaded_by   UUID NOT NULL REFERENCES users(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Jobs
CREATE TABLE import_jobs (
    id                   UUID PRIMARY KEY,
    workspace_id         UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id              UUID NOT NULL REFERENCES users(id),
    kind                 TEXT NOT NULL,
    status               TEXT NOT NULL,
    source               TEXT NOT NULL,
    result_document_id   UUID REFERENCES documents(id),
    error                TEXT,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE export_jobs (
    id              UUID PRIMARY KEY,
    document_id     UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id),
    format          TEXT NOT NULL,
    scale           REAL,
    selection_json  JSONB,
    status          TEXT NOT NULL,
    result_s3_key   TEXT,
    error           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at    TIMESTAMPTZ
);

-- Row-Level Security on all workspace_id tables
ALTER TABLE workspaces        ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects          ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents         ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_acl      ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_updates  ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments          ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets            ENABLE ROW LEVEL SECURITY;
```

Connection sets `SET LOCAL app.user_id = ...; SET LOCAL app.workspaces = '{...}'` per request; RLS enforces tenant isolation.

### 10.2 R2 / S3 layout

```
s3://figma-docs/
  workspaces/{workspace_id}/
    documents/{document_id}/
      root/
        snapshots/{snapshot_seq:020d}.zst
      pages/{page_id}/
        snapshots/{snapshot_seq:020d}.zst
        updates/{rollup_seq:020d}.zst
      thumbnails/{seq}.png
    assets/{sha256_hex}/{filename}
  exports/{export_job_id}/result.{ext}            24h lifecycle
  imports/{import_job_id}/source.{ext}            24h lifecycle
```

### 10.3 Redis keys

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `sess:{refresh_token_hash}` | Hash | 30 d | Session lookup |
| `acl:{user_id}:{doc_id}` | String | 30 s | RBAC cache |
| `doc:{id}:meta` | Hash | 30 s | Cached documents row |
| `doc:{id}:owner` | String | 10 s | Realtime ownership cache |
| `room:{doc_id}` | Hash | 30 s heartbeat | Viewer mirror |
| `snapshot:{doc_id}:{page_id}` | String | 120 s NX | Compaction mutex |
| `rl:{user_id}:{route}` | Token bucket | rolling | Rate limiter |
| `presence:ws:{workspace_id}` | Set | 60 s | Workspace presence rollup |

---

## 11. Capacity model

### MVP (single-node realtime, few hundred users)

| Resource | Count |
|---|---|
| `figma-api` | 2 × 2 vCPU / 4 GiB |
| `figma-realtime-standard` | 1 × 8 vCPU / 16 GiB |
| `figma-worker` | 1 × 2 vCPU / 4 GiB |
| `figma-converter` | 1 × 2 vCPU / 4 GiB |
| Postgres | 1 × 4 vCPU / 8 GiB managed |
| Redis | 1 × 1 vCPU / 2 GiB |
| NATS | 1 × 1 vCPU / 1 GiB |
| R2 | bucket |
| **Monthly cost (Hetzner + R2 + managed PG)** | ~$120–180 |

### Target (100k concurrent, 100k-node docs)

| Resource | Count |
|---|---|
| `figma-api` | 6 × 4 vCPU / 8 GiB |
| `figma-realtime-standard` | 12 × 8 vCPU / 16 GiB |
| `figma-realtime-fat` | 3 × 16 vCPU / 64 GiB |
| `figma-worker` | 4 × 4 vCPU / 8 GiB |
| `figma-converter` | 2 × 4 vCPU / 8 GiB |
| Postgres | 1 × 8 vCPU / 32 GiB primary + 2 replicas |
| Redis cluster | 3 × 4 vCPU / 8 GiB |
| NATS cluster | 3 × 2 vCPU / 4 GiB (RF=3) |
| **Monthly cost** | ~$2,500–3,500 |

---

## 12. Implementation milestones

```
M0  Cargo workspace skeleton + docker-compose + CI                  (week 1)  ← current
M1  Auth + minimal API                                              (week 2)
M2  Workspaces + projects + documents (metadata only)               (week 3)
M3  Document persistence (Yrs subdocs + DocStore)                   (week 4)
M4  Realtime sync MVP                                               (weeks 5–6)
M5  Awareness + presence                                            (week 7)
[GATE: design review before continuing]
M6  multi-node routing + MIGRATE                                    (deferred)
M7  Rust worker + converter (import/export)                         (deferred)
M8  Frontend sync layer refactor                                    (parallel)
```

### MVP definition of done (end of M5)

- A user can register, log in, create a workspace, create a blank document.
- Open the document in two browser tabs (or two devices).
- Edit collaboratively in real time with sub-second sync.
- See each other's cursors and selections.
- Refresh the page → document state recovers from durable storage.
- Single realtime node, single PG, single Redis, single NATS — operational simplicity.

---

## 13. Cargo workspace layout

```
backend/
├── Cargo.toml                              # [workspace], shared deps pinned
├── docker-compose.yml                      # PG + Redis + NATS + MinIO for dev
├── ARCHITECTURE.md                         # this document
├── migrations/                             # sqlx migration files
├── crates/
│   ├── figma-domain/        # pure types: User, Workspace, Document, Op
│   ├── figma-protocol/      # REST DTOs + binary frame codec
│   ├── figma-storage/       # PgPool, RedisClient, S3Client, NatsClient
│   ├── figma-crdt/          # Yrs wrapper, DocStore trait + S3PgDocStore
│   ├── figma-auth/          # Argon2, JWT, session, RBAC
│   ├── figma-observability/ # tracing + prometheus glue
│   ├── figma-render/        # headless render trait (stub until M7)
│   ├── figma-api/           # BIN
│   ├── figma-realtime/      # BIN
│   ├── figma-worker/        # BIN
│   ├── figma-converter/     # BIN
│   └── figma-cli/           # BIN (admin: migrate, seed, smoke)
└── deploy/                  # Dockerfiles + k8s manifests + Helm (post-MVP)
```

---

## 14. Operational guardrails

- No skipping git hooks, no force-push to main. All Phase 4 work on feature branches.
- `cargo clippy -D warnings` is CI-gating from M0.
- Every PR includes a test.
- Migrations are append-only (no editing past migrations).
- Tracing context (request_id, user_id, workspace_id, doc_id) propagated to every log line and span.
- Metrics at every service boundary.

---

## 15. Out of MVP scope

| Feature | Lands in |
|---|---|
| Multi-node realtime routing | M6 |
| `MIGRATE` protocol | M6 |
| Hot-doc owner/mirror architecture | post-M6 |
| `.fig` and URL imports as Rust worker | M7 |
| Export rendering (PNG/SVG/PDF) | M7 |
| Version history / branching UI | post-M7 |
| Component override conflict semantics | post-M7 (design review first) |
| SSO / SAML | post-MVP |
| Billing / plans | post-MVP |
