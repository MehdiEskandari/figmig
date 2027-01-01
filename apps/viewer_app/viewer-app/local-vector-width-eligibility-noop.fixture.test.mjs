import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/333ff5678878/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const decodedFixture = manifest.nodes.find((node) => node.id === '4917:8509');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('the variable-width audit remains locked to the iOS-derived local vector mirror', () => {
  assert.ok(decodedFixture, 'expected decoded vector 4917:8509');
  assert.deepEqual(
    [
      decodedFixture.type,
      decodedFixture.pageId,
      decodedFixture.parentId,
      decodedFixture.width,
      decodedFixture.height,
      decodedFixture.strokeWeight,
    ],
    ['VECTOR', '4917:8493', '4917:8508', 25, 13, 1],
  );
});

test('effectively locked local paths cannot enter or serve the variable-width interaction owner', () => {
  const activeTarget = sourceBetween(
    'function activeLocalVariableWidthObject()',
    'function activeDocumentVariableWidthTarget()',
  );
  const selectedTarget = sourceBetween(
    'function selectedStrokeWidthProfileEditTargetId()',
    'function enterStrokeWidthProfileEditMode()',
  );

  assert.match(activeTarget, /!localObjectEffectivelyLocked\(object\)/);
  assert.match(selectedTarget, /localObjectEffectivelyLocked\(localTarget\.object\)/);
  assert.ok(
    selectedTarget.indexOf('localObjectEffectivelyLocked(localTarget.object)')
      < selectedTarget.indexOf('`local:${localTarget.object.id}`'),
  );
});

test('active local width drag restores history and skips persistence at original geometry', () => {
  const finish = sourceBetween(
    'function finishVectorWidthDrag(event = null)',
    'function cancelVectorWidthDrag(event = null)',
  );
  const localFinish = finish.slice(finish.lastIndexOf('const currentObject = localObjectForId(drag.objectId)'));

  assert.match(localFinish, /const changed =/);
  assert.match(localFinish, /documentRecordsEquivalent\(currentObject, drag\.snapshot\)/);
  assert.match(localFinish, /if \(!changed\) \{[\s\S]*restoreLocalHistoryCursor\(drag\.historyCursor\)/);
  assert.ok(
    localFinish.indexOf('if (!changed) {')
      < localFinish.indexOf('persistLocalScene()'),
  );
  assert.match(localFinish, /phase: 'commit'/);
  assert.match(localFinish, /localScenePaintPreviewIds = new Set\(\)/);
});
