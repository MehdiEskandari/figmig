import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';
import {
  createPrototypePlaybackTimeoutRegistry,
} from './prototype-playback-timeout-registry.js';
import {
  prototypeInteractionsForEvent,
  prototypeTransitionCss,
  prototypeVideoRuntimeForDestination,
} from './prototype-playback-utils.js';

const fixtureNodes = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json',
    import.meta.url,
  ),
  'utf8',
));
const fixtureNodeById = new Map(
  fixtureNodes.map((node) => [String(node.id), node]),
);
const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

function functionBody(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}(`);
  const end = viewerSource.indexOf(`function ${nextName}(`, start);
  assert.ok(start >= 0 && end > start, `${name} source body must remain discoverable`);
  return viewerSource.slice(start, end);
}

function fakeClock() {
  let nextHandle = 1;
  const callbacks = new Map();
  return {
    setTimeout(callback, delay) {
      const handle = nextHandle;
      nextHandle += 1;
      callbacks.set(handle, { callback, delay });
      return handle;
    },
    clearTimeout(handle) {
      callbacks.delete(handle);
    },
    flush() {
      const pending = [...callbacks.values()];
      callbacks.clear();
      for (const { callback } of pending) callback();
    },
    delays() {
      return [...callbacks.values()].map(({ delay }) => delay);
    },
  };
}

test('Videos Audio Message locks the authored click, media, and After-delay loop', () => {
  const page = fixtureNodeById.get('32:1267');
  const frame = fixtureNodeById.get('238:2275');
  const instance = fixtureNodeById.get('927:2798');
  const clickSource = fixtureNodeById.get('804:3750');
  const startPlaying = fixtureNodeById.get('927:3238');
  const finishPlaying = fixtureNodeById.get('927:3579');
  const loopingBack = fixtureNodeById.get('927:3252');
  const paused = fixtureNodeById.get('605:2395');

  assert.equal(page?.name, '🎶 Music and audio');
  assert.equal(frame?.name, 'Example - Audio message');
  assert.equal(instance?.name, 'Chat');
  assert.equal(instance?.symbolId, paused?.id);

  const clickAction = prototypeInteractionsForEvent(clickSource, 'ON_CLICK')[0]?.actions?.[0];
  assert.deepEqual({
    destinationId: clickAction?.destinationId,
    transition: prototypeTransitionCss(clickAction),
    resetVideoPosition: clickAction?.resetVideoPosition,
  }, {
    destinationId: startPlaying.id,
    transition: {
      durationMs: 300,
      easing: 'cubic-bezier(1,0.015,0,0.995)',
      type: 'SMART_ANIMATE',
    },
    resetVideoPosition: false,
  });

  const startDelay = prototypeInteractionsForEvent(startPlaying, 'AFTER_TIMEOUT')[0];
  assert.equal(startDelay?.event?.transitionTimeout, 0.001);
  assert.equal(startDelay?.actions?.[0]?.destinationId, finishPlaying.id);
  assert.deepEqual(prototypeTransitionCss(startDelay.actions[0]), {
    durationMs: 7000,
    easing: 'cubic-bezier(0,0,1,1)',
    type: 'SMART_ANIMATE',
  });

  const finishDelay = prototypeInteractionsForEvent(finishPlaying, 'AFTER_TIMEOUT')[0];
  const finishClick = prototypeInteractionsForEvent(finishPlaying, 'ON_CLICK')[0];
  assert.equal(finishDelay?.event?.transitionTimeout, 0.001);
  assert.equal(finishDelay?.actions?.[0]?.destinationId, loopingBack.id);
  assert.equal(finishClick?.actions?.[0]?.destinationId, paused.id);
  assert.equal(finishClick?.actions?.[0]?.resetVideoPosition, true);

  const loopDelay = prototypeInteractionsForEvent(loopingBack, 'AFTER_TIMEOUT')[0];
  assert.equal(loopDelay?.event?.transitionTimeout, 0.3);
  assert.equal(loopDelay?.actions?.[0]?.destinationId, paused.id);
  assert.equal(loopDelay?.actions?.[0]?.resetVideoPosition, true);

  const mediaNodes = ['927:3644', '927:3685', '927:3684', '927:3686']
    .map((id) => fixtureNodeById.get(id));
  assert.deepEqual(
    new Set(mediaNodes.map((node) => (
      node?.fills?.find((paint) => paint.type === 'VIDEO')?.videoRef
    ))),
    new Set(['32fbd39b2c7ae5b6f1b96cbb2319d23788fc41d0']),
  );
  assert.equal(mediaNodes[0]?.videoPlayback?.autoplay, true);
  assert.equal(mediaNodes[1]?.videoPlayback?.autoplay, false);

  const playingComponentHandoff = {
    currentTime: 3.375,
    paused: false,
    muted: false,
    playbackRate: 1,
    preservePlaybackState: true,
  };
  assert.equal(prototypeVideoRuntimeForDestination({
    handoff: playingComponentHandoff,
    playback: mediaNodes[0]?.videoPlayback,
  }), null, 'Start playing must honor its authored autoplay');
  assert.equal(prototypeVideoRuntimeForDestination({
    handoff: playingComponentHandoff,
    playback: mediaNodes[1]?.videoPlayback,
  }), playingComponentHandoff, 'Finish playing must continue the component media runtime');
  assert.match(
    viewerSource,
    /preservePlaybackState: !!instanceId/,
  );
});

test('After-delay Inspector preserves decoded milliseconds and retained mutation ownership', () => {
  const display = functionBody(
    'prototypeAfterDelayInputValue',
    'prototypeAfterDelaySeconds',
  );
  const parse = functionBody(
    'prototypeAfterDelaySeconds',
    'prototypeEasingFunction',
  );
  const mutate = functionBody(
    'setPrototypeInteractionAfterDelay',
    'updatePrototypeInteractionStateManagement',
  );

  assert.match(display, /Math\.round\(\(Number\(value\) \|\| 0\) \* 1000\)/);
  assert.match(display, /return `\$\{milliseconds\}ms`/);
  assert.match(parse, /text\.includes\('ms'\) \? number \/ 1000 : number/);
  assert.match(parse, /utils\.clamp\(seconds, 0, 600\)/);
  assert.match(mutate, /'change prototype delay'/);
  assert.match(mutate, /interactionType \|\| ''\)\.toUpperCase\(\) !== 'AFTER_TIMEOUT'/);
  assert.match(mutate, /transitionTimeout/);
  assert.match(viewerSource, /aria-label="After delay timeout"[\s\S]*?data-prototype-interaction-after-delay/);
  assert.match(viewerSource, /prototypeInteractionAfterDelay && event\.key === 'Enter'/);
});

test('After-delay starts after the incoming transition and not from its source action time', () => {
  const schedule = functionBody(
    'schedulePrototypePlaybackTimeouts',
    'startPrototypePlayback',
  );

  assert.match(schedule, /prototypePlaybackTimeoutRegistry\.clear\(\)/);
  assert.match(schedule, /prototypePlaybackTransitionReadyAt - performance\.now\(\)/);
  assert.match(schedule, /incomingTransitionRemainder \+ 50/);
  assert.match(
    schedule,
    /const delay = incomingTransitionDelay \+ Math\.max\([\s\S]*?interaction\.event\?\.transitionTimeout[\s\S]*?prototypePlaybackTimeoutRegistry\.schedule/,
  );
});

test('surface changes synchronously retire the old After-delay before fresh scheduling', () => {
  const clock = fakeClock();
  const registry = createPrototypePlaybackTimeoutRegistry(clock);
  const events = [];

  registry.schedule(() => events.push('stale-finish'), 7001);
  assert.deepEqual(clock.delays(), [7001]);

  // Click/navigation/overlay lifecycle now uses this synchronous boundary
  // before mutating the active surface. The next rendered surface then owns
  // one fresh timer.
  registry.clear();
  registry.schedule(() => events.push('fresh-loop'), 301);
  assert.deepEqual(clock.delays(), [301]);

  clock.flush();
  assert.deepEqual(events, ['fresh-loop']);
  assert.equal(registry.size, 0);
});

test('navigation, overlay close/open, and click swaps clear stale delays before state mutation', () => {
  const navigate = functionBody(
    'navigatePrototypePlaybackToFrame',
    'navigatePrototypePlaybackToAdjacentFrame',
  );
  const openOverlay = functionBody(
    'openPrototypePlaybackOverlay',
    'closePrototypePlaybackOverlay',
  );
  const closeOverlay = functionBody(
    'closePrototypePlaybackOverlay',
    'prototypePlaybackFrames',
  );
  const applyAction = functionBody(
    'applyPrototypePlaybackAction',
    'runPrototypePlaybackInteraction',
  );

  assert.ok(
    navigate.indexOf('prototypePlaybackTimeoutRegistry.clear();')
      < navigate.indexOf('state.prototypePlaybackFrameId = frame.id;'),
  );
  assert.ok(
    openOverlay.indexOf('prototypePlaybackTimeoutRegistry.clear();')
      < openOverlay.indexOf('state.prototypePlaybackOverlays ='),
  );
  assert.ok(
    closeOverlay.indexOf('prototypePlaybackTimeoutRegistry.clear();')
      < closeOverlay.indexOf('state.prototypePlaybackOverlays ='),
  );

  const clearCalls = [...applyAction.matchAll(/prototypePlaybackTimeoutRegistry\.clear\(\);/g)]
    .map((match) => match.index);
  const deleteSwap = applyAction.indexOf('state.prototypePlaybackSwaps.delete(instanceId);');
  const setSwap = applyAction.indexOf(
    'state.prototypePlaybackSwaps.set(instanceId, destination.id);',
  );
  assert.equal(clearCalls.length, 2);
  assert.ok(clearCalls[0] < deleteSwap);
  assert.ok(clearCalls[1] < setSwap);
});

test('After-delay baseline return keeps the audit trace symmetric with forward swaps', () => {
  const applyAction = functionBody(
    'applyPrototypePlaybackAction',
    'runPrototypePlaybackInteraction',
  );
  const clearSwap = applyAction.indexOf('state.prototypePlaybackSwaps.delete(instanceId);');
  const setSwap = applyAction.indexOf(
    'state.prototypePlaybackSwaps.set(instanceId, destination.id);',
  );
  const transitionAudits = [...applyAction.matchAll(
    /recordPrototypePlaybackActionAudit\('swap-transition'/g,
  )].map((match) => match.index);
  const clearAudit = applyAction.indexOf(
    "recordPrototypePlaybackActionAudit('swap-clear'",
  );
  const forwardAudit = applyAction.indexOf(
    "recordPrototypePlaybackActionAudit('swap'",
  );

  assert.equal(transitionAudits.length, 2);
  assert.ok(transitionAudits[0] < clearSwap);
  assert.ok(clearSwap < clearAudit);
  assert.ok(transitionAudits[1] < setSwap);
  assert.ok(setSwap < forwardAudit);
});

test('hard reload restores one current surface and schedules its delay once', () => {
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '238:2275',
      prototypePlaybackFrameId: '238:2275',
      prototypePlaybackHistory: ['238:2275'],
      prototypePlaybackSwaps: new Map([['927:2798', '927:3579']]),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map([['927:3685', {
      currentTime: 7,
      duration: 7,
      ended: true,
      paused: true,
      muted: true,
      playbackRate: 1,
    }]]),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(snapshot),
    {
      hasFrame: (id) => id === '238:2275',
      hasNode: (id) => fixtureNodeById.has(id),
    },
  );
  assert.deepEqual(parsed?.swaps, [['927:2798', '927:3579']]);
  assert.equal(parsed?.mediaRuntimeState?.length, 1);

  const restoreStart = viewerSource.indexOf('if (prototypePlaybackReloadRestored) {');
  const restoreEnd = viewerSource.indexOf('initializeDocumentEditRequestUi();', restoreStart);
  const restoreBody = viewerSource.slice(restoreStart, restoreEnd);
  assert.equal(
    (restoreBody.match(/schedulePrototypePlaybackTimeouts\(\);/g) || []).length,
    1,
  );
});

test('Restart cancels delay, transition, media, hover, and overlay owners before republishing', () => {
  const restart = functionBody('restartPrototypePlayback', 'backPrototypePlayback');
  const cancelIndex = restart.indexOf('clearPrototypePlaybackTimers();');
  assert.ok(cancelIndex >= 0);
  for (const stateReset of [
    'state.prototypePlaybackHoveredNode = null;',
    'state.prototypePlaybackSwaps = new Map();',
    'state.prototypePlaybackOverlays = [];',
    'resetPrototypePlaybackMediaOwners();',
    'navigatePrototypePlaybackToFrame(frame, { pushHistory: false })',
  ]) {
    assert.ok(restart.indexOf(stateReset) > cancelIndex, `${stateReset} must follow cancellation`);
  }
});
