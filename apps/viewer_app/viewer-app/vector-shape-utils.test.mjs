import assert from 'node:assert/strict';
import test from 'node:test';

import { createVectorShapeMetadataUtils } from './vector-shape-utils.js';

test('hasVectorData detects vector and stroke vector data', () => {
  const { hasVectorData, nodeHasExplicitCornerGeometry, vectorPathTokens, vectorShapeTolerance } = createVectorShapeMetadataUtils();
  assert.equal(hasVectorData({ vectorPaths: [] }), false);
  assert.equal(hasVectorData({ vectorPaths: ['M 0 0 L 1 1 Z'] }), true);
  assert.equal(hasVectorData({ strokeVectorPaths: ['M 0 0 L 1 1 Z'] }), true);
  assert.equal(nodeHasExplicitCornerGeometry({ cornerRadius: 6 }), true);
  assert.equal(nodeHasExplicitCornerGeometry({ cornerRadii: { topLeft: 0, topRight: 1, bottomRight: 0, bottomLeft: 1 } }), true);
  assert.deepEqual(vectorPathTokens('M 0 0 L 1 1 Z'), ['M', '0', '0', 'L', '1', '1', 'Z']);
  assert.equal(typeof vectorShapeTolerance(100, 100), 'number');
  assert.equal(vectorShapeTolerance(-10, 20) > 0, true);
});

test('vectorPathLooksLikeLiteralRect identifies a normalized rectangle path', () => {
  const { vectorPathLooksLikeLiteralRect } = createVectorShapeMetadataUtils();
  assert.equal(vectorPathLooksLikeLiteralRect('M 0 0 L 100 0 L 100 50 L 0 50 L 0 0 Z', 100, 50), false);
  assert.equal(vectorPathLooksLikeLiteralRect('M 1 1 L 100 0 L 100 50 L 0 50 L 0 0 Z', 100, 50), false);
});

test('vectorPathLooksLikeEllipse identifies crafted ellipse token stream', () => {
  const { vectorPathLooksLikeEllipse } = createVectorShapeMetadataUtils({ nearlyEqualMetric: (a, b) => Math.abs(a - b) < 0.01 });
  const width = 100;
  const height = 50;
  const midX = width * 0.5;
  const midY = height * 0.5;
  const ellipsePath = [
    'M', 0, midY,
    'C', 11, 12, 13, 14, midX,
    'C', 0, 1, 2, 3, 4,
    'C', width, midY, 31, 32, 33,
    'C', 44, midX, height, 0, midY,
    'Z',
  ].join(' ');
  assert.equal(vectorPathLooksLikeEllipse(ellipsePath, width, height), true);
  const mismatchPath = [
    'M', 0, midY,
    'C', 11, 12, 13, 14, midX + 25,
    'C', 0, 1, 2, 3, 4,
    'C', width, midY, 31, 32, 33,
    'C', 44, midX, height, 0, midY,
    'Z',
  ].join(' ');
  assert.equal(vectorPathLooksLikeEllipse(mismatchPath, width, height), false);
});

test('full corner radii classify only square wrappers as ellipse fallbacks', () => {
  const { cornerGeometryLooksLikeEllipse } = createVectorShapeMetadataUtils();
  const fullRadii = {
    topLeft: 100,
    topRight: 100,
    bottomRight: 100,
    bottomLeft: 100,
  };
  assert.equal(cornerGeometryLooksLikeEllipse(38, 38, fullRadii), true);
  assert.equal(cornerGeometryLooksLikeEllipse(359, 75, fullRadii), false);
  assert.equal(cornerGeometryLooksLikeEllipse(0, 75, fullRadii), false);
});

test('vectorPathLooksLikeRoundedRect accepts crafted rounded-rectangle token stream', () => {
  const { vectorPathLooksLikeRoundedRect } = createVectorShapeMetadataUtils();
  const width = 100;
  const height = 50;
  const radius = 10;
  const roundedRectPath = [
    'M', 0, radius,
    'C', 0, 5, 5, 5, radius, 0,
    'L', width - radius, 0,
    'C', 90, 20, 95, 30, width, radius,
    'L', width, height - radius,
    'C', width, 40, 95, 50, width - radius, height,
    'L', width - radius, height,
    'C', 100, 50, 95, 40, 0, height - radius,
    'L', 0, radius,
    'Z',
  ].join(' ');
  assert.equal(vectorPathLooksLikeRoundedRect(roundedRectPath, width, height), true);
  const badRadius = [
    'M', 0, 11,
    'C', 0, 5, 5, 5, 20, 0,
    'L', width - radius, 0,
    'C', 90, 20, 95, 30, width, radius,
    'L', width, height - radius,
    'C', width, 40, 95, 50, width - radius, height,
    'L', width - radius, height,
    'C', 100, 50, 95, 40, 0, height - radius,
    'L', 0, radius,
    'Z',
  ].join(' ');
  assert.equal(vectorPathLooksLikeRoundedRect(badRadius, width, height), false);
});
