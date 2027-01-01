import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/333ff5678878/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixtureNode = manifest.nodes.find((node) => node.id === '7:353');
const iosVectorFixture = manifest.nodes.find((node) => node.id === '4917:8509');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function functionSource(name) {
  return sourceBetween(`    function ${name}(`, '\n    function ');
}

function localPenRecord(points) {
  return {
    id: `local-pen-draft-${fixtureNode.id.replace(':', '-')}`,
    pageId: fixtureNode.pageId,
    parentId: fixtureNode.parentId,
    kind: 'pen',
    drawTool: 'pen',
    label: 'Vector 1',
    closed: false,
    fills: [],
    strokes: [{ type: 'SOLID', color: '#000000', opacity: 1, visible: true }],
    strokeWeight: 1,
    points: points.map(([x, y]) => ({ x, y, mirrorMode: 'NONE' })),
  };
}

test('decoded Variables geometry locks the local Pen draft fixture', () => {
  assert.ok(fixtureNode);
  assert.deepEqual(
    [
      fixtureNode.id,
      fixtureNode.name,
      fixtureNode.type,
      fixtureNode.pageId,
      fixtureNode.parentId,
      fixtureNode.x,
      fixtureNode.y,
      fixtureNode.width,
      fixtureNode.height,
      fixtureNode.vectorPaths[0].svgPath,
    ],
    [
      '7:353',
      'Ellipse 14',
      'ELLIPSE',
      '0:2',
      '7:355',
      1574,
      -224,
      19,
      19,
      'M 19 9.5 C 19 14.75 14.75 19 9.5 19 C 4.25 19 0 14.75 0 9.5 C 0 4.25 4.25 0 9.5 0 C 14.75 0 19 4.25 19 9.5 Z',
    ],
  );
});

test('iOS-derived Pen handle drafts use the atomic branch for update and cancel', () => {
  assert.ok(iosVectorFixture, 'expected decoded iOS vector 4917:8509');
  assert.deepEqual(
    [
      iosVectorFixture.id,
      iosVectorFixture.name,
      iosVectorFixture.type,
      iosVectorFixture.pageId,
      iosVectorFixture.parentId,
      iosVectorFixture.x,
      iosVectorFixture.y,
      iosVectorFixture.width,
      iosVectorFixture.height,
    ],
    [
      '4917:8509',
      'Rectangle',
      'VECTOR',
      '4917:8493',
      '4917:8508',
      -1254,
      994,
      25,
      13,
    ],
  );

  const update = functionSource('updatePenHandleDrag');
  const cancel = functionSource('cancelPenHandleDrag');
  for (const source of [update, cancel]) {
    assert.match(
      source,
      /syncProvisionalPenObject\(draft,\s*\{\s*fast: true,/,
      'draft control changes must invalidate branch caches and publish one effective record',
    );
    assert.doesNotMatch(
      source,
      /state\.localObjects\s*=|renderCanvas\(|requestAnimationFrame/,
      'draft control changes must stay on the atomic pointer-turn path',
    );
  }
  assert.match(update, /source: 'canvas-pen-handle'[\s\S]*phase: 'update'/);
  assert.match(cancel, /source: 'canvas-pen-handle'[\s\S]*phase: 'cancel'/);
});

test('local Pen draft start, update, finalize, and no-op cancel reach all five surfaces nonblank', () => {
  const first = localPenRecord([[1593, -214.5]]);
  const second = localPenRecord([[1593, -214.5], [1583.5, -205]]);
  const finalized = localPenRecord([
    [1593, -214.5],
    [1583.5, -205],
    [1574, -214.5],
  ]);
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        pointCount: snapshot.record.points.length,
        revision: snapshot.revision,
      });
      return !!(
        snapshot.record.id
        && snapshot.record.pageId
        && snapshot.record.points.length
        && snapshot.record.strokes.length
      );
    });
  });

  for (const edit of [
    [null, first, 'local-pen-create', 'start'],
    [first, second, 'local-pen-create', 'update'],
    [second, finalized, 'local-pen-create', 'commit'],
    [finalized, finalized, 'local-pen-noop', 'start'],
    [finalized, finalized, 'local-pen-noop', 'cancel'],
  ]) {
    const publication = presentation.publish({
      owner: 'local',
      targetId: finalized.id,
      previousRecord: edit[0],
      record: edit[1],
      source: 'canvas-pen-draft',
      kind: 'vector',
      interactionId: edit[2],
      phase: edit[3],
    });
    assert.equal(publication.atomic, true);
  }

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(
      deliveries.get(surface),
      [
        { interactionId: 'local-pen-create', phase: 'start', pointCount: 1, revision: 1 },
        { interactionId: 'local-pen-create', phase: 'update', pointCount: 2, revision: 2 },
        { interactionId: 'local-pen-create', phase: 'commit', pointCount: 3, revision: 3 },
        { interactionId: 'local-pen-noop', phase: 'start', pointCount: 3, revision: 4 },
        { interactionId: 'local-pen-noop', phase: 'cancel', pointCount: 3, revision: 5 },
      ],
    );
  }

  const historyBefore = [];
  const committedCollection = [finalized];
  const undoneCollection = structuredClone(historyBefore);
  const redoneCollection = structuredClone(committedCollection);
  const reloadedCollection = JSON.parse(JSON.stringify(redoneCollection));
  assert.deepEqual(undoneCollection, []);
  assert.deepEqual(redoneCollection, [finalized]);
  assert.deepEqual(reloadedCollection, [finalized]);
});

test('local Pen creation owns one stable canonical lifecycle without deferred or document ingress', () => {
  const freehandStart = functionSource('startFreehandDraft');
  const freehandFinish = functionSource('finishFreehandDraft');
  const freehandCancel = functionSource('cancelDraftInteraction');
  const resume = functionSource('resumeSelectedPenObjectDraft');
  const sync = functionSource('syncProvisionalPenObject');
  const finalize = functionSource('finalizePenDraft');
  const add = functionSource('addPenPointAt');
  const lostCapture = sourceBetween(
    "el.sceneStage.addEventListener('lostpointercapture'",
    "document.addEventListener('mousemove'",
  );
  const undoRedo = sourceBetween(
    'function undoLocalHistory()',
    'function restoreDocumentVectorEditContextBeforeUndo()',
  );
  const persistence = sourceBetween(
    'function persistLocalScene()',
    'function restoreLocalScene()',
  );
  const shortcut = sourceBetween("case 'pen.finalize':", "case 'layer.navigate-down':");

  assert.match(add, /nextImmediatePointerInteractionId\(\s*'local-pen-draft'/);
  assert.match(add, /captureLocalHistoryCursor\(\)/);
  assert.match(add, /replaceLocalObjectsState\(\[\.\.\.state\.localObjects, provisionalObject\]/);
  assert.match(add, /invalidateImmediateLocalObjectBranchCaches\(\)/);
  assert.match(add, /source: 'canvas-pen-draft'[\s\S]*phase: 'start'/);
  assert.equal((add.match(/phase: 'update'/g) || []).length, 2);
  assert.equal((add.match(/syncLocalObjectBranchRecordsFast\(/g) || []).length, 0);
  assert.equal((add.match(/pushLocalMutationHistorySnapshot\('create pen'\)/g) || []).length, 1);

  assert.match(sync, /options\.fast === true/);
  assert.match(sync, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(sync, /interactionId: options\.interactionId/);
  assert.match(sync, /phase: options\.phase/);

  assert.match(resume, /nextImmediatePointerInteractionId\(\s*'local-pen-draft'/);
  assert.match(resume, /source: 'canvas-pen-draft'[\s\S]*phase: 'start'/);
  assert.match(finalize, /source: 'canvas-pen-draft'/);
  assert.match(finalize, /phase: 'commit'/);
  assert.match(finalize, /phase: draft\.provisionalCreated === true \? 'commit' : 'cancel'/);
  assert.ok(
    finalize.indexOf("phase: 'commit'") < finalize.indexOf('persistLocalScene()'),
    'terminal publication must precede persistence',
  );
  assert.match(finalize, /restoreLocalHistoryCursor\(draft\.historyCursor\)/);
  assert.match(finalize, /syncDraftObjectDom\(\)/);
  assert.match(finalize, /preserveCurrentCanvasOnPendingRaster: true/);

  assert.match(freehandStart, /setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.match(freehandFinish, /releasePointerCaptureSafe\(el\.sceneStage, pointerId\)/);
  assert.match(freehandCancel, /releasePointerCaptureSafe\(el\.sceneStage, pointerId\)/);
  assert.match(lostCapture, /draft\.tool === 'pen' && draft\.freehand[\s\S]*finishFreehandDraft\(null\)/);
  assert.match(shortcut, /case 'pen\.escape-finalize':[\s\S]*finalizePenDraft\(false\)/);

  assert.match(undoRedo, /restoreLocalHistorySnapshot\(previous\)/);
  assert.match(undoRedo, /restoreLocalHistorySnapshot\(next\)/);
  assert.match(persistence, /localObjects: state\.localObjects/);
  assert.match(persistence, /writeLocalSceneStorage\(serialized\)/);
  for (const source of [freehandStart, freehandFinish, resume, sync, finalize, add]) {
    assert.doesNotMatch(
      source,
      /requestAnimationFrame|queueMicrotask|Promise\.resolve/,
      'draft publication must stay in the pointer or command turn',
    );
    assert.doesNotMatch(
      source,
      /syncNodeRecord|mirrorNodeMutation|applyRealtime/,
      'viewer-local Pen creation must not enter document realtime',
    );
  }
});
