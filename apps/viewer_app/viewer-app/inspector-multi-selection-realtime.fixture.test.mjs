import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createImmediateLocalPresentation,
  immediateLocalPresentationAccessibilityHint,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { createTextInspectorPresentationLifecycle } from './text-inspector-presentation-lifecycle.js';
import { createInstalledAppearanceHarness, observeInstalledAppearancePresentation } from './inspector-appearance-native-test-support.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(here, '..');
const viewerSource = fs.readFileSync(path.join(viewerRoot, 'viewer-app.js'), 'utf8');
const videosManifest = JSON.parse(fs.readFileSync(
  path.join(viewerRoot, '../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json'),
  'utf8',
));

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `missing source marker: ${start}`);
  assert.ok(endIndex > startIndex, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function fixturePeers() {
  return ['897:4059', '897:4063', '897:4067'].map((id) => {
    const node = videosManifest.nodes.find((candidate) => candidate.id === id);
    assert.ok(node, `Videos fixture must retain ${id}`);
    return Object.freeze({ ...node, opacity: Number(node.opacity ?? 1) });
  });
}

function mixedFixtureRecords() {
  const documentRecord = fixturePeers()[0];
  const localRecord = Object.freeze({
    id: 'local:videos:897:4059',
    pageId: documentRecord.pageId,
    kind: 'rectangle',
    type: 'RECTANGLE',
    name: 'left local overlay',
    x: documentRecord.x + documentRecord.width + 24,
    y: documentRecord.y,
    width: documentRecord.width,
    height: documentRecord.height,
    opacity: documentRecord.opacity,
  });
  return Object.freeze([
    Object.freeze({ owner: 'document', record: documentRecord }),
    Object.freeze({ owner: 'local', record: localRecord }),
  ]);
}

function recordKey(owner, targetId) {
  return `${owner}:${targetId}`;
}

function clonedState(state) {
  return new Map(
    Array.from(state, ([key, entry]) => [key, {
      owner: entry.owner,
      record: { ...entry.record },
    }]),
  );
}

function assertAtomicRevision(events, revision, expectedPhase) {
  const revisionEvents = events.filter((event) => event.revision === revision);
  assert.deepEqual(
    revisionEvents.map((event) => event.surface),
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  );
  assert.equal(new Set(revisionEvents.map((event) => event.snapshot)).size, 1);
  assert.deepEqual(new Set(revisionEvents.map((event) => event.phase)), new Set([expectedPhase]));
  assert.ok(revisionEvents.every((event) => event.nonblank));
  assert.deepEqual(
    revisionEvents[0].owners,
    ['document', 'local'],
  );
}

test('Videos fixture locks real nonblank geometry for a mixed document/local selection', () => {
  assert.deepEqual(
    fixturePeers().map((node) => [
      node.id,
      node.name,
      node.parentId,
      node.x,
      node.y,
      node.width,
      node.height,
    ]),
    [
      ['897:4059', 'left', '897:4058', 1908, 1310, 152, 320],
      ['897:4063', 'middle', '897:4058', 2084, 1310, 152, 320],
      ['897:4067', 'right', '897:4058', 2260, 1310, 152, 320],
    ],
  );
  assert.deepEqual(
    mixedFixtureRecords().map(({ owner, record }) => [
      owner,
      record.id,
      record.pageId,
      record.width,
      record.height,
    ]),
    [
      ['document', '897:4059', '32:1260', 152, 320],
      ['local', 'local:videos:897:4059', '32:1260', 152, 320],
    ],
  );
});

function installedMixedHarness() {
  return createInstalledAppearanceHarness({ fixtureEntries: mixedFixtureRecords().map(({ owner, record }) => ({
    owner, sourceId: record.id, pageId: record.pageId, record,
  })) });
}

test('installed mixed opacity owns one captured batch, stable interaction and complete cancellation history', () => {
  const h = installedMixedHarness(), transport = observeInstalledAppearancePresentation(h);
  const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
  const operation = h.operation(), token = h.owner.begin('opacity', 'input', operation);assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 70 }, operation), true);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 45 }, operation), true);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].nodes, before.nodes);
  assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
  assert.deepEqual([...h.documents.values()].map(node => node.opacity), [0.45]);
  assert.deepEqual(h.state.localObjects.map(node => node.opacity), [0.45]);
  const captured = h.events.find(event => event[0] === 'prepare-records');
  assert.deepEqual(captured.slice(1), [before.nodes.map(node => [node.id, node]), before.locals.map(node => [node.id, node])]);
  assert.ok(h.events.indexOf(captured) < h.events.findIndex(event => event[0] === 'install'));
  assert.equal(h.owner.finish(token, 'cancel', operation), true);
  assert.deepEqual([...h.documents.values()], before.nodes);assert.deepEqual(h.state.localObjects, before.locals);
  assert.deepEqual(h.localHistory.undo, []);
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
  const snapshots = transport.publications.map(publication => publication.snapshot);
  assert.equal(snapshots.length, 3);assert.equal(snapshots.at(-1).phase, 'cancel');
  assert.ok(snapshots[0].interactionId);
  assert.equal(new Set(snapshots.map(snapshot => snapshot.interactionId)).size, 1);
  for (const snapshot of snapshots) {
    assert.deepEqual(snapshot.recordChanges.map(change => change.owner), ['document', 'local']);
    assert.deepEqual(transport.deliveries.filter(event => event.snapshot === snapshot).map(event => event.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
  }
  const events = h.events.length;
  assert.equal(h.owner.preview(token, { kind: 'value', value: 20 }, operation), false);
  assert.equal(h.events.length, events, 'late samples cannot re-enter a completed lifecycle');
});

test('actual document and local wrappers never reclassify a qualified mixed neighbor under the primary owner', () => {
  for (const primary of ['document', 'local']) for (const collideIds of [false, true]) {
    const entries = mixedFixtureRecords().map(({ owner, record }) => ({
      owner, sourceId: collideIds ? 'shared-id' : record.id, pageId: record.pageId,
      record: { ...record, ...(collideIds ? { id: 'shared-id' } : {}) },
    })).sort((left, right) => Number(right.owner === primary) - Number(left.owner === primary));
    const h = createInstalledAppearanceHarness({ fixtureEntries: entries });
    const transport = observeInstalledAppearancePresentation(h), operation = h.operation();
    const token = h.owner.begin('opacity', 'input', operation);assert.ok(token);
    assert.equal(h.owner.preview(token, { kind: 'value', value: 50 }, operation), true);
    const snapshot = transport.publications.at(-1).snapshot;
    assert.equal(snapshot.owner, primary);
    assert.deepEqual(snapshot.recordChanges.map(change => [change.owner, change.targetId]),
      entries.map(entry => [entry.owner, entry.sourceId]), `${primary}, colliding IDs=${collideIds}`);
    for (const change of snapshot.recordChanges) {
      const canonical = change.owner === 'local' ? h.env.localObjectForId(change.targetId) : h.documents.get(change.targetId);
      assert.equal(change.record, canonical, 'owner identifies its exact canonical native record');
    }
    assert.equal(h.owner.finish(token, 'commit', operation), true);
  }
});

test('actual mixed sink rejects before writes and delivers canonical complete owners before realtime/publication', () => {
  const h = installedMixedHarness(), transport = observeInstalledAppearancePresentation(h);
  const before = structuredClone({ nodes: [...h.documents.values()], locals: h.state.localObjects });
  const documents = new Map(before.nodes.map(node => [node.id, { ...node, opacity: 0.5 }]));
  const locals = new Map(before.locals.map(node => [node.id, { ...node, opacity: 0.5 }]));
  const presenter = h.env.immediateLocalPresentation;
  h.env.immediateLocalPresentation = { ...presenter, guardInteraction: () => false };
  assert.equal(h.env.syncInspectorSelectionRecordsFast(documents, locals, { interactionId: 'rejected', phase: 'update' }), false);
  assert.deepEqual([...h.documents.values()], before.nodes);assert.deepEqual(h.state.localObjects, before.locals);
  assert.deepEqual(h.events, []);assert.deepEqual(transport.publications, []);
  h.env.immediateLocalPresentation = presenter;
  const mirrors = [], canonicalReads = [];
  const mirror = h.env.mirrorNodeMutationBatchToRealtime;
  h.env.mirrorNodeMutationBatchToRealtime = (entries, previous) => {
    mirrors.push({ entries: structuredClone(entries), previous: structuredClone([...previous]) });
    assert.deepEqual([...h.documents.values()].map(node => node.opacity), [0.5]);
    assert.deepEqual(h.state.localObjects.map(node => node.opacity), [0.5]);
    mirror(entries, previous);
  };
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) presenter.subscribe(surface, snapshot => {
    canonicalReads.push({ surface, snapshot });
    assert.deepEqual([...h.documents.values()].map(node => node.opacity), [0.5]);
    assert.deepEqual(h.state.localObjects.map(node => node.opacity), [0.5]);
    return true;
  });
  const operation = h.operation(), token = h.owner.begin('opacity', 'input', operation);assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 50 }, operation), true);
  assert.equal(mirrors.length, 1);assert.deepEqual(mirrors[0].entries.map(entry => entry.node), [...documents.values()]);
  assert.deepEqual(mirrors[0].previous, before.nodes.map(node => [node.id, node]));
  assert.equal(transport.publications.length, 1);assert.equal(canonicalReads.length, 5);
  assert.equal(new Set(canonicalReads.map(event => event.snapshot)).size, 1);
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 0, 'preview does not persist');
  assert.equal(h.owner.finish(token, 'commit', operation), true);
  assert.equal(h.localHistory.undo.length, 1);assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
});

test('generic translation and mutation interactive branches use only the mixed fast sink', () => {
  const translationOwner = sourceBetween(
    'function commitInspectorSelectionTranslations(',
    'function commitInspectorSelectionMutation(',
  );
  const mutationOwner = sourceBetween(
    'function commitInspectorSelectionMutation(',
    'function inspectorMultiSelectionBounds(',
  );
  const translationFast = translationOwner.slice(
    translationOwner.indexOf('return !!syncInspectorSelectionRecordsFast'),
    translationOwner.indexOf('const previousNodesById'),
  );
  const mutationFast = mutationOwner.slice(
    mutationOwner.indexOf('const didCommit = syncInspectorSelectionRecordsFast'),
    mutationOwner.indexOf('const previousNodesById'),
  );
  const previewOwner = sourceBetween(
    'function beginInspectorMultiSelectionMutationPreview(',
    'function syncInspectorSelectionRecordsFast(',
  );

  assert.match(translationOwner, /const interactiveSelectionTranslation/);
  assert.match(translationOwner, /beginInspectorMultiSelectionMutationPreview/);
  assert.match(translationFast, /documentRecords,\s+localRecords/);
  assert.match(translationFast, /interactionId: options\.interactionId/);
  assert.match(translationFast, /phase: options\.phase/);
  assert.match(mutationOwner, /const interactiveSelectionMutation/);
  assert.match(mutationOwner, /beginInspectorMultiSelectionMutationPreview/);
  assert.match(mutationFast, /documentRecords,\s+localRecords/);
  assert.match(mutationFast, /primaryOwner: selection\.primary\?\.owner/);
  assert.match(previewOwner, /historyCursor: captureLocalHistoryCursor\(\)/);
  assert.match(previewOwner, /primaryOwner:/);
  assert.match(previewOwner, /inspectorSelectionPreviewRecords/);
  assert.doesNotMatch(
    `${translationFast}\n${mutationFast}`,
    /syncNodeRecord|replaceLocalObjectsState|renderCanvas|renderInspector|renderSidebarPanel/,
  );
});

test('mixed scalar position preview captures selected no-op owners before the first fast mutation', () => {
  const translationOwner = sourceBetween(
    'function commitInspectorSelectionTranslations(',
    'function commitInspectorSelectionMutation(',
  );
  const guardIndex = translationOwner.indexOf(
    'immediateLocalPresentation.guardInteraction(options)',
  );
  const previewIndex = translationOwner.indexOf(
    'const previewDocumentRecords = new Map(documentRecords)',
  );
  const historyIndex = translationOwner.indexOf('pushLocalHistorySnapshot(');
  assert.ok(guardIndex >= 0 && guardIndex < previewIndex);
  assert.ok(previewIndex < historyIndex);
  assert.match(translationOwner, /const previewLocalRecords = new Map\(localRecords\)/);
  assert.match(translationOwner, /\(selection\?\.entries \|\| \[\]\)\.forEach/);
  assert.match(translationOwner, /!previewDocumentRecords\.has\(entry\.sourceId\)/);
  assert.match(translationOwner, /!previewLocalRecords\.has\(entry\.sourceId\)/);
  assert.match(
    translationOwner,
    /beginInspectorMultiSelectionMutationPreview\(\s*selection,\s*previewDocumentRecords,\s*previewLocalRecords,/,
  );
  assert.match(
    translationOwner,
    /rootEntries\.some\(\(entry\) => entry\.movable !== true\)/,
    'locked and Auto Layout-owned roots remain excluded before preview capture',
  );

  const fixture = mixedFixtureRecords();
  const [documentEntry, localEntry] = fixture;
  assert.equal(documentEntry.record.x, 1908);
  assert.equal(localEntry.record.x, 2084);
  const presenter = createImmediateLocalPresentation();
  const events = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      events.push({ surface, snapshot });
      return true;
    });
  }
  const movedLocal = Object.freeze({ ...localEntry.record, x: documentEntry.record.x });
  const publication = presenter.publish({
    owner: 'document',
    targetId: documentEntry.record.id,
    previousRecord: documentEntry.record,
    record: documentEntry.record,
    relatedChanges: [
      {
        owner: 'document',
        targetId: documentEntry.record.id,
        previousRecord: documentEntry.record,
        record: documentEntry.record,
      },
      {
        owner: 'local',
        targetId: localEntry.record.id,
        previousRecord: localEntry.record,
        record: movedLocal,
      },
    ],
    source: 'inspector-position-continuous',
    kind: 'position',
    interactionId: 'mixed-position:scalar-x:1',
    phase: 'start',
  });
  assert.equal(publication.atomic, true);
  assert.deepEqual(
    publication.snapshot.recordChanges.map((change) => [
      change.owner,
      change.targetId,
      change.record.x,
    ]),
    [
      ['document', documentEntry.record.id, 1908],
      ['local', localEntry.record.id, 1908],
    ],
  );
  assert.deepEqual(
    events.map((event) => event.surface),
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  );
  assert.equal(new Set(events.map((event) => event.snapshot)).size, 1);
});

test('mixed terminal path atomically commits or restores owner-qualified records', () => {
  const terminal = sourceBetween(
    'function finishNumericInspectorPresentationInteraction(',
    'async function commitNumericScrubValue(',
  );
  assert.match(terminal, /state\.inspectorMultiSelectionMutationPreview/);
  assert.match(terminal, /multiPreview\.records\.forEach/);
  assert.match(terminal, /entry\.owner === 'local'/);
  assert.match(terminal, /cloneLocalObject\(entry\.record\)/);
  assert.match(terminal, /cloneNodeRecord\(entry\.record\)/);
  assert.match(terminal, /syncInspectorSelectionRecordsFast/);
  assert.match(terminal, /phase: 'cancel'/);
  assert.match(terminal, /phase: 'commit'/);
  assert.match(terminal, /publishWhenUnchanged: true/);
  assert.match(terminal, /restoreLocalHistoryCursor\(multiPreview\.historyCursor\)/);
  assert.match(terminal, /state\.inspectorMultiSelectionMutationPreview = null/);
  assert.doesNotMatch(terminal, /renderCanvas|renderInspector|renderSidebarPanel/);
});

test('mixed record transport is atomic through explicit commit, undo, redo and cancel replay phases', () => {
  // This verifies delivery/history semantics. Real-time scheduling under a
  // concurrent test runner is not an app latency measurement; dedicated
  // presenter tests exercise both sides of the budget with a controlled clock.
  let publicationClock = 0;
  const fixture = mixedFixtureRecords();
  const state = new Map(fixture.map(({ owner, record }) => [
    recordKey(owner, record.id),
    { owner, record },
  ]));
  const original = clonedState(state);
  const persisted = new Map();
  const events = [];
  const presenter = createImmediateLocalPresentation({
    now: () => publicationClock,
    derive: (record) => ({
      inspectorNode: record,
      worldRect: {
        x: record.x,
        y: record.y,
        width: record.width,
        height: record.height,
      },
    }),
  });
  const lifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'mixed-inspector' });
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      publicationClock += 1;
      events.push({
        surface,
        snapshot,
        revision: snapshot.revision,
        phase: snapshot.phase,
        owners: snapshot.recordChanges.map((change) => change.owner),
        nonblank: (
          snapshot.recordChanges.length === 2
          && snapshot.recordChanges.every((change) => (
            Number(change.record.width) > 0
            && Number(change.record.height) > 0
          ))
          && immediateLocalPresentationAccessibilityHint(snapshot).length > 0
        ),
      });
      return true;
    });
  }
  const publishRecords = (metadata, nextRecords, persist = false) => {
    const changes = nextRecords.map(({ owner, record }) => {
      const key = recordKey(owner, record.id);
      const previousRecord = state.get(key)?.record;
      state.set(key, { owner, record });
      if (persist) {
        persisted.set(key, JSON.stringify({ owner, record }));
      }
      return { owner, targetId: record.id, previousRecord, record };
    });
    const primary = changes[0];
    return presenter.publish({
      owner: primary.owner,
      targetId: primary.targetId,
      previousRecord: primary.previousRecord,
      record: primary.record,
      relatedChanges: changes,
      source: 'inspector-selection-continuous',
      kind: 'appearance',
      ...metadata,
    });
  };
  const currentRecords = () => Array.from(state.values());
  const opacityRecords = (opacity) => currentRecords().map(({ owner, record }) => ({
    owner,
    record: Object.freeze({ ...record, opacity }),
  }));

  const lifecycleKey = fixture
    .map(({ owner, record }) => recordKey(owner, record.id))
    .sort()
    .join(',');
  publishRecords(lifecycle.update(lifecycleKey), opacityRecords(0.7));
  publishRecords(lifecycle.update(lifecycleKey), opacityRecords(0.45));
  const committedMetadata = lifecycle.finish(lifecycleKey, 'commit');
  publishRecords(committedMetadata, currentRecords(), true);
  const committed = clonedState(state);

  publishRecords(
    { interactionId: committedMetadata.interactionId, phase: 'undo' },
    Array.from(original.values()),
    true,
  );
  assert.deepEqual(currentRecords().map(({ record }) => record.opacity), [1, 1]);
  publishRecords(
    { interactionId: committedMetadata.interactionId, phase: 'redo' },
    Array.from(committed.values()),
    true,
  );
  assert.deepEqual(currentRecords().map(({ record }) => record.opacity), [0.45, 0.45]);

  const reloaded = new Map(
    Array.from(persisted, ([key, value]) => [key, JSON.parse(value)]),
  );
  assert.deepEqual(
    Array.from(reloaded.values()).map(({ owner, record }) => [
      owner,
      record.id,
      record.opacity,
      record.width,
      record.height,
    ]),
    [
      ['document', '897:4059', 0.45, 152, 320],
      ['local', 'local:videos:897:4059', 0.45, 152, 320],
    ],
  );

  publishRecords(lifecycle.update(lifecycleKey), opacityRecords(0.2));
  publishRecords(
    lifecycle.finish(lifecycleKey, 'cancel'),
    Array.from(committed.values()),
    true,
  );
  assert.deepEqual(currentRecords().map(({ record }) => record.opacity), [0.45, 0.45]);

  ['start', 'update', 'commit', 'undo', 'redo', 'start', 'cancel']
    .forEach((phase, index) => assertAtomicRevision(events, index + 1, phase));
  assert.equal(presenter.getInstrumentation().publicationCount, 7);
  assert.equal(presenter.getInstrumentation().budgetBreachCount, 0);
  assert.equal(presenter.getInstrumentation().maxDurationMs, IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length);
});

test('mixed position burst keeps document and local geometry in one five-surface revision', () => {
  const fixture = mixedFixtureRecords();
  const events = [];
  const presenter = createImmediateLocalPresentation();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      events.push({ surface, snapshot, revision: snapshot.revision });
      return true;
    });
  }
  const changes = fixture.map(({ owner, record }) => ({
    owner,
    targetId: record.id,
    previousRecord: record,
    record: Object.freeze({ ...record, x: record.x + 18, y: record.y - 6 }),
  }));
  presenter.publish({
    owner: 'document',
    targetId: changes[0].targetId,
    previousRecord: changes[0].previousRecord,
    record: changes[0].record,
    relatedChanges: changes,
    source: 'inspector-position-continuous',
    kind: 'position',
    interactionId: 'mixed-position:fixture:1',
    phase: 'start',
  });

  assert.equal(events.length, IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length);
  assert.equal(new Set(events.map((event) => event.snapshot)).size, 1);
  assert.deepEqual(
    events[0].snapshot.recordChanges.map((change) => [
      change.owner,
      change.record.x - change.previousRecord.x,
      change.record.y - change.previousRecord.y,
    ]),
    [
      ['document', 18, -6],
      ['local', 18, -6],
    ],
  );
});
