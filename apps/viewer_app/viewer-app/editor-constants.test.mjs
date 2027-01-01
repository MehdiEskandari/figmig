import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BOOLEAN_OPERATION_VALUES,
  FONT_FAMILY_SUBSTITUTIONS,
  LOCAL_EXPORT_MAX_DIMENSION,
  LOCAL_EXPORT_MAX_PIXELS,
  PASTE_IMAGE_MAX_BYTES,
  SUPPORTED_PASTE_IMAGE_MIME,
  UNGROUPABLE_CONTAINER_TYPES,
  VIEWER_CLIPBOARD_KEY,
  VIEWER_CLIPBOARD_VERSION,
  VIEWER_PASTE_OFFSET_PX,
} from './editor-constants.js';

test('editor constants keep expected operation and exclusion sets', () => {
  assert.equal(typeof LOCAL_EXPORT_MAX_DIMENSION, 'number');
  assert.equal(LOCAL_EXPORT_MAX_DIMENSION > 0, true);
  assert.equal(typeof LOCAL_EXPORT_MAX_PIXELS, 'number');
  assert.equal(LOCAL_EXPORT_MAX_PIXELS > 0, true);
  assert.equal(typeof VIEWER_CLIPBOARD_KEY, 'string');
  assert.equal(VIEWER_CLIPBOARD_KEY, '_figma_clipboard');
  assert.equal(VIEWER_CLIPBOARD_VERSION, 1);
  assert.equal(VIEWER_PASTE_OFFSET_PX, 20);
  assert.equal(VIEWER_PASTE_OFFSET_PX > 0, true);
  assert.equal(BOOLEAN_OPERATION_VALUES instanceof Set, true);
  assert.equal(BOOLEAN_OPERATION_VALUES.has('UNION'), true);
  assert.equal(BOOLEAN_OPERATION_VALUES.has('EXCLUDE'), true);
  assert.equal(UNGROUPABLE_CONTAINER_TYPES instanceof Set, true);
  assert.equal(UNGROUPABLE_CONTAINER_TYPES.has('FRAME'), true);
});

test('editor constants define safe paste limits and supported image mime types', () => {
  assert.equal(PASTE_IMAGE_MAX_BYTES, 10 * 1024 * 1024);
  assert.equal(SUPPORTED_PASTE_IMAGE_MIME instanceof RegExp, true);
  assert.equal(SUPPORTED_PASTE_IMAGE_MIME.test('image/png'), true);
  assert.equal(SUPPORTED_PASTE_IMAGE_MIME.test('image/svg+xml'), true);
  assert.equal(SUPPORTED_PASTE_IMAGE_MIME.test('image/bmp'), false);
});

test('editor constants map font substitution families consistently', () => {
  assert.equal(FONT_FAMILY_SUBSTITUTIONS.get('inter')?.includes('Inter'), true);
  assert.equal(FONT_FAMILY_SUBSTITUTIONS.get('iransansfanum')[0], 'IRANSansXFaNum');
  assert.equal(FONT_FAMILY_SUBSTITUTIONS.get('varela').includes('Varela Round'), true);
  assert.deepEqual(
    FONT_FAMILY_SUBSTITUTIONS.get('sf pro text')?.slice(0, 2),
    ['SF Pro Text', 'SF Pro Display'],
  );
  assert.equal(Array.from(FONT_FAMILY_SUBSTITUTIONS.keys()).includes('yekan bakh fanum'), true);
});
