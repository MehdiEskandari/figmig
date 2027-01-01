import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixtureManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function boundsUnion(nodes) {
  const left = Math.min(...nodes.map((node) => node.x));
  const top = Math.min(...nodes.map((node) => node.y));
  const right = Math.max(...nodes.map((node) => node.x + node.width));
  const bottom = Math.max(...nodes.map((node) => node.y + node.height));
  return {
    x: left,
    y: top,
    width: Number((right - left).toFixed(2)),
    height: Number((bottom - top).toFixed(2)),
  };
}

test('iOS Notch vector point edits change the fitted iPhone Group bounds', () => {
  const records = new Map(fixtureManifest.nodes.map((node) => [node.id, node]));
  const group = records.get('126:6458');
  const body = records.get('126:6459');
  const sideButton = records.get('126:6460');
  const notch = records.get('126:6461');

  assert.deepEqual(
    [group?.name, group?.type, group?.parentId, group?.x, group?.y, group?.width, group?.height],
    ['iPhone', 'GROUP', '126:6457', 15652, 619, 18.76, 30.48],
  );
  assert.deepEqual(
    [notch?.name, notch?.type, notch?.parentId, notch?.x, notch?.y, notch?.width, notch?.height],
    ['Notch', 'VECTOR', '126:6458', 15654, 619, 11.43, 2.29],
  );
  assert.equal(notch.vectorPaths?.length, 1);
  assert.deepEqual(boundsUnion([body, sideButton, notch]), {
    x: 15652,
    y: 619,
    width: 18.76,
    height: 30.48,
  });

  const movedNotch = { ...notch, x: 15640, width: 25 };
  assert.deepEqual(boundsUnion([body, sideButton, movedNotch]), {
    x: 15640,
    y: 619,
    width: 30.76,
    height: 30.48,
  });
});

test('vector point commit, drag preview, and drag cancel refit Group ancestors atomically', () => {
  const commit = sourceBetween(
    'function commitDocumentVectorPointMutation(label, mutator, options = {})',
    'function insertDocumentVectorPoint(segmentIndex, event)',
  );
  const drag = sourceBetween(
    'function updateDocumentVectorPointDrag(event)',
    'function cancelDocumentVectorPointDrag(event = null)',
  );
  const cancel = sourceBetween(
    'function cancelDocumentVectorPointDrag(event = null)',
    'function finishDocumentVectorPointDrag(event)',
  );
  const history = sourceBetween(
    'function createDocumentVectorPointHistorySnapshot(label = \'\', options = {})',
    'function createLocalObjectsHistorySnapshot(label = \'\')',
  );

  assert.match(commit, /syncSelectedNodeFast\(\(\) => draft,\s*\{[\s\S]*?fitGroupAncestors:\s*true/);
  assert.match(drag, /source:\s*'canvas-vector-point'[\s\S]*?fitGroupAncestors:\s*true/);
  assert.match(cancel, /source:\s*'canvas-vector-point-cancel'[\s\S]*?fitGroupAncestors:\s*true/);
  assert.match(history, /const snapshot = createLocalHistorySnapshot\(label, \{ historyDomain: 'vector-point' \}\)/);
  assert.match(history, /snapshot\.kind = 'document-vector-point'/);
});
