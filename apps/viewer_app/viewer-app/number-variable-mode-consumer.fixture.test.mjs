import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';
import {
  variableModeEntriesWithOverride,
  variableModeOverrideRequiresAutoLayoutReflow,
} from './variable-mode-override.js';

const fixture = JSON.parse(await readFile(
  new URL('./number-variable-mode-consumer.fixture.json', import.meta.url),
  'utf8',
));

function resolveFixtureNode(node) {
  const nodeById = new Map(fixture.nodes.map((entry) => [entry.id, entry]));
  const pageById = new Map(fixture.pages.map((entry) => [entry.id, entry]));
  const resolver = createVariableResolver(fixture);
  const activeModes = resolveActiveVariableModes(node, { nodeById, pageById });
  return {
    activeModes,
    node: resolveVariableBoundNode(node, activeModes, {
      resolveAlias: (variableId, modeMap) => resolver.resolveValue(variableId, modeMap),
    }),
  };
}

function syncDoc(source, target) {
  Y.applyUpdateV2(
    target,
    Y.encodeStateAsUpdateV2(source, Y.encodeStateVector(target)),
    'remote',
  );
}

test('real Screen Size Number bindings preserve the decoded Web baseline', () => {
  const source = fixture.nodes[0];
  assert.equal(fixture.provenance.nodeId, '3232:29657');
  assert.deepEqual(
    source.variableBindings.map((binding) => binding.field),
    ['STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT', 'WIDTH'],
  );
  assert.equal(variableModeOverrideRequiresAutoLayoutReflow(source), true);

  const resolved = resolveFixtureNode(source);
  assert.equal(resolved.activeModes.get('3201:19275'), '3229:10');
  assert.equal(resolved.node.width, 1440);
  assert.equal(resolved.node.paddingLeft, 120);
  assert.equal(resolved.node.paddingRight, 120);
});

test('Mobile mode resolves direct spacing and the aliased width before persistence', () => {
  const source = fixture.nodes[0];
  const mobile = {
    ...source,
    variableModeBySet: variableModeEntriesWithOverride(
      source.variableModeBySet,
      '3201:19275',
      '3201:7',
    ),
  };
  const resolved = resolveFixtureNode(mobile);
  assert.equal(resolved.activeModes.get('3201:19275'), '3201:7');
  assert.equal(resolved.node.width, 375);
  assert.equal(resolved.node.paddingLeft, 20);
  assert.equal(resolved.node.paddingRight, 20);
  assert.equal(
    resolved.node.variableBindings.find((binding) => binding.field === 'WIDTH')?.value?.aliasId,
    '3201:19276',
  );
});

test('resolved Number consumer survives a JSON reload without losing mode or aliases', () => {
  const source = fixture.nodes[0];
  const mobile = {
    ...source,
    variableModeBySet: variableModeEntriesWithOverride(
      source.variableModeBySet,
      '3201:19275',
      '3201:7',
    ),
  };
  const beforeReload = resolveFixtureNode(mobile).node;
  const afterReload = resolveFixtureNode(JSON.parse(JSON.stringify(beforeReload))).node;

  assert.deepEqual(afterReload.variableModeBySet, [{
    setId: '3201:19275',
    modeId: '3201:7',
  }]);
  assert.equal(afterReload.width, 375);
  assert.equal(afterReload.paddingLeft, 20);
  assert.equal(afterReload.paddingRight, 20);
  assert.deepEqual(afterReload.variableBindings, source.variableBindings);
});

test('remote Screen Size mode override converges geometry without receiver recovery or history writes', () => {
  const source = fixture.nodes[0];
  const mobileSource = {
    ...source,
    variableModeBySet: variableModeEntriesWithOverride(
      source.variableModeBySet,
      '3201:19275',
      '3201:7',
    ),
  };
  const mobile = resolveFixtureNode(mobileSource).node;
  const author = new Y.Doc();
  const receiver = new Y.Doc();
  const authorNodes = author.getMap('nodes');
  const receiverNodes = receiver.getMap('nodes');
  author.transact(() => {
    writeSharedRecord(authorNodes, source.id, source, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'viewer-node-baseline');
  syncDoc(author, receiver);
  const authorUndo = new Y.UndoManager(authorNodes, {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });

  author.transact(() => {
    writeSharedRecord(authorNodes, mobile.id, mobile, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'viewer-node');
  syncDoc(author, receiver);

  const receiverHistory = { entries: [{ label: 'baseline' }], index: 0 };
  const receiverCamera = { scale: 1.1, panX: -240, panY: 95 };
  const receiverSelection = source.id;
  const receiverRecord = sharedRecordToPlain(receiverNodes.get(source.id));
  const resolved = resolveFixtureNode(receiverRecord);
  assert.deepEqual({
    canvas: [
      resolved.node.width,
      resolved.node.paddingLeft,
      resolved.node.paddingRight,
    ],
    inspectorMode: resolved.activeModes.get('3201:19275'),
    inspectorGeometry: [
      resolved.node.width,
      resolved.node.paddingLeft,
      resolved.node.paddingRight,
    ],
    layers: [resolved.node.id, resolved.node.name],
    selection: receiverSelection,
    camera: receiverCamera,
    url: `#page=${resolved.node.pageId}&selection=${receiverSelection}`,
    status: canvasSelectionAccessibilitySemantics({
      targetKind: 'doc',
      selectionEntries: [{ owner: 'document', sourceId: receiverSelection }],
      zoomPercent: 110,
    }).statusMessage,
    history: receiverHistory,
    persistenceWrites: 0,
    outboxWrites: 0,
  }, {
    canvas: [375, 20, 20],
    inspectorMode: '3201:7',
    inspectorGeometry: [375, 20, 20],
    layers: ['3232:29657', 'Menu/ Nav Top'],
    selection: '3232:29657',
    camera: { scale: 1.1, panX: -240, panY: 95 },
    url: '#page=0:2&selection=3232:29657',
    status: '1 item selected. Zoom 110%.',
    history: { entries: [{ label: 'baseline' }], index: 0 },
    persistenceWrites: 0,
    outboxWrites: 0,
  });

  assert.ok(authorUndo.undo());
  syncDoc(author, receiver);
  assert.equal(
    resolveFixtureNode(sharedRecordToPlain(receiverNodes.get(source.id))).node.width,
    1440,
  );
  assert.ok(authorUndo.redo());
  syncDoc(author, receiver);
  assert.equal(
    resolveFixtureNode(sharedRecordToPlain(receiverNodes.get(source.id))).node.width,
    375,
  );

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(receiver), 'remote');
  const staleLocalRecord = structuredClone(source);
  const authoritative = sharedRecordToPlain(reload.getMap('nodes').get(source.id));
  assert.equal(staleLocalRecord.width, 1440);
  assert.equal(resolveFixtureNode(authoritative).node.width, 375);
  assert.deepEqual(receiverHistory, { entries: [{ label: 'baseline' }], index: 0 });

  authorUndo.destroy();
  author.destroy();
  receiver.destroy();
  reload.destroy();
});
