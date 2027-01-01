import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const stateSource = await readFile(new URL('../state/create-state.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}`);
  assert.notEqual(start, -1, `${name} must exist`);
  const end = nextName ? viewerSource.indexOf(`function ${nextName}`, start) : viewerSource.length;
  assert.notEqual(end, -1, `${nextName} must exist after ${name}`);
  return viewerSource.slice(start, end);
}

test('variant multi-edit owns an explicit component-set scope and initiating source', () => {
  assert.match(stateSource, /componentVariantMultiEdit: false,[\s\S]*componentVariantMultiEditSetId: '',[\s\S]*componentVariantMultiEditSourceId: ''/);
  const owner = functionSource('componentVariantMultiEditSetIdForNode', 'resetComponentVariantMultiEditState');
  assert.match(owner, /isComponentSetNode\(node\)[\s\S]*return node\.id/);
  assert.match(owner, /findMatchingAncestor\(node\.parentId, isVariantNode\)/);
  assert.match(owner, /const variant = variantId \? nodeById\.get\(variantId\) : null/);
  assert.match(owner, /isComponentSetNode\(componentSet\) \? componentSet\.id : ''/);
});

test('enter selects every matching variant peer while exit restores only the source', () => {
  const matching = functionSource('componentVariantMultiEditMatchingIds', 'selectComponentVariantMultiEditSource');
  const select = functionSource('selectComponentVariantMultiEditSource', 'enterComponentVariantMultiEdit');
  const enter = functionSource('enterComponentVariantMultiEdit', 'exitComponentVariantMultiEdit');
  const exit = functionSource('exitComponentVariantMultiEdit', 'toggleComponentVariantMultiEdit');
  assert.match(matching, /matchingDocumentLayerIds\(source\.id/);
  assert.match(matching, /componentVariantMultiEditSetIdForNode\(candidate\) === componentSetId/);
  assert.match(select, /state\.componentVariantMultiEditSourceId = source\.id/);
  assert.match(select, /setDocumentCommandSelection\(matchingIds[\s\S]*layerKeyboardNavigationActive: true[\s\S]*revealSelection: 'primary'/);
  assert.match(enter, /state\.componentVariantMultiEdit = true[\s\S]*matchingIds\.length > 1[\s\S]*selectComponentVariantMultiEditSource/);
  assert.match(exit, /const sourceId = state\.componentVariantMultiEditSourceId[\s\S]*setDocumentCommandSelection\(\[sourceId\]/);
});

test('Layers and canvas clicks recurse through the active matching scope and outside selection clears it', () => {
  const layers = functionSource('navigateLayerTreeSelection', 'filterNode');
  const canvas = functionSource('applyMoveToolDocumentClickSelection', 'updateMoveMarquee');
  const focus = functionSource('focusDocumentSelection', 'selectCurrentPageForInspector');
  assert.match(layers, /state\.componentVariantMultiEdit === true[\s\S]*selectComponentVariantMultiEditSource\(clickedSelectionTargetId/);
  assert.match(canvas, /state\.componentVariantMultiEdit === true[\s\S]*selectComponentVariantMultiEditSource\(resolvedNodeId/);
  assert.match(focus, /componentVariantMultiEditSetIdForNode\(node\) !== state\.componentVariantMultiEditSetId[\s\S]*resetComponentVariantMultiEditState\(\)/);
});

test('active mixed text exposes one shared content field backed by the atomic selection mutation path', () => {
  assert.match(viewerSource, /state\.componentVariantMultiEdit === true \? `<div class="design-component-prop-row design-text-content-row">[\s\S]*?data-design-input="mixed-text-content"/);
  assert.match(viewerSource, /data-design-input="mixed-text-content"[\s\S]*Apply variable\/property/);
  assert.match(viewerSource, /mixedTextInput[\s\S]*commitSelectedNodeMutation\(\(node\) => \(\{ \.\.\.node, text: mixedTextInput\.value \}\)/);
  assert.match(viewerSource, /mirrorNodeMutationBatchToRealtime\(/);
});

test('variant peers keep the live outline-only canvas chrome without Layers size badges', () => {
  const chrome = functionSource('selectedDocumentMultiChromeHierarchy', 'selectedNodeResizeRect');
  assert.match(chrome, /strokeColor: prototypeInteractionPeerChrome \|\| state\.componentVariantMultiEdit === true[\s\S]*CONST\.FIGMA_COMPONENT_CHROME_COLOR/);
  assert.match(chrome, /badgeText: \([\s\S]*state\.componentVariantMultiEdit === true[\s\S]*state\.showDimensionsOnObjects === false[\s\S]*\? ''[\s\S]*selectedDocumentPeerSelectionSizeText/);
});
