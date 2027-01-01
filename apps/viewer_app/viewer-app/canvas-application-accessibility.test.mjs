import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createSelectionShortcutUtils } from './selection-shortcut-utils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `${startMarker} must exist`);
  assert.notEqual(end, -1, `${endMarker} must exist`);
  return viewerSource.slice(start, end);
}

test('canvas application target and polite status are created without changing canvas geometry', () => {
  const ensureTargets = sourceBetween(
    'function ensureCanvasApplicationAccessibilityTargets()',
    'function syncCanvasApplicationAccessibilityTarget(options = {})',
  );
  const syncTarget = sourceBetween(
    'function syncCanvasApplicationAccessibilityTarget(options = {})',
    'function focusCanvasApplicationTarget()',
  );

  assert.match(ensureTargets, /target = document\.createElement\('input'\)/);
  assert.match(ensureTargets, /target\.readOnly = true/);
  assert.match(ensureTargets, /target\.tabIndex = -1/);
  assert.match(ensureTargets, /target\.setAttribute\('role', 'application'\)/);
  assert.doesNotMatch(ensureTargets, /aria-hidden/);
  assert.match(ensureTargets, /status\.setAttribute\('role', 'status'\)/);
  assert.match(ensureTargets, /status\.setAttribute\('aria-live', 'polite'\)/);
  assert.match(ensureTargets, /status\.setAttribute\('aria-atomic', 'true'\)/);
  assert.doesNotMatch(ensureTargets, /state\.viewport\.(?:scale|panX|panY)\s*=/);

  assert.match(syncTarget, /selectionController\.snapshot\(\)\.targetKind/);
  assert.match(syncTarget, /selectionTargetKind === 'doc' \|\| selectionTargetKind === 'local'/);
  assert.match(
    syncTarget,
    /selectedMixedSceneEntries\([\s\S]*buildLayerTreeForPage\(currentPage\(\)\)[\s\S]*\{ allowNonMovable: true \}/,
  );
  assert.match(syncTarget, /canvasSelectionAccessibilitySemantics\(\{/);
  assert.match(syncTarget, /preserveApplicationLabel === true/);
  assert.match(syncTarget, /if \(!preserveApplicationLabel\)/);
  assert.match(syncTarget, /target\.setAttribute\('aria-label', semantics\.applicationLabel\)/);
  assert.match(syncTarget, /status\.textContent = semantics\.statusMessage/);
});

test('canvas pointer focus, selection commits, and zoom transforms publish accessibility state', () => {
  const selectionCommit = sourceBetween(
    'const selectionController = createSelectionController(state, {',
    'const performanceAuditBeaconEnabled',
  );
  const sceneTransform = sourceBetween(
    'function updateSceneTransform(options = {})',
    'function inspectorPipelineAuditSnapshot()',
  );
  const viewportPointer = sourceBetween(
    "el.viewport.addEventListener('pointerdown', (event) => {",
    "el.viewport.addEventListener('pointermove', (event) => {",
  );
  const bootstrap = sourceBetween(
    'state.persistenceKey = buildPersistenceKey();',
    'initialRenderCompleted = true;',
  );
  const initialFrame = sourceBetween(
    'async function renderInitialBootstrapFrame(canvasOptions = {})',
    'function ',
  );
  const canvasRender = sourceBetween(
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );

  assert.match(selectionCommit, /syncCanvasApplicationAccessibilityTarget\(\{ announce: true \}\)/);
  assert.match(
    sceneTransform,
    /if \(!state\.pageSwitchSettling\) \{\s*syncZoomPresentation\(\);\s*\}\s*(?:const accessibilityStart = [^;]+;\s*)?syncCanvasApplicationAccessibilityTarget\(\{ announce: true \}\)/,
  );
  assert.match(
    viewportPointer,
    /el\.viewport\.addEventListener\('click',[\s\S]*event\.button !== 0[\s\S]*focusCanvasApplicationTarget\(\)/,
  );
  assert.match(viewportPointer, /\[role="textbox"\]/);
  assert.match(viewportPointer, /\.canvas-scrollbar/);
  assert.match(bootstrap, /await renderInitialBootstrapFrame\(\{/);
  assert.match(initialFrame, /renderSidebarPanel\(\);[\s\S]*renderCanvas\(true, canvasOptions\)/);
  assert.match(
    canvasRender,
    /if \(initialRenderCompleted !== true\) \{\s*syncCanvasApplicationAccessibilityTarget\(\{ announce: false \}\)/,
    'the first canvas render publishes restored accessibility after the Layers tree exists',
  );
  assert.doesNotMatch(bootstrap, /syncCanvasApplicationAccessibilityTarget\(/);
  assert.match(
    bootstrap,
    /const viewportCameraRestored = \(\s*localHistoryReloadSelectionApplied\s*\|\| restoreViewportCamera\(\)\s*\)/,
  );
});

test('the role=application focus target remains eligible for editor shortcuts', () => {
  const utils = createSelectionShortcutUtils({
    state: {},
    buildLayerTreeForPage: () => ({ byId: new Map(), childrenById: new Map() }),
    currentPage: () => null,
    selectedDocumentNodeIds: () => [],
    nodeById: new Map(),
    localObjectForId: () => null,
    localObjectEffectivelyLocked: () => false,
  });
  const focusTarget = {
    tagName: 'INPUT',
    getAttribute(name) {
      return name === 'role' ? 'application' : null;
    },
  };

  assert.equal(utils.viewerShortcutEditableTarget(focusTarget), false);
  assert.equal(utils.viewerShortcutCanvasApplicationTarget(focusTarget), true);
});

test('Tab sibling traversal is owned by the canvas application target', () => {
  const shortcutSource = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const handlerSource = sourceBetween(
    'function handleEditorShortcutKeydown(event)',
    'let viewportZoomModifierActive = false;',
  );

  assert.match(
    shortcutSource,
    /event\.key === 'Tab' && viewerShortcutCanvasApplicationTarget\(event\.target\)[\s\S]*return 'selection\.select-next-sibling'/,
  );
  assert.match(
    shortcutSource,
    /event\.key === 'Tab' && viewerShortcutCanvasApplicationTarget\(event\.target\)[\s\S]*return 'selection\.select-previous-sibling'/,
  );
  assert.match(handlerSource, /if \(!commandId\) \{\s*return;\s*\}/);
  assert.match(
    handlerSource,
    /const handled = runEditorShortcutCommand\(commandId, event\);\s*if \(!handled\) \{\s*return;\s*\}\s*event\.preventDefault\(\);/,
    'native Tab must remain unprevented when the canvas application owner rejects it',
  );
});
