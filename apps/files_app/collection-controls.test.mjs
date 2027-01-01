import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/documents/collection-controls-store';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createCollectionControlsStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
test('server view defaults replace the local view once while invalid or unchanged values are inert', () => {
  const store = createCollectionControlsStore(), state = store.getState;
  state().initializeViewMode('list');
  assert.equal(state().hydrateViewMode('grid'), true); assert.equal(state().viewMode, 'grid');
  for (const value of ['grid', 'invalid', {}, ['list'], null]) assert.equal(state().hydrateViewMode(value), false);
  assert.equal(state().viewMode, 'grid');
});
test('explicit view choice wins during delayed hydration, including a checked radio click', () => {
  for (const initial of ['grid', 'list']) {
    const state = createCollectionControlsStore().getState;
    state().initializeViewMode(initial);
    assert.equal(state().selectViewMode('list'), initial !== 'list');
    assert.equal(state().hydrateViewMode('grid'), false); assert.equal(state().viewMode, 'list');
  }
});
test('route and filter snapshots neither replace the view owner nor count as view intent', () => {
  const state = createCollectionControlsStore().getState;
  state().initializeViewMode('list');
  state().update({ route: 'drafts', menu: 'sort', tagLabel: 'Tag: product', viewMode: 'grid' });
  assert.equal(state().viewMode, 'list'); assert.equal(state().route, 'drafts');
  assert.equal(state().hydrateViewMode('grid'), true);
});
test('invalid view intent does not block hydration and a new account initialization clears prior intent', () => {
  const state = createCollectionControlsStore().getState;
  state().initializeViewMode('list'); assert.equal(state().selectViewMode('invalid'), false);
  assert.equal(state().hydrateViewMode('grid'), true);
  state().selectViewMode('list'); assert.equal(state().hydrateViewMode('grid'), false);
  state().initializeViewMode('list'); assert.equal(state().hydrateViewMode('grid'), true);
  state().initializeViewMode({ mode: 'list' }); assert.equal(state().viewMode, 'grid');
});
test('the view command persists a checked radio choice without repainting and ignores invalid values', () => {
  const state = createCollectionControlsStore().getState, events = [];
  state().initializeViewMode('list');
  const source = readFileSync(new URL('./modules/selection/bulk-actions.js', import.meta.url), 'utf8');
  const command = source.slice(source.indexOf('function setViewMode('), source.indexOf('// The typed navigation owner'));
  const context = { window: { FigmigFilesReact: { selectCollectionViewMode: mode => state().selectViewMode(mode) } },
    isValidViewMode: mode => mode === 'grid' || mode === 'list', saveUiPref: (key, value) => events.push(['save', key, value]), renderCards: () => events.push(['render']) };
  vm.createContext(context); vm.runInContext(command, context);
  context.setViewMode('list'); assert.deepEqual(events, [['save', 'viewMode', 'list']]);
  context.setViewMode('invalid'); assert.equal(events.length, 1);
  context.setViewMode('grid'); assert.deepEqual(events.slice(1), [['save', 'viewMode', 'grid'], ['render']]);
});
