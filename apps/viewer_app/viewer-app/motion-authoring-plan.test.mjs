import assert from 'node:assert/strict';
import test from 'node:test';
import { planMotionAuthoring, MOTION_NUMERIC_AUTHORING_PROPERTIES } from './motion-authoring-plan.js';

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function fixture(overrides = {}) {
  const node = { id: 'node', x: 10, y: 20, width: 80, height: 40, rotation: 5, opacity: 0.8, cornerRadius: 6 };
  const state = {
    motionDurationMs: 2000,
    motionCurrentTimeMs: 250,
    motionAutoKeyframe: false,
    motionKeyframes: {
      node: {
        x: [{ time: 0, value: 10, imported: { easing: 'native' } }, { time: 1000, value: 110, unknown: [1, 2] }],
        importedProperty: [{ time: 75, value: { opaque: ['preserve'] }, extra: { untouched: true } }],
        importedNodeMetadata: { owner: 'opaque', fields: { preserve: true } },
      },
      other: { y: [{ time: 50, value: 88, unknown: { untouched: true } }] },
      catalogMetadata: { unknown: { revision: 'keep', array: [1, 2] } },
    },
    motionValuesByNode: {
      node: { y: 55, importedProperty: { unknown: ['keep'] } },
      other: { opacity: 33, opaque: { nested: ['keep'] } },
      catalogMetadata: { unknown: { keep: true } },
    },
    unrelatedNativeState: { history: ['never touch'], records: { complete: true } },
    ...overrides,
  };
  return { state, node };
}

test('planner is pure on frozen complete inputs and preserves every unrelated unknown Motion owner', () => {
  const { state, node } = fixture();
  const command = { type: 'keyframe', properties: ['x'], values: { x: '12.3400' } };
  const before = structuredClone({ state, node, command });
  freeze(state); freeze(node); freeze(command);
  const plan = planMotionAuthoring(state, node, 'node', command);
  assert.ok(plan);
  assert.deepEqual({ state, node, command }, before);
  const expectedKeyframes = structuredClone(before.state.motionKeyframes);
  expectedKeyframes.node.x.splice(1, 0, { time: 250, value: '12.3400' });
  const expectedValues = structuredClone(before.state.motionValuesByNode);
  expectedValues.node.x = '12.3400';
  assert.deepEqual(plan.keyframes, expectedKeyframes);
  assert.deepEqual(plan.valuesByNode, expectedValues);
  assert.equal(plan.currentTimeMs, 250);
  assert.deepEqual(plan.metadata, { type: 'keyframe', nodeId: 'node', properties: ['x'], label: 'Position X' });
  assert.equal(plan.statusText, 'Position X keyframe added at 250 ms.');
  assert.deepEqual(Object.keys(plan).sort(), ['currentTimeMs', 'keyframes', 'metadata', 'statusText', 'valuesByNode']);
});

test('full successors own private clones of unrelated roots and structured input values', () => {
  const { state, node } = fixture();
  const paint = { type: 'SOLID', color: { r: 1, a: 1 }, unknown: { retained: true } };
  const plan = planMotionAuthoring(state, node, 'node', { type: 'keyframe', properties: ['fill'], values: { fill: paint } });
  plan.keyframes.other.y[0].unknown.untouched = false;
  plan.valuesByNode.other.opaque.nested.push('new');
  plan.keyframes.node.fill[0].value.color.r = 0;
  assert.equal(state.motionKeyframes.other.y[0].unknown.untouched, true);
  assert.deepEqual(state.motionValuesByNode.other.opaque.nested, ['keep']);
  assert.equal(paint.color.r, 1);
  assert.equal(plan.valuesByNode.node.fill.color.r, 1);
});

test('keyframe groups retain native filtering, deduplication, insertion ordering and sampled/stored precedence', () => {
  const { state, node } = fixture();
  const plan = planMotionAuthoring(state, node, 'node', { type: 'keyframe', properties: ['y', 'x', 'y', 'unknown', ' scaleX '] });
  assert.deepEqual(plan.metadata.properties, ['y', 'x', 'scaleX']);
  assert.equal(plan.keyframes.node.y[0].value, 55);
  assert.equal(plan.keyframes.node.x[1].value, 35);
  assert.equal(plan.keyframes.node.scaleX[0].value, 100);
  assert.equal(plan.statusText, 'Position Y / Position X / Scale X keyframes added at 250 ms.');
});

test('explicit string, null and undefined keyframe values do not become sampled numbers', () => {
  const { state, node } = fixture();
  const plan = planMotionAuthoring(state, node, 'node', {
    type: 'keyframe', properties: ['x', 'y', 'rotation'], values: { x: '12.3400px', y: null, rotation: undefined },
  });
  assert.equal(plan.keyframes.node.x[1].value, '12.3400px');
  assert.equal(typeof plan.keyframes.node.x[1].value, 'string');
  assert.equal(plan.keyframes.node.y[0].value, null);
  assert.equal(plan.keyframes.node.rotation[0].value, undefined);
  assert.ok(Object.hasOwn(plan.valuesByNode.node, 'rotation'));
});

test('advanced keyframes use complete native structured sampled/stored/base values', () => {
  const { state, node } = fixture();
  node.fills = [{ type: 'SOLID', color: { r: 0.1 }, extra: 'fill' }];
  node.strokes = [{ type: 'SOLID', color: { r: 0.2 }, extra: 'stroke' }];
  node.strokeWeight = 2;
  node.effects = [{ type: 'DROP_SHADOW', offset: { x: 3, y: 4 }, extra: { retain: true } }];
  state.motionValuesByNode.node.strokeWeight = 7;
  state.motionKeyframes.node.fill = [
    { time: 0, value: { type: 'SOLID', color: { r: 0 }, unknown: 'left' } },
    { time: 1000, value: { type: 'SOLID', color: { r: 1 }, unknown: 'right' } },
  ];
  const before = structuredClone({ state, node });
  freeze(state); freeze(node);
  const plan = planMotionAuthoring(state, node, 'node', { type: 'keyframe', properties: ['fill', 'strokePaint', 'strokeWeight', 'dropShadow'] });
  assert.deepEqual(plan.keyframes.node.fill[1].value, { type: 'SOLID', color: { r: 0.25 }, unknown: 'left' });
  assert.deepEqual(plan.keyframes.node.strokePaint[0].value, before.node.strokes[0]);
  assert.equal(plan.keyframes.node.strokeWeight[0].value, 7);
  assert.deepEqual(plan.keyframes.node.dropShadow[0].value, before.node.effects[0]);
  assert.deepEqual({ state, node }, before);
});

test('numeric authoring allows exactly the installed nine fields and native strokeWeight', () => {
  assert.deepEqual(MOTION_NUMERIC_AUTHORING_PROPERTIES, ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius', 'strokeWeight']);
  const { state, node } = fixture();
  for (const property of MOTION_NUMERIC_AUTHORING_PROPERTIES) {
    const plan = planMotionAuthoring(state, node, 'node', { type: 'value', property, value: '12.5%' });
    assert.equal(plan.valuesByNode.node[property], 12.5, property);
    assert.deepEqual(plan.metadata.properties, [property]);
  }
  for (const property of ['unknown', 'fill', 'strokePaint', 'dropShadow', '', null]) {
    assert.equal(planMotionAuthoring(state, node, 'node', { type: 'value', property, value: 1 }), null, String(property));
  }
});

test('value command without auto-keyframe preserves the full catalog and current clock', () => {
  const { state, node } = fixture();
  const before = structuredClone(state);
  const plan = planMotionAuthoring(state, node, 'node', { type: 'value', property: 'x', value: '42.25px' });
  assert.deepEqual(plan.keyframes, before.motionKeyframes);
  const expectedValues = structuredClone(before.motionValuesByNode);
  expectedValues.node.x = 42.25;
  assert.deepEqual(plan.valuesByNode, expectedValues);
  assert.equal(plan.currentTimeMs, 250);
  assert.equal(plan.statusText, '');
  assert.deepEqual(state, before);
});

test('value-only authoring does not fabricate an empty target track catalog', () => {
  const node = { id: 'new-node', x: 10 };
  const state = { motionCurrentTimeMs: 250, motionAutoKeyframe: false, motionKeyframes: {}, motionValuesByNode: {} };
  const plan = planMotionAuthoring(state, node, node.id, { type: 'value', property: 'x', value: '25' });
  assert.deepEqual(plan.keyframes, {});
  assert.deepEqual(plan.valuesByNode, { 'new-node': { x: 25 } });
  assert.deepEqual(state.motionValuesByNode, {});
});

test('auto-keyframe updates the exact rounded time once and keeps other imported keyframes intact', () => {
  const { state, node } = fixture({ motionAutoKeyframe: true, motionCurrentTimeMs: 1000.2 });
  const before = structuredClone(state);
  const plan = planMotionAuthoring(state, node, 'node', { type: 'value', property: 'x', value: '44' });
  assert.deepEqual(plan.keyframes.node.x, [before.motionKeyframes.node.x[0], { time: 1000, value: 44 }]);
  assert.deepEqual(plan.keyframes.node.importedProperty, before.motionKeyframes.node.importedProperty);
  assert.equal(plan.valuesByNode.node.x, 44);
  assert.equal(plan.currentTimeMs, 1000.2);
  assert.deepEqual(state, before);
});

test('value parser preserves native text stripping including empty-to-zero and invalid-number denial', () => {
  const { state, node } = fixture();
  for (const [input, expected] of [['-12.25px', -12.25], ['4e2px', 42], ['', 0], ['nonnumeric', 0], [' +3.5 % ', 3.5]]) {
    const plan = planMotionAuthoring(state, node, 'node', { type: 'value', property: 'x', value: input });
    assert.equal(plan.valuesByNode.node.x, expected, input);
  }
  for (const value of ['--4', '1.2.3', '+-2']) {
    assert.equal(planMotionAuthoring(state, node, 'node', { type: 'value', property: 'x', value }), null);
  }
});

test('missing, invalid and mismatched explicit targets cannot infer selection authority', () => {
  const { state, node } = fixture();
  state.selectedId = 'node';
  const command = { type: 'keyframe', properties: ['x'] };
  for (const target of ['', ' ', ' node ', 'other', null, 1]) {
    assert.equal(planMotionAuthoring(state, node, target, command), null, String(target));
  }
  assert.equal(planMotionAuthoring(state, null, 'node', command), null);
  assert.equal(planMotionAuthoring(state, {}, 'node', command), null);
  assert.equal(planMotionAuthoring(null, node, 'node', command), null);
  assert.equal(planMotionAuthoring(state, node, 'node', null), null);
  assert.equal(planMotionAuthoring(state, node, 'node', { type: 'unknown' }), null);
  assert.equal(planMotionAuthoring(state, node, 'node', { type: 'keyframe', properties: ['not-imported-authority'] }), null);
  assert.equal(planMotionAuthoring(state, node, 'node', { type: 'animation-style', styleId: 'foreign' }), null);
});

test('local sourceLocalObjectId is an explicit sampler owner, never its derived display ID', () => {
  const node = { id: 'local-inspector:local', sourceLocalObjectId: 'local', x: 10 };
  const state = {
    selectedId: 'foreign', activeLocalObjectId: 'other', motionCurrentTimeMs: 500,
    motionKeyframes: { local: { x: [{ time: 0, value: 0 }, { time: 1000, value: 100 }] } },
    motionValuesByNode: {},
  };
  const command = { type: 'keyframe', properties: ['x'] };
  const plan = planMotionAuthoring(state, node, 'local', command);
  assert.equal(plan.keyframes.local.x[1].value, 50);
  assert.equal(plan.metadata.nodeId, 'local');
  assert.equal(planMotionAuthoring(state, node, node.id, command), null);
});

test('invalid native root/target tables deny without installing partial successors', () => {
  const { state, node } = fixture();
  const command = { type: 'value', property: 'x', value: 1 };
  for (const invalid of [[], 'invalid', 7]) {
    assert.equal(planMotionAuthoring({ ...state, motionKeyframes: invalid }, node, 'node', command), null);
    assert.equal(planMotionAuthoring({ ...state, motionValuesByNode: invalid }, node, 'node', command), null);
  }
  assert.equal(planMotionAuthoring({ ...state, motionValuesByNode: { node: 'invalid' } }, node, 'node', command), null);
});

test('an explicit imported prototype-name ID only authors owned successor tables', () => {
  const node = { id: '__proto__', x: 10 };
  const state = { motionCurrentTimeMs: 250, motionKeyframes: {}, motionValuesByNode: {} };
  const prototypeBefore = Object.getOwnPropertyDescriptors(Object.prototype);
  const plan = planMotionAuthoring(state, node, node.id, { type: 'keyframe', properties: ['x'], values: { x: '12.3400' } });
  assert.ok(Object.hasOwn(plan.keyframes, '__proto__'));
  assert.ok(Object.hasOwn(plan.valuesByNode, '__proto__'));
  assert.deepEqual(plan.keyframes.__proto__, { x: [{ time: 250, value: '12.3400' }] });
  assert.deepEqual(plan.valuesByNode.__proto__, { x: '12.3400' });
  assert.deepEqual(state.motionKeyframes, {});
  assert.deepEqual(state.motionValuesByNode, {});
  assert.deepEqual(Object.getOwnPropertyDescriptors(Object.prototype), prototypeBefore);
});

const styleCases = [
  ['fade-in', 'Fade in', { opacity: [0, 80] }],
  ['fade-out', 'Fade out', { opacity: [80, 0] }],
  ['move-in', 'Move in', { y: [60, 20] }],
  ['move-out', 'Move out', { y: [20, -20] }],
  ['scale-in', 'Scale in', { scaleX: [80, 100], scaleY: [80, 100] }],
  ['scale-out', 'Scale out', { scaleX: [100, 80], scaleY: [100, 80] }],
  ['rotate', 'Rotate', { rotation: [5, 365] }],
  ['resize', 'Resize', { width: [60, 80], height: [30, 40] }],
];

for (const [styleId, label, expectedTracks] of styleCases) {
  test(`preset ${styleId} preserves original complete native transform and unrelated roots`, () => {
    const { state, node } = fixture();
    state.motionValuesByNode.node.opacity = 17;
    const before = structuredClone({ state, node });
    freeze(state); freeze(node);
    const plan = planMotionAuthoring(state, node, 'node', { type: 'animation-style', styleId });
    const expectedKeyframes = structuredClone(before.state.motionKeyframes);
    const expectedValues = structuredClone(before.state.motionValuesByNode);
    for (const [property, [from, to]] of Object.entries(expectedTracks)) {
      expectedKeyframes.node[property] = [{ time: 250, value: from }, { time: 850, value: to }];
      expectedValues.node[property] = to;
    }
    assert.deepEqual(plan.keyframes, expectedKeyframes);
    assert.deepEqual(plan.valuesByNode, expectedValues);
    assert.deepEqual(plan.metadata, { type: 'animation-style', nodeId: 'node', properties: Object.keys(expectedTracks), label });
    assert.equal(plan.currentTimeMs, 250);
    assert.equal(plan.statusText, `${label} applied from 250 to 850 ms.`);
    assert.deepEqual({ state, node }, before);
  });
}

test('presets clamp late playhead to preserve the native 600ms interval', () => {
  const { state, node } = fixture({ motionCurrentTimeMs: 1900 });
  const plan = planMotionAuthoring(state, node, 'node', { type: 'animation-style', styleId: 'fade-in' });
  assert.deepEqual(plan.keyframes.node.opacity, [{ time: 1400, value: 0 }, { time: 2000, value: 80 }]);
  assert.equal(plan.currentTimeMs, 1400);
  assert.equal(plan.statusText, 'Fade in applied from 1400 to 2000 ms.');
});

test('presets preserve short-duration interval and negative-time normalization', () => {
  const { state, node } = fixture({ motionDurationMs: 100, motionCurrentTimeMs: -20 });
  const plan = planMotionAuthoring(state, node, 'node', { type: 'animation-style', styleId: 'fade-in' });
  assert.deepEqual(plan.keyframes.node.opacity, [{ time: 0, value: 0 }, { time: 100, value: 80 }]);
  assert.equal(plan.currentTimeMs, 0);
  assert.equal(state.motionDurationMs, 100);
  assert.equal(state.motionCurrentTimeMs, -20);
});

test('resize keeps the native positive minimum from zero/negative base dimensions', () => {
  const { state, node } = fixture();
  node.width = 0; node.height = -4;
  const plan = planMotionAuthoring(state, node, 'node', { type: 'animation-style', styleId: 'resize' });
  assert.deepEqual(plan.keyframes.node.width, [{ time: 250, value: 0.01 }, { time: 850, value: 0 }]);
  assert.deepEqual(plan.keyframes.node.height, [{ time: 250, value: 0.01 }, { time: 850, value: -4 }]);
});

test('custom grouped label and fractional native playhead retain original rounding behavior', () => {
  const { state, node } = fixture({ motionCurrentTimeMs: 250.6 });
  const plan = planMotionAuthoring(state, node, 'node', { type: 'keyframe', properties: ['x', 'y'], label: 'Position' });
  assert.equal(plan.keyframes.node.x[1].time, 251);
  assert.equal(plan.currentTimeMs, 250.6);
  assert.equal(plan.metadata.label, 'Position');
  assert.equal(plan.statusText, 'Position keyframes added at 251 ms.');
});
