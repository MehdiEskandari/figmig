import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  prototypeVideoHandoffTime,
  prototypeVideoRuntimeForDestination,
  prototypeVideoRuntimePlaybackState,
  prototypeVideoStateHandoffAllowed,
  prototypeVideoStateMatchKey,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const videosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const nodesById = new Map(
  videosManifest.nodes.map((node) => [String(node.id), node]),
);
const childrenById = new Map();
for (const node of videosManifest.nodes) {
  const parentId = String(node.parentId || '');
  if (!parentId) continue;
  const childIds = childrenById.get(parentId) || [];
  childIds.push(String(node.id));
  childrenById.set(parentId, childIds);
}
const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

function videoRef(node) {
  return (node?.fills || []).find((paint) => paint?.type === 'VIDEO')?.videoRef || '';
}

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} must exist`);
  const next = viewerSource.indexOf('\n    function ', start + 1);
  return viewerSource.slice(start, next >= 0 ? next : undefined);
}

test('VIDEO-003 exact Videos Smart Animate pair shares one decoded video identity', () => {
  const sourceVideo = nodesById.get('1045:2262');
  const destinationVideo = nodesById.get('1045:2266');
  const destinationPlayButton = nodesById.get('1045:2274');
  const action = sourceVideo.prototypeInteractions[0].actions[0];
  const reverseAction = destinationPlayButton.prototypeInteractions[0].actions[0];
  const getNodeById = (id) => nodesById.get(String(id)) || null;
  const getChildrenById = (id) => childrenById.get(String(id)) || [];
  const sourceKey = prototypeVideoStateMatchKey({
    node: sourceVideo,
    frameId: '1045:2261',
    videoRef: videoRef(sourceVideo),
    getNodeById,
    getChildrenById,
  });
  const destinationKey = prototypeVideoStateMatchKey({
    node: destinationVideo,
    frameId: '1045:2265',
    videoRef: videoRef(destinationVideo),
    getNodeById,
    getChildrenById,
  });

  assert.equal(sourceVideo.name, 'video');
  assert.equal(destinationVideo.name, sourceVideo.name);
  assert.equal(videoRef(destinationVideo), videoRef(sourceVideo));
  assert.equal(action.destinationId, '1045:2265');
  assert.equal(action.transitionType, 'SMART_ANIMATE');
  assert.equal(action.transitionDuration, 0.3);
  assert.equal(action.resetVideoPosition, false);
  assert.equal(destinationPlayButton.type, 'REGULAR_POLYGON');
  assert.equal(destinationPlayButton.rotation, 90);
  assert.equal(reverseAction.destinationId, '1045:2261');
  assert.equal(reverseAction.transitionType, 'SMART_ANIMATE');
  assert.equal(reverseAction.transitionDuration, 0.5);
  assert.equal(reverseAction.resetVideoPosition, false);
  assert.equal(prototypeVideoStateHandoffAllowed(action), true);
  assert.equal(sourceKey, destinationKey);
  assert.deepEqual(JSON.parse(sourceKey), [
    videoRef(sourceVideo),
    [['video', 0]],
  ]);

  assert.notEqual(
    prototypeVideoStateMatchKey({
      node: { ...destinationVideo, name: 'renamed video' },
      frameId: '1045:2265',
      videoRef: videoRef(destinationVideo),
      getNodeById,
      getChildrenById,
    }),
    sourceKey,
  );
  assert.equal(prototypeVideoHandoffTime({ currentTime: 12.75 }, 0, 42), 12.75);
  assert.equal(prototypeVideoHandoffTime({ currentTime: 48 }, 0, 42), 42);
  assert.deepEqual(
    prototypeVideoRuntimePlaybackState(null, destinationVideo.videoPlayback),
    {
      paused: true,
      muted: false,
      playbackRate: 1,
    },
  );
  const bindOwners = functionSource('bindPrototypePlaybackMediaOwners');
  assert.match(
    bindOwners,
    /prototypeVideoRuntimeForDestination\(\{[\s\S]*?handoff,[\s\S]*?retainedRuntime: activeRetainedRuntime,[\s\S]*?playback,[\s\S]*?\}\)/,
  );
  assert.equal(prototypeVideoRuntimeForDestination({
    handoff: { paused: false, muted: true, playbackRate: 1.25 },
    playback: destinationVideo.videoPlayback,
  }), null);
  assert.match(
    functionSource('vectorRenderableWorldRect'),
    /sceneDocumentAffineRectWorldBounds\(\s*node\.absoluteTransform,\s*localRect,/,
  );
});

test('VIDEO-003 reset-video Smart Animate fixture clears instead of handing off', () => {
  const resetSource = nodesById.get('1534:2770');
  const resetAction = resetSource.prototypeInteractions[0].actions[0];
  const applyAction = functionSource('applyPrototypePlaybackAction');

  assert.equal(resetSource.name, 'Component 7/play');
  assert.equal(resetAction.destinationId, '1534:2762');
  assert.equal(resetAction.navigationType, 'SWAP_STATE');
  assert.equal(resetAction.transitionType, 'SMART_ANIMATE');
  assert.equal(resetAction.resetVideoPosition, true);
  assert.equal(prototypeVideoStateHandoffAllowed(resetAction), false);
  assert.ok(
    applyAction.indexOf('resetPrototypePlaybackMediaOwners();')
      < applyAction.indexOf('preparePrototypePlaybackVideoStateHandoff(action, instanceId);'),
    'reset must clear retained video state before a variant handoff is considered',
  );
});

test('VIDEO-003 history, reload, and Restart preserve then explicitly clear progress', () => {
  const sourceVideo = nodesById.get('1045:2262');
  const destinationVideo = nodesById.get('1045:2266');
  const mediaRuntimeState = new Map([
    [sourceVideo.id, {
      currentTime: 5,
      duration: 42,
      ended: false,
      paused: false,
      muted: false,
      playbackRate: 1,
    }],
    [destinationVideo.id, {
      currentTime: 12.75,
      duration: 42,
      ended: false,
      paused: false,
      muted: true,
      playbackRate: 1.25,
    }],
  ]);
  const serialized = JSON.stringify(createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '1045:2261',
      prototypePlaybackFrameId: '1045:2265',
      prototypePlaybackHistory: ['1045:2261', '1045:2265'],
      prototypePlaybackHistoryIndex: 1,
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState,
  }));
  const snapshot = parsePrototypePlaybackReloadSnapshot(serialized, {
    hasFrame: (id) => ['1045:2261', '1045:2265'].includes(id),
    hasNode: (id) => [sourceVideo.id, destinationVideo.id].includes(id),
  });
  const restoredState = {};
  const restoredMedia = new Map();

  assert.equal(applyPrototypePlaybackReloadSnapshot(snapshot, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: restoredMedia,
  }), true);
  assert.equal(restoredState.prototypePlaybackHistoryIndex, 1);
  assert.equal(restoredMedia.get(sourceVideo.id).currentTime, 5);
  assert.equal(restoredMedia.get(destinationVideo.id).currentTime, 12.75);

  const navigate = functionSource('navigatePrototypePlaybackToFrame');
  assert.ok(
    navigate.indexOf('shareMatchingVideoState: true')
      < navigate.indexOf('state.prototypePlaybackFrameId = frame.id;'),
    'history navigation must capture matching video state before publishing the frame',
  );
  const restart = functionSource('restartPrototypePlayback');
  assert.ok(
    restart.indexOf('resetPrototypePlaybackMediaOwners();')
      < restart.indexOf('navigatePrototypePlaybackToFrame(frame, { pushHistory: false })'),
    'Restart must clear retained progress before returning to the start frame',
  );
});
