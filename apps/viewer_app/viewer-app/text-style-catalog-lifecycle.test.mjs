import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createNativeTextStyleEditor } from './native-text-style-editor.js';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const require = createRequire(import.meta.url);

const { outputFiles } = await build({ stdin: { contents: `
  export { InspectorPageStyleRow } from '../src/components/molecules/InspectorPageStyleRow';
  export { createInspectorPageStore } from '../src/features/inspector-page/store';`,
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'same-react-runtime', setup(builder) {
    builder.onResolve({ filter: /^react(?:\/.*)?$/ }, args => ({ path: pathToFileURL(require.resolve(args.path)).href, external: true }));
  } }] });
const { InspectorPageStyleRow, createInspectorPageStore } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const textRow = { id: 'text-style', kind: 'text', name: 'Shared', fullName: 'Type/Shared', folderKey: '', ancestors: [], depth: 0, meta: '14/20', identityMeta: '', accessibleName: '', swatch: '', effectKind: '' };

test('Atomic Page Text Style row renders a selected treeitem and a separate permission-owned Edit action', () => {
  const render = (selected, editable) => renderToStaticMarkup(createElement(InspectorPageStyleRow, {
    row: textRow, expanded: false, selected, renaming: false, editable,
    activate() {}, toggle() {}, edit() {}, rename() {}, cancelRename() {},
  }));
  const markup = render(true, true);
  assert.match(markup, /role="treeitem"/); assert.match(markup, /aria-selected="true"/);
  assert.match(markup, /aria-label="Edit style"/); assert.match(markup, /data-design-page-text-style-edit="text-style"/);
  assert.doesNotMatch(render(false, true), /aria-label="Edit style"/);
  assert.match(render(true, false), /disabled=""/);
  const selectedRule = viewerCss.match(/\.design-page-style-row\.is-selected\s*\{[^}]*\}/)?.[0];
  assert.match(selectedRule, /background:\s*var\(--ui-selection-soft,\s*rgb\(50,\s*57,\s*77\)\)/);
  const editRule = viewerCss.match(/\.design-page-text-style-edit\s*\{[^}]*\}/)?.[0];
  assert.match(editRule, /width:\s*24px;[\s\S]*height:\s*24px/);
});

test('typed Page catalog selection stays in UI state and reaches a native destination only on an explicit command', () => {
  const commands = [], errors = [], store = createInspectorPageStore(error => errors.push(error));
  store.getState().connect({ capture: () => 'page-token', isCurrent: token => token === 'page-token', release() {},
    read: () => ({ catalogScope: 'file:actor', styleGroups: [{ kind: 'text', rows: [textRow] }] }),
    execute(_token, command, operation) { assert.equal(operation.isCurrent(), true); commands.push(command); return true; },
  });
  assert.equal(store.getState().selectTextStyle('page-token', textRow.id), true);
  assert.equal(store.getState().selectedTextStyle, textRow.id); assert.deepEqual(commands, []);
  assert.equal(store.getState().selectTextStyle('page-token', 'missing'), false);
  assert.equal(store.getState().command('page-token', { kind: 'style-edit', styleId: textRow.id }, { isConnected: true }), true);
  assert.deepEqual(commands, [{ kind: 'style-edit', styleId: textRow.id }]); assert.deepEqual(errors, []);
});

function definitionHarness() {
  const style = { id: '5:1835', type: 'TEXT', styleType: 'TEXT', name: 'Page / Shared', fontSize: 14 };
  const state = { pageId: 'page', activeToolbarMode: 'design', activeDesignMenu: null };
  const frames = [], focus = [], lookup = [];
  const env = {
    state, prototypePlayerSurface: false, versionHistory: { open: false },
    inspectorUiValue: () => ({ tab: 'design' }), viewerSessionAllowsMutation: () => true,
    fileHeaderContextKey: () => 'file:actor',
    window: { requestAnimationFrame: callback => frames.push(callback), FigmaViewerComments: null },
    CSS: { escape: value => value }, document: { querySelector(selector) {
      lookup.push(selector); return { focus: options => focus.push({ selector, options }) };
    } },
  };
  const install = source => Function('env', `with(env){return (${source});}`)(env);
  const context = install(viewerFunctionSource(viewerSource, 'textStyleDefinitionContext'));
  const restoreFocus = install(viewerFactoryPortSource(viewerSource, 'createNativeTextStyleEditor', 'restoreFocus'));
  const editor = createNativeTextStyleEditor({
    context, capture: node => [{ owner: 'document', id: node.id, record: node, version: 0 }],
    readStyle: () => style, readTarget: () => ({ record: style, version: 0 }),
    connect() {}, disconnect() {}, publish() {}, restoreFocus,
  });
  env.nativeTextStyleEditor = editor;
  const close = install(viewerFunctionSource(viewerSource, 'closeTextStyleEditor'));
  return { editor, style, state, close, focus, lookup,
    flush: () => { while (frames.length) frames.shift()(); } };
}

test('native Text Style close restores scoped focus for both entry points and fences deferred focus from a successor', () => {
  for (const source of ['page-style-catalog', 'typography-react-picker']) {
    const h = definitionHarness();
    assert.equal(h.editor.open(h.style, {}, source), true);
    h.close(); h.flush();
    assert.equal(h.focus.length, 1);
    assert.deepEqual(h.focus[0].options, { preventScroll: true });
    assert.ok(h.focus[0].selector.includes(source === 'page-style-catalog'
      ? 'data-design-page-text-style-edit="5:1835"' : 'data-inspector-typography-root'));
    assert.equal(h.editor.open(h.style, {}, source), true);
    h.close();
    assert.equal(h.editor.open(h.style, {}, 'page-style-catalog'), true);
    h.flush(); assert.equal(h.focus.length, 1, 'A retired callback cannot focus through its successor');
    h.close(); h.state.pageId = 'other'; h.flush();
    assert.equal(h.lookup.length, 1, 'No DOM lookup is permitted after the originating page retires');
  }
});

test('page Text Style destination survives apply-menu retirement with no duplicate flyout draft or renderer', () => {
  const h = definitionHarness();
  assert.equal(h.editor.open(h.style, {}, 'page-style-catalog'), true);
  h.state.activeDesignMenu = { menuId: 'typography-apply-styles' };
  h.editor.reconcile(); assert.equal(h.editor.activeId(), h.style.id);
  h.state.activeDesignMenu = null;
  h.editor.reconcile(); assert.equal(h.editor.current(), true);
  assert.equal(Object.hasOwn(h.state, 'textStyleEditorDraft'), false);
  const source = viewerFunctionSource(viewerSource, 'renderDesignFlyouts');
  assert.match(source, /nativeTextStyleEditor\?\.reconcile\(\)/);
  assert.doesNotMatch(source, /textStyleEditorDraft|textStyleEditorMarkup|text-style-editor:/);
});
