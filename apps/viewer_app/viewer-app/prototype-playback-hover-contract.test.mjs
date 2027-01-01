import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  partitionPrototypeInstanceInteractions,
  prototypeImplicitHoverReturnAction,
  prototypeInteractionsForEvent,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  createPrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const fixtureNodes = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json', import.meta.url),
  'utf8',
));
const fixtureNodeById = new Map(
  fixtureNodes.map((node) => [String(node.id), node]),
);
const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

test('Videos chapter hover returns implicitly without consuming its click action', () => {
  const source = fixtureNodeById.get('1583:2832');
  const baseline = fixtureNodeById.get(String(source?.symbolId));
  const hover = prototypeInteractionsForEvent(source, 'ON_HOVER')[0];
  const click = prototypeInteractionsForEvent(source, 'ON_CLICK')[0];
  const hoverAction = hover?.actions?.[0];
  const destination = fixtureNodeById.get(String(hoverAction?.destinationId));

  assert.deepEqual({
    pageId: source?.pageId,
    frameId: source?.parentId,
    sourceId: source?.id,
    sourceRect: [source?.x, source?.y, source?.width, source?.height],
    baselineId: baseline?.id,
    destinationId: destination?.id,
  }, {
    pageId: '1313:2614',
    frameId: '1575:2820',
    sourceId: '1583:2832',
    sourceRect: [2116, 528, 113.5, 24],
    baselineId: '1583:2662',
    destinationId: '1593:2674',
  });
  assert.deepEqual(prototypeTransitionCss(hoverAction), {
    durationMs: 300,
    easing: 'cubic-bezier(0.245,-0.005,0.485,0.995)',
    type: 'SMART_ANIMATE',
  });
  assert.equal(
    prototypeInteractionsForEvent(destination, 'MOUSE_OUT').length,
    0,
  );
  assert.equal(
    prototypeInteractionsForEvent(destination, 'NONE').length,
    0,
  );
  assert.deepEqual(prototypeImplicitHoverReturnAction({
    sourceNode: source,
    swappedDestinationId: destination.id,
    baselineDestinationId: baseline.id,
  }), {
    ...hoverAction,
    destinationId: baseline.id,
  });
  assert.deepEqual(click?.actions?.[0], {
    destinationId: '1575:2735',
    connectionType: 'UPDATE_MEDIA_RUNTIME',
    transitionType: 'DISSOLVE',
    transitionDuration: 0.4,
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.335, 0.005, 0.235, 1.005],
    preserveScroll: false,
    resetVideoPosition: false,
    mediaAction: 'SKIP_TO',
    mediaSkipToTime: 1,
    mediaSkipByAmount: 10,
  });
  const authoringGroups = partitionPrototypeInstanceInteractions(
    source,
    (nodeId) => fixtureNodeById.get(String(nodeId)) || null,
  );
  assert.deepEqual(
    authoringGroups.own.map((interaction) => [
      interaction.id,
      interaction.event?.interactionType,
    ]),
    [['1593:2660', 'ON_CLICK']],
    'the media click remains instance-owned in the Inspector',
  );
  assert.deepEqual(
    authoringGroups.inherited.map((interaction) => [
      interaction.id,
      interaction.event?.interactionType,
    ]),
    [['1593:2683', 'ON_HOVER']],
    'the component While-hovering interaction remains inherited',
  );
});

test('Videos PopUp instances retain authored hover, explicit return, and transient reload ownership', () => {
  const baseline = fixtureNodeById.get('559:1665');
  const hoverVariant = fixtureNodeById.get('559:1712');
  const instanceIds = ['919:5837', '919:5838', '919:5839'];
  const hoverAction = prototypeInteractionsForEvent(baseline, 'ON_HOVER')[0]
    ?.actions?.[0];
  const returnAction = prototypeInteractionsForEvent(hoverVariant, 'NONE')[0]
    ?.actions?.[0];

  assert.deepEqual({
    baselineId: baseline?.id,
    hoverVariantId: hoverVariant?.id,
    hoverAction,
    returnAction,
  }, {
    baselineId: '559:1665',
    hoverVariantId: '559:1712',
    hoverAction: {
      destinationId: '559:1712',
      navigationType: 'SWAP_STATE',
      connectionType: 'INTERNAL_NODE',
      transitionType: 'SMART_ANIMATE',
      transitionDuration: 0.25,
      easingType: 'CUSTOM_CUBIC',
      easingFunction: [0.78, 0, 0.19, 1],
      preserveScroll: false,
    },
    returnAction: {
      destinationId: '559:1665',
      navigationType: 'SWAP_STATE',
      connectionType: 'NONE',
      resetVideoPosition: true,
    },
  });
  assert.deepEqual(prototypeTransitionCss(hoverAction), {
    durationMs: 250,
    easing: 'cubic-bezier(0.78,0,0.19,1)',
    type: 'SMART_ANIMATE',
  });

  for (const instanceId of instanceIds) {
    const instance = fixtureNodeById.get(instanceId);
    assert.equal(instance?.pageId, '62:3206');
    assert.equal(instance?.parentId, '919:5836');
    assert.equal(instance?.symbolId, baseline.id);
    assert.deepEqual(
      prototypeInteractionsForEvent(instance, 'ON_HOVER')[0]?.actions?.[0],
      hoverAction,
    );
  }

  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '238:2076',
      prototypePlaybackFrameId: '238:2076',
      prototypePlaybackHistory: ['238:2076'],
      prototypePlaybackSwaps: new Map([
        ['919:5837', hoverVariant.id],
      ]),
      prototypePlaybackHoveredNode: fixtureNodeById.get('919:5837'),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });

  assert.deepEqual(
    snapshot.swaps,
    [],
    'hard reload must not persist a transient While-hovering variant',
  );
  assert.equal(snapshot.frameId, '238:2076');
  assert.deepEqual(
    snapshot.history,
    ['238:2076'],
    'a transient component hover must not create navigation history',
  );
});

test('Present hover lifecycle owns enter, stable inside, leave, overlay, reload, and restart cleanup', () => {
  const pointerMoveStart = viewerSource.indexOf(
    "el.viewport?.addEventListener('pointermove'",
  );
  const pointerUpStart = viewerSource.indexOf(
    "el.viewport?.addEventListener('pointerup'",
    pointerMoveStart,
  );
  const pointerMoveBody = viewerSource.slice(pointerMoveStart, pointerUpStart);
  const runEventStart = viewerSource.indexOf(
    'function runPrototypePlaybackEvent(',
  );
  const timeoutStart = viewerSource.indexOf(
    'function schedulePrototypePlaybackTimeouts()',
    runEventStart,
  );
  const runEventBody = viewerSource.slice(runEventStart, timeoutStart);
  const restartStart = viewerSource.indexOf(
    'function restartPrototypePlayback()',
  );
  const restartEnd = viewerSource.indexOf(
    'function backPrototypePlayback()',
    restartStart,
  );
  const restartBody = viewerSource.slice(restartStart, restartEnd);

  assert.match(
    pointerMoveBody,
    /previousHover\?\.id !== nextHover\?\.id/,
    'unchanged hover owners must not dispatch twice',
  );
  assert.match(
    pointerMoveBody,
    /prototypePlaybackInteractionOwnerAtClientPoint\(/,
    'materialized swapped descendants must keep their instance hover owner',
  );
  assert.match(
    viewerSource,
    /topOverlay[\s\S]*prototypePlaybackOverlayStack\(\)\.length \* 2/,
    'owner hit testing must remain restricted to the top overlay input layer',
  );
  assert.match(
    runEventBody,
    /normalizedEventType === 'MOUSE_OUT'[\s\S]*prototypeImplicitHoverReturnAction/,
    'leave must synthesize only a missing hover return',
  );
  assert.match(
    viewerSource,
    /el\.viewport\?\.addEventListener\('pointerleave'[\s\S]*runPrototypePlaybackEvent\(state\.prototypePlaybackHoveredNode, 'MOUSE_OUT'\)/,
    'leaving the Present viewport must release transient hover state',
  );
  assert.match(
    restartBody,
    /state\.prototypePlaybackSwaps = new Map\(\);/,
  );
  assert.match(
    restartBody,
    /state\.prototypePlaybackHoveredNode = null;/,
  );
  assert.match(viewerSource, /\['ON_HOVER', 'Hover'\]/);
});
