import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';
import {
  prototypePushTransitionGeometry,
} from './prototype-playback-push-transition.js';
import {
  prototypeTransitionCss,
} from './prototype-playback-utils.js';

const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

const videosPushUpFixture = {
  sourceId: '62:3072',
  destinationId: '62:3100',
  transitionType: 'PUSH_FROM_BOTTOM',
  transitionDuration: 0.3,
  easingType: 'CUSTOM_CUBIC',
  easingFunction: [0.8, 0, 0.2, 1],
  transitionShouldSmartAnimate: true,
};

const pushDirections = {
  Left: {
    transitionType: 'PUSH_FROM_RIGHT',
    source: { fromX: 0, fromY: 0, toX: -320, toY: 0 },
    destination: { fromX: 320, fromY: 0, toX: 0, toY: 0 },
  },
  Right: {
    transitionType: 'PUSH_FROM_LEFT',
    source: { fromX: 0, fromY: 0, toX: 320, toY: 0 },
    destination: { fromX: -320, fromY: 0, toX: 0, toY: 0 },
  },
  Down: {
    transitionType: 'PUSH_FROM_TOP',
    source: { fromX: 0, fromY: 0, toX: 0, toY: 640 },
    destination: { fromX: 0, fromY: -640, toX: 0, toY: 0 },
  },
  Up: {
    transitionType: 'PUSH_FROM_BOTTOM',
    source: { fromX: 0, fromY: 0, toX: 0, toY: -640 },
    destination: { fromX: 0, fromY: 640, toX: 0, toY: 0 },
  },
};

test('locked Videos fixture keeps the exact decoded Push Up carrier', () => {
  assert.deepEqual(prototypeTransitionCss(videosPushUpFixture), {
    durationMs: 300,
    easing: 'cubic-bezier(0.8,0,0.2,1)',
    type: 'PUSH_FROM_BOTTOM',
  });
  assert.equal(
    prototypePushTransitionGeometry(
      videosPushUpFixture,
      { x: 400, y: 80, width: 240, height: 519 },
    )?.destination.fromY,
    519,
  );
});

test('Push authoring labels preserve Figma motion direction over decoded origin enums', () => {
  for (const [transitionType, label] of [
    ['PUSH_FROM_RIGHT', 'Left'],
    ['PUSH_FROM_LEFT', 'Right'],
    ['PUSH_FROM_TOP', 'Down'],
    ['PUSH_FROM_BOTTOM', 'Up'],
  ]) {
    assert.ok(
      viewerSource.includes(`[\`\${family}_${transitionType.slice('PUSH_'.length)}\`, '${label}']`),
      `${label} must author ${transitionType}`,
    );
  }
  assert.match(
    viewerSource,
    /function setPrototypeInteractionTransitionDirection\([\s\S]*?\(\?:MOVE\|PUSH\|SLIDE\)_FROM_[\s\S]*?'change prototype transition direction'[\s\S]*?sameFamily[\s\S]*?navigationType === 'NAVIGATE'[\s\S]*?transitionType: normalized/,
  );
});

test('Push remains a Navigate frame transition and does not leak into overlay or Change owners', () => {
  assert.match(
    viewerSource,
    /const PROTOTYPE_OVERLAY_TRANSITION_OPTIONS = \[[\s\S]*?\{ value: 'PUSH', label: 'Push', disabled: true \}[\s\S]*?const PROTOTYPE_CHANGE_TRANSITION_OPTIONS/,
  );
  assert.match(
    viewerSource,
    /const PROTOTYPE_CHANGE_TRANSITION_OPTIONS = \[[\s\S]*?\{ value: 'PUSH', label: 'Push', disabled: true \}[\s\S]*?const PROTOTYPE_NAVIGATE_TRANSITION_OPTIONS[\s\S]*?option\.value === 'PUSH'[\s\S]*?\{ \.\.\.option, disabled: false \}/,
  );

  const overlayTransitionOwner = viewerSource.match(
    /function prototypeOverlayAnimatedTransition\(action\) \{([\s\S]*?)\n    \}\n\n    function prototypeAnimatedTransition/,
  )?.[1] || '';
  assert.notEqual(overlayTransitionOwner, '');
  assert.doesNotMatch(overlayTransitionOwner, /PUSH_FROM_/);
  assert.match(
    viewerSource,
    /function prototypeAnimatedTransition\(action\) \{[\s\S]*?actionType === 'NAVIGATE' && transitionType\.startsWith\('PUSH_FROM_'\)/,
  );
  assert.match(
    viewerSource,
    /const navigateOnlyTransition = \(\s*normalized\.startsWith\('PUSH_FROM_'\)[\s\S]*?const validNavigation = navigateOnlyTransition\s*\? navigationType === 'NAVIGATE'/,
  );
  assert.match(
    viewerSource,
    /const navigationFrame = navigationType === 'NAVIGATE' && destination[\s\S]*?startPrototypePlaybackFrameTransition\(/,
  );
  assert.match(
    viewerSource,
    /function prototypePlaybackFrameTransitionMarkup\([\s\S]*?matchingLayerPlan = null,[\s\S]*?\) \{[\s\S]*?destinationFrame\.pageId !== sourceFrame\.pageId[\s\S]*?prototypePushTransitionGeometry\(action, screenRect\)/,
  );
});

test('all four Push directions move source and destination as one clipped pair', () => {
  const frameRect = { x: 12, y: 24, width: 320, height: 640 };
  for (const [label, expected] of Object.entries(pushDirections)) {
    const geometry = prototypePushTransitionGeometry(
      { transitionType: expected.transitionType },
      frameRect,
    );
    assert.deepEqual(geometry, {
      type: expected.transitionType,
      clip: frameRect,
      source: expected.source,
      destination: expected.destination,
    }, label);
  }
});

test('a superseding navigation, cancellation, and Restart clear the Push carrier', () => {
  assert.match(
    viewerSource,
    /function startPrototypePlaybackFrameTransition\([\s\S]*?clearPrototypePlaybackFrameTransition\(\);[\s\S]*?layer\.innerHTML = markup/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackTimers\(\)[\s\S]*?clearPrototypePlaybackFrameTransition\(\);/,
  );
  assert.match(
    viewerSource,
    /function restartPrototypePlayback\(\)[\s\S]*?clearPrototypePlaybackTimers\(\);[\s\S]*?state\.prototypePlaybackHistory = \[frame\.id\];[\s\S]*?navigatePrototypePlaybackToFrame\(frame, \{ pushHistory: false \}\)/,
  );
  assert.match(
    viewerSource,
    /function clearPrototypePlaybackFrameTransition\([\s\S]*?clearTimeout\(prototypePlaybackFrameTransitionTimer\)[\s\S]*?cancelAnimationFrame\(prototypePlaybackFrameTransitionHandoffFrame\)[\s\S]*?innerHTML = ''[\s\S]*?prototypeFrameTransitionPhase = ''/,
  );
});

test('reload restores navigation history without replaying a transient Push carrier', () => {
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '62:3072',
      prototypePlaybackFrameId: '62:3100',
      prototypePlaybackHistory: ['62:3072', '62:3100'],
      prototypePlaybackHistoryIndex: 1,
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
      prototypePlaybackFrameTransition: videosPushUpFixture,
      prototypePlaybackFrameTransitionPhase: 'animating',
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  const serialized = JSON.stringify(snapshot);
  const restored = parsePrototypePlaybackReloadSnapshot(serialized, {
    hasFrame: (nodeId) => ['62:3072', '62:3100'].includes(nodeId),
  });

  assert.equal(serialized.includes('PUSH_FROM_BOTTOM'), false);
  assert.equal(serialized.includes('animating'), false);
  assert.deepEqual(restored.history, ['62:3072', '62:3100']);
  assert.equal(restored.historyIndex, 1);
  assert.equal(restored.frameId, '62:3100');
});
