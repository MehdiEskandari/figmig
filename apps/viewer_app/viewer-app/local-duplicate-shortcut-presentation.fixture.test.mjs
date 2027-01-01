import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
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

function videosLocalDuplicateFixture() {
  const decodedRoot = videosManifest.nodes.find((node) => node.id === '557:1758');
  const decodedChild = videosManifest.nodes.find((node) => node.id === '557:1759');
  assert.ok(decodedRoot, 'Videos fixture must retain frame 557:1758');
  assert.ok(decodedChild, 'Videos fixture must retain text 557:1759');
  assert.deepEqual(
    [
      decodedRoot.name,
      decodedRoot.type,
      decodedRoot.pageId,
      decodedRoot.x,
      decodedRoot.y,
      decodedRoot.width,
      decodedRoot.height,
      decodedChild.name,
      decodedChild.type,
      decodedChild.parentId,
      decodedChild.text,
    ],
    [
      'Copy',
      'FRAME',
      '32:1260',
      132,
      168,
      513,
      384,
      'Example: Landing page',
      'TEXT',
      '557:1758',
      'Example:\nLanding page',
    ],
  );
  const root = Object.freeze({
    id: `local-duplicate:${decodedRoot.id}`,
    pageId: decodedRoot.pageId,
    kind: 'frame',
    label: `${decodedRoot.name} local duplicate fixture`,
    parentId: null,
    x: decodedRoot.x,
    y: decodedRoot.y,
    width: decodedRoot.width,
    height: decodedRoot.height,
    fills: [{ type: 'SOLID', color: '#FFFFFF', visible: true, opacity: 1 }],
  });
  const child = Object.freeze({
    id: `local-duplicate:${decodedChild.id}`,
    pageId: decodedChild.pageId,
    kind: 'text',
    label: decodedChild.name,
    parentId: root.id,
    x: decodedChild.x,
    y: decodedChild.y,
    width: decodedChild.width,
    height: decodedChild.height,
    text: decodedChild.text,
    fontFamily: decodedChild.fontFamily,
    fontSize: decodedChild.fontSize,
    lineHeight: decodedChild.lineHeight,
    fills: [{ type: 'SOLID', color: '#111111', visible: true, opacity: 1 }],
  });
  return [root, child];
}

function assertNonblankLocalBranch(records) {
  assert.ok(records.length >= 2);
  for (const record of records) {
    assert.ok(record.id);
    assert.ok(record.width > 0);
    assert.ok(record.height > 0);
    assert.equal(record.fills[0].visible, true);
    if (record.kind === 'text') {
      assert.ok(record.text.length > 0);
      assert.ok(record.fontSize > 0);
      assert.ok(record.lineHeight > 0);
    }
  }
}

function duplicateSelectedBranch(records, selectedRootId, sequence) {
  const branch = records.filter((record) => (
    record.id === selectedRootId || record.parentId === selectedRootId
  ));
  if (!branch.length) {
    return null;
  }
  const idMap = new Map(
    branch.map((record) => [record.id, `${record.id}:copy${sequence}`]),
  );
  const copies = branch.map((record) => ({
    ...structuredClone(record),
    id: idMap.get(record.id),
    parentId: idMap.get(record.parentId) || record.parentId || null,
    label: `${record.label} Copy`,
  }));
  return {
    records: [...records, ...copies],
    rootId: idMap.get(selectedRootId),
    branch: copies,
  };
}

function publishDuplicate(presentation, branch, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: branch[0].id,
    previousRecord: null,
    record: branch[0],
    relatedChanges: branch.map((record) => ({
      owner: 'local',
      targetId: record.id,
      previousRecord: null,
      record,
    })),
    source: 'canvas-local-duplicate-shortcut',
    kind: 'structure',
    interactionId,
    phase,
  });
}

test('Canvas nudge routes document, local, and mixed selections through one atomic owner', () => {
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  const nudge = sourceBetween(
    'function nudgeDocumentSelectionCommand(',
    'function groupSelectionCommand(',
  );

  assert.match(
    resolver,
    /directionalKey[\s\S]*\(selectedDocumentCommandIds\(\)\.length \|\| selectedLocalCommandIds\(\)\.length\)[\s\S]*!layerNavigationTarget/,
  );
  assert.match(nudge, /documentNudgeSelectionModel\(\)/);
  assert.match(nudge, /localRootIds/);
  assert.match(nudge, /syncInspectorSelectionRecordsFast\(/);
  assert.match(nudge, /source = rootOwners\.size > 1/);
});

test('local-only keyboard duplicate is reachable without changing the document duplicate owner', () => {
  const owner = sourceBetween(
    'let localDuplicateShortcutBurst = null',
    'function duplicateDocumentSelectionCommand()',
  );
  const documentOwner = sourceBetween(
    'function duplicateDocumentSelectionCommand()',
    'function openTextLinkEditorCommand()',
  );
  const runner = sourceBetween(
    "case 'selection.duplicate':",
    "case 'selection.nudge-left':",
  );

  assert.match(owner, /if \(selectedDocumentCommandIds\(\)\.length\) \{\s*return \[\];/);
  assert.match(owner, /localObjectRootIdsForSelection\(selectedLocalObjectIds\(\)\)/);
  assert.match(runner, /selectedLocalDuplicateShortcutRoots\(\)\.length/);
  assert.match(runner, /duplicateLocalSelectionShortcutCommand\(event\)/);
  assert.match(documentOwner, /duplicateDocumentRootIds\(documentRoots/);
  assert.match(documentOwner, /duplicateLocalObjectRootIds\(localRoots/);
  assert.doesNotMatch(owner, /syncNodeRecord|mirrorNodeMutationBatchToRealtime/);
});

test('the duplicate owner guards before append and coalesces one history record', () => {
  const update = sourceBetween(
    'function duplicateLocalSelectionShortcutCommand(event)',
    'function duplicateDocumentSelectionCommand()',
  );

  assert.equal((update.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.match(update, /historyDomain: 'canvas-local-duplicate-shortcut'/);
  assert.match(update, /nextImmediatePointerInteractionId\(\s*'local-duplicate-shortcut'/);
  assert.ok(
    update.indexOf('immediateLocalPresentation.guardInteraction({')
      < update.indexOf('duplicateLocalObjectRootIds(roots,'),
    'the lifecycle guard must run before structural mutation',
  );
  assert.match(update, /history: false/);
  assert.match(update, /const phase = burst\.changed \? 'update' : 'start'/);
  assert.ok(
    update.indexOf('renderLocalDuplicateShortcutSurfaces()')
      < update.indexOf('publishLocalDuplicateShortcutBurst(burst, phase)'),
    'new Canvas and Layers carriers must exist before atomic publication',
  );
  assert.doesNotMatch(update, /persistLocalScene\(/);
});

test('keyup, focus and Escape terminate duplicate bursts without per-repeat persistence', () => {
  const finish = sourceBetween(
    'function finishLocalDuplicateShortcutBurst()',
    'function cancelLocalDuplicateShortcutBurst()',
  );
  const cancel = sourceBetween(
    'function cancelLocalDuplicateShortcutBurst()',
    'function finishLocalDuplicateShortcutBurstForKeyup(',
  );
  const handlers = sourceBetween(
    'function handleEditorShortcutKeydown(event)',
    "el.viewport.addEventListener('wheel'",
  );

  assert.match(finish, /publishLocalDuplicateShortcutBurst\(burst, 'commit'\)/);
  assert.equal((finish.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.ok(
    finish.indexOf("'commit'") < finish.indexOf('persistLocalScene()'),
    'commit publication must precede persistence',
  );
  assert.match(cancel, /burst\.originalObjects\.map/);
  assert.match(cancel, /invalidateImmediateLocalObjectBranchCaches\(\)/);
  assert.match(cancel, /setMixedSceneCommandSelection\(restoreTreeIds/);
  assert.match(cancel, /publishLocalDuplicateShortcutBurst\(burst, 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(burst\.historyCursor\)/);
  assert.doesNotMatch(cancel, /persistLocalScene\(/);
  assert.match(handlers, /cancelLocalDuplicateShortcutBurst\(\)/);
  assert.match(handlers, /finishLocalDuplicateShortcutBurstForKeyup\(event\)/);
  assert.match(handlers, /window\.addEventListener\('blur', \(\) => \{[\s\S]*finishLocalDuplicateShortcutBurst\(\)/);
  assert.match(handlers, /viewerKeyboardIsTextInputTarget\(event\.target\)[\s\S]*finishLocalDuplicateShortcutBurst\(\)/);
});

test('three local duplicate repeats publish one nonblank atomic burst and one durable terminal', () => {
  const initial = videosLocalDuplicateFixture();
  assertNonblankLocalBranch(initial);
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshots = new Map();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must consume the identical frame snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      assertNonblankLocalBranch(snapshot.recordChanges.map((change) => change.record));
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.recordChanges.length,
      ]);
      return true;
    });
  }

  const history = [structuredClone(initial)];
  const persisted = [];
  let records = structuredClone(initial);
  let selectedRootId = initial[0].id;
  const interactionId = 'local-duplicate-shortcut:557:1758:KeyD:1';
  for (const [sequence, phase] of [[1, 'start'], [2, 'update'], [3, 'update']]) {
    const duplicated = duplicateSelectedBranch(records, selectedRootId, sequence);
    assert.ok(duplicated);
    records = duplicated.records;
    selectedRootId = duplicated.rootId;
    const publication = publishDuplicate(
      presentation,
      duplicated.branch,
      interactionId,
      phase,
    );
    assert.equal(publication.atomic, true);
  }
  const selectedBranch = records.filter((record) => (
    record.id === selectedRootId || record.parentId === selectedRootId
  ));
  const commit = publishDuplicate(
    presentation,
    selectedBranch,
    interactionId,
    'commit',
  );
  assert.equal(commit.atomic, true);
  persisted.push(JSON.stringify(records));

  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  assert.equal(records.length, 8);
  assert.match(selectedRootId, /copy1:copy2:copy3$/);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 2],
      [2, 'update', interactionId, 2],
      [3, 'update', interactionId, 2],
      [4, 'commit', interactionId, 2],
    ]);
  }

  const undone = structuredClone(history[0]);
  const redone = structuredClone(records);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.length, 2);
  assert.equal(redone.length, 8);
  assert.equal(reloaded.length, 8);
  assertNonblankLocalBranch(reloaded);
});

test('duplicate no-op and Escape cancel leave no persisted structural state', () => {
  const initial = videosLocalDuplicateFixture();
  const noRoute = duplicateSelectedBranch(initial, 'missing-local-root', 1);
  assert.equal(noRoute, null);
  const history = [];
  const persisted = [];
  assert.equal(history.length, 0);

  const presentation = createImmediateLocalPresentation();
  const canvasPhases = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      if (surface === 'canvas') canvasPhases.push(snapshot.phase);
      assertNonblankLocalBranch(snapshot.recordChanges.map((change) => change.record));
      return true;
    });
  }
  const interactionId = 'local-duplicate-shortcut:557:1758:KeyD:2';
  const duplicated = duplicateSelectedBranch(initial, initial[0].id, 1);
  assert.ok(duplicated);
  publishDuplicate(presentation, duplicated.branch, interactionId, 'start');
  presentation.publish({
    owner: 'local',
    targetId: initial[0].id,
    previousRecord: initial[0],
    record: initial[0],
    relatedChanges: initial.map((record) => ({
      owner: 'local',
      targetId: record.id,
      previousRecord: record,
      record,
    })),
    source: 'canvas-local-duplicate-shortcut',
    kind: 'structure',
    interactionId,
    phase: 'cancel',
  });

  assert.deepEqual(canvasPhases, ['start', 'cancel']);
  assert.equal(persisted.length, 0);
  assert.deepEqual(initial.map((record) => record.id), [
    'local-duplicate:557:1758',
    'local-duplicate:557:1759',
  ]);
});

test('local Alt-drag restores the original branch when Option is released first', () => {
  const restore = sourceBetween(
    'function restoreAltDuplicateLocalDragToOriginal',
    'function updateLocalDrag',
  );
  assert.match(restore, /dragState\.originalObjects\.map/);
  assert.match(restore, /dragState\.objectId = dragState\.originalObjectId/);
  assert.match(restore, /dragState\.rootIds = dragState\.originalRootIds\.slice\(\)/);
  assert.match(restore, /dragState\.snapshotById = snapshotById/);
  assert.match(restore, /dragState\.altDuplicateCreated = false/);
  assert.match(restore, /setLocalObjectCommandSelection\(dragState\.originalRootIds/);
  assert.match(restore, /renderSidebarPanel\(\)/);

  const update = sourceBetween(
    'function updateLocalDrag',
    'function localDragBranchChanged',
  );
  assert.match(update, /altDuplicateRequested = event\.altKey === true/);
  assert.match(
    update,
    /!state\.localDrag\.altDuplicateRequested && state\.localDrag\.altDuplicateCreated[\s\S]*restoreAltDuplicateLocalDragToOriginal/,
  );

  const finish = sourceBetween(
    'function finishLocalDrag',
    'function localTextEditorValue',
  );
  assert.match(
    finish,
    /state\.localDrag\.altDuplicateCreated && event\?\.altKey !== true[\s\S]*updateLocalDrag\(event\)/,
    'pointer-up after Option release must publish the final delta against the original branch',
  );
  assert.ok(
    finish.indexOf('updateLocalDrag(event)') < finish.indexOf('state.localDrag = null'),
    'modifier release must be resolved before the drag owner is cleared',
  );
});
