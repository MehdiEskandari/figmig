import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
  prototypePlaybackReloadRouteDecision,
  prototypePlaybackReloadStorageKey,
} from './prototype-playback-reload-state.js';

test('an explicit page or starting-frame route supersedes stale Present continuity', () => {
  const snapshot = {
    startFrameId: 'chapters-frame',
    frameId: 'chapters-frame-2',
  };
  assert.equal(prototypePlaybackReloadRouteDecision(snapshot, {
    requestedPageId: 'chapters-page',
    requestedStartFrameId: 'chapters-frame',
    snapshotPageId: 'chapters-page',
  }), 'restore');
  assert.equal(prototypePlaybackReloadRouteDecision(snapshot, {
    requestedPageId: 'do-more-page',
    requestedStartFrameId: 'do-more-frame',
    snapshotPageId: 'chapters-page',
  }), 'restart');
  assert.equal(prototypePlaybackReloadRouteDecision(snapshot, {
    requestedPageId: 'chapters-page',
    requestedStartFrameId: 'another-start-frame',
    snapshotPageId: 'chapters-page',
  }), 'restart');
  assert.equal(prototypePlaybackReloadRouteDecision(snapshot), 'restore');
});

test('Present runtime survives a hard-reload JSON round trip without replaying transitions', () => {
  const sourceState = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackContentScaling: 'responsive',
    prototypePlaybackShowDeviceFrame: false,
    prototypePlaybackStartFrameId: '62:3070',
    prototypePlaybackFrameId: '62:3130',
    prototypePlaybackHistory: ['62:3070', '62:3100', '62:3130'],
    prototypePlaybackSwaps: new Map([['video-instance', 'playing-variant']]),
    prototypePlaybackOverlays: [{
      id: 'prototype-overlay-before-reload',
      destinationId: 'overlay-frame',
      sourceNodeId: 'overlay-trigger',
      transitionPending: true,
      settings: { positionType: 'CENTER' },
      action: { navigationType: 'OVERLAY', transitionType: 'DISSOLVE' },
    }],
    prototypePlaybackVariableValues: new Map([
      ['video-state', { resolvedType: 'STRING', value: 'playing' }],
    ]),
    prototypePlaybackVariableModes: new Map([
      ['prototype-page', new Map([['theme-collection', 'dark-mode']])],
    ]),
  };
  const scrollOffsets = new Map([
    ['feed-frame', { x: 0, y: 184.5 }],
  ]);
  const sharedScrollOffsets = new Map([
    ['Feed[0]/Cards[0]', { x: 0, y: 184.5 }],
  ]);
  const mediaRuntimeState = new Map([
    ['video-node', {
      currentTime: 12.75,
      duration: 42,
      ended: false,
      paused: false,
      muted: true,
      playbackRate: 1.25,
    }],
  ]);

  const serialized = JSON.stringify(createPrototypePlaybackReloadSnapshot({
    state: sourceState,
    scrollOffsets,
    sharedScrollOffsets,
    mediaRuntimeState,
  }));
  const parsed = parsePrototypePlaybackReloadSnapshot(serialized, {
    hasFrame: (nodeId) => ['62:3070', '62:3100', '62:3130'].includes(nodeId),
    hasNode: (nodeId) => [
      'video-instance',
      'playing-variant',
      'overlay-frame',
      'video-node',
    ].includes(nodeId),
    hasPage: (pageId) => pageId === 'prototype-page',
    hasVariable: (variableId) => variableId === 'video-state',
    hasVariableCollection: (collectionId) => collectionId === 'theme-collection',
  });
  const restoredState = {};
  const restoredScrollOffsets = new Map();
  const restoredSharedScrollOffsets = new Map();
  const restoredMediaRuntimeState = new Map();

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: restoredScrollOffsets,
    sharedScrollOffsets: restoredSharedScrollOffsets,
    mediaRuntimeState: restoredMediaRuntimeState,
  }), true);
  assert.deepEqual(restoredState.prototypePlaybackHistory, [
    '62:3070',
    '62:3100',
    '62:3130',
  ]);
  assert.equal(restoredState.prototypePlaybackFrameId, '62:3130');
  assert.equal(restoredState.prototypePlaybackContentScaling, 'responsive');
  assert.equal(restoredState.prototypePlaybackShowDeviceFrame, false);
  assert.equal(restoredState.prototypePlaybackSwaps.get('video-instance'), 'playing-variant');
  assert.equal(restoredState.prototypePlaybackOverlays[0].destinationId, 'overlay-frame');
  assert.equal(restoredState.prototypePlaybackOverlays[0].transitionPending, false);
  assert.deepEqual(restoredScrollOffsets.get('feed-frame'), { x: 0, y: 184.5 });
  assert.deepEqual(
    restoredSharedScrollOffsets.get('Feed[0]/Cards[0]'),
    { x: 0, y: 184.5 },
  );
  assert.deepEqual(restoredMediaRuntimeState.get('video-node'), {
    currentTime: 12.75,
    duration: 42,
    ended: false,
    paused: false,
    muted: true,
    playbackRate: 1.25,
  });
  assert.deepEqual(
    restoredState.prototypePlaybackVariableValues.get('video-state'),
    { resolvedType: 'STRING', value: 'playing' },
  );
  assert.equal(
    restoredState.prototypePlaybackVariableModes
      .get('prototype-page')
      .get('theme-collection'),
    'dark-mode',
  );
});

test('hard reload drops only the transient While-hovering swap', () => {
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: 'chapter-frame',
      prototypePlaybackFrameId: 'chapter-frame',
      prototypePlaybackHistory: ['chapter-frame'],
      prototypePlaybackSwaps: new Map([
        ['chapter-nav', 'chapter-hovered'],
        ['persistent-toggle', 'toggle-on'],
      ]),
      prototypePlaybackHoveredNode: {
        id: 'chapter-nav',
        type: 'INSTANCE',
        prototypeInteractions: [{
          event: { interactionType: 'ON_HOVER' },
          actions: [{
            navigationType: 'SWAP_STATE',
            destinationId: 'chapter-hovered',
          }],
        }],
      },
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });

  assert.deepEqual(snapshot.swaps, [['persistent-toggle', 'toggle-on']]);
});

test('hard reload preserves a hovered swap not owned by While-hovering', () => {
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: 'toggle-frame',
      prototypePlaybackFrameId: 'toggle-frame',
      prototypePlaybackHistory: ['toggle-frame'],
      prototypePlaybackSwaps: new Map([['toggle', 'toggle-on']]),
      prototypePlaybackHoveredNode: {
        id: 'toggle',
        type: 'INSTANCE',
        prototypeInteractions: [{
          event: { interactionType: 'ON_CLICK' },
          actions: [{
            navigationType: 'SWAP_STATE',
            destinationId: 'toggle-on',
          }],
        }],
      },
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });

  assert.deepEqual(snapshot.swaps, [['toggle', 'toggle-on']]);
});

test('reload state fails closed for another document or a malformed version', () => {
  const candidate = {
    version: 1,
    active: true,
    mode: 'present',
    startFrameId: 'missing-frame',
    frameId: 'missing-frame',
  };
  assert.equal(parsePrototypePlaybackReloadSnapshot(candidate, {
    hasFrame: () => false,
  }), null);
  assert.equal(parsePrototypePlaybackReloadSnapshot({
    ...candidate,
    version: 2,
  }), null);
  assert.equal(parsePrototypePlaybackReloadSnapshot('{broken'), null);
});

test('inactive editor state is not persisted and storage keys remain document-scoped', () => {
  assert.equal(createPrototypePlaybackReloadSnapshot({
    state: { prototypePlaybackActive: false },
  }), null);
  assert.equal(
    prototypePlaybackReloadStorageKey('document:videos-fixture'),
    'figma-viewer:prototype-playback:document:videos-fixture',
  );
});

test('Videos STATE-001 direct and matching-path scroll offsets survive hard reload', () => {
  const firstScrollOwnerId = 'virtual:557:1770:453:2266';
  const secondScrollOwnerId = 'virtual:557:1819:453:2266';
  const matchingPathKey = 'videos-state-001:Landing/Scrolling homepage[0]';
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '557:1757',
      prototypePlaybackFrameId: '557:1806',
      prototypePlaybackHistory: ['557:1757', '557:1806'],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map([
      [firstScrollOwnerId, { x: 0, y: -400 }],
      [secondScrollOwnerId, { x: 0, y: -401 }],
    ]),
    sharedScrollOffsets: new Map([
      [matchingPathKey, { x: 0, y: -401 }],
    ]),
    mediaRuntimeState: new Map(),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(snapshot),
    {
      hasFrame: (nodeId) => ['557:1757', '557:1806'].includes(nodeId),
    },
  );
  const restoredState = {};
  const restoredDirectOffsets = new Map();
  const restoredSharedOffsets = new Map();

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: restoredDirectOffsets,
    sharedScrollOffsets: restoredSharedOffsets,
    mediaRuntimeState: new Map(),
  }), true);
  assert.deepEqual(restoredState.prototypePlaybackHistory, [
    '557:1757',
    '557:1806',
  ]);
  assert.deepEqual(
    restoredDirectOffsets.get(firstScrollOwnerId),
    { x: 0, y: -400 },
  );
  assert.deepEqual(
    restoredDirectOffsets.get(secondScrollOwnerId),
    { x: 0, y: -401 },
  );
  assert.deepEqual(
    restoredSharedOffsets.get(matchingPathKey),
    { x: 0, y: -401 },
  );
});

test('Videos STATE-003 click-owned variant state survives leave, return, and hard reload', { skip: !hasFixture(new URL('../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const fixture = JSON.parse(await readFile(new URL(
    '../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json',
    import.meta.url,
  ), 'utf8'));
  const fixtureNodeById = new Map(
    fixture.nodes.map((node) => [String(node.id), node]),
  );
  const sourceInstance = fixtureNodeById.get('524:1748');
  const sourceFrame = fixtureNodeById.get('524:1753');
  const awayFrame = fixtureNodeById.get('1045:2265');
  const baselineVariant = fixtureNodeById.get('451:2372');
  const pausedVariant = fixtureNodeById.get('451:2394');
  const outbound = sourceInstance?.prototypeInteractions?.[0]?.actions?.[0];
  const reverse = pausedVariant?.prototypeInteractions?.[0]?.actions?.[0];

  assert.deepEqual({
    instance: sourceInstance?.id,
    frame: sourceFrame?.id,
    baseline: sourceInstance?.symbolId,
    destination: outbound?.destinationId,
    navigationType: outbound?.navigationType,
    transitionType: outbound?.transitionType,
    duration: outbound?.transitionDuration,
    easingType: outbound?.easingType,
    easingFunction: outbound?.easingFunction,
    reverseDestination: reverse?.destinationId,
  }, {
    instance: '524:1748',
    frame: '524:1753',
    baseline: '451:2372',
    destination: '451:2394',
    navigationType: 'SWAP_STATE',
    transitionType: 'SMART_ANIMATE',
    duration: 0.3,
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.8, 0, 0.2, 1],
    reverseDestination: '451:2372',
  });
  assert.equal(baselineVariant?.parentId, pausedVariant?.parentId);
  assert.equal(awayFrame?.type, 'FRAME');

  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: sourceFrame.id,
      prototypePlaybackFrameId: sourceFrame.id,
      prototypePlaybackHistory: [
        sourceFrame.id,
        awayFrame.id,
        sourceFrame.id,
      ],
      prototypePlaybackSwaps: new Map([
        [sourceInstance.id, pausedVariant.id],
      ]),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(snapshot),
    {
      hasFrame: (nodeId) => ['524:1753', '1045:2265'].includes(nodeId),
      hasNode: (nodeId) => fixtureNodeById.has(nodeId),
    },
  );
  const restoredState = {};

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.deepEqual(restoredState.prototypePlaybackHistory, [
    '524:1753',
    '1045:2265',
    '524:1753',
  ]);
  assert.equal(
    restoredState.prototypePlaybackSwaps.get('524:1748'),
    '451:2394',
  );
});

test('nested interactive-component virtual state survives hard reload', async () => {
  const virtualNestedInstanceId = 'virtual:outer-player-instance:nested-toggle-master';
  const siblingVirtualNestedInstanceId = 'virtual:sibling-player-instance:nested-toggle-master';
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: 'player-frame',
      prototypePlaybackFrameId: 'player-frame',
      prototypePlaybackHistory: ['player-frame'],
      prototypePlaybackSwaps: new Map([
        [virtualNestedInstanceId, 'nested-toggle-on'],
        [siblingVirtualNestedInstanceId, 'nested-toggle-off'],
      ]),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  const serialized = JSON.stringify(snapshot);
  const parseOptions = {
    hasFrame: (nodeId) => nodeId === 'player-frame',
    hasNode: (nodeId) => (
      nodeId === 'nested-toggle-on'
      || nodeId === 'nested-toggle-off'
    ),
  };

  const decodedOnly = parsePrototypePlaybackReloadSnapshot(
    serialized,
    parseOptions,
  );
  assert.deepEqual(
    decodedOnly.swaps,
    [],
    'a materialized nested instance is not a decoded document node',
  );

  const parsed = parsePrototypePlaybackReloadSnapshot(serialized, {
    ...parseOptions,
    hasSwapInstance: (nodeId) => (
      parseOptions.hasNode(nodeId)
      || String(nodeId).startsWith('virtual:')
    ),
  });
  const restoredState = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.equal(
    restoredState.prototypePlaybackSwaps.get(virtualNestedInstanceId),
    'nested-toggle-on',
  );
  assert.equal(
    restoredState.prototypePlaybackSwaps.get(siblingVirtualNestedInstanceId),
    'nested-toggle-off',
    'nested state stays isolated by the outer instance identity',
  );

  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  assert.match(
    viewerSource,
    /hasSwapInstance:\s*\(nodeId\)\s*=>\s*\{[\s\S]*?nodeById\.has\(normalizedId\)[\s\S]*?normalizedId\.startsWith\('virtual:'\)/,
    'the assembled reload path must admit deterministic materialized instance owners',
  );
});
