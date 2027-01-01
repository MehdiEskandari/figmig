import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource, viewerFactoryPortSource } from './viewer-function-test-support.mjs';
const definitionSource = await readFile(new URL('./native-variable-definition-editor.js', import.meta.url), 'utf8');
import * as Y from 'yjs';

import {
  mergePersistedLocalVariableDefinitionState,
  normalizeVariableDefinitionState,
  setVariableModeValueDefinition,
  variableDefinitionPersistenceState,
  variableDefinitionStateSignature,
} from '../data/variable-lifecycle.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/5e42cb9aee234f6b92844c7c31305ef3/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

const collectionIds = new Set(['4903:4951', '3148:30']);
const variableIds = new Set(['4921:11263', '4921:10828', '4921:10768']);
const baselineState = normalizeVariableDefinitionState({
  collections: manifest.variableCollections.filter((entry) => collectionIds.has(String(entry.id))),
  variables: manifest.variables.filter((entry) => variableIds.has(String(entry.id))),
});
const consumer = manifest.nodes.find((node) => node.id === '4921:11380');
const darkModeMap = new Map([
  ['4903:4951', '4921:9'],
  ['3148:30', '3148:0'],
]);

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function resolvedConsumerFor(state) {
  const resolver = createVariableResolver({
    variableCollections: state.collections,
    variables: state.variables,
  });
  return {
    ...consumer,
    fills: consumer.fills.map((paint) => ({
      ...paint,
      color: paint.colorVariableId
        ? resolver.resolveColor(paint.colorVariableId, darkModeMap)
        : paint.color,
    })),
  };
}

function retargetDark(state, targetId) {
  return setVariableModeValueDefinition(
    state,
    '4921:11263',
    '4921:9',
    { type: 'VARIABLE_ALIAS', id: targetId },
  );
}

function writeDefinition(map, id, record) {
  return writeSharedRecord(map, id, record, {
    createMap: () => new Y.Map(),
  });
}

function applyDefinitionMap(records, map) {
  const nextById = new Map(records.map((record) => [String(record.id), structuredClone(record)]));
  map.forEach((value, key) => {
    const id = String(key || '');
    if (!id) return;
    if (value == null) {
      nextById.delete(id);
      return;
    }
    nextById.set(id, { ...sharedRecordToPlain(value), id });
  });
  return Array.from(nextById.values());
}

function stateFromRealtime(current, doc) {
  return normalizeVariableDefinitionState({
    collections: applyDefinitionMap(current.collections, doc.getMap('variable-collections')),
    variables: applyDefinitionMap(current.variables, doc.getMap('variables')),
  });
}

function syncDoc(source, target) {
  Y.applyUpdateV2(
    target,
    Y.encodeStateAsUpdateV2(source, Y.encodeStateVector(target)),
    'remote',
  );
}

test('real Semantic Dark consumer locks the decoded cross-collection alias topology', () => {
  const semantic = baselineState.collections.find((entry) => entry.id === '4903:4951');
  const primitive = baselineState.collections.find((entry) => entry.id === '3148:30');
  const root = baselineState.variables.find((entry) => entry.id === '4921:11263');

  assert.equal(manifest.sourceFile, "Figma's Variables Design System_Preview (Community).fig");
  assert.deepEqual(
    semantic.modes.map((mode) => [mode.id, mode.name]),
    [['4903:6', 'Light'], ['4921:9', 'Dark']],
  );
  assert.deepEqual(
    primitive.modes.map((mode) => [mode.id, mode.name]),
    [['3148:0', 'Value']],
  );
  assert.deepEqual(
    root.values.map((entry) => [entry.modeId, entry.value.aliasId]),
    [['4903:6', '4921:10828'], ['4921:9', '4921:10768']],
  );
  assert.equal(consumer.pageId, '4917:8493');
  assert.equal(consumer.name, 'NumericKeyboard');
  assert.deepEqual(consumer.variableModeBySet, [{ setId: '4903:4951', modeId: '4921:9' }]);
  assert.equal(consumer.fills[0].colorVariableId, root.id);
  assert.equal(resolvedConsumerFor(baselineState).fills[0].color, 'rgba(73, 72, 75, 1)');
});

test('editing only the Dark alias updates paint while preserving Inspector binding and Layers identity', () => {
  const beforeSignature = JSON.stringify(consumer);
  const edited = retargetDark(baselineState, '4921:10828');
  const resolved = resolvedConsumerFor(edited.state);
  const root = edited.state.variables.find((entry) => entry.id === '4921:11263');

  assert.equal(edited.reason, '');
  assert.equal(resolved.fills[0].color, 'rgba(209, 211, 217, 1)');
  assert.equal(resolved.fills[0].colorVariableId, '4921:11263');
  assert.deepEqual(
    root.values.map((entry) => [entry.modeId, entry.value.aliasId]),
    [['4903:6', '4921:10828'], ['4921:9', '4921:10828']],
    'the Light sibling mode must remain untouched',
  );
  assert.deepEqual(
    {
      id: resolved.id,
      name: resolved.name,
      pageId: resolved.pageId,
      x: resolved.x,
      y: resolved.y,
      width: resolved.width,
      height: resolved.height,
    },
    {
      id: consumer.id,
      name: consumer.name,
      pageId: consumer.pageId,
      x: consumer.x,
      y: consumer.y,
      width: consumer.width,
      height: consumer.height,
    },
    'the Layers identity and geometry are stable for a paint-only definition edit',
  );
  assert.equal(JSON.stringify(consumer), beforeSignature, 'the imported consumer record is immutable');
});

test('undo, redo, reload, peer ingress, and exact reset converge without a residual override', () => {
  const edited = retargetDark(baselineState, '4921:10828');
  const undo = structuredClone(baselineState);
  const redo = structuredClone(edited.state);
  const persisted = variableDefinitionPersistenceState(baselineState, redo);
  const reload = mergePersistedLocalVariableDefinitionState(
    baselineState,
    JSON.parse(JSON.stringify(persisted)),
  );
  const peer = normalizeVariableDefinitionState(JSON.parse(JSON.stringify(redo)));

  assert.equal(resolvedConsumerFor(undo).fills[0].color, 'rgba(73, 72, 75, 1)');
  assert.equal(resolvedConsumerFor(redo).fills[0].color, 'rgba(209, 211, 217, 1)');
  assert.equal(resolvedConsumerFor(reload).fills[0].color, 'rgba(209, 211, 217, 1)');
  assert.equal(resolvedConsumerFor(peer).fills[0].color, 'rgba(209, 211, 217, 1)');
  assert.deepEqual(persisted.variableOverrides.map((entry) => entry.id), ['4921:11263']);

  const reset = retargetDark(reload, '4921:10768');
  assert.equal(resolvedConsumerFor(reset.state).fills[0].color, 'rgba(73, 72, 75, 1)');
  assert.equal(
    variableDefinitionStateSignature(reset.state),
    variableDefinitionStateSignature(baselineState),
  );
  assert.deepEqual(
    variableDefinitionPersistenceState(baselineState, reset.state).variableOverrides,
    [],
  );
});

test('two-peer alias ingress updates the selected consumer without receiver recovery pollution', () => {
  const author = new Y.Doc();
  const receiver = new Y.Doc();
  const authorCollections = author.getMap('variable-collections');
  const authorVariables = author.getMap('variables');
  author.transact(() => {
    baselineState.collections.forEach((record) => writeDefinition(authorCollections, record.id, record));
    baselineState.variables.forEach((record) => writeDefinition(authorVariables, record.id, record));
  }, 'viewer-variables-baseline');
  syncDoc(author, receiver);

  const authorUndo = new Y.UndoManager([authorCollections, authorVariables], {
    trackedOrigins: new Set(['viewer-variables']),
    captureTimeout: 0,
  });
  const edited = retargetDark(baselineState, '4921:10828');
  const editedRoot = edited.state.variables.find((entry) => entry.id === '4921:11263');
  author.transact(() => {
    writeDefinition(authorVariables, editedRoot.id, editedRoot);
  }, 'viewer-variables');
  syncDoc(author, receiver);

  const receiverHistory = { entries: [{ label: 'receiver baseline' }], index: 0 };
  const receiverCamera = { scale: 1.25, panX: 80, panY: -45 };
  const receiverSelection = consumer.id;
  const receiverPersistenceWrites = 0;
  const receiverOutboxWrites = 0;
  let receiverState = stateFromRealtime(baselineState, receiver);
  let resolved = resolvedConsumerFor(receiverState);
  assert.deepEqual({
    canvasColor: resolved.fills[0].color,
    inspectorBinding: resolved.fills[0].colorVariableId,
    layers: [resolved.id, resolved.name],
    selection: receiverSelection,
    camera: receiverCamera,
    url: `#page=${resolved.pageId}&selection=${receiverSelection}`,
    history: receiverHistory,
    persistenceWrites: receiverPersistenceWrites,
    outboxWrites: receiverOutboxWrites,
  }, {
    canvasColor: 'rgba(209, 211, 217, 1)',
    inspectorBinding: '4921:11263',
    layers: ['4921:11380', 'NumericKeyboard'],
    selection: '4921:11380',
    camera: { scale: 1.25, panX: 80, panY: -45 },
    url: '#page=4917:8493&selection=4921:11380',
    history: { entries: [{ label: 'receiver baseline' }], index: 0 },
    persistenceWrites: 0,
    outboxWrites: 0,
  });

  assert.ok(authorUndo.undo());
  syncDoc(author, receiver);
  receiverState = stateFromRealtime(receiverState, receiver);
  assert.equal(resolvedConsumerFor(receiverState).fills[0].color, 'rgba(73, 72, 75, 1)');

  assert.ok(authorUndo.redo());
  syncDoc(author, receiver);
  receiverState = stateFromRealtime(receiverState, receiver);
  assert.equal(resolvedConsumerFor(receiverState).fills[0].color, 'rgba(209, 211, 217, 1)');

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(receiver), 'remote');
  const staleLocalState = structuredClone(baselineState);
  const reloadedState = stateFromRealtime(staleLocalState, reload);
  assert.equal(
    resolvedConsumerFor(reloadedState).fills[0].color,
    'rgba(209, 211, 217, 1)',
    'the authoritative peer definition must replace stale local recovery state',
  );
  assert.deepEqual(receiverHistory, { entries: [{ label: 'receiver baseline' }], index: 0 });

  authorUndo.destroy();
  author.destroy();
  receiver.destroy();
  reload.destroy();
});

test('offline realtime variable recovery invalidates the stale scene before its first Canvas publication', () => {
  const hydrate = sourceBetween(
    'function hydrateOfflineRealtimeSnapshot(rt)',
    'function bindRealtimeMutationMirror()',
  );
  const variableCheckpoint = hydrate.slice(
    hydrate.indexOf('if (rt.variableCollections && rt.variables)'),
    hydrate.indexOf('try { renderSidebar();'),
  );

  assert.match(variableCheckpoint, /applyRealtimeVariableDefinitionSnapshot\(/);
  assert.match(variableCheckpoint, /refresh: false/);
  assert.doesNotMatch(variableCheckpoint, /invalidate: false/);
  assert.match(hydrate, /renderCanvas\(false, \{ preserveCurrentCanvasOnPendingRaster: true \}\)/);
});

test('ready realtime variable recovery republishes when no page snapshot owns the render', () => {
  const bind = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(',
  );

  assert.match(
    bind,
    /realtimeVariableSnapshotChanged = applyRealtimeVariableDefinitionSnapshot\([\s\S]*refresh: false/,
  );
  assert.match(
    bind,
    /renderAfterRealtimePageMutation\(previousPageId\);\s*realtimePageSnapshotRendered = true/,
  );
  assert.match(
    bind,
    /if \(\s*publishRealtimeBootstrap\s*&& realtimeVariableSnapshotChanged\s*&& !realtimePageSnapshotRendered\s*\) \{\s*try \{\s*refreshAfterVariableDefinitionMutation\(\)/,
  );
});

test('manager alias commits share resolver invalidation, synchronous Canvas/Inspector, history, persistence, and realtime owners', () => {
  const commit = viewerFunctionSource(viewerSource, 'commitVariablesManagerVariableMutation');
  const replace = sourceBetween(
    'function replaceVariableDefinitionState(',
    'function refreshAfterVariableDefinitionMutation(',
  );
  const refresh = sourceBetween(
    'function refreshAfterVariableDefinitionMutation(',
    'function nextLocalVariableCollectionId(',
  );
  const realtimeIngress = sourceBetween(
    'function applyRealtimeVariableDefinitionSnapshot(',
    'function changedDefinitionIds(',
  );
  const historyRestore = sourceBetween(
    'function restoreLocalHistorySnapshot(',
    'function undoLocalHistory(',
  );
  const aliasAction = viewerFactoryPortSource(viewerSource, 'createNativeVariableDefinitionEditor', 'commit');

  assert.match(definitionSource, /setVariableModeValueDefinition\(/);
  assert.match(aliasAction, /commitVariablesManagerVariableMutation\(result,label,\{isCurrent\}\)/);
  assert.match(definitionSource, /'change variable alias'/);
  assert.match(commit, /historyDomain: 'variables', isCurrent: options\.isCurrent/);
  assert.match(commit, /replaceVariableDefinitionState\(result\.state\)/);
  assert.match(commit, /persistLocalScene\(\)/);
  assert.match(commit, /refreshAfterVariableDefinitionMutation\(\)/);
  assert.match(replace, /variableResolver = createVariableResolver\(/);
  assert.match(replace, /variableModeMapCache\.clear\(\)/);
  assert.match(replace, /variablePaintResolutionCacheRevision = -1/);
  assert.match(replace, /clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\)/);
  assert.match(replace, /mirrorVariableDefinitionStateToRealtime\(previous, normalized\)/);
  assert.match(refresh, /renderDesignFlyouts\(\)/);
  assert.match(refresh, /renderInspector\(\)/);
  assert.match(refresh, /renderCanvas\(false,/);
  assert.doesNotMatch(refresh, /syncNodeRecord|componentProp/);
  assert.match(realtimeIngress, /replaceVariableDefinitionState\(next,/);
  assert.doesNotMatch(realtimeIngress, /persistLocalScene\(\)/);
  assert.match(realtimeIngress, /refreshAfterVariableDefinitionMutation\(\)/);
  assert.match(historyRestore, /replaceVariableDefinitionState\(snapshot\.variableState/);
  assert.match(historyRestore, /renderSidebarPanel\(\)/);
  assert.match(historyRestore, /renderInspector\(\)/);
  assert.match(historyRestore, /renderCanvas\(false,/);
});
