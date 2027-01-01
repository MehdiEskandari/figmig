import assert from 'node:assert/strict';
import test from 'node:test';

import { nodeWithStrokeSidePreset } from './stroke-side-preset.js';

function alias(field, id = 'border') {
  return {
    field,
    value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: id },
  };
}

const individualNode = {
  id: 'button',
  strokeWeight: 1,
  variableBindings: [
    alias('BORDER_TOP_WEIGHT'),
    alias('BORDER_RIGHT_WEIGHT'),
    alias('BORDER_BOTTOM_WEIGHT'),
    alias('BORDER_LEFT_WEIGHT'),
    alias('HEIGHT', 'height'),
  ],
};
const resolvedIndividualNode = {
  ...individualNode,
  strokeTopWeight: 2,
  strokeRightWeight: 2,
  strokeBottomWeight: 2,
  strokeLeftWeight: 2,
};

test('single-side presets use resolved weight and preserve only the active side binding', () => {
  const expectations = {
    TOP: ['BORDER_TOP_WEIGHT', [2, 0, 0, 0]],
    RIGHT: ['BORDER_RIGHT_WEIGHT', [0, 2, 0, 0]],
    BOTTOM: ['BORDER_BOTTOM_WEIGHT', [0, 0, 2, 0]],
    LEFT: ['BORDER_LEFT_WEIGHT', [0, 0, 0, 2]],
  };

  for (const [mode, [preservedField, weights]] of Object.entries(expectations)) {
    const next = nodeWithStrokeSidePreset(individualNode, mode, resolvedIndividualNode);
    assert.equal(next.strokeSideMode, mode);
    assert.equal(next.strokeWeight, 2);
    assert.deepEqual(
      [
        next.strokeTopWeight,
        next.strokeRightWeight,
        next.strokeBottomWeight,
        next.strokeLeftWeight,
      ],
      weights,
    );
    assert.deepEqual(
      next.variableBindings.map((binding) => binding.field),
      [preservedField, 'HEIGHT'],
    );
  }
  assert.equal(individualNode.strokeWeight, 1);
  assert.equal(individualNode.variableBindings.length, 5);
});

test('All and Custom preserve individual bindings while materializing the resolved 2px baseline', () => {
  const all = nodeWithStrokeSidePreset(individualNode, 'ALL', resolvedIndividualNode);
  const custom = nodeWithStrokeSidePreset(individualNode, 'CUSTOM', resolvedIndividualNode);

  assert.equal(all.strokeWeight, 2);
  assert.deepEqual(
    [all.strokeTopWeight, all.strokeRightWeight, all.strokeBottomWeight, all.strokeLeftWeight],
    [undefined, undefined, undefined, undefined],
  );
  assert.deepEqual(all.variableBindings, individualNode.variableBindings);

  assert.equal(custom.strokeWeight, 2);
  assert.deepEqual(
    [
      custom.strokeTopWeight,
      custom.strokeRightWeight,
      custom.strokeBottomWeight,
      custom.strokeLeftWeight,
    ],
    [2, 2, 2, 2],
  );
  assert.deepEqual(custom.variableBindings, individualNode.variableBindings);
});

test('a uniform binding is detached when a single-side preset cannot represent it', () => {
  const node = {
    strokeWeight: 1,
    variableBindings: [
      alias('STROKE_WEIGHT'),
      alias('STACK_SPACING', 'gap'),
    ],
  };
  const next = nodeWithStrokeSidePreset(node, 'TOP', {
    ...node,
    strokeWeight: 2,
  });

  assert.deepEqual(
    [next.strokeTopWeight, next.strokeRightWeight, next.strokeBottomWeight, next.strokeLeftWeight],
    [2, 0, 0, 0],
  );
  assert.deepEqual(next.variableBindings, [node.variableBindings[1]]);
});
