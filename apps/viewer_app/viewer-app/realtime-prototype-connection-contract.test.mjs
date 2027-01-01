import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

function rejectRetiredPrototypePresentation(state) {
  for(const name of ['prototypeInteractionMenu','prototypeInteractionShiftHidden']) Object.defineProperty(state,name,{
    get(){assert.fail(`Realtime reconciliation read retired React presentation ${name}`);},
    set(){assert.fail(`Realtime reconciliation wrote retired React presentation ${name}`);},
  });
}

import {
  prototypeConnectionActionPaintsOnCanvas,
  prototypeConnectionAnchors,
  prototypeConnectionPathData,
  prototypeIncidentConnectionEntries,
} from './prototype-connection-geometry.js';
import {
  reconcilePrototypeInteractionStateAfterHistory,
} from './prototype-interaction-editor-state.js';
import {
  sharedRecordKeysFromEvents,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

const videosFixtureEvidence = Object.freeze({
  jobId: '1f0f7e9c9d20417a80896ff80c4d9f9c',
  pageId: '32:1262',
  pageName: '🤳🏽 Social media drag interactions',
  sourceNodeId: '62:3072',
  interactionId: '92:1025',
  destinationId: '62:3100',
});

const fixtureNodes = [
  {
    id: '62:3070',
    name: 'Social/1',
    type: 'FRAME',
    parentId: '32:1262',
    pageId: '32:1262',
    parentPosition: '$',
    x: 1960,
    y: 116,
    width: 240,
    height: 519,
  },
  {
    id: '62:3072',
    name: 'Video 1',
    type: 'ROUNDED_RECTANGLE',
    parentId: '62:3071',
    pageId: '32:1262',
    parentPosition: '&N',
    x: 1960,
    y: 116,
    width: 240,
    height: 519,
    prototypeInteractions: [
      {
        id: '107:1368',
        event: { interactionType: 'ON_CLICK' },
        actions: [{
          connectionType: 'UPDATE_MEDIA_RUNTIME',
          mediaAction: 'TOGGLE_PLAY_PAUSE',
        }],
      },
      {
        id: '92:1025',
        event: { interactionType: 'DRAG' },
        actions: [{
          destinationId: '62:3100',
          navigationType: 'NAVIGATE',
          connectionType: 'INTERNAL_NODE',
          transitionType: 'PUSH_FROM_BOTTOM',
          transitionDuration: 0.3,
          easingType: 'CUSTOM_CUBIC',
          easingFunction: [0.8, 0, 0.2, 1],
          preserveScroll: false,
        }],
      },
    ],
  },
  {
    id: '62:3100',
    name: 'Social/2',
    type: 'FRAME',
    parentId: '32:1262',
    pageId: '32:1262',
    parentPosition: '%',
    x: 2235,
    y: 116,
    width: 240,
    height: 519,
  },
  {
    id: '62:3101',
    name: 'Video2',
    type: 'FRAME',
    parentId: '62:3100',
    pageId: '32:1262',
    parentPosition: '+O',
    x: 2234.27,
    y: 116,
    width: 240,
    height: 519,
    prototypeInteractions: [
      {
        id: '92:1026',
        event: { interactionType: 'DRAG' },
        actions: [{
          destinationId: '62:3130',
          navigationType: 'NAVIGATE',
          connectionType: 'INTERNAL_NODE',
          transitionType: 'PUSH_FROM_BOTTOM',
          transitionDuration: 0.3,
          easingType: 'CUSTOM_CUBIC',
          easingFunction: [0.8, 0, 0.2, 1],
          preserveScroll: false,
        }],
      },
    ],
  },
  {
    id: '62:3130',
    name: 'Social/3',
    type: 'FRAME',
    parentId: '32:1262',
    pageId: '32:1262',
    parentPosition: '&',
    x: 2510,
    y: 118,
    width: 240,
    height: 519,
  },
];

const peerInteraction = Object.freeze({
  id: 'peer-interaction-create',
  stateManagementVersion: 1,
  event: { interactionType: 'ON_CLICK' },
  actions: [{
    navigationType: 'NAVIGATE',
    destinationId: '62:3130',
    connectionType: 'INTERNAL_NODE',
    transitionType: 'INSTANT_TRANSITION',
    transitionDuration: 0,
  }],
});

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function clone(value) {
  return structuredClone(value);
}

function interactionById(node, interactionId) {
  return (Array.isArray(node?.prototypeInteractions) ? node.prototypeInteractions : [])
    .find((interaction) => String(interaction?.id || '') === String(interactionId || ''))
    || null;
}

function interactionAction(nodeById, reference) {
  const node = reference?.nodeId ? nodeById.get(reference.nodeId) || null : null;
  const interaction = interactionById(node, reference?.interactionId);
  const actionIndex = Number(reference?.actionIndex);
  return Number.isInteger(actionIndex) && actionIndex >= 0
    ? (Array.isArray(interaction?.actions) ? interaction.actions[actionIndex] || null : null)
    : null;
}

function allConnectionEntries(nodeById) {
  const entries = [];
  for (const sourceNode of nodeById.values()) {
    const interactions = Array.isArray(sourceNode?.prototypeInteractions)
      ? sourceNode.prototypeInteractions
      : [];
    interactions.forEach((interaction) => {
      (Array.isArray(interaction?.actions) ? interaction.actions : []).forEach((action, actionIndex) => {
        const destination = action?.destinationId
          ? nodeById.get(String(action.destinationId)) || null
          : null;
        if (!destination || !prototypeConnectionActionPaintsOnCanvas(sourceNode, action)) return;
        const geometry = prototypeConnectionAnchors(sourceNode, destination);
        entries.push({
          sourceId: sourceNode.id,
          interactionId: String(interaction.id || ''),
          actionIndex,
          destinationId: destination.id,
          path: prototypeConnectionPathData(geometry),
          sourceHitTarget: `${sourceNode.id}:${interaction.id}:${actionIndex}:source`,
          destinationHitTarget: `${sourceNode.id}:${interaction.id}:${actionIndex}:destination`,
        });
      });
    });
  }
  return entries;
}

function receiverSurfaceSnapshot({ nodeById, state, documentContentRevision }) {
  const selected = state.selectedId ? nodeById.get(state.selectedId) || null : null;
  const connections = allConnectionEntries(nodeById);
  const incident = prototypeIncidentConnectionEntries(
    connections,
    selected?.id || '',
    selected?.id ? [selected.id] : [],
  ).map((entry) => ({
    sourceId: entry.sourceId,
    interactionId: entry.interactionId,
    actionIndex: entry.actionIndex,
    destinationId: entry.destinationId,
    path: entry.path,
    sourceHitTarget: entry.sourceHitTarget,
    destinationHitTarget: entry.destinationHitTarget,
    relationship: entry.relationship,
  }));
  const inspectorRows = (Array.isArray(selected?.prototypeInteractions)
    ? selected.prototypeInteractions
    : []
  ).map((interaction) => ({
    interactionId: String(interaction.id || ''),
    destinations: (Array.isArray(interaction.actions) ? interaction.actions : [])
      .map((action) => String(action?.destinationId || '')),
  }));
  const editorReference = state.prototypeInteractionEditor;
  const editorAction = interactionAction(nodeById, editorReference);
  return {
    canvas: {
      wires: incident,
      connectionSelection: clone(state.prototypeConnectionSelection),
      transformHandlesSuppressed: !!(
        state.prototypeConnectionSelection?.nodeId === state.selectedId
      ),
    },
    inspector: {
      rows: inspectorRows,
      editor: editorAction ? {
        nodeId: editorReference.nodeId,
        interactionId: editorReference.interactionId,
        actionIndex: editorReference.actionIndex,
        destinationId: String(editorAction.destinationId || ''),
      } : null,
    },
    layers: {
      selectedId: state.selectedId,
      selectedLayerTreeId: state.selectedLayerTreeId,
      selectedLayerTreeIds: clone(state.selectedLayerTreeIds),
    },
    viewport: clone(state.viewport),
    pageId: state.pageId,
    url: state.url,
    status: state.status,
    documentContentRevision,
  };
}

function injectedRealtimePrototypeReceiver({
  nodeById,
  initialNodeById,
  rt,
  state,
  publish,
  commitNodeRecord,
}) {
  const rebuildPredicateSource = sourceBetween(
    'function realtimeNodeCollectionsNeedRebuild(previousNode, nextNode)',
    'function rebuildRealtimeNodeCollections()',
  );
  const snapshotSource = sourceBetween(
    'function applyRealtimeNodeSnapshot(nodesMap)',
    'function applyRealtimeNodeEntry(nodeId, value)',
  );
  const applySource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  const clearCachesSource = sourceBetween(
    'function clearDerivedNodeCaches(options = {})',
    'function finalizeInteractiveDerivedCaches()',
  );
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const nodeObserverSource = realtimeBinding.slice(
    realtimeBinding.indexOf('rt.nodes.observeDeep'),
    realtimeBinding.indexOf('rt.meta.observeDeep'),
  );

  return Function(
    'nodeById',
    'initialNodeById',
    'rt',
    'state',
    'sharedRecordKeysFromEvents',
    'sharedRecordToPlain',
    'reconcilePrototypeInteractionStateAfterHistory',
    'commitNodeRecord',
    'publish',
    'clearSceneDocumentTileDeferredBackfill',
    'clearSceneDocumentTileImageCache',
    'clearSceneDocumentNodeImageCache',
    'depthCache',
    'orderPathCache',
    'overridePathCache',
    'instanceDataCache',
    'vectorWrapperShapeKindCache',
    'vectorWrapperShapeKindNodeCache',
    'symbolDefaultComponentPropsCache',
    'symbolVariantTextCache',
    'layerTreeCacheByPageId',
    `"use strict";
      let applyingRealtimeUpdate = false;
      let sceneGraphView = { revision: "stale" };
      const orderedVisiblePageDocumentNodesCache = new Map([["stale-page", []]]);
      let documentContentRevision = 30;
      function syncNodeRecord(nodeId, nextNode) {
        return commitNodeRecord(nodeId, nextNode, applyingRealtimeUpdate);
      }
      function autoLayoutInfo() { return null; }
      function repairLegacyEmptyDetachedInstance(record) {
        return record;
      }
      function applyNodeStyleRefs(record) {
        return record;
      }
      function syncActiveDocumentTextEditorFromRealtime() {}
      function cloneNodeRecord(record) {
        return structuredClone(record);
      }
      function textContentForNode(node) {
        return String(node?.text || "");
      }
      function prototypeInteractionById(node, interactionId) {
        return (Array.isArray(node?.prototypeInteractions) ? node.prototypeInteractions : [])
          .find((interaction) => String(interaction?.id || "") === String(interactionId || ""))
          || null;
      }
      function prototypeCanvasConnectionAction(sourceNode, interactionId, actionIndex) {
        const interaction = prototypeInteractionById(sourceNode, interactionId);
        const index = Number(actionIndex);
        return Number.isInteger(index) && index >= 0
          ? (Array.isArray(interaction?.actions) ? interaction.actions[index] || null : null)
          : null;
      }
      function reconcilePrototypeInteractionStateAfterHistoryRestore() {
        return reconcilePrototypeInteractionStateAfterHistory(state, (reference) => {
          const sourceNode = reference?.nodeId ? nodeById.get(reference.nodeId) || null : null;
          return !!prototypeCanvasConnectionAction(
            sourceNode,
            reference?.interactionId,
            reference?.actionIndex,
          );
        });
      }
      function rebuildRealtimeNodeCollections() {
        throw new Error("prototype interaction edits must not rebuild structural collections");
      }
      function reconcileSelectionAfterRealtimeNodeStructure() {
        throw new Error("prototype interaction edits must not replace document selection");
      }
      function renderSidebarPanel() {
        publish("layers", documentContentRevision);
      }
      function renderCanvas() {
        publish("canvas-inspector", documentContentRevision);
      }
      ${rebuildPredicateSource}
      ${snapshotSource}
      ${applySource}
      ${clearCachesSource}
      ${nodeObserverSource}
      return {
        applySnapshot: (nodesMap) => applyRealtimeNodeSnapshot(nodesMap),
        documentContentRevision: () => documentContentRevision,
        sceneGraphView: () => sceneGraphView,
      };`,
  )(
    nodeById,
    initialNodeById,
    rt,
    state,
    sharedRecordKeysFromEvents,
    sharedRecordToPlain,
    reconcilePrototypeInteractionStateAfterHistory,
    commitNodeRecord,
    publish,
    () => {},
    () => {},
    () => {},
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new Map(),
    new WeakMap(),
    new Map(),
    new Map(),
    new Map(),
  );
}

function writeNode(map, node) {
  writeSharedRecord(map, node.id, node, {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  });
}

function syncPeerUpdate(sourceDoc, destinationDoc, origin = 'remote-peer') {
  const update = Y.encodeStateAsUpdateV2(
    sourceDoc,
    Y.encodeStateVector(destinationDoc),
  );
  Y.applyUpdateV2(destinationDoc, update, origin);
}

function mutateAuthorNode(authorDoc, authorNodes, nodeId, mutator) {
  authorDoc.transact(() => {
    const previous = sharedRecordToPlain(authorNodes.get(nodeId));
    writeNode(authorNodes, mutator(clone(previous)));
  }, 'viewer-node');
}

function mutateAuthorNodes(authorDoc, authorNodes, mutations) {
  authorDoc.transact(() => {
    mutations.forEach(({ nodeId, mutate }) => {
      const previous = sharedRecordToPlain(authorNodes.get(nodeId));
      writeNode(authorNodes, mutate(clone(previous)));
    });
  }, 'viewer-node');
}

function replaceInteractionDestination(node, interactionId, destinationId) {
  return {
    ...node,
    prototypeInteractions: (node.prototypeInteractions || []).map((interaction) => (
      interaction.id === interactionId
        ? {
            ...interaction,
            actions: (interaction.actions || []).map((action, actionIndex) => (
              actionIndex === 0 ? { ...action, destinationId } : action
            )),
          }
        : interaction
    )),
  };
}

function assertAtomicPublication(publications, step, expectedSnapshot) {
  const stepPublications = publications.filter((entry) => entry.step === step);
  assert.deepEqual(
    stepPublications.map((entry) => entry.surface),
    ['layers', 'canvas-inspector'],
    `${step} must publish one Layers then one canvas/inspector snapshot`,
  );
  assert.deepEqual(stepPublications[0].snapshot, expectedSnapshot);
  assert.deepEqual(stepPublications[1].snapshot, expectedSnapshot);
}

test('Videos peer connection lifecycle publishes one authoritative receiver snapshot', () => {
  assert.deepEqual(videosFixtureEvidence, {
    jobId: '1f0f7e9c9d20417a80896ff80c4d9f9c',
    pageId: '32:1262',
    pageName: '🤳🏽 Social media drag interactions',
    sourceNodeId: '62:3072',
    interactionId: '92:1025',
    destinationId: '62:3100',
  });

  const authorDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  authorDoc.transact(() => {
    fixtureNodes.forEach((node) => writeNode(authorNodes, node));
  }, 'viewer-node-baseline');

  const receiverDoc = new Y.Doc();
  syncPeerUpdate(authorDoc, receiverDoc, 'remote-bootstrap');
  const receiverNodes = receiverDoc.getMap('nodes');
  const nodeById = new Map(fixtureNodes.map((node) => [node.id, clone(node)]));
  const initialNodeById = new Map(fixtureNodes.map((node) => [node.id, clone(node)]));
  const state = {
    pageId: '32:1262',
    selectedId: '62:3072',
    selectedLayerTreeId: '62:3072',
    selectedLayerTreeIds: ['62:3072'],
    prototypeConnectionSelection: null,
    prototypeInteractionEditor: null,
    viewport: { scale: 1, panX: -1840, panY: -20 },
    url: '#page=32-1262&node=62-3072',
    status: '1 item selected. Zoom 100%.',
  };
  const invariantReceiverState = () => ({
    pageId: state.pageId,
    selectedId: state.selectedId,
    selectedLayerTreeId: state.selectedLayerTreeId,
    selectedLayerTreeIds: clone(state.selectedLayerTreeIds),
    viewport: clone(state.viewport),
    url: state.url,
    status: state.status,
  });
  rejectRetiredPrototypePresentation(state);
  const publications = [];
  let activeStep = '';
  const receiverEffects = {
    history: 0,
    persistence: 0,
    outbox: 0,
    inboundCommits: 0,
  };
  let runtime;
  runtime = injectedRealtimePrototypeReceiver({
    nodeById,
    initialNodeById,
    rt: { nodes: receiverNodes },
    state,
    commitNodeRecord: (nodeId, nextNode, applyingRealtimeUpdate) => {
      assert.equal(applyingRealtimeUpdate, true, `${activeStep} must be an inbound commit`);
      receiverEffects.inboundCommits += 1;
      if (nextNode) nodeById.set(nodeId, nextNode);
      else nodeById.delete(nodeId);
      return true;
    },
    publish: (surface, documentContentRevision) => {
      publications.push({
        step: activeStep,
        surface,
        snapshot: receiverSurfaceSnapshot({
          nodeById,
          state,
          documentContentRevision,
        }),
      });
    },
  });
  const receiverUndo = new Y.UndoManager(receiverNodes, {
    trackedOrigins: new Set(['viewer-node']),
  });
  receiverDoc.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') {
      receiverEffects.outbox += 1;
    }
  });
  const authorUndo = new Y.UndoManager(authorNodes, {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });

  const applyStep = (step, mutation) => {
    const before = invariantReceiverState();
    activeStep = step;
    mutation();
    authorUndo.stopCapturing();
    syncPeerUpdate(authorDoc, receiverDoc);
    assert.deepEqual(invariantReceiverState(), before, `${step} changed receiver navigation state`);
    const snapshot = receiverSurfaceSnapshot({
      nodeById,
      state,
      documentContentRevision: runtime.documentContentRevision(),
    });
    assertAtomicPublication(publications, step, snapshot);
    assert.equal(runtime.sceneGraphView(), null, `${step} left the scene graph cache live`);
    return snapshot;
  };

  const created = applyStep('create', () => {
    mutateAuthorNode(authorDoc, authorNodes, '62:3072', (node) => ({
      ...node,
      prototypeInteractions: [...(node.prototypeInteractions || []), clone(peerInteraction)],
    }));
  });
  assert.deepEqual(
    created.canvas.wires
      .filter((wire) => wire.interactionId === peerInteraction.id)
      .map((wire) => [wire.sourceId, wire.destinationId]),
    [['62:3072', '62:3130']],
  );
  assert.equal(
    created.inspector.rows.some((row) => row.interactionId === peerInteraction.id),
    true,
  );
  assert.deepEqual(
    created.inspector.rows.map((row) => row.interactionId),
    ['107:1368', '92:1025', peerInteraction.id],
    'remote creation must append without reordering the source interactions',
  );

  state.prototypeConnectionSelection = {
    nodeId: '62:3072',
    interactionId: peerInteraction.id,
    actionIndex: 0,
  };
  state.prototypeInteractionEditor = {
    nodeId: '62:3072',
    interactionId: peerInteraction.id,
    actionIndex: 0,
    canvasAnchor: { x: 500, y: 240 },
  };
  const destinationReconnected = applyStep('destination-reconnect-editor-open', () => {
    mutateAuthorNode(authorDoc, authorNodes, '62:3072', (node) => (
      replaceInteractionDestination(node, peerInteraction.id, '62:3070')
    ));
  });
  assert.deepEqual(destinationReconnected.inspector.editor, {
    nodeId: '62:3072',
    interactionId: peerInteraction.id,
    actionIndex: 0,
    destinationId: '62:3070',
  });
  assert.deepEqual(
    destinationReconnected.inspector.rows.map((row) => row.interactionId),
    ['107:1368', '92:1025', peerInteraction.id],
    'destination reconnect must preserve source interaction ordering',
  );
  assert.equal(destinationReconnected.canvas.transformHandlesSuppressed, true);

  state.selectedId = '62:3130';
  state.selectedLayerTreeId = '62:3130';
  state.selectedLayerTreeIds = ['62:3130'];
  state.url = '#page=32-1262&node=62-3130';
  state.prototypeConnectionSelection = null;
  state.prototypeInteractionEditor = null;
  const targetSelected = applyStep('destination-reconnect-target-selected', () => {
    mutateAuthorNode(authorDoc, authorNodes, '62:3072', (node) => (
      replaceInteractionDestination(node, peerInteraction.id, '62:3130')
    ));
  });
  assert.deepEqual(
    targetSelected.canvas.wires
      .filter((wire) => wire.interactionId === peerInteraction.id)
      .map((wire) => [wire.sourceId, wire.destinationId, wire.relationship]),
    [['62:3072', '62:3130', 'incoming']],
  );

  state.selectedId = '62:3072';
  state.selectedLayerTreeId = '62:3072';
  state.selectedLayerTreeIds = ['62:3072'];
  state.url = '#page=32-1262&node=62-3072';
  state.prototypeConnectionSelection = {
    nodeId: '62:3072',
    interactionId: peerInteraction.id,
    actionIndex: 0,
  };
  state.prototypeInteractionEditor = {
    nodeId: '62:3072',
    interactionId: peerInteraction.id,
    actionIndex: 0,
    canvasAnchor: { x: 500, y: 240 },
  };
  const sourceReconnected = applyStep('source-reconnect-editor-open', () => {
    mutateAuthorNodes(authorDoc, authorNodes, [
      {
        nodeId: '62:3072',
        mutate: (node) => ({
          ...node,
          prototypeInteractions: (node.prototypeInteractions || [])
            .filter((interaction) => interaction.id !== peerInteraction.id),
        }),
      },
      {
        nodeId: '62:3101',
        mutate: (node) => ({
          ...node,
          prototypeInteractions: [
            ...(node.prototypeInteractions || []),
            {
              ...clone(peerInteraction),
              actions: [{
                ...peerInteraction.actions[0],
                destinationId: '62:3130',
              }],
            },
          ],
        }),
      },
    ]);
  });
  assert.equal(state.prototypeConnectionSelection, null);
  assert.equal(state.prototypeInteractionEditor, null);
  assert.equal(sourceReconnected.canvas.transformHandlesSuppressed, false);
  assert.equal(
    sourceReconnected.canvas.wires.some((wire) => wire.interactionId === peerInteraction.id),
    false,
  );
  assert.deepEqual(
    nodeById.get('62:3072').prototypeInteractions.map((interaction) => interaction.id),
    ['107:1368', '92:1025'],
    'source reconnect must remove only the moved interaction from the old source',
  );
  assert.deepEqual(
    nodeById.get('62:3101').prototypeInteractions.map((interaction) => interaction.id),
    ['92:1026', peerInteraction.id],
    'source reconnect must append after the new source authored interactions',
  );

  state.selectedId = '62:3101';
  state.selectedLayerTreeId = '62:3101';
  state.selectedLayerTreeIds = ['62:3101'];
  state.url = '#page=32-1262&node=62-3101';
  state.prototypeConnectionSelection = {
    nodeId: '62:3101',
    interactionId: peerInteraction.id,
    actionIndex: 0,
  };
  state.prototypeInteractionEditor = {
    nodeId: '62:3101',
    interactionId: peerInteraction.id,
    actionIndex: 0,
  };
  const deleted = applyStep('delete-editor-open', () => {
    mutateAuthorNode(authorDoc, authorNodes, '62:3101', (node) => ({
      ...node,
      prototypeInteractions: (node.prototypeInteractions || [])
        .filter((interaction) => interaction.id !== peerInteraction.id),
    }));
  });
  assert.equal(state.prototypeConnectionSelection, null);
  assert.equal(state.prototypeInteractionEditor, null);
  assert.equal(deleted.canvas.transformHandlesSuppressed, false);
  assert.equal(
    deleted.inspector.rows.some((row) => row.interactionId === peerInteraction.id),
    false,
  );
  assert.deepEqual(
    deleted.inspector.rows.map((row) => row.interactionId),
    ['92:1026'],
  );

  const undoDelete = applyStep('author-undo-delete', () => {
    authorUndo.undo();
  });
  assert.equal(
    undoDelete.inspector.rows.some((row) => row.interactionId === peerInteraction.id),
    true,
  );
  assert.equal(
    undoDelete.canvas.wires.some((wire) => wire.interactionId === peerInteraction.id),
    true,
  );
  assert.deepEqual(
    undoDelete.inspector.rows.map((row) => row.interactionId),
    ['92:1026', peerInteraction.id],
  );
  const redoDelete = applyStep('author-redo-delete', () => {
    authorUndo.redo();
  });
  assert.equal(
    redoDelete.inspector.rows.some((row) => row.interactionId === peerInteraction.id),
    false,
  );
  assert.equal(
    redoDelete.canvas.wires.some((wire) => wire.interactionId === peerInteraction.id),
    false,
  );
  assert.deepEqual(
    redoDelete.inspector.rows.map((row) => row.interactionId),
    ['92:1026'],
  );

  assert.deepEqual(receiverUndo.undoStack, []);
  assert.deepEqual(receiverUndo.redoStack, []);
  assert.deepEqual(receiverEffects, {
    history: 0,
    persistence: 0,
    outbox: 0,
    inboundCommits: 8,
  });
  assert.equal(
    runtime.documentContentRevision(),
    37,
    'seven inbound author transactions must publish seven receiver revisions',
  );

  const reloadDoc = new Y.Doc();
  syncPeerUpdate(authorDoc, reloadDoc, 'remote-reload');
  const staleSource = clone(fixtureNodes.find((node) => node.id === '62:3101'));
  staleSource.prototypeInteractions = [
    ...(staleSource.prototypeInteractions || []),
    {
      ...clone(peerInteraction),
      actions: [{ ...peerInteraction.actions[0], destinationId: '62:3130' }],
    },
  ];
  const reloadNodeById = new Map(
    fixtureNodes.map((node) => [node.id, node.id === staleSource.id ? staleSource : clone(node)]),
  );
  const reloadState = {
    ...clone(state),
    prototypeConnectionSelection: null,
    prototypeInteractionEditor: null,
  };
  rejectRetiredPrototypePresentation(reloadState);
  const reloadRuntime = injectedRealtimePrototypeReceiver({
    nodeById: reloadNodeById,
    initialNodeById,
    rt: { nodes: reloadDoc.getMap('nodes') },
    state: reloadState,
    commitNodeRecord: (nodeId, nextNode, applyingRealtimeUpdate) => {
      assert.equal(applyingRealtimeUpdate, true);
      if (nextNode) reloadNodeById.set(nodeId, nextNode);
      else reloadNodeById.delete(nodeId);
      return true;
    },
    publish: () => {},
  });
  reloadRuntime.applySnapshot(reloadDoc.getMap('nodes'));
  assert.equal(
    interactionById(reloadNodeById.get('62:3101'), peerInteraction.id),
    null,
    'authoritative reload snapshot must replace the stale persisted connection',
  );
});

test('prototype realtime owner reconciles transient state before one receiver repaint', () => {
  const observerSource = sourceBetween(
    'rt.nodes.observeDeep((events) => {',
    'rt.meta.observeDeep((events) => {',
  );
  assert.match(
    observerSource,
    /for \(const key of (?:touched|Array\.from\(touched\))\)[\s\S]*?applyRealtimeNodeEntry[\s\S]*?reconcilePrototypeInteractionStateAfterHistoryRestore\(\);[\s\S]*?clearDerivedNodeCaches[\s\S]*?renderSidebarPanel\(\)[\s\S]*?renderCanvas\(false,/,
  );
  assert.doesNotMatch(
    observerSource,
    /persistLocalScene|pushLocalHistorySnapshot|mirrorNodeMutationToRealtime/,
  );
  const recoverySource = sourceBetween(
    'const recoveredDocumentEntries = Array.from(persistedDocumentChangedNodeIds)',
    'const initialFileName = rt.meta.get',
  );
  assert.match(
    recoverySource,
    /ordinaryRecoveredEntries\.forEach[\s\S]*?if \(!nodeId \|\| rt\.nodes\.has\(nodeId\)\) return;[\s\S]*?applyRealtimeNodeEntry\(nodeId, undefined\)/,
  );
});
