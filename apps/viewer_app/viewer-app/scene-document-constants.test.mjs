import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CANVAS_VIEWPORT_CULL_PADDING_PX,
  COMPLEX_TEXT_SHAPING_RE,
  RTL_TEXT_RE,
  GPU_DOCUMENT_PARTIAL_MAX_NODES,
  INTERACTION_EDGE_AUTOPAN_FRAME_MS,
  INTERACTION_EDGE_AUTOPAN_MAX_SPEED_PX_PER_SECOND,
  INTERACTIVE_SCENE_REFRESH_DELAY_MS,
  PARITY_TRACE_TEXT_NODE_IDS,
  SCENE_CHROME_TEXT_ATLAS_IMAGE_ID_BASE,
  SCENE_DOC_TILE_BAND_RATIO,
  SCENE_DOC_TILE_TARGET_SCREEN_PX,
  SCENE_DOCUMENT_MAX_PIXELS,
  SCENE_DOCUMENT_MARKUP_CSS,
  SCENE_DOCUMENT_RASTER_SCALE_HYSTERESIS,
  SCENE_DOCUMENT_RASTER_SCALE_STEP,
  SCENE_DOCUMENT_TILE_IMAGE_ID_BASE,
  SCENE_TEXT_ATLAS_IMAGE_ID_BASE,
  SCENE_TEXT_GLYPH_SDF_PADDING_PX,
  SCENE_TEXT_GLYPH_SDF_RANGE_PX,
  SCENE_TEXT_USE_GPU_GLYPHS,
} from './scene-document-constants.js';

test('scene-document constants keep expected tuning values', () => {
  assert.equal(CANVAS_VIEWPORT_CULL_PADDING_PX, 320);
  assert.equal(INTERACTION_EDGE_AUTOPAN_FRAME_MS, 1000 / 60);
  assert.equal(INTERACTION_EDGE_AUTOPAN_MAX_SPEED_PX_PER_SECOND, 960);
  assert.equal(INTERACTIVE_SCENE_REFRESH_DELAY_MS, 120);
  assert.equal(GPU_DOCUMENT_PARTIAL_MAX_NODES, 900);
  assert.equal(SCENE_DOC_TILE_TARGET_SCREEN_PX, 1024);
  assert.equal(SCENE_DOC_TILE_BAND_RATIO, 1.5);
  assert.equal(SCENE_DOCUMENT_MAX_PIXELS, 64000000);
  assert.equal(SCENE_DOCUMENT_RASTER_SCALE_STEP, 0.5);
  assert.equal(SCENE_DOCUMENT_RASTER_SCALE_HYSTERESIS, 0.18);
  assert.equal(SCENE_DOCUMENT_TILE_IMAGE_ID_BASE, 960000);
  assert.equal(SCENE_TEXT_ATLAS_IMAGE_ID_BASE, 1000000);
  assert.equal(SCENE_TEXT_GLYPH_SDF_PADDING_PX, 12);
  assert.equal(SCENE_TEXT_GLYPH_SDF_RANGE_PX, 8);
  assert.equal(SCENE_TEXT_USE_GPU_GLYPHS, false);
  assert.equal(PARITY_TRACE_TEXT_NODE_IDS instanceof Set, true);
  assert.equal(PARITY_TRACE_TEXT_NODE_IDS.has('4957:45519'), true);
});

test('scene-document constants provide shared text and selector regex', () => {
  assert.equal(COMPLEX_TEXT_SHAPING_RE.test('العربية'), true);
  assert.equal(RTL_TEXT_RE.test('עברית'), true);
});

test('scene-document css payload is a flat stylesheet string', () => {
  assert.equal(typeof SCENE_DOCUMENT_MARKUP_CSS, 'string');
  assert.ok(SCENE_DOCUMENT_MARKUP_CSS.includes('.scene-preview'));
  assert.ok(SCENE_DOCUMENT_MARKUP_CSS.includes('.text-overlay-node'));
});

test('scene-document base atlas IDs are increasing', () => {
  assert.equal(SCENE_TEXT_ATLAS_IMAGE_ID_BASE, SCENE_CHROME_TEXT_ATLAS_IMAGE_ID_BASE - 100000);
});
