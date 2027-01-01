import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createInstalledAppearanceHarness } from './inspector-appearance-native-test-support.mjs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

import {
  variableModeEntriesWithOverride,
  variableModeOverrideRequiresAutoLayoutReflow,
} from './variable-mode-override.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('setting a mode replaces only the selected collection override', () => {
  assert.deepEqual(variableModeEntriesWithOverride([
    { setId: 'theme', modeId: 'dark' },
    { setId: 'density', modeId: 'compact' },
  ], 'theme', 'light'), [
    { setId: 'density', modeId: 'compact' },
    { setId: 'theme', modeId: 'light' },
  ]);
});

test('inherit clears only the selected collection override', () => {
  assert.deepEqual(variableModeEntriesWithOverride([
    { setId: 'theme', modeId: 'light' },
    { setId: 'density', modeId: 'compact' },
  ], 'theme', 'INHERIT'), [
    { setId: 'density', modeId: 'compact' },
  ]);
});

test('only Number bindings that can change Auto Layout request a branch reflow', () => {
  assert.equal(variableModeOverrideRequiresAutoLayoutReflow({
    variableBindings: [
      { field: 'STACK_PADDING_LEFT', value: { aliasId: 'screen-padding' } },
      { field: 'WIDTH', value: { aliasId: 'screen-width' } },
    ],
  }), true);
  assert.equal(variableModeOverrideRequiresAutoLayoutReflow({
    variableBindings: [
      { field: 'COLOR', value: { aliasId: 'surface-color' } },
      { field: 'TEXT_DATA', value: { aliasId: 'label' } },
    ],
  }), false);
});

test('installed variable mode uses authoritative mode plans, one complete history and resolved preview ownership', () => {
  const h = createInstalledAppearanceHarness({ bound: true });
  const before = structuredClone(h.documents.get('shape'));
  assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'theme', modeId: 'dark' }), true);
  const stored = h.documents.get('shape');
  assert.deepEqual(stored, { ...before, variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] });
  assert.equal(h.env.readInspectorAppearanceSelection().node.opacity, 0.75);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, before);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, stored);
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
  const visualPlan = h.env.inspectorAppearanceCommands.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'light' }, { nodes: [stored] });
  assert.equal(visualPlan.options.reflowAutoLayout, false);
  const geometry = { ...stored, variableBindings: [{ field: 'WIDTH', value: { aliasId: 'screen-width' } }] };
  const geometryPlan = h.env.inspectorAppearanceCommands.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'light' }, { nodes: [geometry] });
  assert.equal(geometryPlan.options.reflowAutoLayout, true);
  assert.equal(geometryPlan.options.reflowAutoLayoutAncestors, false);
  assert.equal(geometryPlan.options.directAutoLayoutReflow, true);
  assert.equal(geometryPlan.options.kind, 'variable-mode');
  assert.equal(geometryPlan.options.historyDomain, 'inspector-appearance');

  // Retained renderer/realtime ownership remains asserted against active source.
  const previewNode = sourceBetween('function renderInteractiveInspectorPreviewNode(sceneBounds)', 'function unionRenderRects(');
  const nodeSync = viewerFunctionSource(viewerSource, 'syncNodeRecord');
  assert.match(previewNode, /kind === 'variable-mode'[\s\S]*resolveNodeVariablePaints\(selectedSource\)/);
  assert.match(previewNode, /sceneNodeBelongsToPreviewBranch\(sceneNode, branchSet\)/);
  assert.match(nodeSync, /mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/);
});
