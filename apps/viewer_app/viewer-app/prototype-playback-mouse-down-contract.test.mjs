import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  applyPrototypeMediaAction,
  prototypeInteractionsForEvent,
  prototypePointerDownTriggersInteraction,
  prototypePointerGestureUsesDrag,
  prototypeTransitionCss,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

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

function sourceBetween(startToken, endToken) {
  const start = viewerSource.indexOf(startToken);
  const end = viewerSource.indexOf(endToken, start);
  assert.ok(start >= 0 && end > start, `${startToken} source must remain discoverable`);
  return viewerSource.slice(start, end);
}

test('Videos chapter nav point locks the exact Mouse-down media action and nested owner', () => {
  const page = fixtureNodeById.get('1313:2614');
  const frame = fixtureNodeById.get('1335:2563');
  const source = fixtureNodeById.get('1583:2836');
  const sourceParent = fixtureNodeById.get(String(source?.parentId));
  const mediaTarget = fixtureNodeById.get('1575:2735');
  const mouseDown = prototypeInteractionsForEvent(source, 'MOUSE_DOWN')[0];
  const hover = prototypeInteractionsForEvent(source, 'ON_HOVER')[0];
  const action = mouseDown?.actions?.[0];

  assert.deepEqual({
    page: [page?.id, page?.name],
    frame: [frame?.id, frame?.name],
    source: [
      source?.id,
      source?.name,
      source?.type,
      source?.symbolId,
      source?.parentId,
      source?.x,
      source?.y,
      source?.width,
      source?.height,
    ],
    parent: [sourceParent?.id, sourceParent?.name, sourceParent?.type],
    target: [
      mediaTarget?.id,
      mediaTarget?.name,
      mediaTarget?.type,
      mediaTarget?.parentId,
    ],
  }, {
    page: ['1313:2614', '📖 Video chapters'],
    frame: ['1335:2563', 'Example - Video chapters'],
    source: [
      '1583:2836',
      'nav point',
      'INSTANCE',
      '1583:2662',
      '1575:2820',
      2482.5,
      528,
      113.5,
      24,
    ],
    parent: ['1575:2820', 'nav', 'FRAME'],
    target: ['1575:2735', 'video', 'ROUNDED_RECTANGLE', '1575:2734'],
  });
  assert.equal(mouseDown?.id, '1593:2662');
  assert.equal(hover?.id, '1593:2683');
  assert.deepEqual(action, {
    destinationId: mediaTarget.id,
    connectionType: 'UPDATE_MEDIA_RUNTIME',
    transitionType: 'DISSOLVE',
    transitionDuration: 0.4,
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.335, 0.005, 0.235, 1.005],
    preserveScroll: false,
    resetVideoPosition: false,
    mediaAction: 'SKIP_TO',
    mediaSkipToTime: 88,
    mediaSkipByAmount: 10,
  });
  assert.deepEqual(prototypeTransitionCss(action), {
    durationMs: 400,
    easing: 'cubic-bezier(0.335,0.005,0.235,1.005)',
    type: 'DISSOLVE',
  });
  assert.equal(
    mediaTarget?.fills?.find((paint) => paint.type === 'VIDEO')?.videoRef,
    '6759e37d39f83deca8d4b5eee4de74039e83d4ad',
  );
});

test('Mouse-down accepts one primary left or touch press regardless of modifiers', () => {
  assert.match(viewerSource, /\['MOUSE_DOWN', 'Mouse down'\]/);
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
  for (const event of [
    { pointerType: 'mouse', button: 1, isPrimary: true },
    { pointerType: 'mouse', button: 2, isPrimary: true },
    { pointerType: 'pen', button: 2, isPrimary: true },
    { pointerType: 'touch', button: 0, isPrimary: false },
  ]) {
    assert.equal(prototypePointerDownTriggersInteraction(event), false);
  }
});

test('movement after Mouse-down remains a Mouse-up release without a drag owner', () => {
  assert.equal(prototypePointerGestureUsesDrag({
    moved: true,
    dragSource: null,
  }), false);
  assert.equal(prototypePointerGestureUsesDrag({
    moved: true,
    dragSource: fixtureNodeById.get('1583:2836'),
  }), true);
  assert.equal(prototypePointerGestureUsesDrag({
    moved: false,
    overflowScrollActive: true,
  }), true);
});

test('Mouse-down seeks immediately while pointer release, drag, click, and cancel stay distinct', () => {
  const media = {
    currentTime: 12,
    duration: 120,
  };
  const action = prototypeInteractionsForEvent(
    fixtureNodeById.get('1583:2836'),
    'MOUSE_DOWN',
  )[0].actions[0];
  assert.equal(applyPrototypeMediaAction(media, action), true);
  assert.equal(media.currentTime, 88);

  const pointerDownBody = sourceBetween(
    "el.viewport?.addEventListener('pointerdown'",
    "el.viewport?.addEventListener('pointermove'",
  );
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
    pointerDownBody.indexOf('prototypePointerDownTriggersInteraction(event)')
      < pointerDownBody.indexOf("runPrototypePlaybackEvent(source, 'MOUSE_DOWN')"),
  );
  assert.match(
    pointerDownBody,
    /pointerId: event\.pointerId,[\s\S]*?runPrototypePlaybackEvent\(source, 'MOUSE_DOWN'\)/,
  );
  assert.match(
    pointerUpBody,
    /pointerStart\?\.pointerId === event\.pointerId[\s\S]*?eventType = dragged \? 'DRAG' : 'MOUSE_UP'/,
  );
  assert.match(pointerUpBody, /state\.prototypePlaybackSuppressClick = moved \|\| dragged;/);
  assert.match(clickBody, /if \(state\.prototypePlaybackSuppressClick\)/);
  assert.match(
    pointerCancelBody,
    /state\.prototypePlaybackPointerStart = null;[\s\S]*?state\.prototypePlaybackSuppressClick = false;/,
  );
});

test('nested hit testing, focus release, reload, and Restart preserve Mouse-down ownership', () => {
  const pointerDownBody = sourceBetween(
    "el.viewport?.addEventListener('pointerdown'",
    "el.viewport?.addEventListener('pointermove'",
  );
  const hitTestBody = sourceBetween(
    'function prototypePlaybackEventSourceAtClientPoint(',
    'function prototypePlaybackInteractionOwnerAtClientPoint(',
  );
  const restartBody = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );

  assert.match(
    pointerDownBody,
    /activeElement\.blur\(\);[\s\S]*?const mouseDownSource = prototypePlaybackEventSourceAtClientPoint\([\s\S]*?'MOUSE_DOWN'/,
  );
  assert.match(
    hitTestBody,
    /topOverlay[\s\S]*?prototypePlaybackOverlayStack\(\)\.length \* 2[\s\S]*?prototypeInteractionHitNode\(/,
  );

  const savedMedia = {
    currentTime: 88,
    duration: 120,
    ended: false,
    paused: true,
    muted: false,
    playbackRate: 1,
  };
  const serialized = JSON.stringify(createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '1335:2563',
      prototypePlaybackFrameId: '1335:2563',
      prototypePlaybackHistory: ['1335:2563'],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map([['1575:2735', savedMedia]]),
  }));
  const parsed = parsePrototypePlaybackReloadSnapshot(serialized, {
    hasFrame: (id) => id === '1335:2563',
    hasNode: (id) => fixtureNodeById.has(id),
  });
  const restoredState = {};
  const restoredMedia = new Map();
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: restoredMedia,
  }), true);
  assert.deepEqual(restoredMedia.get('1575:2735'), savedMedia);
  assert.match(
    restartBody,
    /clearPrototypePlaybackTimers\(\);[\s\S]*?resetPrototypePlaybackMediaOwners\(\);/,
  );
});
