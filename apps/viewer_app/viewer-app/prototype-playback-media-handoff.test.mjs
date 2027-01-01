import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  prototypeVideoHandoffTime,
  prototypeVideoRuntimeForDestination,
  prototypeVideoRuntimePlaybackState,
  prototypeVideoStateHandoffAllowed,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const videosManifestUrl = new URL(
  '../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json',
  import.meta.url,
);
const videosManifest = JSON.parse(readFileSync(videosManifestUrl, 'utf8'));
const videosNodesById = new Map(
  videosManifest.nodes.map((node) => [String(node.id), node]),
);
const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

test('Videos Auto play to Pause preserves progress and applies destination playback state', () => {
  const sourceFrame = videosNodesById.get('1045:2261');
  const sourceVideo = videosNodesById.get('1045:2262');
  const destinationFrame = videosNodesById.get('1045:2265');
  const destinationVideo = videosNodesById.get('1045:2266');
  const action = sourceVideo.prototypeInteractions[0].actions[0];
  const sourcePaint = sourceVideo.fills.find((paint) => paint.type === 'VIDEO');
  const destinationPaint = destinationVideo.fills.find((paint) => paint.type === 'VIDEO');

  assert.equal(sourceFrame.name, 'Auto play');
  assert.equal(destinationFrame.name, 'Pause');
  assert.equal(sourceVideo.name, destinationVideo.name);
  assert.equal(sourcePaint.videoRef, destinationPaint.videoRef);
  assert.equal(action.destinationId, destinationFrame.id);
  assert.equal(action.transitionType, 'SMART_ANIMATE');
  assert.equal(action.transitionDuration, 0.3);
  assert.equal(action.resetVideoPosition, false);
  assert.equal(sourceVideo.videoPlayback, undefined);
  assert.equal(destinationVideo.videoPlayback.autoplay, false);
  assert.equal(prototypeVideoStateHandoffAllowed(action), true);

  const handoffRuntime = {
    currentTime: 12.75,
    duration: 42,
    ended: false,
    paused: false,
    muted: true,
    playbackRate: 1.25,
  };
  assert.deepEqual(
    prototypeVideoRuntimePlaybackState(
      null,
      destinationVideo.videoPlayback,
    ),
    {
      paused: true,
      muted: false,
      playbackRate: 1,
    },
  );
  assert.equal(
    prototypeVideoHandoffTime(handoffRuntime, 0, handoffRuntime.duration),
    12.75,
  );
  assert.equal(prototypeVideoRuntimeForDestination({
    handoff: { ...handoffRuntime, preservePlaybackState: false },
    playback: destinationVideo.videoPlayback,
  }), null);
  assert.match(
    viewerSource,
    /prototypeVideoRuntimeForDestination\(\{[\s\S]*?handoff,[\s\S]*?retainedRuntime: activeRetainedRuntime,[\s\S]*?playback,[\s\S]*?\}\)/,
  );
});

test('STATE-005 shares the latest matching video progress on frame and history navigation', () => {
  const sourceVideo = videosNodesById.get('1045:2262');
  const destinationVideo = videosNodesById.get('1045:2266');
  const sourceAction = sourceVideo.prototypeInteractions[0].actions[0];
  const sourceRuntime = {
    currentTime: 5,
    duration: 42,
    ended: false,
    paused: false,
    muted: true,
    playbackRate: 1.25,
  };
  const destinationRuntime = {
    ...sourceRuntime,
    currentTime: 8.5,
    muted: false,
  };

  assert.equal(prototypeVideoStateHandoffAllowed(sourceAction), true);
  assert.equal(prototypeVideoStateHandoffAllowed({
    shareMatchingVideoState: true,
  }), true);
  assert.equal(prototypeVideoStateHandoffAllowed({
    shareMatchingVideoState: true,
    resetVideoPosition: true,
  }), false);
  assert.equal(prototypeVideoHandoffTime(sourceRuntime, 0, 42), 5);
  assert.equal(prototypeVideoHandoffTime(destinationRuntime, 0, 42), 8.5);
  assert.deepEqual(
    prototypeVideoRuntimePlaybackState(
      destinationRuntime,
      sourceVideo.videoPlayback,
    ),
    {
      paused: false,
      muted: false,
      playbackRate: 1.25,
    },
  );

  const navigationStart = viewerSource.indexOf(
    'function navigatePrototypePlaybackToFrame(frame, options = {})',
  );
  const navigationFrameCommit = viewerSource.indexOf(
    'state.prototypePlaybackFrameId = frame.id;',
    navigationStart,
  );
  const navigationHandoff = viewerSource.indexOf(
    'shareMatchingVideoState: true',
    navigationStart,
  );
  assert.ok(
    navigationStart >= 0
    && navigationHandoff > navigationStart
    && navigationHandoff < navigationFrameCommit,
  );
  assert.match(
    viewerSource,
    /for \(const \[nodeId, owner\] of prototypePlaybackMediaOwners\) \{\s+if \(!liveIds\.has\(nodeId\)\) \{\s+rememberPrototypePlaybackMediaRuntimeState\(owner\);\s+owner\.element\?\.pause\?\.\(\);\s+prototypePlaybackMediaOwners\.delete\(nodeId\);/,
  );
  assert.doesNotMatch(
    viewerSource,
    /prototypePlaybackMediaRuntimeState\.delete\(nodeId\)/,
  );
});

test('matching video runtime state remains authoritative after reload persistence', () => {
  const sourceVideo = videosNodesById.get('1045:2262');
  const destinationVideo = videosNodesById.get('1045:2266');
  const mediaRuntimeState = new Map([
    [sourceVideo.id, {
      currentTime: 5,
      duration: 42,
      ended: false,
      paused: false,
      muted: true,
      playbackRate: 1.25,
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
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '1045:2261',
      prototypePlaybackFrameId: '1045:2265',
      prototypePlaybackHistory: ['1045:2261', '1045:2265'],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState,
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (nodeId) => ['1045:2261', '1045:2265'].includes(nodeId),
    hasNode: (nodeId) => [sourceVideo.id, destinationVideo.id].includes(nodeId),
  });
  const restoredState = {};
  const restoredMediaRuntimeState = new Map();

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: restoredMediaRuntimeState,
  }), true);
  assert.deepEqual(
    prototypeVideoRuntimePlaybackState(
      restoredMediaRuntimeState.get(destinationVideo.id),
      destinationVideo.videoPlayback,
    ),
    {
      paused: false,
      muted: true,
      playbackRate: 1.25,
    },
  );
  assert.equal(restoredMediaRuntimeState.get(sourceVideo.id).currentTime, 5);
  assert.equal(restoredState.prototypePlaybackFrameId, '1045:2265');
});
