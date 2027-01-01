import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  partitionPrototypeInstanceInteractions,
  prototypeSwapInstanceId,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  prototypeInteractionDestinationLabel,
  prototypeVariantPropertyParts,
} from './prototype-interaction-labels.js';
import {
  prototypeConnectionActionPaintsOnCanvas,
} from './prototype-connection-geometry.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const manifestUrl = new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
);
const viewerSourceUrl = new URL('../viewer-app.js', import.meta.url);

async function fixture() {
  const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
  return {
    manifest,
    nodeById: new Map(manifest.nodes.map((node) => [String(node.id), node])),
  };
}

test('Videos keyboard-toggle fixture exposes the exact Figma click Change-to editor state', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const { nodeById } = await fixture();
  const instance = nodeById.get('1937:2326');
  const play = nodeById.get('1937:2263');
  const pause = nodeById.get('1937:2266');
  const componentSet = nodeById.get('1937:2262');

  assert.deepEqual(
    {
      instance: instance?.id,
      symbolId: instance?.symbolId,
      playName: play?.name,
      pauseName: pause?.name,
      componentSet: componentSet?.id,
      playParent: play?.parentId,
      pauseParent: pause?.parentId,
    },
    {
      instance: '1937:2326',
      symbolId: '1937:2263',
      playName: 'Play toggle=Play',
      pauseName: 'Play toggle=Pause',
      componentSet: '1937:2262',
      playParent: '1937:2262',
      pauseParent: '1937:2262',
    },
  );

  const groups = partitionPrototypeInstanceInteractions(
    instance,
    (id) => nodeById.get(id) || null,
  );
  assert.deepEqual(
    groups.own.map((interaction) => interaction.id),
    ['1937:2295', '1937:2294'],
    'Figma lists the instance media rows before inherited variant rows',
  );
  assert.deepEqual(
    groups.inherited.map((interaction) => interaction.id),
    ['1937:2277', '1499:2728'],
    'Figma lists Key (Space) before Click in Variant interactions',
  );

  const clickInteraction = groups.inherited.find((interaction) => (
    interaction.event?.interactionType === 'ON_CLICK'
  ));
  const action = clickInteraction?.actions?.[0];
  assert.deepEqual(prototypeVariantPropertyParts(play), {
    property: 'Play toggle',
    value: 'Play',
  });
  assert.deepEqual(prototypeVariantPropertyParts(pause), {
    property: 'Play toggle',
    value: 'Pause',
  });
  assert.equal(prototypeInteractionDestinationLabel(pause, 'SWAP_STATE'), 'Pause');
  assert.deepEqual(
    {
      interactionId: clickInteraction?.id,
      navigationType: action?.navigationType,
      destinationId: action?.destinationId,
      transitionType: action?.transitionType,
      transitionDuration: action?.transitionDuration,
      easingType: action?.easingType,
      easingFunction: action?.easingFunction,
      preserveScroll: action?.preserveScroll,
      resetVideoPosition: action?.resetVideoPosition,
    },
    {
      interactionId: '1499:2728',
      navigationType: 'SWAP_STATE',
      destinationId: '1937:2266',
      transitionType: 'INSTANT_TRANSITION',
      transitionDuration: 0.25,
      easingType: 'CUSTOM_CUBIC',
      easingFunction: [0.7, 0, 0.3, 1],
      preserveScroll: false,
      resetVideoPosition: false,
    },
  );
  assert.deepEqual(prototypeTransitionCss(action), {
    durationMs: 250,
    easing: 'cubic-bezier(0.7,0,0.3,1)',
    type: 'INSTANT_TRANSITION',
  });
});

test('click Change-to swaps the selected instance without painting an external canvas wire', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const { nodeById } = await fixture();
  const instance = nodeById.get('1937:2326');
  const pause = nodeById.get('1937:2266');
  const action = nodeById.get('1937:2263')?.prototypeInteractions
    ?.find((interaction) => interaction.event?.interactionType === 'ON_CLICK')
    ?.actions?.[0];

  assert.equal(
    prototypeSwapInstanceId({
      sourceNode: instance,
      destination: pause,
      getNodeById: (id) => nodeById.get(id) || null,
    }),
    '1937:2326',
  );
  assert.equal(
    prototypeConnectionActionPaintsOnCanvas(instance, action),
    false,
    'Figma exposes inherited Change-to in the inspector without an external noodle',
  );

  const viewerSource = await readFile(viewerSourceUrl, 'utf8');
  const actionStart = viewerSource.indexOf('function applyPrototypePlaybackAction(');
  const actionEnd = viewerSource.indexOf('function runPrototypePlaybackInteraction(', actionStart);
  const actionBody = viewerSource.slice(actionStart, actionEnd);
  const baselineBranch = actionBody.indexOf(
    "String(destination.id) === baselineSymbolId",
  );
  const deleteSwap = actionBody.indexOf(
    'state.prototypePlaybackSwaps.delete(instanceId);',
    baselineBranch,
  );
  const setSwap = actionBody.indexOf(
    'state.prototypePlaybackSwaps.set(instanceId, destination.id);',
    deleteSwap,
  );
  assert.ok(
    baselineBranch >= 0 && deleteSwap > baselineBranch && setSwap > deleteSwap,
    'the reciprocal click must return to the decoded baseline instead of stacking a second swap',
  );
  assert.match(
    viewerSource,
    /if \(\s*!transition\.durationMs[\s\S]*?transition\.type === 'INSTANT_TRANSITION'[\s\S]*?prototypePlaybackTransitionReadyAt = 0;\s*return;/,
    'Instant ignores its retained decoded duration at playback time',
  );
});

test('click-owned Change-to survives hard reload while Restart clears it', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const { nodeById } = await fixture();
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '1937:2296',
      prototypePlaybackFrameId: '1937:2296',
      prototypePlaybackHistory: ['1937:2296'],
      prototypePlaybackSwaps: new Map([['1937:2326', '1937:2266']]),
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
      hasFrame: (id) => id === '1937:2296',
      hasNode: (id) => nodeById.has(id),
    },
  );
  const restoredState = {};

  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.equal(
    restoredState.prototypePlaybackSwaps.get('1937:2326'),
    '1937:2266',
  );

  const viewerSource = await readFile(viewerSourceUrl, 'utf8');
  const restartStart = viewerSource.indexOf('function restartPrototypePlayback()');
  const restartEnd = viewerSource.indexOf('function backPrototypePlayback()', restartStart);
  const restartBody = viewerSource.slice(restartStart, restartEnd);
  assert.match(restartBody, /clearPrototypePlaybackTimers\(\);/);
  assert.match(restartBody, /state\.prototypePlaybackSwaps = new Map\(\);/);
});
