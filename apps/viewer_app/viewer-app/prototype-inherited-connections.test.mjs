import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, renderPrototypeComponent } from './prototype-react-render-test-support.mjs';

import {
  partitionPrototypeInstanceInteractions,
  resolvePrototypeInstanceInteractions,
} from './prototype-playback-utils.js';
import {
  detachedRecordsFromMaterializedInstance,
} from './component-detach-records.js';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const fixtureManifestUrl = new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
);
const fixtureManifest = JSON.parse(await readFile(fixtureManifestUrl, 'utf8'));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

const fixtureNodes = new Map(
  fixtureManifest.nodes.map((node) => [String(node.id), node]),
);
const instance = fixtureNodes.get('1499:2732');
const initialSource = fixtureNodes.get('1499:2674');
const sourceVariantDestination = fixtureNodes.get('1499:2672');
const inheritedInteractionId = '1499:2729';
const instanceOwnedInteractionId = '1499:2805';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function sourceWithDuration(duration) {
  const source = clone(initialSource);
  source.prototypeInteractions[0].actions[0].transitionDuration = duration;
  return source;
}

function resolve(instanceNode, currentSource, baselineSource = initialSource) {
  return resolvePrototypeInstanceInteractions(
    instanceNode,
    (id) => String(id) === String(currentSource?.id) ? currentSource : null,
    (id) => String(id) === String(baselineSource?.id) ? baselineSource : null,
  );
}

function interactionById(interactions, interactionId) {
  return interactions.find((interaction) => String(interaction?.id) === interactionId);
}

function writeNode(rootMap, node) {
  return writeSharedRecord(rootMap, node.id, node, {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  });
}

function sync(source, destination, origin = 'remote') {
  Y.applyUpdateV2(
    destination,
    Y.encodeStateAsUpdateV2(source, Y.encodeStateVector(destination)),
    origin,
  );
}

test('Videos fixture locks same-page inherited Change-to plus instance-owned media action', () => {
  assert.ok(instance);
  assert.ok(initialSource);
  assert.equal(instance.type, 'INSTANCE');
  assert.equal(instance.symbolId, initialSource.id);
  assert.equal(instance.pageId, initialSource.pageId);
  assert.equal(initialSource.type, 'SYMBOL');
  assert.deepEqual(initialSource.variantProps, [{
    defId: '4231718343:2307028244',
    value: 'Pause',
  }]);
  assert.equal(sourceVariantDestination?.type, 'SYMBOL');
  assert.equal(sourceVariantDestination?.parentId, initialSource.parentId);
  assert.deepEqual(sourceVariantDestination?.variantProps, [{
    defId: '4231718343:2307028244',
    value: 'Play',
  }]);

  const groups = partitionPrototypeInstanceInteractions(
    instance,
    (id) => fixtureNodes.get(String(id)) || null,
    (id) => fixtureNodes.get(String(id)) || null,
  );
  assert.deepEqual(
    groups.own.map((interaction) => interaction.id),
    [instanceOwnedInteractionId],
  );
  assert.deepEqual(
    groups.inherited.map((interaction) => interaction.id),
    [inheritedInteractionId],
  );
  assert.deepEqual(groups.inherited[0].event, { interactionType: 'ON_CLICK' });
  assert.equal(groups.inherited[0].actions[0].navigationType, 'SWAP_STATE');
  assert.equal(groups.inherited[0].actions[0].destinationId, '1499:2672');
  assert.equal(groups.own[0].actions[0].mediaAction, 'TOGGLE_PLAY_PAUSE');
});

test('Videos corpus has twelve same-page inherited instance pairs and no nested interactive positive', () => {
  const positives = fixtureManifest.nodes.flatMap((candidate) => {
    if (String(candidate?.type || '').toUpperCase() !== 'INSTANCE' || !candidate.symbolId) {
      return [];
    }
    const source = fixtureNodes.get(String(candidate.symbolId));
    if (!source || String(source.pageId) !== String(candidate.pageId)) {
      return [];
    }
    const sourceInteractionIds = new Set(
      (source.prototypeInteractions || []).map((interaction) => String(interaction?.id || '')),
    );
    const inheritedIds = (candidate.prototypeInteractions || [])
      .map((interaction) => String(interaction?.id || ''))
      .filter((interactionId) => interactionId && sourceInteractionIds.has(interactionId));
    return inheritedIds.length ? [{ candidate, source, inheritedIds }] : [];
  });
  const nestedPositives = positives.filter(({ candidate }) => {
    let parent = fixtureNodes.get(String(candidate.parentId));
    const visited = new Set();
    while (parent?.id && !visited.has(String(parent.id))) {
      visited.add(String(parent.id));
      if (String(parent.type || '').toUpperCase() === 'INSTANCE') return true;
      parent = fixtureNodes.get(String(parent.parentId));
    }
    return false;
  });

  assert.equal(positives.length, 12);
  assert.ok(positives.every(({ source }) => (
    source.type === 'SYMBOL'
    && Array.isArray(source.variantProps)
    && source.variantProps.length > 0
  )));
  assert.deepEqual(nestedPositives, []);
});

test('unchanged decoded copies follow current main-component connections without losing instance extras', () => {
  const currentSource = sourceWithDuration(0.61);
  const resolved = resolve(instance, currentSource);

  assert.equal(
    interactionById(resolved, inheritedInteractionId)
      .actions[0].transitionDuration,
    0.61,
  );
  assert.equal(
    interactionById(resolved, instanceOwnedInteractionId)
      .actions[0].mediaAction,
    'TOGGLE_PLAY_PAUSE',
  );
  assert.equal(
    instance.prototypeInteractions[0].actions[0].transitionDuration,
    0.25,
    'resolution must not rewrite the decoded instance record',
  );

  const addedSource = clone(currentSource);
  addedSource.prototypeInteractions.push({
    id: 'main-component-new-connection',
    event: { interactionType: 'ON_KEY_DOWN', keyCode: 13 },
    actions: [{
      destinationId: '1499:2672',
      navigationType: 'SWAP_STATE',
      connectionType: 'INTERNAL_NODE',
    }],
  });
  assert.deepEqual(
    resolve(instance, addedSource).map((interaction) => interaction.id),
    [inheritedInteractionId, instanceOwnedInteractionId, 'main-component-new-connection'],
  );
});

test('instance overrides win while removed inherited connections do not revive stale copies', () => {
  const currentSource = sourceWithDuration(0.61);
  const overriddenInstance = clone(instance);
  overriddenInstance.prototypeInteractions[0].actions[0].transitionDuration = 0.4;
  assert.equal(
    interactionById(
      resolve(overriddenInstance, currentSource),
      inheritedInteractionId,
    ).actions[0].transitionDuration,
    0.4,
  );

  const sourceWithoutConnection = {
    ...clone(currentSource),
    prototypeInteractions: [],
  };
  assert.deepEqual(
    resolve(instance, sourceWithoutConnection).map((interaction) => interaction.id),
    [instanceOwnedInteractionId],
  );
  assert.deepEqual(
    resolve(overriddenInstance, sourceWithoutConnection)
      .map((interaction) => interaction.id),
    [inheritedInteractionId, instanceOwnedInteractionId],
    'an explicit instance override survives source removal',
  );
});

test('history, reload, and Restart re-resolve from the active main-component snapshot', () => {
  const updatedSource = sourceWithDuration(0.61);
  const restoredSource = clone(initialSource);
  const reloadedInstance = JSON.parse(JSON.stringify(instance));
  const reloadedSource = JSON.parse(JSON.stringify(updatedSource));

  assert.equal(
    interactionById(resolve(instance, initialSource), inheritedInteractionId)
      .actions[0].transitionDuration,
    0.25,
  );
  assert.equal(
    interactionById(resolve(instance, updatedSource), inheritedInteractionId)
      .actions[0].transitionDuration,
    0.61,
  );
  assert.equal(
    interactionById(resolve(instance, restoredSource), inheritedInteractionId)
      .actions[0].transitionDuration,
    0.25,
  );
  assert.equal(
    interactionById(resolve(reloadedInstance, reloadedSource), inheritedInteractionId)
      .actions[0].transitionDuration,
    0.61,
  );
  assert.equal(
    interactionById(resolve(reloadedInstance, reloadedSource), inheritedInteractionId)
      .actions[0].transitionDuration,
    0.61,
    'Restart creates a fresh materialization from the same active document state',
  );
});

test('detach freezes the current inherited fixture state while severing only the outer component link', () => {
  const currentSource = sourceWithDuration(0.61);
  const effectiveInstance = {
    ...clone(instance),
    prototypeInteractions: resolve(instance, currentSource),
  };
  const materializedRoot = {
    ...clone(currentSource),
    id: 'virtual:1499:2732:root',
    virtualSymbolRoot: true,
  };
  const detached = detachedRecordsFromMaterializedInstance({
    instance: effectiveInstance,
    materialized: [materializedRoot],
    createNodeId: () => 'unused-child-id',
    masterName: currentSource.name,
  });
  const detachedRoot = detached.find((record) => record.id === instance.id);

  assert.ok(detachedRoot);
  assert.equal(detachedRoot.type, 'FRAME');
  assert.equal('symbolId' in detachedRoot, false);
  assert.equal(
    interactionById(detachedRoot.prototypeInteractions, inheritedInteractionId)
      .actions[0].transitionDuration,
    0.61,
  );
  assert.equal(
    interactionById(detachedRoot.prototypeInteractions, instanceOwnedInteractionId)
      .actions[0].mediaAction,
    'TOGGLE_PLAY_PAUSE',
  );

  currentSource.prototypeInteractions[0].actions[0].transitionDuration = 0.9;
  assert.equal(
    interactionById(detachedRoot.prototypeInteractions, inheritedInteractionId)
      .actions[0].transitionDuration,
    0.61,
    'the regular detached frame no longer follows later main-component changes',
  );
});

test('realtime source-only updates reach receiver and reload without rewriting the instance', () => {
  const author = new Y.Doc();
  const receiver = new Y.Doc();
  const authorNodes = author.getMap('nodes');
  writeNode(authorNodes, initialSource);
  writeNode(authorNodes, instance);
  sync(author, receiver, 'bootstrap');

  const updatedSource = sourceWithDuration(0.61);
  writeNode(authorNodes, updatedSource);
  sync(author, receiver);

  const receiverNodes = receiver.getMap('nodes');
  const receivedSource = sharedRecordToPlain(receiverNodes.get(initialSource.id));
  const receivedInstance = sharedRecordToPlain(receiverNodes.get(instance.id));
  assert.equal(
    interactionById(
      resolve(receivedInstance, receivedSource),
      inheritedInteractionId,
    ).actions[0].transitionDuration,
    0.61,
  );
  assert.deepEqual(
    receivedInstance.prototypeInteractions,
    instance.prototypeInteractions,
    'the main-component update is the only authored realtime node change',
  );

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(receiver), 'reload');
  const reloadNodes = reload.getMap('nodes');
  const reloadSource = sharedRecordToPlain(reloadNodes.get(initialSource.id));
  const reloadInstance = sharedRecordToPlain(reloadNodes.get(instance.id));
  assert.equal(
    interactionById(
      resolve(reloadInstance, reloadSource),
      inheritedInteractionId,
    ).actions[0].transitionDuration,
    0.61,
  );
});

test('Canvas, Inspector, authoring, and playback use the shared inherited resolver', () => {
  assert.match(
    viewerFunctionSource(viewerSource, 'prototypeCanvasConnectionActions'),
    /prototypeResolvedInteractions\(node\)/,
  );
  assert.match(
    viewerFunctionSource(viewerSource, 'prototypeInteractionById'),
    /prototypeResolvedInteractions\(node\)/,
  );
  assert.match(
    viewerFunctionSource(viewerSource, 'prototypeOwnedInteractionsForAuthoring'),
    /partitionPrototypeInstanceInteractions\([\s\S]*?initialNodeById/,
  );
  const updatedSource = sourceWithDuration(0.61);
  const instanceBefore = clone(instance);
  const snapshot = projectPrototypeFixture({
    page: fixtureManifest.pages.find(page => page.id === instance.pageId), node: instance,
    nodes: fixtureManifest.nodes.map(node => node.id === updatedSource.id ? updatedSource : node),
    initialNodes: fixtureManifest.nodes,
  });
  assert.deepEqual(snapshot.node.interactions.map(row => [row.id, row.inherited, row.actionLabel]), [
    [instanceOwnedInteractionId, false, 'Play/Pause'],
    [inheritedInteractionId, true, 'Change to…'],
  ]);
  const markup = renderPrototypeComponent('InspectorPrototypeInteractions', {
    node: snapshot.node, editable: snapshot.editable, command() {},
  });
  assert.match(markup, /Variant interactions/);
  assert.ok(markup.indexOf(`data-prototype-interaction-row="${instanceOwnedInteractionId}"`) < markup.indexOf('Variant interactions'));
  assert.ok(markup.indexOf('Variant interactions') < markup.indexOf(`data-prototype-interaction-row="${inheritedInteractionId}"`));
  assert.match(markup, /Change to…/);
  assert.deepEqual(instance, instanceBefore, 'the React scalar projection cannot rewrite the instance record');
  assert.match(
    viewerSource,
    /prototypeInteractions: isSymbolRoot[\s\S]*?prototypeResolvedInteractions\(targetNode, source\)/,
  );
  assert.match(
    viewerFunctionSource(viewerSource, 'materializedDetachedInstanceRecords'),
    /prototypeInteractions: prototypeResolvedInteractions\(instance\)[\s\S]*?detachedRecordsFromMaterializedInstance\(\{[\s\S]*?instance: effectiveInstance/,
  );
});
