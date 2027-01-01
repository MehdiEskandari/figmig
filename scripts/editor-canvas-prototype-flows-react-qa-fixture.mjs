import assert from 'node:assert/strict';
import { createPrototypeReactQaFixture, materializePrototypeReactQaRecords } from './editor-prototype-react-qa-fixture.mjs';

export { PROTOTYPE_QA_NAME, PROTOTYPE_QA_MARKER, PROTOTYPE_QA_SESSION, PROTOTYPE_QA_MANIFEST,
  PROTOTYPE_QA_VIEW_DOCUMENT, prototypeReactQaUrl, installPrototypeReactQaReadonlyServices } from './editor-prototype-react-qa-fixture.mjs';
export const CANVAS_FLOW_QA_MARKER = 'editor-canvas-prototype-flows-atomic-qa-v1';
export const CANVAS_FLOW_QA_IDS = Object.freeze({ alpha: 'qa-frame-a', beta: 'qa-frame-b', blank: 'qa-empty',
  locked: 'qa-locked', nested: 'qa-nested', otherPage: 'qa-other-frame' });

/** Fresh private loader input. Every native record and authored Flow retains
 * unrelated sentinels; the fixture never replaces a human document. */
export function createCanvasPrototypeFlowsReactQaFixture() {
  const fixture = createPrototypeReactQaFixture();
  fixture.meta.canvas_flow_fixture = CANVAS_FLOW_QA_MARKER;
  const blank = fixture.nodes.find(node => node.id === CANVAS_FLOW_QA_IDS.blank);
  const nested = fixture.nodes.find(node => node.id === CANVAS_FLOW_QA_IDS.nested);
  assert.ok(blank && nested);
  blank.prototypeStartingPoint = { name: '', description: 'Blank native name remains blank',
    qaFlowPrivate: { keep: ['blank', 41] } };
  nested.prototypeStartingPoint = { name: 'Nested imported flow', description: 'Nested owner remains private',
    qaFlowPrivate: { keep: ['nested', 37] } };
  return fixture;
}

/** Reuse the actual persisted-node delta decoder, then retain the complete
 * persisted Motion owners too. Raw history is captured separately, unchanged. */
export function materializeCanvasPrototypeFlowsReactQaRecords(fixture, scene) {
  const records = materializePrototypeReactQaRecords(fixture, scene);
  return { ...records, motion: {
    keyframes: structuredClone(scene?.motionKeyframes || {}),
    values: structuredClone(scene?.motionValuesByNode || {}),
    durationMs: Number(scene?.motionDurationMs) || 2000,
    zoomPercent: Number(scene?.motionZoomPercent) || 100,
    loop: !!scene?.motionLoop, autoKeyframe: !!scene?.motionAutoKeyframe,
  } };
}
