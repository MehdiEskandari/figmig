import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createLocalObjectRecordUtils } from './local-object-record-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function localRecordUtils() {
  const page = {
    id: 'page:local-shape-creation',
    type: 'PAGE',
    backgroundColor: 'rgb(255, 255, 255)',
  };
  const pageById = new Map([[page.id, page]]);
  return createLocalObjectRecordUtils({
    state: { localObjects: [] },
    pageById,
    sanitizeLocalObjectParentId: (parentId, selfId) => (
      typeof parentId === 'string' && parentId !== selfId ? parentId : null
    ),
    currentPage: () => page,
    worldRectForItem: (item) => ({
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
    }),
    currentPageBackgroundColor: () => 'rgba(255, 255, 255, 1)',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
}

test('exact local Rectangle and Ellipse records remain valid restored-state fixtures', () => {
  const { normalizeLocalObjectRecord, inspectorNodeForLocalObject } = localRecordUtils();
  const fixtures = [
    {
      id: 'local-shape:rectangle',
      pageId: 'page:local-shape-creation',
      kind: 'rectangle',
      label: 'Rectangle 1',
      x: 16,
      y: 24,
      width: 80,
      height: 48,
    },
    {
      id: 'local-shape:ellipse',
      pageId: 'page:local-shape-creation',
      kind: 'ellipse',
      label: 'Ellipse 1',
      x: 112,
      y: 24,
      width: 48,
      height: 48,
    },
  ];

  for (const fixture of fixtures) {
    const record = normalizeLocalObjectRecord(fixture);
    const inspectorNode = inspectorNodeForLocalObject(record);

    assert.equal(record.type, fixture.kind.toUpperCase());
    assert.equal(record.opacity, 1);
    assert.equal(record.fills.length, 1);
    assert.equal(record.fills[0].visible, true);
    assert.equal(inspectorNode.sourceLocalObjectId, fixture.id);
    assert.deepEqual(
      [inspectorNode.x, inspectorNode.y, inspectorNode.width, inspectorNode.height],
      [fixture.x, fixture.y, fixture.width, fixture.height],
    );
  }
});

test('valid Rectangle and Ellipse drafts are consumed by the document owner before local fallback', () => {
  const nativeBuilder = sourceBetween(
    'function nativeDocumentNodeFromDraft(draft)',
    'function nativeDocumentNodeRecord(options = {})',
  );
  const localBuilder = sourceBetween(
    'function buildLocalObjectFromDraft(draft)',
    'function nativeDocumentNodeFromDraft(draft)',
  );
  const finish = sourceBetween(
    'function finishDraft(event)',
    'function cancelDraftInteraction(event = null)',
  );

  assert.match(
    nativeBuilder,
    /new Set\(\['frame', 'section', 'rectangle', 'ellipse', 'line', 'arrow', 'polygon', 'star'\]\)/,
  );
  assert.match(nativeBuilder, /const rect = commitRect\(draft\.startX, draft\.startY, draft\.endX, draft\.endY, 8, 8\)/);
  assert.match(localBuilder, /const rect = commitRect\(draft\.startX, draft\.startY, draft\.endX, draft\.endY, 8, 8\)/);

  const nativeCall = finish.indexOf('const nativeNode = createNativeDocumentNodeFromDraft(draft');
  const nativeSuccess = finish.indexOf('if (nativeNode)', nativeCall);
  const nativeReturn = finish.indexOf('return true;', nativeSuccess);
  const localCall = finish.indexOf('const nextObject = buildLocalObjectFromDraft(draft)', nativeCall);
  assert.ok(nativeCall >= 0);
  assert.ok(nativeCall < nativeSuccess);
  assert.ok(nativeSuccess < nativeReturn);
  assert.ok(nativeReturn < localCall);
});

test('Rectangle and Ellipse drag preview is transient DOM state with raster continuity', () => {
  const start = sourceBetween(
    'function startDraft(event)',
    'function restoreDraftSelection(draft)',
  );
  const update = sourceBetween(
    'function updateDraft(event)',
    'function finishDocumentTextDraft(',
  );

  assert.match(start, /state\.draftObject = \{/);
  assert.match(start, /setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.match(start, /syncSelectionSurfaces\(\{/);
  assert.match(start, /const draftPatched = syncDraftObjectDom\(\)/);
  assert.match(update, /draftKind === 'frame' \|\| draftKind === 'ellipse' \|\| draftKind === 'rectangle'/);
  assert.match(update, /if \(!syncDraftObjectDom\(\)\)/);
  for (const owner of [start, update]) {
    assert.match(owner, /preserveSceneDocumentRaster:\s*true/);
    assert.match(owner, /preservePendingSceneDocumentRaster:\s*true/);
    assert.doesNotMatch(owner, /state\.localObjects|pushLocalMutationHistorySnapshot|persistLocalScene|requestAnimationFrame/);
  }
});

test('Ellipse draft and committed handoff share the same nonblank default fill', () => {
  const { localObjectDefaultsForKind } = localRecordUtils();
  const defaults = localObjectDefaultsForKind('ellipse');
  const render = sourceBetween(
    'function renderDraftObject(sceneBounds)',
    'function renderDrawBrushCursorRing()',
  );
  const ellipseStart = render.indexOf("if (kind === 'ellipse')");
  const polygonStart = render.indexOf("if (kind === 'polygon'", ellipseStart);
  const ellipse = render.slice(ellipseStart, polygonStart);

  assert.equal(defaults.fills[0].color, '#D9D9D9');
  assert.match(ellipse, /const previewNode = \{/);
  assert.match(ellipse, /\.\.\.localObjectDefaultsForKind\('ellipse', pageById\.get\(draft\.pageId\) \|\| currentPage\(\)\)/);
  assert.match(ellipse, /localEllipseSvgMarkup\(previewNode, \{ draft: true, selected: true \}\)/);
  assert.doesNotMatch(ellipse, /localEllipseSvgMarkup\(\{ width: rect\.width, height: rect\.height \}/);
});

test('pointer cancellation clears the draft and capture without history or persistence', () => {
  const cancelDispatch = sourceBetween(
    'function cancelPrimaryPointerAction(event = null)',
    'function completePointerAction(event)',
  );
  const complete = sourceBetween(
    'function completePointerAction(event)',
    "document.addEventListener('pointerup', completePointerAction)",
  );
  const cancel = sourceBetween(
    'function cancelDraftInteraction(event = null)',
    'function startLocalDrag(objectId, event)',
  );

  assert.match(cancelDispatch, /cancelDraftInteraction\(event\)/);
  assert.match(complete, /event\?\.type === 'pointercancel' && cancelPrimaryPointerAction\(event\)/);
  assert.match(cancel, /state\.draftObject = null/);
  assert.match(cancel, /releasePointerCaptureSafe\(el\.sceneStage, pointerId\)/);
  assert.match(cancel, /preserveSceneDocumentRaster:\s*true/);
  assert.match(cancel, /preservePendingSceneDocumentRaster:\s*true/);
  assert.doesNotMatch(
    cancel,
    /state\.localObjects|pushLocalMutationHistorySnapshot|pushLocalHistorySnapshot|persistLocalScene|syncLocalObjectBranchRecordsFast/,
  );
});

test('local create history and persistence are unreachable for valid Rectangle and Ellipse drafts', () => {
  const finish = sourceBetween(
    'function finishDraft(event)',
    'function cancelDraftInteraction(event = null)',
  );
  const nativeCall = finish.indexOf('const nativeNode = createNativeDocumentNodeFromDraft(draft');
  const localCall = finish.indexOf('const nextObject = buildLocalObjectFromDraft(draft)', nativeCall);
  const nativePrefix = finish.slice(nativeCall, localCall);
  const localFallback = finish.slice(localCall);

  assert.match(nativePrefix, /if \(nativeNode\)[\s\S]*return true;/);
  assert.doesNotMatch(
    nativePrefix,
    /pushLocalMutationHistorySnapshot|persistLocalScene|syncLocalObjectBranchRecordsFast/,
  );
  assert.match(localFallback, /pushLocalMutationHistorySnapshot\(`create \$\{nextObject\.kind\}`\)/);
  assert.match(localFallback, /persistLocalScene\(\)/);
  assert.doesNotMatch(localFallback, /syncLocalObjectBranchRecordsFast/);
});

test('terminal Rectangle and Ellipse fan-out remains explicitly document-owned', () => {
  const nativeFinalize = sourceBetween(
    'function createNativeDocumentNodeFromDraft(draft, options = {})',
    'function normalizeInsertedDocumentNodeMixedFront(',
  );
  const structuralFinalize = sourceBetween(
    'function structuralMutationFinalize(selectedId, options = {})',
    'function wrapNodeSelection(',
  );
  const focus = sourceBetween(
    'function focusDocumentSelection(nodeId, options = {})',
    'function selectCurrentPageForInspector(options = {})',
  );

  assert.match(nativeFinalize, /structuralMutationFinalize\(nextNode\.id/);
  assert.match(structuralFinalize, /focusDocumentSelection\(selectedId/);
  assert.match(focus, /syncSelectionSurfaces\(\{/);
  assert.doesNotMatch(nativeFinalize, /syncLocalObjectBranchRecordsFast/);
});
