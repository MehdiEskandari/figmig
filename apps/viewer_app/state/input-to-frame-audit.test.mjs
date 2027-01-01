import assert from 'node:assert/strict';
import test from 'node:test';

import { createInputToFrameAudit } from './input-to-frame-audit.js';

function auditHarness(options = {}) {
  let now = 100;
  const frames = [];
  const afterFrames = [];
  const emitted = [];
  const audit = createInputToFrameAudit({
    enabled: true,
    ...options,
    now: () => now,
    scheduleFrame: (callback) => frames.push(callback),
    afterFrame: (callback) => afterFrames.push(callback),
    onSample: (sample, summary) => emitted.push({ sample, summary }),
  });
  return {
    audit,
    emitted,
    frames,
    afterFrames,
    setNow: (value) => { now = value; },
  };
}

function atomicPublication(revision, completedAt, durationMs = 8) {
  return {
    kind: 'publication',
    source: 'inspector-continuous',
    presentationKind: 'layout',
    phase: 'update',
    snapshot: { revision },
    publication: { atomic: true },
    timing: {
      startedAt: completedAt - durationMs,
      completedAt,
      durationMs,
      surfaceTimings: {
        canvas: { durationMs: durationMs - 1 },
        inspector: { durationMs: 1 },
      },
    },
  };
}

test('records trusted input through the post-frame task without serializing field values', () => {
  const harness = auditHarness();
  const target = {
    tagName: 'INPUT',
    dataset: { designAction: 'layout-padding-pair', designProperty: 'horizontal' },
    getAttribute: (name) => name === 'aria-label' ? 'Horizontal padding' : '',
  };
  harness.audit.captureInput({
    type: 'input',
    timeStamp: 95,
    isTrusted: true,
    target,
  });
  harness.setNow(108);
  assert.equal(harness.audit.observePublication(atomicPublication(7, 108)), true);
  assert.equal(harness.frames.length, 1);

  harness.setNow(116);
  harness.frames.shift()(116);
  assert.equal(harness.afterFrames.length, 1);
  harness.setNow(118);
  harness.afterFrames.shift()();

  assert.equal(harness.emitted.length, 1);
  assert.deepEqual(harness.emitted[0].sample, {
    sequence: 1,
    inputType: 'input',
    trusted: true,
    target: {
      tag: 'input',
      role: '',
      ariaLabel: 'Horizontal padding',
      action: 'layout-padding-pair',
      property: 'horizontal',
    },
    revision: 7,
    source: 'inspector-continuous',
    kind: 'layout',
    phase: 'update',
    inputStartedAt: 95,
    inputObservedAt: 100,
    inputEventTimestamp: 95,
    publicationStartedAt: 100,
    publicationCompletedAt: 108,
    frameStartedAt: 116,
    presentedAt: 118,
    inputToPublicationMs: 13,
    publicationDurationMs: 8,
    publicationToFrameMs: 8,
    inputToFrameMs: 21,
    inputToPostFrameMs: 23,
    frameToPostFrameMs: 2,
    withinBudget: false,
    surfaceMs: { canvas: 7, inspector: 1 },
  });
  assert.equal(harness.emitted[0].summary.p95InputToFrameMs, 21);
  assert.equal(JSON.stringify(harness.emitted[0]).includes('value'), false);
});

test('coalesces multiple atomic publications before one frame to the latest revision', () => {
  const harness = auditHarness();
  harness.audit.captureInput({ type: 'pointermove', timeStamp: 99, isTrusted: true });
  harness.setNow(104);
  assert.equal(harness.audit.observePublication(atomicPublication(2, 104, 3)), true);
  harness.setNow(109);
  assert.equal(harness.audit.observePublication(atomicPublication(3, 109, 4)), true);
  assert.equal(harness.frames.length, 1);
  harness.setNow(116);
  harness.frames.shift()(116);
  harness.setNow(117);
  harness.afterFrames.shift()();

  assert.equal(harness.emitted.length, 1);
  assert.equal(harness.emitted[0].sample.revision, 3);
  assert.equal(harness.emitted[0].sample.inputToFrameMs, 17);
});

test('uses capture time for synthetic automation events whose timestamps predate dispatch', () => {
  const harness = auditHarness();
  harness.audit.captureInput({ type: 'input', timeStamp: 12, isTrusted: false });
  harness.setNow(108);
  harness.audit.observePublication(atomicPublication(4, 108));
  harness.setNow(116);
  harness.frames.shift()(116);
  harness.setNow(118);
  harness.afterFrames.shift()();

  assert.equal(harness.emitted[0].sample.trusted, false);
  assert.equal(harness.emitted[0].sample.inputEventTimestamp, 12);
  assert.equal(harness.emitted[0].sample.inputStartedAt, 100);
  assert.equal(harness.emitted[0].sample.inputToFrameMs, 16);
  assert.equal(harness.emitted[0].sample.inputToPostFrameMs, 18);
});

test('uses rAF callback execution time when the supplied frame timestamp is stale', () => {
  const harness = auditHarness();
  harness.audit.captureInput({ type: 'input', timeStamp: 100, isTrusted: true });
  harness.setNow(120);
  harness.audit.observePublication(atomicPublication(5, 120));
  harness.setNow(132);
  harness.frames.shift()(110);
  harness.setNow(134);
  harness.afterFrames.shift()();

  assert.equal(harness.emitted[0].sample.publicationCompletedAt, 120);
  assert.equal(harness.emitted[0].sample.frameStartedAt, 132);
  assert.equal(harness.emitted[0].sample.inputToFrameMs, 32);
  assert.equal(harness.emitted[0].sample.publicationToFrameMs, 12);
});

test('ignores untrusted input, non-atomic publications, and stale input', () => {
  const harness = auditHarness({ trustedOnly: true });
  assert.equal(harness.audit.captureInput({ type: 'input', isTrusted: false }), false);
  assert.equal(harness.audit.observePublication(atomicPublication(1, 101)), false);

  harness.audit.captureInput({ type: 'input', timeStamp: 100, isTrusted: true });
  const nonAtomic = atomicPublication(2, 102);
  nonAtomic.publication.atomic = false;
  assert.equal(harness.audit.observePublication(nonAtomic), false);

  harness.setNow(1200);
  assert.equal(harness.audit.observePublication(atomicPublication(3, 1200)), false);
  assert.equal(harness.frames.length, 0);
});
