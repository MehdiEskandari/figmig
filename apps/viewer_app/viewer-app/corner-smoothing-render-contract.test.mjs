import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { decodedCornerRadiiValues, smoothedRectPathData, smoothedRectPathSegmentCount } from './corner-smoothing-geometry.js';
import { createSceneDocumentTransformUtils } from './scene-document-transform-utils.js';
import { createVectorShapeMetadataUtils } from './vector-shape-utils.js';
import { createInstalledAppearanceHarness, installedRegistration } from './inspector-appearance-native-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const geometrySource = await readFile(new URL('./scene-document-geometry-utils.js', import.meta.url), 'utf8');

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return source.slice(start, end);
}

// Exercise the production path writer together with its bounds consumer. A
// correct radius value alone missed a resized rectangle painting at 920/343
// times its intended size because the old path coordinate space survived.
function generatedRectangleHarness() {
  let transforms;
  const roundMetric = (value) => Math.round(value * 100) / 100;
  const geometry = new Function(
    'utils', 'roundMetric', 'figmaCornerRadiiValues', 'smoothedRectPathData',
    'smoothedRectPathSegmentCount', 'svgPathsApproxBounds',
    [
      sourceBetween(viewerSource, 'const roundedRectPathNodeTypes =', 'function updateDocumentNodeCornerRadius('),
      sourceBetween(viewerSource, 'function nativeVectorPathRecord(', 'function nativeLineStrokeVectorPaths('),
      sourceBetween(viewerSource, 'function clampCornerRadiusMetric(', 'function sceneDocumentShapeMarkupForNodeAt('),
      sourceBetween(viewerSource, 'function authoredVectorPathMatchesCurrentBox(', 'function clipRectFromNode('),
      'return { generate: nodeWithGeneratedRoundedRectPath, normalizedCornerRadiiForSize };',
    ].join('\n'),
  )(
    { clamp: (value, min, max) => Math.max(min, Math.min(value, max)) },
    roundMetric, decodedCornerRadiiValues, smoothedRectPathData, smoothedRectPathSegmentCount,
    (paths) => transforms.svgPathsApproxBounds(paths),
  );
  const vectors = createVectorShapeMetadataUtils();
  transforms = createSceneDocumentTransformUtils({
    hasVectorData: vectors.hasVectorData,
    nodeHasVisibleFill: (node) => Boolean(node.fills?.length),
    vectorPathTokens: vectors.vectorPathTokens,
    vectorPathBoundsCache: new Map(),
    roundMetric,
    normalizedCornerRadiiForSize: geometry.normalizedCornerRadiiForSize,
    escapeHtml: String,
  });
  return { ...geometry, bounds: transforms.svgPathsApproxBounds };
}

function resizedRectangle(overrides = {}) {
  return {
    id: 'resized-native-rectangle', type: 'RECTANGLE', nativeToolKind: 'rectangle',
    x: 249, y: 176, width: 920, height: 288,
    localWidth: 343, localHeight: 210, vectorViewWidth: 343, vectorViewHeight: 210,
    cornerRadius: 50.12,
    vectorPaths: [{ svgPath: 'M 0 0 L 343 0 L 343 210 L 0 210 Z', windingRule: 'NONZERO' }],
    ...overrides,
  };
}

test('regenerated radius paths occupy the resized box through serialization and subsequent edits', () => {
  const { generate, bounds } = generatedRectangleHarness();
  const source = resizedRectangle();
  for (const edit of [
    {}, { cornerRadius: 0 },
    { cornerRadii: { topLeft: 20, topRight: 60, bottomRight: 10, bottomLeft: 0 } },
    { cornerSmoothing: 0.6 },
    { width: 720.25, height: 240.75, cornerSmoothing: 0.6 },
  ]) {
    const record = JSON.parse(JSON.stringify(generate({ ...source, ...edit })));
    const pathBounds = bounds(record.vectorPaths);
    assert.equal(pathBounds.x, 0);
    assert.equal(pathBounds.y, 0);
    assert.equal(pathBounds.width * record.width / record.vectorViewWidth, record.width);
    assert.equal(pathBounds.height * record.height / record.vectorViewHeight, record.height);
    assert.equal(record.localWidth, source.localWidth, 'path replacement must not change decoded transform dimensions');
    assert.equal(record.localHeight, source.localHeight);
    const editedAgain = generate({ ...record, cornerRadius: 12, cornerRadii: undefined });
    assert.equal(bounds(editedAgain.vectorPaths).width * editedAgain.width / editedAgain.vectorViewWidth, editedAgain.width);
  }
  assert.equal(source.vectorViewWidth, 343, 'the history baseline is immutable');
  assert.match(source.vectorPaths[0].svgPath, /343 210/);
});

test('unmodified custom and instance-derived paths keep their original coordinate space', () => {
  const { generate } = generatedRectangleHarness();
  for (const node of [
    resizedRectangle({ type: 'VECTOR' }),
    resizedRectangle({ type: 'INSTANCE', instanceDerived: true }),
    resizedRectangle({ type: 'COMPONENT' }),
    resizedRectangle({ vectorPaths: [{ svgPath: 'M 0 0 L 20 20' }, { svgPath: 'M 40 40 L 50 50' }] }),
  ]) {
    assert.equal(generate(node), node);
    assert.equal(node.vectorViewWidth, 343);
  }
});

test('installed smoothing regenerates resized native paths and preserves complete commit/cancel history records', () => {
  const { generate, bounds } = generatedRectangleHarness();
  const h = createInstalledAppearanceHarness();
  const before = { ...h.documents.get('shape'), ...resizedRectangle({ id: 'shape' }) };
  h.documents.set('shape', before);
  h.env.inspectorAppearanceUi.readUi = () => ({ individualCornersOpen: true });
  h.env.nodeWithGeneratedRoundedRectPath = generate;
  h.env.inspectorAppearanceCommands = installedRegistration('inspectorAppearanceCommands', h.env);
  const operation = h.operation();
  const token = h.owner.begin('smoothing', 'range', operation);
  assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 60 }, operation), true);
  const expected = generate({ ...before, cornerSmoothing: 0.6 });
  assert.deepEqual(h.documents.get('shape'), expected);
  assert.equal(bounds(expected.vectorPaths).width * expected.width / expected.vectorViewWidth, expected.width);
  assert.equal(bounds(expected.vectorPaths).height * expected.height / expected.vectorViewHeight, expected.height);
  assert.equal(h.owner.finish(token, 'commit', operation), true);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, before);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, expected);
  const committedHistory = structuredClone(h.localHistory.undo);

  const nextOperation = h.operation();
  const nextToken = h.owner.begin('smoothing', 'input', nextOperation);
  assert.ok(nextToken);
  assert.equal(h.owner.preview(nextToken, { kind: 'value', value: 20 }, nextOperation), true);
  assert.notDeepEqual(h.documents.get('shape').vectorPaths, expected.vectorPaths);
  assert.equal(h.owner.finish(nextToken, 'cancel', nextOperation), true);
  assert.deepEqual(h.documents.get('shape'), expected);
  assert.deepEqual(h.localHistory.undo, committedHistory);
  assert.equal(before.vectorViewWidth, 343, 'Capture must not alter the decoded baseline');
});

test('smoothed geometry is shared by SVG image, canvas, child clip, and backdrop owners', () => {
  const imageMarkup = sourceBetween(
    viewerSource,
    'function sceneDocumentImagePaintMarkup(',
    'function sceneDocumentCanvasPaintEntry(',
  );
  const canvasShape = sourceBetween(
    viewerSource,
    'function drawSceneDocumentShapePath(',
    'function sceneDocumentCanvasFillStyle(',
  );
  const childClip = sourceBetween(
    viewerSource,
    'function childClipRectFromNode(',
    'function cloneClipRects(',
  );
  const backdropClip = sourceBetween(
    geometrySource,
    'function sceneDocumentOwnRoundedClipShape(',
    'function sceneDocumentCanvasClipShape(',
  );

  assert.match(imageMarkup, /const exactShapePath = shapeKind !== 'ellipse'/);
  assert.match(imageMarkup, /authoredVectorPathMatchesCurrentBox\(node, width, height\)/);
  assert.match(canvasShape, /\|\| roundedRectPathDataForNode\(node, 0, 0, width, height, figmaCornerRadiiValues\(node\)\)/);
  assert.match(canvasShape, /return new Path2D\(pathData\)/);
  assert.match(childClip, /roundedRectPathDataForNode\(node, 0, 0, insetWidth, insetHeight, innerRadii\)/);
  assert.match(backdropClip, /pathData: exactPath/);
  assert.match(backdropClip, /pathWindingRule:/);
});
