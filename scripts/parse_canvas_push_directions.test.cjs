const assert = require('node:assert/strict');
const test = require('node:test');

const {
  summarizePrototypeAction,
} = require('../parse_canvas.cjs');

const pushDirectionRecords = [
  ['Left', 'PUSH_FROM_RIGHT'],
  ['Right', 'PUSH_FROM_LEFT'],
  ['Down', 'PUSH_FROM_TOP'],
  ['Up', 'PUSH_FROM_BOTTOM'],
];

test('decoder imports every Figma Push direction enum without collapsing its origin side', () => {
  for (const [label, transitionType] of pushDirectionRecords) {
    assert.deepEqual(
      summarizePrototypeAction({
        transitionNodeID: { sessionID: 62, localID: 3100 },
        navigationType: 'NAVIGATE',
        connectionType: 'INTERNAL_NODE',
        transitionType,
        transitionDuration: 0.30000001192092896,
        easingType: 'CUSTOM_CUBIC',
        easingFunction: [0.800000011920929, 0, 0.20000000298023224, 1],
        transitionShouldSmartAnimate: true,
      }),
      {
        destinationId: '62:3100',
        navigationType: 'NAVIGATE',
        connectionType: 'INTERNAL_NODE',
        transitionType,
        transitionDuration: 0.3,
        easingType: 'CUSTOM_CUBIC',
        easingFunction: [0.8, 0, 0.2, 1],
        transitionShouldSmartAnimate: true,
      },
      `${label} must retain ${transitionType}`,
    );
  }
});
