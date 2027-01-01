import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Canonical Videos fixture coverage for the paid media-action family.

import {
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';
import { applyPrototypeMediaAction } from './prototype-playback-utils.js';

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
)), 'utf8'));
const viewerSource = readFileSync(fileURLToPath(new URL('../viewer-app.js', import.meta.url)), 'utf8');
const cssSource = readFileSync(fileURLToPath(new URL('../viewer.css', import.meta.url)), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));

function primaryAction(nodeId) {
  return nodeById.get(nodeId)?.prototypeInteractions?.[0]?.actions?.[0] || null;
}

function actionByMediaType(nodeId, mediaAction) {
  for (const interaction of nodeById.get(nodeId)?.prototypeInteractions || []) {
    const action = interaction?.actions?.find((candidate) => (
      candidate?.mediaAction === mediaAction
    ));
    if (action) return action;
  }
  return null;
}

test('Videos fixture preserves the exact forward and backward media jump actions', () => {
  const backward = primaryAction('1499:2736');
  const forward = primaryAction('1499:2746');
  const target = nodeById.get('1426:2603');

  assert.deepEqual({
    sourceName: nodeById.get('1499:2736')?.name,
    event: nodeById.get('1499:2736')?.prototypeInteractions?.[0]?.event?.interactionType,
    destinationId: backward?.destinationId,
    connectionType: backward?.connectionType,
    mediaAction: backward?.mediaAction,
    mediaSkipByAmount: backward?.mediaSkipByAmount,
  }, {
    sourceName: 'fbwd',
    event: 'ON_CLICK',
    destinationId: '1426:2603',
    connectionType: 'UPDATE_MEDIA_RUNTIME',
    mediaAction: 'SKIP_BACKWARD',
    mediaSkipByAmount: 2,
  });
  assert.deepEqual({
    sourceName: nodeById.get('1499:2746')?.name,
    event: nodeById.get('1499:2746')?.prototypeInteractions?.[0]?.event?.interactionType,
    destinationId: forward?.destinationId,
    connectionType: forward?.connectionType,
    mediaAction: forward?.mediaAction,
    mediaSkipByAmount: forward?.mediaSkipByAmount,
  }, {
    sourceName: 'ffwd',
    event: 'ON_CLICK',
    destinationId: '1426:2603',
    connectionType: 'UPDATE_MEDIA_RUNTIME',
    mediaAction: 'SKIP_FORWARD',
    mediaSkipByAmount: 2,
  });
  assert.equal(target?.fills?.some((paint) => paint?.type === 'VIDEO'), true);
});

test('Videos fixture preserves the exact chapter seek times and trigger ownership', () => {
  const chapterActions = ['1583:2832', '1583:2834', '1583:2836'].map((nodeId) => {
    const node = nodeById.get(nodeId);
    const interaction = node?.prototypeInteractions?.find((candidate) => (
      candidate?.actions?.some((action) => action?.mediaAction === 'SKIP_TO')
    ));
    const action = interaction?.actions?.find((candidate) => candidate?.mediaAction === 'SKIP_TO');
    return {
      nodeId,
      trigger: interaction?.event?.interactionType,
      destinationId: action?.destinationId,
      mediaAction: action?.mediaAction,
      mediaSkipToTime: action?.mediaSkipToTime,
    };
  });

  assert.deepEqual(chapterActions, [
    {
      nodeId: '1583:2832',
      trigger: 'ON_CLICK',
      destinationId: '1575:2735',
      mediaAction: 'SKIP_TO',
      mediaSkipToTime: 1,
    },
    {
      nodeId: '1583:2834',
      trigger: 'ON_CLICK',
      destinationId: '1575:2735',
      mediaAction: 'SKIP_TO',
      mediaSkipToTime: 24,
    },
    {
      nodeId: '1583:2836',
      trigger: 'MOUSE_DOWN',
      destinationId: '1575:2735',
      mediaAction: 'SKIP_TO',
      mediaSkipToTime: 88,
    },
  ]);
  assert.equal(
    nodeById.get('1575:2735')?.fills?.some((paint) => (
      paint?.type === 'VIDEO'
      && paint?.videoRef === '6759e37d39f83deca8d4b5eee4de74039e83d4ad'
    )),
    true,
  );
});

test('Videos chapter seeks apply exact decoded seconds and finite-duration clamping', () => {
  const media = {
    currentTime: 0,
    duration: 134.334,
  };
  for (const [nodeId, expected] of [
    ['1583:2832', 1],
    ['1583:2834', 24],
    ['1583:2836', 88],
  ]) {
    const interaction = nodeById.get(nodeId)?.prototypeInteractions?.find((candidate) => (
      candidate?.actions?.some((action) => action?.mediaAction === 'SKIP_TO')
    ));
    const action = interaction?.actions?.find((candidate) => candidate?.mediaAction === 'SKIP_TO');
    assert.equal(applyPrototypeMediaAction(media, action), true);
    assert.equal(media.currentTime, expected);
  }
  assert.equal(applyPrototypeMediaAction(media, {
    mediaAction: 'SKIP_TO',
    mediaSkipToTime: 200,
  }), true);
  assert.equal(media.currentTime, 134.334);
});

test('Videos seek and jump targets do not author a trim window', () => {
  for (const nodeId of ['1426:2603', '1575:2735', '1616:2753']) {
    const node = nodeById.get(nodeId);
    assert.equal(
      Object.hasOwn(node || {}, 'videoPlayback'),
      false,
      `${nodeId} must not gain an inferred authored trim contract`,
    );
  }
});

test('Videos fixture preserves exact mute-toggle actions across three media surfaces', () => {
  const toggles = ['1499:2751', '1575:2743', '1616:2761'].map((nodeId) => {
    const node = nodeById.get(nodeId);
    const interaction = node?.prototypeInteractions?.find((candidate) => (
      candidate?.actions?.some((action) => action?.mediaAction === 'TOGGLE_MUTE_UNMUTE')
    ));
    const action = interaction?.actions?.find((candidate) => (
      candidate?.mediaAction === 'TOGGLE_MUTE_UNMUTE'
    ));
    return {
      nodeId,
      trigger: interaction?.event?.interactionType,
      destinationId: action?.destinationId,
      mediaAction: action?.mediaAction,
    };
  });

  assert.deepEqual(toggles, [
    {
      nodeId: '1499:2751',
      trigger: 'ON_CLICK',
      destinationId: '1426:2603',
      mediaAction: 'TOGGLE_MUTE_UNMUTE',
    },
    {
      nodeId: '1575:2743',
      trigger: 'ON_CLICK',
      destinationId: '1575:2735',
      mediaAction: 'TOGGLE_MUTE_UNMUTE',
    },
    {
      nodeId: '1616:2761',
      trigger: 'ON_CLICK',
      destinationId: '1616:2753',
      mediaAction: 'TOGGLE_MUTE_UNMUTE',
    },
  ]);
});

test('mute toggle consumes retained state instead of a newly rebound element default', () => {
  const media = {
    muted: false,
    currentTime: 0,
    duration: Number.NaN,
  };
  const action = actionByMediaType('1499:2751', 'TOGGLE_MUTE_UNMUTE');

  assert.equal(applyPrototypeMediaAction(media, action, {
    muted: true,
    currentTime: 4,
    duration: 18.033,
  }), true);
  assert.equal(media.muted, false);
  assert.equal(media.currentTime, 4);
  assert.equal(applyPrototypeMediaAction(media, action), true);
  assert.equal(media.muted, true);
});

test('non-seek media actions fail closed when a pending element rejects retained playhead sync', () => {
  const media = {
    muted: false,
    duration: Number.NaN,
  };
  Object.defineProperty(media, 'currentTime', {
    get: () => 0,
    set: () => {
      throw new Error('metadata unavailable');
    },
  });

  assert.equal(applyPrototypeMediaAction(
    media,
    actionByMediaType('1499:2751', 'TOGGLE_MUTE_UNMUTE'),
    {
      muted: false,
      currentTime: 4,
      duration: 18.033,
    },
  ), false);
  assert.equal(media.muted, false);
});

test('Videos fixture preserves play-toggle ownership on direct video and control instances', () => {
  const directVideo = actionByMediaType('62:3072', 'TOGGLE_PLAY_PAUSE');
  const control = actionByMediaType('1499:2732', 'TOGGLE_PLAY_PAUSE');

  assert.deepEqual({
    sourceName: nodeById.get('62:3072')?.name,
    destinationId: directVideo?.destinationId,
    connectionType: directVideo?.connectionType,
    mediaAction: directVideo?.mediaAction,
    sourceHasVideo: nodeById.get('62:3072')?.fills?.some((paint) => paint?.type === 'VIDEO'),
  }, {
    sourceName: 'Video 1',
    destinationId: undefined,
    connectionType: 'UPDATE_MEDIA_RUNTIME',
    mediaAction: 'TOGGLE_PLAY_PAUSE',
    sourceHasVideo: true,
  });
  assert.deepEqual({
    sourceName: nodeById.get('1499:2732')?.name,
    destinationId: control?.destinationId,
    connectionType: control?.connectionType,
    mediaAction: control?.mediaAction,
  }, {
    sourceName: 'play toggle',
    destinationId: '1426:2603',
    connectionType: 'UPDATE_MEDIA_RUNTIME',
    mediaAction: 'TOGGLE_PLAY_PAUSE',
  });
});

test('play toggle consumes retained paused state and restarts ended video at trim start', () => {
  const calls = [];
  const media = {
    paused: true,
    ended: false,
    currentTime: 0,
    duration: 18.033,
    dataset: {
      prototypeVideoStartMs: '0',
    },
    play() {
      calls.push(['play', this.currentTime]);
      this.paused = false;
      this.ended = false;
      return Promise.resolve();
    },
    pause() {
      calls.push(['pause', this.currentTime]);
      this.paused = true;
    },
  };
  const action = actionByMediaType('1499:2732', 'TOGGLE_PLAY_PAUSE');

  assert.equal(applyPrototypeMediaAction(media, action, {
    currentTime: 7.5,
    duration: 18.033,
    ended: false,
    paused: false,
  }), true);
  assert.equal(media.currentTime, 7.5);
  assert.deepEqual(calls, [['pause', 7.5]]);

  media.ended = true;
  media.currentTime = 18.033;
  assert.equal(applyPrototypeMediaAction(media, action, {
    currentTime: 18.033,
    duration: 18.033,
    ended: true,
    paused: true,
  }), true);
  assert.deepEqual(calls, [['pause', 7.5], ['play', 0]]);
});

test('Videos media jumps clamp and consume retained playhead state before metadata settles', () => {
  const media = {
    currentTime: 9,
    duration: 10,
  };
  assert.equal(applyPrototypeMediaAction(media, primaryAction('1499:2746')), true);
  assert.equal(media.currentTime, 10);

  media.currentTime = 0;
  media.duration = Number.NaN;
  assert.equal(applyPrototypeMediaAction(
    media,
    primaryAction('1499:2736'),
    {
      currentTime: 1,
      duration: 10,
      ended: false,
      paused: true,
      muted: false,
      playbackRate: 1,
    },
  ), true);
  assert.equal(media.currentTime, 0);
});

test('jumped playhead survives hard reload while Restart retains the shared media reset owner', () => {
  const serialized = JSON.stringify(createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '1499:2812',
      prototypePlaybackFrameId: '1499:2812',
      prototypePlaybackHistory: ['1499:2812'],
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map([['1426:2603', {
      currentTime: 10,
      duration: 10,
      ended: true,
      paused: true,
      muted: false,
      playbackRate: 1,
    }]]),
  }));
  const restored = parsePrototypePlaybackReloadSnapshot(serialized, {
    hasFrame: (nodeId) => nodeId === '1499:2812',
    hasNode: (nodeId) => nodeId === '1426:2603',
  });

  assert.deepEqual(restored?.mediaRuntimeState, [['1426:2603', {
    currentTime: 10,
    duration: 10,
    ended: true,
    paused: true,
    muted: false,
    playbackRate: 1,
  }]]);
  assert.match(
    viewerSource,
    /function resetPrototypePlaybackMediaOwners\(\)[\s\S]*?prototypePlaybackMediaRuntimeState\.clear\(\)/,
  );
  assert.match(
    viewerSource,
    /applyPrototypeMediaAction\([\s\S]*?rememberPrototypePlaybackMediaRuntimeState\(owner\)/,
  );
});

test('jump authoring preserves direction, amount, target, and history mutation controls', () => {
  assert.match(viewerSource, /\{ value: 'SKIP_FORWARD', label: 'Forward', menuLabel: 'Jump forward' \}/);
  assert.match(viewerSource, /\{ value: 'SKIP_BACKWARD', label: 'Backward', menuLabel: 'Jump backward' \}/);
  assert.match(viewerSource, /prototypeInteractionOwnedListboxAttributes\('media-jump-direction', 'Direction', prototypeMediaAction\)/);
  assert.match(viewerSource, /figmaIconMarkup\(kind === 'media-jump-direction' \? 'checkMenu' : 'checkSmall'\)/);
  assert.match(viewerSource, /value="\$\{escapeHtml\(`\$\{Math\.max\(Number\(action\?\.mediaSkipByAmount\) \|\| 0, 0\)\}s`\)\}" data-prototype-interaction-media-skip-amount/);
  assert.match(viewerSource, /prototypeMediaSkipAmount\.select\(\)/);
  assert.match(viewerSource, /data-prototype-interaction-menu="media-target"/);
  assert.match(cssSource, /\.prototype-interaction-option-menu--media-jump-direction \{[\s\S]*?top: -28px;[\s\S]*?left: 96\.65625px;[\s\S]*?width: 160px;/);
  assert.match(cssSource, /\.prototype-interaction-option-menu--media-jump-direction button\[aria-selected="true"\],[\s\S]*?background: #0c8ce9;/);
  assert.match(cssSource, /\.prototype-interaction-duration-control--media-jump input \{[\s\S]*?height: 24px;[\s\S]*?margin-right: 1px;/);
  assert.match(
    viewerSource,
    /function setPrototypeInteractionMediaSkipAmount\([\s\S]*?'change prototype media jump offset'[\s\S]*?mediaSkipByAmount: parsed/,
  );
});
