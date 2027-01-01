import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  prototypeMediaInteractionsCrossed,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const videosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/1f0f7e9c9d20417a80896ff80c4d9f9c/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const videosNodesById = new Map(
  videosManifest.nodes.map((node) => [String(node.id), node]),
);

function videosTimestampInteraction(nodeId) {
  const node = videosNodesById.get(nodeId);
  assert.ok(node, `Videos fixture must contain ${nodeId}`);
  const interaction = node.prototypeInteractions.find(
    (entry) => entry.event?.interactionType === 'ON_MEDIA_HIT',
  );
  assert.ok(interaction, `${nodeId} must retain its timestamp interaction`);
  return { node, interaction };
}

test('Videos fixture timestamp triggers cross once per pass and rearm after rewind', () => {
  const fixtures = [
    ['1507:2638', 7, 'OVERLAY', '1507:2757'],
    ['1516:2844', 3, 'OVERLAY', '1516:2867'],
    ['1534:2746', 4, 'SWAP_STATE', '1534:2761'],
  ];

  for (const [nodeId, hitTime, navigationType, destinationId] of fixtures) {
    const { node, interaction } = videosTimestampInteraction(nodeId);
    assert.equal(interaction.event.mediaHitTime, hitTime);
    assert.equal(interaction.actions[0].navigationType, navigationType);
    assert.equal(interaction.actions[0].destinationId, destinationId);
    assert.deepEqual(
      prototypeMediaInteractionsCrossed(node, hitTime - 0.25, hitTime + 0.25),
      [interaction],
    );
    assert.deepEqual(
      prototypeMediaInteractionsCrossed(node, hitTime + 0.25, hitTime + 0.25),
      [],
    );
    assert.deepEqual(
      prototypeMediaInteractionsCrossed(node, hitTime + 1, 0),
      [],
    );
    assert.deepEqual(
      prototypeMediaInteractionsCrossed(node, 0, hitTime),
      [interaction],
    );
  }
});

test('reload before a Videos timestamp preserves the cursor and fires only on the next crossing', () => {
  const mediaNodeId = '1507:2638';
  const frameId = '1426:2658';
  const { node, interaction } = videosTimestampInteraction(mediaNodeId);
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: frameId,
      prototypePlaybackFrameId: frameId,
      prototypePlaybackHistory: [frameId],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map([
      [mediaNodeId, {
        currentTime: 6.75,
        duration: 10,
        ended: false,
        paused: false,
        muted: false,
        playbackRate: 1,
      }],
    ]),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (nodeId) => nodeId === frameId,
    hasNode: (nodeId) => nodeId === mediaNodeId,
  });
  const restoredState = {};
  const restoredMediaRuntimeState = new Map();

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: restoredMediaRuntimeState,
  }), true);
  const restoredTime = restoredMediaRuntimeState.get(mediaNodeId).currentTime;
  assert.equal(restoredTime, 6.75);
  assert.deepEqual(
    prototypeMediaInteractionsCrossed(node, restoredTime, 7.1),
    [interaction],
  );
  assert.deepEqual(
    prototypeMediaInteractionsCrossed(node, 7.1, 7.5),
    [],
  );
});

test('reload after Videos overlay and swap timestamp actions preserves results without replay', () => {
  const fixtures = [
    {
      mediaNodeId: '1507:2638',
      frameId: '1426:2658',
      currentTime: 7.25,
      swaps: new Map(),
      overlays: [{
        id: 'timestamp-overlay',
        destinationId: '1507:2757',
        sourceNodeId: '1507:2638',
        transitionPending: true,
      }],
      expectedDestinationId: '1507:2757',
    },
    {
      mediaNodeId: '1534:2746',
      frameId: '1314:2506',
      currentTime: 4.25,
      swaps: new Map([['1534:2800', '1534:2761']]),
      overlays: [],
      expectedDestinationId: '1534:2761',
    },
  ];

  for (const fixture of fixtures) {
    const { node } = videosTimestampInteraction(fixture.mediaNodeId);
    const snapshot = createPrototypePlaybackReloadSnapshot({
      state: {
        prototypeViewMode: 'present',
        prototypePlaybackActive: true,
        prototypePlaybackStartFrameId: fixture.frameId,
        prototypePlaybackFrameId: fixture.frameId,
        prototypePlaybackHistory: [fixture.frameId],
        prototypePlaybackSwaps: fixture.swaps,
        prototypePlaybackOverlays: fixture.overlays,
        prototypePlaybackVariableValues: new Map(),
        prototypePlaybackVariableModes: new Map(),
      },
      scrollOffsets: new Map(),
      sharedScrollOffsets: new Map(),
      mediaRuntimeState: new Map([
        [fixture.mediaNodeId, {
          currentTime: fixture.currentTime,
          duration: 10,
          ended: false,
          paused: false,
          muted: false,
          playbackRate: 1,
        }],
      ]),
    });
    const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
      hasFrame: (nodeId) => nodeId === fixture.frameId,
      hasNode: (nodeId) => [
        fixture.mediaNodeId,
        fixture.expectedDestinationId,
        '1534:2800',
      ].includes(nodeId),
    });
    const restoredState = {};
    const restoredMediaRuntimeState = new Map();

    assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
      state: restoredState,
      scrollOffsets: new Map(),
      sharedScrollOffsets: new Map(),
      mediaRuntimeState: restoredMediaRuntimeState,
    }), true);
    assert.equal(
      restoredMediaRuntimeState.get(fixture.mediaNodeId).currentTime,
      fixture.currentTime,
    );
    assert.deepEqual(
      prototypeMediaInteractionsCrossed(
        node,
        fixture.currentTime,
        fixture.currentTime + 0.25,
      ),
      [],
      'restoring after the threshold must not replay its action',
    );
    if (fixture.overlays.length) {
      assert.equal(
        restoredState.prototypePlaybackOverlays[0].destinationId,
        fixture.expectedDestinationId,
      );
      assert.equal(restoredState.prototypePlaybackOverlays[0].transitionPending, false);
    } else {
      assert.equal(
        restoredState.prototypePlaybackSwaps.get('1534:2800'),
        fixture.expectedDestinationId,
      );
    }
  }
});

test('timestamp navigation cleanup and Restart keep media cursor ownership explicit', () => {
  assert.match(
    viewerSource,
    /for \(const \[nodeId, owner\] of prototypePlaybackMediaOwners\) \{[\s\S]*?if \(!liveIds\.has\(nodeId\)\) \{[\s\S]*?rememberPrototypePlaybackMediaRuntimeState\(owner\);[\s\S]*?owner\.element\?\.pause\?\.\(\);[\s\S]*?prototypePlaybackMediaOwners\.delete\(nodeId\);/,
    'leaving a frame must retire the no-longer-visible owner after retaining its matching-state snapshot',
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\) \{[\s\S]*?clearPrototypePlaybackTimers\(\);[\s\S]*?resetPrototypePlaybackMediaOwners\(\);[\s\S]*?navigatePrototypePlaybackToFrame\(frame, \{ pushHistory: false \}\)/,
    'Restart must reset media state before rebinding the start frame',
  );
  assert.match(
    viewerSource,
    /function resetPrototypePlaybackMediaOwners\(\) \{[\s\S]*?prototypePlaybackMediaRuntimeState\.clear\(\);[\s\S]*?element\.currentTime = startTime;[\s\S]*?prototypePlaybackMediaOwners\.clear\(\);/,
  );
});

test('Present media terminal events are one-shot, loop-safe, and rearm on rewind', () => {
  assert.match(
    viewerSource,
    /trimmedEnded: false,\s*endDispatched: false,/,
  );
  assert.match(
    viewerSource,
    /owner\.endDispatched = handoff\?\.ended === true \|\| retainedRuntime\?\.ended === true/,
  );
  assert.match(
    viewerSource,
    /const dispatchMediaEnd = \(\{ includeBeyondDurationHits = false \} = \{\}\) => \{[\s\S]*?if \(owner\.endDispatched\)[\s\S]*?owner\.endDispatched = true;\s*rememberPrototypePlaybackMediaRuntimeState\(owner\);[\s\S]*?prototypeMediaInteractionsBeyondDuration\([\s\S]*?element\.duration[\s\S]*?runPrototypePlaybackEvent\(node, 'ON_MEDIA_END'\)/,
  );
  assert.match(
    viewerSource,
    /ended: owner\?\.endDispatched === true \|\| element\.ended === true/,
  );
  assert.match(
    viewerSource,
    /if \(currentTime < owner\.previousTime\) \{\s*owner\.trimmedEnded = false;\s*owner\.endDispatched = false;/,
  );
  assert.match(
    viewerSource,
    /if \(element\.loop\) \{[\s\S]*?owner\.previousTime = startTime;\s*owner\.trimmedEnded = false;\s*owner\.endDispatched = false;[\s\S]*?\} else \{[\s\S]*?dispatchMediaEnd\(\)/,
  );
  assert.match(
    viewerSource,
    /element\.addEventListener\('ended', \(\) => \{[\s\S]*?if \(!element\.loop\) \{\s*dispatchMediaEnd\(\{ includeBeyondDurationHits: true \}\)/,
  );
  assert.match(
    viewerSource,
    /if \(currentTime < owner\.previousTime\) \{\s*owner\.trimmedEnded = false;\s*owner\.endDispatched = false;\s*\}\s*owner\.previousTime = currentTime;/,
  );
});

test('an ended media reload seeds the terminal-event guard instead of replaying it', () => {
  const mediaNodeId = '1507:2638';
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '1507:2637',
      prototypePlaybackFrameId: '1507:2637',
      prototypePlaybackHistory: ['1507:2637'],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map([
      [mediaNodeId, {
        currentTime: 10,
        duration: 10,
        ended: true,
        paused: true,
        muted: false,
        playbackRate: 1,
      }],
    ]),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (nodeId) => nodeId === '1507:2637',
    hasNode: (nodeId) => nodeId === mediaNodeId,
  });
  const restoredState = {};
  const restoredMediaRuntimeState = new Map();

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: restoredMediaRuntimeState,
  }), true);
  assert.deepEqual(restoredMediaRuntimeState.get(mediaNodeId), {
    currentTime: 10,
    duration: 10,
    ended: true,
    paused: true,
    muted: false,
    playbackRate: 1,
  });
});
