import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createMotionTimelineController,
  formatMotionPrototypeTimestamp,
  formatMotionTime,
  motionTimelineTicks,
  motionFrameAtTime,
  motionNodeBaseValue,
  motionTrackValueAtTime,
  MOTION_ANIMATION_STYLES,
  normalizeMotionDuration,
  normalizeMotionTime,
  normalizeMotionZoom,
  parseMotionPrototypeTimestamp,
  upsertMotionKeyframe,
} from './motion-timeline-controller.js';

test('motion duration and time normalization enforce the live timeline bounds', () => {
  assert.equal(normalizeMotionDuration(20), 100);
  assert.equal(normalizeMotionDuration(2000), 2000);
  assert.equal(normalizeMotionDuration(80000), 60000);
  assert.equal(normalizeMotionTime(-50, 2000), 0);
  assert.equal(normalizeMotionTime(2400, 2000), 2000);
  assert.equal(formatMotionTime(25), '0025');
  assert.equal(formatMotionPrototypeTimestamp(1.25), '00:01.250000');
  assert.equal(formatMotionPrototypeTimestamp(61.5), '01:01.500000');
  assert.equal(parseMotionPrototypeTimestamp('00:01.250000'), 1.25);
  assert.equal(parseMotionPrototypeTimestamp('01:01.500000'), 61.5);
  assert.equal(parseMotionPrototypeTimestamp('invalid', 0.75), 0.75);
});

test('motion timeline zoom stays within the usable editor range', () => {
  assert.equal(normalizeMotionZoom(10), 25);
  assert.equal(normalizeMotionZoom(175), 175);
  assert.equal(normalizeMotionZoom(900), 400);
});

test('timeline ticks cover the duration without duplicating the end', () => {
  assert.deepEqual(motionTimelineTicks(2000), [0, 500, 1000, 1500, 2000]);
  assert.deepEqual(motionTimelineTicks(250), [0, 250]);
});

test('keyframes replace the same timestamp and remain sorted', () => {
  const store = {};
  assert.equal(upsertMotionKeyframe(store, 'node-1', 'x', 1000, 20), true);
  assert.equal(upsertMotionKeyframe(store, 'node-1', 'x', 0, 10), true);
  assert.equal(upsertMotionKeyframe(store, 'node-1', 'x', 1000, 30), true);
  assert.deepEqual(store['node-1'].x, [
    { time: 0, value: 10 },
    { time: 1000, value: 30 },
  ]);
});

test('numeric motion tracks interpolate and non-numeric tracks step from the left', () => {
  assert.equal(motionTrackValueAtTime([{ time: 0, value: 0 }, { time: 1000, value: 100 }], 250), 25);
  assert.equal(motionTrackValueAtTime([{ time: 0, value: 'start' }, { time: 1000, value: 'end' }], 500), 'start');
  assert.equal(motionTrackValueAtTime([], 500), null);
});

test('structured paint and effect values interpolate without mutating keyframes', () => {
  const track = [
    { time: 0, value: { type: 'SOLID', color: { r: 0, g: 0.25, b: 1, a: 1 } } },
    { time: 1000, value: { type: 'SOLID', color: { r: 1, g: 0.75, b: 0, a: 0.5 } } },
  ];
  const before = structuredClone(track);
  assert.deepEqual(motionTrackValueAtTime(track, 500), {
    type: 'SOLID',
    color: { r: 0.5, g: 0.5, b: 0.5, a: 0.75 },
  });
  assert.deepEqual(track, before);
});

test('advanced motion properties read real paint, stroke, and shadow values', () => {
  const fill = { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } };
  const stroke = { type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } };
  const shadow = { type: 'DROP_SHADOW', radius: 8, offset: { x: 0, y: 4 } };
  const node = { fills: [fill], strokes: [stroke], strokeWeight: 2, effects: [shadow] };
  assert.deepEqual(motionNodeBaseValue(node, 'fill'), fill);
  assert.deepEqual(motionNodeBaseValue(node, 'strokePaint'), stroke);
  assert.equal(motionNodeBaseValue(node, 'strokeWeight'), 2);
  assert.deepEqual(motionNodeBaseValue(node, 'dropShadow'), shadow);
  assert.notEqual(motionNodeBaseValue(node, 'fill'), fill);
});

test('built-in animation styles cover the documented Figma motion families', () => {
  assert.deepEqual(MOTION_ANIMATION_STYLES.map((style) => style.id), [
    'fade-in',
    'fade-out',
    'move-in',
    'move-out',
    'scale-in',
    'scale-out',
    'rotate',
    'resize',
  ]);
});

test('motion frames sample every render property without mutating the selected node', () => {
  const node = {
    id: 'node-1',
    x: 10,
    y: 20,
    width: 80,
    height: 40,
    rotation: 5,
    opacity: 0.8,
    cornerRadius: 6,
  };
  const state = {
    selectedId: node.id,
    motionDurationMs: 2000,
    motionKeyframes: {
      'node-1': {
        x: [{ time: 0, value: 10 }, { time: 1000, value: 110 }],
        rotation: [{ time: 0, value: 5 }, { time: 1000, value: 45 }],
      },
    },
    motionValuesByNode: {
      'node-1': { opacity: 50 },
    },
  };
  const before = structuredClone(node);
  const frame = motionFrameAtTime(state, node, 500);
  assert.equal(frame.nodeId, 'node-1');
  assert.equal(frame.values.x, 60);
  assert.equal(frame.values.y, 20);
  assert.equal(frame.values.rotation, 25);
  assert.equal(frame.values.width, 80);
  assert.equal(frame.values.opacity, 50);
  assert.deepEqual(frame.trackedProperties, ['x', 'rotation']);
  assert.deepEqual(frame.authoredProperties, ['x', 'rotation', 'opacity']);
  assert.deepEqual(node, before);
});

test('local inspector nodes use the persisted local object id for tracks', () => {
  const node = {
    id: 'local-inspector:local-7',
    sourceLocalObjectId: 'local-7',
    x: 0,
    y: 0,
    width: 20,
    height: 10,
  };
  const state = {
    activeLocalObjectId: 'local-7',
    motionDurationMs: 2000,
    motionKeyframes: {
      'local-7': { y: [{ time: 0, value: 0 }, { time: 1000, value: 40 }] },
    },
    motionValuesByNode: {},
  };
  const frame = motionFrameAtTime(state, node, 250);
  assert.equal(frame.nodeId, 'local-7');
  assert.equal(frame.values.y, 10);
});

test('prototype timeline actions target, play, pause, toggle, seek, and restore without Motion mode', () => {
  const node = {
    id: 'animation-1',
    x: 0,
    y: 0,
    width: 40,
    height: 20,
  };
  const state = {
    activeToolbarMode: 'design',
    selectedId: 'other-node',
    motionDurationMs: 2000,
    motionCurrentTimeMs: 400,
    motionKeyframes: {
      'animation-1': {
        x: [{ time: 0, value: 0 }, { time: 2000, value: 100 }],
      },
    },
    motionValuesByNode: {},
  };
  const previewFrames = [];
  let previewEnds = 0;
  let requestedFrame = null;
  const controller = createMotionTimelineController({
    state,
    getNodeById: (nodeId) => nodeId === node.id ? node : null,
    getActiveNode: () => null,
    getActiveNodeId: () => state.selectedId,
    onPreviewFrame: (frame) => previewFrames.push(frame),
    onPreviewEnd: () => { previewEnds += 1; },
    windowRef: {
      performance: { now: () => 100 },
      requestAnimationFrame: (callback) => {
        requestedFrame = callback;
        return 7;
      },
      cancelAnimationFrame: () => {},
    },
  });

  assert.equal(controller.applyPrototypeAction({
    animationTimelineAction: 'SET_PLAYHEAD',
    animationTimelineDefId: node.id,
    animationSkipToTime: 1.25,
  }), true);
  assert.equal(state.motionPrototypeTargetId, node.id);
  assert.equal(state.motionCurrentTimeMs, 1250);
  assert.equal(previewFrames.at(-1).nodeId, node.id);
  assert.equal(previewFrames.at(-1).values.x, 62.5);

  assert.equal(controller.applyPrototypeAction({
    animationTimelineAction: 'PLAY',
    animationTimelineDefId: node.id,
  }), true);
  assert.equal(state.motionPlaying, true);
  assert.equal(typeof requestedFrame, 'function');

  assert.equal(controller.applyPrototypeAction({
    animationTimelineAction: 'PAUSE',
    animationTimelineDefId: node.id,
  }), true);
  assert.equal(state.motionPlaying, false);

  assert.equal(controller.applyPrototypeAction({
    animationTimelineAction: 'TOGGLE_PLAY_PAUSE',
    animationTimelineDefId: node.id,
  }), true);
  assert.equal(state.motionPlaying, true);
  assert.equal(controller.endPrototypePlayback(), true);
  assert.equal(state.motionPlaying, false);
  assert.equal(state.motionPrototypeTargetId, '');
  assert.equal(state.motionCurrentTimeMs, 400);
  assert.equal(previewEnds, 1);
});
