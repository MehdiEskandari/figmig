import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const root = new URL('../../../', import.meta.url);
const app = await readFile(new URL('backend/crates/figma-api/src/app.rs', root), 'utf8');
const docs = await readFile(new URL('backend/crates/figma-api/src/documents.rs', root), 'utf8');
const branches = await readFile(new URL('backend/crates/figma-api/src/branches.rs', root), 'utf8');
const protocol = await readFile(new URL('backend/crates/figma-protocol/src/rest.rs', root), 'utf8');
const migration = await readFile(new URL('backend/migrations/0054_history_branching.sql', root), 'utf8');
const viewer = await readFile(new URL('apps/viewer_app/viewer-app.js', root), 'utf8');
const branchReview = await readFile(new URL('apps/viewer_app/src/components/organisms/BranchReview.tsx', root), 'utf8');
const loader = await readFile(new URL('apps/viewer_app/viewer-loader.js', root), 'utf8');
const codec = await readFile(new URL('apps/viewer_app/realtime-codec.js', root), 'utf8');
const sync = await readFile(new URL('apps/viewer_app/realtime-sync.js', root), 'utf8');
const realtimeMain = await readFile(new URL('backend/crates/figma-realtime/src/main.rs', root), 'utf8');
const collaborationBridge = await readFile(
  new URL('backend/crates/figma-realtime/src/collaboration_bridge.rs', root),
  'utf8',
);

test('restore is a revision-fenced, all-page, paired-checkpoint operation', () => {
  assert.match(protocol, /expected_head_seq:\s*Option<i64>/);
  assert.match(docs, /FOR UPDATE/);
  assert.match(docs, /DISTINCT ON \(page_id\)[\s\S]*snapshot_seq <= \$2/);
  assert.match(docs, /before_restore_seq = max_seq \+ 1/);
  assert.match(docs, /restored_head_seq = max_seq \+ 2/);
  assert.match(docs, /"before_restore"[\s\S]*"restored"/);
  assert.match(docs, /kind: "version_restored"/);
  assert.match(docs, /reload_required: true/);
});

test('peer revision invalidation crosses Rust, codec, loader, and viewer API', () => {
  assert.match(codec, /DOC_EVENT:\s*0x10/);
  assert.match(codec, /type:\s*'doc_event'/);
  assert.match(sync, /case 'doc_event'/);
  assert.match(sync, /this\._onDocEvent\(frame\.payload\)/);
  assert.match(loader, /onDocEvent: \(bytes\)/);
  assert.match(loader, /mutationQueue\.length = 0/);
  assert.match(loader, /const teardownPipeline = \(\) => \{[\s\S]*currentSync\.stop\(\)/);
  assert.match(loader, /mutationQueue\.length = 0;[\s\S]*teardownPipeline\(\)/);
  assert.match(loader, /window\.location\.reload\(\)/);
  assert.match(viewer, /expected_head_seq: versionHistory\.serverHeadSeq/);
  assert.match(viewer, /restoreOperationIdsByEntry/);
  assert.match(viewer, /operation_id: operationId/);
  assert.match(viewer, /serverBranchOperationId/);
  assert.match(viewer, /operation_id: operation\.id/);
  assert.match(realtimeMain, /spawn_collaboration_event_bridges/);
  assert.match(collaborationBridge, /fan_doc_event[\s\S]*reload_required[\s\S]*fence_and_evict/);
});

test('browser codec actually round-trips a DocEvent frame', () => {
  const context = {
    TextEncoder,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    BigInt,
  };
  context.globalThis = context;
  vm.runInNewContext(codec, context);
  const api = context.FigmaRealtimeCodec;
  const docId = '01234567-89ab-cdef-0123-456789abcdef';
  const payload = new TextEncoder().encode('{"kind":"version_restored"}');
  const decoded = api.decodeFrame(api.encodeFrame({ type: 'doc_event', docId, payload }));
  assert.equal(decoded.type, 'doc_event');
  assert.equal(decoded.docId, docId);
  assert.deepEqual([...decoded.payload], [...payload]);
});

test('branch persistence records lineage, review, merge, and recovery', () => {
  for (const table of [
    'document_branches',
    'document_branch_bases',
    'document_branch_reviewers',
    'document_branch_conflicts',
    'document_version_events',
  ]) assert.match(migration, new RegExp(`CREATE TABLE ${table}`));
  assert.match(migration, /status IN \('active', 'archived', 'merged'\)/);
  assert.match(migration, /review_status IN \('draft', 'in_review', 'changes_suggested', 'approved', 'merged'\)/);
  assert.match(migration, /resolution IN \('main', 'branch'\)/);
});

test('API exposes the documented premium workflow without a plan-limit gate', () => {
  for (const path of [
    '/v1/documents/{id}/branches',
    '/v1/branches/{id}/review',
    '/v1/branches/{id}/reviews',
    '/v1/branches/{id}/update-from-main',
    '/v1/branches/{id}/merge',
    '/v1/branches/{id}/conflicts',
  ]) assert.match(app, new RegExp(path.replaceAll('/', '\\/').replaceAll('{', '\\{').replaceAll('}', '\\}')));
  assert.doesNotMatch(branches, /check_document_create|PlanLimitExceeded/);
});

test('merge/update apply every page and require a choice for every overlap', () => {
  assert.match(branches, /base[\s\S]*?\.keys\(\)[\s\S]*?\.chain\(main\.keys\(\)\)[\s\S]*?\.chain\(branch_heads\.keys\(\)\)/);
  assert.match(branches, /conflict choice must be main or branch/);
  assert.match(branches, /require a main-or-branch choice/);
  assert.match(branches, /before_merge/);
  assert.match(branches, /branch_merged/);
  assert.match(branches, /before_update/);
  assert.match(branches, /updated_from_main/);
  assert.match(branches, /status='merged',review_status='merged'/);
});

test('viewer uses backend branches and exposes conflict recovery controls', () => {
  assert.match(viewer, /function branchingApiAvailable/);
  assert.match(viewer, /readServerBranchingRecords/);
  assert.match(viewer, /\/update-from-main/);
  assert.match(branchReview, /\['main', 'branch'\] as const/);
  assert.match(branchReview, /data-branching-conflict-choice=\{choice\}/);
  assert.match(branchReview, /type: 'set-conflict-choice', branchId, pageId: change\.pageId, choice/);
  assert.match(viewer, /serverConflictChoices\(record\.id\)\.set\(command\.pageId, command\.choice\)/);
  assert.match(viewer, /requestServerBranchReview/);
});
