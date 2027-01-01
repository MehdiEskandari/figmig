import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeInteractionsForEvent,
  prototypePointerGestureUsesDrag,
  prototypePointerUpTriggersInteraction,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const fixture = JSON.parse(fs.readFileSync(
  new URL('./prototype-playback-mouse-up.fixture.json', import.meta.url),
  'utf8',
));
const fixtureNodeById = new Map(
  fixture.nodes.map((node) => [String(node.id), node]),
);
const videosNodes = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest-nodes/00000.json',
    import.meta.url,
  ),
  'utf8',
));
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

test('Videos fixture has no decoded Mouse-up trigger', () => {
  assert.equal(
    videosNodes.reduce((count, node) => (
      count + (node.prototypeInteractions || []).filter(
        (interaction) => interaction?.event?.interactionType === 'MOUSE_UP',
      ).length
    ), 0),
    0,
  );
});

test('Ant Design Switch fixture pins the exact press/release variant chain', () => {
  assert.deepEqual({
    file: fixture.sourceFile,
    job: fixture.sourceJobId,
    sha256: fixture.sourceSha256,
    byteLength: fixture.sourceByteLength,
    mouseUpCount: fixture.sourceMouseUpCount,
    page: [
      fixtureNodeById.get('4006:71522')?.id,
      fixtureNodeById.get('4006:71522')?.name,
    ],
    frame: [
      fixtureNodeById.get('6466:4511')?.id,
      fixtureNodeById.get('6466:4511')?.name,
    ],
    set: [
      fixtureNodeById.get('6466:4527')?.id,
      fixtureNodeById.get('6466:4527')?.name,
    ],
  }, {
    file: 'AntDesignsystem.fig',
    job: '10bc16d23023',
    sha256: '805eeab587a90fcd1c778b1e169aaf4b12cbeda85a373151c2b0fb2773a098d0',
    byteLength: 7152555,
    mouseUpCount: 20,
    page: ['4006:71522', 'switch button🔒'],
    frame: ['6466:4511', 'switch button'],
    set: ['6466:4527', 'Switch'],
  });

  const offPress = prototypeInteractionsForEvent(
    fixtureNodeById.get('6466:4532'),
    'ON_PRESS',
  )[0];
  const offRelease = prototypeInteractionsForEvent(
    fixtureNodeById.get('6466:4534'),
    'MOUSE_UP',
  )[0];
  const onPress = prototypeInteractionsForEvent(
    fixtureNodeById.get('6466:4540'),
    'ON_PRESS',
  )[0];
  const onRelease = prototypeInteractionsForEvent(
    fixtureNodeById.get('6466:4542'),
    'MOUSE_UP',
  )[0];

  assert.deepEqual(
    [offPress.id, offPress.actions[0].destinationId, onPress.id, onPress.actions[0].destinationId],
    ['120125:171256', '6466:4534', '120125:171255', '6466:4542'],
  );
  assert.deepEqual(
    [
      offRelease.id,
      offRelease.event,
      offRelease.actions[0].destinationId,
      onRelease.id,
      onRelease.event,
      onRelease.actions[0].destinationId,
    ],
    [
      '120125:171258',
      {
        interactionType: 'MOUSE_UP',
        interactionMaintained: false,
        interactionDuration: 0,
      },
      '6466:4540',
      '120125:171257',
      {
        interactionType: 'MOUSE_UP',
        interactionMaintained: false,
        interactionDuration: 0,
      },
      '6466:4532',
    ],
  );
  assert.deepEqual(prototypeTransitionCss(offPress.actions[0]), {
    durationMs: 180,
    easing: 'cubic-bezier(0,0,0.58,1)',
    type: 'SMART_ANIMATE',
  });
  assert.deepEqual(prototypeTransitionCss(offRelease.actions[0]), {
    durationMs: 150,
    easing: 'cubic-bezier(0,0,0.58,1)',
    type: 'SMART_ANIMATE',
  });
});

test('Mouse-up accepts only the primary left/touch/pen release and ignores modifiers', () => {
  assert.match(viewerSource, /\['MOUSE_UP', 'Mouse up'\]/);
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
    assert.equal(prototypePointerUpTriggersInteraction(event), true);
  }
  for (const event of [
    { pointerType: 'mouse', button: 1, isPrimary: true },
    { pointerType: 'mouse', button: 2, isPrimary: true },
    { pointerType: 'pen', button: 2, isPrimary: true },
    { pointerType: 'touch', button: 0, isPrimary: false },
  ]) {
    assert.equal(prototypePointerUpTriggersInteraction(event), false);
  }
});

test('Mouse-up stays release-location owned after movement unless On-drag owns the gesture', () => {
  assert.equal(prototypePointerGestureUsesDrag({
    moved: false,
    dragSource: null,
  }), false);
  assert.equal(prototypePointerGestureUsesDrag({
    moved: true,
    dragSource: null,
  }), false, 'moving from a Mouse-down header to a Mouse-up item must still release');
  assert.equal(prototypePointerGestureUsesDrag({
    moved: true,
    dragSource: fixtureNodeById.get('6466:4534'),
  }), true);
  assert.equal(prototypePointerGestureUsesDrag({
    moved: false,
    overflowScrollActive: true,
  }), true);
});

test('release hit ownership stays location-first while drag, click, and cancel remain distinct', () => {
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

  assert.ok(
    pointerUpBody.indexOf('prototypePointerUpTriggersInteraction(event)')
      < pointerUpBody.indexOf("const eventType = dragged ? 'DRAG' : 'MOUSE_UP'"),
  );
  assert.match(
    pointerUpBody,
    /prototypePlaybackEventSourceAtClientPoint\(event\.clientX, event\.clientY, eventType\)[\s\S]*?\|\| pointerStart\?\.source/,
  );
  assert.match(
    pointerUpBody,
    /pointerStart\?\.pointerId === event\.pointerId[\s\S]*?eventType = dragged \? 'DRAG' : 'MOUSE_UP'/,
  );
  assert.match(
    pointerUpBody,
    /prototypePointerGestureUsesDrag\(\{[\s\S]*?dragSource: pointerStart\?\.dragSource/,
  );
  assert.match(pointerUpBody, /state\.prototypePlaybackSuppressClick = moved \|\| dragged;/);
  assert.match(clickBody, /if \(state\.prototypePlaybackSuppressClick\)/);
  assert.match(
    pointerCancelBody,
    /state\.prototypePlaybackPointerStart = null;[\s\S]*?state\.prototypePlaybackSuppressClick = false;/,
  );
});

test('reload excludes transient pointer state and Restart clears it before navigation', () => {
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '6466:4511',
      prototypePlaybackFrameId: '6466:4511',
      prototypePlaybackHistory: ['6466:4511'],
      prototypePlaybackSwaps: new Map([['switch-instance', '6466:4534']]),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
      prototypePlaybackPointerStart: {
        pointerId: 7,
        source: fixtureNodeById.get('6466:4532'),
      },
      prototypePlaybackSuppressClick: true,
    },
  });
  assert.equal(Object.hasOwn(snapshot, 'prototypePlaybackPointerStart'), false);
  assert.equal(Object.hasOwn(snapshot, 'prototypePlaybackSuppressClick'), false);

  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (id) => id === '6466:4511',
    hasNode: (id) => id === 'switch-instance' || fixtureNodeById.has(id),
  });
  const restoredState = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
  }), true);
  assert.equal(restoredState.prototypePlaybackPointerStart, undefined);
  assert.equal(restoredState.prototypePlaybackSuppressClick, undefined);
  assert.equal(restoredState.prototypePlaybackSwaps.get('switch-instance'), '6466:4534');

  const reloadBody = sourceBetween(
    'function restorePrototypePlaybackReloadSessionBeforeInitialRender()',
    'function setPrototypePlaybackMaskHierarchyNodes(',
  );
  const restartBody = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );
  const reloadApply = reloadBody.indexOf('applyPrototypePlaybackReloadSnapshot(');
  const reloadPointerReset = reloadBody.indexOf('state.prototypePlaybackPointerStart = null;');
  const reloadClickReset = reloadBody.indexOf('state.prototypePlaybackSuppressClick = false;');
  assert.ok(reloadPointerReset > reloadApply);
  assert.ok(reloadClickReset > reloadPointerReset);

  const restartPointerReset = restartBody.indexOf('state.prototypePlaybackPointerStart = null;');
  const restartClickReset = restartBody.indexOf('state.prototypePlaybackSuppressClick = false;');
  const restartNavigate = restartBody.indexOf('navigatePrototypePlaybackToFrame(');
  assert.ok(restartPointerReset >= 0);
  assert.ok(restartClickReset > restartPointerReset);
  assert.ok(restartNavigate > restartClickReset);
});
