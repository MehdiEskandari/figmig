import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  mixedTextSelectionHeaderMarkup,
  mixedTextSelectionNodes,
} from './mixed-text-inspector.js';

const iconMarkup = (name) => `<svg data-icon="${name}"></svg>`;
const selection = {
  entries: [
    { inspectorNode: { id: 'add', type: 'TEXT' } },
    { inspectorNode: { id: 'total', type: 'TEXT' } },
  ],
};

test('recognizes only multi selections whose complete family is text', () => {
  const isText = (node) => node?.type === 'TEXT';
  assert.deepEqual(mixedTextSelectionNodes(selection, isText).map((node) => node.id), ['add', 'total']);
  assert.deepEqual(mixedTextSelectionNodes({ entries: [selection.entries[0]] }, isText), []);
  assert.deepEqual(mixedTextSelectionNodes({ entries: [selection.entries[0], { inspectorNode: { type: 'FRAME' } }] }, isText), []);
});

test('renders the evidenced mixed text header and exact action order', () => {
  const markup = mixedTextSelectionHeaderMarkup(selection, {
    figmaIconMarkup: iconMarkup,
    variableMenuOpen: false,
  });
  assert.match(markup, /<h1 class="design-section-heading">[\s\S]*2 selected/);
  assert.doesNotMatch(markup, /Multi-edit variants/);
  assert.match(markup, /aria-label="Multi-edit text"[^>]*data-design-action="focus-mixed-text-content"/);
  assert.match(markup, /aria-label="Apply variable"[^>]*data-design-menu-trigger="text-variable"/);
  assert.doesNotMatch(markup, /data-design-input="mixed-text-content"|Apply variable\/property/);
  const order = ['Multi-edit text', 'Select matching layers', 'Apply variable', 'More actions'];
  for (let index = 1; index < order.length; index += 1) {
    assert.ok(markup.indexOf(order[index - 1]) < markup.indexOf(order[index]));
  }
  for (const icon of ['multiEditText', 'selectMatching', 'applyVariable', 'more']) {
    assert.match(markup, new RegExp(`data-icon="${icon}"`));
  }
});

test('reflects the mixed text variable dialog state on its live header action', () => {
  const markup = mixedTextSelectionHeaderMarkup(selection, {
    figmaIconMarkup: iconMarkup,
    variableMenuOpen: true,
  });
  assert.match(markup, /aria-label="Apply variable"[^>]*aria-expanded="true"/);
  assert.match(markup, /design-icon-button--ghost is-open/);
});

test('multi-edit mode keeps Figma canvas-edit actions without resting selection actions', () => {
  const markup = mixedTextSelectionHeaderMarkup(selection, {
    figmaIconMarkup: iconMarkup,
    editing: true,
  });
  assert.match(markup, /aria-label="Multi-edit text"/);
  assert.match(markup, /aria-label="Apply variable"/);
  assert.match(markup, /role="group" aria-label="Create component options"/);
  assert.match(markup, /aria-label="Create component"/);
  assert.doesNotMatch(markup, /Select matching layers|aria-label="More actions"/);
});

test('variant multi-edit publishes the scoped stop, text, mask, and Boolean actions', () => {
  const markup = mixedTextSelectionHeaderMarkup(selection, {
    figmaIconMarkup: iconMarkup,
    variantMultiEdit: true,
    booleanOperationsMenuOpen: true,
  });
  const order = ['Stop multi-editing', 'Multi-edit text', 'Use as mask', 'Boolean operations'];
  for (let index = 1; index < order.length; index += 1) {
    assert.ok(markup.indexOf(order[index - 1]) < markup.indexOf(order[index]));
  }
  assert.match(markup, /role="checkbox" title="Stop multi-editing"[^>]+aria-checked="true"[^>]+data-design-action="toggle-component-variant-multi-edit"/);
  assert.match(markup, /title="Use as mask"[^>]+data-design-action="toggle-mask-selection"/);
  assert.match(markup, /title="Boolean operations"[^>]+aria-expanded="true"[^>]+data-design-menu-trigger="boolean-operations"/);
  assert.doesNotMatch(markup, /Select matching layers|title="Apply variable"|title="More actions"/);
});

test('variant multi-edit hides Boolean actions when the selected roots are unsupported', () => {
  const markup = mixedTextSelectionHeaderMarkup(selection, {
    figmaIconMarkup: iconMarkup,
    variantMultiEdit: true,
    booleanOperationsAvailable: false,
  });

  assert.match(markup, /title="Use as mask"/);
  assert.doesNotMatch(markup, /title="Boolean operations"/);
});

test('requires the shared icon renderer', () => {
  assert.throws(() => mixedTextSelectionHeaderMarkup(selection), /requires figmaIconMarkup/);
});

test('mixed text selection publishes its complete color family through the shared utility owner', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  assert.match(viewerSource, /node\?\.__mixedTextSelection === true \|\| isFigmaConnectorNode/);
  assert.match(viewerSource, /designSelectionColorsSectionMarkup\(mixedTextAggregate\)/);
  assert.match(viewerSource, /mixedTextEditAction[\s\S]*openMixedDocumentTextEditor\(textNodes/);
  assert.match(viewerSource, /function restoreMixedDocumentTextEditorCanvasFocus\(nodeIds\)[\s\S]*!nodeIds\.length[\s\S]*focusCanvasApplicationTarget/);
  assert.equal(
    (viewerSource.match(/restoreMixedDocumentTextEditorCanvasFocus\(/g)?.length || 0) - 1,
    3,
  );
  assert.match(viewerSource, /fallbackDocumentNodeId \? \[fallbackDocumentNodeId\] : \[\]/);
  assert.match(viewerSource, /const documentTextEditorFocusIds = mixedDocumentNodeIds\.length[\s\S]*node\?\.id \? \[node\.id\] : \[\]/);
  assert.match(viewerSource, /function currentLayerSelectionIdSet[\s\S]*mixedTextEditorIds\.length > 1[\s\S]*return set/);
  assert.match(viewerSource, /function openMixedDocumentTextEditor[\s\S]*renderInspector\(\);\s*updateLayerSelectionDom\(\);/);
  assert.match(viewerSource, /function mixedDocumentTextEditorOwnsInspectorTarget\(target\)[\s\S]*data-design-menu-trigger="text-variable"[\s\S]*data-design-menu-popover="text-variable"/);
  assert.match(viewerSource, /document\.addEventListener\('pointerdown'[\s\S]*!mixedDocumentTextEditorOwnsInspectorTarget\(target\)[\s\S]*commitLocalTextEditor\(\)/);
});

test('new text variables use the evidenced scoped child dialog without replacing the parent picker', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
  const openStart = viewerSource.indexOf('function openVariablesManagerBindingCreation');
  const openEnd = viewerSource.indexOf('function variableModeValueForBindingCreation', openStart);
  const openSource = viewerSource.slice(openStart, openEnd);

  const dialog = await readFile(new URL('../src/components/organisms/VariableBindingCreation.tsx', import.meta.url), 'utf8');
  const form = await readFile(new URL('../src/features/variable-binding-creation/components/molecules/BindingCreationForm.tsx', import.meta.url), 'utf8');
  assert.match(openSource, /nativeVariableBindingCreation\.open\(pendingBinding,anchor\)/);
  assert.doesNotMatch(openSource, /state\.activeDesignMenu = null|openVariablesManager\(/);
  assert.match(viewerSource, /function variableBindingCreationCollections\(\)[\s\S]*variableCollectionAvailableForBinding\(collection\)[\s\S]*collection\.isPublishable !== false[\s\S]*leftName < rightName/);
  assert.match(form, /role="dialog" aria-label="Variable" data-design-menu-popover="variable-binding-create"/);
  assert.match(form, /BindingCreationField field="name"[\s\S]*BindingCreationField field="value"/);
  assert.match(viewerSource, /function mixedDocumentTextEditorOwnsInspectorTarget[\s\S]*data-design-menu-popover="variable-binding-create"/);
  assert.match(dialog, /event\.key==='Escape'[\s\S]*store\(\)\.closeMenu\(\)[\s\S]*else store\(\)\.close\(\)/);
  assert.match(dialog, /event\.key==='Tab'&&!store\(\)\.menuOpen[\s\S]*data-variable-binding-create-close[\s\S]*!control\.hasAttribute\('disabled'\)[\s\S]*event\.shiftKey/);
  assert.match(form, /data-tooltip="Invalid variable name"[\s\S]*aria-disabled=\{!state\.name\.trim\(\)[\s\S]*disabled=\{!editable\|\|!state\.name\.trim\(\)\|\|!!state\.composing\}/);
  assert.match(viewerCss, /\.design-variable-binding-create-dialog \{[\s\S]*z-index: 129;[\s\S]*height: 204px;/);
  assert.match(viewerCss, /\.design-variable-binding-create-control > input:focus \{[\s\S]*border-color: #0c8ce9;[\s\S]*background: #383838;/);
  assert.match(viewerCss, /\.design-variable-binding-create-dialog \.design-style-variable-create-footer > button:disabled[\s\S]*background: #757575;[\s\S]*color: #2c2c2c;/);
  assert.match(viewerCss, /\.design-variable-binding-create-validation-tooltip \{[\s\S]*width: 128px;[\s\S]*height: 24px;[\s\S]*background: #1e1e1e;/);
});
