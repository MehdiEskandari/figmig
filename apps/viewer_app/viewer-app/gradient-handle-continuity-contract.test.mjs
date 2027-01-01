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

test('gradient handle drag publishes one synchronous inspector and canvas preview', () => {
  const update = sourceBetween(
    'function updateGradientHandleDrag(event)',
    'function finishGradientHandleDrag(event)',
  );
  assert.match(update, /updatePaintCollection\(drag\.collection, drag\.index/);
  assert.match(update, /colorPickerRealtimeOptions\(\{[\s\S]*?skipFlyoutRender:\s*true,[\s\S]*?skipCanvasRefresh:\s*true/);
  assert.match(update, /refreshGradientChromeForPicker\(\);\s*renderDesignFlyouts\(\);/);

  const paintUpdate = sourceBetween(
    'function updatePaintCollection(collection, index, mutator, options = {})',
    'function updateImageAdjustmentPreviewPaint(collection, index, field, value)',
  );
  assert.match(
    paintUpdate,
    /syncSelectedNodeFast\([\s\S]*source: options\.source \|\| 'inspector-paint-preview'[\s\S]*kind: 'appearance'/,
  );
  assert.match(paintUpdate, /syncDesignPaintRowDom\(paintCollection, index, paints\[index\]\)/);
  assert.match(paintUpdate, /renderInteractivePaintPreviewLayer\(\)/);
  assert.match(paintUpdate, /pushLocalHistorySnapshot\(options\.historyLabel \|\| 'paint'/);
  const canonicalStart = paintUpdate.indexOf(
    'const presentation = paintInspectorPresentationUpdate(paintCollection, index, options);',
  );
  const canonicalEnd = paintUpdate.indexOf(
    'if (options.skipFlyoutRender !== true)',
    canonicalStart,
  );
  assert.ok(canonicalStart >= 0 && canonicalEnd > canonicalStart);
  assert.doesNotMatch(
    paintUpdate.slice(canonicalStart, canonicalEnd).split('} else {')[0],
    /\bawait\b|requestAnimationFrame|syncNodeRecord/,
  );
});

test('gradient handle release persists before handing off to the settled raster', () => {
  const finish = sourceBetween(
    'function finishGradientHandleDrag(event)',
    'function cancelGradientHandleDrag(event = null)',
  );
  const calls = [];
  const state = { gradientHandleDrag: { pointerId: 17, collection: 'fills' } };
  const finishGradientHandleDrag = Function(
    'state',
    'el',
    'releasePointerCaptureSafe',
    'suppressNextGradientEditOutsideClick',
    'persistCommittedPaintMutation',
    'clearPaintMutationRefresh',
    'schedulePaintMutationRefresh',
    'refreshGradientChromeForPicker',
    'renderInspector',
    `return (${finish.trim()});`,
  )(
    state,
    { sceneStage: {} },
    (_stage, pointerId) => calls.push(`release:${pointerId}`),
    () => calls.push('suppress-close'),
    (collection) => calls.push(`persist:${collection}`),
    () => calls.push('clear-refresh'),
    (options) => calls.push(`schedule:${options.preserveCurrentCanvasOnPendingRaster}`),
    () => calls.push('refresh-chrome'),
    () => calls.push('render-inspector'),
  );
  assert.equal(finishGradientHandleDrag({ pointerId: 17 }), true);
  assert.equal(state.gradientHandleDrag, null);
  assert.deepEqual(calls, [
    'release:17',
    'suppress-close',
    'persist:fills',
    'clear-refresh',
    'schedule:true',
    'refresh-chrome',
    'render-inspector',
  ]);

  const sync = sourceBetween(
    'function syncNodeRecord(nodeId, nextNode)',
    'function applyMixedAutoLayoutEntries(nextEntries, options = {})',
  );
  assert.match(sync, /mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/);

  const persist = sourceBetween(
    'function persistCommittedPaintMutation(collection = \'\')',
    'function mergeLiveMutationRefreshOptions(previous = {}, next = {})',
  );
  assert.match(persist, /persistLocalScene\(\)/);
});
