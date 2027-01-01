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

test('the iOS-derived local topology mirror retains a real curved closed vector and parent context', () => {
  assert.ok(decodedFixture, 'expected decoded vector 4917:8509');
  assert.deepEqual(
    [
      decodedFixture.type,
      decodedFixture.pageId,
      decodedFixture.parentId,
      decodedFixture.width,
      decodedFixture.height,
      decodedFixture.vectorPaths?.[0]?.svgPath,
    ],
    [
      'VECTOR',
      '4917:8493',
      '4917:8508',
      25,
      13,
      'M 0 2.67 C 0 1.19 1.19 0 2.67 0 L 22.33 0 C 23.81 0 25 1.19 25 2.67 L 25 10.33 C 25 11.81 23.81 13 22.33 13 L 2.67 13 C 1.19 13 0 11.81 0 10.33 L 0 2.67 Z',
    ],
  );
});

test('local Bend and Cut reject effectively locked paths without entering mutation/history owners', () => {
  const bendStart = sourceBetween(
    'function startVectorBend(event)',
    'function updateVectorBend(event)',
  );
  const cut = sourceBetween(
    'function cutVectorSegment(event)',
    'function draftRectWithModifiers(',
  );
  const bendLocalEligibility = bendStart.slice(bendStart.indexOf('const object = localVectorEditObjectForEvent(event)'));
  const cutLocalEligibility = cut.slice(cut.indexOf('const object = localVectorEditObjectForEvent(event)'));

  assert.match(bendLocalEligibility, /localObjectEffectivelyLocked\(object\)/);
  assert.ok(
    bendLocalEligibility.indexOf('localObjectEffectivelyLocked(object)')
      < bendLocalEligibility.indexOf('state.vectorBendDrag = {'),
  );
  assert.match(cutLocalEligibility, /localObjectEffectivelyLocked\(object\)/);
  assert.ok(
    cutLocalEligibility.indexOf('localObjectEffectivelyLocked(object)')
      < cutLocalEligibility.indexOf('const split = splitVectorSegmentAt('),
  );
});

test('local Bend restores history and skips persistence when released at original geometry', () => {
  const finish = sourceBetween(
    'function finishVectorBend(event = null)',
    'function cancelVectorBend(event = null)',
  );
  const localFinish = finish.slice(finish.lastIndexOf('if (!drag.active)'));

  assert.match(localFinish, /const changed =/);
  assert.match(localFinish, /documentRecordsEquivalent\(currentObject, drag\.snapshot\)/);
  assert.match(localFinish, /if \(!changed\) \{[\s\S]*restoreLocalHistoryCursor\(drag\.historyCursor\)/);
  assert.ok(
    localFinish.indexOf('if (!changed) {')
      < localFinish.indexOf('persistLocalScene()'),
  );
  assert.match(localFinish, /phase: 'commit'/);
});
