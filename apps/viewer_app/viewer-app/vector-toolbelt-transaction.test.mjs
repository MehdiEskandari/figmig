import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { createVectorToolbeltTransaction } from './vector-toolbelt-transaction.js';
import { simplifyEditableVectorPath } from './vector-path-simplify.js';
import { offsetEditableVectorPath } from './vector-path-offset.js';
const require = createRequire(import.meta.url), paper = require('paper'), { PaperOffset } = require('paperjs-offset');
const path = 'M 0 0 L 1 0.1 L 2 -0.1 L 3 0.15 L 4 0 L 20 0 L 20 10 L 0 10 Z';
function harness() {
  const original = { id: 'vector', type: 'VECTOR', name: 'Vector', width: 20, height: 10, vectorPaths: [{ svgPath: path }] };
  let node = original, context = { scopeKey: 'doc:actor:epoch1', pageId: 'page', ownerKey: 'selection:vector:design:page-epoch1', available: true }, invalid = false;
  const calls = [], history = [], persisted = [], hooks = {};
  const engine = createVectorToolbeltTransaction({
    getContext: () => context, readNode: id => id === node?.id ? node : null,
    capture: () => node && ({ node, original: structuredClone(node), geometry: { width: 20, height: 10 }, sourcePath: node.vectorPaths[0].svgPath }),
    calculate: (kind, source, controls) => invalid ? null : kind === 'simplify'
      ? simplifyEditableVectorPath(paper, source, { threshold: controls.value })
      : offsetEditableVectorPath(paper, PaperOffset, source, { amount: controls.value, join: controls.join }),
    makePreview: (record, geometry, result) => ({ ...record, vectorPaths: [{ svgPath: result.path }] }),
    writePreview: (id, next) => { assert.equal(id, 'vector'); node = next; calls.push('write'); return node; },
    publishPreview: () => { calls.push('publish'); hooks.publish?.(); },
    commit: (record, preview, result, kind) => { if (hooks.beforeCommit) return hooks.beforeCommit(); history.push({ before: record, after: preview, label: kind }); node = preview; persisted.push(structuredClone(preview)); hooks.commit?.(); return true; },
    report: (...args) => calls.push(args),
  });
  return { engine, original, calls, history, persisted, hooks, get node() { return node; }, set node(value) { node = value; }, get context() { return context; }, set context(value) { context = value; }, set invalid(value) { invalid = value; } };
}
const operation = h => ({ ...h.context, isCurrent: () => h.context.available });
test('actual Paper simplify/offset previews remain native, cancellable and unpersisted', () => {
  for (const kind of ['simplify', 'offset']) {
    const h = harness(), session = h.engine.begin(kind, operation(h));
    assert.equal(session.kind, kind); assert.equal(session.canConfirm, false); assert.equal('original' in session, false); assert.equal('path' in session, false);
    const preview = h.engine.preview(session.id, { value: kind === 'simplify' ? -2 : 2, join: 'round' }, operation(h));
    assert.equal(preview.canConfirm, true); assert.notEqual(h.node.vectorPaths[0].svgPath, path); assert.equal(h.history.length, 0); assert.equal(h.persisted.length, 0);
    assert.equal(h.engine.cancel(session.id, { quiet: true }), true); assert.deepEqual(h.node, h.original); assert.equal(h.engine.read(session.id), null);
    assert.equal(h.engine.cancel(session.id), false); assert.equal(h.history.length, 0); assert.equal(h.persisted.length, 0);
  }
});
test('preview acknowledgement precedes reentrant publication and commit consumes its own session', () => {
  const h = harness(), s = h.engine.begin('offset', operation(h)); let publications = 0;
  h.hooks.publish = () => { publications++; assert.equal(h.engine.read(s.id).id, s.id); };
  assert.equal(h.engine.preview(s.id, { value: 3, join: 'miter' }, operation(h)).canConfirm, true); assert.equal(publications, 1);
  h.hooks.commit = () => assert.equal(h.engine.read(s.id), null);
  const expected = structuredClone(h.node); assert.equal(h.engine.confirm(s.id, operation(h)), true);
  assert.equal(h.history.length, 1); assert.deepEqual(h.history[0].before, h.original); assert.deepEqual(h.history[0].after, expected); assert.deepEqual(h.persisted, [expected]);
  assert.equal(h.engine.confirm(s.id, operation(h)), false);
});
test('replacing a preview session restores its original before capturing the next source', () => {
  const h = harness(), first = h.engine.begin('offset', operation(h)); h.engine.preview(first.id, { value: 3, join: 'round' }, operation(h));
  assert.notEqual(h.node.vectorPaths[0].svgPath, path); const next = h.engine.begin('simplify', operation(h));
  assert.notEqual(first.id, next.id); assert.deepEqual(h.node, h.original); assert.equal(h.engine.cancel(first.id), false);
  h.engine.preview(next.id, { value: -2 }, operation(h)); h.engine.confirm(next.id, operation(h)); assert.deepEqual(h.history[0].before, h.original);
});
test('source replacement or deletion retires the session without stale rollback or commit', () => {
  for (const replaced of ['record', 'deleted']) {
    const h = harness(), s = h.engine.begin('offset', operation(h)); h.engine.preview(s.id, { value: 2 }, operation(h));
    const replacement = replaced === 'record' ? { ...h.node, name: 'Newer user edit' } : null; h.node = replacement;
    assert.equal(h.engine.read(s.id), null); assert.equal(h.engine.preview(s.id, { value: 3 }, operation(h)), null); assert.equal(h.engine.confirm(s.id, operation(h)), false);
    h.engine.cancel(s.id); assert.equal(h.node, replacement); assert.equal(h.persisted.length, 0); assert.equal(h.history.length, 0);
  }
});
test('same-document page or selection retirement restores only the still-owned preview; permission/document changes never write', () => {
  for (const change of ['selection', 'page', 'document', 'permission']) {
    const h = harness(), s = h.engine.begin('offset', operation(h)); h.engine.preview(s.id, { value: 2 }, operation(h)); const preview = h.node;
    h.context = { ...h.context, ...(change === 'selection' ? { ownerKey: 'selection:other' } : change === 'page' ? { pageId: 'other' } : change === 'document' ? { scopeKey: 'new-doc' } : { available: false }) };
    assert.equal(h.engine.read(s.id), null);
    if (change === 'selection' || change === 'page') assert.deepEqual(h.node, h.original); else assert.equal(h.node, preview);
    assert.equal(h.history.length, 0); assert.equal(h.persisted.length, 0); assert.equal(h.calls.filter(Array.isArray).length, 0);
  }
});
test('invalid geometry clears confirmation but keeps rollback ownership; numeric normalization uses native policy', () => {
  const h = harness(), s = h.engine.begin('offset', operation(h));
  assert.deepEqual(s.range, { min: -5, max: 10, step: .01 });
  assert.equal(h.engine.preview(s.id, { value: 99, join: 'square' }, operation(h)).value, 10);
  h.invalid = true; const invalid = h.engine.preview(s.id, { value: -999, join: 'round' }, operation(h));
  assert.equal(invalid.value, -5); assert.equal(invalid.join, 'round'); assert.equal(invalid.canConfirm, false); assert.equal(h.engine.confirm(s.id, operation(h)), false);
  h.engine.cancel(s.id); assert.deepEqual(h.node, h.original); assert.equal(h.history.length, 0);
});
test('unavailable or retired request cannot capture, calculate or mutate; disposed session rolls back once', () => {
  const h = harness(); h.context = { ...h.context, available: false }; assert.equal(h.engine.begin('offset', operation(h)), null); assert.deepEqual(h.calls, []);
  h.context = { ...h.context, available: true }; const s = h.engine.begin('offset', operation(h)); assert.equal(h.engine.preview(s.id, { value: 2 }, { ...operation(h), isCurrent: () => false }), null); assert.deepEqual(h.calls, []);
  h.engine.preview(s.id, { value: 2 }, operation(h)); h.engine.dispose(); assert.deepEqual(h.node, h.original); const count = h.calls.length; h.engine.dispose(); assert.equal(h.calls.length, count); assert.equal(h.engine.begin('simplify', operation(h)), null);
});

test('failed or throwing native commit restores only its captured preview and releases terminal ownership', () => {
  for (const failure of ['false', 'throw', 'replacement']) {
    const h = harness(), s = h.engine.begin('offset', operation(h)); h.engine.preview(s.id, {value: 2}, operation(h));
    const replacement = {...h.node, name: 'Newer external record'};
    h.hooks.beforeCommit = () => { assert.equal(h.engine.read(s.id), null); if (failure === 'replacement') h.node = replacement; if (failure === 'false') return false; throw new Error('commit failed'); };
    if (failure === 'false') assert.equal(h.engine.confirm(s.id, operation(h)), false); else assert.throws(() => h.engine.confirm(s.id, operation(h)), /commit failed/);
    assert.deepEqual(h.node, failure === 'replacement' ? replacement : h.original); assert.equal(h.engine.cancel(s.id), false); assert.equal(h.history.length, 0); assert.equal(h.persisted.length, 0);
    h.hooks.beforeCommit = null; assert.ok(h.engine.begin('offset', operation(h)));
  }
});
