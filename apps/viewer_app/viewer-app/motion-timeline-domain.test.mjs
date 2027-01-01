import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_DURATION_MS, MIN_DURATION_MS, MAX_DURATION_MS,
  MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT, MOTION_FRAME_PROPERTIES,
  MOTION_PROPERTY_LABELS, MOTION_ANIMATION_STYLES,
  numberOr, escapeHtml, cloneMotionValue, motionNodeId, motionValue,
  normalizeMotionDuration, normalizeMotionTime, normalizeMotionZoom,
  formatMotionTime, formatMotionPrototypeTimestamp, parseMotionPrototypeTimestamp,
  motionTimelineTicks, upsertMotionKeyframe, motionTrackValueAtTime,
  motionNodeBaseValue, motionFrameAtTime,
} from './motion-timeline-domain.js';

test('extracted constants retain the native ranges, ordered properties and eight styles', () => {
  assert.deepEqual([DEFAULT_DURATION_MS, MIN_DURATION_MS, MAX_DURATION_MS, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT], [2000, 100, 60000, 25, 400]);
  assert.deepEqual(MOTION_FRAME_PROPERTIES, [
    'x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity',
    'cornerRadius', 'fill', 'strokePaint', 'strokeWeight', 'dropShadow',
  ]);
  assert.deepEqual(MOTION_ANIMATION_STYLES.map(({ id }) => id), [
    'fade-in', 'fade-out', 'move-in', 'move-out', 'scale-in', 'scale-out', 'rotate', 'resize',
  ]);
  assert.equal(MOTION_PROPERTY_LABELS.strokePaint, 'Stroke Paint');
  assert.ok(Object.isFrozen(MOTION_FRAME_PROPERTIES));
  assert.ok(Object.isFrozen(MOTION_PROPERTY_LABELS));
  assert.ok(MOTION_ANIMATION_STYLES.every(Object.isFrozen));
});

test('native coercion, rounding and clamp behavior is retained', () => {
  assert.equal(numberOr('12.5', 7), 12.5);
  assert.equal(numberOr(Infinity, 7), 7);
  assert.equal(numberOr('', 7), 0);
  assert.equal(normalizeMotionDuration('invalid'), 2000);
  assert.equal(normalizeMotionDuration(20), 100);
  assert.equal(normalizeMotionDuration(100.6), 101);
  assert.equal(normalizeMotionDuration(80000), 60000);
  assert.equal(normalizeMotionTime(-20, 1000), 0);
  assert.equal(normalizeMotionTime(2400, 1000), 1000);
  assert.equal(normalizeMotionTime(125.25, 1000), 125.25);
  assert.equal(normalizeMotionZoom(10), 25);
  assert.equal(normalizeMotionZoom(900), 400);
  assert.equal(normalizeMotionZoom('bad'), 100);
});

test('native time and Prototype timestamp formatting and parsing retain their units', () => {
  assert.equal(formatMotionTime(25.2), '0025');
  assert.equal(formatMotionTime(10005), '10005');
  assert.equal(formatMotionPrototypeTimestamp(61.5), '01:01.500000');
  assert.equal(parseMotionPrototypeTimestamp('01:01.500000'), 61.5);
  assert.equal(parseMotionPrototypeTimestamp('00:01.250000'), 1.25);
  assert.equal(parseMotionPrototypeTimestamp('1.5'), 1.5);
  assert.equal(parseMotionPrototypeTimestamp('invalid', 0.75), 0.75);
  assert.equal(parseMotionPrototypeTimestamp('', -1), 0);
});

test('ticks retain all three native spacing ranges and a single duration endpoint', () => {
  assert.deepEqual(motionTimelineTicks(250), [0, 250]);
  assert.deepEqual(motionTimelineTicks(2000), [0, 500, 1000, 1500, 2000]);
  assert.deepEqual(motionTimelineTicks(3000), [0, 1000, 2000, 3000]);
  assert.deepEqual(motionTimelineTicks(11000), [0, 5000, 10000, 11000]);
});

test('upsert retains rounding, timestamp replacement and unrelated keyframe metadata', () => {
  const untouched = { time: 50, value: 8, imported: { easing: 'untouched' } };
  const store = { node: { x: [untouched, { time: 100.2, value: 9, replaced: true }] } };
  assert.equal(upsertMotionKeyframe(store, 'node', 'x', 100.4, '12.00'), true);
  assert.deepEqual(store.node.x, [untouched, { time: 100, value: '12.00' }]);
  assert.equal(store.node.x[0], untouched);
  assert.equal(upsertMotionKeyframe(store, '', 'x', 0, 0), false);
  assert.equal(upsertMotionKeyframe(store, 'node', '', 0, 0), false);
});

test('native clone preserves complete nested unknown fields without retaining aliases', () => {
  const input = { known: [null, undefined, '1.200', { unknown: { array: [1, 2] } }], extra: { revision: 'opaque' } };
  const copy = cloneMotionValue(input);
  assert.deepEqual(copy, input);
  copy.known[3].unknown.array[0] = 99;
  copy.extra.revision = 'changed';
  assert.equal(input.known[3].unknown.array[0], 1);
  assert.equal(input.extra.revision, 'opaque');
});

test('sampling sorts privately, excludes invalid times and clamps to endpoint values', () => {
  const track = [
    { time: 1000, value: 100 }, { time: 'bad', value: 999 }, { time: 0, value: 0 },
  ];
  const before = structuredClone(track);
  assert.equal(motionTrackValueAtTime(track, 250), 25);
  assert.equal(motionTrackValueAtTime(track, -1), 0);
  assert.equal(motionTrackValueAtTime(track, 1001), 100);
  assert.equal(motionTrackValueAtTime([], 250), null);
  assert.deepEqual(track, before);
});

test('non-numeric values retain native left-step behavior', () => {
  assert.equal(motionTrackValueAtTime([
    { time: 0, value: 'start' }, { time: 1000, value: 'end' },
  ], 500), 'start');
});

test('structured paints interpolate numeric fields and preserve unknown enum/one-sided fields', () => {
  const track = [
    { time: 0, value: { type: 'SOLID', color: { r: 0, a: 1 }, unknown: { enum: 'left', leftOnly: 4 } } },
    { time: 1000, value: { type: 'SOLID', color: { r: 1, a: 0.5 }, unknown: { enum: 'right', rightOnly: 7 } } },
  ];
  const before = structuredClone(track);
  assert.deepEqual(motionTrackValueAtTime(track, 500), {
    type: 'SOLID', color: { r: 0.5, a: 0.75 },
    unknown: { enum: 'left', leftOnly: 4, rightOnly: 7 },
  });
  assert.deepEqual(track, before);
});

test('structured array interpolation remains private and does not mutate imported arrays', () => {
  const track = [
    { time: 0, value: { offsets: [0, 20], offset: { x: 0, y: 4 } } },
    { time: 1000, value: { offsets: [10, 40], offset: { x: 10, y: 8 } } },
  ];
  const before = structuredClone(track);
  const sampled = motionTrackValueAtTime(track, 500);
  assert.deepEqual(sampled, { offsets: [5, 30], offset: { x: 5, y: 6 } });
  sampled.offsets[0] = 100;
  assert.deepEqual(track, before);
});

test('base numeric properties retain native bounds and percentage semantics', () => {
  const node = { absoluteBoundingBox: { x: 10, y: 20, width: 80, height: 40 }, rotation: 5, opacity: 0.8, radius: 6, strokeWidth: 2 };
  assert.deepEqual(['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius', 'strokeWeight'].map((property) => motionNodeBaseValue(node, property)), [10, 20, 100, 100, 5, 80, 40, 80, 6, 2]);
});

test('advanced bases select native visible paint and DROP_SHADOW and return private clones', () => {
  const node = {
    fills: [{ type: 'SOLID', visible: false, sentinel: 'hidden' }, { type: 'GRADIENT', sentinel: { fill: true } }],
    strokes: [{ type: 'SOLID', color: { r: 1 } }],
    effects: [{ type: 'LAYER_BLUR' }, { type: 'DROP_SHADOW', visible: false }, { type: 'DROP_SHADOW', offset: { x: 2, y: 4 }, extra: 'retained' }],
  };
  assert.deepEqual(motionNodeBaseValue(node, 'fill'), node.fills[1]);
  assert.deepEqual(motionNodeBaseValue(node, 'strokePaint'), node.strokes[0]);
  const shadow = motionNodeBaseValue(node, 'dropShadow');
  assert.deepEqual(shadow, node.effects[2]);
  shadow.offset.x = 99;
  assert.equal(node.effects[2].offset.x, 2);
});

test('native node IDs retain explicit local precedence and original fallback order', () => {
  assert.equal(motionNodeId({ selectedId: 'selection', activeLocalObjectId: 'local-state' }, { id: 'derived', sourceLocalObjectId: 'local-native' }), 'local-native');
  assert.equal(motionNodeId({ selectedId: 'selection', activeLocalObjectId: 'local-state' }, { id: 'document' }), 'document');
  assert.equal(motionNodeId({ selectedId: 'selection', activeLocalObjectId: 'local-state' }, null), 'local-state');
  assert.equal(motionNodeId({ selectedId: 'selection' }, null), 'selection');
});

test('native sampled, stored and base precedence remains unchanged', () => {
  const node = { id: 'node', x: 10, y: 20, width: 80 };
  const state = {
    motionCurrentTimeMs: 500,
    motionKeyframes: { node: { x: [{ time: 0, value: 0 }, { time: 1000, value: 100 }] } },
    motionValuesByNode: { node: { x: 99, y: 55 } },
  };
  assert.equal(motionValue(state, node, 'x'), 50);
  assert.equal(motionValue(state, node, 'y'), 55);
  assert.equal(motionValue(state, node, 'width'), 80);
});

test('frame sampling retains all properties, local source ID and authored/tracked lists', () => {
  const node = { id: 'derived', sourceLocalObjectId: 'local', x: 10, y: 20, width: 80, height: 40 };
  const state = {
    motionDurationMs: 2000,
    motionKeyframes: { local: { x: [{ time: 0, value: 10 }, { time: 1000, value: 110 }], importedUnknown: [{ time: 0, value: 'keep' }] } },
    motionValuesByNode: { local: { opacity: 50 } },
  };
  const before = structuredClone({ state, node });
  const frame = motionFrameAtTime(state, node, 500);
  assert.equal(frame.nodeId, 'local');
  assert.equal(frame.time, 500);
  assert.equal(frame.values.x, 60);
  assert.equal(frame.values.y, 20);
  assert.equal(frame.values.opacity, 50);
  assert.deepEqual(frame.trackedProperties, ['x']);
  assert.deepEqual(frame.authoredProperties, ['x', 'opacity']);
  assert.deepEqual(Object.keys(frame.values), MOTION_FRAME_PROPERTIES);
  assert.ok(Object.isFrozen(frame));
  assert.deepEqual({ state, node }, before);
});

test('retained renderer escaping is exported without changing original markup semantics', () => {
  assert.equal(escapeHtml('<&"\' >'), '&lt;&amp;&quot;&#039; &gt;');
});
