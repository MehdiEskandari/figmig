import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('realtime page records cannot overwrite hierarchy derived from live node indexes', () => {
  const clonePage = sourceBetween('function clonePageForRealtime(page, sortIndex)', 'function mirrorPageMutationToRealtime');
  const applyPage = sourceBetween('function applyRealtimePageEntry(pageId, value)', 'function sortPagesBySortIndex()');

  assert.match(clonePage, /delete clone\.nodeCount/);
  assert.match(clonePage, /delete clone\.topLevelIds/);
  assert.match(applyPage, /const derivedTopLevelIds = childrenById\.has\(pageId\)/);
  assert.match(applyPage, /const derivedNodeCount = pageNodeIds\.has\(pageId\)/);
  assert.match(applyPage, /topLevelIds: derivedTopLevelIds/);
  assert.doesNotMatch(applyPage, /topLevelIds: Array\.isArray\(clone\.topLevelIds\)/);
});
