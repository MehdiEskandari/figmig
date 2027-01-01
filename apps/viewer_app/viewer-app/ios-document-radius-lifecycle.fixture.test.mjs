import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const pageById = new Map(manifest.pages.map((page) => [page.id, page]));
const fixtureNode = nodeById.get('1:20245');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function radiusRecord(node, radius) {
  return {
    ...node,
    cornerRadius: radius,
    cornerRadii: {
      topLeft: radius,
      topRight: radius,
      bottomRight: radius,
      bottomLeft: radius,
    },
  };
}

test('real iOS Metric item locks one editable rounded document fixture', () => {
  assert.ok(fixtureNode);
  assert.equal(pageById.get(fixtureNode.pageId)?.name, 'Page 1');
  assert.deepEqual(
    [
      fixtureNode.id,
      fixtureNode.parentId,
      fixtureNode.name,
      fixtureNode.type,
      fixtureNode.width,
      fixtureNode.height,
      fixtureNode.cornerRadius,
      fixtureNode.visible,
      fixtureNode.locked,
    ],
    ['1:20245', '1:20243', 'Metric item', 'FRAME', 346.67, 90, 4, true, false],
  );
  assert.deepEqual(fixtureNode.cornerRadii, {
    topLeft: 4,
    topRight: 4,
    bottomRight: 4,
    bottomLeft: 4,
  });
});

test('real iOS radius lifecycle reaches every canonical sink in one nonblank revision', () => {
  const initial = radiusRecord(fixtureNode, 4);
  const cancelledDraft = radiusRecord(fixtureNode, 18);
  const committed = radiusRecord(fixtureNode, 12);
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        revision: snapshot.revision,
        phase: snapshot.phase,
        radius: snapshot.record.cornerRadius,
        width: snapshot.record.width,
        height: snapshot.record.height,
      });
      return snapshot.record.width > 0 && snapshot.record.height > 0;
    });
  });

  for (const edit of [
    {
      previousRecord: initial,
      record: initial,
      interactionId: 'ios-radius-cancel',
      phase: 'start',
    },
    {
      previousRecord: initial,
      record: cancelledDraft,
      interactionId: 'ios-radius-cancel',
      phase: 'update',
    },
    {
      previousRecord: cancelledDraft,
      record: initial,
      interactionId: 'ios-radius-cancel',
      phase: 'cancel',
    },
    {
      previousRecord: initial,
      record: initial,
      interactionId: 'ios-radius-commit',
      phase: 'start',
    },
    {
      previousRecord: initial,
      record: committed,
      interactionId: 'ios-radius-commit',
      phase: 'update',
    },
    {
      previousRecord: committed,
      record: committed,
      interactionId: 'ios-radius-commit',
      phase: 'commit',
    },
    {
      previousRecord: committed,
      record: initial,
      interactionId: 'ios-radius-commit',
      phase: 'undo',
    },
    {
      previousRecord: initial,
      record: committed,
      interactionId: 'ios-radius-commit',
      phase: 'redo',
    },
  ]) {
    presentation.publish({
      owner: 'document',
      targetId: fixtureNode.id,
      source: 'canvas-corner-radius',
      kind: 'appearance',
      ...edit,
    });
  }

  const expected = [
    [1, 'start', 4],
    [2, 'update', 18],
    [3, 'cancel', 4],
    [4, 'start', 4],
    [5, 'update', 12],
    [6, 'commit', 12],
    [7, 'undo', 4],
    [8, 'redo', 12],
  ];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const surfaceDeliveries = deliveries.get(surface);
    assert.deepEqual(
      surfaceDeliveries.map(({ revision, phase, radius }) => [revision, phase, radius]),
      expected,
    );
    assert.ok(surfaceDeliveries.every(({ width, height }) => width > 0 && height > 0));
  }
});

test('document radius handler guards native previews and restores imported records through the fast sink', () => {
  const start = sourceBetween(
    'function startDocumentRadiusDrag(corner, event)',
    'function radiusDragTooltipText(radius)',
  );
  const cancel = sourceBetween(
    'function cancelDocumentRadiusDrag(event = null)',
    'function updateDocumentRadiusDrag(event)',
  );
  const update = sourceBetween(
    'function updateDocumentRadiusDrag(event)',
    'function finishDocumentRadiusDrag(event)',
  );
  const finish = sourceBetween(
    'function finishDocumentRadiusDrag(event)',
    'function cancelLocalRadiusDrag(event = null)',
  );

  assert.match(start, /interactionId: nextImmediatePointerInteractionId\(\s*'document-corner-radius'/);
  assert.match(start, /lastPresentedRecord: cloneNodeRecord\(node\)/);
  assert.match(start, /source: 'canvas-corner-radius'/);
  assert.match(start, /interactionId: state\.documentRadiusDrag\.interactionId/);
  assert.match(start, /phase: 'start'/);

  assert.match(update, /updateDocumentNodeCornerRadius\(cloneNodeRecord\(drag\.snapshot\)/);
  assert.match(update, /immediateLocalPresentation\.guardInteraction\(presentationOptions\)/);
  assert.match(update, /setNativeToolGeometryPreviewNode\(nextNode\)/);
  assert.match(update, /syncSelectedNodeFast\(\(\) => nextNode/);
  assert.match(update, /interactionId: drag\.interactionId/);
  assert.match(update, /phase: 'update'/);

  assert.match(cancel, /syncNodeBranchRecordsFast\(\[\{/);
  assert.match(cancel, /setNativeToolGeometryPreviewNode\(radiusState\.snapshot\)/);
  assert.match(cancel, /interactionId: radiusState\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.doesNotMatch(cancel, /syncNodeRecord\(/);

  assert.match(finish, /commitNativeToolGeometryPreviewNode\(\{\s*publishImmediate: true/);
  assert.match(finish, /interactionId: radiusState\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.ok(
    finish.indexOf('commitNativeToolGeometryPreviewNode({')
      < finish.indexOf('persistLocalScene()'),
    'native radius commit must publish before persistence',
  );
});

test('document radius keeps one branch history entry and the existing persistence recovery path', () => {
  const start = sourceBetween(
    'function startDocumentRadiusDrag(corner, event)',
    'function radiusDragTooltipText(radius)',
  );
  const cancel = sourceBetween(
    'function cancelDocumentRadiusDrag(event = null)',
    'function updateDocumentRadiusDrag(event)',
  );
  const update = sourceBetween(
    'function updateDocumentRadiusDrag(event)',
    'function finishDocumentRadiusDrag(event)',
  );
  const finish = sourceBetween(
    'function finishDocumentRadiusDrag(event)',
    'function cancelLocalRadiusDrag(event = null)',
  );
  const undoRedo = sourceBetween(
    'function undoLocalHistory()',
    'function restoreDocumentVectorEditContextBeforeUndo',
  );
  const branchRestore = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );
  const persistedBuild = sourceBetween(
    'function buildTrackedPersistedDocumentState()',
    'function rebuildPersistedDocumentChangeTracker()',
  );
  const persistedApply = sourceBetween(
    'function applyPersistedDocumentState(documentState)',
    'function applyPersistedPageState(pageState)',
  );

  assert.doesNotMatch(start, /pushLocalHistorySnapshot\(/);
  assert.doesNotMatch(update, /pushLocalHistorySnapshot\(/);
  assert.equal(
    (finish.match(/pushDocumentNodeChangesHistorySnapshot\('edit corner radius'/g) || []).length,
    1,
  );
  assert.match(finish, /nodeId: radiusState\.nodeId/);
  assert.match(finish, /before: radiusState\.snapshot/);
  assert.match(finish, /after: currentNode/);
  assert.match(cancel, /restoreLocalHistoryCursor\(radiusState\.historyCursor\)/);
  assert.doesNotMatch(cancel, /persistLocalScene\(\)/);
  assert.match(finish, /persistLocalScene\(\)/);
  assert.match(undoRedo, /function undoLocalHistory\([\s\S]*restoreLocalHistorySnapshot\(previous\)/);
  assert.match(undoRedo, /function redoLocalHistory\([\s\S]*restoreLocalHistorySnapshot\(next\)/);
  assert.match(branchRestore, /const didRestore = syncNodeBranchRecordsFast\(nextEntries/);
  assert.match(branchRestore, /renderInspector\(\)/);
  assert.match(branchRestore, /renderCanvas\(false,/);
  assert.match(persistedBuild, /const snapshot = cloneNodeRecord\(current\)/);
  assert.match(persistedBuild, /updatedNodes\.push\(snapshot\)/);
  assert.match(
    persistedApply,
    /nextNodes\.push\(updatedNodes\.get\(node\.id\) \|\| cloneNodeRecord\(node\)\)/,
  );
  assert.match(persistedApply, /rebuildNodeCollections\(\)/);
});
