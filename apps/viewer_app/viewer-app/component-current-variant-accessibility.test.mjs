import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function buildStatusLabel(options = {}) {
  const functionSource = sourceBetween(
    'function documentSelectionStatusLabel(node)',
    'function activeToolHint()',
  );
  return new Function(
    'isVariantNode',
    'designComponentPropDefs',
    'canonicalComponentPropId',
    'componentVariantValueForNode',
    `${functionSource}; return documentSelectionStatusLabel;`,
  )(
    options.isVariantNode || (() => false),
    options.designComponentPropDefs || (() => []),
    options.canonicalComponentPropId || ((propId) => propId),
    options.componentVariantValueForNode || (() => ''),
  );
}

test('current variant accessibility follows edited properties instead of its stale imported name', () => {
  const statusLabel = buildStatusLabel({
    isVariantNode: (node) => node?.type === 'SYMBOL',
    designComponentPropDefs: () => [
      { id: 'dark', name: 'Dark Mode' },
      { id: 'nested', name: 'Nested Content' },
    ],
    componentVariantValueForNode: (_node, propId) => ({
      dark: 'True',
      nested: 'None',
    })[propId],
  });

  assert.equal(statusLabel({
    type: 'SYMBOL',
    name: 'Dark Mode=False, Nested Content=None',
  }), 'Dark Mode=True, Nested Content=None');
});

test('non-variant accessibility retains the authored layer name', () => {
  const statusLabel = buildStatusLabel({
    isVariantNode: () => false,
    designComponentPropDefs: () => [{ id: 'dark', name: 'Dark Mode' }],
    componentVariantValueForNode: () => 'True',
  });

  assert.equal(statusLabel({ type: 'INSTANCE', name: 'Settings row' }), 'Settings row');
  assert.equal(statusLabel({ type: 'RECTANGLE' }), 'RECTANGLE');
  assert.equal(statusLabel(null), 'Layer');
});

test('the quick-toolbar status uses the shared live variant label owner', () => {
  const activeToolHintSource = sourceBetween(
    'function activeToolHint()',
    'function currentZoomPercent()',
  );

  assert.match(
    activeToolHintSource,
    /documentSelectionStatusLabel\(selectedDocumentNode\)/,
  );

  const mutationSource = sourceBetween(
    'function setComponentVariantPropertyValue(propId, rawValue)',
    'function focusComponentVariantValueInput(propId)',
  );
  assert.match(
    mutationSource,
    /if \(nextNode && nextNode !== selected\) \{[\s\S]*?renderSidebarPanel\(\);[\s\S]*?renderQuickToolbar\(\);/,
  );
});
