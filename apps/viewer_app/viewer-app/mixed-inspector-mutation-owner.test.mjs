import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('mixed inspector mutations commit imported and local owners as one batch', () => {
  const commit = sourceBetween(
    'function commitInspectorSelectionMutation(',
    'function inspectorMultiSelectionBounds(',
  );

  assert.match(commit, /for \(const entry of entries\)/);
  assert.match(commit, /localObjectFromInspectorDraft\(currentObject, draftNode\)/);
  assert.match(commit, /documentRecords\.set\(currentNode\.id, draftNode\)/);
  assert.equal((commit.match(/pushLocalHistorySnapshot\(/g) || []).length, 3);
  assert.match(commit, /withRealtimeNodeMirrorSuppressed\(\(\) => \{/);
  assert.match(commit, /withLocalHistorySuppressed\(\(\) => \{/);
  assert.match(commit, /documentRecords\.forEach\(\(record, nodeId\) => syncNodeRecord\(nodeId, record\)\)/);
  assert.equal((commit.match(/replaceLocalObjectsState\(/g) || []).length, 1);
  assert.equal((commit.match(/mirrorNodeMutationBatchToRealtime\(/g) || []).length, 1);
  assert.match(commit, /clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\)/);
  assert.equal((commit.match(/persistLocalScene\(\)/g) || []).length, 2, 'metadata-only branch persists before returning without rebuilding the canvas');
  assert.equal((commit.match(/renderCanvas\(/g) || []).length, 1);
  assert.match(commit, /skipInspector: true/);
});

test('the shared inspector dispatcher preserves single selection and routes multi selection first', () => {
  const dispatcher = sourceBetween(
    'function commitSelectedNodeMutation(',
    'function layoutGuideEntriesForNodeWithWorldRect(',
  );
  const multiIndex = dispatcher.indexOf('if (inspectorSelection.isMulti)');
  const localIndex = dispatcher.indexOf('if (state.activeLocalObjectId)');

  assert.notEqual(multiIndex, -1);
  assert.notEqual(localIndex, -1);
  assert.ok(multiIndex < localIndex, 'multi ownership must be resolved before the primary local shortcut');
  assert.match(dispatcher, /commitInspectorSelectionMutation\(\s*inspectorSelection,\s*mutation,/);
  assert.match(dispatcher, /const selected = selectedNode\(\)/);
});

test('mixed paint edits preserve each existing paint and materialize missing indexed rows atomically', () => {
  const updatePaint = sourceBetween(
    'function updatePaintCollection(',
    'function updateImageAdjustmentPreviewPaint(',
  );
  const multiIndex = updatePaint.indexOf('if (inspectorSelection.isMulti)');
  const primaryPreviewIndex = updatePaint.indexOf("const strokeMutationNode =");

  assert.ok(multiIndex >= 0 && multiIndex < primaryPreviewIndex);
  assert.match(updatePaint, /buildMixedInspectorSelectionAggregate\(inspectorSelection\.entries\)/);
  assert.match(updatePaint, /const carrierPaints = Array\.isArray\(aggregate\?\.\[paintCollection\]\)/);
  assert.match(updatePaint, /while \(paints\.length <= index\)/);
  assert.match(updatePaint, /paints\.push\(clonePaint\(template\)\)/);
  assert.match(updatePaint, /const currentPaint = paints\[index\]/);
  assert.match(updatePaint, /paints\[index\] = clonePaint\(currentPaint\s*\? \(mutator\(clonePaint\(currentPaint\)\) \|\| currentPaint\)\s*: nextCarrierPaint\)/);
  assert.match(updatePaint, /previewRealtime: false/);
  assert.match(updatePaint, /commitSelectedNodeMutation/);
});
