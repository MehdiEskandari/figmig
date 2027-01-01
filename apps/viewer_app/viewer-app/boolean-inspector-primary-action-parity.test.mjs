import { headerHarness } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(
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

test('an existing Subtract group retains Union as its primary action and preserves the active operation', async t => {
  const calls = [];
  const h = headerHarness({
    node: { id: 'group', booleanOperation: 'SUBTRACT' },
    ports: {
      primitiveFamily: () => 'boolean', isBoolean: () => true, booleanValue: n => n.booleanOperation,
      booleanLabel: () => 'Subtract', childCount: () => 2, booleanInitiallyOpen: () => true,
      booleanBodyId: () => 'operations', booleanOptions: () => [{ label: 'Subtract', value: 'SUBTRACT' }],
    },
    commands: { booleanOperation: (node, operation, set) => calls.push([node.id, operation, set]) },
  });
  t.after(h.disconnect);
  const html = h.markup();
  assert.match(html, /title="Union" aria-label="Union"[^>]*data-design-action="apply-boolean-operation"[^>]*data-design-value="UNION"><svg/);
  assert.match(html, /aria-pressed="true"[^>]*data-design-action="set-boolean-operation"[^>]*data-design-value="SUBTRACT"/);
  assert.equal(await h.state().run({ kind: 'boolean', operation: 'UNION' }, h.state().version), true);
  assert.deepEqual(calls, [['group', 'UNION', false]]);
});

test('the Boolean primary action reuses the history-backed canvas mutation path', () => {
  const clickSource = sourceBetween(
    'const booleanAction = event.target.closest',
    'const vectorEditAction = event.target.closest',
  );
  const setterSource = sourceBetween(
    'function setBooleanOperation(nodeId, mode)',
    'function setBooleanOperationSelection(nodeIds, mode)',
  );
  const mutationSource = sourceBetween(
    'function updateNodeById(nodeId, mutator, options = {})',
    'function updateSelectedNode(mutator, options = {})',
  );
  const recordSyncSource = sourceBetween(
    'function applyMixedAutoLayoutEntries(nextEntries, options = {})',
    'function syncSelectedNodeFast(mutator, options = {})',
  );
  const renderSource = sourceBetween(
    'function refreshAfterNodeMutation(options = {})',
    'function updateNodeById(nodeId, mutator, options = {})',
  );

  assert.match(
    clickSource,
    /const mode = booleanAction\.dataset\.designValue \|\| 'UNION';[\s\S]*setBooleanOperation\(selected\?\.id \|\| '', mode\)/,
  );
  assert.match(setterSource, /historyLabel: 'change boolean operation'/);
  assert.match(setterSource, /preserveSceneDocumentRaster: true/);
  assert.match(setterSource, /preservePendingSceneDocumentRaster: true/);
  assert.match(mutationSource, /pushLocalHistorySnapshot\(options\.historyLabel \|\| 'node'/);
  assert.match(mutationSource, /applyMixedAutoLayoutEntries\(nextEntries, metadata \? \{[\s\S]*?commitInspectorCapturedHistory\(capturedHistory\)/);
  assert.match(recordSyncSource, /mirrorNodeMutationBatchToRealtime\(documentEntries, previousNodesById\)/);
  assert.match(
    renderSource,
    /resetSceneDocumentRasterImage\(\{[\s\S]*preserveCurrentImage: preserveRaster/,
  );
  assert.match(
    renderSource,
    /renderCanvas\(false, \{[\s\S]*preserveCurrentCanvasOnPendingRaster:/,
  );
});
