import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  applyPrototypeMediaAction,
  choosePrototypeStartingFrame,
  formatPrototypeMediaTimestamp,
  normalizePrototypeOpenUrl,
  normalizePrototypeOverlayPositionType,
  openPrototypeLink,
  partitionPrototypeInstanceInteractions,
  prototypeEasingProgress,
  prototypeInteractionHitNode,
  prototypeInteractionOwnerHitNode,
  prototypeInteractionOwnerId,
  prototypeImplicitHoverReturnAction,
  prototypeInteractionsForEvent,
  prototypeKeyboardTriggerMatches,
  prototypeKeyboardTriggerLabel,
  mergePrototypeInteractions,
  prototypeMediaInteractionsBeyondDuration,
  prototypeMediaInteractionsCrossed,
  prototypeMediaPaintStack,
  prototypeTopVisibleVideoPaint,
  prototypeMatchingVariantNodeIds,
  prototypeVariantGeometryOwnedDestinationIds,
  prototypeOpenLinkLabel,
  prototypeOverlayContainsPoint,
  prototypeOverlayPlacement,
  prototypeOverlaySettings,
  prototypePresentationFrameForNode,
  prototypePrimaryAction,
  prototypePagedVariantDestinationId,
  normalizePrototypeScrollPosition,
  prototypeScrollOffsetAfterDelta,
  prototypeSmoothScrollStep,
  prototypeScrollPositionTranslation,
  prototypeScrollRangeFromRects,
  prototypeSwappedVariantTransform,
  prototypeTemporaryTriggerReleaseEvent,
  remapPrototypeInstanceEntryMap,
  prototypeSwapInstanceId,
  prototypeSwapTransitionInstance,
  prototypeTransitionCss,
  prototypeVideoHandoffTime,
  prototypeVideoRuntimeForDestination,
  prototypeVideoRuntimePlaybackState,
  prototypeVideoShouldRetryMutedPlayback,
  prototypeVideoStateMatchKey,
  parsePrototypeMediaTimestamp,
} from './prototype-playback-utils.js';

const communityScrollFixtureUrl = new URL(
  './prototype-scroll-community.fixture.json',
  import.meta.url,
);
const iosInteractiveComponentFixtureUrl = new URL(
  '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json',
  import.meta.url,
);

test('prototype media timestamps use Figma mm:ss.hh formatting', () => {
  assert.equal(formatPrototypeMediaTimestamp(2.5), '00:02.50');
  assert.equal(formatPrototypeMediaTimestamp(62.345), '01:02.35');
  assert.equal(parsePrototypeMediaTimestamp('00:02.50'), 2.5);
  assert.equal(parsePrototypeMediaTimestamp('01:02.3'), 62.3);
  assert.equal(parsePrototypeMediaTimestamp('broken', 1.25), 1.25);
});

test('prototype nested-scroll offsets follow axis intent and clamp to content bounds', () => {
  assert.deepEqual(prototypeScrollOffsetAfterDelta({
    direction: 'VERTICAL',
    current: { x: 0, y: 0 },
    deltaY: 120,
    minY: -644,
  }), { x: 0, y: -120 });
  assert.deepEqual(prototypeScrollOffsetAfterDelta({
    direction: 'VERTICAL',
    current: { x: 0, y: -120 },
    deltaY: 1000,
    minY: -644,
  }), { x: 0, y: -644 });
  assert.deepEqual(prototypeScrollOffsetAfterDelta({
    direction: 'VERTICAL',
    current: { x: 0, y: -644 },
    deltaY: -200,
    minY: -644,
  }), { x: 0, y: -444 });
  assert.deepEqual(prototypeScrollOffsetAfterDelta({
    direction: 'HORIZONTAL',
    current: { x: 0, y: 0 },
    deltaY: 80,
    minX: -580,
  }), { x: -80, y: 0 });
  assert.deepEqual(prototypeScrollOffsetAfterDelta({
    direction: 'BOTH',
    current: { x: -20, y: -30 },
    deltaX: 40,
    deltaY: -10,
    minX: -100,
    minY: -100,
  }), { x: -60, y: -20 });
});

test('prototype wheel scrolling advances continuously and settles exactly on its target', () => {
  const first = prototypeSmoothScrollStep({
    current: { x: 0, y: 0 },
    target: { x: 0, y: -400 },
    elapsedMs: 16,
  });
  assert.equal(first.x, 0);
  assert.ok(first.y < 0 && first.y > -400);
  assert.equal(first.done, false);

  let current = { x: 0, y: 0 };
  for (let index = 0; index < 40; index += 1) {
    current = prototypeSmoothScrollStep({
      current,
      target: { x: -120, y: -400 },
      elapsedMs: 16,
    });
    if (current.done) break;
  }
  assert.deepEqual(current, { x: -120, y: -400, done: true });

  assert.deepEqual(prototypeSmoothScrollStep({
    current: { x: -30, y: -120 },
    target: { x: -30, y: -120 },
    elapsedMs: 0,
  }), { x: -30, y: -120, done: true });
});

test('prototype nested-scroll ranges are invariant to instance and overlay origins', () => {
  assert.deepEqual(prototypeScrollRangeFromRects(
    { x: 2044, y: 283, width: 600, height: 146 },
    [
      { x: 2068, y: 307, width: 155, height: 98 },
      { x: 2961, y: 307, width: 155, height: 98 },
    ],
  ), { minX: -472, minY: 0 });
  assert.deepEqual(prototypeScrollRangeFromRects(
    { x: 2880, y: 287, width: 600, height: 146 },
    [
      { x: 2904, y: 311, width: 155, height: 98 },
      { x: 3797, y: 311, width: 155, height: 98 },
    ],
  ), { minX: -472, minY: 0 });
});

test('prototype paged variants resolve vertical drag to the adjacent authored offset', () => {
  const variants = [
    { id: 'loop-end', offset: 0 },
    { id: 'screen-1', offset: -520 },
    { id: 'screen-2', offset: -1040 },
    { id: 'screen-3', offset: -1560 },
    { id: 'loop-beginning', offset: -2080 },
  ];
  assert.equal(prototypePagedVariantDestinationId({
    currentId: 'screen-1',
    variants,
    deltaY: -300,
    pageSize: 520,
  }), 'screen-2');
  assert.equal(prototypePagedVariantDestinationId({
    currentId: 'screen-2',
    variants,
    deltaY: 300,
    pageSize: 520,
  }), 'screen-1');
  assert.equal(prototypePagedVariantDestinationId({
    currentId: 'screen-1',
    variants,
    deltaX: 300,
    deltaY: 20,
    pageSize: 520,
  }), '');
});

test('prototype variant swaps preserve instance scale and center destination geometry', () => {
  const transform = prototypeSwappedVariantTransform({
    target: { x: 14312, y: 4668, width: 251.08, height: 160.3 },
    source: { x: 1576, y: 928.5, width: 437, height: 279 },
    destination: { x: 2112, y: 888, width: 632, height: 360 },
  });
  assert.ok(transform);
  assert.equal(Math.round(transform.width * 100) / 100, 363.12);
  assert.equal(Math.round(transform.height * 100) / 100, 206.84);
  assert.equal(Math.round(transform.x * 100) / 100, 14255.98);
  assert.equal(Math.round(transform.y * 100) / 100, 4644.73);
});

test('prototype Fixed cancels only its owning scrolling ancestor translation', () => {
  assert.equal(
    normalizePrototypeScrollPosition('fixed_when_child_of_scrolling_frame'),
    'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
  );
  assert.equal(normalizePrototypeScrollPosition('sticky'), 'STICKY_SCROLLS');
  assert.deepEqual(prototypeScrollPositionTranslation({
    behavior: 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
    direction: 'BOTH',
    scrollOffset: { x: -90, y: -140 },
  }), { x: 0, y: 0 });
});

test('prototype Sticky scrolls, sticks to the top edge, and unsticks on reverse scroll', () => {
  const geometry = {
    behavior: 'STICKY_SCROLLS',
    direction: 'VERTICAL',
    ownerRect: { x: 20, y: 180, width: 240, height: 48 },
    containerRect: { x: 0, y: 100, width: 320, height: 400 },
  };
  assert.deepEqual(prototypeScrollPositionTranslation({
    ...geometry,
    scrollOffset: { x: 0, y: -40 },
  }), { x: 0, y: -40 });
  assert.deepEqual(prototypeScrollPositionTranslation({
    ...geometry,
    scrollOffset: { x: 0, y: -160 },
  }), { x: 0, y: -80 });
  assert.deepEqual(prototypeScrollPositionTranslation({
    ...geometry,
    scrollOffset: { x: 0, y: -20 },
  }), { x: 0, y: -20 });
});

test('prototype Sticky remains inside a nested direct parent and keeps horizontal movement', () => {
  const geometry = {
    behavior: 'STICKY_SCROLLS',
    direction: 'BOTH',
    ownerRect: { x: 40, y: 160, width: 180, height: 40 },
    containerRect: { x: 0, y: 100, width: 320, height: 300 },
    directParentRect: { x: 20, y: 140, width: 240, height: 180 },
  };
  assert.deepEqual(prototypeScrollPositionTranslation({
    ...geometry,
    scrollOffset: { x: -30, y: -90 },
  }), { x: -30, y: -60 });
  assert.deepEqual(prototypeScrollPositionTranslation({
    ...geometry,
    scrollOffset: { x: -30, y: -260 },
  }), { x: -30, y: -140 });
  assert.deepEqual(prototypeScrollPositionTranslation({
    ...geometry,
    direction: 'HORIZONTAL',
    scrollOffset: { x: -30, y: -260 },
  }), { x: -30, y: -260 });
});

test('public Community fixture preserves real Fixed and Sticky records without inventing a scroll ancestor', async () => {
  const fixture = JSON.parse(await readFile(communityScrollFixtureUrl, 'utf8'));
  const nodeById = new Map(fixture.nodes.map((node) => [String(node.id), node]));
  const frame = nodeById.get('94:1408');
  const horizontalScroller = nodeById.get('94:1428');
  const fixedNodes = ['94:1441', '94:1450', '94:1451'].map((id) => nodeById.get(id));
  const stickyNodes = ['94:1432', '94:1436', '94:1437'].map((id) => nodeById.get(id));

  assert.equal(fixture.sourceFile, 'Prototyping in figma (Community).fig');
  assert.equal(
    fixture.sourceSha256,
    'e019c848ea1409b5ece9cc5fc5b1f44477feacc385213d858d06124fbd4ae75e',
  );
  assert.equal(fixture.page.id, '94:1407');
  assert.deepEqual(fixture.inventory, {
    FIXED_WHEN_CHILD_OF_SCROLLING_FRAME: 26,
    STICKY_SCROLLS: 24,
  });
  assert.equal(frame.scrollDirection, undefined);
  assert.equal(horizontalScroller.parentId, frame.id);
  assert.equal(horizontalScroller.scrollDirection, 'HORIZONTAL');
  assert.equal(nodeById.get('94:1436').parentId, frame.id);
  assert.equal(nodeById.get('94:1437').parentId, '94:1436');
  for (const node of fixedNodes) {
    assert.equal(node.parentId, frame.id);
    assert.equal(
      normalizePrototypeScrollPosition(node.scrollBehavior),
      'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
    );
  }
  for (const node of stickyNodes) {
    assert.equal(
      normalizePrototypeScrollPosition(node.scrollBehavior),
      'STICKY_SCROLLS',
    );
  }

  const scrollAncestorsFor = (node) => {
    const ancestors = [];
    const seen = new Set();
    let cursor = nodeById.get(String(node?.parentId || ''));
    while (cursor?.id && !seen.has(String(cursor.id))) {
      seen.add(String(cursor.id));
      if (String(cursor.scrollDirection || 'NONE') !== 'NONE') {
        ancestors.push(cursor.id);
      }
      cursor = nodeById.get(String(cursor.parentId || ''));
    }
    return ancestors;
  };
  for (const node of [...fixedNodes, ...stickyNodes]) {
    assert.deepEqual(scrollAncestorsFor(node), []);
  }
});

test('prototype media hit events fire only when playback crosses their timestamps', () => {
  const node = {
    prototypeInteractions: [
      { id: 'a', event: { interactionType: 'ON_MEDIA_HIT', mediaHitTime: 1 } },
      { id: 'b', event: { interactionType: 'ON_MEDIA_HIT', mediaHitTime: 2.5 } },
      { id: 'c', event: { interactionType: 'ON_MEDIA_END' } },
    ],
  };
  assert.deepEqual(prototypeMediaInteractionsCrossed(node, 0.8, 2).map((entry) => entry.id), ['a']);
  assert.deepEqual(prototypeMediaInteractionsCrossed(node, 2, 3).map((entry) => entry.id), ['b']);
  assert.deepEqual(prototypeMediaInteractionsCrossed(node, 3, 1), []);
});

test('prototype media end resolves only hit events authored beyond finite duration', () => {
  const node = {
    prototypeInteractions: [
      { id: 'before-end', event: { interactionType: 'ON_MEDIA_HIT', mediaHitTime: 7 } },
      { id: 'at-end', event: { interactionType: 'ON_MEDIA_HIT', mediaHitTime: 10 } },
      { id: 'past-end', event: { interactionType: 'ON_MEDIA_HIT', mediaHitTime: 12 } },
      { id: 'ended', event: { interactionType: 'ON_MEDIA_END' } },
    ],
  };
  assert.deepEqual(
    prototypeMediaInteractionsBeyondDuration(node, 10).map((entry) => entry.id),
    ['past-end'],
  );
  assert.deepEqual(prototypeMediaInteractionsBeyondDuration(node, Number.NaN), []);
});

test('prototype video state keys follow Figma matching names, hierarchy, duplicate order, and asset', () => {
  const nodes = [
    { id: 'source-frame', type: 'FRAME' },
    { id: 'source-group', name: 'Media', parentId: 'source-frame' },
    { id: 'source-video-a', name: 'video', parentId: 'source-group' },
    { id: 'source-video-b', name: 'video', parentId: 'source-group' },
    { id: 'destination-frame', type: 'FRAME' },
    { id: 'destination-group', name: 'Media', parentId: 'destination-frame' },
    { id: 'destination-video-a', name: 'video', parentId: 'destination-group' },
    { id: 'destination-video-b', name: 'video', parentId: 'destination-group' },
  ];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map([
    ['source-frame', ['source-group']],
    ['source-group', ['source-video-a', 'source-video-b']],
    ['destination-frame', ['destination-group']],
    ['destination-group', ['destination-video-a', 'destination-video-b']],
  ]);
  const keyFor = (nodeId, frameId, videoRef = 'asset-a') => prototypeVideoStateMatchKey({
    node: byId.get(nodeId),
    frameId,
    videoRef,
    getNodeById: (id) => byId.get(id) || null,
    getChildrenById: (id) => children.get(id) || [],
  });
  assert.equal(
    keyFor('source-video-a', 'source-frame'),
    keyFor('destination-video-a', 'destination-frame'),
  );
  assert.equal(
    keyFor('source-video-b', 'source-frame'),
    keyFor('destination-video-b', 'destination-frame'),
  );
  assert.notEqual(
    keyFor('source-video-a', 'source-frame'),
    keyFor('destination-video-b', 'destination-frame'),
  );
  assert.notEqual(
    keyFor('source-video-a', 'source-frame'),
    keyFor('destination-video-a', 'destination-frame', 'asset-b'),
  );
});

test('prototype video handoff preserves progress and clamps it to loaded duration', () => {
  assert.equal(prototypeVideoHandoffTime({ currentTime: 4.25 }, 1, 12), 4.25);
  assert.equal(prototypeVideoHandoffTime({ currentTime: 14 }, 1, 12), 12);
  assert.equal(prototypeVideoHandoffTime(null, 1.5, 12), 1.5);
});

test('prototype video runtime restore keeps same-node playback state over authored defaults', () => {
  assert.deepEqual(
    prototypeVideoRuntimePlaybackState(
      { paused: false, muted: true, playbackRate: 1.25 },
      { autoplay: false, muted: false, playbackRate: 1 },
    ),
    { paused: false, muted: true, playbackRate: 1.25 },
  );
  assert.deepEqual(
    prototypeVideoRuntimePlaybackState(
      null,
      { autoplay: false, muted: true, playbackRate: 0.75 },
    ),
    { paused: true, muted: true, playbackRate: 0.75 },
  );
});

test('prototype video destination runtime separates frame navigation from component Change-to', () => {
  const playingComponentHandoff = {
    paused: false,
    muted: false,
    playbackRate: 1.25,
    preservePlaybackState: true,
  };
  assert.equal(prototypeVideoRuntimeForDestination({
    handoff: playingComponentHandoff,
    playback: { autoplay: false, muted: true },
  }), playingComponentHandoff);
  assert.equal(prototypeVideoRuntimeForDestination({
    handoff: playingComponentHandoff,
    playback: { autoplay: true, muted: false },
  }), null);
  assert.equal(prototypeVideoRuntimeForDestination({
    handoff: { ...playingComponentHandoff, preservePlaybackState: false },
    playback: { autoplay: false, muted: false },
  }), null);

  const retainedRuntime = { paused: false, muted: true, playbackRate: 0.75 };
  assert.equal(prototypeVideoRuntimeForDestination({ retainedRuntime }), retainedRuntime);
});

test('prototype autoplay retries muted only for a browser policy rejection', () => {
  const policyError = Object.assign(new Error('play requires activation'), {
    name: 'NotAllowedError',
  });

  assert.equal(prototypeVideoShouldRetryMutedPlayback(policyError, {
    shouldPlay: true,
    muted: false,
  }), true);
  assert.equal(prototypeVideoShouldRetryMutedPlayback(policyError, {
    shouldPlay: true,
    muted: true,
  }), false);
  assert.equal(prototypeVideoShouldRetryMutedPlayback(policyError, {
    shouldPlay: false,
    muted: false,
  }), false);
  assert.equal(prototypeVideoShouldRetryMutedPlayback(
    Object.assign(new Error('decode failed'), { name: 'NotSupportedError' }),
    { shouldPlay: true, muted: false },
  ), false);
});

test('prototype media paint stack interleaves later document siblings above each video owner', () => {
  const nodes = [
    { id: 'frame' },
    { id: 'video-a', video: true },
    { id: 'play-control' },
    { id: 'video-b', video: true },
    { id: 'caption' },
  ];
  assert.deepEqual(
    prototypeMediaPaintStack(nodes, (node) => node.video === true),
    [
      { kind: 'media', layer: 1, node: nodes[1] },
      { kind: 'overlay', layer: 1, nodes: [nodes[2]] },
      { kind: 'media', layer: 2, node: nodes[3] },
      { kind: 'overlay', layer: 2, nodes: [nodes[4]] },
    ],
  );
});

test('prototype playback binds the topmost visible video fill', () => {
  const paints = [
    { type: 'VIDEO', videoRef: 'background-video' },
    { type: 'VIDEO', videoRef: 'hidden-video', visible: false },
    { type: 'VIDEO', videoRef: 'foreground-video' },
  ];
  assert.equal(prototypeTopVisibleVideoPaint(paints), paints[2]);
  assert.equal(prototypeTopVisibleVideoPaint([{ type: 'IMAGE' }]), null);
});

test('prototype media actions control playback, sound, seeking, and playback rate', () => {
  const calls = [];
  const media = {
    paused: true,
    muted: false,
    currentTime: 8,
    duration: 10,
    playbackRate: 1,
    play() {
      calls.push('play');
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      calls.push('pause');
      this.paused = true;
    },
  };
  assert.equal(applyPrototypeMediaAction(media, { mediaAction: 'TOGGLE_PLAY_PAUSE' }), true);
  assert.deepEqual(calls, ['play']);
  assert.equal(applyPrototypeMediaAction(media, { mediaAction: 'TOGGLE_PLAY_PAUSE' }), true);
  assert.deepEqual(calls, ['play', 'pause']);
  applyPrototypeMediaAction(media, { mediaAction: 'TOGGLE_MUTE_UNMUTE' });
  assert.equal(media.muted, true);
  applyPrototypeMediaAction(media, { mediaAction: 'SKIP_FORWARD', mediaSkipByAmount: 5 });
  assert.equal(media.currentTime, 10);
  applyPrototypeMediaAction(media, { mediaAction: 'SKIP_BACKWARD', mediaSkipByAmount: 2.5 });
  assert.equal(media.currentTime, 7.5);
  applyPrototypeMediaAction(media, { mediaAction: 'SKIP_TO', mediaSkipToTime: 2.5 });
  assert.equal(media.currentTime, 2.5);
  applyPrototypeMediaAction(media, { mediaAction: 'SET_PLAYBACK_RATE', mediaPlaybackRate: 1.5 });
  assert.equal(media.playbackRate, 1.5);
});

test('prototype play actions restart ended media at its authored trim start', () => {
  const calls = [];
  const media = {
    paused: true,
    ended: true,
    currentTime: 18,
    duration: 18,
    dataset: {
      prototypeVideoStartMs: '2500',
    },
    play() {
      calls.push(['play', this.currentTime]);
      this.paused = false;
      this.ended = false;
      return Promise.resolve();
    },
  };

  assert.equal(applyPrototypeMediaAction(media, { mediaAction: 'PLAY' }), true);
  assert.equal(media.currentTime, 2.5);
  assert.equal(media.paused, false);
  assert.deepEqual(calls, [['play', 2.5]]);
});

test('prototype media actions consume retained state while a swapped owner loads metadata', () => {
  const calls = [];
  const media = {
    paused: true,
    ended: false,
    currentTime: 0,
    duration: Number.NaN,
    muted: false,
    dataset: {
      prototypeVideoStartMs: '1250',
    },
    play() {
      calls.push(['play', this.currentTime]);
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      calls.push(['pause', this.currentTime]);
      this.paused = true;
    },
  };
  const endedRuntime = {
    currentTime: 18,
    duration: 18,
    ended: true,
    paused: true,
    muted: false,
  };

  assert.equal(
    applyPrototypeMediaAction(
      media,
      { mediaAction: 'TOGGLE_PLAY_PAUSE' },
      endedRuntime,
    ),
    true,
  );
  assert.equal(media.currentTime, 1.25);
  assert.equal(media.paused, false);
  assert.deepEqual(calls, [['play', 1.25]]);
});

test('prototype event matching respects pointer type and keyboard key codes', () => {
  const node = {
    prototypeInteractions: [
      { event: { interactionType: 'ON_CLICK' }, actions: [{ navigationType: 'NAVIGATE' }] },
      { event: { interactionType: 'ON_KEY_DOWN', keyTrigger: { keyCodes: [13] } }, actions: [{ navigationType: 'SWAP_STATE' }] },
    ],
  };
  assert.equal(prototypeInteractionsForEvent(node, 'on_click').length, 1);
  assert.equal(prototypeInteractionsForEvent(node, 'ON_KEY_DOWN', { keyCode: 13 }).length, 1);
  assert.equal(prototypeInteractionsForEvent(node, 'ON_KEY_DOWN', { keyCode: 27 }).length, 0);
  assert.equal(prototypePrimaryAction(prototypeInteractionsForEvent(node, 'ON_CLICK')[0]).navigationType, 'NAVIGATE');
});

test('prototype keyboard matching treats decoded modifiers as an exact chord and suppresses repeat', () => {
  const spaceEvent = {
    interactionType: 'ON_KEY_DOWN',
    keyTrigger: { keyCodes: [32], triggerDevice: 'KEYBOARD' },
  };
  const shiftKEvent = {
    interactionType: 'ON_KEY_DOWN',
    keyTrigger: { keyCodes: [16, 75], triggerDevice: 'KEYBOARD' },
  };

  assert.equal(prototypeKeyboardTriggerMatches(spaceEvent, {
    keyCode: 32,
  }), true);
  assert.equal(prototypeKeyboardTriggerMatches(spaceEvent, {
    keyCode: 32,
    shiftKey: true,
  }), false);
  assert.equal(prototypeKeyboardTriggerMatches(spaceEvent, {
    keyCode: 32,
    ctrlKey: true,
  }), false);
  assert.equal(prototypeKeyboardTriggerMatches(spaceEvent, {
    keyCode: 32,
    repeat: true,
  }), false);
  assert.equal(prototypeKeyboardTriggerMatches(shiftKEvent, {
    keyCode: 75,
    shiftKey: true,
  }), true);
  assert.equal(prototypeKeyboardTriggerMatches(shiftKEvent, {
    keyCode: 75,
  }), false);
  assert.equal(prototypeKeyboardTriggerMatches(shiftKEvent, {
    keyCode: 16,
    shiftKey: true,
  }), false);
});

test('While pressing releases through the destination NONE rollback contract', () => {
  const pressNode = {
    prototypeInteractions: [
      {
        event: { interactionType: 'ON_PRESS' },
        actions: [{ navigationType: 'SWAP_STATE' }],
      },
    ],
  };
  const mouseDownNode = {
    prototypeInteractions: [
      {
        event: { interactionType: 'MOUSE_DOWN' },
        actions: [{ navigationType: 'SWAP_STATE' }],
      },
    ],
  };
  assert.equal(
    prototypeTemporaryTriggerReleaseEvent(pressNode, 'ON_PRESS'),
    'NONE',
  );
  assert.equal(
    prototypeTemporaryTriggerReleaseEvent(mouseDownNode, 'MOUSE_DOWN'),
    '',
  );
  assert.equal(
    prototypeTemporaryTriggerReleaseEvent(pressNode, 'ON_CLICK'),
    '',
  );
});

test('nested instance roots retain instance-authored interactions without duplicating component actions', () => {
  const instanceClick = {
    id: 'instance-click',
    event: { interactionType: 'ON_CLICK' },
    actions: [{ navigationType: 'SWAP_STATE' }],
  };
  const componentHover = {
    id: 'component-hover',
    event: { interactionType: 'ON_HOVER' },
    actions: [],
  };
  assert.deepEqual(
    mergePrototypeInteractions(
      [instanceClick],
      [{ ...instanceClick }, componentHover],
    ),
    [instanceClick, componentHover],
  );
});

test('instance interaction summaries separate own actions from inherited variant actions', () => {
  const inheritedChange = {
    id: 'variant-change',
    event: { interactionType: 'ON_CLICK' },
    actions: [{ navigationType: 'SWAP_STATE', destinationId: 'variant-play' }],
  };
  const inheritedKeyChange = {
    id: 'variant-key-change',
    event: {
      interactionType: 'ON_KEY_DOWN',
      keyTrigger: { keyCodes: [32], triggerDevice: 'KEYBOARD' },
    },
    actions: [{ navigationType: 'SWAP_STATE', destinationId: 'variant-play' }],
  };
  const ownKeyMediaAction = {
    id: 'instance-key-media',
    event: {
      interactionType: 'ON_KEY_DOWN',
      keyTrigger: { keyCodes: [32], triggerDevice: 'KEYBOARD' },
    },
    actions: [{ connectionType: 'UPDATE_MEDIA_RUNTIME', mediaAction: 'TOGGLE_PLAY_PAUSE' }],
  };
  const ownMediaAction = {
    id: 'instance-media',
    event: { interactionType: 'ON_CLICK' },
    actions: [{ connectionType: 'UPDATE_MEDIA_RUNTIME', mediaAction: 'TOGGLE_PLAY_PAUSE' }],
  };
  const component = {
    id: 'variant-pause',
    prototypeInteractions: [inheritedChange, inheritedKeyChange],
  };
  const instance = {
    id: 'player-control',
    type: 'INSTANCE',
    symbolId: component.id,
    prototypeInteractions: [
      inheritedChange,
      inheritedKeyChange,
      ownKeyMediaAction,
      ownMediaAction,
    ],
  };
  const groups = partitionPrototypeInstanceInteractions(
    instance,
    (id) => id === component.id ? component : null,
  );
  assert.deepEqual(groups.own, [ownMediaAction, ownKeyMediaAction]);
  assert.deepEqual(groups.inherited, [inheritedKeyChange, inheritedChange]);
  assert.deepEqual(
    partitionPrototypeInstanceInteractions(
      { ...instance, type: 'FRAME' },
      () => component,
    ),
    {
      own: [
        ownMediaAction,
        ownKeyMediaAction,
        inheritedKeyChange,
        inheritedChange,
      ],
      inherited: [],
    },
  );
});

test('keyboard interaction summaries use Figma key names', () => {
  assert.equal(prototypeKeyboardTriggerLabel({
    keyTrigger: { keyCodes: [32], triggerDevice: 'KEYBOARD' },
  }), 'Key (Space)');
  assert.equal(prototypeKeyboardTriggerLabel({
    keyTrigger: { keyCodes: [13, 65], triggerDevice: 'KEYBOARD' },
  }), 'Key (Enter + A)');
  assert.equal(prototypeKeyboardTriggerLabel({}), 'Key/gamepad');
});

test('component state swaps target the instance whose component set owns the destination', () => {
  const nodes = new Map([
    ['outer-instance', { id: 'outer-instance', type: 'INSTANCE', symbolId: 'outer-start' }],
    ['outer-start', { id: 'outer-start', parentId: 'outer-set' }],
    ['outer-end', { id: 'outer-end', parentId: 'outer-set' }],
    ['nested-start', { id: 'nested-start', parentId: 'nested-set' }],
    ['nested-end', { id: 'nested-end', parentId: 'nested-set' }],
  ]);
  const getNodeById = (id) => nodes.get(id) || null;
  const sourceNode = {
    id: 'virtual-nested-root',
    originInstanceId: 'outer-instance',
    prototypePlaybackInstanceId: 'virtual-nested-instance',
    prototypePlaybackInstanceSymbolId: 'nested-start',
  };
  assert.equal(prototypeSwapInstanceId({
    sourceNode,
    destination: nodes.get('outer-end'),
    getNodeById,
  }), 'outer-instance');
  assert.equal(prototypeSwapInstanceId({
    sourceNode,
    destination: nodes.get('nested-end'),
    getNodeById,
  }), 'virtual-nested-instance');
});

test('nested virtual state swaps retain a materialized transition owner', () => {
  const clickedDescendant = {
    id: 'virtual:virtual:outer:nested:toggle-label',
    x: 14,
    y: 22,
    width: 24,
    height: 12,
    prototypePlaybackInstanceId: 'virtual:outer:nested',
    prototypePlaybackInstanceSymbolId: 'nested-off',
  };
  const materializedRoot = {
    id: 'virtual:virtual:outer:nested:nested-off',
    x: 10,
    y: 18,
    width: 96,
    height: 32,
    pageId: 'prototype-page',
    virtualSymbolRoot: true,
    prototypePlaybackInstanceId: 'virtual:outer:nested',
    prototypePlaybackInstanceSymbolId: 'nested-off',
  };
  assert.deepEqual(
    prototypeSwapTransitionInstance({
      instanceId: 'virtual:outer:nested',
      sourceNode: clickedDescendant,
      renderableNodes: [clickedDescendant, materializedRoot],
    }),
    {
      ...materializedRoot,
      id: 'virtual:outer:nested',
      type: 'INSTANCE',
      symbolId: 'nested-off',
    },
    'the virtual owner uses the complete nested root bounds for Smart Animate or Dissolve',
  );
  const decoded = {
    id: 'decoded-instance',
    type: 'INSTANCE',
    symbolId: 'decoded-off',
  };
  assert.equal(
    prototypeSwapTransitionInstance({
      instanceId: decoded.id,
      sourceNode: clickedDescendant,
      renderableNodes: [materializedRoot],
      getNodeById: (id) => id === decoded.id ? decoded : null,
    }),
    decoded,
    'decoded top-level instances retain the existing transition path',
  );
});

test('iOS nested segmented option changes the outer picker variant', { skip: !hasFixture(new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(await readFile(iosInteractiveComponentFixtureUrl, 'utf8'));
  const fixtureNodeById = new Map(
    manifest.nodes.map((node) => [String(node.id), node]),
  );
  const rightVariant = fixtureNodeById.get('6:823');
  const leftVariant = fixtureNodeById.get('6:826');
  const nestedOption = fixtureNodeById.get('6:824');
  const action = nestedOption?.prototypeInteractions?.[0]?.actions?.[0];
  const outerInstance = {
    id: 'picker-instance',
    type: 'INSTANCE',
    symbolId: rightVariant.id,
  };
  const renderedNestedOption = {
    ...nestedOption,
    id: 'virtual:picker-instance:6:824',
    originInstanceId: outerInstance.id,
    prototypePlaybackInstanceId: 'virtual:picker-instance:6:824',
    prototypePlaybackInstanceSymbolId: nestedOption.symbolId,
  };
  const getNodeById = (id) => (
    id === outerInstance.id
      ? outerInstance
      : fixtureNodeById.get(String(id)) || null
  );

  assert.deepEqual({
    event: nestedOption?.prototypeInteractions?.[0]?.event?.interactionType,
    navigationType: action?.navigationType,
    destinationId: action?.destinationId,
    transitionType: action?.transitionType,
    duration: action?.transitionDuration,
    easingType: action?.easingType,
    destinationName: leftVariant?.name,
  }, {
    event: 'ON_CLICK',
    navigationType: 'SWAP_STATE',
    destinationId: '6:826',
    transitionType: 'SMART_ANIMATE',
    duration: 0.1,
    easingType: 'OUT_CUBIC',
    destinationName: 'Dark Mode=False, Icons=False, Options=2, Selected=Left',
  });
  assert.equal(
    prototypeSwapInstanceId({
      sourceNode: renderedNestedOption,
      destination: leftVariant,
      getNodeById,
    }),
    outerInstance.id,
    'the nested option interaction updates the outer picker rather than its option child',
  );
});

test('matching variant descendants remap instance override paths by name hierarchy and duplicate order', () => {
  const nodes = [
    { id: 'default', name: 'State=default' },
    { id: 'default-bar', parentId: 'default', name: 'bar' },
    { id: 'default-callout', parentId: 'default', name: 'call out' },
    { id: 'default-label', parentId: 'default-callout', name: 'label' },
    { id: 'hover', name: 'State=hover' },
    { id: 'hover-bar', parentId: 'hover', name: 'bar' },
    { id: 'hover-callout', parentId: 'hover', name: 'call out' },
    { id: 'hover-label', parentId: 'hover-callout', name: 'label' },
  ];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map();
  for (const node of nodes) {
    if (!node.parentId) continue;
    children.set(node.parentId, [...(children.get(node.parentId) || []), node.id]);
  }
  const matchingIds = prototypeMatchingVariantNodeIds({
    sourceRoot: byId.get('default'),
    destinationRoot: byId.get('hover'),
    getNodeById: (id) => byId.get(id) || null,
    getChildrenById: (id) => children.get(id) || [],
  });
  assert.equal(matchingIds.get('default'), 'hover');
  assert.equal(matchingIds.get('default-bar'), 'hover-bar');
  assert.equal(matchingIds.get('default-callout'), 'hover-callout');
  assert.equal(matchingIds.get('default-label'), 'hover-label');

  const entries = new Map([
    ['default-bar', { path: ['default-bar'], pathKey: 'default-bar', fills: ['blue'] }],
    ['default-callout/default-label', {
      path: ['default-callout', 'default-label'],
      pathKey: 'default-callout/default-label',
      text: 'Icing',
    }],
  ]);
  const remapped = remapPrototypeInstanceEntryMap(entries, matchingIds);
  assert.deepEqual(remapped.get('hover-bar').fills, ['blue']);
  assert.equal(remapped.get('hover-callout/hover-label').text, 'Icing');
  assert.equal(remapped.get('default-callout/default-label').text, 'Icing');
});

test('changed descendant geometry belongs to the destination variant even when root sizes match', () => {
  const nodes = new Map([
    ['paused', { id: 'paused', x: 100, y: 100, width: 200, height: 332 }],
    ['paused-video', {
      id: 'paused-video',
      parentId: 'paused',
      x: 129,
      y: 129,
      width: 142,
      height: 142,
    }],
    ['playing', { id: 'playing', x: 500, y: 100, width: 200, height: 332 }],
    ['playing-video', {
      id: 'playing-video',
      parentId: 'playing',
      x: 500,
      y: 100,
      width: 200,
      height: 200,
    }],
    ['paused-label', {
      id: 'paused-label',
      parentId: 'paused',
      x: 130,
      y: 300,
      width: 140,
      height: 20,
    }],
    ['playing-label', {
      id: 'playing-label',
      parentId: 'playing',
      x: 530,
      y: 300,
      width: 140,
      height: 20,
    }],
  ]);
  const matchingIds = new Map([
    ['paused', 'playing'],
    ['paused-video', 'playing-video'],
    ['paused-label', 'playing-label'],
  ]);
  const owned = prototypeVariantGeometryOwnedDestinationIds({
    matchingIds,
    getNodeById: (id) => nodes.get(id) || null,
  });
  assert.deepEqual([...owned], ['playing-video']);
});

test('prototype hit testing ignores broad noninteractive carriers and resolves nested decoded instances', () => {
  const frame = { id: 'frame', x: 0, y: 0, width: 1000, height: 1000 };
  const instance = {
    id: 'instance',
    x: 500,
    y: 600,
    width: 35,
    height: 26,
    prototypeInteractions: [{ event: { interactionType: 'ON_HOVER' }, actions: [] }],
  };
  assert.equal(
    prototypeInteractionHitNode([instance, frame], { worldX: 511, worldY: 612 }, 'ON_HOVER')?.id,
    'instance',
  );
  assert.equal(prototypeInteractionHitNode([instance, frame], { worldX: 100, worldY: 100 }, 'ON_HOVER'), null);
});

test('prototype hover ownership survives a swapped descendant and returns with authored timing', () => {
  const source = {
    id: 'chapter-nav',
    type: 'INSTANCE',
    symbolId: 'chapter-default',
    prototypeInteractions: [{
      id: 'chapter-hover',
      event: { interactionType: 'ON_HOVER' },
      actions: [{
        navigationType: 'SWAP_STATE',
        connectionType: 'INTERNAL_NODE',
        destinationId: 'chapter-hovered',
        transitionType: 'SMART_ANIMATE',
        transitionDuration: 0.3,
        easingType: 'CUSTOM_CUBIC',
        easingFunction: [0.245, -0.005, 0.485, 0.995],
      }],
    }, {
      id: 'chapter-click',
      event: { interactionType: 'ON_CLICK' },
      actions: [{
        connectionType: 'UPDATE_MEDIA_RUNTIME',
        mediaAction: 'SKIP_TO',
        mediaSkipToTime: 1,
      }],
    }],
  };
  const materializedHoverChild = {
    id: 'chapter-hovered/bar',
    prototypePlaybackInstanceId: 'chapter-nav',
    x: 100,
    y: 200,
    width: 113.5,
    height: 24,
  };

  assert.equal(prototypeInteractionOwnerId(source), 'chapter-nav');
  assert.equal(
    prototypeInteractionOwnerHitNode(
      [materializedHoverChild],
      { worldX: 156, worldY: 212 },
      'chapter-nav',
    ),
    materializedHoverChild,
  );
  assert.equal(
    prototypeInteractionOwnerHitNode(
      [materializedHoverChild],
      { worldX: 220, worldY: 212 },
      'chapter-nav',
    ),
    null,
  );
  assert.deepEqual(prototypeImplicitHoverReturnAction({
    sourceNode: source,
    swappedDestinationId: 'chapter-hovered',
    baselineDestinationId: 'chapter-default',
  }), {
    navigationType: 'SWAP_STATE',
    connectionType: 'INTERNAL_NODE',
    destinationId: 'chapter-default',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.3,
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.245, -0.005, 0.485, 0.995],
  });
  assert.equal(
    prototypeInteractionsForEvent(source, 'ON_CLICK')[0].id,
    'chapter-click',
  );
});

test('prototype transition maps custom easing and seconds to CSS', () => {
  assert.deepEqual(prototypeTransitionCss({
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.28,
    easingFunction: [1, 0.97, 1, 2.2],
  }), {
    durationMs: 280,
    easing: 'cubic-bezier(1,0.97,1,2.2)',
    type: 'SMART_ANIMATE',
  });
});

test('prototype Scroll-to easing matches the authored cubic presets', () => {
  assert.equal(prototypeEasingProgress({ easingType: 'LINEAR' }, 0.25), 0.25);
  assert.equal(prototypeEasingProgress({ easingType: 'IN_CUBIC' }, 0.5), 0.125);
  assert.equal(prototypeEasingProgress({ easingType: 'OUT_CUBIC' }, 0.5), 0.875);
  assert.equal(prototypeEasingProgress({ easingType: 'INOUT_CUBIC' }, 0.5), 0.5);
  assert.equal(prototypeEasingProgress({ easingType: 'OUT_CUBIC' }, 1), 1);
});

test('prototype Scroll-to evaluates the Videos custom cubic by authored x progress', () => {
  const action = {
    easingType: 'CUSTOM_CUBIC',
    easingFunction: [0.8, 0, 0.2, 1],
  };
  assert.ok(Math.abs(prototypeEasingProgress(action, 0.25) - 0.0476438) < 0.00001);
  assert.ok(Math.abs(prototypeEasingProgress(action, 0.5) - 0.5) < 0.00001);
  assert.ok(Math.abs(prototypeEasingProgress(action, 0.75) - 0.9523562) < 0.00001);
});

test('prototype Open link normalizes web URLs and rejects unsafe protocols', () => {
  assert.equal(normalizePrototypeOpenUrl('example.com/docs'), 'https://example.com/docs');
  assert.equal(normalizePrototypeOpenUrl(' https://www.figma.com/community '), 'https://www.figma.com/community');
  assert.equal(normalizePrototypeOpenUrl('javascript:alert(1)'), '');
  assert.equal(normalizePrototypeOpenUrl('data:text/html,unsafe'), '');
  assert.equal(normalizePrototypeOpenUrl(''), '');
  assert.equal(prototypeOpenLinkLabel('https://example.com/resources?q=1#intro'), 'example.com/resources?q=1#intro');
});

test('prototype Open link dispatches new-tab and same-tab targets without opening during tests', () => {
  const opened = [];
  const navigated = [];
  assert.equal(openPrototypeLink({
    url: 'example.com',
    openInNewTab: true,
  }, {
    openWindow: (...args) => {
      opened.push(args);
      return { opener: {} };
    },
  }), true);
  assert.deepEqual(opened, [['https://example.com/', '_blank', 'noopener,noreferrer']]);

  assert.equal(openPrototypeLink({
    url: 'https://example.com/same-tab',
    openInNewTab: false,
  }, {
    navigateCurrent: (url) => navigated.push(url),
  }), true);
  assert.deepEqual(navigated, ['https://example.com/same-tab']);
  assert.equal(openPrototypeLink({ url: 'file:///etc/passwd' }, {
    openWindow: () => assert.fail('unsafe URL must not open'),
  }), false);
});

test('prototype overlay settings follow destination-owned Figma fields', () => {
  assert.equal(normalizePrototypeOverlayPositionType('bottom_right'), 'BOTTOM_RIGHT');
  assert.equal(normalizePrototypeOverlayPositionType('unknown'), 'CENTER');
  assert.deepEqual(prototypeOverlaySettings({
    overlayPositionType: 'MANUAL',
    overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
    overlayBackgroundAppearance: {
      backgroundType: 'SOLID_COLOR',
      backgroundColor: 'rgba(8, 10, 12, 0.4)',
    },
  }), {
    positionType: 'MANUAL',
    closeOnClickOutside: true,
    backgroundType: 'SOLID_COLOR',
    backgroundColor: 'rgba(8, 10, 12, 0.4)',
  });
});

test('prototype overlay placement covers all preset axes and manual source offsets', () => {
  const containerRect = { x: 100, y: 50, width: 400, height: 300 };
  const overlayRect = { x: 800, y: 900, width: 100, height: 80 };
  assert.deepEqual(prototypeOverlayPlacement({
    containerRect,
    overlayRect,
    positionType: 'CENTER',
  }), {
    x: 250,
    y: 160,
    width: 100,
    height: 80,
    dx: -550,
    dy: -740,
    positionType: 'CENTER',
  });
  assert.deepEqual(prototypeOverlayPlacement({
    containerRect,
    overlayRect,
    positionType: 'BOTTOM_RIGHT',
  }), {
    x: 400,
    y: 270,
    width: 100,
    height: 80,
    dx: -400,
    dy: -630,
    positionType: 'BOTTOM_RIGHT',
  });
  assert.deepEqual(prototypeOverlayPlacement({
    containerRect,
    overlayRect,
    sourceRect: { x: 140, y: 75, width: 20, height: 20 },
    positionType: 'MANUAL',
    relativePosition: { x: 12, y: 24 },
  }), {
    x: 152,
    y: 99,
    width: 100,
    height: 80,
    dx: -648,
    dy: -801,
    positionType: 'MANUAL',
  });
  assert.deepEqual(prototypeOverlayPlacement({
    containerRect,
    overlayRect: { x: 1200, y: 1300, width: 160, height: 120 },
    positionType: 'CENTER',
    fixedPosition: { x: 152, y: 99 },
  }), {
    x: 152,
    y: 99,
    width: 160,
    height: 120,
    dx: -1048,
    dy: -1201,
    positionType: 'CENTER',
  });
  assert.equal(prototypeOverlayContainsPoint({ x: 152, y: 99, width: 100, height: 80 }, { x: 160, y: 100 }), true);
  assert.equal(prototypeOverlayContainsPoint({ x: 152, y: 99, width: 100, height: 80 }, { x: 151, y: 100 }), false);
});

test('prototype start prefers selected frame, then current-page flow, then first frame', () => {
  const nodes = [
    { id: 'page', type: 'CANVAS' },
    { id: 'frame-a', parentId: 'page', pageId: 'page', type: 'FRAME' },
    { id: 'inner-frame', parentId: 'frame-a', pageId: 'page', type: 'FRAME' },
    { id: 'child', parentId: 'inner-frame', pageId: 'page', type: 'TEXT' },
    { id: 'frame-b', parentId: 'page', pageId: 'page', type: 'FRAME', prototypeStartingPoint: { name: 'Flow 1' } },
  ];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const args = {
    nodes,
    pages: [{ id: 'page', topLevelIds: ['frame-a', 'frame-b'] }],
    pageId: 'page',
    getNodeById: (id) => byId.get(id) || null,
  };
  assert.equal(choosePrototypeStartingFrame({ ...args, selectedId: 'child' }).id, 'frame-a');
  assert.equal(choosePrototypeStartingFrame({ ...args, selectedId: 'inner-frame' }).id, 'frame-a');
  assert.equal(prototypePresentationFrameForNode(byId.get('child'), args).id, 'frame-a');
  assert.equal(choosePrototypeStartingFrame({ ...args, selectedId: 'page' }).id, 'frame-b');
  nodes[4].prototypeStartingPoint = null;
  assert.equal(choosePrototypeStartingFrame({ ...args, selectedId: 'page' }).id, 'frame-a');
});
