const assert = require('node:assert/strict');
const test = require('node:test');

const {
  summarizeConnectorAppearance,
  summarizeConnectorControlPoint,
  summarizeConnectorEndpoint,
  summarizeConnectorTextMidpoint,
} = require('../parse_canvas.cjs');

test('connector appearance materializes live Figma implicit defaults', () => {
  assert.deepEqual(summarizeConnectorAppearance({
    type: 'CONNECTOR',
    strokeWeight: 0,
    connectorStartCap: 'ROUND',
    connectorEndCap: 'ARROW_LINES',
  }), {
    strokes: [{ type: 'SOLID', color: 'rgba(179, 179, 179, 1)', opacity: 1 }],
    strokeWeight: 3,
    strokeStartCap: 'ROUND',
    strokeEndCap: 'ARROW_LINES',
    cornerRadius: 24,
  });
});

test('connector appearance preserves authored paint, weight, and radius', () => {
  const authoredStrokes = [{ type: 'SOLID', color: 'rgba(12, 34, 56, 1)', opacity: 0.8 }];
  assert.deepEqual(summarizeConnectorAppearance({
    type: 'CONNECTOR',
    strokeWeight: 5,
    cornerRadius: 12,
    connectorStartCap: 'NONE',
    connectorEndCap: 'TRIANGLE_FILLED',
  }, authoredStrokes), {
    strokes: authoredStrokes,
    strokeWeight: 5,
    strokeStartCap: 'NONE',
    strokeEndCap: 'TRIANGLE_FILLED',
    cornerRadius: 12,
  });
});

test('connector endpoints preserve attachment identity, magnet, and explicit local position', () => {
  assert.deepEqual(summarizeConnectorEndpoint({
    endpointNodeID: { sessionID: 4939, localID: 25406 },
    position: { x: 226.12916564941406, y: 372 },
    magnet: 'NONE',
  }), {
    nodeId: '4939:25406',
    position: { x: 226.13, y: 372 },
    magnet: 'NONE',
  });

  assert.deepEqual(summarizeConnectorEndpoint({
    endpointNodeID: { sessionID: 3169, localID: 1362 },
    position: { x: 0, y: 0 },
    magnet: 'RIGHT',
  }), {
    nodeId: '3169:1362',
    position: { x: 0, y: 0 },
    magnet: 'RIGHT',
  });
});

test('connector control points preserve routed position and axis vectors', () => {
  assert.deepEqual(summarizeConnectorControlPoint({
    position: { x: 44.44444, y: -12.34567 },
    axis: { x: 0, y: 1 },
  }), {
    position: { x: 44.44, y: -12.35 },
    axis: { x: 0, y: 1 },
  });
});

test('connector text midpoint preserves section and fractional offset', () => {
  assert.deepEqual(summarizeConnectorTextMidpoint({
    section: 'MIDDLE',
    offset: 0.333333,
  }), {
    section: 'MIDDLE',
    offset: 0.33,
  });
});

test('empty connector records are omitted from the decoded manifest', () => {
  assert.equal(summarizeConnectorEndpoint(null), undefined);
  assert.equal(summarizeConnectorControlPoint(undefined), undefined);
  assert.equal(summarizeConnectorTextMidpoint({}), undefined);
});
