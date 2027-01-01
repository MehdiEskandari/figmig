import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { toolbarHarness } from './quick-toolbar-test-support.mjs';

const root = new URL('../', import.meta.url);
const [html, css, viewer] = await Promise.all([
  readFile(new URL('index.html', root), 'utf8'),
  readFile(new URL('viewer.css', root), 'utf8'),
  readFile(new URL('viewer-app.js', root), 'utf8'),
]);

function functionSource(name) {
  const start = viewer.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} must exist`);
  const next = viewer.indexOf('\n    function ', start + 1);
  return viewer.slice(start, next === -1 ? viewer.length : next);
}

test('Actions uses the live searchable 512 by 354 panel and current selection suggestions', () => {
  assert.equal((html.match(/id="editor-quick-toolbar-root"/g) || []).length, 1);
  const h = toolbarHarness(); h.setToolbarMenuOpen('actions');
  const markup = h.markup();
  assert.match(markup, /data-quick-actions-search/);
  assert.match(markup, /data-quick-actions-results-status/);
  assert.match(markup, /data-quick-actions-tab="all"/);
  assert.match(markup, /data-quick-actions-tab="assets"/);
  assert.match(markup, /data-quick-actions-tab="plugins"/);
  [
    'selection.select-matching',
    'selection.flip-horizontal',
    'selection.toggle-mask',
    'selection.flatten',
    'selection.copy-properties',
    'selection.rasterize',
    'selection.toggle-visibility',
  ].forEach((command) => assert.match(markup, new RegExp(`data-quick-actions-command="${command}"`)));
  assert.match(css, /\.quick-toolbar-actions-panel\s*\{[\s\S]*?width:\s*512px;[\s\S]*?height:\s*min\(354px,/);
  assert.match(css, /\.quick-actions-row\s*\{[\s\S]*?width:\s*496px;/);
  assert.match(css, /\.quick-actions-search-input\s*\{/);
});

test('Actions keeps the current tool active while opening, filters in place, and focuses Search', () => {
  const h = toolbarHarness({ activeTool: 'pen', groups: { pen: 'pencil' } });
  h.setToolbarMenuOpen('actions');
  assert.equal(h.state().snapshot.activeTool, 'pen');
  assert.equal(h.state().snapshot.groups.pen, 'pencil');
  assert.equal(h.state().focus.selector, '[data-quick-actions-search]');
  h.state().setQuery('flip');
  assert.deepEqual(h.rows().map(item => item.id), ['selection.flip-horizontal']);
  assert.deepEqual(h.calls, [], 'Opening/filtering does not send a canvas command');
  assert.doesNotMatch(functionSource('setToolbarMenuOpen'), /renderCanvas\(|querySelector|innerHTML/);
  assert.match(functionSource('setToolbarMenuOpen'), /toolbarUi\.openMenu/);
});

test('Actions commands and Cmd+K share the editor command path', () => {
  assert.match(viewer, /key === 'k'\) return 'toolbar\.actions'/);
  assert.match(viewer, /case 'toolbar\.actions':\s*setToolbarMenuOpen\('actions'\)/);
  assert.match(viewer, /case 'selection\.toggle-mask':/);
  assert.match(viewer, /case 'selection\.flatten':/);
  assert.match(viewer, /case 'selection\.copy-properties':/);
  assert.match(viewer, /case 'selection\.rasterize':/);
  assert.match(viewer, /case 'selection\.toggle-visibility':/);
  assert.match(viewer, /runEditorShortcutCommand\(command.id, command.modifiers\)/);
});
