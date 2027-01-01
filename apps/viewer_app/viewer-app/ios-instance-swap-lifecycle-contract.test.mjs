import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  instanceSwapRovingIndex,
  instanceSwapSearchMatches,
} from './instance-swap-keyboard-utils.js';
import { materializedNestedSwapUsesDestinationRootVisuals } from '../core/component-properties.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');
const fixtureManifest = JSON.parse(fs.readFileSync(
  path.join(
    currentDir,
    '..',
    '..',
    'converter_app',
    'jobs',
    'f5c80a10fdcd499e89d2ffc532415f60',
    'manifest.json',
  ),
  'utf8',
));

function sourceBetween(startToken, endToken, source = viewerSource) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing start token: ${startToken}`);
  assert.ok(end > start, `missing end token: ${endToken}`);
  return source.slice(start, end);
}

test('instance swap navigation wraps and resolves list boundaries', () => {
  assert.equal(instanceSwapRovingIndex({ count: 2, currentIndex: -1, key: 'ArrowDown' }), 0);
  assert.equal(instanceSwapRovingIndex({ count: 2, currentIndex: -1, key: 'ArrowUp' }), 1);
  assert.equal(instanceSwapRovingIndex({ count: 2, currentIndex: 0, key: 'ArrowUp' }), 1);
  assert.equal(instanceSwapRovingIndex({ count: 2, currentIndex: 1, key: 'ArrowDown' }), 0);
  assert.equal(instanceSwapRovingIndex({ count: 2, currentIndex: 1, key: 'Home' }), 0);
  assert.equal(instanceSwapRovingIndex({ count: 2, currentIndex: 0, key: 'End' }), 1);
  assert.equal(instanceSwapRovingIndex({ count: 0, currentIndex: 0, key: 'End' }), -1);
});

test('instance swap search is trimmed, case-insensitive, and substring based', () => {
  assert.equal(instanceSwapSearchMatches('Dark Mode=True', '  MODE=TR  '), true);
  assert.equal(instanceSwapSearchMatches('Dark Mode=False', 'true'), false);
  assert.equal(instanceSwapSearchMatches('Dark Mode=False', ''), true);
});

test('iOS Messages instance locks swap, variant, property, and materialization evidence', () => {
  const instance = fixtureManifest.nodes.find((node) => node.id === '1136:11818');
  const variant = fixtureManifest.nodes.find((node) => node.id === '1136:7952');
  const componentSet = fixtureManifest.nodes.find((node) => node.id === '1136:7965');
  const siblingVariants = fixtureManifest.nodes
    .filter((node) => node.parentId === componentSet.id && node.type === 'SYMBOL')
    .map((node) => node.id)
    .sort();

  assert.equal(instance?.name, '_Messages-sendField');
  assert.equal(instance?.type, 'INSTANCE');
  assert.equal(instance?.pageId, '1002:6666');
  assert.equal(instance?.parentId, '1136:11814');
  assert.equal(instance?.symbolId, variant.id);
  assert.deepEqual(siblingVariants, ['1136:7872', '1136:7952']);
  assert.deepEqual(variant.variantProps, [{
    defId: '2795508443:3703175398',
    value: 'True',
  }]);
  assert.equal(
    componentSet.componentPropDefs.find((definition) => definition.id === '1137:0')?.type,
    'INSTANCE_SWAP',
  );
  assert.equal(
    instance.componentPropAssignments.find((assignment) => assignment.defId === '1136:5')?.value?.text,
    'That works great for me. See you then!',
  );
  assert.equal(
    instance.instanceOverrides.find((override) => override.pathKey === '1136:7950')?.overriddenSymbolId,
    '1136:7854',
  );
  assert.ok(
    instance.instanceDerived.some((entry) => entry.pathKey === '1136:7950/1136:7855'),
    'the selected instance should contain the nested swap-derived vector materialization',
  );

  const derivedText = instance.instanceDerived.find((entry) => entry.pathKey === '1136:7948');
  const sourceText = fixtureManifest.nodes.find((node) => node.id === '1136:7948');
  assert.equal(derivedText.width, 262.51);
  assert.equal(derivedText.height, 44);
  assert.equal(sourceText.localWidth, 201);
  assert.equal(sourceText.localHeight, 22);

  const nestedSource = fixtureManifest.nodes.find((node) => node.id === '1136:7950');
  const nestedOverride = instance.instanceOverrides.find((override) => override.pathKey === nestedSource.id);
  assert.equal(
    materializedNestedSwapUsesDestinationRootVisuals({
      ...nestedSource,
      sourceNodeId: nestedSource.id,
      originInstanceId: instance.id,
      symbolId: nestedOverride.overriddenSymbolId,
      fills: [],
    }, nestedSource),
    true,
    'the empty virtual Dictation shell must not erase the swapped iMessage root fill',
  );
});

test('materialized iOS nested swaps do not reapply the source root visual shell', () => {
  const applyRootVisualsSource = sourceBetween(
    'function applyRootInstanceVisualFields(',
    'function applyInstanceAncestorOpacity(',
  );

  assert.match(
    applyRootVisualsSource,
    /materializedNestedSwapUsesDestinationRootVisuals\(targetNode, materializedSourceInstance\)/,
  );
  assert.ok(
    applyRootVisualsSource.indexOf('materializedNestedSwapUsesDestinationRootVisuals')
      < applyRootVisualsSource.indexOf("hasOwnProperty.call(targetNode, 'fills')"),
    'the nested-swap guard must run before source paint arrays are rehydrated',
  );
});

test('affine-derived iOS text and carriers adopt their final decoded local box', () => {
  const applyEntriesSource = sourceBetween(
    'function applyInstanceEntries(',
    'function materializeSymbolTree(',
  );

  assert.match(
    applyEntriesSource,
    /materializedPlacementMatrix\s*&& !hasDerivedVectorPaths\s*&& !hasDerivedStrokeVectorPaths/,
  );
  assert.match(
    applyEntriesSource,
    /typeof widthValue === 'number'\) \{\s*clone\.localWidth = clone\.width;/,
  );
  assert.match(
    applyEntriesSource,
    /typeof heightValue === 'number'\) \{\s*clone\.localHeight = clone\.height;/,
  );
});

test('swap chooser exposes a search combobox and selected listbox options', () => {
  const markupSource = sourceBetween(
    'function designInstanceSwapDialogMarkup(',
    'function designVectorPathSectionMarkup(',
  );

  assert.match(markupSource, /role="combobox"/);
  assert.match(markupSource, /aria-autocomplete="list"/);
  assert.match(markupSource, /aria-controls="design-instance-swap-options"/);
  assert.match(markupSource, /aria-activedescendant/);
  assert.match(markupSource, /role="listbox"/);
  assert.match(markupSource, /role="option"/);
  assert.match(markupSource, /aria-selected=/);
  assert.match(markupSource, /tabindex=/);
  assert.match(markupSource, /data-design-instance-swap-results/);
});

test('swap chooser owns arrows, option activation, Escape, and trigger focus restoration', () => {
  const keydownSource = sourceBetween(
    "const instanceSwapDialog = event.target.closest('[data-design-menu-popover=\"instance-swap\"]');",
    "const convertToSlotDialog = event.target.closest('[data-design-menu-popover=\"convert-to-slot\"]');",
  );
  const focusSource = sourceBetween(
    'function restoreInstanceSwapTriggerFocus()',
    'function closeInstanceSwapDialog(',
  );

  assert.match(keydownSource, /\['ArrowDown', 'ArrowUp'\]/);
  assert.match(keydownSource, /\['ArrowDown', 'ArrowUp', 'Home', 'End'\]/);
  assert.match(keydownSource, /instanceSwapRovingIndex\(\{/);
  assert.match(keydownSource, /setInstanceSwapActiveOption\(/);
  assert.match(keydownSource, /event\.key === 'Enter'/);
  assert.match(keydownSource, /event\.key === ' '/);
  assert.match(keydownSource, /activeOption\.click/);
  assert.match(keydownSource, /event\.key === 'Escape'/);
  assert.match(keydownSource, /closeInstanceSwapDialog\(\)/);
  assert.match(focusSource, /data-design-menu-trigger="instance-swap"/);
  assert.match(focusSource, /preventScroll: true/);
});

test('swap search preserves its active result when visible and reports filtered count', () => {
  const inputSource = sourceBetween(
    "const instanceSwapSearch = event.target.closest('[data-design-instance-swap-search]');",
    "const slotPreferredSearch = event.target.closest('[data-design-slot-preferred-search]');",
  );

  assert.match(inputSource, /instanceSwapSearchMatches\(/);
  assert.match(inputSource, /previousActiveId/);
  assert.match(inputSource, /aria-selected/);
  assert.match(inputSource, /setInstanceSwapActiveOption\(/);
  assert.match(inputSource, /data-design-instance-swap-results/);
  assert.match(inputSource, /visibleOptions\.length/);
});

test('inspector swap command preserves model identity and all mutation lifecycle owners', () => {
  const commandSource = sourceBetween(
    'function commitInspectorInstanceSwap(',
    'function designInstanceSwapDialogMarkup(',
  );
  const updateSource = sourceBetween(
    'function updateNodeById(',
    'function updateSelectedNode(',
  );
  const refreshSource = sourceBetween(
    'function refreshAfterNodeMutation(',
    'function updateNodeById(',
  );
  const recordSource = sourceBetween(
    'function syncNodeRecord(',
    'function applyMixedAutoLayoutEntries(',
  );

  assert.match(commandSource, /symbolId: nextSymbolId/);
  assert.match(commandSource, /historyLabel: 'swap instance'/);
  assert.match(commandSource, /rebuildComponents: true/);
  assert.match(commandSource, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(commandSource, /persistLocalScene\(\)/);
  assert.match(updateSource, /pushLocalHistorySnapshot/);
  assert.match(updateSource, /applyMixedAutoLayoutEntries/);
  assert.match(updateSource, /refreshAfterNodeMutation/);
  assert.match(refreshSource, /renderSidebarPanel\(\)/);
  assert.match(refreshSource, /renderCanvas\(false/);
  assert.match(recordSource, /instancesByMasterId\.set\(previousNode\.symbolId/);
  assert.match(recordSource, /instancesByMasterId\.set\(nextNode\.symbolId/);
  assert.match(recordSource, /mirrorNodeMutationToRealtime/);
});

test('swap records re-enter through history, reload, and realtime whole-record ingress', () => {
  const historyRestoreSource = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(',
    'function restoreLocalHistorySnapshot(',
  );
  const reloadSource = sourceBetween(
    'function applyPersistedDocumentState(',
    'function applyPersistedPageState(',
  );
  const realtimeSource = sourceBetween(
    'function applyRealtimeNodeEntry(',
    'function handleRealtimeMutationsAcknowledged(',
  );

  assert.match(historyRestoreSource, /syncNodeBranchRecordsFast/);
  assert.match(historyRestoreSource, /persistLocalScene\(\)/);
  assert.match(historyRestoreSource, /renderInspector\(\)/);
  assert.match(historyRestoreSource, /renderCanvas\(false/);
  assert.match(reloadSource, /updatedNodes\.get\(node\.id\)/);
  assert.match(reloadSource, /rebuildNodeCollections\(\)/);
  assert.match(reloadSource, /buildComponentBrowserEntries\(\)/);
  assert.match(realtimeSource, /sharedRecordToPlain/);
  assert.match(realtimeSource, /applyNodeStyleRefs\(clone\)/);
  assert.match(realtimeSource, /syncNodeRecord\(nextNode\.id, nextNode\)/);
});
