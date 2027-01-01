import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createVectorToolbeltNativePorts } from './vector-toolbelt-native-ports.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

function harness() {
  const original = { id: 'v', vectorPaths: [{ svgPath: 'original' }], private: { retained: true } }, preview = { ...original, vectorPaths: [{ svgPath: 'preview' }] };
  const history = { undo: [], redo: [{ redo: true }] }, events = [], h = { node: original, original, preview, writable: true, onSync: null, onRefresh: null, reports: [], history, events };
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const restoreHistory = new Function('localHistory', `${viewerFunctionSource(source, 'restoreVectorToolbeltHistory')}\nreturn restoreVectorToolbeltHistory;`)(history);
  let historyDepth = 0, mirrorDepth = 0;
  const wrap = (kind, action) => { kind === 'history' ? historyDepth++ : mirrorDepth++;try { return action(); } finally { kind === 'history' ? historyDepth-- : mirrorDepth--; } };
  h.ports = createVectorToolbeltNativePorts({ readNode: () => h.node, equivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b), canWrite: () => h.writable,
    syncRecord: (id, value) => { assert.ok(historyDepth);h.node = value;if (!mirrorDepth) events.push(['mirror', value]);h.onSync?.(id, value); },
    suppressHistory: action => wrap('history', action), suppressRealtime: action => wrap('mirror', action),
    captureHistory: () => ({ undo: history.undo.slice(), redo: history.redo.slice() }), restoreHistory,
    pushHistory: label => { history.undo.push({ label, node: structuredClone(h.node) });if (h.limit && history.undo.length > h.limit) history.undo.shift();history.redo = []; },
    mirror: (_, value) => events.push(['mirror', value]), refresh: () => { events.push(['publish', h.node]);h.onRefresh?.(); }, persist: () => events.push(['persist', h.node]), report: phase => h.reports.push(phase),
  });return h;
}
test('silent preview refuses a foreign record returned by a reentrant write', () => {
  const h = harness(), foreign = { id: 'v', vectorPaths: [{ svgPath: 'foreign' }] };
  h.onSync = () => { h.node = foreign; };
  assert.equal(h.ports.writePreview('v', h.preview), null);assert.equal(h.node, foreign);
  assert.deepEqual(h.history.undo, []);assert.ok(h.events.every(event => event[0] !== 'publish'));
});
test('retired and readonly commit never writes, publishes or consumes history', () => {
  const h = harness();h.node = h.preview;h.writable = false;
  assert.equal(h.ports.commit(h.original, h.preview, {}, 'offset', { isCurrent: () => true }), false);
  h.writable = true;assert.equal(h.ports.commit(h.original, h.preview, {}, 'offset', { isCurrent: () => false }), false);
  assert.equal(h.node, h.preview);assert.deepEqual(h.events, []);assert.deepEqual(h.history.undo, []);
});
test('a final source replacement keeps the foreign record and removes only this transaction history entry', () => {
  const h = harness(), foreign = { id: 'v', vectorPaths: [{ svgPath: 'foreign' }] }, foreignHistory = { label: 'foreign' };
  h.node = h.preview;h.onSync = (_, value) => { if (value === h.preview) { h.node = foreign;h.history.undo.push(foreignHistory); } };
  assert.throws(() => h.ports.commit(h.original, h.preview, {}, 'offset', { isCurrent: () => true }), /replaced/);
  assert.equal(h.node, foreign);assert.deepEqual(h.history.undo, [foreignHistory]);assert.deepEqual(h.events, []);
});
test('a failed final write restores the owned preview and complete history, including an evicted entry', () => {
  const h = harness(), initialHistory = { label: 'previous' };h.history.undo.push(initialHistory);const redo = h.history.redo.slice();
  h.limit = 1;h.node = h.preview;h.onSync = (_, value) => { if (value === h.preview) throw new Error('failed write'); };
  assert.throws(() => h.ports.commit(h.original, h.preview, {}, 'simplify', { isCurrent: () => true }), /failed write/);
  assert.equal(h.node, h.preview);
  assert.deepEqual(h.history.undo, [initialHistory]);assert.deepEqual(h.history.redo, redo);assert.deepEqual(h.events, []);
});
test('semantic no-op Apply publishes no intermediate original and creates no history or persistence', () => {
  const h = harness(), equivalent = structuredClone(h.original);h.node = equivalent;
  assert.equal(h.ports.commit(h.original, equivalent, {}, 'simplify', { isCurrent: () => true }), true);
  assert.deepEqual(h.history.undo, []);assert.equal(h.events.filter(event => event[0] === 'persist').length, 0);
  assert.deepEqual(h.events.filter(event => event[0] === 'publish'), [['publish', equivalent]]);
});
test('a source that changed after confirmation preflight cannot be restored into the captured vector', () => {
  const h = harness(), foreign = { id: 'v', vectorPaths: [{ svgPath: 'foreign' }] };h.node = foreign;
  assert.equal(h.ports.commit(h.original, h.preview, {}, 'offset', { isCurrent: () => true }), false);
  assert.equal(h.node, foreign);assert.deepEqual(h.events, []);assert.deepEqual(h.history.undo, []);
});
test('publication failure preserves the accepted final record, persistence and one original history entry', () => {
  const h = harness();h.node = h.preview;h.onRefresh = () => { throw new Error('paint failed'); };
  assert.equal(h.ports.commit(h.original, h.preview, {}, 'offset', { isCurrent: () => true }), true);
  assert.equal(h.node, h.preview);assert.deepEqual(h.history.undo, [{label: 'offset vector', node: h.original}]);
  assert.deepEqual(h.events.filter(event => event[0] === 'persist'), [['persist', h.preview]]);
  assert.deepEqual(h.reports, ['publication-error', 'commit']);
});
