import assert from 'node:assert/strict';
import test from 'node:test';

import {
  connectorCanMoveWhole,
  connectorEndpointAnchorPoints,
  connectorEndpointDescriptor,
  connectorEndpointForWorldPoint,
  connectorEndpointIsAttached,
  connectorNodeWithEndpoint,
  connectorNodeTranslated,
  connectorPointHit,
  connectorRoundedPathData,
  connectorRouteBounds,
  connectorRoutePoints,
} from './connector-geometry-utils.js';

test('whole-connector movement is available only after both endpoints are detached', () => {
  const freeStart = { magnet: 'NONE', position: { x: 10, y: 20 } };
  const freeEnd = { magnet: 'NONE', position: { x: 110, y: 80 } };
  const exactAttachment = { nodeId: 'target', magnet: 'NONE', position: { x: 5, y: 7 } };

  assert.equal(connectorEndpointIsAttached(freeStart), false);
  assert.equal(connectorEndpointIsAttached(exactAttachment), true);
  assert.equal(connectorCanMoveWhole({ connectorStart: freeStart, connectorEnd: freeEnd }), true);
  assert.equal(connectorCanMoveWhole({ connectorStart: exactAttachment, connectorEnd: freeEnd }), false);
});

test('endpoint drag snaps to the nearest target side or keeps an exact modifier position', () => {
  const target = {
    id: 'target',
    localWidth: 100,
    localHeight: 40,
    absoluteTransform: { m00: 0, m01: -1, m02: 200, m10: 1, m11: 0, m12: 300 },
  };

  assert.deepEqual(
    connectorEndpointForWorldPoint({ x: 180, y: 395 }, target),
    { nodeId: 'target', magnet: 'RIGHT', position: { x: 0, y: 0 } },
  );
  assert.deepEqual(
    connectorEndpointForWorldPoint({ x: 180, y: 395 }, target, { freePosition: true }),
    { nodeId: 'target', magnet: 'NONE', position: { x: 95, y: 20 } },
  );
  assert.deepEqual(
    connectorEndpointForWorldPoint({ x: 31.25, y: 42.5 }),
    { magnet: 'NONE', position: { x: 31.25, y: 42.5 } },
  );
});

test('BOTTOM to TOP connector resolves the decoded 4px gaps and midpoint route', () => {
  const nodes = new Map([
    ['start', { id: 'start', x: 831, y: 399, width: 2088, height: 415 }],
    ['end', { id: 'end', x: 1920, y: 886, width: 999, height: 278 }],
  ]);
  const connector = {
    type: 'CONNECTOR',
    connectorLineStyle: 'ELBOWED',
    cornerRadius: 24,
    connectorStart: { nodeId: 'start', magnet: 'BOTTOM', position: { x: 0, y: 0 } },
    connectorEnd: { nodeId: 'end', magnet: 'TOP', position: { x: 0, y: 0 } },
  };
  const route = connectorRoutePoints(connector, nodes);

  assert.deepEqual(route, [
    { x: 1875, y: 818 },
    { x: 1875, y: 850 },
    { x: 2419.5, y: 850 },
    { x: 2419.5, y: 882 },
  ]);
  assert.deepEqual(connectorEndpointAnchorPoints(connector, nodes), {
    start: { x: 1875, y: 814 },
    end: { x: 2419.5, y: 886 },
  });
  assert.equal(
    connectorRoundedPathData(route, connector.cornerRadius),
    'M 1875 818 L 1875 826 Q 1875 850 1899 850 L 2395.5 850 Q 2419.5 850 2419.5 874 L 2419.5 882',
  );
});

test('NONE to RIGHT follows the live one-elbow route and preserves explicit position', () => {
  const nodes = new Map([
    ['start', { id: 'start', x: 3440, y: 1344, width: 462, height: 372 }],
    ['end', { id: 'end', x: 831, y: 2261, width: 2088, height: 415 }],
  ]);
  const connector = {
    type: 'CONNECTOR',
    connectorLineStyle: 'ELBOWED',
    cornerRadius: 24,
    connectorStart: { nodeId: 'start', magnet: 'NONE', position: { x: 226.13, y: 372 } },
    connectorEnd: { nodeId: 'end', magnet: 'RIGHT', position: { x: 0, y: 0 } },
  };
  const route = connectorRoutePoints(connector, nodes);

  assert.deepEqual(route, [
    { x: 3666.13, y: 1716 },
    { x: 3666.13, y: 2468.5 },
    { x: 2923, y: 2468.5 },
  ]);
  assert.equal(
    connectorRoundedPathData(route, 24),
    'M 3666.13 1716 L 3666.13 2444.5 Q 3666.13 2468.5 3642.13 2468.5 L 2923 2468.5',
  );
});

test('BOTTOM to RIGHT uses the forward orthogonal ray intersection', () => {
  const nodes = new Map([
    ['start', { id: 'start', x: 3940, y: 1344, width: 462, height: 372 }],
    ['end', { id: 'end', x: 831, y: 2261, width: 2088, height: 415 }],
  ]);
  const route = connectorRoutePoints({
    type: 'CONNECTOR',
    connectorStart: { nodeId: 'start', magnet: 'BOTTOM' },
    connectorEnd: { nodeId: 'end', magnet: 'RIGHT' },
  }, nodes);

  assert.deepEqual(route, [
    { x: 4171, y: 1720 },
    { x: 4171, y: 2468.5 },
    { x: 2923, y: 2468.5 },
  ]);
});

test('endpoint magnets use the full decoded affine transform', () => {
  const nodes = new Map([
    ['rotated', {
      id: 'rotated',
      localWidth: 100,
      localHeight: 40,
      absoluteTransform: { m00: 0, m01: -1, m02: 200, m10: 1, m11: 0, m12: 300 },
    }],
  ]);
  const descriptor = connectorEndpointDescriptor({ nodeId: 'rotated', magnet: 'RIGHT' }, nodes);

  assert.deepEqual(descriptor.point, { x: 180, y: 404 });
  assert.deepEqual(descriptor.direction, { x: 0, y: 1 });
});

test('authored connector control points stay in connector local affine space', () => {
  const route = connectorRoutePoints({
    type: 'CONNECTOR',
    x: 100,
    y: 200,
    width: 80,
    height: 60,
    connectorStart: { position: { x: 100, y: 200 }, magnet: 'NONE' },
    connectorEnd: { position: { x: 180, y: 260 }, magnet: 'NONE' },
    connectorControlPoints: [
      { position: { x: 20, y: 0 }, axis: { x: 0, y: 1 } },
      { position: { x: 20, y: 60 }, axis: { x: 1, y: 0 } },
    ],
  }, null);

  assert.deepEqual(route, [
    { x: 100, y: 200 },
    { x: 120, y: 200 },
    { x: 120, y: 260 },
    { x: 180, y: 260 },
  ]);
});

test('moving an endpoint normalizes bounds without moving authored control points in world space', () => {
  const nodes = new Map([
    ['parent', {
      id: 'parent',
      absoluteTransform: { m00: 2, m01: 0, m02: 10, m10: 0, m11: 2, m12: 20 },
    }],
  ]);
  const connector = {
    id: 'connector',
    type: 'CONNECTOR',
    parentId: 'parent',
    x: 100,
    y: 200,
    width: 80,
    height: 60,
    absoluteTransform: { m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 200 },
    connectorStart: { position: { x: 100, y: 200 }, magnet: 'NONE' },
    connectorEnd: { position: { x: 180, y: 260 }, magnet: 'NONE' },
    connectorControlPoints: [
      { position: { x: 20, y: 0 }, axis: { x: 0, y: 1 } },
      { position: { x: 20, y: 60 }, axis: { x: 1, y: 0 } },
    ],
  };
  const next = connectorNodeWithEndpoint(
    connector,
    'end',
    connectorEndpointForWorldPoint({ x: 220, y: 300 }),
    nodes,
  );

  assert.deepEqual(
    { x: next.x, y: next.y, width: next.width, height: next.height },
    { x: 100, y: 200, width: 120, height: 100 },
  );
  assert.deepEqual(next.absoluteTransform, {
    m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 200,
  });
  assert.deepEqual(next.localTransform, {
    m00: 0.5, m01: 0, m02: 45, m10: 0, m11: 0.5, m12: 90,
  });
  assert.deepEqual(next.connectorControlPoints, connector.connectorControlPoints);
  assert.deepEqual(connectorRoutePoints(next, nodes), [
    { x: 100, y: 200 },
    { x: 120, y: 200 },
    { x: 120, y: 260 },
    { x: 220, y: 300 },
  ]);
});

test('whole movement translates free endpoints and connector controls through the parent affine', () => {
  const nodes = new Map([
    ['parent', {
      id: 'parent',
      absoluteTransform: { m00: 2, m01: 0, m02: 10, m10: 0, m11: 2, m12: 20 },
    }],
  ]);
  const connector = {
    id: 'connector',
    type: 'CONNECTOR',
    parentId: 'parent',
    x: 100,
    y: 200,
    width: 80,
    height: 60,
    absoluteTransform: { m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 200 },
    connectorStart: { position: { x: 100, y: 200 }, magnet: 'NONE' },
    connectorEnd: { position: { x: 180, y: 260 }, magnet: 'NONE' },
    connectorControlPoints: [
      { position: { x: 20, y: 0 }, axis: { x: 0, y: 1 } },
      { position: { x: 20, y: 60 }, axis: { x: 1, y: 0 } },
    ],
  };
  const next = connectorNodeTranslated(connector, 40, -20, nodes);

  assert.deepEqual(next.connectorStart.position, { x: 140, y: 180 });
  assert.deepEqual(next.connectorEnd.position, { x: 220, y: 240 });
  assert.deepEqual(next.absoluteTransform, {
    m00: 1, m01: 0, m02: 140, m10: 0, m11: 1, m12: 180,
  });
  assert.deepEqual(next.localTransform, {
    m00: 0.5, m01: 0, m02: 65, m10: 0, m11: 0.5, m12: 80,
  });
  assert.deepEqual(connectorRoutePoints(next, nodes), [
    { x: 140, y: 180 },
    { x: 160, y: 180 },
    { x: 160, y: 240 },
    { x: 220, y: 240 },
  ]);
});

test('branch movement keeps attached endpoint coordinates target-local', () => {
  const attached = {
    id: 'connector',
    type: 'CONNECTOR',
    x: 10,
    y: 20,
    connectorStart: { nodeId: 'target', magnet: 'NONE', position: { x: 5, y: 7 } },
    connectorEnd: { position: { x: 110, y: 80 }, magnet: 'NONE' },
  };
  const next = connectorNodeTranslated(attached, 12, 14, null);

  assert.deepEqual(next.connectorStart.position, { x: 5, y: 7 });
  assert.deepEqual(next.connectorEnd.position, { x: 122, y: 94 });
});

test('connector hit testing follows route segments instead of the full AABB', () => {
  const nodes = new Map([
    ['start', { id: 'start', x: 0, y: 0, width: 100, height: 100 }],
    ['end', { id: 'end', x: 500, y: 300, width: 100, height: 100 }],
  ]);
  const connector = {
    type: 'CONNECTOR',
    connectorStart: { nodeId: 'start', magnet: 'BOTTOM' },
    connectorEnd: { nodeId: 'end', magnet: 'TOP' },
  };
  const route = connectorRoutePoints(connector, nodes);

  assert.equal(connectorPointHit(connector, nodes, 50, 202, 5), true);
  assert.equal(connectorPointHit(connector, nodes, 250, 110, 5), false);
  assert.deepEqual(connectorRouteBounds(route, 6), {
    x: 44,
    y: 98,
    width: 512,
    height: 204,
  });
});
