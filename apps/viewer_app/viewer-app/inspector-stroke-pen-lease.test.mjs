import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectorStrokePenLease } from './inspector-stroke-pen-lease.js';
import { finalizedInspectorStrokePenRecord, copyInspectorStrokeRecordFields } from './inspector-stroke-local-record.js';
import { strokePolicyHarness, strokeNative, copy } from './inspector-stroke-native-test-support.mjs';

function fixture() {
  const h = strokePolicyHarness(), { env } = h;
  const points = [{ x: 10, y: 20, custom: 'anchor' }, { x: 60, y: 80, controlIn: { x: 50, y: 65 } }];
  let record = env.normalizeLocalObjectRecord({ id: 'pen', pageId: 'page', kind: 'pen', drawTool: 'pen', points,
    strokeWeight: 2, strokes: [{ type: 'SOLID', color: '#123456', opacity: .7, visible: true }], fills: [],
    strokeStartCap: 'NONE', strokeEndCap: 'NONE' });
  let draft = { tool: 'pen', pageId: 'page', localObjectId: 'pen', points: copy(points),
    interactionId: 'create-pen:1', strokeWeight: 2, strokeEndCap: 'NONE', strokePaint: copy(record.strokes[0]), previewX: 100 };
  let current = true;
  const entry = { key: 'local:pen', owner: 'local', sourceId: 'pen', pageId: 'page', record };
  const selection = { entries: [entry], primary: entry, isMulti: false };
  const capture = createInspectorStrokePenLease({ getDraft: () => draft, readLocal: () => record, scopeCurrent: () => current });
  const state = { localObjects: [record] };
  Object.assign(env, { state, localObjectForId: () => record, layerTreeCacheByPageId: new Map() });
  const sync = strokeNative('syncProvisionalPenObject', env);
  return { ...h, capture, selection, state, get record() { return record; }, get draft() { return draft; },
    setRecord(next) { record = next;state.localObjects = [next]; }, setDraft(next) { draft = next; }, retire() { current = false; },
    sync() { const result = sync(draft);record = state.localObjects[0];return result; } };
}

test('explicit draft lease mirrors acknowledged Stroke fields and native point sync retains End and settings', () => {
  const h = fixture(), lease = h.capture(h.selection);assert.ok(lease);
  const points = h.draft.points;
  const next = { ...h.record, strokeWeight: 7.5, strokeEndCap: 'ARROW_EQUILATERAL', strokeStyleMode: 'DASHED', dashPattern: [2, 8] };
  h.setRecord(next);
  assert.equal(lease.mirror(next, ['strokeWeight', 'strokeEndCap', 'strokeStyleMode', 'dashPattern']), true);
  assert.equal(h.draft.strokeWeight, 7.5);assert.equal(h.draft.strokeEndCap, 'ARROW_EQUILATERAL');assert.deepEqual(h.draft.dashPattern, [2, 8]);
  assert.equal(h.draft.points, points);assert.equal(h.draft.previewX, 100);
  h.sync();assert.equal(h.record.strokeEndCap, 'ARROW_EQUILATERAL');assert.equal(h.record.strokeWeight, 7.5);
  assert.deepEqual(h.record.dashPattern, [2, 8]);assert.equal(lease.isCurrent(), true);
});

test('draft cancellation restores exact owned field absence and paint aliases without undoing draft geometry', () => {
  const h = fixture(), original = copy(h.draft), originalRecord = h.record, lease = h.capture(h.selection);
  const next = { ...h.record, strokeWeight: 8, strokeStyleMode: 'DASHED', dashPattern: [3, 4],
    strokes: [{ type: 'SOLID', color: '#abcdef', opacity: .4, visible: true }] };
  const fields = ['strokeWeight', 'strokeStyleMode', 'dashPattern', 'strokes'];h.setRecord(next);
  assert.equal(lease.mirror(next, fields), true);assert.equal(h.draft.strokePaint.color, '#abcdef');
  h.setRecord(originalRecord);assert.equal(lease.mirror(originalRecord, fields, { rollback: true }), true);
  assert.deepEqual(h.draft, original);assert.equal(Object.hasOwn(h.draft, 'strokePaints'), false);
});

for (const change of ['draft', 'points', 'in-place-point', 'interaction', 'field', 'scope']) {
  test(`draft ${change} retirement rejects stale mirror/cancel and remains retired after ABA`, () => {
    const h = fixture(), lease = h.capture(h.selection), original = h.draft, previous = copy(original);
    if (change === 'draft') h.setDraft({ ...original });
    if (change === 'points') original.points = [...original.points];
    if (change === 'in-place-point') original.points[0].x++;
    if (change === 'interaction') original.interactionId = 'new-interaction';
    if (change === 'field') original.strokeWeight = 19;
    if (change === 'scope') h.retire();
    const newer = copy(h.draft);
    assert.equal(lease.isCurrent(), false);assert.equal(lease.mirror(h.record, ['strokeWeight'], { rollback: true }), false);
    assert.deepEqual(h.draft, newer);
    h.setDraft(original);Object.assign(original, previous);assert.equal(lease.isCurrent(), false);
  });
}

test('new Pen terminal Stroke overlay preserves generated geometry and all unrelated fields', () => {
  const h = fixture(), provisional = { ...h.record, strokeWeight: 9, strokeType: 'BRUSH', strokeBrush: 'Heist',
    strokeStyleMode: 'DASHED', dashPattern: [4, 8], strokeDynamicWiggle: 43, miterLimit: 12,
    custom: { provisional: true }, fills: [{ type: 'SOLID', color: '#ff0000' }] };
  const built = { ...h.record, id: 'native-built', x: 18, width: 900, points: [{ x: 2, y: 4 }, { x: 6, y: 9 }],
    fills: [], custom: { generated: true }, strokeAlign: 'CENTER' };
  const after = finalizedInspectorStrokePenRecord(built, provisional);
  assert.equal(after.id, built.id);assert.equal(after.points, built.points);assert.equal(after.width, 900);
  assert.equal(after.custom, built.custom);assert.equal(after.fills, built.fills);
  for (const field of ['strokeWeight', 'strokeType', 'strokeBrush', 'strokeStyleMode', 'dashPattern', 'strokeDynamicWiggle', 'miterLimit'])
    assert.deepEqual(after[field], provisional[field]);
  assert.equal(Object.hasOwn(after, 'strokeAlign'), Object.hasOwn(provisional, 'strokeAlign'));
  assert.notEqual(after.strokes, provisional.strokes);
  assert.equal(finalizedInspectorStrokePenRecord(built, { ...provisional, pageId: 'elsewhere' }), built);
  assert.equal(copyInspectorStrokeRecordFields(provisional, built, ['points']), null);
});

test('capture rejects unrelated, freehand and missing provisional draft routes', () => {
  for (const change of ['freehand', 'missing', 'foreign', 'multi', 'locked']) {
    const h = fixture();
    if (change === 'freehand') h.draft.freehand = true;
    if (change === 'missing') h.setDraft(null);
    if (change === 'foreign') h.draft.localObjectId = 'other';
    if (change === 'multi') h.selection.entries.push({ ...h.selection.primary });
    if (change === 'locked') h.selection.primary.locked = true;
    assert.equal(h.capture(h.selection), null);
  }
});
