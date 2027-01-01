import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { toolbarHarness, nativeFunction } from './quick-toolbar-test-support.mjs';

import { quickToolbarSelectionCapabilities } from './quick-toolbar-selection-capabilities.js';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function capabilityEntry(owner, record, options = {}) {
  return {
    owner,
    layerVirtual: options.layerVirtual === true,
    locked: options.locked ?? record.locked === true,
    visible: options.visible ?? record.visible !== false,
    movable: options.movable !== false,
    positionIndependent: options.positionIndependent !== false,
  };
}

test('iOS fixture locks unlocked, locked, and hidden selection records', () => {
  const records = ['74:2920', '403:6367', '41:3010'].map((id) => (
    iosManifest.nodes.find((node) => node.id === id)
  ));
  assert.deepEqual(
    records.map((node) => [
      node?.id,
      node?.name,
      node?.type,
      node?.pageId,
      node?.locked === true,
      node?.visible !== false,
    ]),
    [
      ['74:2920', 'Apple Pay', 'FRAME', '1002:6666', false, true],
      ['403:6367', 'Blur', 'ROUNDED_RECTANGLE', '1002:6666', true, true],
      ['41:3010', 'Notification', 'INSTANCE', '1002:6666', false, false],
    ],
  );
});

test('quick-toolbar capabilities distinguish document, local, locked, hidden, and mixed roots', () => {
  const documentNode = iosManifest.nodes.find((node) => node.id === '74:2920');
  const lockedNode = iosManifest.nodes.find((node) => node.id === '403:6367');
  const hiddenNode = iosManifest.nodes.find((node) => node.id === '41:3010');
  const localMirror = {
    id: 'local-ios-apple-pay-note',
    pageId: documentNode.pageId,
    visible: true,
    locked: false,
  };

  assert.deepEqual(
    quickToolbarSelectionCapabilities([capabilityEntry('document', documentNode)]),
    {
      hasSelection: true,
      toggleVisibility: true,
      toggleLock: true,
      flip: true,
      rotate: true,
      align: true,
      distribute: false,
    },
  );
  assert.deepEqual(
    quickToolbarSelectionCapabilities([capabilityEntry('document', lockedNode)]),
    {
      hasSelection: true,
      toggleVisibility: true,
      toggleLock: true,
      flip: false,
      rotate: false,
      align: false,
      distribute: false,
    },
  );
  assert.equal(
    quickToolbarSelectionCapabilities([capabilityEntry('document', hiddenNode)]).flip,
    false,
  );
  assert.deepEqual(
    quickToolbarSelectionCapabilities([capabilityEntry('local', localMirror)]),
    {
      hasSelection: true,
      toggleVisibility: true,
      toggleLock: true,
      flip: false,
      rotate: false,
      align: false,
      distribute: false,
    },
  );

  const mixed = [
    capabilityEntry('document', documentNode),
    capabilityEntry('local', localMirror),
  ];
  assert.equal(quickToolbarSelectionCapabilities(mixed).align, true);
  assert.equal(quickToolbarSelectionCapabilities(mixed).flip, false);
  assert.equal(quickToolbarSelectionCapabilities(mixed).toggleVisibility, true);
  assert.equal(quickToolbarSelectionCapabilities([...mixed, capabilityEntry('local', {
    ...localMirror,
    id: 'local-ios-apple-pay-note-2',
  })]).distribute, true);
});

test('toolbar state consumes mixed selection ownership and blocks disabled dispatch', async () => {
  const capabilitySource = nativeFunction('getQuickActionsCapabilities');

  assert.match(capabilitySource, /selectedInspectorSelectionModel\(\)/);
  assert.match(capabilitySource, /quickToolbarSelectionCapabilities\(/);
  assert.match(capabilitySource, /localObjectEffectivelyVisible\(entry\.record, localLookup\)/);
  assert.match(capabilitySource, /nodeEffectivelyVisible\(entry\.record\)/);
  assert.match(capabilitySource, /'selection\.flip-horizontal': selectionCapabilities\.flip/);
  assert.match(capabilitySource, /'selection\.toggle-visibility': selectionCapabilities\.toggleVisibility/);
  const h = toolbarHarness({ actions: { 'selection.flip-horizontal': false } });
  h.setToolbarMenuOpen('actions');
  assert.equal(await h.state().dispatch({ kind: 'action', id: 'selection.flip-horizontal', modifiers: {} }), false);
  assert.deepEqual(h.calls, []);
  h.update({ actions: { 'selection.flip-horizontal': true } });
  assert.equal(await h.state().dispatch({ kind: 'action', id: 'selection.flip-horizontal', modifiers: {} }), true);
  assert.equal(h.calls.length, 1);
});

test('selection commands retain their existing atomic owners and toolbar cancellation boundaries', () => {
  const alignSource = sourceBetween(
    'function alignSelectionNodes(',
    'function transformDocumentInspectorSelectionAroundSharedCenter(',
  );
  const distributeSource = sourceBetween(
    'function distributeSelectedNodes(',
    'function autoLayoutAlignmentFromCell(',
  );
  const pageSwitchSource = sourceBetween(
    'function switchToPage(pageId, options = {})',
    'function createPageCommand(options = {})',
  );
  const toolSource = sourceBetween(
    'function setActiveTool(',
    'function setActiveToolbarGroupItem(',
  );

  assert.match(alignSource, /commitDiscreteInspectorSelectionTranslations\(/);
  assert.match(distributeSource, /commitDiscreteInspectorSelectionTranslations\(/);
  assert.doesNotMatch(alignSource, /renderQuickToolbar\(/);
  assert.doesNotMatch(distributeSource, /renderQuickToolbar\(/);
  assert.match(pageSwitchSource, /closeQuickActionsPanel\(\)[\s\S]*state\.pageId = page\.id/);
  assert.match(
    toolSource,
    /if \(options\.keepToolbarMenu !== true\) \{[\s\S]*toolbarUi\.openMenu\(options\.openMenu === true[\s\S]*: '', \{ toggle: false \}\)/,
  );
});
