import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildMixedInspectorSelectionAggregate,
  inspectorNodeFromSelectionEntry,
  mixedInspectorPaintStack,
  mixedInspectorScalar,
  paintStackSignature,
} from './mixed-inspector-selection-utils.js';

test('scalar aggregation uses numeric epsilon and reports missing values as unsupported', () => {
  assert.deepEqual(mixedInspectorScalar([10, 10.0009]), { kind: 'shared', value: 10 });
  assert.deepEqual(mixedInspectorScalar([10, 10.002]), { kind: 'mixed' });
  assert.deepEqual(mixedInspectorScalar([10, undefined]), {
    kind: 'unsupported',
    reason: 'missing-value',
  });
  assert.deepEqual(mixedInspectorScalar([]), {
    kind: 'unsupported',
    reason: 'empty-selection',
  });
});

test('paint signatures preserve indexed types and gradient row shape', () => {
  assert.equal(paintStackSignature([]), '[]');
  assert.equal(paintStackSignature([
    { type: 'SOLID', color: '#fff' },
    { type: 'GRADIENT_LINEAR', gradientStops: [{}, {}], gradientHandlePositions: [{}, {}, {}] },
  ]), JSON.stringify([
    { type: 'SOLID' },
    { type: 'GRADIENT_LINEAR', gradientStopCount: 2, gradientHandleCount: 3 },
  ]));
  assert.equal(paintStackSignature([{ color: '#fff' }]), null);
});

test('compatible paint stacks can be shared or mixed without mutating their source', () => {
  const first = [{ type: 'SOLID', color: 'rgba(151, 71, 255, 1)', opacity: 1 }];
  const same = [{ type: 'solid', color: 'rgba(151, 71, 255, 1)', opacity: 1.0005 }];
  const different = [{ type: 'SOLID', color: 'rgba(255, 0, 0, 1)', opacity: 1 }];

  const shared = mixedInspectorPaintStack([first, same]);
  assert.equal(shared.kind, 'shared');
  assert.deepEqual(shared.value, first, 'the first stack remains the lossless editing template');
  const mixed = mixedInspectorPaintStack([first, different]);
  assert.equal(mixed.kind, 'mixed');
  assert.equal(mixed.compatible, true);
  assert.deepEqual(mixed.value, first);
  mixed.value[0].color = '#000';
  assert.equal(first[0].color, 'rgba(151, 71, 255, 1)');

  assert.deepEqual(mixedInspectorPaintStack([[], []]), {
    kind: 'shared',
    compatible: true,
    signature: '[]',
    value: [],
  });
});

test('paint aggregation uses the primary carrier across missing and different stacks', () => {
  const solid = [{ type: 'SOLID', color: '#fff' }];
  const gradient = [{ type: 'GRADIENT_LINEAR', gradientStops: [] }];
  const missingCarrier = mixedInspectorPaintStack([undefined, solid]);
  assert.equal(missingCarrier.kind, 'mixed');
  assert.deepEqual(missingCarrier.value, []);
  const solidCarrier = mixedInspectorPaintStack([[], solid], { carrierIndex: 1 });
  assert.equal(solidCarrier.kind, 'mixed');
  assert.equal(solidCarrier.materializesMissing, true);
  assert.deepEqual(solidCarrier.value, solid);
  const gradientCarrier = mixedInspectorPaintStack([solid, gradient], { carrierIndex: 1 });
  assert.equal(gradientCarrier.kind, 'mixed');
  assert.deepEqual(gradientCarrier.value, gradient);
});

test('aggregate mirrors the observed mixed component-set inspector evidence', () => {
  const purpleStroke = [{ type: 'SOLID', color: 'rgba(151, 71, 255, 1)', opacity: 1 }];
  const first = {
    id: '3201:18703', x: 752, y: -618, width: 210, height: 96,
    rotation: 0, opacity: 1, visible: true, cornerRadius: 5, clipsContent: true,
    fills: [], strokes: purpleStroke,
  };
  const second = {
    id: '3205:20503', x: 998, y: -618, width: 355, height: 152,
    cornerRadii: { topLeft: 8, topRight: 8, bottomRight: 8, bottomLeft: 8 },
    clipsContent: true, fills: [{ type: 'SOLID', color: '#fff' }], strokes: purpleStroke,
  };
  const aggregate = buildMixedInspectorSelectionAggregate([
    { owner: 'document', inspectorNode: first },
    { owner: 'document', inspectorNode: second, primary: true },
  ]);
  const values = aggregate.__mixedSelectionValues;

  assert.equal(aggregate.__mixedSelection, true);
  assert.equal(aggregate.__mixedSelectionCount, 2);
  assert.deepEqual(values.x, { kind: 'mixed' });
  assert.deepEqual(values.y, { kind: 'shared', value: -618 });
  assert.deepEqual(values.width, { kind: 'mixed' });
  assert.deepEqual(values.height, { kind: 'mixed' });
  assert.deepEqual(values.rotation, { kind: 'shared', value: 0 });
  assert.deepEqual(values.opacity, { kind: 'shared', value: 1 });
  assert.deepEqual(values.visible, { kind: 'shared', value: true });
  assert.deepEqual(values.blendMode, { kind: 'shared', value: 'NORMAL' });
  assert.deepEqual(values.clipsContent, { kind: 'shared', value: true });
  assert.deepEqual(values.cornerRadius, { kind: 'mixed' });
  assert.equal(values.strokes.kind, 'shared');
  assert.equal(values.fills.kind, 'mixed');
  assert.equal(values.fills.materializesMissing, true);
  assert.equal('x' in aggregate, false);
  assert.equal(aggregate.y, -618);
  assert.deepEqual(aggregate.fills, second.fills, 'the actual primary paint stack remains the carrier');
  assert.deepEqual(aggregate.strokes, purpleStroke);
});

test('uniform numeric and object radii resolve to one shared radius', () => {
  const aggregate = buildMixedInspectorSelectionAggregate([
    { inspectorNode: { x: 0, y: 0, width: 10, height: 10, cornerRadius: 8, fills: [], strokes: [] } },
    {
      inspectorNode: {
        x: 0, y: 0, width: 10, height: 10,
        cornerRadii: { topLeft: 8.0005, topRight: 8, bottomRight: 8, bottomLeft: 8 },
        fills: [], strokes: [],
      },
    },
  ]);
  assert.deepEqual(aggregate.__mixedSelectionValues.cornerRadius, { kind: 'shared', value: 8 });
  assert.equal(aggregate.cornerRadius, 8);
});

test('each corner aggregates independently across uniform and partially shared selections', () => {
  const nodes = [{ cornerRadius: 0 }, { cornerRadius: 20 }];
  const original = structuredClone(nodes);
  let values = buildMixedInspectorSelectionAggregate(nodes).__mixedSelectionValues;
  for (const key of ['cornerRadius', 'topLeft', 'topRight', 'bottomRight', 'bottomLeft']) {
    assert.deepEqual(values[key], { kind: 'mixed' }, key);
  }
  values = buildMixedInspectorSelectionAggregate([
    { cornerRadii: { topLeft: 7, topRight: 0, bottomRight: 12, bottomLeft: 0 } },
    { cornerRadii: { topLeft: 7.0005, topRight: 20, bottomRight: 12, bottomLeft: 20 } },
  ]).__mixedSelectionValues;
  assert.deepEqual(values.cornerRadius, { kind: 'mixed' });
  assert.deepEqual(values.topLeft, { kind: 'shared', value: 7 });
  assert.deepEqual(values.bottomRight, { kind: 'shared', value: 12 });
  assert.deepEqual(values.topRight, { kind: 'mixed' });
  assert.deepEqual(values.bottomLeft, { kind: 'mixed' });
  assert.deepEqual(nodes, original, 'aggregation cannot rewrite authored records');
});

test('mixed corner aggregation uses the renderer decoded defaults for partial explicit radii', () => {
  const values = buildMixedInspectorSelectionAggregate([
    { cornerRadius: 99, cornerRadii: { topLeft: 7 } },
    { cornerRadii: { topLeft: 7, topRight: 0, bottomRight: 0, bottomLeft: 0 } },
  ]).__mixedSelectionValues;
  assert.deepEqual(values.cornerRadii, { kind: 'shared', value: { topLeft: 7, topRight: 0, bottomRight: 0, bottomLeft: 0 } });
  assert.deepEqual(values.topLeft, { kind: 'shared', value: 7 });
  for (const key of ['topRight', 'bottomRight', 'bottomLeft']) assert.deepEqual(values[key], { kind: 'shared', value: 0 });
  assert.deepEqual(values.cornerRadius, { kind: 'mixed' });
});

test('entry node resolution supports document and local selection shapes', () => {
  assert.deepEqual(inspectorNodeFromSelectionEntry({ inspectorNode: { id: 'inspector' } }), { id: 'inspector' });
  assert.deepEqual(inspectorNodeFromSelectionEntry({ node: { id: 'node' } }), { id: 'node' });
  assert.deepEqual(inspectorNodeFromSelectionEntry({ record: { id: 'record' } }), { id: 'record' });
  assert.deepEqual(inspectorNodeFromSelectionEntry({ id: 'plain' }), { id: 'plain' });
});

test('equal solid Hex and RGBA values share Fill without rewriting either paint carrier', () => {
  const imported = [{ type: 'SOLID', color: '#B4CAFF', opacity: .45, visible: true }];
  const edited = [{ type: 'SOLID', color: 'rgba(180,202,255,1)', opacity: .45, visible: true }];
  const before = structuredClone([imported, edited]);
  const result = mixedInspectorPaintStack([imported, edited]);
  assert.equal(result.kind, 'shared');
  assert.deepEqual(result.value, imported);
  assert.deepEqual([imported, edited], before);
  assert.equal(mixedInspectorPaintStack([[{ type: 'SOLID', color: '#AbC' }], [{ type: 'SOLID', color: 'rgb(170, 187, 204)' }]]).kind, 'shared');
});

test('solid comparison preserves different alpha, binding identities and unsupported color syntax', () => {
  const p = { type: 'SOLID', color: '#B4CAFF', opacity: .45 };
  for (const different of [
    { ...p, color: 'rgba(180,202,255,0.5)' },
    { ...p, color: 'rgba(180,202,255,1)', opacity: .5 },
    { ...p, color: 'rgba(180,202,255,1)', colorVariableId: 'variable-blue' },
    { ...p, color: 'unsupported-blue' },
  ]) assert.equal(mixedInspectorPaintStack([[p], [different]]).kind, 'mixed');
});
