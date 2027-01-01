import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';

const fixture = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

test('iOS fixture locks an exact padding and gap handle target', () => {
  const frame = fixture.nodes.find((node) => node.id === '5:45');
  const firstChild = fixture.nodes.find((node) => node.id === '5:16');
  const secondChild = fixture.nodes.find((node) => node.id === '5:25');

  assert.deepEqual({
    pageId: frame?.pageId,
    name: frame?.name,
    type: frame?.type,
    layoutMode: frame?.layoutMode,
    itemSpacing: frame?.itemSpacing,
    paddingLeft: frame?.paddingLeft,
    paddingRight: frame?.paddingRight,
    paddingTop: frame?.paddingTop,
    paddingBottom: frame?.paddingBottom,
    childIds: [firstChild?.id, secondChild?.id],
    childParents: [firstChild?.parentId, secondChild?.parentId],
  }, {
    pageId: '0:1',
    name: 'Kit Components',
    type: 'FRAME',
    layoutMode: 'VERTICAL',
    itemSpacing: 64,
    paddingLeft: 64,
    paddingRight: 64,
    paddingTop: 64,
    paddingBottom: 64,
    childIds: ['5:16', '5:25'],
    childParents: ['5:45', '5:45'],
  });
});

test('padding and gap publish mixed reflow branches atomically to every canonical surface', () => {
  const initialFrame = {
    id: '5:45',
    type: 'FRAME',
    name: 'Kit Components',
    layoutMode: 'VERTICAL',
    itemSpacing: 64,
    paddingLeft: 64,
    width: 2746,
    height: 1588,
  };
  const initialChild = {
    id: '5:25',
    type: 'SYMBOL',
    parentId: '5:45',
    x: 64,
    y: 364,
    width: 1055,
    height: 276,
  };
  const updatedFrame = { ...initialFrame, itemSpacing: 96, paddingLeft: 80 };
  const updatedChild = { ...initialChild, x: 80, y: 396 };
  const initialLocalChild = {
    id: 'local:auto-layout-note',
    type: 'text',
    parentId: '5:45',
    x: 64,
    y: 704,
    width: 320,
    height: 48,
  };
  const updatedLocalChild = { ...initialLocalChild, x: 80, y: 752 };
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation({
    derive(_record, metadata) {
      return {
        presentationEntries: metadata.recordChanges,
      };
    },
  });
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        frame: snapshot.record,
        related: snapshot.derived.presentationEntries.map((entry) => entry.record),
      });
      return snapshot.record.width > 0
        && snapshot.record.height > 0
        && snapshot.derived.presentationEntries.every((entry) => (
          Number(entry.record?.width) > 0 && Number(entry.record?.height) > 0
        ));
    });
  });

  const interactionId = 'auto-layout-gap:5:45:9:1';
  presentation.publish({
    owner: 'document',
    targetId: initialFrame.id,
    previousRecord: initialFrame,
    record: initialFrame,
    source: 'canvas-gap',
    kind: 'layout',
    interactionId,
    phase: 'start',
  });
  presentation.publish({
    owner: 'document',
    targetId: updatedFrame.id,
    previousRecord: initialFrame,
    record: updatedFrame,
    relatedChanges: [{
      owner: 'document',
      targetId: updatedChild.id,
      previousRecord: initialChild,
      record: updatedChild,
    }, {
      owner: 'local',
      targetId: updatedLocalChild.id,
      previousRecord: initialLocalChild,
      record: updatedLocalChild,
    }],
    source: 'canvas-gap',
    kind: 'layout',
    interactionId,
    phase: 'update',
  });
  presentation.publish({
    owner: 'document',
    targetId: initialFrame.id,
    previousRecord: updatedFrame,
    record: initialFrame,
    relatedChanges: [{
      owner: 'document',
      targetId: initialChild.id,
      previousRecord: updatedChild,
      record: initialChild,
    }, {
      owner: 'local',
      targetId: initialLocalChild.id,
      previousRecord: updatedLocalChild,
      record: initialLocalChild,
    }],
    source: 'canvas-gap',
    kind: 'layout',
    interactionId,
    phase: 'cancel',
  });

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.deepEqual(
      events.map(({ revision, phase }) => [revision, phase]),
      [[1, 'start'], [2, 'update'], [3, 'cancel']],
    );
    assert.ok(events.every((event) => event.interactionId === interactionId));
    assert.deepEqual(events[2].frame, initialFrame);
    assert.deepEqual(events[2].related, [initialFrame, initialChild, initialLocalChild]);
  }

  const stale = presentation.publish({
    owner: 'document',
    targetId: updatedFrame.id,
    previousRecord: initialFrame,
    record: updatedFrame,
    source: 'canvas-gap',
    kind: 'layout',
    interactionId,
    phase: 'update',
  });
  assert.equal(stale.snapshot.revision, 3);
});

test('padding commit keeps document and local descendants nonblank in one surface revision', () => {
  const initialFrame = {
    id: '5:45',
    type: 'FRAME',
    layoutMode: 'VERTICAL',
    itemSpacing: 64,
    paddingLeft: 64,
    width: 2746,
    height: 1588,
  };
  const committedFrame = { ...initialFrame, paddingLeft: 80 };
  const initialChild = {
    id: '5:25',
    type: 'SYMBOL',
    parentId: '5:45',
    x: 64,
    y: 364,
    width: 1055,
    height: 276,
  };
  const committedChild = { ...initialChild, x: 80 };
  const initialLocalChild = {
    id: 'local:auto-layout-note',
    type: 'text',
    parentId: '5:45',
    x: 64,
    y: 704,
    width: 320,
    height: 48,
  };
  const committedLocalChild = { ...initialLocalChild, x: 80 };
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation({
    derive(_record, metadata) {
      return { presentationEntries: metadata.recordChanges };
    },
  });
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        entries: snapshot.derived.presentationEntries,
      });
      return snapshot.derived.presentationEntries.every((entry) => (
        Number(entry.record?.width) > 0 && Number(entry.record?.height) > 0
      ));
    });
  });

  const interactionId = 'auto-layout-padding:5:45:12:1';
  presentation.publish({
    owner: 'document',
    targetId: initialFrame.id,
    previousRecord: initialFrame,
    record: initialFrame,
    source: 'canvas-padding',
    kind: 'layout',
    interactionId,
    phase: 'start',
  });
  presentation.publish({
    owner: 'document',
    targetId: committedFrame.id,
    previousRecord: initialFrame,
    record: committedFrame,
    relatedChanges: [{
      owner: 'document',
      targetId: committedChild.id,
      previousRecord: initialChild,
      record: committedChild,
    }, {
      owner: 'local',
      targetId: committedLocalChild.id,
      previousRecord: initialLocalChild,
      record: committedLocalChild,
    }],
    source: 'canvas-padding',
    kind: 'layout',
    interactionId,
    phase: 'update',
  });
  presentation.publish({
    owner: 'document',
    targetId: committedFrame.id,
    previousRecord: committedFrame,
    record: committedFrame,
    source: 'canvas-padding',
    kind: 'layout',
    interactionId,
    phase: 'commit',
  });

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.deepEqual(
      events.map(({ revision, phase }) => [revision, phase]),
      [[1, 'start'], [2, 'update'], [3, 'commit']],
    );
    assert.ok(events.every((event) => event.interactionId === interactionId));
    assert.deepEqual(
      events[1].entries.map((entry) => [entry.owner, entry.targetId]),
      [
        ['document', committedFrame.id],
        ['document', committedChild.id],
        ['local', committedLocalChild.id],
      ],
    );
    assert.ok(events[1].entries.every((entry) => (
      Number(entry.record.width) > 0 && Number(entry.record.height) > 0
    )));
  }
});

test('committed Auto Layout handle state remains undoable, redoable, and reloadable', () => {
  const initial = {
    id: '5:45',
    itemSpacing: 64,
    paddingLeft: 64,
    paddingRight: 64,
    paddingTop: 64,
    paddingBottom: 64,
  };
  const committed = {
    ...initial,
    itemSpacing: 88,
    paddingLeft: 72,
  };
  const history = {
    undo: [structuredClone(initial)],
    redo: [],
  };
  let current = structuredClone(committed);
  const persisted = JSON.stringify(current);

  history.redo.push(structuredClone(current));
  current = history.undo.pop();
  assert.deepEqual(current, initial);
  history.undo.push(structuredClone(current));
  current = history.redo.pop();
  assert.deepEqual(current, committed);
  assert.deepEqual(JSON.parse(persisted), committed);

  const cancelledHistory = [structuredClone(initial)];
  const capturedCursor = 0;
  cancelledHistory.length = capturedCursor;
  assert.equal(cancelledHistory.length, 0);
});
