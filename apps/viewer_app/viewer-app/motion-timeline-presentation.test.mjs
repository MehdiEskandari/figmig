import assert from 'node:assert/strict';
import test from 'node:test';
import { readMotionTimelinePresentation } from './motion-timeline-presentation.js';
import { planMotionAuthoring } from './motion-authoring-plan.js';

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function assertScalarSnapshot(value) {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value));
  } else if (value && typeof value === 'object') {
    assert.ok(Object.isFrozen(value));
    assert.ok(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);
    Object.values(value).forEach(assertScalarSnapshot);
  } else {
    assert.ok(['string', 'boolean'].includes(typeof value), `Unexpected payload ${typeof value}`);
  }
}

function fixture(overrides = {}) {
  return {
    state: {
      motionDurationMs: 2000, motionCurrentTimeMs: 250, motionZoomPercent: 100,
      motionPlaying: false, motionLoop: false, motionAutoKeyframe: false,
      motionKeyframes: {
        node: {
          x: [{ time: 0, value: 10, privateMetadata: { keep: true } }, { time: 1000, value: 110 }],
          importedTrack: [{ time: 50, value: { privatePaint: { color: 'never export' } }, unknown: { retain: true } }],
        },
        foreign: { y: [{ time: 250, value: 999 }] },
      },
      motionValuesByNode: { node: { y: 55 } },
    },
    node: { id: 'node', name: 'Native record name', x: 10, y: 20, width: 80, height: 40, rotation: 5, opacity: 0.8, cornerRadius: 6 },
    target: { kind: 'document', id: 'node', title: 'Explicit title', selectionCount: 1, primaryOnly: true },
    available: true, editable: true, timelineVisible: true, inspectorVisible: true,
    displayVersion: 7, frameVersion: 9,
    ...overrides,
  };
}

function field(snapshot, property) {
  return snapshot.numericFields.find((entry) => entry.property === property);
}

test('default presentation is finite scalar-only and has the complete disabled field set', () => {
  const snapshot = readMotionTimelinePresentation();
  assertScalarSnapshot(snapshot);
  assert.equal(snapshot.visible, false);
  assert.equal(snapshot.available, false);
  assert.equal(snapshot.editable, false);
  assert.equal(snapshot.numericFields.length, 9);
  assert.equal(snapshot.advancedFields.length, 4);
  assert.ok(snapshot.numericFields.every((entry) => !entry.canSetValue && !entry.canAddKeyframe));
  assert.ok(snapshot.advancedFields.every((entry) => !entry.canAddKeyframe));
  assert.ok(Object.values(snapshot.controls).every((enabled) => !enabled));
});

test('snapshot owns no live arrays or source descriptors when native inputs later mutate', () => {
  const input = fixture();
  const snapshot = readMotionTimelinePresentation(input);
  const before = structuredClone(snapshot);
  input.state.motionKeyframes.node.x[0].time = 999;
  input.state.motionKeyframes.node.x[0].value = 1234;
  input.state.motionKeyframes.node.importedTrack.push({ time: 400, value: 'foreign' });
  input.state.motionValuesByNode.node.y = 777;
  input.state.motionPlaying = true;
  input.state.motionCurrentTimeMs = 1500;
  input.target.title = 'Changed';
  input.node.width = 1000;
  assert.deepEqual(snapshot, before);
  assertScalarSnapshot(snapshot);
});

test('projection never normalizes native state in place or freezes its records', () => {
  const input = fixture();
  input.state.motionDurationMs = 3;
  input.state.motionCurrentTimeMs = 300;
  input.state.motionZoomPercent = 999;
  const before = structuredClone(input);
  freeze(input);
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(snapshot.transport.durationMs, 100);
  assert.equal(snapshot.transport.currentTimeMs, 100);
  assert.equal(snapshot.transport.zoomPercent, 400);
  assert.deepEqual(input, before);
  const mutable = fixture();
  readMotionTimelinePresentation(mutable);
  assert.equal(Object.isFrozen(mutable.state.motionKeyframes.node.x), false);
  assert.equal(Object.isFrozen(mutable.node), false);
});

test('all output containers are frozen, including nested marker arrays', () => {
  const snapshot = readMotionTimelinePresentation(fixture());
  assertScalarSnapshot(snapshot);
  assert.throws(() => { snapshot.tracks[0].markers[0].timeMs = 99; }, TypeError);
  assert.throws(() => snapshot.numericFields.push({}), TypeError);
  assert.throws(() => { snapshot.target.title = 'foreign'; }, TypeError);
});

test('numeric fields preserve original group ordering, glyph labels and suffixes', () => {
  const snapshot = readMotionTimelinePresentation(fixture());
  assert.deepEqual(snapshot.numericFields.map(({ property, group, label, suffix }) => [property, group, label, suffix]), [
    ['x', 'transform', 'X', ''], ['y', 'transform', 'Y', ''],
    ['scaleX', 'transform', '↔', '%'], ['scaleY', 'transform', '↕', '%'],
    ['rotation', 'transform', '∟', '°'], ['width', 'layout', 'W', ''],
    ['height', 'layout', 'H', ''], ['opacity', 'appearance', '□', '%'],
    ['cornerRadius', 'appearance', '⌜', ''],
  ]);
  assert.equal(field(snapshot, 'x').keyframeLabel, 'Add Position X keyframe');
  assert.equal(field(snapshot, 'cornerRadius').keyframeLabel, 'Add Corner Radius keyframe');
});

test('numeric display preserves two-decimal native rounding, numeric strings and nonnumeric scalar text', () => {
  const input = fixture();
  input.state.motionKeyframes.node = {};
  input.state.motionValuesByNode.node = { x: 12.3456, y: -12.345, width: '12.3400', height: 'native text', opacity: null };
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(field(snapshot, 'x').valueText, '12.35');
  assert.equal(field(snapshot, 'y').valueText, '-12.34');
  assert.equal(field(snapshot, 'width').valueText, '12.34');
  assert.equal(field(snapshot, 'height').valueText, 'native text');
  assert.equal(field(snapshot, 'opacity').valueText, '0');
});

test('numeric values retain sampled, stored then base precedence at native clock observations', () => {
  const input = fixture();
  input.state.motionCurrentTimeMs = 500;
  input.state.motionValuesByNode.node.x = 999;
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(field(snapshot, 'x').valueText, '60');
  assert.equal(field(snapshot, 'y').valueText, '55');
  assert.equal(field(snapshot, 'width').valueText, '80');
  assert.equal(field(snapshot, 'opacity').valueText, '80');
});

test('target title, kind and ID are explicit and never inferred from node or selection', () => {
  const input = fixture();
  input.state.selectedId = 'foreign';
  input.state.activeLocalObjectId = 'foreign-local';
  input.node.id = 'foreign';
  input.node.sourceLocalObjectId = 'foreign-local';
  const snapshot = readMotionTimelinePresentation(input);
  assert.deepEqual(snapshot.target, input.target);
  assert.equal(field(snapshot, 'x').valueText, '35');
  assert.equal(field(snapshot, 'y').valueText, '55');
  assert.deepEqual(snapshot.tracks.map(({ property }) => property), ['x', 'importedTrack']);
  const missing = readMotionTimelinePresentation({ ...input, target: {} });
  assert.equal(missing.target.kind, 'unsupported');
  assert.equal(missing.target.id, '');
  assert.equal(missing.target.title, 'Current selection');
  assert.equal(missing.controls.addAnimation, false);
});

test('only explicit available and editable document/local targets permit field authoring', () => {
  for (const kind of ['document', 'local', 'page', 'none', 'unsupported', 'foreign-kind']) {
    const input = fixture();
    input.target.kind = kind;
    const snapshot = readMotionTimelinePresentation(input);
    const expected = kind === 'document' || kind === 'local';
    assert.equal(snapshot.controls.addAnimation, expected, kind);
    assert.ok(snapshot.numericFields.every((entry) => entry.canSetValue === expected && entry.canAddKeyframe === expected));
    assert.ok(snapshot.advancedFields.every((entry) => entry.canAddKeyframe === expected));
  }
  const missingId = fixture(); missingId.target.id = '';
  assert.equal(readMotionTimelinePresentation(missingId).controls.addAnimation, false);
});

test('Page/no selection keeps decorative loaded tracks and available global transport', () => {
  for (const kind of ['page', 'none']) {
    const input = fixture(); input.target.kind = kind;
    const snapshot = readMotionTimelinePresentation(input);
    assert.equal(snapshot.tracks.length, 2);
    assert.ok(['play', 'seek', 'duration', 'zoom', 'loop', 'auto', 'collapse'].every((control) => snapshot.controls[control]));
    assert.equal(snapshot.controls.addAnimation, false);
    assert.ok(snapshot.numericFields.every((entry) => !entry.canSetValue && !entry.canAddKeyframe));
  }
});

test('readonly authoring stays disabled while root-controlled available transport remains independent', () => {
  const snapshot = readMotionTimelinePresentation(fixture({ editable: false }));
  assert.equal(snapshot.editable, false);
  assert.ok(snapshot.numericFields.every((entry) => !entry.canSetValue));
  assert.ok(snapshot.advancedFields.every((entry) => !entry.canAddKeyframe));
  assert.equal(snapshot.controls.addAnimation, false);
  assert.equal(snapshot.controls.play, true);
  assert.equal(snapshot.controls.auto, true);
  const unavailable = readMotionTimelinePresentation(fixture({ available: false }));
  assert.equal(unavailable.editable, false);
  assert.ok(Object.values(unavailable.controls).every((enabled) => !enabled));
});

test('truthy permission strings and omitted flags cannot grant capabilities', () => {
  const truthyAvailable = readMotionTimelinePresentation(fixture({ available: 'true' }));
  assert.ok(Object.values(truthyAvailable.controls).every((enabled) => !enabled));
  const truthyEditable = readMotionTimelinePresentation(fixture({ editable: 'true' }));
  assert.equal(truthyEditable.controls.play, true);
  assert.equal(truthyEditable.controls.addAnimation, false);
  assert.ok(truthyEditable.numericFields.every((entry) => !entry.canSetValue));
});

test('visibility flags do not infer native route or create a playback clock', () => {
  const input = fixture({ timelineVisible: false, inspectorVisible: true });
  input.state.activeToolbarMode = 'design';
  input.state.motionPlaying = true;
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(snapshot.visible, true);
  assert.equal(snapshot.timelineVisible, false);
  assert.equal(snapshot.inspectorVisible, true);
  assert.equal(snapshot.transport.playing, true);
  assert.equal(snapshot.transport.currentTimeMs, 250);
  assert.equal(readMotionTimelinePresentation({ ...input, inspectorVisible: false }).visible, false);
  assert.equal(input.state.motionCurrentTimeMs, 250);
});

test('advanced fields preserve native group/label/count and singular/plural Ready display', () => {
  const input = fixture();
  input.state.motionKeyframes.node.fill = [{ time: 0, value: { private: 'paint' } }];
  input.state.motionKeyframes.node.strokePaint = [{ time: 0, value: {} }, { time: 1000, value: {} }];
  const snapshot = readMotionTimelinePresentation(input);
  assert.deepEqual(snapshot.advancedFields.map(({ property, group, label, keyframeCount, stateText }) => [property, group, label, keyframeCount, stateText]), [
    ['fill', 'fill', 'Fill paint', 1, '1 keyframe'],
    ['strokePaint', 'stroke', 'Stroke paint', 2, '2 keyframes'],
    ['strokeWeight', 'stroke', 'Stroke weight', 0, 'Ready'],
    ['dropShadow', 'effects', 'Drop shadow', 0, 'Ready'],
  ]);
  assert.equal(snapshot.advancedFields[1].keyframeLabel, 'Add Stroke Paint keyframe');
});

test('diamond activation retains native rounded timestamp comparison for numeric and advanced fields', () => {
  const input = fixture();
  input.state.motionCurrentTimeMs = 250.49;
  input.state.motionKeyframes.node.x = [{ time: 250.4, value: 7 }];
  input.state.motionKeyframes.node.y = [{ time: 250.6, value: 8 }];
  input.state.motionKeyframes.node.fill = [{ time: 250.1, value: { type: 'SOLID' } }];
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(field(snapshot, 'x').keyframeActive, true);
  assert.equal(field(snapshot, 'y').keyframeActive, false);
  assert.equal(snapshot.advancedFields[0].keyframeActive, true);
});

test('nonempty tracks retain original entry order, native labels and unknown decorative labels', () => {
  const input = fixture();
  input.state.motionKeyframes.node = {
    y: [{ time: 100, value: 5 }], unknownImport: [{ time: 200, value: { private: true } }],
    opacity: [{ time: 300, value: 80 }], empty: [], metadata: { native: true },
  };
  const snapshot = readMotionTimelinePresentation(input);
  assert.deepEqual(snapshot.tracks.map(({ property, label, count }) => [property, label, count]), [
    ['y', 'Position Y', 1], ['unknownImport', 'unknownImport', 1], ['opacity', 'Opacity', 1],
  ]);
  assert.deepEqual(snapshot.tracks.map((entry) => entry.markers[0].rowIndex), [0, 1, 2]);
});

test('markers retain imported order and raw finite times while clamping ratios', () => {
  const input = fixture();
  input.state.motionKeyframes.node = { unknown: [
    { time: 2500, value: 'private' }, { time: -50, value: 'private' }, { time: 250.6, value: 'private' },
  ] };
  const snapshot = readMotionTimelinePresentation(input);
  assert.deepEqual(snapshot.tracks[0].markers, [
    { timeMs: 2500, label: 'unknown · 2500 ms', rowIndex: 0, xRatio: 1 },
    { timeMs: -50, label: 'unknown · -50 ms', rowIndex: 0, xRatio: 0 },
    { timeMs: 250.6, label: 'unknown · 251 ms', rowIndex: 0, xRatio: 0.1253 },
  ]);
});

test('ticks, padded current time and stage geometry retain native formatting and ratios', () => {
  const input = fixture(); input.state.motionZoomPercent = 175;
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(snapshot.transport.currentTimeText, '0250');
  assert.equal(snapshot.transport.durationText, '2000');
  assert.equal(snapshot.progressRatio, 0.125);
  assert.equal(snapshot.stageWidthPercent, 175);
  assert.deepEqual(snapshot.ticks, [
    { timeMs: 0, label: '0', xRatio: 0 }, { timeMs: 500, label: '500', xRatio: 0.25 },
    { timeMs: 1000, label: '1000', xRatio: 0.5 }, { timeMs: 1500, label: '1500', xRatio: 0.75 },
    { timeMs: 2000, label: '2000', xRatio: 1 },
  ]);
});

test('invalid numeric clocks and observation counters project finite native defaults without mutation', () => {
  const input = fixture({ displayVersion: Infinity, frameVersion: NaN });
  input.state.motionDurationMs = Infinity;
  input.state.motionCurrentTimeMs = NaN;
  input.state.motionZoomPercent = Infinity;
  input.target.selectionCount = Infinity;
  const before = structuredClone(input);
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(snapshot.transport.durationMs, 2000);
  assert.equal(snapshot.transport.currentTimeMs, 0);
  assert.equal(snapshot.transport.zoomPercent, 100);
  assert.equal(snapshot.displayVersion, 0);
  assert.equal(snapshot.frameVersion, 0);
  assert.equal(snapshot.target.selectionCount, 0);
  assertScalarSnapshot(snapshot);
  assert.deepEqual(input, before);
});

test('malformed imported marker times never enter scalar output but complete native records remain untouched', () => {
  const input = fixture();
  input.state.motionKeyframes.node = { unknown: [
    { time: NaN, value: 'nan' }, { time: Infinity, value: 'infinite' },
    { time: 'invalid', value: 'invalid' }, null, { time: 250, value: { private: true } },
  ], strokePaint: 'not-a-track' };
  const before = structuredClone(input);
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(snapshot.tracks[0].count, 5);
  assert.deepEqual(snapshot.tracks[0].markers, [{ timeMs: 250, label: 'unknown · 250 ms', xRatio: 0.125, rowIndex: 0 }]);
  assert.equal(snapshot.advancedFields[1].keyframeCount, 0);
  assertScalarSnapshot(snapshot);
  assert.deepEqual(input, before);
});

test('native structured values, callbacks, record metadata and owner objects never escape projection', () => {
  const input = fixture();
  input.state.motionKeyframes.node.fill = [{ time: 0, value: { secretPaint: 'paint-secret' } }];
  input.state.motionValuesByNode.node.width = { nativeRecord: 'record-secret' };
  input.state.motionValuesByNode.node.height = function privateCallback() {};
  input.node.effects = [{ type: 'DROP_SHADOW', secretEffect: 'effect-secret' }];
  input.node.fills = [{ secretFill: 'fill-secret' }];
  input.target.privateOwner = { doNotExport: true };
  const snapshot = readMotionTimelinePresentation(input);
  const serialized = JSON.stringify(snapshot);
  for (const forbidden of ['paint-secret', 'record-secret', 'effect-secret', 'fill-secret', 'privateCallback', 'privateOwner', 'privateMetadata', 'privatePaint']) {
    assert.equal(serialized.includes(forbidden), false, forbidden);
  }
  assert.equal(field(snapshot, 'width').valueText, '');
  assert.equal(field(snapshot, 'height').valueText, '');
  assertScalarSnapshot(snapshot);
});

test('unknown prototype-name properties remain decorative scalar labels, never inherited functions', () => {
  const input = fixture();
  input.state.motionKeyframes.node = JSON.parse('{"__proto__":[{"time":0,"value":"private"}],"constructor":[{"time":100,"value":"private"}]}');
  const snapshot = readMotionTimelinePresentation(input);
  assert.deepEqual(snapshot.tracks.map(({ label }) => label), ['__proto__', 'constructor']);
  assertScalarSnapshot(snapshot);
});

test('display/frame counters and target scalar fields cannot carry arbitrary authority objects', () => {
  const input = fixture({ displayVersion: 3.9, frameVersion: -5 });
  input.target.selectionCount = '2';
  input.target.primaryOnly = 'true';
  const snapshot = readMotionTimelinePresentation(input);
  assert.equal(snapshot.displayVersion, 3);
  assert.equal(snapshot.frameVersion, 0);
  assert.equal(snapshot.target.selectionCount, 0);
  assert.equal(snapshot.target.primaryOnly, false);
  assert.equal(Object.hasOwn(snapshot, 'token'), false);
  assert.equal(Object.hasOwn(snapshot, 'frame'), false);
  assertScalarSnapshot(snapshot);
});

const presetCases = [
  ['fade-in', { opacity: '0' }, ['opacity']],
  ['fade-out', { opacity: '80' }, ['opacity']],
  ['move-in', { y: '60' }, ['y']],
  ['move-out', { y: '20' }, ['y']],
  ['scale-in', { scaleX: '80', scaleY: '80' }, ['scaleX', 'scaleY']],
  ['scale-out', { scaleX: '100', scaleY: '100' }, ['scaleX', 'scaleY']],
  ['rotate', { rotation: '5' }, ['rotation']],
  ['resize', { width: '60', height: '30' }, ['width', 'height']],
];

for (const [styleId, values, properties] of presetCases) {
  test(`actual native ${styleId} plan projects scalar fields/markers without exporting preset track values`, () => {
    const input = fixture();
    const plan = planMotionAuthoring(input.state, input.node, 'node', { type: 'animation-style', styleId });
    const plannedState = {
      ...input.state, motionKeyframes: plan.keyframes,
      motionValuesByNode: plan.valuesByNode, motionCurrentTimeMs: plan.currentTimeMs,
    };
    const before = structuredClone(plannedState);
    const snapshot = readMotionTimelinePresentation({ ...input, state: freeze(plannedState) });
    for (const [property, expected] of Object.entries(values)) {
      assert.equal(field(snapshot, property).valueText, expected, property);
    }
    for (const property of properties) {
      const track = snapshot.tracks.find((entry) => entry.property === property);
      assert.equal(track.count, 2);
      assert.deepEqual(track.markers.map(({ timeMs, xRatio }) => [timeMs, xRatio]), [[250, 0.125], [850, 0.425]]);
    }
    assert.equal(snapshot.tracks.find((entry) => entry.property === 'importedTrack').label, 'importedTrack');
    assert.deepEqual(plannedState, before);
    assertScalarSnapshot(snapshot);
  });
}
