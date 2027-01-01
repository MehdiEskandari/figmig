import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { createNumericScrubController } from './numeric-scrub-controller.js';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { createTextInspectorPresentationLifecycle } from './text-inspector-presentation-lifecycle.js';

import { createLayoutNumericTestHarness } from '../inspector/inspector-layout-react-test-support.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerAppRoot = path.resolve(here, '..');
const viewerSource = fs.readFileSync(path.join(viewerAppRoot, 'viewer-app.js'), 'utf8');
const iosManifest = JSON.parse(fs.readFileSync(
  path.join(viewerAppRoot, '../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json'),
  'utf8',
));
const fixtureNode = iosManifest.nodes.find((node) => node.id === '5:1914');

function classList() {
  const values = new Set(['is-scrubbable']);
  return {
    add: (...tokens) => tokens.forEach((token) => values.add(token)),
    contains: (token) => values.has(token),
    remove: (...tokens) => tokens.forEach((token) => values.delete(token)),
  };
}

function createPresentationRecorder() {
  const events = [];
  const presenter = createImmediateLocalPresentation();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      events.push({ surface, snapshot });
      return true;
    });
  }
  return { events, presenter };
}

function assertAtomicFrames(events, expectedRevisions) {
  assert.equal(events.length, expectedRevisions * IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length);
  for (let revision = 1; revision <= expectedRevisions; revision += 1) {
    const frame = events.filter((event) => event.snapshot.revision === revision);
    assert.deepEqual(
      frame.map((event) => event.surface),
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
    );
    assert.equal(
      new Set(frame.map((event) => event.snapshot)).size,
      1,
      `revision ${revision} must deliver one shared snapshot identity`,
    );
  }
}

function createRapidScrubHarness() {
  assert.ok(fixtureNode, 'large iOS fixture must retain Auto Layout header 5:1914');
  const originalRecord = Object.freeze({ ...fixtureNode });
  let record = originalRecord;
  let sourceWrites = 0;
  let historyEntries = 0;
  let persistenceWrites = 0;
  let refreshSchedules = 0;
  const { events, presenter } = createPresentationRecorder();
  const target = {
    classList: classList(),
    dataset: {
      designAction: '',
      designCurrentValue: String(fixtureNode.itemSpacing),
      designProperty: 'itemSpacing',
      designStep: '1',
    },
    querySelector: () => null,
    closest: () => target,
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  const state = {
    inspectorMutationPreview: { kind: 'layout' },
    numericScrub: null,
  };
  const documentRef = {
    body: { appendChild() {} },
    createElement() {
      return {
        className: '',
        dataset: {},
        innerHTML: '',
        remove() {},
        setAttribute() {},
        style: {},
      };
    },
    pointerLockElement: null,
  };
  const windowRef = {
    innerHeight: 800,
    innerWidth: 1200,
    requestAnimationFrame(callback) {
      callback();
      return 1;
    },
    cancelAnimationFrame() {},
    setTimeout(callback) {
      callback();
      return 1;
    },
  };
  const controller = createNumericScrubController({
    state,
    el: { inspectorBody: {} },
    documentRef,
    windowRef,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    numericScrubSpeedMultiplier: () => 1,
    numericScrubValueFromDelta: (scrub, _event, delta) => scrub.initialValue + delta,
    setPointerCaptureSafe() {},
    releasePointerCaptureSafe() {},
    numericScrubUsesFixedSpeed: () => false,
    designInlineFieldLiveCommitsMutation: () => true,
    commitNumericScrubValue: (_target, value, options) => {
      const previousRecord = record;
      record = Object.freeze({ ...record, itemSpacing: value });
      if (historyEntries === 0) {
        historyEntries = 1;
      }
      sourceWrites += 1;
      presenter.publish({
        owner: 'document',
        targetId: record.id,
        previousRecord,
        record,
        source: 'inspector-continuous',
        kind: 'layout',
        interactionId: options.interactionId,
        phase: options.phase,
      });
    },
    clearPaintMutationRefresh() {},
    schedulePaintMutationRefresh() {},
    scheduleInspectorMutationRefresh() {
      refreshSchedules += 1;
    },
    scheduleInspectorMutationPreviewRelease() {},
    refreshLocalInspectorAfterLiveMutation() {},
    createNumericScrubInteractionId: (_target, event) => (
      `inspector-layout-itemSpacing:${fixtureNode.id}:${event.pointerId}`
    ),
    finishNumericScrubInteraction: (scrub, phase) => {
      const previousRecord = record;
      if (phase === 'cancel') {
        record = originalRecord;
        historyEntries = 0;
      } else {
        persistenceWrites += 1;
      }
      presenter.publish({
        owner: 'document',
        targetId: record.id,
        previousRecord,
        record,
        source: 'inspector-continuous',
        kind: 'layout',
        interactionId: scrub.interactionId,
        phase,
      });
    },
  });
  return {
    controller,
    events,
    originalRecord,
    target,
    getRecord: () => record,
    getCounts: () => ({
      historyEntries,
      persistenceWrites,
      refreshSchedules,
      sourceWrites,
    }),
  };
}

function scrubEvent(pointerId, clientX, type = 'pointermove') {
  return {
    type,
    pointerId,
    clientX,
    clientY: 20,
    movementX: 1,
    preventDefault() {},
  };
}

test('large iOS fixture locks a real Auto Layout numeric editing target', () => {
  assert.equal(iosManifest.pages.length, 12);
  assert.equal(iosManifest.nodes.length, 8267);
  assert.deepEqual(
    {
      height: fixtureNode.height,
      id: fixtureNode.id,
      itemSpacing: fixtureNode.itemSpacing,
      layoutMode: fixtureNode.layoutMode,
      name: fixtureNode.name,
      pageId: fixtureNode.pageId,
      type: fixtureNode.type,
      width: fixtureNode.width,
    },
    {
      height: 120,
      id: '5:1914',
      itemSpacing: 32,
      layoutMode: 'VERTICAL',
      name: '_Header',
      pageId: '5:54',
      type: 'INSTANCE',
      width: 730,
    },
  );
});

test('120 rapid scrub updates publish synchronously and terminate with one history/persist/refresh boundary', () => {
  const harness = createRapidScrubHarness();
  harness.controller.beginNumericScrub(harness.target, scrubEvent(81, 10, 'pointerdown'));
  for (let index = 0; index < 120; index += 1) {
    const before = harness.events.length;
    harness.controller.updateNumericScrub(scrubEvent(81, 14 + index));
    assert.equal(
      harness.events.length - before,
      IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length,
      `update ${index + 1} must synchronously reach every canonical surface`,
    );
  }
  harness.controller.endNumericScrub(scrubEvent(81, 134, 'pointerup'));

  assert.deepEqual(harness.getCounts(), {
    historyEntries: 1,
    persistenceWrites: 1,
    refreshSchedules: 1,
    sourceWrites: 120,
  });
  assert.equal(harness.getRecord().itemSpacing, 155);
  assert.deepEqual(
    [...new Set(harness.events.map((event) => event.snapshot.interactionId))],
    ['inspector-layout-itemSpacing:5:1914:81'],
  );
  assert.equal(harness.events.at(-1).snapshot.phase, 'commit');
  assertAtomicFrames(harness.events, 121);
});

test('pointer cancellation restores the exact captured iOS record before the shared terminal frame', () => {
  const harness = createRapidScrubHarness();
  harness.controller.beginNumericScrub(harness.target, scrubEvent(82, 10, 'pointerdown'));
  for (let index = 0; index < 80; index += 1) {
    harness.controller.updateNumericScrub(scrubEvent(82, 14 + index));
  }
  harness.controller.endNumericScrub(scrubEvent(82, 94, 'pointercancel'));
  harness.controller.updateNumericScrub(scrubEvent(82, 95));

  assert.equal(harness.getRecord(), harness.originalRecord);
  assert.deepEqual(harness.getCounts(), {
    historyEntries: 0,
    persistenceWrites: 0,
    refreshSchedules: 1,
    sourceWrites: 80,
  });
  const terminal = harness.events.slice(-IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length);
  assert.deepEqual(terminal.map((event) => event.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
  assert.ok(terminal.every((event) => event.snapshot.phase === 'cancel'));
  assert.ok(terminal.every((event) => event.snapshot.record === harness.originalRecord));
  assertAtomicFrames(harness.events, 81);
});

test('100 typed layout values share one stable lifecycle while refresh requests coalesce to one frame', () => {
  const lifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'layout-inspector' });
  const { events, presenter } = createPresentationRecorder();
  let record = Object.freeze({ ...fixtureNode });
  let historyEntries = 0;
  let persistenceWrites = 0;
  let refreshRequests = 0;
  let refreshFrames = 0;
  let framePending = false;
  const key = `document:${fixtureNode.id}:numeric:itemSpacing`;

  const requestRefresh = () => {
    refreshRequests += 1;
    if (framePending) {
      return;
    }
    framePending = true;
  };
  for (let index = 0; index < 100; index += 1) {
    const metadata = lifecycle.update(key);
    const previousRecord = record;
    record = Object.freeze({ ...record, itemSpacing: 33 + index });
    historyEntries = 1;
    requestRefresh();
    const before = events.length;
    presenter.publish({
      owner: 'document',
      targetId: record.id,
      previousRecord,
      record,
      source: 'inspector-continuous',
      kind: 'layout',
      ...metadata,
    });
    assert.equal(events.length - before, IMMEDIATE_LOCAL_PRESENTATION_SURFACES.length);
  }
  if (framePending) {
    framePending = false;
    refreshFrames += 1;
  }
  const terminal = lifecycle.finish(key, 'commit');
  persistenceWrites += 1;
  presenter.publish({
    owner: 'document',
    targetId: record.id,
    previousRecord: record,
    record,
    source: 'inspector-continuous',
    kind: 'layout',
    ...terminal,
  });

  assert.equal(historyEntries, 1);
  assert.equal(persistenceWrites, 1);
  assert.equal(refreshRequests, 100);
  assert.equal(refreshFrames, 1);
  assert.deepEqual(
    [...new Set(events.map((event) => event.snapshot.interactionId))],
    ['layout-inspector-1'],
  );
  assert.deepEqual(
    [...new Set(events.map((event) => event.snapshot.phase))],
    ['start', 'update', 'commit'],
  );
  assertAtomicFrames(events, 101);
});

test('actual Layout store preserves full decoded records and history across previews/cancel while native refresh stays coalesced', async () => {
  const h = await createLayoutNumericTestHarness({ records: [structuredClone(fixtureNode)] });
  try {
    h.store.getState().changeUi({ paddingIndependent: true });
    assert.equal(h.store.getState().beginEdit('paddingLeft'), true);
    const original = h.record().paddingLeft || 0;
    for (let offset = 1; offset <= 100; offset++) {
      assert.equal(h.store.getState().setDraft(String(original + offset)), true);
      assert.equal(h.record().paddingLeft, original + offset);
      assert.equal(h.history.undo.length, 1, 'All accepted previews share one native history owner');
      assert.deepEqual(h.record(), { ...h.original[0], paddingLeft: original + offset });
    }
    const count = h.calls.length;
    assert.equal(h.store.getState().setDraft(String(original + 100)), true);assert.equal(h.calls.length, count);
    assert.equal(h.store.getState().finishEdit(true), false, 'Cancelled text edit is not an accepted commit');
    assert.deepEqual(h.records(), h.original, 'Complete decoded metadata is restored, not just padding');
    assert.equal(h.history.undo.length, 0);assert.equal(h.history.redo[0], h.initialRedo);
    assert.deepEqual(h.stored().records, h.original);
    assert.deepEqual(h.terminals, ['cancel']);
    assert.equal(h.published.at(-1).phase, 'cancel');
    h.store.getState().finishEdit();assert.equal(h.terminals.length, 1);
  } finally { h.dispose(); }
  const between = (startMarker, endMarker) => {
    const start = viewerSource.indexOf(startMarker), end = viewerSource.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, `Current boundary ${startMarker}`);return viewerSource.slice(start, end);
  };
  const capture = between('function captureInspectorLayout(', 'function applyInspectorLayoutValue(');
  const apply = between('function applyInspectorLayoutValue(', 'function finishInspectorLayout(');
  const terminal = between('function finishInspectorLayout(', 'function publishInspectorLayout(');
  assert.match(capture, /captureInspectorLayoutTargets\(/);
  assert.match(capture, /inspectorLayoutHistory\.capture\(captured\)/);
  assert.match(apply, /lifecycle\.willWrite\(changes\)[\s\S]*inspectorLayoutHistory\.willWrite\(captured, changes, metadata\)/);
  assert.match(terminal, /syncInspectorSelectionRecordsFast\(/);
  assert.match(terminal, /metadata\.phase === 'cancel'[\s\S]*inspectorLayoutHistory\.rollback\(captured\)/);
  assert.match(terminal, /publishWhenUnchanged: true/);
  assert.doesNotMatch(apply + terminal, /\brenderCanvas\(/);
  const updateOwner = String(installedNative('updateSelectedNodeInteractive', {}));
  assert.doesNotMatch(updateOwner, /\brenderCanvas\(/);
  const schedulerOwner = between('function scheduleLiveMutationRefreshFrame(', 'function schedulePaintMutationPreviewRelease(');
  assert.match(schedulerOwner, /inspectorPipelineAudit\.liveRefreshSchedules \+= 1/);
  assert.match(schedulerOwner, /inspectorPipelineAudit\.liveRefreshCoalesced \+= 1;\s*return;/);
  assert.match(schedulerOwner, /window\.requestAnimationFrame\(\(\) => \{/);
  const radiusSupportOwner = between('function documentNodeSupportsRadiusHandles(', 'function localRadiusHandleDisplayOffset(');
  assert.ok(radiusSupportOwner.indexOf('if (!radiusEligibleType)') < radiusSupportOwner.indexOf('documentNodeSelectableForMove(node)'),
    'non-radius nodes skip ancestry-aware selection eligibility work');
});
