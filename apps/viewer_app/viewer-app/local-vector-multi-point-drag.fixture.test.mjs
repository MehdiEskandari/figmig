import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end).trim();
}

const movePenPointSource = sourceBetween(
  'function movePenPoint(item, pointIndex, worldX, worldY)',
  'function localResizeHandlesMarkup(item)',
);
const movePenPoint = new Function(
  'roundMetric',
  `return (${movePenPointSource});`,
)((value) => Math.round(Number(value) * 100) / 100);

function localVectorFixture() {
  return {
    id: 'local-vector-point:4917:8509',
    pageId: '4917:8493',
    kind: 'pen',
    closed: true,
    points: [
      {
        x: -1254,
        y: 994,
        mirrorMode: 'ANGLE_AND_LENGTH',
        controlIn: { x: -1258, y: 994 },
        controlOut: { x: -1250, y: 994 },
      },
      {
        x: -1229,
        y: 994,
        mirrorMode: 'NONE',
        controlIn: { x: -1233, y: 990 },
        controlOut: { x: -1225, y: 998 },
      },
      { x: -1229, y: 1007 },
      { x: -1254, y: 1007 },
    ],
  };
}

test('dragging one selected local anchor translates every selected anchor and its Bézier handles', () => {
  const original = localVectorFixture();
  const moved = movePenPoint(original, 0, -1246, 1001, [0, 1]);

  assert.deepEqual(moved.points[0], {
    x: -1246,
    y: 1001,
    mirrorMode: 'ANGLE_AND_LENGTH',
    controlIn: { x: -1250, y: 1001 },
    controlOut: { x: -1242, y: 1001 },
  });
  assert.deepEqual(moved.points[1], {
    x: -1221,
    y: 1001,
    mirrorMode: 'NONE',
    controlIn: { x: -1225, y: 997 },
    controlOut: { x: -1217, y: 1005 },
  });
  assert.deepEqual(moved.points[2], original.points[2]);
  assert.deepEqual(moved.points[3], original.points[3]);
  assert.deepEqual(original, localVectorFixture(), 'the gesture helper must not mutate its start snapshot');
});

test('single-anchor drag preserves mirrored and broken-handle modes while moving handle geometry with the anchor', () => {
  const original = localVectorFixture();
  const mirrored = movePenPoint(original, 0, -1255.25, 992.5, [0]);
  const broken = movePenPoint(original, 1, -1227.5, 995.25, [1]);

  assert.equal(mirrored.points[0].mirrorMode, 'ANGLE_AND_LENGTH');
  assert.deepEqual(mirrored.points[0].controlIn, { x: -1259.25, y: 992.5 });
  assert.deepEqual(mirrored.points[0].controlOut, { x: -1251.25, y: 992.5 });
  assert.equal(broken.points[1].mirrorMode, 'NONE');
  assert.deepEqual(broken.points[1].controlIn, { x: -1231.5, y: 991.25 });
  assert.deepEqual(broken.points[1].controlOut, { x: -1223.5, y: 999.25 });
});

test('local point drag snapshots the selected anchor set and uses it for the update', () => {
  const start = sourceBetween(
    'function startLocalPointDrag(objectId, pointIndex, event)',
    'function cancelLocalPointDrag(event = null)',
  );
  const update = sourceBetween(
    'function updateLocalPointDrag(event)',
    'function finishLocalPointDrag(event)',
  );

  assert.match(start, /pointIndices: state\.selectedVectorPointIndices\.slice\(\)/);
  assert.match(update, /dragState\.pointIndices/);
  assert.match(update, /syncLocalObjectBranchRecordsFast\(/);
  assert.doesNotMatch(update, /renderCanvas\(|requestAnimationFrame/);
});
