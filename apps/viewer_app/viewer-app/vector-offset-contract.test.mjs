import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderVectorControls, nativePortsHarness } from './vector-toolbelt-test-support.mjs';
const quickActionsSource = await readFile(new URL('../src/features/quick-toolbar/catalog.ts', import.meta.url), 'utf8');

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const htmlSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const cssSource = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const menuSource = await readFile(new URL('./menu-data.js', import.meta.url), 'utf8');
const stateSource = await readFile(new URL('../state/create-state.js', import.meta.url), 'utf8');
const packageSource = await readFile(new URL('../../../package.json', import.meta.url), 'utf8');

test('PaperOffset is local, pinned, and loaded after Paper.js', () => {
  assert.match(packageSource, /"paperjs-offset": "1\.0\.8"/);
  assert.match(htmlSource, /paper-core\.min\.js[\s\S]*?\/vendor\/paperjs-offset\/dist\/index\.umd\.js[\s\S]*?viewer-app\.js/);
});

test('Offset is guarded in Quick Actions and the Vector menu', () => {
  assert.match(quickActionsSource, /vector\.offset[\s\S]*?Offset vector/);
  assert.match(menuSource, /label: 'Offset vector', action: 'vector\.offset'/);
  assert.match(viewerSource, /'vector\.offset': canOffsetVectorSelection\(selected\)/);
  assert.match(viewerSource, /case 'vector\.offset':[\s\S]*?openVectorOffsetToolbelt\(\)/);
});

test('canonical React offset controls preserve the floating editor contract', () => {
  const controls = renderVectorControls('offset');
  assert.match(htmlSource, /id="editor-vector-toolbelt-root"/);
  assert.doesNotMatch(stateSource, /vectorOffset(Open|Threshold|Amount|Join):/);
  assert.match(controls, /aria-label="Amount"/);assert.match(controls, /aria-label="Offset"/);
  assert.match(controls, /aria-label="Join type"/);assert.match(controls, /aria-label="Square"/);assert.match(controls, /aria-label="Round"/);
  assert.match(controls, /data-vector-offset-cancel/);assert.match(controls, /data-vector-offset-confirm/);
  assert.match(viewerSource, /if \(unmodifiedEscape\) return 'vector\.offset-cancel'/);
  assert.match(cssSource, /\.vector-offset-toolbelt[\s\S]*?height: 40px;[\s\S]*?border-radius: 13px;[\s\S]*?background: #2c2c2c;/);
});

test('offset domain preview stays transient and Apply publishes one original-to-final history entry', () => {
  const h = nativePortsHarness();
  assert.equal(h.ports.writePreview('vector', h.preview), h.preview);
  assert.deepEqual(h.undo, []);assert.deepEqual(h.persisted, []);assert.deepEqual(h.publications, []);
  h.ports.publishPreview();assert.deepEqual(h.publications, [h.preview]);
  assert.equal(h.ports.commit(h.original, h.preview, {amount: 2}, 'offset', {isCurrent: () => true}), true);
  assert.deepEqual(h.undo, [{label: 'offset vector', node: h.original}]);assert.deepEqual(h.redo, []);
  assert.deepEqual(h.persisted, [h.preview]);assert.deepEqual(h.publications, [h.preview, h.preview]);
  assert.equal(h.node(), h.preview);assert.deepEqual(h.node().privateMetadata, h.original.privateMetadata);
});
