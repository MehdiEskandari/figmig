import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { snapAlignmentMatchesFinalGeometry } from './canvas-snapping-utils.js';

const manifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/333ff5678878/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

const page = manifest.pages.find((entry) => entry.id === '4917:8493');
const fixtureById = new Map(
  manifest.nodes
    .filter((node) => ['4917:8508', '4917:8509'].includes(node.id))
    .map((node) => [node.id, node]),
);

test('decoded iOS Battery vector locks a nested resize and guide candidate fixture', () => {
  const parent = fixtureById.get('4917:8508');
  const vector = fixtureById.get('4917:8509');

  assert.deepEqual(
    {
      page: page?.name,
      pageBounds: page?.bounds,
      parent: [parent?.x, parent?.y, parent?.width, parent?.height],
      vector: [vector?.x, vector?.y, vector?.width, vector?.height],
      parentId: vector?.parentId,
    },
    {
      page: '📱 iOS Components',
      pageBounds: { x: -1596, y: -644, w: 3285, h: 2347.5 },
      parent: [-1254, 994, 26.98, 13],
      vector: [-1254, 994, 25, 13],
      parentId: '4917:8508',
    },
  );
});

test('a clamped iOS west resize cannot paint its merely-near parent edge as aligned', () => {
  const parent = fixtureById.get('4917:8508');
  const vector = fixtureById.get('4917:8509');
  const vectorRight = vector.x + vector.width;
  const clampedWest = vectorRight - 1;
  const parentRight = parent.x + parent.width;
  const residual = Math.round((parentRight - clampedWest) * 100) / 100;

  assert.equal(clampedWest, -1230);
  assert.equal(parentRight, -1227.02);
  assert.equal(residual, 2.98);
  assert.equal(snapAlignmentMatchesFinalGeometry({ delta: residual }), false);
  assert.equal(snapAlignmentMatchesFinalGeometry({ delta: 0 }), true);
});

test('document candidates are visible unlocked nodes, never invisible page-content bounds', () => {
  const candidateSource = sourceBetween(
    'function collectDocumentSnapCandidates',
    'function snapOriginRectForDocumentRootIds',
  );
  const eligibilitySource = sourceBetween(
    'function documentNodeSelectableForMove',
    'function moveToolDirectSelectionRequested',
  );

  assert.doesNotMatch(candidateSource, /storedPageBounds\(page\)/);
  assert.doesNotMatch(candidateSource, /kind:\s*['"]page['"]/);
  assert.match(candidateSource, /nodeIsDescendantOfAny\(nodeId, excludeSet\)/);
  assert.match(candidateSource, /documentNodeSelectableForMove\(node, page\)/);
  assert.match(candidateSource, /snapCandidateForNode\(parent, 'parent'\)/);
  assert.match(eligibilitySource, /nodeEffectivelyVisible\(node\) && !nodeEffectivelyLocked\(node\)/);
});

test('resize paints only exact final alignments and clears guides on both terminal paths', () => {
  const resizeSnapSource = sourceBetween(
    'function resizePointWithSnap',
    'function documentNodeSelectableForMove',
  );
  const cancelSource = sourceBetween('function cancelNodeResize', 'function updateNodeResize');
  const finishSource = sourceBetween('function finishNodeResize', 'function rotatedNodeRecord');

  assert.match(
    resizeSnapSource,
    /snapAlignmentMatchesFinalGeometry\(finalSnapX\)/,
  );
  assert.match(
    resizeSnapSource,
    /snapAlignmentMatchesFinalGeometry\(finalSnapY\)/,
  );
  assert.match(resizeSnapSource, /setAndSyncSmartGuides\(guides\)/);
  assert.match(cancelSource, /state\.nodeResize = null;\s+clearAndSyncSmartGuides\(\)/);
  assert.match(finishSource, /state\.nodeResize = null;\s+clearAndSyncSmartGuides\(\)/);
});

test('drag preview and commit share one snapped delta and clear guides on cancel or commit', () => {
  const updateSource = sourceBetween('function updateNodeDrag', 'function finishNodeDrag');
  const cancelSource = sourceBetween('function cancelNodeDrag', 'function updateNodeDrag');
  const finishSource = sourceBetween('function finishNodeDrag', 'function constrainedLineEndpoint');

  assert.match(updateSource, /const dx = snappedDelta\.dx;\s+const dy = snappedDelta\.dy/);
  assert.match(updateSource, /setAndSyncSmartGuides\(snappedDelta\.guides \|\| \[\]\)/);
  assert.match(updateSource, /state\.documentNodePreview\.dx = roundMetric\(dx\)/);
  assert.match(updateSource, /updateInspectorGeometryPreviewForNode\(\{/);
  assert.match(cancelSource, /state\.nodeDrag = null;[\s\S]*clearAndSyncSmartGuides\(\)/);
  assert.match(finishSource, /const finalDx = Number\(state\.documentNodePreview\?\.dx\) \|\| 0/);
  assert.match(finishSource, /state\.nodeDrag = null;\s+clearAndSyncSmartGuides\(\)/);
  assert.match(
    finishSource,
    /const branchEntries = moveNodeBranchSnapshotsWithGroupFits\(\s*dragState\.dragRootIds \|\| \[\],\s*branchSnapshots,\s*finalDx,\s*finalDy,/,
  );
  assert.match(finishSource, /syncNodeBranchRecordsFast\(\s*branchEntries,/);
  assert.match(finishSource, /if \(!fastCommit\) \{\s*syncNodeBranchRecords\(branchEntries,/);
});

test('rotation and page switching cannot carry a previous guide into a new state', () => {
  const rotateStart = sourceBetween('function startNodeRotate', 'function cancelNodeRotate');
  const rotateUpdate = sourceBetween('function updateNodeRotate', 'function finishNodeRotate');
  const pageSwitch = sourceBetween('function switchToPage', 'function createPageCommand');

  assert.match(rotateStart, /clearAndSyncSmartGuides\(\)/);
  assert.doesNotMatch(rotateUpdate, /setAndSyncSmartGuides\(/);
  assert.ok(
    pageSwitch.indexOf('clearAndSyncSmartGuides();') < pageSwitch.indexOf('state.pageId = page.id;'),
    'page switch must remove the current-page guide before changing page coordinates',
  );
});
