import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createInspectorFrameDimensionsReactAdapter } from './viewer-app/inspector-frame-dimensions-react-adapter.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { createInspectorFrameDimensionsFixture } from '../../scripts/editor-react-inspector-frame-dimensions.mjs';

const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/inspector-frame-dimensions/store';",
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorFrameDimensionsStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function fixture() {
  const context = { scopeKey: 'file:actor', pageId: 'opaque-page', selectionKey: 'epoch:opaque-frame', routeKey: 'design:move',
    generation: 1, sourceRevision: 1, editable: true, available: true };
  const groups = Object.freeze([{ id: 'phone', heading: 'Phones', items: Object.freeze([{ key: 'phone', label: 'Phone', width: 402, height: 874 }]) }]);
  const anchor = { isConnected: true }, writes = [], errors = [];let during = null, before = null, disposed = false;
  const engine = createInspectorFrameDimensionsReactAdapter({ context: () => ({ ...context }), groups,
    layouts: Object.freeze([{ value: 'FRAME', label: 'Frame' }]), read: () => ({ layout: 'FRAME' }),
    position: () => ({ left: 100, top: 120 }), ownsAnchor: value => value === anchor,
    execute(key, operation) { before?.();if (!operation.isCurrent()) return false;
      writes.push(key);context.sourceRevision += 1;during?.();return operation.isCurrent(); },
    dispose: () => { disposed = true; },
  });
  const store = createInspectorFrameDimensionsStore(error => errors.push(error));store.getState().connect(engine);
  return { engine, store, anchor, context, writes, errors, open: () => store.getState().open(anchor), token: () => store.getState().token,
    during: callback => { during = callback; }, before: callback => { before = callback; }, disposed: () => disposed };
}

test('Frame dimensions projects only primitive catalog/UI context and preserves opaque identities', () => {
  const h = fixture();assert.equal(h.open(), true);const snapshot = h.store.getState().snapshot;
  assert.deepEqual(Object.keys(snapshot).sort(), ['editable','groups','identity','layout','layouts']);
  assert.equal(snapshot.identity, 'epoch:opaque-frame');assert.equal(snapshot.groups[0].items[0].width, 402);
  assert.deepEqual(h.store.getState().menu, { left: 100, top: 120, anchor: h.anchor });assert.deepEqual(h.writes, []);
});
test('Popup toggle/close retires old intents while a successful choice remembers its scoped checkmark', () => {
  const h = fixture();h.open();const first = h.token();h.open();assert.equal(h.store.getState().menu, null);
  assert.equal(h.engine.isCurrent(first), false);h.open();assert.notEqual(h.token(), first);
  assert.equal(h.store.getState().choose('phone'), true);assert.deepEqual(h.writes, ['phone']);
  assert.equal(h.store.getState().menu, null);assert.deepEqual(h.store.getState().selection, { identity: 'epoch:opaque-frame', key: 'phone' });
  h.open();assert.equal(h.store.getState().snapshot.identity, h.store.getState().selection.identity);
});
test('Observed file/actor/page/selection/route/capability/revision ABA permanently retires the offer', () => {
  for (const field of ['scopeKey','pageId','selectionKey','routeKey','generation','sourceRevision','editable','available']) {
    const h = fixture();h.open();const token = h.token(), old = h.context[field];
    h.context[field] = typeof old === 'boolean' ? !old : typeof old === 'number' ? old + 1 : 'successor';
    assert.equal(h.engine.isCurrent(token), false, field);h.context[field] = old;
    assert.equal(h.engine.isCurrent(token), false, `${field} ABA`);assert.equal(h.store.getState().choose('phone'), false);
    assert.deepEqual(h.writes, []);assert.equal(h.store.getState().menu, null);
  }
});
test('Readonly inspection retains the catalog but rejects preset writes', () => {
  const h = fixture();h.context.editable = false;assert.equal(h.open(), true);
  assert.equal(h.store.getState().snapshot.editable, false);assert.equal(h.store.getState().choose('phone'), false);
  assert.deepEqual(h.writes, []);
});
test('Unknown keys, foreign anchors and detached triggers cannot enter native commands', () => {
  const h = fixture();h.open();const token = h.token();
  assert.equal(h.engine.execute(token, 'missing', { anchor: h.anchor, isCurrent: () => true }), false);
  assert.equal(h.engine.execute(token, 'phone', { anchor: {}, isCurrent: () => true }), false);
  h.anchor.isConnected = false;h.store.getState().close();assert.equal(h.open(), false);assert.deepEqual(h.writes, []);
});
test('Scope replacement during native command preparation vetoes the old selection write', () => {
  const h = fixture();h.open();h.before(() => { h.context.selectionKey = 'new-epoch:new-frame'; });
  assert.equal(h.store.getState().choose('phone'), false);assert.deepEqual(h.writes, []);assert.equal(h.store.getState().menu, null);
});
test('Acknowledged native publication cannot reenter commands or replace the busy popup lease', () => {
  const h = fixture();h.open();h.during(() => {
    h.store.getState().publish();assert.equal(h.store.getState().choose('phone'), false);assert.equal(h.open(), false);
  });
  assert.equal(h.store.getState().choose('phone'), true);assert.deepEqual(h.writes, ['phone']);assert.deepEqual(h.errors, []);
});
test('Connection replacement and disposal release only their own UI/native resources', () => {
  const h = fixture();h.open();const token = h.token();h.store.getState().connect(fixture().engine);
  assert.equal(h.engine.isCurrent(token), false);assert.equal(h.store.getState().menu, null);
  h.engine.dispose();assert.equal(h.disposed(), true);
});
test('A synchronously replaced connection cannot inherit the old popup checkmark', () => {
  const h = fixture();h.open();h.during(() => h.store.getState().connect(fixture().engine));
  assert.equal(h.store.getState().choose('phone'), false);assert.equal(h.store.getState().selection, null);
  assert.equal(h.store.getState().menu, null);
});
test('Frame dimensions fixture uses complete native local records and opaque page/node IDs', () => {
  const fixture = createInspectorFrameDimensionsFixture();
  assert.equal(fixture.pages[0].id, 'page-1');assert.equal(fixture.nodes[0].id, 'frame-a');
  const local = fixture.figmigEditorState.localObjects[0];assert.equal(local.id, 'dimensions-local-frame');assert.equal(local.kind, 'frame');
  assert.equal(local.width, 160);assert.equal(local.height, 90);assert.deepEqual(local.privateDimensionsMetadata.retained, ['paint','geometry','history','reload']);
});
test('Frame dimensions routes all native header entrances to one retained React popup and guarded solver/history owner', () => {
  const source = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');
  const entry = viewerFunctionSource(source, 'setActiveDesignMenu');
  assert.match(entry, /menuId === 'frame-presets'/);assert.match(entry, /openInspectorFrameDimensions/);
  const native = viewerFunctionSource(source, 'createNativeInspectorFrameDimensions');
  for (const owner of ['createInspectorLayoutTransaction','captureInspectorLayoutTargets','nodeWithDetachedLayoutNumericValue',
    'setNodeLayoutSizing','commitSelectedNodeMutation','history.willWrite','finishInspectorLayout']) assert.ok(native.includes(owner), owner);
  assert.equal((source.match(/function createNativeInspectorFrameDimensions\(/g) || []).length, 1);
  for (const name of ['designFramePresetMenuState','setFramePresetMenuChoice','framePresetDimensionsMarkup','designFrameMenuItemMarkup',
    'designFramePresetMenuMarkup','syncDesignFrameMenuScroll','bindDesignFrameMenuScroll','framePresetSelection']) assert.equal(source.includes(name), false, name);
});
