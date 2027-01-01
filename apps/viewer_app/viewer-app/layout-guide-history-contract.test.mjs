import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('committed layout guide edits delegate one delta-history mutation and persist it', () => {
  const source = sourceBetween(
    'function updateLayoutGuides(mutator)',
    'function clearPaintMutationRefresh()',
  );

  assert.match(source, /nextImmediatePointerInteractionId\(\s*'inspector-layout-guide-discrete'/);
  assert.match(
    source,
    /updateLayoutGuidesFast\(mutator, \{[\s\S]*historyLabel: 'layout guides'[\s\S]*interactionId,[\s\S]*phase: 'commit'/,
  );
  assert.match(source, /persistLocalScene\(\)/);
  assert.doesNotMatch(source, /pushDocumentNodeChangesHistorySnapshot/);
  assert.doesNotMatch(source, /updateSelectedNode/);
  assert.doesNotMatch(source, /pushLocalHistorySnapshot/);
});

test('interactive layout guide edits keep the same delta-history owner', () => {
  const source = sourceBetween(
    'function updateLayoutGuidesFast(mutator, options = {})',
    'function updateLayoutGuide(index, mutator)',
  );

  assert.match(source, /pushDocumentNodeChangesHistorySnapshot/);
  assert.match(source, /nodeId: node\.id,\s+before: node,\s+after: draft/);
  assert.doesNotMatch(source, /pushLocalHistorySnapshot/);
  assert.match(source, /syncSelectedNodeFast/);
  assert.match(source, /kind: 'layout-guides'/);
  assert.match(source, /interactionId: options\.interactionId/);
  assert.match(source, /phase: options\.phase/);
  assert.doesNotMatch(source, /syncNodeRecord/);
  assert.doesNotMatch(source, /requestAnimationFrame|scheduleLayoutGuideChromeRefresh/);
});

test('ruler guide add, move, and removal each capture undoable history before mutation', () => {
  const source = sourceBetween(
    'function commitRulerGuideDrag(event)',
    'function startViewportPan(event)',
  );

  assert.match(source, /pushLocalHistorySnapshot\(committedGuide \? 'move ruler guide' : 'remove ruler guide'\)/);
  assert.match(source, /pushLocalHistorySnapshot\('add ruler guide'\)/);
  assert.match(source, /state\.rulerGuides = committedGuide/);
  assert.match(source, /persistLocalScene\(\)/);
});

test('ruler guide Escape and pointer cancellation share a non-mutating cleanup path', () => {
  const cancelSource = sourceBetween(
    'function cancelRulerGuideDrag(event = null)',
    'function commitRulerGuideDrag(event)',
  );
  const primaryCancelSource = sourceBetween(
    'function cancelPrimaryPointerAction(event = null)',
    'function completePointerAction(event)',
  );
  const pointerCompletionSource = sourceBetween(
    'function completePointerAction(event)',
    "document.addEventListener('pointerup', completePointerAction)",
  );
  const selectionClearSource = sourceBetween(
    "case 'selection.clear':",
    "case 'selection.delete':",
  );

  assert.match(cancelSource, /state\.rulerGuideDrag = null/);
  assert.match(cancelSource, /state\.hoveredRulerGuideId = null/);
  assert.match(cancelSource, /releasePointerCaptureSafe\(el\.sceneStageContent, drag\.pointerId\)/);
  assert.match(cancelSource, /drawSceneChromeLayer\(\)/);
  assert.match(cancelSource, /renderCanvas\(false\)/);
  assert.doesNotMatch(cancelSource, /pushLocalHistorySnapshot|persistLocalScene|state\.rulerGuides\s*=/);
  assert.match(primaryCancelSource, /cancelRulerGuideDrag\(event\)/);
  assert.match(
    pointerCompletionSource,
    /event\?\.type === 'pointercancel' && cancelPrimaryPointerAction\(event\)/,
  );
  assert.match(selectionClearSource, /cancelPrimaryPointerAction\(\)/);
});

test('delta-history restore persists the restored node state', () => {
  const source = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );

  assert.match(source, /syncNodeBranchRecordsFast\(nextEntries/);
  assert.match(source, /if \(options\.persist !== false\) \{\s+persistLocalScene\(\)/);
});
