import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
  planImmediateLocalObjectBranchRecords,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function recordsEquivalent(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function moved(record, dx, dy) {
  return {
    ...record,
    x: Number(record.x) + dx,
    y: Number(record.y) + dy,
  };
}

test('iOS Content-aligned local branch drag fans out atomically through cancel, undo, redo, and reload', () => {
  const page = manifest.pages.find((entry) => entry.id === '5:54');
  const content = manifest.nodes.find((entry) => entry.id === '9:1606');
  const title = manifest.nodes.find((entry) => entry.id === '9:1607');
  assert.deepEqual(
    {
      page: page?.name,
      content: [
        content?.name,
        content?.type,
        content?.pageId,
        content?.x,
        content?.y,
        content?.width,
        content?.height,
      ],
      title: [
        title?.name,
        title?.type,
        title?.parentId,
        title?.x,
        title?.y,
        title?.width,
        title?.height,
      ],
    },
    {
      page: '🧱 Components',
      content: ['Content', 'FRAME', '5:54', 13806, 1124, 273, 92],
      title: ['✏️ Title', 'TEXT', '9:1606', 13822, 1140, 241, 22],
    },
  );

  const localFrame = {
    id: 'local-ios-content',
    pageId: page.id,
    kind: 'frame',
    label: 'Local Content',
    parentId: null,
    x: content.x,
    y: content.y,
    width: content.width,
    height: content.height,
  };
  const localTitle = {
    id: 'local-ios-title',
    pageId: page.id,
    kind: 'text',
    label: 'Local Title',
    parentId: localFrame.id,
    x: title.x,
    y: title.y,
    width: title.width,
    height: title.height,
  };
  const unrelated = {
    id: 'local-unrelated',
    pageId: page.id,
    kind: 'rectangle',
    label: 'Unrelated',
    parentId: null,
    x: 14000,
    y: 1400,
    width: 40,
    height: 40,
  };
  const initialRecords = [localFrame, localTitle, unrelated];
  let records = structuredClone(initialRecords);
  const history = [];
  const redo = [];
  const persistedPayloads = [];
  const navigation = {
    pageId: page.id,
    selectedLocalObjectIds: [localFrame.id],
    camera: { scale: 1, panX: -13400, panY: -900 },
    url: `#page=${page.id}`,
  };
  const navigationBefore = structuredClone(navigation);
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshotsByRevision = new Map();
  const presentation = createImmediateLocalPresentation({
    derive(record, metadata) {
      const relatedRecords = metadata.recordChanges.map((change) => change.record);
      const minX = Math.min(...relatedRecords.map((entry) => Number(entry.x)));
      const minY = Math.min(...relatedRecords.map((entry) => Number(entry.y)));
      const maxX = Math.max(
        ...relatedRecords.map((entry) => Number(entry.x) + Number(entry.width)),
      );
      const maxY = Math.max(
        ...relatedRecords.map((entry) => Number(entry.y) + Number(entry.height)),
      );
      return {
        worldRect: {
          x: minX,
          y: minY,
          width: maxX - minX,
          height: maxY - minY,
        },
      };
    },
  });
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      const known = snapshotsByRevision.get(snapshot.revision);
      if (known) {
        assert.equal(snapshot, known, `${surface} must receive the same frozen frame snapshot`);
      } else {
        snapshotsByRevision.set(snapshot.revision, snapshot);
      }
      deliveries.get(surface).push({
        phase: snapshot.phase,
        revision: snapshot.revision,
        recordChanges: snapshot.recordChanges,
        worldRect: snapshot.derived.worldRect,
      });
      return true;
    });
  });

  const publishCurrent = (phase, interactionId, previousRecord = null) => (
    presentation.publish({
      owner: 'local',
      targetId: localFrame.id,
      previousRecord: previousRecord || records.find((entry) => entry.id === localFrame.id),
      record: records.find((entry) => entry.id === localFrame.id),
      relatedRecords: records.filter((entry) => (
        entry.id === localFrame.id || entry.parentId === localFrame.id
      )),
      source: 'canvas-local-drag',
      kind: 'geometry',
      interactionId,
      phase,
    })
  );
  const applyBranch = (nextBranch, phase, interactionId) => {
    const plan = planImmediateLocalObjectBranchRecords(
      records,
      nextBranch.map((object) => ({ objectId: object.id, object })),
      recordsEquivalent,
    );
    assert.equal(plan.changes.length, 2);
    const previousPrimary = records.find((entry) => entry.id === localFrame.id);
    records = structuredClone(plan.records);
    return presentation.publish({
      owner: 'local',
      targetId: localFrame.id,
      previousRecord: previousPrimary,
      record: records.find((entry) => entry.id === localFrame.id),
      relatedChanges: plan.changes.map((change) => ({
        ...change,
        record: records.find((entry) => entry.id === change.targetId),
      })),
      source: 'canvas-local-drag',
      kind: 'geometry',
      interactionId,
      phase,
    });
  };

  const committedInteractionId = 'local-object-drag:local-ios-content:17:1';
  publishCurrent('start', committedInteractionId);
  history.push(structuredClone(records));
  const update = applyBranch(
    [moved(localFrame, 32, 24), moved(localTitle, 32, 24)],
    'update',
    committedInteractionId,
  );
  assert.equal(update.atomic, true);
  assert.deepEqual(update.snapshot.derived.worldRect, {
    x: 13838,
    y: 1148,
    width: 273,
    height: 92,
  });
  publishCurrent('commit', committedInteractionId);
  persistedPayloads.push(JSON.stringify({ localObjects: records }));
  const committedRecords = structuredClone(records);

  redo.push(structuredClone(records));
  const undoRecords = history.pop();
  const undoPrevious = records.find((entry) => entry.id === localFrame.id);
  records = structuredClone(undoRecords);
  publishCurrent('undo', committedInteractionId, undoPrevious);
  assert.equal(records.find((entry) => entry.id === localFrame.id).x, 13806);

  history.push(structuredClone(records));
  const redoPrevious = records.find((entry) => entry.id === localFrame.id);
  records = structuredClone(redo.pop());
  publishCurrent('redo', committedInteractionId, redoPrevious);
  assert.deepEqual(records, committedRecords);
  persistedPayloads.push(JSON.stringify({ localObjects: records }));

  const cancelInteractionId = 'local-object-drag:local-ios-content:18:2';
  const cancelSnapshot = structuredClone(records);
  publishCurrent('start', cancelInteractionId);
  history.push(structuredClone(records));
  applyBranch(
    [
      moved(records.find((entry) => entry.id === localFrame.id), 11, -7),
      moved(records.find((entry) => entry.id === localTitle.id), 11, -7),
    ],
    'update',
    cancelInteractionId,
  );
  const cancelPrevious = records.find((entry) => entry.id === localFrame.id);
  records = structuredClone(cancelSnapshot);
  publishCurrent('cancel', cancelInteractionId, cancelPrevious);
  records = history.pop();
  assert.deepEqual(records, cancelSnapshot);
  assert.equal(
    presentation.guardInteraction({
      interactionId: cancelInteractionId,
      phase: 'update',
      source: 'canvas-local-drag',
    }),
    false,
  );

  const reloaded = JSON.parse(persistedPayloads.at(-1));
  assert.deepEqual(reloaded.localObjects, committedRecords);
  assert.equal(persistedPayloads.length, 2, 'only commit and redo persist');
  assert.deepEqual(navigation, navigationBefore);
  assert.equal(records.find((entry) => entry.id === unrelated.id).x, unrelated.x);
  assert.deepEqual(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    ['canvas', 'selection', 'layers', 'inspector', 'accessibility'],
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    for (const delivery of deliveries.get(surface)) {
      assert.ok(delivery.worldRect.width > 0, `${surface} revision ${delivery.revision} has width`);
      assert.ok(delivery.worldRect.height > 0, `${surface} revision ${delivery.revision} has height`);
      assert.equal(delivery.recordChanges.length, 2);
      for (const change of delivery.recordChanges) {
        assert.ok(change.record?.id, `${surface} revision ${delivery.revision} has a record`);
        assert.ok(Number(change.record.width) > 0, `${surface} revision ${delivery.revision} record has width`);
        assert.ok(Number(change.record.height) > 0, `${surface} revision ${delivery.revision} record has height`);
      }
    }
    assert.deepEqual(
      deliveries.get(surface).map(({ revision, phase }) => [revision, phase]),
      [
        [1, 'start'],
        [2, 'update'],
        [3, 'commit'],
        [4, 'undo'],
        [5, 'redo'],
        [6, 'start'],
        [7, 'update'],
        [8, 'cancel'],
      ],
    );
  }
});

test('iOS local frame child drag preserves structure and cancels an exact-return no-op', () => {
  const page = manifest.pages.find((entry) => entry.id === '5:54');
  const content = manifest.nodes.find((entry) => entry.id === '9:1606');
  const title = manifest.nodes.find((entry) => entry.id === '9:1607');
  assert.equal(title?.parentId, content?.id);

  const localFrame = {
    id: 'local-ios-content',
    pageId: page.id,
    kind: 'frame',
    label: 'Local Content',
    parentId: null,
    x: content.x,
    y: content.y,
    width: content.width,
    height: content.height,
  };
  const localTitle = {
    id: 'local-ios-title',
    pageId: page.id,
    kind: 'text',
    label: 'Local Title',
    parentId: localFrame.id,
    x: title.x,
    y: title.y,
    width: title.width,
    height: title.height,
  };
  const localSibling = {
    id: 'local-ios-icon',
    pageId: page.id,
    kind: 'rectangle',
    label: 'Local Icon',
    parentId: localFrame.id,
    x: content.x + 8,
    y: content.y + 8,
    width: 16,
    height: 16,
  };
  const initialRecords = [localFrame, localTitle, localSibling];
  let records = structuredClone(initialRecords);
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation({
    derive(record) {
      return {
        worldRect: {
          x: record.x,
          y: record.y,
          width: record.width,
          height: record.height,
        },
      };
    },
  });
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        phase: snapshot.phase,
        revision: snapshot.revision,
        parentId: snapshot.record.parentId,
        worldRect: snapshot.derived.worldRect,
      });
      return snapshot.record.width > 0 && snapshot.record.height > 0;
    });
  });

  const interactionId = 'local-object-drag:local-ios-title:21:1';
  const publishTitle = (phase, previousRecord = null) => {
    const current = records.find((entry) => entry.id === localTitle.id);
    return presentation.publish({
      owner: 'local',
      targetId: localTitle.id,
      previousRecord: previousRecord || current,
      record: current,
      source: 'canvas-local-drag',
      kind: 'geometry',
      interactionId,
      phase,
    });
  };
  const applyTitle = (nextTitle) => {
    const previous = records.find((entry) => entry.id === localTitle.id);
    const plan = planImmediateLocalObjectBranchRecords(
      records,
      [{ objectId: localTitle.id, object: nextTitle }],
      recordsEquivalent,
    );
    assert.equal(plan.changes.length, 1);
    records = structuredClone(plan.records);
    return publishTitle('update', previous);
  };

  const historyCursor = 0;
  const history = [structuredClone(records)];
  const persistedPayloads = [];
  publishTitle('start');
  applyTitle(moved(localTitle, 24, 12));
  applyTitle(localTitle);
  publishTitle('cancel');
  history.length = historyCursor;

  assert.deepEqual(records, initialRecords);
  assert.equal(records.find((entry) => entry.id === localTitle.id).parentId, localFrame.id);
  assert.deepEqual(records.find((entry) => entry.id === localFrame.id), localFrame);
  assert.deepEqual(records.find((entry) => entry.id === localSibling.id), localSibling);
  assert.equal(history.length, 0, 'exact-return no-op drops its captured history entry');
  assert.equal(persistedPayloads.length, 0, 'exact-return no-op does not persist');
  assert.equal(
    presentation.guardInteraction({
      interactionId,
      phase: 'update',
      source: 'canvas-local-drag',
    }),
    false,
  );

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.deepEqual(
      events.map(({ revision, phase }) => [revision, phase]),
      [[1, 'start'], [2, 'update'], [3, 'update'], [4, 'cancel']],
    );
    assert.ok(events.every((event) => event.parentId === localFrame.id));
    assert.ok(events.every((event) => event.worldRect.width > 0));
    assert.ok(events.every((event) => event.worldRect.height > 0));
  }
});
