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

test('Simplify is an eligible vector action in Quick Actions and the Vector menu', () => {
  assert.match(quickActionsSource, /vector\.simplify[\s\S]*?Simplify vector/);
  assert.match(menuSource, /label: 'Simplify vector', action: 'vector\.simplify'/);
  assert.match(viewerSource, /'vector\.simplify': canSimplifyVectorSelection\(selected\)/);
  assert.match(viewerSource, /case 'vector\.simplify':[\s\S]*?openVectorSimplifyToolbelt\(\)/);
});

test('canonical React simplify controls preserve the floating editor contract', () => {
  const controls = renderVectorControls('simplify');
  assert.match(htmlSource, /id="editor-vector-toolbelt-root"/);
  assert.doesNotMatch(stateSource, /vectorSimplify(Open|Threshold|Amount|Join):/);
  assert.match(controls, /type="range"[^>]*min="-2"[^>]*max="3"[^>]*step="0.1"[^>]*value="3"/);
  assert.match(controls, /data-vector-simplify-cancel/);assert.match(controls, /data-vector-simplify-confirm/);
  assert.match(viewerSource, /if \(unmodifiedEscape\) return 'vector\.simplify-cancel'/);
  assert.match(cssSource, /\.vector-simplify-toolbelt[\s\S]*?height: 40px;[\s\S]*?border-radius: 13px;[\s\S]*?background: #2c2c2c;/);
});

test('simplify domain preview stays transient and Apply publishes one original-to-final history entry', () => {
  const h = nativePortsHarness();
  assert.equal(h.ports.writePreview('vector', h.preview), h.preview);
  assert.deepEqual(h.undo, []);assert.deepEqual(h.persisted, []);assert.deepEqual(h.publications, []);
  h.ports.publishPreview();assert.deepEqual(h.publications, [h.preview]);
  assert.equal(h.ports.commit(h.original, h.preview, {amount: 2}, 'simplify', {isCurrent: () => true}), true);
  assert.deepEqual(h.undo, [{label: 'simplify vector', node: h.original}]);assert.deepEqual(h.redo, []);
  assert.deepEqual(h.persisted, [h.preview]);assert.deepEqual(h.publications, [h.preview, h.preview]);
  assert.equal(h.node(), h.preview);assert.deepEqual(h.node().privateMetadata, h.original.privateMetadata);
});
