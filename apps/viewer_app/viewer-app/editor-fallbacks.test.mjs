import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { nativeLineLocalMetrics } from './native-line-geometry-utils.js';
import { imageCropTransformForZoomValue, IDENTITY_IMAGE_PAINT_TRANSFORM } from './image-paint-editor-lifecycle.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const installed = (name, env) => Function(...Object.keys(env), `return (${viewerFunctionSource(source, name)});`)(...Object.values(env));

test('legacy line handles follow stored points or box geometry independently of stroke paint', () => {
  const handles = installed('documentLineHandleMetrics', { nativeLineLocalMetrics, roundMetric: n => n });
  const strokes = [{ type: 'GRADIENT_LINEAR' }];
  assert.deepEqual(handles({ width: 120, height: 1, strokes }), { x1: 0, y1: 0.5, x2: 120, y2: 0.5 });
  assert.deepEqual(handles({ width: 1, height: 80 }), { x1: 0.5, y1: 0, x2: 0.5, y2: 80 });
  assert.deepEqual(handles({ width: 100, height: 50 }), { x1: 0, y1: 0, x2: 100, y2: 50 });
  assert.deepEqual(handles({ localLineStartX: 40, localLineStartY: 0, localLineEndX: 0, localLineEndY: 20 }),
    { x1: 40, y1: 0, x2: 0, y2: 20 });
});

test('crop reset and initial drag on images without a stored transform use identity', () => {
  const state = { imageToolbarMode: 'crop', selectedId: 'node' };
  const rect = { x: 0, y: 0, w: 100, h: 100 };
  const env = {
    imageCropTransformForZoomValue, state, el: {}, shouldShowImageQuickToolbar: () => true,
    selectedImageToolbarWorldRect: () => rect, activeImageFillPaintForSelectedNode: () => ({ type: 'IMAGE' }),
    cropTransformToWorldAreaRect: () => rect, scenePointFromClient: () => ({ x: 50, y: 50 }),
    imageToolbarLastHoverPoint: null, clampImageToolbarAreaPoint: point => point, selectedNode: () => ({ id: 'node' }),
    nextImmediatePointerInteractionId: () => 'drag', eventPointerIdentifier: event => event.pointerId,
    normalizedRenderRect: value => value, clonePaint: structuredClone, cloneNodeRecord: structuredClone,
    captureLocalHistoryCursor: () => null, publishImageToolbarCropPresentation() {}, setPointerCaptureSafe() {},
  };
  assert.deepEqual(installed('cropTransformForAspectRatio', env)(null, rect, null), IDENTITY_IMAGE_PAINT_TRANSFORM);
  const event = { pointerId: 7, target: { closest: () => ({ dataset: {} }) }, preventDefault() {}, stopPropagation() {} };
  assert.equal(installed('beginImageToolbarCropDrag', env)(event), true);
  assert.deepEqual(state.imageToolbarCropDrag.startTransform, IDENTITY_IMAGE_PAINT_TRANSFORM);
});

test('local radius, link and motion previews look up escaped object ids even when the element is absent', () => {
  const id = 'a"b', queries = [];
  const env = {
    state: { activeLocalObjectId: id, localRadiusDrag: { objectId: id } },
    el: { sceneStageContent: { querySelector(selector) { queries.push(selector); return null; } } },
    CSS: { escape(value) { assert.equal(value, id); return 'escaped'; } },
    syncRadiusDragTooltip: element => !!element,
  };
  assert.equal(installed('syncLocalRadiusDragTooltip', env)({ id, cornerRadius: 4 }), false);
  assert.equal(installed('designTextLinkPopoverMarkup', env)({}, null), '');
  assert.equal(installed('renderMotionLocalScenePreview', env)({}, {}), false);
  assert.deepEqual(queries, Array(3).fill('[data-local-object-id="escaped"]'));
});
