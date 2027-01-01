import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const iosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS Apple Pay locks a real movable document root and local mirror', () => {
  const page = iosManifest.pages.find((entry) => entry.id === '1002:6666');
  const applePay = iosManifest.nodes.find((entry) => entry.id === '74:2920');
  assert.deepEqual(
    {
      file: iosManifest.meta.file_name,
      page: [page?.name, page?.nodeCount, page?.topLevelIds.includes(applePay?.id)],
      node: [
        applePay?.name,
        applePay?.type,
        applePay?.pageId,
        applePay?.parentId,
        applePay?.x,
        applePay?.y,
        applePay?.width,
        applePay?.height,
        applePay?.locked === true,
        applePay?.visible !== false,
      ],
    },
    {
      file: 'iOS 16 UI Kit for Figma (Community)',
      page: ['📱 Templates', 1880, true],
      node: [
        'Apple Pay',
        'FRAME',
        '1002:6666',
        '1002:6666',
        14645,
        0,
        2058,
        2856,
        false,
        true,
      ],
    },
  );

  const localMirror = {
    id: 'local-ios-apple-pay-drag',
    pageId: applePay.pageId,
    kind: 'frame',
    x: applePay.x,
    y: applePay.y,
    width: applePay.width,
    height: applePay.height,
    locked: false,
    visible: true,
  };
  assert.deepEqual(
    [localMirror.pageId, localMirror.x, localMirror.y, localMirror.width, localMirror.height],
    [applePay.pageId, applePay.x, applePay.y, applePay.width, applePay.height],
  );
});

test('document and local drags sample Shift and Option on every pointer update', () => {
  const constraint = sourceBetween(
    'function constrainMoveDeltaWithEvent(dx, dy, event)',
    'function moveNodeBranchSnapshots(',
  );
  const documentUpdate = sourceBetween(
    'function updateNodeDrag(event)',
    'function finishNodeDrag(event)',
  );
  const localUpdate = sourceBetween(
    'function updateLocalDrag(event)',
    'function localDragBranchChanged(',
  );
  const documentFinish = sourceBetween(
    'function finishNodeDrag(event)',
    'function constrainedLineEndpoint(',
  );
  const localFinish = sourceBetween(
    'function finishLocalDrag(event)',
    'function cancelCanvasMoveDragSessions()',
  );

  assert.match(constraint, /if \(!event\?\.shiftKey\)/);
  assert.match(constraint, /Math\.abs\(dx\) >= Math\.abs\(dy\)[\s\S]*\{ dx, dy: 0 \}[\s\S]*\{ dx: 0, dy \}/);
  for (const update of [documentUpdate, localUpdate]) {
    assert.match(update, /altDuplicateRequested = event\.altKey === true/);
    assert.match(update, /constrainMoveDeltaWithEvent\(/);
  }
  assert.match(
    documentUpdate,
    /!state\.nodeDrag\.altDuplicateRequested && state\.nodeDrag\.altDuplicateCreated[\s\S]*restoreAltDuplicateNodeDragToOriginal/,
  );
  assert.match(
    localUpdate,
    /!state\.localDrag\.altDuplicateRequested && state\.localDrag\.altDuplicateCreated[\s\S]*restoreAltDuplicateLocalDragToOriginal/,
  );
  assert.match(documentFinish, /altDuplicateCreated && event\?\.altKey !== true/);
  assert.match(localFinish, /altDuplicateCreated && event\?\.altKey !== true[\s\S]*updateLocalDrag\(event\)/);
});

test('Escape, pointercancel, blur, and page switch all cancel active move sessions', () => {
  const cancelOwner = sourceBetween(
    'function cancelCanvasMoveDragSessions()',
    'function localTextEditorValue()',
  );
  const pointerOwner = sourceBetween(
    'function cancelPrimaryPointerAction(event = null)',
    'function completePointerAction(event)',
  );
  const pointerCompletion = sourceBetween(
    'function completePointerAction(event)',
    "document.addEventListener('mousemove',",
  );
  const escapeOwner = sourceBetween(
    "case 'selection.clear':",
    "case 'selection.delete':",
  );
  const pageSwitch = sourceBetween(
    'function switchToPage(pageId, options = {})',
    'function createPageCommand(options = {})',
  );
  const globalBlur = sourceBetween(
    "document.addEventListener('keydown', updateViewportZoomModifier, true);",
    "document.addEventListener('keydown', handleEditorShortcutKeydown);",
  );

  assert.match(cancelOwner, /const cancelledDocumentDrag = cancelNodeDrag\(\)/);
  assert.match(cancelOwner, /const cancelledLocalDrag = cancelLocalDrag\(\)/);
  assert.match(pointerOwner, /cancelNodeDrag\(event\)[\s\S]*cancelLocalDrag\(event\)/);
  assert.match(
    pointerCompletion,
    /event\?\.type === 'pointercancel' && cancelPrimaryPointerAction\(event\)/,
  );
  assert.match(escapeOwner, /cancelPrimaryPointerAction\(\)/);
  assert.ok(
    pageSwitch.indexOf('cancelCanvasMoveDragSessions()')
      < pageSwitch.indexOf('rememberCurrentPageCameraForSwitch()'),
    'page switch must restore drag state before saving page camera and selection',
  );
  assert.ok(
    pageSwitch.indexOf('cancelCanvasMoveDragSessions()')
      < pageSwitch.indexOf('state.pageId = page.id'),
    'page identity must not change before drag rollback',
  );
  assert.match(
    globalBlur,
    /window\.addEventListener\('blur', \(\) => \{[\s\S]*?cancelCanvasMoveDragSessions\(\)/,
  );
});

test('Option-drag preview remains non-durable until a true document commit', () => {
  const finalize = sourceBetween(
    'function finalizeInsertedDocumentSelection(nextIds, options = {})',
    'function activateAltDuplicateNodeDrag(',
  );
  const activation = sourceBetween(
    'function activateAltDuplicateNodeDrag(',
    'function rollbackAltDuplicateNodeDrag(',
  );
  const rollback = sourceBetween(
    'function rollbackAltDuplicateNodeDrag(',
    'function cancelNodeDrag(',
  );
  const finish = sourceBetween(
    'function finishNodeDrag(event)',
    'function constrainedLineEndpoint(',
  );

  assert.match(finalize, /if \(options\.persist !== false\) \{\s+persistLocalScene\(\)/);
  assert.match(
    activation,
    /finalizeInsertedDocumentSelection\(nextIds, \{\s+scroll: false,\s+persist: false,\s+\}\)/,
  );
  assert.match(rollback, /restoreLocalHistorySnapshot\(snapshot, \{ persist: false \}\)/);
  assert.match(
    finish,
    /else \{\s+if \(dragState\.altDuplicateCreated\) \{\s+persistLocalScene\(\)/,
    'a zero-delta duplicate still becomes durable, but only at pointer commit',
  );
  assert.ok(
    finish.indexOf('state.nodeDrag = null')
      < finish.indexOf('persistLocalScene()'),
    'terminal ownership must be cleared before durable commit',
  );
});

test('local preview/cancel and document commit retain their same-frame publication owners', () => {
  const localStart = sourceBetween(
    'function startLocalDrag(objectId, event)',
    'function cancelLocalDrag(event = null)',
  );
  const localCancel = sourceBetween(
    'function cancelLocalDrag(event = null)',
    'function restoreAltDuplicateLocalDragToOriginal(',
  );
  const localUpdate = sourceBetween(
    'function updateLocalDrag(event)',
    'function localDragBranchChanged(',
  );
  const localFinish = sourceBetween(
    'function finishLocalDrag(event)',
    'function cancelCanvasMoveDragSessions()',
  );
  const documentUpdate = sourceBetween(
    'function updateNodeDrag(event)',
    'function finishNodeDrag(event)',
  );
  const documentFinish = sourceBetween(
    'function finishNodeDrag(event)',
    'function constrainedLineEndpoint(',
  );
  const documentFastSink = sourceBetween(
    'function syncNodeBranchRecordsFast(nextNodes, options = {})',
    'function scheduleDocumentBranchCommitRefresh(',
  );
  const deferredRefresh = sourceBetween(
    'function scheduleDocumentBranchCommitRefresh(options = {})',
    'function syncNativeToolLiveGeometryRecordsFast(',
  );

  assert.match(localStart, /phase: 'start'/);
  assert.match(localUpdate, /syncLocalObjectBranchRecordsFast\([\s\S]*phase: 'update'/);
  assert.match(localCancel, /phase: 'cancel'/);
  assert.match(localFinish, /phase: changed \? 'commit' : 'cancel'/);
  assert.ok(
    localFinish.indexOf("phase: changed ? 'commit' : 'cancel'")
      < localFinish.indexOf('persistLocalScene()'),
    'local terminal publication must precede persistence',
  );
  assert.match(documentUpdate, /syncDocumentNodePreviewInteractionVisuals\(/);
  assert.match(documentUpdate, /syncDocumentSelectionFrameDomForNode\(\)/);
  assert.match(documentUpdate, /updateInspectorGeometryPreviewForNode\(/);
  assert.match(documentFinish, /pushDocumentNodeChangesHistorySnapshot\('node branch'/);
  assert.doesNotMatch(documentFinish, /pushLocalHistorySnapshot\(/);
  assert.match(documentFinish, /syncNodeBranchRecordsFast\(/);
  assert.match(documentFinish, /phase: 'commit'/);
  assert.match(documentFinish, /scheduleDocumentBranchCommitRefresh\(/);
  assert.ok(
    documentFinish.indexOf("pushDocumentNodeChangesHistorySnapshot('node branch'")
      < documentFinish.indexOf('syncNodeBranchRecordsFast('),
    'the bounded branch history snapshot must precede the record commit',
  );
  assert.ok(
    documentFinish.indexOf('syncNodeBranchRecordsFast(')
      < documentFinish.indexOf('scheduleDocumentBranchCommitRefresh('),
    'same-frame publication must precede deferred canonical raster work',
  );
  assert.match(documentFastSink, /publishImmediateDocumentPresentation\(\{/);
  assert.match(documentFastSink, /relatedChanges: publicationChanges/);
  assert.ok(
    documentFastSink.indexOf('publishImmediateDocumentPresentation({')
      < documentFastSink.indexOf('persistLocalScene()'),
    'terminal document publication must precede persistence',
  );
  assert.equal((deferredRefresh.match(/window\.requestAnimationFrame\(/g) || []).length, 2);
  assert.match(deferredRefresh, /derivedCachesAlreadyInvalidated: true/);
  assert.match(deferredRefresh, /preserveCurrentCanvasOnPendingRaster: true/);
});
