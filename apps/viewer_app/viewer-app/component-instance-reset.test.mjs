import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  componentInstanceHasResettableOverrides,
  componentInstanceWithResetOverrides,
} from './component-instance-reset.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');
const fixtureManifest = JSON.parse(fs.readFileSync(
  path.join(
    currentDir,
    '..',
    '..',
    'converter_app',
    'jobs',
    'c31caf952c934ce0b30ef79a06014da0',
    'manifest.json',
  ),
  'utf8',
));

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `missing function ${name}`);
  const next = viewerSource.indexOf('\n    function ', start + 1);
  assert.ok(next > start, `missing function boundary after ${name}`);
  return viewerSource.slice(start, next);
}

test('iOS Header instance has one component-property and five nested overrides', () => {
  const header = fixtureManifest.nodes.find((node) => node.id === '36:6686');
  const master = fixtureManifest.nodes.find((node) => node.id === header?.symbolId);
  const componentSet = fixtureManifest.nodes.find((node) => node.id === master?.parentId);
  assert.equal(header?.pageId, '1002:6666');
  assert.equal(header?.name, '_Header');
  assert.equal(header?.type, 'INSTANCE');
  assert.equal(header?.symbolId, '5:18');
  assert.equal(header?.componentPropAssignments?.length, 1);
  assert.equal(header?.componentPropAssignments?.[0]?.defId, '1149:16');
  assert.equal(header?.componentPropAssignments?.[0]?.value?.text, 'Human Interface Guidelines: Notifications');
  assert.equal(header?.instanceOverrides?.length, 5);
  assert.equal(
    componentSet?.componentPropDefs?.find((definition) => definition.id === '1149:15')?.defaultValue?.text,
    'Human Interface Guidelines: Color',
  );
  assert.equal(componentInstanceHasResettableOverrides(header), true);
});

test('reset clears authored override carriers without changing instance identity or Variables bindings', () => {
  const source = {
    id: 'instance-1',
    type: 'INSTANCE',
    name: 'Header',
    symbolId: 'master-1',
    x: 40,
    y: 60,
    componentPropAssignments: [{ defId: 'label', value: { type: 'TEXT_DATA', text: 'Override' } }],
    instanceOverrides: [{ path: ['label'], pathKey: 'label', text: 'Override' }],
    variableBindings: [{ field: 'OPACITY', value: { aliasId: 'variable-1' } }],
  };
  const reset = componentInstanceWithResetOverrides(source);

  assert.notEqual(reset, source);
  assert.deepEqual(reset.componentPropAssignments, []);
  assert.deepEqual(reset.instanceOverrides, []);
  assert.equal(reset.id, source.id);
  assert.equal(reset.name, source.name);
  assert.equal(reset.symbolId, source.symbolId);
  assert.equal(reset.x, source.x);
  assert.equal(reset.y, source.y);
  assert.equal(reset.variableBindings, source.variableBindings);
  assert.equal(source.componentPropAssignments.length, 1);
  assert.equal(source.instanceOverrides.length, 1);
});

test('reset is a no-op for clean instances and non-instances', () => {
  const clean = { id: 'instance-1', type: 'INSTANCE', componentPropAssignments: [], instanceOverrides: [] };
  const frame = { id: 'frame-1', type: 'FRAME', componentPropAssignments: [{ defId: 'label' }] };

  assert.equal(componentInstanceHasResettableOverrides(clean), false);
  assert.equal(componentInstanceWithResetOverrides(clean), clean);
  assert.equal(componentInstanceHasResettableOverrides(frame), false);
  assert.equal(componentInstanceWithResetOverrides(frame), frame);
});

test('Inspector Reset instance owns menu enablement, history, persistence, and same-frame refresh', () => {
  const menu = functionSource('layerContextMenuItems');
  const resetMenu = functionSource('resetInstanceContextMenuItems');
  const propertyCommand = functionSource('resetInstanceComponentPropertyCommand');
  const command = functionSource('resetInstanceSelectionCommand');
  const dispatchStart = viewerSource.indexOf("} else if (contextAction === 'reset-component-instance') {");
  const dispatchEnd = viewerSource.indexOf("} else if (contextAction === 'detach-component-instance') {", dispatchStart);
  assert.ok(dispatchStart >= 0 && dispatchEnd > dispatchStart, 'missing reset context-menu dispatch');
  const dispatch = viewerSource.slice(dispatchStart, dispatchEnd);

  assert.match(menu, /componentInstanceHasResettableOverrides\(node\)/);
  assert.match(menu, /action: 'reset-instance-menu'/);
  assert.match(menu, /label: 'Reset'/);
  assert.match(menu, /submenu: true/);
  assert.match(resetMenu, /action: 'reset-component-instance-property'/);
  assert.match(resetMenu, /label: `Reset \$\{property\?\.name \|\| propertyId\}`/);
  assert.match(resetMenu, /action: 'reset-component-instance'/);
  assert.match(resetMenu, /label: 'Reset all changes'/);
  assert.match(propertyCommand, /upsertComponentPropAssignment\(selected, canonicalId, null\)/);
  assert.match(propertyCommand, /historyLabel: `reset \$\{property\?\.name \|\| 'component property'\}`/);
  assert.match(propertyCommand, /renderInspectorForDiscreteLiveMutation\(\)/);
  assert.match(propertyCommand, /renderSidebarPanel\(\)/);
  assert.match(command, /componentInstanceWithResetOverrides/);
  assert.match(command, /commitSelectedNodeMutation/);
  assert.match(command, /kind: 'layout'/);
  assert.match(command, /historyLabel: 'reset instance'/);
  assert.match(command, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(command, /renderInspectorForDiscreteLiveMutation\(\)/);
  assert.match(command, /renderSidebarPanel\(\)/);
  assert.match(dispatch, /setDocumentCommandSelection\(\[id\]/);
  assert.match(dispatch, /resetInstanceSelectionCommand\(\)/);

  const interactive = functionSource('updateSelectedNodeInteractive');
  const commit = functionSource('commitSelectedNodeMutation');
  assert.match(interactive, /pushLocalHistorySnapshot/);
  assert.match(interactive, /syncSelectedNodeFast/);
  assert.match(commit, /persistLocalScene\(\)/);
});
