import assert from 'node:assert/strict';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_DEFAULT_BUDGET_MS,
  IMMEDIATE_LOCAL_PRESENTATION_MAX_TRACKED_INTERACTIONS,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  changedImmediatePresentationFields,
  createImmediateLocalPresentation,
  immediateLocalPresentationAccessibilityHint,
  planImmediateLocalObjectBranchRecords,
} from './immediate-local-presentation.js';

test('local branch planning coalesces owner-qualified replacements without changing collection order', () => {
  const first = { id: 'local-a', x: 10, width: 80 };
  const second = { id: 'local-b', x: 20, width: 90 };
  const third = { id: 'local-c', x: 30, width: 100 };
  const nextFirst = { ...first, x: 18 };
  const finalFirst = { ...first, x: 24 };
  const equivalent = (left, right) => (
    left?.id === right?.id
    && left?.x === right?.x
    && left?.width === right?.width
  );

  const plan = planImmediateLocalObjectBranchRecords(
    [first, second, third],
    [
      { objectId: first.id, object: nextFirst },
      { localObjectId: second.id, object: { ...second } },
      { targetId: first.id, record: finalFirst },
      { objectId: 'missing', object: { id: 'missing', x: 1 } },
      { objectId: third.id, object: { id: 'wrong-id', x: 40 } },
    ],
    equivalent,
  );

  assert.deepEqual(plan.records, [finalFirst, second, third]);
  assert.deepEqual(plan.changes, [{
    owner: 'local',
    targetId: first.id,
    previousRecord: first,
    record: finalFirst,
  }]);
  assert.ok(Object.isFrozen(plan));
  assert.ok(Object.isFrozen(plan.records));
  assert.ok(Object.isFrozen(plan.changes));
  assert.ok(plan.changes.every(Object.isFrozen));
});

test('a stable local rectangle resize reaches every canonical surface in one non-blank revision', () => {
  const initial = {
    id: 'local-resize-fixture',
    pageId: 'page-1',
    kind: 'rectangle',
    label: 'Resize fixture',
    x: 120,
    y: 80,
    width: 160,
    height: 96,
  };
  const resized = {
    ...initial,
    width: 224,
    height: 132,
  };
  const plan = planImmediateLocalObjectBranchRecords(
    [initial],
    [{ objectId: initial.id, object: resized }],
    (left, right) => (
      left?.id === right?.id
      && left?.x === right?.x
      && left?.y === right?.y
      && left?.width === right?.width
      && left?.height === right?.height
    ),
  );
  const deliveryOrder = [];
  const deliveredBySurface = new Map();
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
      deliveryOrder.push(surface);
      deliveredBySurface.set(surface, {
        record: snapshot.record,
        revision: snapshot.revision,
        worldRect: snapshot.derived.worldRect,
      });
      return snapshot.record.width > 0 && snapshot.record.height > 0;
    });
  });

  const beforePublish = [...deliveredBySurface];
  const publication = presentation.publish({
    owner: 'local',
    targetId: resized.id,
    previousRecord: initial,
    record: resized,
    relatedChanges: plan.changes,
    source: 'canvas-local-resize',
    kind: 'geometry',
    interactionId: 'local-resize-fixture:7',
    phase: 'update',
  });
  const afterPublish = [...deliveredBySurface];

  assert.deepEqual(beforePublish, []);
  assert.equal(publication.atomic, true);
  assert.equal(publication.snapshot.revision, 1);
  assert.deepEqual(deliveryOrder, IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
  assert.equal(afterPublish.length, IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const delivered = deliveredBySurface.get(surface);
    assert.equal(delivered.revision, publication.snapshot.revision);
    assert.equal(delivered.record, resized);
    assert.deepEqual(delivered.worldRect, {
      x: 120,
      y: 80,
      width: 224,
      height: 132,
    });
  }
  assert.equal(publication.surfaceResults.canvas, true);
  assert.equal(publication.surfaceResults.inspector, true);
  assert.equal(publication.surfaceResults.layers, true);
  assert.equal(publication.surfaceResults.accessibility, true);
});

test('local resize start, update, commit, and cancel stay atomic and non-blank on every surface', () => {
  const initial = {
    id: 'local-resize-lifecycle',
    kind: 'rectangle',
    x: 40,
    y: 60,
    width: 120,
    height: 72,
  };
  const committed = { ...initial, width: 180, height: 108 };
  const cancelledDraft = { ...committed, width: 210, height: 126 };
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        phase: snapshot.phase,
        record: snapshot.record,
        revision: snapshot.revision,
      });
      return snapshot.record.width > 0 && snapshot.record.height > 0;
    });
  });

  presentation.publish({
    owner: 'local',
    targetId: initial.id,
    previousRecord: initial,
    record: initial,
    source: 'canvas-local-resize',
    kind: 'geometry',
    interactionId: 'resize-commit',
    phase: 'start',
  });
  presentation.publish({
    owner: 'local',
    targetId: committed.id,
    previousRecord: initial,
    record: committed,
    source: 'canvas-local-resize',
    kind: 'geometry',
    interactionId: 'resize-commit',
    phase: 'update',
  });
  presentation.publish({
    owner: 'local',
    targetId: committed.id,
    previousRecord: committed,
    record: committed,
    source: 'canvas-local-resize',
    kind: 'geometry',
    interactionId: 'resize-commit',
    phase: 'commit',
  });
  presentation.publish({
    owner: 'local',
    targetId: committed.id,
    previousRecord: committed,
    record: committed,
    source: 'canvas-local-resize',
    kind: 'geometry',
    interactionId: 'resize-cancel',
    phase: 'start',
  });
  presentation.publish({
    owner: 'local',
    targetId: cancelledDraft.id,
    previousRecord: committed,
    record: cancelledDraft,
    source: 'canvas-local-resize',
    kind: 'geometry',
    interactionId: 'resize-cancel',
    phase: 'update',
  });
  presentation.publish({
    owner: 'local',
    targetId: committed.id,
    previousRecord: cancelledDraft,
    record: committed,
    source: 'canvas-local-resize',
    kind: 'geometry',
    interactionId: 'resize-cancel',
    phase: 'cancel',
  });

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const surfaceDeliveries = deliveries.get(surface);
    assert.deepEqual(
      surfaceDeliveries.map(({ revision, phase }) => [revision, phase]),
      [
        [1, 'start'],
        [2, 'update'],
        [3, 'commit'],
        [4, 'start'],
        [5, 'update'],
        [6, 'cancel'],
      ],
    );
    assert.ok(surfaceDeliveries.every(({ record }) => record.width > 0 && record.height > 0));
    assert.equal(surfaceDeliveries[5].record, committed);
  }
});

test('local rotation cancel and undo fan out the restored record in the same revision', () => {
  const initial = {
    id: 'local-rotation-lifecycle',
    type: 'RECTANGLE',
    x: 80,
    y: 96,
    width: 144,
    height: 88,
    rotation: 0,
  };
  const cancelledDraft = { ...initial, rotation: 45 };
  const committed = { ...initial, rotation: 30 };
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        phase: snapshot.phase,
        record: snapshot.record,
        revision: snapshot.revision,
      });
      return snapshot.record.width > 0 && snapshot.record.height > 0;
    });
  });

  for (const edit of [
    {
      previousRecord: initial,
      record: initial,
      interactionId: 'rotate-cancel',
      phase: 'start',
    },
    {
      previousRecord: initial,
      record: cancelledDraft,
      interactionId: 'rotate-cancel',
      phase: 'update',
    },
    {
      previousRecord: cancelledDraft,
      record: initial,
      interactionId: 'rotate-cancel',
      phase: 'cancel',
    },
    {
      previousRecord: initial,
      record: initial,
      interactionId: 'rotate-commit',
      phase: 'start',
    },
    {
      previousRecord: initial,
      record: committed,
      interactionId: 'rotate-commit',
      phase: 'update',
    },
    {
      previousRecord: committed,
      record: committed,
      interactionId: 'rotate-commit',
      phase: 'commit',
    },
    {
      previousRecord: committed,
      record: initial,
      interactionId: 'rotate-commit',
      phase: 'undo',
    },
  ]) {
    presentation.publish({
      owner: 'document',
      targetId: initial.id,
      source: 'canvas-rotate',
      kind: 'geometry',
      ...edit,
    });
  }

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const surfaceDeliveries = deliveries.get(surface);
    assert.deepEqual(
      surfaceDeliveries.map(({ revision, phase, record }) => [
        revision,
        phase,
        record.rotation,
      ]),
      [
        [1, 'start', 0],
        [2, 'update', 45],
        [3, 'cancel', 0],
        [4, 'start', 0],
        [5, 'update', 30],
        [6, 'commit', 30],
        [7, 'undo', 0],
      ],
    );
    assert.ok(surfaceDeliveries.every(({ record }) => record.width > 0 && record.height > 0));
  }
});

test('native document resize publishes root and constrained descendants atomically through cancel, commit, and undo', () => {
  const initial = {
    id: 'local-node-native-resize',
    pageId: 'page-1',
    type: 'FRAME',
    name: 'Native resize fixture',
    x: 100,
    y: 80,
    width: 200,
    height: 120,
  };
  const initialChild = {
    id: 'native-resize-child',
    pageId: 'page-1',
    parentId: initial.id,
    type: 'RECTANGLE',
    x: 24,
    y: 20,
    width: 80,
    height: 40,
  };
  const cancelled = { ...initial, width: 260, height: 156 };
  const cancelledChild = { ...initialChild, x: 31.2, y: 26, width: 104, height: 52 };
  const committed = { ...initial, width: 240, height: 144 };
  const committedChild = { ...initialChild, x: 28.8, y: 24, width: 96, height: 48 };
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        phase: snapshot.phase,
        record: snapshot.record,
        relatedIds: snapshot.recordChanges.map((change) => change.targetId),
        revision: snapshot.revision,
      });
      return snapshot.record.width > 0
        && snapshot.record.height > 0
        && snapshot.records.every((record) => record.width > 0 && record.height > 0);
    });
  });

  for (const edit of [
    {
      previousRecord: initial,
      record: initial,
      interactionId: 'native-resize-cancel',
      phase: 'start',
    },
    {
      previousRecord: initial,
      record: cancelled,
      relatedChanges: [{
        owner: 'document',
        targetId: initialChild.id,
        previousRecord: initialChild,
        record: cancelledChild,
      }],
      interactionId: 'native-resize-cancel',
      phase: 'update',
    },
    {
      previousRecord: cancelled,
      record: initial,
      relatedChanges: [{
        owner: 'document',
        targetId: initialChild.id,
        previousRecord: cancelledChild,
        record: initialChild,
      }],
      interactionId: 'native-resize-cancel',
      phase: 'cancel',
    },
    {
      previousRecord: initial,
      record: initial,
      interactionId: 'native-resize-commit',
      phase: 'start',
    },
    {
      previousRecord: initial,
      record: committed,
      relatedChanges: [{
        owner: 'document',
        targetId: initialChild.id,
        previousRecord: initialChild,
        record: committedChild,
      }],
      interactionId: 'native-resize-commit',
      phase: 'update',
    },
    {
      previousRecord: committed,
      record: committed,
      interactionId: 'native-resize-commit',
      phase: 'commit',
    },
    {
      previousRecord: committed,
      record: initial,
      relatedChanges: [{
        owner: 'document',
        targetId: initialChild.id,
        previousRecord: committedChild,
        record: initialChild,
      }],
      interactionId: 'native-resize-commit',
      phase: 'undo',
    },
  ]) {
    presentation.publish({
      owner: 'document',
      targetId: initial.id,
      source: 'canvas-native-resize',
      kind: 'geometry',
      ...edit,
    });
  }

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const surfaceDeliveries = deliveries.get(surface);
    assert.deepEqual(
      surfaceDeliveries.map(({ revision, phase, record }) => [
        revision,
        phase,
        record.width,
        record.height,
      ]),
      [
        [1, 'start', 200, 120],
        [2, 'update', 260, 156],
        [3, 'cancel', 200, 120],
        [4, 'start', 200, 120],
        [5, 'update', 240, 144],
        [6, 'commit', 240, 144],
        [7, 'undo', 200, 120],
      ],
    );
    assert.deepEqual(surfaceDeliveries[1].relatedIds, [initial.id, initialChild.id]);
    assert.deepEqual(surfaceDeliveries[2].relatedIds, [initial.id, initialChild.id]);
    assert.deepEqual(surfaceDeliveries[4].relatedIds, [initial.id, initialChild.id]);
    assert.deepEqual(surfaceDeliveries[6].relatedIds, [initial.id, initialChild.id]);
  }
});

test('the iOS Content padding edit publishes one revisioned snapshot to every visible surface', () => {
  const calls = [];
  let derives = 0;
  const presentation = createImmediateLocalPresentation({
    derive(record, metadata) {
      derives += 1;
      return {
        rect: {
          x: record.x,
          y: record.y,
          width: record.width,
          height: record.height,
        },
        sourceRevision: metadata.sourceRevision,
      };
    },
    now: () => 42,
  });
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      calls.push({ surface, snapshot });
      return true;
    });
  });
  const record = {
    id: '9:1606',
    name: 'Content',
    pageId: '5:54',
    x: 13806,
    y: 1124,
    width: 273,
    height: 92,
    layoutMode: 'VERTICAL',
    itemSpacing: 2,
    paddingTop: 16,
    paddingRight: 16,
    paddingBottom: 16,
    paddingLeft: 24,
  };
  const childRecord = {
    id: '9:1607',
    name: 'Child',
    x: 13830,
    y: 1140,
    width: 80,
    height: 24,
  };

  const publication = presentation.publish({
    owner: 'document',
    targetId: record.id,
    relatedTargetIds: [record.id, '9:1607', '9:1607'],
    previousRecord: { ...record, paddingLeft: 16 },
    relatedChanges: [
      {
        owner: 'document',
        targetId: childRecord.id,
        previousRecord: { ...childRecord, x: 13822 },
        record: childRecord,
      },
    ],
    record,
    source: 'canvas-padding',
    kind: 'layout',
    sourceRevision: 17,
    changedFields: ['paddingLeft', 'paddingLeft'],
  });

  assert.equal(derives, 1);
  assert.deepEqual(
    calls.map(({ surface }) => surface),
    ['canvas', 'selection', 'layers', 'inspector', 'accessibility'],
  );
  assert.equal(calls.length, 5);
  calls.forEach(({ snapshot }) => assert.equal(snapshot, publication.snapshot));
  assert.equal(publication.snapshot.revision, 1);
  assert.equal(publication.snapshot.sourceRevision, 17);
  assert.equal(publication.snapshot.record, record);
  assert.deepEqual(publication.snapshot.relatedTargetIds, ['9:1606', '9:1607']);
  assert.deepEqual(publication.snapshot.relatedRecords, [record, childRecord]);
  assert.equal(publication.snapshot.recordChanges.length, 2);
  assert.deepEqual(
    publication.snapshot.recordChanges.map(({ owner, targetId, changedFields }) => ({
      owner,
      targetId,
      changedFields,
    })),
    [
      { owner: 'document', targetId: '9:1606', changedFields: ['paddingLeft'] },
      { owner: 'document', targetId: '9:1607', changedFields: ['x'] },
    ],
  );
  assert.ok(Object.isFrozen(publication.snapshot.recordChanges));
  assert.ok(publication.snapshot.recordChanges.every(Object.isFrozen));
  assert.deepEqual(publication.snapshot.changedFields, ['paddingLeft']);
  assert.deepEqual(publication.snapshot.derived.rect, {
    x: 13806,
    y: 1124,
    width: 273,
    height: 92,
  });
  assert.equal(publication.snapshot.at, 42);
});

test('publication completes in the input turn, coalesces duplicate records, and leaves viewport state untouched', () => {
  const order = [];
  const viewport = { scale: 1.25, panX: -320, panY: 84 };
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, () => order.push(surface));
  });
  const record = { id: 'vector-1', points: [{ x: 12, y: 18 }] };

  order.push('before');
  const first = presentation.publish({
    owner: 'local',
    targetId: record.id,
    record,
    source: 'canvas-pen-point',
    kind: 'vector',
  });
  order.push('after');
  const second = presentation.publish({
    owner: 'local',
    targetId: record.id,
    record,
    source: 'canvas-pen-point',
    kind: 'vector',
  });

  assert.deepEqual(order, [
    'before',
    ...IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    'after',
  ]);
  assert.equal(second, first);
  const related = { id: 'vector-child', points: [] };
  const third = presentation.publish({
    owner: 'local',
    targetId: record.id,
    record,
    relatedRecords: [related],
    source: 'canvas-pen-point',
    kind: 'vector',
  });
  assert.notEqual(third, first);
  assert.equal(third.snapshot.revision, 2);
  assert.deepEqual(third.snapshot.relatedTargetIds, ['vector-1', 'vector-child']);
  assert.equal(presentation.getRevision(), 2);
  assert.deepEqual(viewport, { scale: 1.25, panX: -320, panY: 84 });
});

test('rapid mixed inspector and canvas edits publish every revision atomically in deterministic order', () => {
  const presentation = createImmediateLocalPresentation();
  const snapshotsByRevision = new Map();
  const surfaceRevisions = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      const knownSnapshot = snapshotsByRevision.get(snapshot.revision);
      if (knownSnapshot) {
        assert.equal(snapshot, knownSnapshot);
      } else {
        snapshotsByRevision.set(snapshot.revision, snapshot);
      }
      surfaceRevisions.get(surface).push(snapshot.revision);
      return true;
    });
  });

  for (let index = 1; index <= 250; index += 1) {
    const owner = index % 2 ? 'document' : 'local';
    const source = index % 2 ? 'inspector-continuous' : 'canvas-resize';
    const record = {
      id: `${owner}-${index}`,
      x: index,
      width: 100 + index,
    };
    const publication = presentation.publish({
      owner,
      targetId: record.id,
      previousRecord: { ...record, x: index - 1 },
      record,
      source,
      kind: 'geometry',
    });
    assert.equal(publication.snapshot.revision, index);
    assert.equal(publication.snapshot.source, source);
    assert.equal(publication.superseded, false);
    assert.equal(publication.atomic, true);
  }

  const expectedRevisions = Array.from({ length: 250 }, (_, index) => index + 1);
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    assert.deepEqual(surfaceRevisions.get(surface), expectedRevisions);
  });
  assert.equal(presentation.getRevision(), 250);
  assert.equal(presentation.getSnapshot(), snapshotsByRevision.get(250));
});

test('the presenter measures a bounded total and per-sink latency contract without splitting atomic delivery', () => {
  let clock = 0;
  const events = [];
  const presentation = createImmediateLocalPresentation({
    latencyBudgetMs: 8,
    now: () => clock,
    onInstrumentation(event, metrics) {
      events.push({ event, metrics });
    },
  });
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      clock += surface === 'canvas' && snapshot.record.slow ? 10 : 1;
      return true;
    });
  });

  const fast = presentation.publish({
    targetId: 'fast',
    record: { id: 'fast', slow: false },
    source: 'canvas-drag',
  });
  assert.equal(fast.atomic, true);
  assert.equal(fast.timing.durationMs, 5);
  assert.equal(fast.timing.withinBudget, true);
  assert.equal(fast.timing.budgetMs, 8);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(fast.timing.surfaceTimings)
        .map(([surface, timing]) => [surface, timing.durationMs]),
    ),
    Object.fromEntries(IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, 1])),
  );

  const slow = presentation.publish({
    targetId: 'slow',
    record: { id: 'slow', slow: true },
    source: 'inspector-continuous',
  });
  assert.equal(slow.atomic, true);
  assert.equal(slow.timing.durationMs, 14);
  assert.equal(slow.timing.withinBudget, false);
  assert.equal(events.length, 2);
  assert.equal(events[1].event.kind, 'publication');
  assert.equal(events[1].event.publication, slow);
  assert.deepEqual(
    {
      publicationCount: presentation.getInstrumentation().publicationCount,
      budgetBreachCount: presentation.getInstrumentation().budgetBreachCount,
      maxDurationMs: presentation.getInstrumentation().maxDurationMs,
    },
    {
      publicationCount: 2,
      budgetBreachCount: 1,
      maxDurationMs: 14,
    },
  );
});

test('cancel and undo terminal phases preempt active bursts and suppress stale updates', () => {
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const initialRecord = { id: 'node-1', x: 0 };
  const dragRecord = { id: 'node-1', x: 20 };
  const cancelRecord = { id: 'node-1', x: 0 };
  const undoRecord = { id: 'node-1', x: -10 };
  const redoRecord = { id: 'node-1', x: 0 };
  let cancelPublication = null;
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push([snapshot.revision, snapshot.phase]);
      if (surface === 'canvas' && snapshot.revision === 2) {
        cancelPublication = presentation.publish({
          targetId: cancelRecord.id,
          previousRecord: dragRecord,
          record: cancelRecord,
          interactionId: 'drag-1',
          phase: 'cancel',
          source: 'canvas-drag-cancel',
        });
      }
      return true;
    });
  });

  presentation.publish({
    targetId: initialRecord.id,
    record: initialRecord,
    interactionId: 'drag-1',
    phase: 'start',
    source: 'canvas-drag',
  });
  const dragPublication = presentation.publish({
    targetId: dragRecord.id,
    previousRecord: initialRecord,
    record: dragRecord,
    interactionId: 'drag-1',
    phase: 'update',
    source: 'canvas-drag',
  });
  assert.equal(dragPublication, cancelPublication);
  assert.equal(cancelPublication.snapshot.revision, 3);
  assert.equal(cancelPublication.snapshot.phase, 'cancel');

  const staleAfterCancel = presentation.publish({
    targetId: dragRecord.id,
    previousRecord: cancelRecord,
    record: dragRecord,
    interactionId: 'drag-1',
    phase: 'update',
    source: 'canvas-drag',
  });
  assert.equal(staleAfterCancel, cancelPublication);
  assert.equal(presentation.getRevision(), 3);

  const undoPublication = presentation.publish({
    targetId: undoRecord.id,
    previousRecord: cancelRecord,
    record: undoRecord,
    interactionId: 'drag-1',
    phase: 'undo',
    source: 'history-undo',
  });
  const staleAfterUndo = presentation.publish({
    targetId: dragRecord.id,
    previousRecord: undoRecord,
    record: dragRecord,
    interactionId: 'drag-1',
    phase: 'update',
    source: 'inspector-continuous',
  });
  assert.equal(staleAfterUndo, undoPublication);

  const redoPublication = presentation.publish({
    targetId: redoRecord.id,
    previousRecord: undoRecord,
    record: redoRecord,
    interactionId: 'drag-1',
    phase: 'redo',
    source: 'history-redo',
  });
  assert.equal(redoPublication.snapshot.revision, 5);
  assert.equal(presentation.getInstrumentation().suppressedCount, 2);
  assert.equal(presentation.getInstrumentation().trackedTerminalInteractionCount, 1);
  assert.deepEqual(deliveries.get('canvas'), [
    [1, 'start'],
    [2, 'update'],
    [3, 'cancel'],
    [4, 'undo'],
    [5, 'redo'],
  ]);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES.slice(1)) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start'],
      [3, 'cancel'],
      [4, 'undo'],
      [5, 'redo'],
    ]);
  }

  const restarted = presentation.publish({
    targetId: redoRecord.id,
    record: redoRecord,
    interactionId: 'drag-1',
    phase: 'start',
    source: 'canvas-drag',
  });
  const restartedUpdate = presentation.publish({
    targetId: dragRecord.id,
    previousRecord: redoRecord,
    record: dragRecord,
    interactionId: 'drag-1',
    phase: 'update',
    source: 'canvas-drag',
  });
  assert.equal(restarted.snapshot.revision, 6);
  assert.equal(restartedUpdate.snapshot.revision, 7);
});

test('terminal interaction tracking remains bounded', () => {
  const presentation = createImmediateLocalPresentation();
  for (let index = 0; index < IMMEDIATE_LOCAL_PRESENTATION_MAX_TRACKED_INTERACTIONS + 12; index += 1) {
    presentation.publish({
      targetId: `node-${index}`,
      record: { id: `node-${index}` },
      interactionId: `interaction-${index}`,
      phase: 'cancel',
    });
  }
  assert.equal(
    presentation.getInstrumentation().trackedTerminalInteractionCount,
    IMMEDIATE_LOCAL_PRESENTATION_MAX_TRACKED_INTERACTIONS,
  );
  assert.equal(
    presentation.getInstrumentation().latencyBudgetMs,
    IMMEDIATE_LOCAL_PRESENTATION_DEFAULT_BUDGET_MS,
  );
});

test('the shared interaction guard rejects stale updates before mutation and reopens only after start publication', () => {
  const presentation = createImmediateLocalPresentation();
  const record = { id: 'guarded-node', x: 0 };

  assert.equal(presentation.guardInteraction({}), true);
  assert.equal(presentation.guardInteraction({
    interactionId: 'guarded-drag',
    phase: 'update',
  }), true);

  presentation.publish({
    targetId: record.id,
    record,
    interactionId: 'guarded-drag',
    phase: 'cancel',
    source: 'canvas-drag-cancel',
  });

  assert.equal(presentation.guardInteraction({
    interactionId: 'guarded-drag',
    phase: 'update',
    source: 'canvas-drag',
  }), false);
  assert.equal(presentation.getInstrumentation().suppressedCount, 1);
  assert.equal(presentation.guardInteraction({
    interactionId: 'guarded-drag',
    phase: 'start',
  }), true);
  assert.equal(
    presentation.guardInteraction({
      interactionId: 'guarded-drag',
      phase: 'update',
    }),
    false,
    'checking start eligibility must not reopen an interaction before start is published',
  );

  presentation.publish({
    targetId: record.id,
    record,
    interactionId: 'guarded-drag',
    phase: 'start',
    source: 'canvas-drag',
  });
  assert.equal(presentation.guardInteraction({
    interactionId: 'guarded-drag',
    phase: 'update',
  }), true);
});

test('a reentrant newer edit preempts remaining old-snapshot sinks in the same call stack', () => {
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const firstRecord = { id: 'node-1', x: 10 };
  const secondRecord = { id: 'node-1', x: 20 };
  let nestedPublication = null;
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push(snapshot.revision);
      if (surface === 'canvas' && snapshot.revision === 1) {
        nestedPublication = presentation.publish({
          owner: 'document',
          targetId: secondRecord.id,
          previousRecord: firstRecord,
          record: secondRecord,
          source: 'canvas-drag',
        });
      }
      return true;
    });
  });

  const outerPublication = presentation.publish({
    owner: 'document',
    targetId: firstRecord.id,
    previousRecord: { ...firstRecord, x: 0 },
    record: firstRecord,
    source: 'inspector-continuous',
  });

  assert.equal(outerPublication, nestedPublication);
  assert.equal(outerPublication.snapshot.revision, 2);
  assert.equal(presentation.getSnapshot(), outerPublication.snapshot);
  assert.equal(presentation.getSnapshot().record, secondRecord);
  assert.deepEqual(deliveries.get('canvas'), [1, 2]);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES.slice(1)) {
    assert.deepEqual(deliveries.get(surface), [2]);
  }
});

test('a newer edit raised during derivation supersedes the uncommitted candidate atomically', () => {
  const outerRecord = { id: 'node-outer', x: 10 };
  const innerRecord = { id: 'node-inner', x: 20 };
  const deliveredRecords = [];
  let nestedPublication = null;
  let nested = false;
  let presentation;
  presentation = createImmediateLocalPresentation({
    derive(record) {
      if (record === outerRecord && !nested) {
        nested = true;
        nestedPublication = presentation.publish({
          owner: 'document',
          targetId: innerRecord.id,
          record: innerRecord,
          source: 'canvas-drag',
        });
      }
      return { x: record.x };
    },
  });
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveredRecords.push([surface, snapshot.record]);
      return true;
    });
  });

  const outerPublication = presentation.publish({
    owner: 'document',
    targetId: outerRecord.id,
    record: outerRecord,
    source: 'inspector-continuous',
  });

  assert.equal(outerPublication, nestedPublication);
  assert.equal(outerPublication.snapshot.revision, 1);
  assert.equal(outerPublication.snapshot.record, innerRecord);
  assert.equal(presentation.getRevision(), 1);
  assert.equal(presentation.getSnapshot(), outerPublication.snapshot);
  assert.deepEqual(
    deliveredRecords,
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, innerRecord]),
  );
});

test('a newer edit raised during failed-sink retry cannot be overwritten by the stale retry', () => {
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const firstRecord = { id: 'node-1', width: 100 };
  const secondRecord = { id: 'node-1', width: 140 };
  let firstCanvasAttempts = 0;
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push(snapshot.revision);
      if (surface === 'canvas' && snapshot.revision === 1) {
        firstCanvasAttempts += 1;
        if (firstCanvasAttempts === 1) {
          return false;
        }
        presentation.publish({
          owner: 'document',
          targetId: secondRecord.id,
          previousRecord: firstRecord,
          record: secondRecord,
          source: 'canvas-resize',
        });
      }
      return true;
    });
  });
  const firstEdit = {
    owner: 'document',
    targetId: firstRecord.id,
    previousRecord: { ...firstRecord, width: 80 },
    record: firstRecord,
    source: 'inspector-continuous',
  };

  const failed = presentation.publish(firstEdit);
  assert.equal(failed.surfaceResults.canvas, false);
  const retry = presentation.publish(firstEdit);

  assert.equal(retry.snapshot.revision, 2);
  assert.equal(retry.snapshot.record, secondRecord);
  assert.equal(retry.superseded, false);
  assert.equal(presentation.getRevision(), 2);
  assert.equal(presentation.getSnapshot(), retry.snapshot);
  assert.deepEqual(deliveries.get('canvas'), [1, 1, 2]);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES.slice(1)) {
    assert.deepEqual(deliveries.get(surface), [1, 2]);
  }
});

test('mixed document and local changes retain owner-qualified identities and per-record deltas', () => {
  const presentation = createImmediateLocalPresentation();
  const documentRecord = { id: 'shared-id', x: 20, width: 100 };
  const localRecord = { id: 'shared-id', x: 40, width: 80 };
  const publication = presentation.publish({
    owner: 'document',
    targetId: documentRecord.id,
    previousRecord: { ...documentRecord, x: 10 },
    record: documentRecord,
    relatedChanges: [
      {
        owner: 'local',
        targetId: localRecord.id,
        previousRecord: { ...localRecord, width: 60 },
        record: localRecord,
      },
    ],
  });

  assert.deepEqual(
    publication.snapshot.recordChanges.map(({ owner, targetId, changedFields }) => ({
      owner,
      targetId,
      changedFields,
    })),
    [
      { owner: 'document', targetId: 'shared-id', changedFields: ['x'] },
      { owner: 'local', targetId: 'shared-id', changedFields: ['width'] },
    ],
  );
  assert.deepEqual(publication.snapshot.relatedTargetIds, ['shared-id']);
  assert.equal(publication.snapshot.recordChanges[0].record, documentRecord);
  assert.equal(publication.snapshot.recordChanges[1].record, localRecord);
});

test('unqualified related records do not reclassify explicit mixed owners or hide distinct same-ID records', () => {
  for (const owner of ['document', 'local']) {
    const otherOwner = owner === 'document' ? 'local' : 'document';
    const primary = { id: 'primary', opacity: 0.4 };
    const related = { id: 'related', opacity: 0.5 };
    const sameIdFallback = { id: 'related', opacity: 0.6 };
    const presentation = createImmediateLocalPresentation();
    const publication = presentation.publish({
      owner, targetId: primary.id, record: primary,
      relatedChanges: [{ owner: otherOwner, targetId: related.id,
        previousRecord: { ...related, opacity: 1 }, record: related }],
      relatedRecords: [primary, related, sameIdFallback],
    });
    assert.deepEqual(publication.snapshot.recordChanges.map(change => [change.owner, change.record]), [
      [owner, primary], [otherOwner, related], [owner, sameIdFallback],
    ]);
    assert.deepEqual(publication.snapshot.recordChanges[1].changedFields, ['opacity']);
    assert.equal(publication.snapshot.recordChanges[2].record, sameIdFallback,
      'An explicit record in another domain must not suppress a distinct fallback just because IDs match');
  }
});

test('surface failures are isolated and field comparison stays serialization-free', () => {
  const failures = [];
  let canvasAttempts = 0;
  let layerAttempts = 0;
  let inspectorAttempts = 0;
  const presentation = createImmediateLocalPresentation({
    onListenerError(error, surface) {
      failures.push([error.message, surface]);
    },
  });
  presentation.subscribe('canvas', () => {
    canvasAttempts += 1;
    if (canvasAttempts === 1) {
      throw new Error('preview missing');
    }
    return true;
  });
  presentation.subscribe('layers', () => {
    layerAttempts += 1;
    return layerAttempts > 1;
  });
  presentation.subscribe('inspector', () => {
    inspectorAttempts += 1;
    return true;
  });

  const record = { id: 'radius-1', cornerRadius: 12 };
  const publication = presentation.publish({
    targetId: 'radius-1',
    record,
  });

  assert.deepEqual(failures, [['preview missing', 'canvas']]);
  assert.equal(publication.surfaceResults.canvas, false);
  assert.equal(publication.surfaceResults.layers, false);
  assert.equal(publication.surfaceResults.selection, true);
  assert.equal(publication.surfaceResults.accessibility, true);
  const retry = presentation.publish({
    targetId: 'radius-1',
    record,
  });
  assert.equal(retry.snapshot, publication.snapshot);
  assert.equal(retry.snapshot.revision, 1);
  assert.equal(retry.surfaceResults.canvas, true);
  assert.equal(retry.surfaceResults.layers, true);
  assert.equal(canvasAttempts, 2);
  assert.equal(layerAttempts, 2);
  assert.equal(inspectorAttempts, 1);
  const paints = [{ type: 'SOLID' }];
  assert.deepEqual(
    changedImmediatePresentationFields(
      { id: 'node-1', x: 1, fills: paints },
      { id: 'node-1', x: 2, fills: paints, width: 20 },
    ),
    ['x', 'width'],
  );
});

test('accessibility consumes the same record and derived geometry as visible surfaces', () => {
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
  const geometryPublication = presentation.publish({
    targetId: 'shape-1',
    record: {
      id: 'shape-1',
      name: 'Metric item',
      x: 10.125,
      y: 20,
      width: 346.67,
      height: 90,
    },
    source: 'canvas-resize',
    kind: 'geometry',
  });
  assert.equal(
    immediateLocalPresentationAccessibilityHint(geometryPublication.snapshot),
    'Metric item. geometry updated. x 10.13, y 20, width 346.67, height 90',
  );

  const appearancePublication = presentation.publish({
    targetId: 'shape-1',
    record: {
      id: 'shape-1',
      name: 'Metric item',
      x: 10.125,
      y: 20,
      width: 346.67,
      height: 90,
      cornerRadius: 12,
    },
    source: 'canvas-corner-radius',
    kind: 'appearance',
    changedFields: ['cornerRadius'],
  });
  assert.equal(
    immediateLocalPresentationAccessibilityHint(appearancePublication.snapshot),
    'Metric item. appearance updated. corner radius 12',
  );
});
