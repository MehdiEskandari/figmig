import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
  immediateLocalPresentationAccessibilityHint,
} from '../state/immediate-local-presentation.js';
import {
  scaleAnchorForIndex,
  scaleLocalObjectRecord,
} from './scale-tool-utils.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const decodedRoot = manifest.nodes.find((node) => node.id === '557:1758');
const decodedChild = manifest.nodes.find((node) => node.id === '557:1759');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function localScaleFixture() {
  assert.ok(decodedRoot);
  assert.ok(decodedChild);
  const rootId = `local-scale:${decodedRoot.id}`;
  const root = Object.freeze({
    id: rootId,
    pageId: decodedRoot.pageId,
    kind: 'frame',
    name: `${decodedRoot.name} local Scale fixture`,
    x: decodedRoot.x,
    y: decodedRoot.y,
    width: decodedRoot.width,
    height: decodedRoot.height,
    strokeWeight: decodedRoot.strokeWeight,
    itemSpacing: decodedRoot.itemSpacing,
  });
  const child = Object.freeze({
    id: `local-scale:${decodedChild.id}`,
    parentId: rootId,
    pageId: decodedChild.pageId,
    kind: 'text',
    name: decodedChild.name,
    text: decodedChild.text,
    x: decodedChild.x,
    y: decodedChild.y,
    width: decodedChild.width,
    height: decodedChild.height,
    fontFamily: decodedChild.fontFamily,
    fontSize: decodedChild.fontSize,
    lineHeight: decodedChild.lineHeight,
    strokeWeight: decodedChild.strokeWeight,
  });
  return new Map([
    [root.id, root],
    [child.id, child],
  ]);
}

function scaledFixture(records, factor, anchorIndex = 4) {
  const root = records.values().next().value;
  const anchor = scaleAnchorForIndex(anchorIndex);
  const anchorPoint = {
    x: root.x + (root.width * anchor.x),
    y: root.y + (root.height * anchor.y),
  };
  return new Map(Array.from(records, ([id, record]) => [
    id,
    Object.freeze(scaleLocalObjectRecord(record, factor, anchorPoint, {
      minSize: 0.01,
      roundMetric: (value) => Math.round(Number(value) * 1000) / 1000,
    })),
  ]));
}

function assertNonblankScaleRecord(record) {
  assert.ok(record);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  if (record.kind === 'text') {
    assert.ok(record.text.length > 0);
    assert.ok(record.fontSize > 0);
    assert.ok(record.lineHeight > 0);
  } else {
    assert.equal(record.kind, 'frame');
    assert.ok(record.strokeWeight > 0);
  }
}

test('decoded Videos frame and text lock a real local Scale branch fixture', () => {
  const records = localScaleFixture();
  const [root, child] = records.values();
  assert.deepEqual(
    [
      decodedRoot.id,
      decodedRoot.name,
      decodedRoot.type,
      decodedRoot.pageId,
      decodedRoot.parentId,
      decodedRoot.x,
      decodedRoot.y,
      decodedRoot.width,
      decodedRoot.height,
      decodedRoot.childCount,
      decodedRoot.itemSpacing,
    ],
    [
      '557:1758',
      'Copy',
      'FRAME',
      '32:1260',
      '557:1757',
      132,
      168,
      513,
      384,
      3,
      32,
    ],
  );
  assert.deepEqual(
    [
      decodedChild.id,
      decodedChild.name,
      decodedChild.type,
      decodedChild.parentId,
      decodedChild.width,
      decodedChild.height,
      decodedChild.fontSize,
      decodedChild.lineHeight,
      decodedChild.text,
    ],
    [
      '557:1759',
      'Example: Landing page',
      'TEXT',
      '557:1758',
      469,
      144,
      72,
      72,
      'Example:\nLanding page',
    ],
  );
  assert.deepEqual(
    [root.id, child.id, child.parentId],
    ['local-scale:557:1758', 'local-scale:557:1759', 'local-scale:557:1758'],
  );
  records.forEach(assertNonblankScaleRecord);
});

test('local Scale factor uses one guarded fast lifecycle, commit-before-persist, and no-op suppression', () => {
  const apply = viewerFunctionSource(viewerSource, 'applyScaleToolFactor');
  const noOp = sourceBetween(
    'if (!localScaleChanged) {',
    'const historyCursor = captureLocalHistoryCursor();',
  );

  assert.match(apply, /session\.owner === 'local'[\s\S]*scaleToolLocalAnchorPoint\(session\)/);
  assert.match(apply, /localScaledById\.set\(objectId, scaleLocalObjectRecord\(/);
  assert.match(apply, /documentRecordsEquivalent\(currentObject, object\)/);
  assert.match(
    apply,
    /if \(localScaleChanged\) \{\s*beginLocalScenePaintPreview\(\[\.\.\.localScaledById\.keys\(\)\]\)/,
  );
  assert.ok(
    apply.indexOf('beginLocalScenePaintPreview([...localScaledById.keys()])')
      < apply.indexOf("phase: 'start'"),
  );
  assert.match(apply, /source: options\.source \|\| \(session\.owner === 'local'[\s\S]*'inspector-local-scale'/);
  assert.match(apply, /interactionId/);
  assert.match(apply, /phase: 'start'/);

  assert.match(noOp, /session\.interacted = sessionInteractedBeforeApply/);
  assert.match(noOp, /scaleToolAudit\.lastPersistMs = 0/);
  assert.match(noOp, /phase: 'commit'/);
  assert.doesNotMatch(
    noOp,
    /pushLocalObjectsHistorySnapshot|syncLocalObjectBranchRecordsFast|persistLocalScene|renderCanvas|requestAnimationFrame/,
  );

  const noOpIndex = apply.indexOf('if (!localScaleChanged)');
  const historyIndex = apply.indexOf('pushLocalObjectsHistorySnapshot');
  assert.ok(noOpIndex >= 0 && noOpIndex < historyIndex);
  assert.match(apply, /const historyCursor = captureLocalHistoryCursor\(\)/);
  assert.match(apply, /pushLocalObjectsHistorySnapshot\(options\.historyLabel \|\| 'scale local object'\)/);
  assert.match(apply, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(apply, /primaryTargetId: session\.sourceId/);
  assert.match(apply, /interactionId: presentationOptions\.interactionId/);
  assert.match(apply, /phase: presentationOptions\.phase/);
  assert.match(
    apply,
    /if \(!publication\) \{\s*restoreLocalHistoryCursor\(historyCursor\);[\s\S]*phase: 'cancel'[\s\S]*scheduleLocalScenePaintPreviewRelease\(\)/,
  );
  assert.match(apply, /const didPatchScaleObjects = publication\.surfaceResults\.canvas === true/);
  assert.match(apply, /if \(didPatchScaleObjects\)[\s\S]*else \{[\s\S]*renderCanvas\(/);

  const terminalCommitIndex = apply.lastIndexOf("phase: 'commit'");
  const persistIndex = apply.lastIndexOf('persistLocalScene()');
  const releaseIndex = apply.lastIndexOf('scheduleLocalScenePaintPreviewRelease()');
  assert.ok(terminalCommitIndex >= 0 && terminalCommitIndex < persistIndex);
  assert.ok(persistIndex < releaseIndex);
  assert.doesNotMatch(apply, /state\.localObjects\s*=|syncLocalObjectsDom\(|requestAnimationFrame/);
});

test('local Scale stays atomic and nonblank across five surfaces, no-op, undo, redo, and reload', () => {
  const baseline = localScaleFixture();
  const scaled = scaledFixture(baseline, 1.25, 4);
  const rootId = 'local-scale:557:1758';
  const childId = 'local-scale:557:1759';
  const persisted = new Map();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation({
    derive: (record, metadata) => ({
      inspectorNode: record,
      worldRect: {
        x: record.x,
        y: record.y,
        width: record.width,
        height: record.height,
      },
      presentationEntries: metadata.recordChanges.map((change) => ({
        owner: change.owner,
        targetId: change.targetId,
        record: change.record,
      })),
    }),
  });
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const entries = snapshot.derived.presentationEntries;
      assert.equal(entries.length, 2);
      entries.forEach((entry) => assertNonblankScaleRecord(entry.record));
      const rootEntry = entries.find((entry) => entry.targetId === rootId);
      const childEntry = entries.find((entry) => entry.targetId === childId);
      const accessibilityHint = immediateLocalPresentationAccessibilityHint(snapshot);
      deliveries.get(surface).push({
        snapshot,
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        root: rootEntry.record,
        child: childEntry.record,
        accessibilityHint,
      });
      return accessibilityHint.length > 0;
    });
  }
  const publish = (previousRecords, records, interactionId, phase, persist = false) => {
    const root = records.get(rootId);
    const previousRoot = previousRecords.get(rootId);
    const relatedChanges = Array.from(records, ([targetId, record]) => ({
      owner: 'local',
      targetId,
      previousRecord: previousRecords.get(targetId),
      record,
    }));
    const publication = presentation.publish({
      owner: 'local',
      targetId: rootId,
      previousRecord: previousRoot,
      record: root,
      relatedChanges,
      source: 'inspector-local-scale',
      kind: 'geometry',
      interactionId,
      phase,
    });
    if (persist) {
      records.forEach((record, id) => persisted.set(id, JSON.stringify(record)));
    }
    return publication;
  };

  let historyEntries = 0;
  publish(baseline, baseline, 'local-scale-no-op', 'start');
  publish(baseline, baseline, 'local-scale-no-op', 'commit');

  historyEntries += 1;
  publish(baseline, baseline, 'local-scale-commit', 'start');
  publish(baseline, scaled, 'local-scale-commit', 'update');
  publish(scaled, scaled, 'local-scale-commit', 'commit', true);
  publish(scaled, baseline, 'local-scale-commit', 'undo');
  publish(baseline, scaled, 'local-scale-commit', 'redo', true);

  assert.equal(historyEntries, 1);
  assert.deepEqual(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    ['canvas', 'selection', 'layers', 'inspector', 'accessibility'],
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const frames = deliveries.get(surface);
    assert.deepEqual(
      frames.map(({ revision, phase }) => [revision, phase]),
      [
        [1, 'start'],
        [2, 'commit'],
        [3, 'start'],
        [4, 'update'],
        [5, 'commit'],
        [6, 'undo'],
        [7, 'redo'],
      ],
    );
    assert.deepEqual(
      frames.slice(0, 2).map(({ interactionId }) => interactionId),
      ['local-scale-no-op', 'local-scale-no-op'],
    );
    assert.deepEqual(
      frames.slice(2).map(({ interactionId }) => interactionId),
      Array(5).fill('local-scale-commit'),
    );
    assert.equal(frames[1].root.width, 513);
    assert.equal(frames[4].root.width, 641.25);
    assert.equal(frames[4].root.height, 480);
    assert.equal(frames[4].child.fontSize, 90);
    assert.equal(frames[5].root.width, 513);
    assert.equal(frames[6].root.width, 641.25);
    for (let index = 0; index < frames.length; index += 1) {
      assert.equal(
        frames[index].snapshot,
        deliveries.get(IMMEDIATE_LOCAL_PRESENTATION_SURFACES[0])[index].snapshot,
      );
      assert.ok(frames[index].accessibilityHint.length > 0);
    }
  }

  const reloadedRoot = JSON.parse(persisted.get(rootId));
  const reloadedChild = JSON.parse(persisted.get(childId));
  assert.deepEqual(
    [reloadedRoot.width, reloadedRoot.height, reloadedRoot.strokeWeight, reloadedRoot.itemSpacing],
    [641.25, 480, 1.25, 40],
  );
  assert.deepEqual(
    [reloadedChild.width, reloadedChild.height, reloadedChild.fontSize, reloadedChild.lineHeight],
    [586.25, 180, 90, 90],
  );
  assertNonblankScaleRecord(reloadedRoot);
  assertNonblankScaleRecord(reloadedChild);
  assert.equal(presentation.getInstrumentation().publicationCount, 7);
  assert.equal(presentation.getInstrumentation().budgetBreachCount, 0);
});
