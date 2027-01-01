import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { createInspectorPositionTransaction } from './inspector-position-transaction.js';
import { planInspectorPositionLocalRecords } from './inspector-position-local-plan.js';

function harness() {
  const page = { id: 'page', type: 'PAGE' };
  const { normalizeLocalObjectRecord, normalizeLocalObjectsCollection } = createLocalObjectRecordUtils({
    state: {}, pageById: new Map([[page.id, page]]), sanitizeLocalObjectParentId: parent => parent || null,
    currentPage: () => page, worldRectForItem: record => record, currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  const records = ['a', 'b', 'other'].map((id, index) => normalizeLocalObjectRecord({
    id, kind: 'rectangle', pageId: page.id, x: index * 10, y: 0, width: 40, height: 50,
    fills: [{ type: 'SOLID', color: '#123456' }], parentId: null,
  }));
  return { records, normalize: normalizeLocalObjectRecord, normalizeAll: normalizeLocalObjectsCollection,
    plan(records, entries) { return planInspectorPositionLocalRecords(records, entries, {
      normalizeRecord: normalizeLocalObjectRecord, equivalent: isDeepStrictEqual,
    }); },
  };
}

test('actual native collection normalization changes untouched record identity, while a planned batch preserves it', () => {
  const h = harness(), next = { ...h.records[0], x: 20 };
  const oldPath = h.normalizeAll([next, ...h.records.slice(1)]);
  assert.notEqual(oldPath[0], next); assert.notEqual(oldPath[1], h.records[1]);
  const plan = h.plan(h.records, [{ id: 'a', record: next }]);
  assert.equal(plan.records[0], plan.changes[0].record);
  assert.notEqual(plan.records[0], next, 'the actual native normalizer owns canonical preparation');
  assert.equal(plan.records[1], h.records[1]); assert.equal(plan.records[2], h.records[2]);
  assert.equal(plan.changes[0].previousRecord, h.records[0]); assert.equal(h.records[0].x, 0);
});

test('the real native transaction acknowledges two local previews and exact rollback without retiring an untouched captured sibling', () => {
  const h = harness(), baseline = h.records, history = [], publications = [];
  let records = baseline;
  const scope = { scopeKey: 'document:actor', pageId: 'page', selectionKey: 'a,b', available: true, editable: true };
  const operation = { ...scope, isCurrent: () => true };
  function install(plan, metadata) {
    if (!plan.changes.length) return true;
    assert.equal(metadata.willWrite(plan.changes), true);
    records = [...plan.records]; // The required future native trusted installation seam.
    assert.equal(metadata.acknowledge(plan.changes), true);
    publications.push(records[0].x);
    return true;
  }
  const transaction = createInspectorPositionTransaction({
    getContext: () => scope,
    capture: property => ({ property, targets: records.slice(0, 2).map(record => ({ owner: 'local', id: record.id, record })), originals: records, value: records[0].x }),
    readTarget: (owner, id) => ({ record: records.find(record => record.id === id) }),
    canEdit: () => true,
    prepare() { history.push(records); return true; },
    apply(capture, value, metadata) {
      const target = records.find(record => record.id === 'a');
      return install(h.plan(records, [{ id: 'a', record: { ...target, x: value } }]), metadata);
    },
    terminal(capture, metadata) {
      if (metadata.phase === 'cancel' && metadata.rollback) {
        install(h.plan(records, capture.originals.slice(0, 2).map(record => ({ id: record.id, record }))), metadata);
        history.pop();
      }
      return true;
    },
  });
  const token = transaction.begin('x', 'input', operation); assert.ok(token);
  assert.equal(transaction.preview(token, 20, operation), true);
  assert.equal(transaction.preview(token, 30, operation), true);
  assert.equal(records[1], baseline[1]); assert.equal(records[2], baseline[2]);
  assert.equal(transaction.finish(token, 'cancel', operation), true);
  assert.deepEqual(records, baseline); assert.deepEqual(history, []); assert.deepEqual(publications, [20, 30, 0]);
});

test('no-op and invalid local plans cannot manufacture writes, IDs, pages or duplicate ownership', () => {
  const h = harness(), same = { ...h.records[0] };
  const noop = h.plan(h.records, [{ id: 'a', record: same }]);
  assert.deepEqual(noop.changes, []); assert.equal(noop.records[0], h.records[0]);
  const normalizedNoop = h.plan(h.records, [{ id: 'a', record: { ...same, type: undefined } }]);
  assert.deepEqual(normalizedNoop.changes, []); assert.equal(normalizedNoop.records[0], h.records[0]);
  for (const entries of [
    [{ id: 'missing', record: { ...same, id: 'missing' } }],
    [{ id: 'a', record: { ...same, id: 'b' } }],
    [{ id: 'a', record: { ...same, pageId: 'other-page' } }],
    [{ id: 'a', record: same }, { id: 'a', record: same }],
  ]) assert.equal(h.plan(h.records, entries), null);
  assert.equal(h.plan([h.records[0], h.records[0]], []), null);
});
