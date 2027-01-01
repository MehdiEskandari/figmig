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

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerAppRoot = path.resolve(here, '..');
const viewerSource = fs.readFileSync(path.join(viewerAppRoot, 'viewer-app.js'), 'utf8');
const videosManifest = JSON.parse(fs.readFileSync(
  path.join(viewerAppRoot, '../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json'),
  'utf8',
));

function classList() {
  const values = new Set(['is-scrubbable']);
  return {
    add: (...tokens) => tokens.forEach((token) => values.add(token)),
    contains: (token) => values.has(token),
    remove: (...tokens) => tokens.forEach((token) => values.delete(token)),
  };
}

function createFixtureHarness() {
  const fixtureNode = videosManifest.nodes.find((node) => node.id === '557:1758');
  assert.ok(fixtureNode, 'Videos fixture must retain Auto Layout frame 557:1758');
  const target = {
    classList: classList(),
    dataset: {
      designCurrentValue: String(fixtureNode.width),
      designProperty: 'width',
      designStep: '1',
    },
    querySelector: () => null,
    closest: () => target,
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  const state = {
    inspectorMutationPreview: { kind: 'position' },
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
  const presentationEvents = [];
  const presenter = createImmediateLocalPresentation();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      presentationEvents.push({
        surface,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        record: snapshot.record,
        revision: snapshot.revision,
      });
      return true;
    });
  }
  let record = Object.freeze({ ...fixtureNode });
  let sourceWrites = 0;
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
      record = Object.freeze({ ...record, width: value });
      sourceWrites += 1;
      presenter.publish({
        owner: 'document',
        targetId: record.id,
        previousRecord,
        record,
        source: 'inspector-continuous',
        kind: 'position',
        interactionId: options.interactionId,
        phase: options.phase,
      });
    },
    clearPaintMutationRefresh() {},
    schedulePaintMutationRefresh() {},
    scheduleInspectorMutationRefresh() {},
    scheduleInspectorMutationPreviewRelease() {},
    refreshLocalInspectorAfterLiveMutation() {},
    createNumericScrubInteractionId: (_target, event) => (
      `inspector-position-width:${fixtureNode.id}:${event.pointerId}`
    ),
    finishNumericScrubInteraction: (scrub, phase) => {
      presenter.publish({
        owner: 'document',
        targetId: record.id,
        previousRecord: record,
        record,
        source: 'inspector-continuous',
        kind: 'position',
        interactionId: scrub.interactionId,
        phase,
      });
    },
  });
  return {
    controller,
    fixtureNode,
    getRecord: () => record,
    getSourceWrites: () => sourceWrites,
    presentationEvents,
    target,
  };
}

test('Videos width scrub publishes one start/update/commit lifecycle to every same-frame surface', () => {
  const harness = createFixtureHarness();
  assert.equal(harness.fixtureNode.name, 'Copy');
  assert.equal(harness.fixtureNode.width, 513);
  assert.equal(harness.fixtureNode.itemSpacing, 32);

  harness.controller.beginNumericScrub(harness.target, {
    pointerId: 41,
    clientX: 10,
    clientY: 20,
  });
  harness.controller.updateNumericScrub({
    pointerId: 41,
    clientX: 14,
    clientY: 20,
    movementX: 4,
    preventDefault() {},
  });
  harness.controller.updateNumericScrub({
    pointerId: 41,
    clientX: 18,
    clientY: 20,
    movementX: 4,
    preventDefault() {},
  });
  harness.controller.endNumericScrub({ type: 'pointerup', pointerId: 41 });
  harness.controller.updateNumericScrub({
    pointerId: 41,
    clientX: 22,
    clientY: 20,
    movementX: 4,
    preventDefault() {},
  });

  assert.equal(harness.getSourceWrites(), 2, 'terminal publication must not duplicate source state');
  assert.equal(harness.getRecord().width, 521);
  assert.deepEqual(
    [...new Set(harness.presentationEvents.map((event) => event.interactionId))],
    ['inspector-position-width:557:1758:41'],
  );
  assert.deepEqual(
    [...new Set(harness.presentationEvents.map((event) => event.phase))],
    ['start', 'update', 'commit'],
  );
  for (const [revision, phase] of [[1, 'start'], [2, 'update'], [3, 'commit']]) {
    const frame = harness.presentationEvents.filter((event) => event.revision === revision);
    assert.deepEqual(frame.map((event) => event.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
    assert.ok(frame.every((event) => event.phase === phase));
    assert.ok(frame.every((event) => event.record.width === (revision === 1 ? 517 : 521)));
  }
});

test('Videos width scrub cancellation terminates every surface and suppresses post-release mutation', () => {
  const harness = createFixtureHarness();
  harness.controller.beginNumericScrub(harness.target, {
    pointerId: 42,
    clientX: 10,
    clientY: 20,
  });
  harness.controller.updateNumericScrub({
    pointerId: 42,
    clientX: 14,
    clientY: 20,
    movementX: 4,
    preventDefault() {},
  });
  harness.controller.endNumericScrub({ type: 'pointercancel', pointerId: 42 });
  harness.controller.updateNumericScrub({
    pointerId: 42,
    clientX: 18,
    clientY: 20,
    movementX: 4,
    preventDefault() {},
  });

  assert.equal(harness.getSourceWrites(), 1);
  assert.equal(harness.getRecord().width, 517);
  assert.deepEqual(
    [...new Set(harness.presentationEvents.map((event) => event.interactionId))],
    ['inspector-position-width:557:1758:42'],
  );
  assert.deepEqual(
    [...new Set(harness.presentationEvents.map((event) => event.phase))],
    ['start', 'cancel'],
  );
  for (const revision of [1, 2]) {
    const frame = harness.presentationEvents.filter((event) => event.revision === revision);
    assert.deepEqual(frame.map((event) => event.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
    assert.ok(frame.every((event) => event.record.width === 517));
  }
});

test('viewer numeric owner forwards lifecycle metadata and publishes terminal no-op frames generically', () => {
  const updateSource = String(installedNative('updateSelectedNodeInteractive', {}));
  const controllerStart = viewerSource.indexOf('createNumericScrubController({');
  const controllerEnd = viewerSource.indexOf('const {', controllerStart + 40);
  const controllerSource = viewerSource.slice(controllerStart, controllerEnd);

  assert.match(controllerSource, /createNumericScrubInteractionId:/);
  assert.match(controllerSource, /finishNumericScrubInteraction:/);
  assert.match(updateSource, /interactionId:\s*options\.interactionId/);
  assert.match(updateSource, /phase:\s*options\.phase/);
  assert.match(updateSource, /\['commit',\s*'cancel'\]\.includes\(options\.phase\)/);
  assert.doesNotMatch(
    updateSource,
    /options\.kind\s*===\s*['"]text['"]\s*&&\s*options\.interactionId/,
  );
});
