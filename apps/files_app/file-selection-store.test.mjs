import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/selection/file-selection-store';export * from './src/features/documents/presentation-order';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createFileSelectionStore, withConfirmedOrder } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness() { const ctx = { key: 'account/workspace/recents', active: true, loading: false, ids: ['a', 'b', 'c', 'd'] }, opened = []; let changes = 0; const store = createFileSelectionStore({ context: () => ctx, changed: () => changes++, open: id => opened.push(id) }); return { s: store.getState, ctx, opened, changes: () => changes }; }
test('selection distinguishes plain open, explicit checkbox/modifier toggles and additive Shift ranges', () => {
 const h = harness(); h.s().activate('a'); assert.deepEqual(h.opened, ['a']); h.s().activate('b', { checkbox: true }); h.s().activate('d', { shift: true }); assert.deepEqual(h.s().ids, ['b', 'c', 'd']); assert.equal(h.s().anchor, 'b');
 h.s().activate('a'); assert.deepEqual(h.s().ids, ['b', 'c', 'd', 'a']); h.s().toggle('c', false); assert.equal(h.s().anchor, 'c'); h.s().clear(); assert.equal(h.s().anchor, ''); h.s().activate('d', { toggle: true }); assert.deepEqual(h.s().ids, ['d']);
});
test('Shift range follows rendered sort and confirmed drag order without mutating original records', () => {
 const h = harness(), rows = ['d', 'b', 'a', 'c'].map(id => ({ id, title: id })); const sorted = [...rows].sort((a,b) => a.id.localeCompare(b.id));
 h.ctx.ids = withConfirmedOrder(sorted, []).map(row => row.id); h.s().toggle('a'); h.s().range('c'); assert.deepEqual(h.s().ids, ['a', 'b', 'c']); h.s().clear();
 h.ctx.ids = withConfirmedOrder(sorted, ['c','a','b','d']).map(row => row.id); h.s().toggle('c'); h.s().range('b'); assert.deepEqual(h.s().ids, ['c','a','b']); assert.deepEqual(rows.map(row => row.id), ['d','b','a','c']);
});
test('scope replacement clears selection, anchor and held modifier; ordinary loading retains all three', () => {
 const h = harness(); h.s().toggle('b'); h.s().modifier(true); h.ctx.loading = true; h.ctx.ids = []; h.s().sync(); assert.deepEqual(h.s().ids, ['b']); assert.equal(h.s().modifierHeld, true);
 h.ctx.key = 'account/workspace/drafts'; h.s().sync(); assert.deepEqual(h.s().ids, []); assert.equal(h.s().anchor, ''); assert.equal(h.s().modifierHeld, false);
});
test('confirmed membership reconciles only absent IDs and sort changes retain independent selection', () => {
 const h = harness(); h.s().replace(['a', 'b', 'd']); h.ctx.ids = ['b','a','c']; h.s().sync(); assert.deepEqual(h.s().ids, ['a','b']); assert.equal(h.s().anchor, '');
 h.s().range('c'); assert.deepEqual(h.s().ids, ['a','b','c']); assert.equal(h.s().anchor, 'c');
});
test('inactive and loading collections cannot open, toggle or select hidden cards', () => {
 for (const field of ['active','loading']) { const h=harness(); h.ctx[field]=field==='loading'; h.s().activate('a'); h.s().toggle('a'); h.s().range('a'); assert.equal(h.s().all(),false); assert.deepEqual(h.s().ids,[]); assert.deepEqual(h.opened,[]); }
 const h=harness(); h.s().activate('unknown'); h.s().toggle('unknown'); assert.deepEqual(h.opened,[]); assert.deepEqual(h.s().ids,[]);
});
test('Select all and controlled replacement deduplicate only visible IDs and establish a stable range anchor', () => {
 const h=harness(); h.ctx.ids=['b','a','b','c']; h.s().all(); assert.deepEqual(h.s().ids,['b','a','c']); assert.equal(h.s().anchor,'c'); h.s().replace(['a','missing','a','b']); assert.deepEqual(h.s().ids,['a','b']); assert.equal(h.s().anchor,'b');
});
test('captured command removals preserve background selections and retire only the removed anchor', () => {
 const h=harness(); h.s().replace(['a','b']); const captured=[...h.s().ids]; h.s().toggle('d'); h.s().remove(captured); assert.deepEqual(h.s().ids,['d']); assert.equal(h.s().anchor,'d'); h.s().remove(['d']); assert.equal(h.s().anchor,'');
});
test('modifier and silent compatibility updates avoid duplicate publications and cannot activate on non-file screens', () => {
 const h=harness(); h.s().replace(['a'],false); assert.equal(h.changes(),0); h.s().remove(['missing']); assert.equal(h.changes(),0); h.s().clear(false); assert.equal(h.changes(),0); h.s().modifier(true); h.s().modifier(true); assert.equal(h.changes(),1); h.ctx.active=false; h.s().modifier(true); assert.equal(h.s().modifierHeld,false); assert.equal(h.changes(),1);
});
