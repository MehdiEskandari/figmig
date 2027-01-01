import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource, viewerMethodCallSource } from './viewer-function-test-support.mjs';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';
import { createTextInspectorPresentationLifecycle } from './text-inspector-presentation-lifecycle.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixtureManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS Wallpaper and Dark Mode records lock positive paint/effect preview fixtures', () => {
  const wallpaper = fixtureManifest.nodes.find((node) => node.id === '5:231');
  const darkMode = fixtureManifest.nodes.find((node) => node.id === '23:1300');

  assert.deepEqual(
    [wallpaper?.name, wallpaper?.type, wallpaper?.pageId],
    ['Wallpaper', 'FRAME', '5:54'],
  );
  assert.deepEqual(wallpaper.fills?.[0], {
    type: 'SOLID',
    opacity: 1,
    blendMode: 'NORMAL',
    color: 'rgba(255, 255, 255, 1)',
  });
  assert.deepEqual(
    [wallpaper.effects?.[0]?.type, wallpaper.effects?.[0]?.radius, wallpaper.effects?.[0]?.offset],
    ['DROP_SHADOW', 40, { x: 0, y: 4 }],
  );
  assert.deepEqual(
    [darkMode?.name, darkMode?.effects?.[0]?.type, darkMode?.effects?.[0]?.radius],
    ['Dark Mode=False', 'DROP_SHADOW', 64],
  );
});

test('continuous Paint and Effect fields publish through one canonical same-frame owner', () => {
  const setup = IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map(surface =>
    viewerMethodCallSource(viewerSource, 'immediateLocalPresentation', 'subscribe', surface, { inlineCallback: true })).join('\n');
  const paint = sourceBetween(
    'function paintInspectorPresentationKey(collection, index)',
    'function updateImageAdjustmentPreviewPaint(',
  );
  const effect = sourceBetween(
    'function updateEffectLayer(index, mutator, options = {})',
    'function syncActiveEffectMenuIndex(',
  );
  const effectFields = sourceBetween(
    'function commitEffectPopoverField(input, options = {})',
    'function setPointerCaptureSafe(',
  );
  const localPreview = ['beginLocalPaintEffectPresentationPreview', 'updateLocalPaintEffectPresentationPreview',
    'finishLocalPaintEffectPresentationPreview'].map(name => viewerFunctionSource(viewerSource, name)).join('\n');

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.match(setup, new RegExp(`immediateLocalPresentation\\.subscribe\\('${surface}'`));
  }
  assert.match(
    setup,
    /snapshot\.source === 'inspector-paint-preview'[\s\S]*documentTargetIds\.has\(paintPreview\.nodeId\)[\s\S]*paintPreview\.skipInteractivePreview !== true[\s\S]*renderInteractivePaintPreviewLayer\(\{ audit: paintPreviewAudit \}\)/,
  );
  assert.match(setup, /snapshot\.source === 'inspector-paint-preview'[\s\S]*syncDesignPaintRowDom\(/);
  assert.match(paint, /paintInspectorPresentationLifecycle\.update\(key\)/);
  assert.match(
    paint,
    /paintCollection === 'effects'[\s\S]*effectInspectorPresentationOptions\([\s\S]*options\.interactive === true[\s\S]*source: 'inspector-effect-paint-preview'/,
  );
  assert.match(paint, /syncSelectedNodeFast\([\s\S]*source: options\.source \|\| 'inspector-paint-preview'[\s\S]*kind: 'appearance'/);
  assert.match(paint, /markPaintMutationDocumentDirty\(selected\.id,[\s\S]*incrementContentRevision: false/);
  assert.doesNotMatch(
    sourceBetween(
      'const presentation = paintInspectorPresentationUpdate(paintCollection, index, options);',
      'if (options.skipFlyoutRender !== true)',
    ).split('} else {')[0],
    /syncNodeRecord\(/,
  );
  assert.match(effect, /interactionId: options\.interactionId/);
  assert.match(effect, /phase: options\.phase/);
  assert.match(effect, /selectedLocal && options\.interactionId[\s\S]*updateLocalPaintEffectPresentationPreview\(/);
  assert.match(effectFields, /effectInspectorPresentationOptions\([\s\S]*options\.interactive === true/);
  assert.match(effectFields, /effectInspectorPresentationOptions\(input, index, false, 'cancel'\)/);
  assert.match(effectFields, /source: 'inspector-effect-field-cancel'[\s\S]*\.\.\.presentation/);
  assert.match(effectFields, /finishLocalPaintEffectPresentationPreview\(/);
  assert.match(localPreview, /pushLocalHistorySnapshot\(/);
  assert.match(localPreview, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(localPreview, /phase: presentation\.phase/);
  assert.match(localPreview, /restoreLocalHistoryCursor\(preview\.historyCursor\)/);
  assert.match(localPreview, /persistLocalScene\(\)/);
  assert.doesNotMatch(localPreview, /syncNodeRecord|setLocalObjects|mirrorNodeMutation/);
});

test('iOS selected control locks fill, stroke, alignment, and effect visibility data', () => {
  const control = fixtureManifest.nodes.find((node) => node.id === '6:804');

  assert.deepEqual(
    [control?.name, control?.type, control?.pageId],
    ['Dark Mode=False, Selected=True, Icon=False', 'SYMBOL', '5:54'],
  );
  assert.deepEqual(
    [control.strokeWeight, control.strokeAlign, control.strokes?.[0]?.opacity],
    [0.5, 'OUTSIDE', 0.04],
  );
  assert.deepEqual(
    [control.fills?.[0]?.type, control.fills?.[0]?.opacity],
    ['SOLID', 1],
  );
  assert.deepEqual(
    control.effects?.map((effect) => [effect.type, effect.radius, effect.offset]),
    [
      ['DROP_SHADOW', 1, { x: 0, y: 3 }],
      ['DROP_SHADOW', 8, { x: 0, y: 3 }],
    ],
  );
});

test('discrete paint, effect, and stroke alignment owners use targeted same-frame history', () => {
  const presentationSink = viewerMethodCallSource(viewerSource, 'immediateLocalPresentation', 'subscribe', 'inspector');
  const paintOwner = sourceBetween(
    'function paintInspectorPresentationKey(collection, index)',
    'function updateImageAdjustmentPreviewPaint(',
  );
  const visibilityOwner = sourceBetween(
    'function discretePaintEffectVisibilityPresentationOptions(collection, index)',
    'function preserveInspectorScrollAcrossDiscreteMutation(',
  );
  const effectVisibilityOwner = sourceBetween(
    'function toggleEffectVisibility(index)',
    'function setEffectType(index, value)',
  );
  const strokeAlignmentOwner = sourceBetween(
    'function discreteStrokeAlignmentPresentationOptions(action, value)',
    'function setNodeChoice(action, property, value)',
  );
  const choiceOwner = sourceBetween(
    'function setNodeChoice(action, property, value)',
    'function createDefaultLayoutGuide(',
  );
  const effectMutation = sourceBetween(
    'function updateEffectLayer(index, mutator, options = {})',
    'function syncActiveEffectMenuIndex(',
  );
  const historyRestore = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );

  assert.match(visibilityOwner, /publishImmediateDocumentPresentation\(/);
  assert.match(visibilityOwner, /'inspector-paint-visibility'/);
  assert.match(visibilityOwner, /'inspector-effect-visibility'/);
  assert.match(visibilityOwner, /phase:\s*'start'/);
  assert.match(visibilityOwner, /phase:\s*'commit'/);
  assert.match(visibilityOwner, /historySnapshotKind:\s*'document-node-changes'/);
  assert.match(visibilityOwner, /interactive:\s*true/);
  assert.match(visibilityOwner, /presentation,/);
  assert.match(effectVisibilityOwner, /discretePaintEffectVisibilityPresentationOptions\('effects', index\)/);
  assert.match(paintOwner, /options\.presentation\?\.interactionId/);
  assert.match(paintOwner, /preview\.documentHistorySnapshot = pushDocumentNodeChangesHistorySnapshot\(/);
  assert.match(paintOwner, /refreshInspectorDocumentHistorySnapshot\(/);
  assert.match(paintOwner, /historyPresentation:\s*options\.historyPresentation/);
  assert.match(effectMutation, /historySnapshotKind:\s*options\.historySnapshotKind/);
  assert.match(effectMutation, /historyPresentation:\s*options\.historyPresentation/);

  assert.match(strokeAlignmentOwner, /source:\s*'inspector-stroke-align'/);
  assert.match(strokeAlignmentOwner, /phase:\s*String\(selected\.strokeAlign/);
  assert.match(strokeAlignmentOwner, /\?\s*'cancel'\s*:\s*'commit'/);
  assert.match(strokeAlignmentOwner, /historySnapshotKind:\s*'document-node-changes'/);
  assert.match(choiceOwner, /discreteStrokeAlignmentPresentationOptions\(action, value\)/);
  assert.match(choiceOwner, /\.\.\.\(strokeAlignmentPresentation \|\| \{\}\)/);

  for (const source of [
    'inspector-paint-visibility',
    'inspector-effect-visibility',
    'inspector-stroke-align',
  ]) {
    assert.match(historyRestore, new RegExp(`snapshot\\.presentation\\?\\.source === '${source}'`));
    assert.match(presentationSink, new RegExp(`snapshot\\.source === '${source}'`));
    assert.match(presentationSink, new RegExp(`snapshot\\.source === 'history-${source}'`));
  }
});

test('discrete iOS appearance changes stay atomic through no-op, undo, redo, and reload', () => {
  const initial = structuredClone(fixtureManifest.nodes.find((node) => node.id === '6:804'));
  let record = structuredClone(initial);
  const presentation = createImmediateLocalPresentation({
    derive(current) {
      return {
        worldRect: {
          x: Number(current.x),
          y: Number(current.y),
          width: Number(current.width),
          height: Number(current.height),
        },
      };
    },
  });
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshotsByRevision = new Map();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      const prior = snapshotsByRevision.get(snapshot.revision);
      if (prior) {
        assert.equal(snapshot, prior, `${surface} receives the same frozen snapshot`);
      } else {
        snapshotsByRevision.set(snapshot.revision, snapshot);
      }
      deliveries.get(surface).push(snapshot);
      return true;
    });
  });

  const history = [];
  const redo = [];
  const persisted = [];
  let interactionSequence = 0;
  const publish = (previousRecord, source, kind, interactionId, phase) => presentation.publish({
    owner: 'document',
    targetId: record.id,
    previousRecord,
    record,
    source,
    kind,
    interactionId,
    phase,
  });
  const commit = (source, kind, mutate) => {
    const interactionId = `${source}:${record.id}:${++interactionSequence}`;
    publish(record, source, kind, interactionId, 'start');
    const previousRecord = structuredClone(record);
    const nextRecord = mutate(structuredClone(record));
    if (JSON.stringify(nextRecord) === JSON.stringify(record)) {
      publish(record, source, kind, interactionId, 'cancel');
      return;
    }
    history.push({ before: previousRecord, after: structuredClone(nextRecord), source, kind, interactionId });
    redo.length = 0;
    record = nextRecord;
    publish(previousRecord, source, kind, interactionId, 'commit');
    persisted.push(JSON.stringify(record));
  };

  commit('inspector-paint-visibility', 'appearance', (next) => {
    next.fills[0].visible = false;
    return next;
  });
  commit('inspector-paint-visibility', 'appearance', (next) => {
    next.strokes[0].visible = false;
    return next;
  });
  commit('inspector-effect-visibility', 'effects', (next) => {
    next.effects[0].visible = false;
    return next;
  });
  commit('inspector-stroke-align', 'appearance', (next) => {
    next.strokeAlign = 'CENTER';
    return next;
  });
  commit('inspector-stroke-align', 'appearance', (next) => next);

  const change = history.pop();
  redo.push(change);
  let previousRecord = record;
  record = structuredClone(change.before);
  publish(previousRecord, `history-${change.source}`, change.kind, change.interactionId, 'undo');
  history.push(change);
  previousRecord = record;
  record = structuredClone(redo.pop().after);
  publish(previousRecord, `history-${change.source}`, change.kind, change.interactionId, 'redo');
  persisted.push(JSON.stringify(record));

  const reloaded = JSON.parse(persisted.at(-1));
  assert.equal(history.length, 4, 'one history record per meaningful discrete edit');
  assert.equal(persisted.length, 5, 'only commits and redo persist');
  assert.equal(record.strokeAlign, 'CENTER');
  assert.equal(record.fills[0].visible, false);
  assert.equal(record.strokes[0].visible, false);
  assert.equal(record.effects[0].visible, false);
  assert.deepEqual(reloaded, record);

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.deepEqual(
      events.map(({ revision, phase }) => [revision, phase]),
      [
        [1, 'start'], [2, 'commit'],
        [3, 'start'], [4, 'commit'],
        [5, 'start'], [6, 'commit'],
        [7, 'start'], [8, 'commit'],
        [9, 'start'], [10, 'cancel'],
        [11, 'undo'], [12, 'redo'],
      ],
    );
    for (const event of events) {
      assert.equal(event.targetId, initial.id);
      assert.ok(Number(event.record.width) > 0);
      assert.ok(Number(event.record.height) > 0);
      assert.ok(Number(event.derived.worldRect?.width) > 0);
      assert.ok(Number(event.derived.worldRect?.height) > 0);
      assert.ok(event.record.fills?.length > 0);
      assert.ok(event.record.strokes?.length > 0);
      assert.ok(event.record.effects?.length > 0);
    }
  }
});

test('paint commit and effect cancel retain one interaction id across all five surfaces', () => {
  const wallpaper = structuredClone(fixtureManifest.nodes.find((node) => node.id === '5:231'));
  const darkMode = structuredClone(fixtureManifest.nodes.find((node) => node.id === '23:1300'));
  const presentation = createImmediateLocalPresentation();
  const paintLifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'paint-inspector' });
  const effectLifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'effect-inspector' });
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        revision: snapshot.revision,
        phase: snapshot.phase,
        interactionId: snapshot.interactionId,
        record: snapshot.record,
      });
      return true;
    });
  });

  const history = [structuredClone(wallpaper)];
  const paintKey = `document:${wallpaper.id}:fills:0`;
  const paintStart = {
    ...wallpaper,
    fills: [{ ...wallpaper.fills[0], opacity: 0.75 }],
  };
  const paintUpdate = {
    ...paintStart,
    fills: [{ ...paintStart.fills[0], opacity: 0.5 }],
  };
  for (const [previousRecord, record] of [
    [wallpaper, paintStart],
    [paintStart, paintUpdate],
  ]) {
    const metadata = paintLifecycle.update(paintKey);
    presentation.publish({
      owner: 'document',
      targetId: record.id,
      previousRecord,
      record,
      source: 'inspector-paint-preview',
      kind: 'appearance',
      ...metadata,
    });
  }
  presentation.publish({
    owner: 'document',
    targetId: paintUpdate.id,
    previousRecord: paintUpdate,
    record: paintUpdate,
    source: 'inspector-paint-preview',
    kind: 'appearance',
    ...paintLifecycle.finish(paintKey, 'commit'),
  });
  const persistedPaint = JSON.parse(JSON.stringify(paintUpdate));
  const undoPaint = structuredClone(history[0]);
  const reloadedPaint = JSON.parse(JSON.stringify(persistedPaint));

  const effectKey = `document:${darkMode.id}:effects:0:radius`;
  const effectPreview = {
    ...darkMode,
    effects: [{ ...darkMode.effects[0], radius: 24 }, ...darkMode.effects.slice(1)],
  };
  presentation.publish({
    owner: 'document',
    targetId: effectPreview.id,
    previousRecord: darkMode,
    record: effectPreview,
    source: 'inspector-effect-field',
    kind: 'effects',
    ...effectLifecycle.update(effectKey),
  });
  presentation.publish({
    owner: 'document',
    targetId: darkMode.id,
    previousRecord: effectPreview,
    record: darkMode,
    source: 'inspector-effect-field-cancel',
    kind: 'effects',
    ...effectLifecycle.finish(effectKey, 'cancel'),
  });

  assert.equal(history.length, 1, 'one physical Paint interaction owns one undo snapshot');
  assert.equal(undoPaint.fills[0].opacity, 1);
  assert.equal(reloadedPaint.fills[0].opacity, 0.5);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.deepEqual(events.map((entry) => entry.phase), [
      'start',
      'update',
      'commit',
      'start',
      'cancel',
    ]);
    assert.equal(events[0].interactionId, events[1].interactionId);
    assert.equal(events[1].interactionId, events[2].interactionId);
    assert.equal(events[3].interactionId, events[4].interactionId);
    assert.equal(events[4].record.effects[0].radius, 64);
    assert.deepEqual(events.map((entry) => entry.revision), [1, 2, 3, 4, 5]);
  }
});

test('local Paint and Effect previews remain nonblank through commit, undo, redo, reload, and cancel', () => {
  const wallpaper = structuredClone(fixtureManifest.nodes.find((node) => node.id === '5:231'));
  const localObject = {
    id: 'local-ios-wallpaper',
    pageId: wallpaper.pageId,
    kind: 'frame',
    label: 'Local Wallpaper',
    x: wallpaper.x,
    y: wallpaper.y,
    width: wallpaper.width,
    height: wallpaper.height,
    fills: structuredClone(wallpaper.fills),
    effects: structuredClone(wallpaper.effects),
  };
  let record = structuredClone(localObject);
  const presentation = createImmediateLocalPresentation({
    derive(current) {
      return {
        worldRect: {
          x: Number(current.x),
          y: Number(current.y),
          width: Number(current.width),
          height: Number(current.height),
        },
      };
    },
  });
  const paintLifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'local-paint' });
  const effectLifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'local-effect' });
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshotsByRevision = new Map();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      const known = snapshotsByRevision.get(snapshot.revision);
      if (known) {
        assert.equal(snapshot, known, `${surface} receives the same frozen snapshot`);
      } else {
        snapshotsByRevision.set(snapshot.revision, snapshot);
      }
      deliveries.get(surface).push({
        revision: snapshot.revision,
        phase: snapshot.phase,
        interactionId: snapshot.interactionId,
        record: snapshot.record,
        worldRect: snapshot.derived.worldRect,
      });
      return true;
    });
  });

  const publish = (previousRecord, metadata, source, kind) => presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source,
    kind,
    ...metadata,
  });
  const history = [];
  const redo = [];
  const persisted = [];

  const paintKey = `${record.id}:fills:0`;
  history.push(structuredClone(record));
  let previous = record;
  record = {
    ...record,
    fills: [{ ...record.fills[0], opacity: 0.75 }],
  };
  const paintStart = paintLifecycle.update(paintKey);
  publish(previous, paintStart, 'inspector-paint-preview', 'appearance');
  previous = record;
  record = {
    ...record,
    fills: [{ ...record.fills[0], opacity: 0.5 }],
  };
  publish(previous, paintLifecycle.update(paintKey), 'inspector-paint-preview', 'appearance');
  publish(record, paintLifecycle.finish(paintKey, 'commit'), 'inspector-paint-preview', 'appearance');
  persisted.push(JSON.stringify({ localObjects: [record] }));
  const committed = structuredClone(record);

  redo.push(structuredClone(record));
  previous = record;
  record = history.pop();
  publish(previous, {
    interactionId: paintStart.interactionId,
    phase: 'undo',
  }, 'history-local-paint', 'appearance');
  history.push(structuredClone(record));
  previous = record;
  record = redo.pop();
  publish(previous, {
    interactionId: paintStart.interactionId,
    phase: 'redo',
  }, 'history-local-paint', 'appearance');
  persisted.push(JSON.stringify({ localObjects: [record] }));

  const effectKey = `${record.id}:effects:0:radius`;
  const effectSnapshot = structuredClone(record);
  history.push(effectSnapshot);
  previous = record;
  record = {
    ...record,
    effects: [{ ...record.effects[0], radius: 32 }, ...record.effects.slice(1)],
  };
  const effectStart = effectLifecycle.update(effectKey);
  publish(previous, effectStart, 'inspector-effect-field', 'effects');
  previous = record;
  record = {
    ...record,
    effects: [{ ...record.effects[0], radius: 24 }, ...record.effects.slice(1)],
  };
  publish(previous, effectLifecycle.update(effectKey), 'inspector-effect-field', 'effects');
  previous = record;
  record = history.pop();
  publish(previous, effectLifecycle.finish(effectKey, 'cancel'), 'inspector-effect-field-cancel', 'effects');

  assert.deepEqual(record, committed);
  assert.deepEqual(JSON.parse(persisted.at(-1)).localObjects, [committed]);
  assert.equal(persisted.length, 2, 'only Paint commit and redo persist');
  assert.deepEqual(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    ['canvas', 'selection', 'layers', 'inspector', 'accessibility'],
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.deepEqual(events.map(({ revision, phase }) => [revision, phase]), [
      [1, 'start'],
      [2, 'update'],
      [3, 'commit'],
      [4, 'undo'],
      [5, 'redo'],
      [6, 'start'],
      [7, 'update'],
      [8, 'cancel'],
    ]);
    assert.equal(events[0].interactionId, events[1].interactionId);
    assert.equal(events[1].interactionId, events[2].interactionId);
    assert.equal(events[5].interactionId, events[6].interactionId);
    assert.equal(events[6].interactionId, events[7].interactionId);
    for (const event of events) {
      assert.ok(event.record.id);
      assert.ok(Number(event.record.width) > 0);
      assert.ok(Number(event.record.height) > 0);
      assert.ok(Number(event.worldRect?.width) > 0);
      assert.ok(Number(event.worldRect?.height) > 0);
      assert.ok(event.record.fills?.length > 0);
      assert.ok(event.record.effects?.length > 0);
    }
  }
});


function paintHistoryAdmissionHarness() {
  let node = { id: 'component', type: 'SYMBOL', name: 'Component 1', x: 0, y: 0, width: 444, height: 359, fills: [{ type: 'SOLID', visible: false, color: '#ffffff' }], strokes: [{ type: 'SOLID', visible: true, color: '#000000' }] };
  const history = { undo: [], redo: [{ prior: true }], applying: false, suppressRecordDepth: 0 };
  const state = { paintMutationPreview: null };
  let pushCompact;
  const dependencies = {
    state,
    prepareInspectorSessionMutation: () => true,
    localHistory: history,
    CONST: { LOCAL_HISTORY_LIMIT: 100 },
    performance: { now: () => 1 },
    window: { setTimeout: () => 1, clearTimeout() {} },
    paintMutationPreviewFallbackTimer: 0,
    endInspectorMutationPreview() {},
    cloneNodeRecord: structuredClone,
    selectedNode: () => node,
    nodeById: { get: id => id === node.id ? node : null },
    selectedLocalInspectorTarget: () => null,
    selectedInspectorSelectionModel: () => ({ isMulti: false }),
    documentNodeSelectableForMove: () => true,
    autoLayoutAncestorConsumesInspectorMutation: () => false,
    readPaintCollection: (record, collection) => structuredClone(record[collection] || []),
    clonePaint: structuredClone,
    nodeWithDetachedPaintStyle: (record, collection, paints) => ({ ...record, [collection]: paints }),
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    markPaintMutationDocumentDirty: () => {},
    paintInspectorPresentationUpdate: (_collection, _index, options) => options.presentation || { interactionId: 'paint-drag', phase: 'update' },
    withLocalHistorySuppressed: fn => {
      history.suppressRecordDepth++;
      try { return fn(); } finally { history.suppressRecordDepth--; }
    },
    pushLocalHistorySnapshot: label => {
      if (!history.suppressRecordDepth) {
        history.undo.push({ label, kind: 'full', before: structuredClone(node) });
        history.redo = [];
      }
    },
    documentNodeChangesHistorySnapshot: (label, changes, applyRecords) => ({ label, kind: 'document-node-changes', changes: structuredClone(changes), applyRecords }),
    // Exercise the actual history admission function at the record-writer
    // boundary. Constructing the renderer is unrelated to this suppression bug.
    syncSelectedNodeFast: (mutator, options) => {
      const next = mutator(node);
      if (options.historySnapshotKind === 'document-node-changes') {
        pushCompact(options.historyLabel, [{ nodeId: node.id, before: node, after: next }], { presentation: options.historyPresentation });
      }
      node = next;
      return node;
    },
  };
  const owners = sourceBetween('function updatePaintCollection(', 'function updateImageAdjustmentPreviewPaint(')
    + sourceBetween('function pushDocumentNodeChangesHistorySnapshot(', 'function refreshDocumentTextEditorHistorySnapshot(')
    + sourceBetween('function refreshInspectorDocumentHistorySnapshot(', 'function pushLocalHistorySnapshot(')
    + sourceBetween('function beginPaintMutationPreview(', 'function endPaintMutationPreview(');
  const api = new Function(...Object.keys(dependencies), `${owners}\nreturn { update: updatePaintCollection, push: pushDocumentNodeChangesHistorySnapshot };`)(...Object.values(dependencies));
  pushCompact = api.push;
  return { history, node: () => node, update: (collection, options = {}) => api.update(collection, 0, paint => ({ ...paint, visible: paint.visible === false }), { skipFlyoutRender: true, skipCanvasRefresh: true, ...options }) };
}

test('discrete Fill and Stroke visibility each admit their own compact Undo entry', () => {
  const h = paintHistoryAdmissionHarness();
  const original = structuredClone(h.node());
  for (const [index, collection] of ['fills', 'fills', 'strokes'].entries()) {
    const before = structuredClone(h.node());
    h.update(collection, {
      historySnapshotKind: 'document-node-changes',
      historyLabel: `toggle ${collection}`,
      historyPresentation: { source: 'inspector-paint-visibility', interactionId: `click-${index}` },
      presentation: { interactionId: `click-${index}`, phase: 'commit' },
    });
    assert.equal(h.history.undo.length, index + 1);
    const snapshot = h.history.undo[index];
    assert.equal(snapshot.kind, 'document-node-changes');
    assert.deepEqual(snapshot.changes, [{ nodeId: 'component', before, after: h.node() }]);
    assert.equal(snapshot.presentation.interactionId, `click-${index}`);
  }
  assert.equal(h.node().type, 'SYMBOL');
  assert.deepEqual(h.node().fills, original.fills);
  assert.equal(h.node().strokes[0].visible, false);
  assert.deepEqual(h.history.redo, []);
  assert.equal(h.history.suppressRecordDepth, 0);
});

test('the paint writer keeps continuous previews coalesced and respects history false', () => {
  const continuous = paintHistoryAdmissionHarness();
  continuous.update('fills');
  continuous.update('fills');
  assert.equal(continuous.history.undo.length, 1);
  assert.equal(continuous.history.undo[0].kind, 'document-node-changes');
  assert.deepEqual(continuous.history.undo[0].changes[0].after, continuous.node());
  const silent = paintHistoryAdmissionHarness();
  silent.update('fills', { history: false, historySnapshotKind: 'document-node-changes', presentation: { interactionId: 'silent', phase: 'commit' } });
  assert.equal(silent.node().fills[0].visible, true);
  assert.equal(silent.history.undo.length, 0);
  assert.deepEqual(silent.history.redo, [{ prior: true }]);
});
