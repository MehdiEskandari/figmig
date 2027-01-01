import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  constrainedChildRecordForParentResize,
  constrainedDescendantEntriesForParentResize,
  figmaConstraintStorageValue,
  normalizeFigmaConstraint,
  positionConstraintUiValue,
} from './constraint-resize-utils.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json', import.meta.url),
  'utf8',
));
const fixtureNodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const roundMetric = (value) => Math.round(value * 100) / 100;
const resizeOptions = { minSize: 0.01, roundMetric };

function assertMetric(actual, expected, message = '') {
  assert.ok(
    Math.abs(Number(actual) - Number(expected)) <= 0.01,
    `${message || 'metric'}: expected ${expected}, received ${actual}`,
  );
}

test('canonical MIN/MAX/STRETCH tokens and Figma UI aliases share one semantic value', () => {
  const cases = [
    ['horizontal', 'MIN', 'MIN', 'LEFT'],
    ['horizontal', 'Left', 'MIN', 'LEFT'],
    ['horizontal', 'MAX', 'MAX', 'RIGHT'],
    ['horizontal', 'Right', 'MAX', 'RIGHT'],
    ['horizontal', 'STRETCH', 'STRETCH', 'LEFT_RIGHT'],
    ['horizontal', 'Left + Right', 'STRETCH', 'LEFT_RIGHT'],
    ['vertical', 'MIN', 'MIN', 'TOP'],
    ['vertical', 'Top', 'MIN', 'TOP'],
    ['vertical', 'MAX', 'MAX', 'BOTTOM'],
    ['vertical', 'Bottom', 'MAX', 'BOTTOM'],
    ['vertical', 'STRETCH', 'STRETCH', 'TOP_BOTTOM'],
    ['vertical', 'Top + Bottom', 'STRETCH', 'TOP_BOTTOM'],
    ['horizontal', 'CENTER', 'CENTER', 'CENTER'],
    ['vertical', 'SCALE', 'SCALE', 'SCALE'],
  ];
  for (const [axis, input, canonical, uiValue] of cases) {
    assert.equal(normalizeFigmaConstraint(input, axis), canonical);
    assert.equal(figmaConstraintStorageValue(input, axis), canonical);
    assert.equal(positionConstraintUiValue(input, axis), uiValue);
  }
});

test('decoded Spectrum STRETCH renders as Left + Right and resizes with its parent', () => {
  const parent = fixtureNodeById.get('105:3015');
  const spectrum = fixtureNodeById.get('105:3016');

  assert.equal(spectrum.constraints.horizontal, 'STRETCH');
  assert.equal(positionConstraintUiValue(spectrum.constraints.horizontal, 'horizontal'), 'LEFT_RIGHT');

  const resized = constrainedChildRecordForParentResize(
    spectrum,
    parent,
    { ...parent, width: parent.width + 100 },
    resizeOptions,
  );
  assert.deepEqual(
    {
      x: resized.x,
      y: resized.y,
      width: resized.width,
      height: resized.height,
      localWidth: resized.localWidth,
      localHeight: resized.localHeight,
      absoluteTransform: resized.absoluteTransform,
      localTransform: resized.localTransform,
    },
    {
      x: 26297,
      y: 1386,
      width: 461,
      height: 286,
      localWidth: 461,
      localHeight: 286,
      absoluteTransform: { m00: 1, m01: 0, m02: 26297, m10: 0, m11: 1, m12: 1386 },
      localTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    },
  );
});

test('rotated and flipped decoded children preserve affine orientation under mixed constraints', () => {
  const spectrum = fixtureNodeById.get('105:3016');
  const black = fixtureNodeById.get('105:3018');
  const resized = constrainedChildRecordForParentResize(
    black,
    spectrum,
    { ...spectrum, width: spectrum.width + 100, height: spectrum.height + 100 },
    resizeOptions,
  );

  assert.deepEqual(
    {
      x: resized.x,
      y: resized.y,
      width: resized.width,
      height: resized.height,
      localWidth: resized.localWidth,
      localHeight: resized.localHeight,
      rotation: resized.rotation,
      affineTransformOwned: resized.affineTransformOwned,
      absoluteTransform: resized.absoluteTransform,
    },
    {
      x: 26603,
      y: 1330,
      width: 179,
      height: 498,
      localWidth: 179,
      localHeight: 498,
      rotation: 180,
      affineTransformOwned: true,
      absoluteTransform: { m00: -1, m01: 0, m02: 26782, m10: 0, m11: 1, m12: 1330 },
    },
  );
});

test('instances support mixed MAX/CENTER and STRETCH/SCALE semantics', () => {
  const iconParent = fixtureNodeById.get('5:20');
  const icon = fixtureNodeById.get('5:21');
  const movedIcon = constrainedChildRecordForParentResize(
    icon,
    iconParent,
    { ...iconParent, width: iconParent.width + 200, height: iconParent.height + 100 },
    resizeOptions,
  );
  assert.deepEqual(
    {
      x: movedIcon.x,
      y: movedIcon.y,
      width: movedIcon.width,
      height: movedIcon.height,
      localTransform: movedIcon.localTransform,
    },
    {
      x: 328,
      y: 1274,
      width: 56,
      height: 56,
      localTransform: { m00: 1, m01: 0, m02: 200, m10: 0, m11: 1, m12: 50 },
    },
  );

  const pickerParent = fixtureNodeById.get('6:823');
  const pickerOption = fixtureNodeById.get('6:825');
  const scaledOption = constrainedChildRecordForParentResize(
    pickerOption,
    pickerParent,
    { ...pickerParent, width: pickerParent.width + 100, height: pickerParent.height * 2 },
    resizeOptions,
  );
  assert.deepEqual(
    {
      x: scaledOption.x,
      y: scaledOption.y,
      width: scaledOption.width,
      height: scaledOption.height,
      localTransform: scaledOption.localTransform,
    },
    {
      x: 11167.5,
      y: 1304,
      width: 269.5,
      height: 56,
      localTransform: { m00: 1, m01: 0, m02: 171.5, m10: 0, m11: 1, m12: 4 },
    },
  );
});

test('nested frames and instances derive from one immutable responsive branch', () => {
  const root = {
    id: 'root',
    type: 'FRAME',
    x: 100,
    y: 50,
    width: 100,
    height: 100,
    localWidth: 100,
    localHeight: 100,
    absoluteTransform: { m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 50 },
  };
  const nested = {
    id: 'nested',
    parentId: 'root',
    type: 'FRAME',
    x: 110,
    y: 60,
    width: 80,
    height: 80,
    localWidth: 80,
    localHeight: 80,
    constraints: { horizontal: 'STRETCH', vertical: 'STRETCH' },
    localTransform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 10 },
    absoluteTransform: { m00: 1, m01: 0, m02: 110, m10: 0, m11: 1, m12: 60 },
  };
  const instance = {
    id: 'instance',
    parentId: 'nested',
    type: 'INSTANCE',
    x: 170,
    y: 120,
    width: 10,
    height: 10,
    localWidth: 10,
    localHeight: 10,
    constraints: { horizontal: 'MAX', vertical: 'MAX' },
    localTransform: { m00: 1, m01: 0, m02: 60, m10: 0, m11: 1, m12: 60 },
    absoluteTransform: { m00: 1, m01: 0, m02: 170, m10: 0, m11: 1, m12: 120 },
  };
  const snapshotById = new Map([
    [root.id, root],
    [nested.id, nested],
    [instance.id, instance],
  ]);
  const childrenById = new Map([
    [root.id, [nested.id]],
    [nested.id, [instance.id]],
  ]);
  const parentAfter = { ...root, width: 200, height: 150 };

  const first = constrainedDescendantEntriesForParentResize(
    root,
    parentAfter,
    snapshotById,
    childrenById,
    resizeOptions,
  );
  const second = constrainedDescendantEntriesForParentResize(
    root,
    parentAfter,
    snapshotById,
    childrenById,
    resizeOptions,
  );

  assert.deepEqual(second, first);
  assert.deepEqual(
    first.map(({ nodeId, node }) => ({
      nodeId,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    })),
    [
      { nodeId: 'nested', x: 110, y: 60, width: 180, height: 130 },
      { nodeId: 'instance', x: 270, y: 170, width: 10, height: 10 },
    ],
  );
});

test('left and top handle resizing follows the parent current origin instead of a stale decoded translation', () => {
  const parent = {
    id: 'moving-parent',
    type: 'FRAME',
    x: 100,
    y: 50,
    width: 100,
    height: 100,
    localWidth: 100,
    localHeight: 100,
    absoluteTransform: { m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 50 },
  };
  const child = {
    id: 'pinned-child',
    parentId: parent.id,
    type: 'RECTANGLE',
    x: 110,
    y: 60,
    width: 80,
    height: 80,
    localWidth: 80,
    localHeight: 80,
    constraints: { horizontal: 'STRETCH', vertical: 'STRETCH' },
    localTransform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 10 },
    absoluteTransform: { m00: 1, m01: 0, m02: 110, m10: 0, m11: 1, m12: 60 },
  };
  const resized = constrainedChildRecordForParentResize(
    child,
    parent,
    {
      ...parent,
      x: 50,
      y: 25,
      width: 150,
      height: 125,
      // Canvas resize updates the record metrics first. The affine helper
      // must not reuse these stale decoded translation components.
      absoluteTransform: parent.absoluteTransform,
    },
    resizeOptions,
  );

  assert.deepEqual(
    {
      x: resized.x,
      y: resized.y,
      width: resized.width,
      height: resized.height,
      absoluteTransform: resized.absoluteTransform,
    },
    {
      x: 60,
      y: 35,
      width: 130,
      height: 105,
      absoluteTransform: { m00: 1, m01: 0, m02: 60, m10: 0, m11: 1, m12: 35 },
    },
  );
});

test('a rotated containing frame applies constraints in its own local coordinate space', () => {
  const parent = {
    id: 'rotated-parent',
    type: 'FRAME',
    x: 400,
    y: 100,
    width: 100,
    height: 100,
    localWidth: 100,
    localHeight: 100,
    rotation: 90,
    affineTransformOwned: true,
    absoluteTransform: { m00: 0, m01: -1, m02: 500, m10: 1, m11: 0, m12: 100 },
  };
  const child = {
    id: 'rotated-child',
    parentId: parent.id,
    type: 'INSTANCE',
    x: 470,
    y: 110,
    width: 10,
    height: 20,
    localWidth: 20,
    localHeight: 10,
    rotation: 90,
    affineTransformOwned: true,
    constraints: { horizontal: 'MAX', vertical: 'CENTER' },
    absoluteTransform: { m00: 0, m01: -1, m02: 480, m10: 1, m11: 0, m12: 110 },
  };
  const resized = constrainedChildRecordForParentResize(
    child,
    { ...parent },
    { ...parent, width: 200, height: 200, localWidth: 200, localHeight: 200 },
    resizeOptions,
  );

  assertMetric(resized.x, 420, 'world x');
  assertMetric(resized.y, 210, 'world y');
  assertMetric(resized.affineWorldWidth, 10, 'world width');
  assertMetric(resized.affineWorldHeight, 20, 'world height');
  assertMetric(resized.localWidth, 20, 'local width');
  assertMetric(resized.localHeight, 10, 'local height');
  assertMetric(resized.rotation, 90, 'rotation');
  assert.deepEqual(
    resized.absoluteTransform,
    { m00: 0, m01: -1, m02: 430, m10: 1, m11: 0, m12: 210 },
  );
});

test('a rotated child satisfies parent-axis STRETCH without leaving stale affine geometry', () => {
  const radians = Math.PI / 6;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const parent = {
    id: 'axis-parent',
    type: 'FRAME',
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    localWidth: 200,
    localHeight: 200,
    absoluteTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
  };
  const child = {
    id: 'angled-child',
    parentId: parent.id,
    type: 'RECTANGLE',
    x: 20,
    y: 20,
    width: 96.6,
    height: 67.32,
    localWidth: 100,
    localHeight: 20,
    rotation: 30,
    affineTransformOwned: true,
    constraints: { horizontal: 'STRETCH', vertical: 'MIN' },
    absoluteTransform: {
      m00: cosine,
      m01: -sine,
      m02: 30,
      m10: sine,
      m11: cosine,
      m12: 20,
    },
  };
  const resized = constrainedChildRecordForParentResize(
    child,
    parent,
    { ...parent, width: 300 },
    resizeOptions,
  );

  assertMetric(resized.x, 20, 'left inset');
  assertMetric(resized.y, 20, 'top inset');
  assertMetric(resized.affineWorldWidth, 196.6, 'stretched parent-axis width');
  assertMetric(resized.affineWorldHeight, 67.32, 'fixed parent-axis height');
  assert.equal(resized.affineTransformOwned, true);
  assert.notDeepEqual(resized.absoluteTransform, child.absoluteTransform);
  assert.ok(resized.localWidth > 0 && resized.localHeight > 0);
});
