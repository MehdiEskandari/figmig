import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import * as Y from 'yjs';

import { prototypeNodeWithFlowStartingPoint } from './prototype-flow-starting-point.js';
import {
  prototypeDeviceSettings,
  prototypePageWithCustomDeviceSetting,
  prototypePageWithDeviceValue,
  prototypePageWithNormalizedDeviceSettings,
} from './prototype-device-settings.js';
import {
  createPendingRealtimeNodePatch,
  registerPendingRealtimeMutation,
  serializePendingRealtimeMutations,
} from './realtime-pending-mutations.js';
import {
  replayPendingSharedRecords,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
// Compile the installed Layers store only when this test is run. No emitted
// runtime/source files, and no second implementation of disclosure pruning.
const { outputFiles } = await build({
  stdin: {
    contents: "export { createLayersStore } from './src/features/layers/store';",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { createLayersStore } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);

function basicDeviceSettings(page) {
  const {
    mode,
    value,
    orientation,
    width,
    height,
  } = prototypeDeviceSettings(page);
  return { mode, value, orientation, width, height };
}

function createLayersDisclosureCollaborator() {
  const layersStore = createLayersStore();
  const prunedPageIds = [];
  // Same native bridge delegation as main.tsx; observe its exact Page scope.
  const layersUi = {
    pruneLayerDisclosurePages(ids) {
      prunedPageIds.push([...ids]);
      layersStore.getState().prunePages(ids);
    },
  };
  return { layersStore, prunedPageIds, layersUi };
}

function createPersistedPageRuntime(sourcePage, additionalPages = []) {
  const data = { pages: [sourcePage, ...additionalPages].map((page) => structuredClone(page)) };
  const pageById = new Map(data.pages.map((page) => [page.id, page]));
  const initialPageById = new Map(data.pages.map((page) => [page.id, structuredClone(page)]));
  const childrenById = new Map([[sourcePage.id, []]]);
  const disclosure = createLayersDisclosureCollaborator();
  const state = {
    pageId: sourcePage.id,
    selectedId: sourcePage.id,
  };
  const applyPersistedPageState = Function(
    'data',
    'pageById',
    'initialPageById',
    'childrenById',
    'state',
    'clonePageRecord',
    'normalizedPageBounds',
    'isUserVisiblePage',
    'userVisiblePages',
    'prototypePageWithNormalizedDeviceSettings',
    'cloneHistoryValue',
    'layersUi',
    `${viewerFunctionSource(viewerSource, 'applyPersistedPageState')}
    return applyPersistedPageState;`,
  )(
    data,
    pageById,
    initialPageById,
    childrenById,
    state,
    (page) => structuredClone(page),
    (bounds) => structuredClone(bounds || null),
    () => true,
    () => data.pages,
    prototypePageWithNormalizedDeviceSettings,
    (value) => structuredClone(value),
    disclosure.layersUi,
  );
  return { applyPersistedPageState, data, pageById, state, ...disclosure };
}

function createRealtimePageEntryRuntime(sourcePage) {
  const data = { pages: [structuredClone(sourcePage)] };
  const pageById = new Map([[sourcePage.id, data.pages[0]]]);
  const initialPageById = new Map([[sourcePage.id, structuredClone(sourcePage)]]);
  const childrenById = new Map([[sourcePage.id, []]]);
  const pageNodeIds = new Map([[sourcePage.id, []]]);
  const disclosure = createLayersDisclosureCollaborator();
  const state = {
    pageId: sourcePage.id,
    selectedId: sourcePage.id,
  };
  const applyRealtimePageEntry = Function(
    'data',
    'pageById',
    'initialPageById',
    'initialPageIds',
    'childrenById',
    'pageNodeIds',
    'nodeById',
    'state',
    'selectionController',
    'clonePageForRealtime',
    'prototypePageWithNormalizedDeviceSettings',
    'layersUi',
    `${viewerFunctionSource(viewerSource, 'applyRealtimePageEntry')}
    return applyRealtimePageEntry;`,
  )(
    data,
    pageById,
    initialPageById,
    [sourcePage.id],
    childrenById,
    pageNodeIds,
    new Map(),
    state,
    { commit: () => assert.fail('page settings must not replace selection') },
    (page, sortIndex) => ({
      ...structuredClone(page),
      ...(Number.isFinite(sortIndex) ? { sort_index: sortIndex } : {}),
    }),
    prototypePageWithNormalizedDeviceSettings,
    disclosure.layersUi,
  );
  return { applyRealtimePageEntry, data, pageById, state, ...disclosure };
}

function syncPeerUpdate(source, destination, origin = 'remote-peer') {
  const update = Y.encodeStateAsUpdateV2(
    source,
    Y.encodeStateVector(destination),
  );
  Y.applyUpdateV2(destination, update, origin);
}

test('Videos fixture restores offline Prototype device and background settings on reload', () => {
  const fixturePage = videosManifest.pages.find((page) => page.id === '1307:1976');
  assert.ok(fixturePage, 'expected Videos fixture page 1307:1976');
  assert.equal(fixturePage.name, '⏯ Do more with video');
  assert.equal(fixturePage.prototypeBackgroundColor, 'rgba(52, 52, 52, 1)');

  const runtime = createPersistedPageRuntime(fixturePage);
  runtime.applyPersistedPageState({
    currentPageId: fixturePage.id,
    removedPageIds: [],
    pages: [{
      id: fixturePage.id,
      name: fixturePage.name,
      prototypeBackgroundColor: '#2F80ED',
      prototypeDeviceValue: 'iPhone 17',
    }],
  });

  const restoredPage = runtime.pageById.get(fixturePage.id);
  assert.equal(restoredPage.prototypeBackgroundColor, '#2F80ED');
  assert.equal(restoredPage.prototypeDeviceValue, 'iPhone 17');
  assert.equal(runtime.state.pageId, fixturePage.id);
  assert.equal(runtime.state.selectedId, fixturePage.id);
  assert.deepEqual(runtime.prunedPageIds, [[fixturePage.id]]);
});

test('missing persisted Prototype settings retain the decoded page baseline', () => {
  const fixturePage = videosManifest.pages.find((page) => page.id === '1307:1976');
  const runtime = createPersistedPageRuntime({
    ...fixturePage,
    prototypeDeviceValue: 'No device',
  });
  runtime.applyPersistedPageState({
    currentPageId: fixturePage.id,
    removedPageIds: [],
    pages: [{
      id: fixturePage.id,
      name: fixturePage.name,
    }],
  });

  const restoredPage = runtime.pageById.get(fixturePage.id);
  assert.equal(restoredPage.prototypeBackgroundColor, 'rgba(52, 52, 52, 1)');
  assert.equal(restoredPage.prototypeDeviceValue, 'No device');
  assert.deepEqual(runtime.prunedPageIds, [[fixturePage.id]]);
});

test('Videos 32:1261 reload restores Custom orientation and dimensions exactly', () => {
  const fixturePage = videosManifest.pages.find((page) => page.id === '32:1261');
  assert.equal(fixturePage?.name, '🖼 Frame interactions');
  const runtime = createPersistedPageRuntime({
    ...fixturePage,
    prototypeDeviceValue: 'No device',
  });
  runtime.applyPersistedPageState({
    currentPageId: fixturePage.id,
    removedPageIds: [],
    pages: [{
      id: fixturePage.id,
      name: fixturePage.name,
      prototypeDeviceValue: 'Custom size',
      prototypeDeviceOrientation: 'PORTRAIT',
      prototypeDeviceWidth: 402,
      prototypeDeviceHeight: 874,
    }],
  });

  const restoredPage = runtime.pageById.get(fixturePage.id);
  assert.deepEqual(basicDeviceSettings(restoredPage), {
    mode: 'CUSTOM',
    value: 'Custom size',
    orientation: 'PORTRAIT',
    width: 402,
    height: 874,
  });
  assert.equal(runtime.state.pageId, fixturePage.id);
  assert.equal(runtime.state.selectedId, fixturePage.id);
  assert.deepEqual(runtime.prunedPageIds, [[fixturePage.id]]);
});

test('actual persisted Page recovery prunes removed Page disclosure and retains surviving Layers state', () => {
  const fixturePage = videosManifest.pages.find((page) => page.id === '1307:1976');
  const removedPage = videosManifest.pages.find((page) => page.id === '32:1261');
  assert.ok(fixturePage && removedPage);
  const retainedIds = fixturePage.topLevelIds.slice(0, 2);
  const removedIds = removedPage.topLevelIds.slice(0, 2);
  assert.ok(retainedIds.length && removedIds.length, 'real Pages contain disclosure candidates');
  const runtime = createPersistedPageRuntime(fixturePage, [removedPage]);
  runtime.layersStore.getState().restoreDisclosure([
    [fixturePage.id, retainedIds],
    [removedPage.id, removedIds],
    ['absent-page', ['orphan-disclosure']],
  ]);
  const baseline = structuredClone(fixturePage);
  const variableModeBySet = [{ variableSetId: 'fixture-set', modeId: 'fixture-mode', unknownModeField: { retained: true } }];
  runtime.applyPersistedPageState({
    currentPageId: fixturePage.id,
    removedPageIds: [removedPage.id],
    pages: [{ id: fixturePage.id, variableModeBySet }],
  });

  assert.deepEqual(runtime.prunedPageIds, [[fixturePage.id]], 'native pruning uses rebuilt canonical Page IDs');
  assert.deepEqual(runtime.layersStore.getState().serializeDisclosure(), [[fixturePage.id, retainedIds]]);
  assert.equal(runtime.layersStore.getState().hasExpanded(removedPage.id, removedIds[0]), false);
  assert.deepEqual([...runtime.pageById.keys()], [fixturePage.id]);
  assert.deepEqual(runtime.state, { pageId: fixturePage.id, selectedId: fixturePage.id });
  const restored = runtime.pageById.get(fixturePage.id);
  assert.equal(restored.prototypeBackgroundColor, baseline.prototypeBackgroundColor);
  assert.deepEqual(restored.topLevelIds, baseline.topLevelIds);
  assert.equal(restored.nodeCount, baseline.nodeCount);
  assert.deepEqual(restored.variableModeBySet, variableModeBySet);
  assert.notEqual(restored.variableModeBySet, variableModeBySet, 'recovery retains cloned variable-mode records');
  assert.deepEqual(fixturePage, baseline, 'decoded fixture baseline is not mutated');
});

test('actual realtime inactive Page deletion prunes only its Layers disclosure without replacing active selection', () => {
  const fixturePage = videosManifest.pages.find((page) => page.id === '1307:1976');
  const inactivePage = videosManifest.pages.find((page) => page.id === '32:1261');
  assert.ok(fixturePage && inactivePage);
  const runtime = createRealtimePageEntryRuntime(fixturePage);
  const retainedIds = fixturePage.topLevelIds.slice(0, 2);
  const deletedIds = inactivePage.topLevelIds.slice(0, 2);
  const selectionBefore = structuredClone(runtime.state);
  const baselineBefore = structuredClone(runtime.pageById.get(fixturePage.id));
  runtime.layersStore.getState().restoreDisclosure([
    [fixturePage.id, retainedIds],
    [inactivePage.id, deletedIds],
  ]);

  assert.equal(runtime.applyRealtimePageEntry(inactivePage.id, inactivePage), true);
  assert.deepEqual(runtime.prunedPageIds, [], 'an upsert does not discard Page disclosure');
  assert.equal(runtime.applyRealtimePageEntry(inactivePage.id, null), true);
  assert.deepEqual(runtime.prunedPageIds, [[fixturePage.id]]);
  assert.deepEqual(runtime.layersStore.getState().serializeDisclosure(), [[fixturePage.id, retainedIds]]);
  assert.deepEqual(runtime.state, selectionBefore);
  assert.deepEqual(runtime.pageById.get(fixturePage.id), baselineBefore);
  assert.equal(runtime.pageById.has(inactivePage.id), false);
  assert.equal(runtime.applyRealtimePageEntry(inactivePage.id, null), false, 'a repeated tombstone has no mutation');
  assert.deepEqual(runtime.prunedPageIds, [[fixturePage.id]], 'a repeated tombstone does not publish pruning');
});

test('Videos Prototype page settings converge through Yjs undo, redo, and reload without receiver history', () => {
  const fixturePage = videosManifest.pages.find((page) => page.id === '1307:1976');
  const baselinePage = {
    ...structuredClone(fixturePage),
    prototypeDeviceValue: 'No device',
    sort_index: videosManifest.pages.findIndex((page) => page.id === fixturePage.id),
  };
  const author = new Y.Doc();
  const authorPages = author.getMap('pages');
  author.transact(() => {
    authorPages.set(baselinePage.id, structuredClone(baselinePage));
  }, 'viewer-page-baseline');
  const receiver = new Y.Doc();
  syncPeerUpdate(author, receiver, 'remote-bootstrap');
  const receiverPages = receiver.getMap('pages');
  const receiverRuntime = createRealtimePageEntryRuntime(baselinePage);
  const receiverUndo = new Y.UndoManager(receiverPages, {
    trackedOrigins: new Set(['viewer-page']),
  });
  let receiverOutboxWrites = 0;
  receiver.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-page') receiverOutboxWrites += 1;
  });
  receiverPages.observe((event) => {
    if (event.transaction.origin === 'viewer-page') return;
    event.keysChanged.forEach((pageId) => {
      receiverRuntime.applyRealtimePageEntry(pageId, receiverPages.get(pageId));
    });
  });
  const authorUndo = new Y.UndoManager(authorPages, {
    trackedOrigins: new Set(['viewer-page']),
    captureTimeout: 0,
  });

  const selectionBefore = structuredClone(receiverRuntime.state);
  author.transact(() => {
    authorPages.set(baselinePage.id, {
      ...sharedRecordToPlain(authorPages.get(baselinePage.id)),
      prototypeBackgroundColor: '#2F80ED',
      prototypeDeviceValue: 'iPhone 17',
    });
  }, 'viewer-page');
  authorUndo.stopCapturing();
  syncPeerUpdate(author, receiver);
  assert.equal(receiverRuntime.pageById.get(baselinePage.id).prototypeBackgroundColor, '#2F80ED');
  assert.equal(receiverRuntime.pageById.get(baselinePage.id).prototypeDeviceValue, 'iPhone 17');
  assert.deepEqual(receiverRuntime.state, selectionBefore);

  authorUndo.undo();
  syncPeerUpdate(author, receiver);
  assert.equal(
    receiverRuntime.pageById.get(baselinePage.id).prototypeBackgroundColor,
    'rgba(52, 52, 52, 1)',
  );
  assert.equal(receiverRuntime.pageById.get(baselinePage.id).prototypeDeviceValue, 'No device');

  authorUndo.redo();
  syncPeerUpdate(author, receiver);
  assert.equal(receiverRuntime.pageById.get(baselinePage.id).prototypeBackgroundColor, '#2F80ED');
  assert.equal(receiverRuntime.pageById.get(baselinePage.id).prototypeDeviceValue, 'iPhone 17');

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(receiver), 'reload');
  assert.equal(reload.getMap('pages').get(baselinePage.id).prototypeBackgroundColor, '#2F80ED');
  assert.equal(reload.getMap('pages').get(baselinePage.id).prototypeDeviceValue, 'iPhone 17');
  assert.equal(receiverUndo.undoStack.length, 0);
  assert.equal(receiverOutboxWrites, 0);
});

test('Videos 32:1261 Custom settings converge through Yjs undo, redo, and reload without receiver history', () => {
  const fixturePage = videosManifest.pages.find((page) => page.id === '32:1261');
  const baselinePage = prototypePageWithDeviceValue({
    ...structuredClone(fixturePage),
    sort_index: videosManifest.pages.findIndex((page) => page.id === fixturePage.id),
  }, 'No device');
  const customPage = prototypePageWithCustomDeviceSetting(
    prototypePageWithCustomDeviceSetting(
      prototypePageWithCustomDeviceSetting(
        prototypePageWithDeviceValue(baselinePage, 'Custom size'),
        'orientation',
        'PORTRAIT',
      ),
      'width',
      720,
    ),
    'height',
    480,
  );

  const author = new Y.Doc();
  const authorPages = author.getMap('pages');
  author.transact(() => {
    authorPages.set(baselinePage.id, structuredClone(baselinePage));
  }, 'viewer-page-baseline');
  const receiver = new Y.Doc();
  syncPeerUpdate(author, receiver, 'remote-bootstrap');
  const receiverPages = receiver.getMap('pages');
  const receiverRuntime = createRealtimePageEntryRuntime(baselinePage);
  const receiverUndo = new Y.UndoManager(receiverPages, {
    trackedOrigins: new Set(['viewer-page']),
  });
  let receiverOutboxWrites = 0;
  receiver.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-page') receiverOutboxWrites += 1;
  });
  receiverPages.observe((event) => {
    if (event.transaction.origin === 'viewer-page') return;
    event.keysChanged.forEach((pageId) => {
      receiverRuntime.applyRealtimePageEntry(pageId, receiverPages.get(pageId));
    });
  });
  const authorUndo = new Y.UndoManager(authorPages, {
    trackedOrigins: new Set(['viewer-page']),
    captureTimeout: 0,
  });

  const receiverSelectionBefore = structuredClone(receiverRuntime.state);
  author.transact(() => {
    authorPages.set(baselinePage.id, structuredClone(customPage));
  }, 'viewer-page');
  authorUndo.stopCapturing();
  syncPeerUpdate(author, receiver);
  assert.deepEqual(
    basicDeviceSettings(receiverRuntime.pageById.get(baselinePage.id)),
    {
      mode: 'CUSTOM',
      value: 'Custom size',
      orientation: 'PORTRAIT',
      width: 720,
      height: 480,
    },
  );
  assert.deepEqual(receiverRuntime.state, receiverSelectionBefore);

  authorUndo.undo();
  syncPeerUpdate(author, receiver);
  const undone = receiverRuntime.pageById.get(baselinePage.id);
  assert.equal(prototypeDeviceSettings(undone).mode, 'NONE');
  assert.equal(Object.hasOwn(undone, 'prototypeDeviceWidth'), false);

  authorUndo.redo();
  syncPeerUpdate(author, receiver);
  const redone = receiverRuntime.pageById.get(baselinePage.id);
  assert.equal(prototypeDeviceSettings(redone).mode, 'CUSTOM');
  assert.equal(redone.prototypeDeviceOrientation, 'PORTRAIT');
  assert.equal(redone.prototypeDeviceWidth, 720);
  assert.equal(redone.prototypeDeviceHeight, 480);

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(receiver), 'reload');
  const reloaded = reload.getMap('pages').get(baselinePage.id);
  assert.equal(reloaded.prototypeDeviceValue, 'Custom size');
  assert.equal(reloaded.prototypeDeviceOrientation, 'PORTRAIT');
  assert.equal(reloaded.prototypeDeviceWidth, 720);
  assert.equal(reloaded.prototypeDeviceHeight, 480);
  assert.equal(receiverUndo.undoStack.length, 0);
  assert.equal(receiverOutboxWrites, 0);
});

test('Videos flow-start offline recovery replays only its pending node field', () => {
  const fixtureNode = videosManifest.nodes.find((node) => node.id === '237:2042');
  assert.deepEqual(
    {
      id: fixtureNode?.id,
      name: fixtureNode?.name,
      pageId: fixtureNode?.pageId,
      prototypeStartingPoint: fixtureNode?.prototypeStartingPoint,
    },
    {
      id: '237:2042',
      name: 'Example Social drag scroll',
      pageId: '32:1262',
      prototypeStartingPoint: {
        name: 'Approach 1',
        position: '"',
      },
    },
  );

  const removedFlowStart = structuredClone(fixtureNode);
  delete removedFlowStart.prototypeStartingPoint;
  const pendingMutations = new Map();
  registerPendingRealtimeMutation(
    pendingMutations,
    [fixtureNode.id],
    'viewer-node:flow-start-remove',
    {
      [fixtureNode.id]: createPendingRealtimeNodePatch(
        fixtureNode,
        removedFlowStart,
      ),
    },
  );

  const recoveredRecords = new Map([[fixtureNode.id, removedFlowStart]]);
  const peerDoc = new Y.Doc();
  const peerNodes = peerDoc.getMap('nodes');
  writeSharedRecord(peerNodes, fixtureNode.id, {
    ...structuredClone(fixtureNode),
    name: 'Peer renamed flow frame',
    visible: false,
  }, {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  });
  peerDoc.transact(() => {
    replayPendingSharedRecords(
      peerNodes,
      recoveredRecords,
      new Set([fixtureNode.id]),
      {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
        pendingMutations: serializePendingRealtimeMutations(pendingMutations),
      },
    );
  }, 'viewer-node-recovery');

  const recovered = sharedRecordToPlain(peerNodes.get(fixtureNode.id));
  assert.equal(recovered.prototypeStartingPoint, undefined);
  assert.equal(recovered.name, 'Peer renamed flow frame');
  assert.equal(recovered.visible, false);
  assert.deepEqual(
    prototypeNodeWithFlowStartingPoint(recovered, 'Flow 3').prototypeStartingPoint,
    { name: 'Flow 3' },
  );
});
