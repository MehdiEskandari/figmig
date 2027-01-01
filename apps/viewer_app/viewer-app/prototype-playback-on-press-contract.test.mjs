import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeImplicitPressReturnAction,
  prototypeInteractionsForEvent,
  prototypePointerCancelOwnsInteraction,
  prototypePointerDownTriggersInteraction,
  prototypeSwapInstanceId,
  prototypeTemporaryTriggerReleaseEvent,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const fixture = JSON.parse(fs.readFileSync(
  new URL('./prototype-playback-on-press.fixture.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(fixture.nodes.map((node) => [String(node.id), node]));
const communityManifest = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const communityNodeById = new Map(
  communityManifest.nodes.map((node) => [String(node.id), node]),
);
const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

function sourceBetween(startToken, endToken) {
  const start = viewerSource.indexOf(startToken);
  const end = viewerSource.indexOf(endToken, start);
  assert.ok(start >= 0 && end > start, `${startToken} source must remain discoverable`);
  return viewerSource.slice(start, end);
}

test('Ant table fixture pins the real Switch instance and authored press/release chain', () => {
  const instance = nodeById.get('123:4506');
  const press = prototypeInteractionsForEvent(instance, 'ON_PRESS')[0];
  const pressed = nodeById.get(press.actions[0].destinationId);
  const release = prototypeInteractionsForEvent(pressed, 'MOUSE_UP')[0];

  assert.deepEqual({
    file: fixture.sourceFile,
    job: fixture.sourceJobId,
    sha256: fixture.sourceSha256,
    byteLength: fixture.sourceByteLength,
    onPressCount: fixture.sourceOnPressCount,
    pressToMouseUpCount: fixture.sourcePressToMouseUpCount,
    page: [nodeById.get('4006:71524')?.id, nodeById.get('4006:71524')?.name],
    frame: [nodeById.get('4009:74657')?.id, nodeById.get('4009:74657')?.name],
    instance: [
      instance?.id,
      instance?.name,
      instance?.type,
      instance?.symbolId,
      instance?.parentId,
      instance?.x,
      instance?.y,
      instance?.width,
      instance?.height,
    ],
  }, {
    file: 'AntDesignsystem.fig',
    job: '10bc16d23023',
    sha256: '805eeab587a90fcd1c778b1e169aaf4b12cbeda85a373151c2b0fb2773a098d0',
    byteLength: 7152555,
    onPressCount: 81,
    pressToMouseUpCount: 25,
    page: ['4006:71524', 'table🔒'],
    frame: ['4009:74657', 'table'],
    instance: ['123:4506', 'Switch', 'INSTANCE', '90:4488', '161:4974', -732, -519, 32, 20],
  });
  assert.equal(press.id, '120125:171255');
  assert.equal(press.actions[0].destinationId, '90:4490');
  assert.deepEqual(prototypeTransitionCss(press.actions[0]), {
    durationMs: 180,
    easing: 'cubic-bezier(0,0,0.58,1)',
    type: 'SMART_ANIMATE',
  });
  assert.equal(release.id, '120125:171257');
  assert.deepEqual(release.event, {
    interactionType: 'MOUSE_UP',
    interactionMaintained: false,
    interactionDuration: 0,
  });
  assert.equal(release.actions[0].destinationId, '90:4480');
  assert.deepEqual(prototypeTransitionCss(release.actions[0]), {
    durationMs: 150,
    easing: 'cubic-bezier(0,0,0.58,1)',
    type: 'SMART_ANIMATE',
  });
});

test('Community Card implicitly returns from a pressed variant without an authored release', () => {
  const instance = communityNodeById.get('94:1411');
  const baseline = communityNodeById.get(String(instance?.symbolId));
  const press = prototypeInteractionsForEvent(instance, 'ON_PRESS')[0];
  const pressAction = press?.actions?.[0];
  const pressed = communityNodeById.get(String(pressAction?.destinationId));

  assert.deepEqual({
    sourceFile: communityManifest.sourceFile,
    pageId: instance?.pageId,
    frameId: '94:1408',
    instanceId: instance?.id,
    baselineId: baseline?.id,
    pressedId: pressed?.id,
    pressAction,
  }, {
    sourceFile: 'Prototyping in figma (Community).fig',
    pageId: '94:1407',
    frameId: '94:1408',
    instanceId: '94:1411',
    baselineId: '94:1962',
    pressedId: '94:1996',
    pressAction: {
      destinationId: '94:1996',
      navigationType: 'SWAP_STATE',
      connectionType: 'INTERNAL_NODE',
      transitionType: 'SMART_ANIMATE',
      transitionDuration: 0.3,
      easingType: 'INOUT_CUBIC',
      easingFunction: [0.42, 0, 0.58, 1],
    },
  });
  assert.deepEqual(prototypeTransitionCss(pressAction), {
    durationMs: 300,
    easing: 'cubic-bezier(0.42,0,0.58,1)',
    type: 'SMART_ANIMATE',
  });
  assert.equal(prototypeInteractionsForEvent(pressed, 'MOUSE_UP').length, 0);
  assert.equal(prototypeInteractionsForEvent(pressed, 'NONE').length, 0);
  assert.equal(
    prototypeTemporaryTriggerReleaseEvent(
      instance,
      'ON_PRESS',
      (id) => communityNodeById.get(id) || null,
    ),
    'NONE',
  );
  assert.deepEqual(prototypeImplicitPressReturnAction({
    sourceNode: instance,
    swappedDestinationId: pressed.id,
    baselineDestinationId: baseline.id,
  }), {
    ...pressAction,
    destinationId: baseline.id,
  });

  const runEventBody = sourceBetween(
    'function runPrototypePlaybackEvent(',
    'function schedulePrototypePlaybackTimeouts()',
  );
  assert.match(
    runEventBody,
    /normalizedEventType === 'NONE'[\s\S]*?prototypeImplicitPressReturnAction[\s\S]*?applyPrototypePlaybackAction/,
  );
});

test('ON_PRESS activates immediately for one primary pointer without a hold threshold', () => {
  for (const event of [
    { pointerType: 'mouse', button: 0, isPrimary: true },
    { pointerType: 'touch', button: 0, isPrimary: true },
    { pointerType: 'pen', button: 0, isPrimary: true },
    {
      pointerType: 'mouse',
      button: 0,
      isPrimary: true,
      shiftKey: true,
      ctrlKey: true,
      altKey: true,
      metaKey: true,
    },
  ]) {
    assert.equal(prototypePointerDownTriggersInteraction(event), true);
  }
  const pointerDownBody = sourceBetween(
    "el.viewport?.addEventListener('pointerdown'",
    "el.viewport?.addEventListener('pointermove'",
  );
  assert.ok(
    pointerDownBody.indexOf('prototypePointerDownTriggersInteraction(event)')
      < pointerDownBody.indexOf("runPrototypePlaybackEvent(source, 'ON_PRESS')"),
  );
  assert.doesNotMatch(
    pointerDownBody.slice(
      pointerDownBody.indexOf('prototypePointerDownTriggersInteraction(event)'),
      pointerDownBody.indexOf("runPrototypePlaybackEvent(source, 'ON_PRESS')"),
    ),
    /setTimeout|requestAnimationFrame|interactionDuration/,
  );
});

test('release completes authored Mouse-up while cancellation restores the temporary press baseline', () => {
  const instance = nodeById.get('123:4506');
  const baseline = nodeById.get(instance.symbolId);
  const press = prototypeInteractionsForEvent(instance, 'ON_PRESS')[0];
  const pressed = nodeById.get(press.actions[0].destinationId);
  const releaseType = prototypeTemporaryTriggerReleaseEvent(
    instance,
    'ON_PRESS',
    (id) => nodeById.get(id) || null,
  );
  const release = prototypeInteractionsForEvent(pressed, releaseType)[0];

  assert.equal(releaseType, 'MOUSE_UP');
  assert.equal(
    prototypeSwapInstanceId({
      sourceNode: instance,
      destination: pressed,
      getNodeById: (id) => nodeById.get(id) || null,
    }),
    instance.id,
  );
  assert.equal(release.actions[0].destinationId, '90:4480');
  assert.equal(baseline.id, '90:4488');
  assert.match(baseline.name, /Checked=true.+Animation=false/);
  assert.match(pressed.name, /Checked=true.+Animation=true/);
  assert.match(nodeById.get(release.actions[0].destinationId).name, /Checked=false.+Animation=false/);
  assert.deepEqual(prototypeImplicitPressReturnAction({
    sourceNode: instance,
    swappedDestinationId: pressed.id,
    baselineDestinationId: baseline.id,
  }), {
    ...press.actions[0],
    destinationId: baseline.id,
  });
  const pointerStart = {
    pointerId: 12,
    source: instance,
    temporaryReleaseEvent: releaseType,
  };
  assert.equal(prototypePointerCancelOwnsInteraction({
    pointerId: 12,
    isPrimary: true,
  }, pointerStart), true);
  assert.equal(prototypePointerCancelOwnsInteraction({
    pointerId: 13,
    isPrimary: false,
  }, pointerStart), false);
  assert.equal(prototypePointerCancelOwnsInteraction({
    pointerId: 13,
    isPrimary: true,
  }, pointerStart), false);

  const pointerUpBody = sourceBetween(
    "el.viewport?.addEventListener('pointerup'",
    "el.viewport?.addEventListener('pointercancel'",
  );
  const pointerCancelBody = sourceBetween(
    "el.viewport?.addEventListener('pointercancel'",
    "el.viewport?.addEventListener('click'",
  );
  const clickBody = sourceBetween(
    "el.viewport?.addEventListener('click'",
    "window.addEventListener('keydown'",
  );
  assert.match(
    pointerUpBody,
    /eventType = dragged \? 'DRAG' : 'MOUSE_UP'[\s\S]*?runPrototypePlaybackEvent\(source, eventType[\s\S]*?pointerStart\?\.temporaryReleaseEvent/,
  );
  assert.match(
    pointerCancelBody,
    /prototypePointerCancelOwnsInteraction\(event, pointerStart\)[\s\S]*?pointerStart\?\.temporaryReleaseEvent[\s\S]*?runPrototypePlaybackEvent\(pointerStart\.source, 'NONE'\)/,
  );
  assert.doesNotMatch(pointerCancelBody, /runPrototypePlaybackEvent\([\s\S]*?pointerStart\.temporaryReleaseEvent/);
  assert.match(pointerUpBody, /state\.prototypePlaybackSuppressClick = moved \|\| dragged;/);
  assert.match(clickBody, /if \(state\.prototypePlaybackSuppressClick\)/);
});

test('an early release replaces the press transition while reload and Restart clear transient press state', () => {
  const transitionBody = sourceBetween(
    'function applyPrototypePlaybackTransition(',
    'function scrollPrototypePlaybackToNode(',
  );
  assert.match(
    transitionBody,
    /if \(prototypePlaybackTransitionTimer\)[\s\S]*?window\.clearTimeout\(prototypePlaybackTransitionTimer\)[\s\S]*?prototypePlaybackTransitionTimer = window\.setTimeout/,
  );

  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '4009:74657',
      prototypePlaybackFrameId: '4009:74657',
      prototypePlaybackHistory: ['4009:74657'],
      prototypePlaybackSwaps: new Map([['123:4506', '90:4490']]),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
      prototypePlaybackPointerStart: {
        pointerId: 3,
        source: nodeById.get('123:4506'),
        temporaryReleaseEvent: 'MOUSE_UP',
      },
      prototypePlaybackSuppressClick: true,
    },
  });
  assert.equal(Object.hasOwn(snapshot, 'prototypePlaybackPointerStart'), false);
  assert.equal(Object.hasOwn(snapshot, 'prototypePlaybackSuppressClick'), false);
  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (id) => id === '4009:74657',
    hasNode: (id) => nodeById.has(id),
  });
  const restored = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restored,
  }), true);
  assert.equal(restored.prototypePlaybackSwaps.has('123:4506'), false);
  assert.equal(restored.prototypePlaybackPointerStart, undefined);
  assert.equal(restored.prototypePlaybackSuppressClick, undefined);

  const restartBody = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );
  const pointerReset = restartBody.indexOf('state.prototypePlaybackPointerStart = null;');
  const clickReset = restartBody.indexOf('state.prototypePlaybackSuppressClick = false;');
  const navigate = restartBody.indexOf('navigatePrototypePlaybackToFrame(');
  assert.ok(pointerReset >= 0);
  assert.ok(clickReset > pointerReset);
  assert.ok(navigate > clickReset);
});
