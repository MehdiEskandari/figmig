import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { PROTOTYPE_ACCESSIBILITY_DEFAULTS } from './prototype-accessibility-settings.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';
import {
  prototypeInteractionsForEvent,
  prototypeKeyboardTriggerLabel,
} from './prototype-playback-utils.js';

const fixtureUrl = new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json',
  import.meta.url,
);
const viewerUrl = new URL('../viewer-app.js', import.meta.url);

async function videosKeyboardFixture() {
  const payload = JSON.parse(await readFile(fixtureUrl, 'utf8'));
  const nodes = Array.isArray(payload) ? payload : payload.nodes || [];
  return new Map(nodes.map((node) => [String(node.id), node]));
}

test('Videos keyboard toggle owns one exact Space chord plus click-equivalent swap and media actions', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const nodes = await videosKeyboardFixture();
  const page = nodes.get('1839:2636');
  const frame = nodes.get('1899:2243');
  const source = nodes.get('1937:2289');
  const mediaOwner = nodes.get('1937:2234');
  const playVariant = nodes.get('1937:2263');
  const pauseVariant = nodes.get('1937:2266');

  assert.equal(page?.name, '⌨️ Keyboard toggle');
  assert.equal(frame?.name, 'Example: Keyboard toggle');
  assert.equal(source?.name, 'play toggle keyboard');
  assert.equal(source?.symbolId, playVariant?.id);
  assert.equal(mediaOwner?.name, 'pancake video');
  assert.equal(pauseVariant?.name, 'Play toggle=Pause');

  const spaceInteractions = prototypeInteractionsForEvent(source, 'ON_KEY_DOWN', {
    keyCode: 32,
  });
  assert.deepEqual(spaceInteractions.map((interaction) => interaction.id), [
    '1937:2277',
    '1937:2294',
  ]);
  assert.equal(
    prototypeKeyboardTriggerLabel(spaceInteractions[0].event),
    'Key (Space)',
  );
  assert.deepEqual(
    spaceInteractions.flatMap((interaction) => interaction.actions || []).map((action) => ({
      connectionType: action.connectionType,
      navigationType: action.navigationType,
      destinationId: action.destinationId,
      mediaAction: action.mediaAction,
    })),
    [
      {
        connectionType: 'INTERNAL_NODE',
        navigationType: 'SWAP_STATE',
        destinationId: pauseVariant.id,
        mediaAction: undefined,
      },
      {
        connectionType: 'UPDATE_MEDIA_RUNTIME',
        navigationType: undefined,
        destinationId: mediaOwner.id,
        mediaAction: 'TOGGLE_PLAY_PAUSE',
      },
    ],
  );
  const swapAction = spaceInteractions[0].actions[0];
  assert.equal(swapAction.transitionType, 'INSTANT_TRANSITION');
  assert.equal(swapAction.transitionDuration, 0.25);
  assert.equal(swapAction.easingType, 'CUSTOM_CUBIC');
  assert.deepEqual(swapAction.easingFunction, [0.7, 0, 0.3, 1]);

  const clickActions = prototypeInteractionsForEvent(source, 'ON_CLICK')
    .flatMap((interaction) => interaction.actions || []);
  assert.deepEqual(
    clickActions.map((action) => [action.destinationId, action.mediaAction]),
    [
      [pauseVariant.id, undefined],
      [mediaOwner.id, 'TOGGLE_PLAY_PAUSE'],
    ],
  );
});

test('Videos Space identity rejects modifiers and repeat while preserving exact modifier chords', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const source = (await videosKeyboardFixture()).get('1937:2289');
  const exactSpace = (options) => prototypeInteractionsForEvent(
    source,
    'ON_KEY_DOWN',
    { keyCode: 32, ...options },
  );

  assert.equal(exactSpace({}).length, 2);
  assert.equal(exactSpace({ repeat: true }).length, 0);
  assert.equal(exactSpace({ shiftKey: true }).length, 0);
  assert.equal(exactSpace({ ctrlKey: true }).length, 0);
  assert.equal(exactSpace({ altKey: true }).length, 0);
  assert.equal(exactSpace({ metaKey: true }).length, 0);

  const chordNode = {
    prototypeInteractions: [{
      id: 'shift-k',
      event: {
        interactionType: 'ON_KEY_DOWN',
        keyTrigger: { keyCodes: [16, 75], triggerDevice: 'KEYBOARD' },
      },
      actions: [],
    }],
  };
  assert.equal(prototypeInteractionsForEvent(chordNode, 'ON_KEY_DOWN', {
    keyCode: 75,
    shiftKey: true,
  }).length, 1);
  assert.equal(prototypeInteractionsForEvent(chordNode, 'ON_KEY_DOWN', {
    keyCode: 75,
  }).length, 0);
});

test('keyboard toggle reload retains swap and media state while Restart clears both owners', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const nodes = await videosKeyboardFixture();
  const state = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackStartFrameId: '1899:2243',
    prototypePlaybackFrameId: '1899:2243',
    prototypePlaybackHistory: ['1899:2243'],
    prototypePlaybackSwaps: new Map([['1937:2289', '1937:2266']]),
    prototypePlaybackOverlays: [],
    prototypePlaybackVariableValues: new Map(),
    prototypePlaybackVariableModes: new Map(),
  };
  const mediaRuntimeState = new Map([['1937:2234', {
    currentTime: 4.25,
    duration: 18,
    ended: false,
    paused: false,
    muted: false,
    playbackRate: 1,
  }]]);
  const serialized = JSON.stringify(createPrototypePlaybackReloadSnapshot({
    state,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState,
  }));
  const parsed = parsePrototypePlaybackReloadSnapshot(serialized, {
    hasFrame: (id) => id === '1899:2243',
    hasNode: (id) => nodes.has(id),
  });
  const restoredState = {};
  const restoredMedia = new Map();
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: restoredMedia,
  }), true);
  assert.equal(restoredState.prototypePlaybackSwaps.get('1937:2289'), '1937:2266');
  assert.deepEqual(restoredMedia.get('1937:2234'), mediaRuntimeState.get('1937:2234'));

  const source = await readFile(viewerUrl, 'utf8');
  assert.match(
    source,
    /function restartPrototypePlayback\(\)[\s\S]*?clearPrototypePlaybackTimers\(\);[\s\S]*?state\.prototypePlaybackSwaps = new Map\(\);[\s\S]*?resetPrototypePlaybackMediaOwners\(\);/,
  );
});

test('Present text-field coexistence remains an explicit accessibility preference', async () => {
  assert.equal(PROTOTYPE_ACCESSIBILITY_DEFAULTS.ignoreTextFieldShortcuts, false);
  const source = await readFile(viewerUrl, 'utf8');
  assert.match(
    source,
    /ignoreTextFieldShortcuts === true[\s\S]*?input, textarea, select, \[contenteditable="true"\], \[role="textbox"\]/,
  );
  assert.match(
    source,
    /const keyOptions = \{[\s\S]*?repeat: event\.repeat === true,[\s\S]*?shiftKey: event\.shiftKey === true,[\s\S]*?ctrlKey: event\.ctrlKey === true,[\s\S]*?altKey: event\.altKey === true,[\s\S]*?metaKey: event\.metaKey === true/,
  );
  assert.match(
    source,
    /const keyIdentity = normalizedEventType === 'ON_KEY_DOWN'[\s\S]*?options\.repeat === true[\s\S]*?options\.shiftKey === true[\s\S]*?options\.ctrlKey === true[\s\S]*?options\.altKey === true[\s\S]*?options\.metaKey === true/,
  );
});
