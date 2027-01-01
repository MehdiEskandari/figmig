import assert from 'node:assert/strict';
import test from 'node:test';

import {
  IMAGE_TOOLBAR_CROP_PRESETS,
  imageEditorScaleMode,
} from './image-toolbar-presets.js';
import { react } from './quick-toolbar-test-support.mjs';
const iconMarkup = name => react.renderToStaticMarkup(react.createElement(react.QuickToolbarIcon, { name }));

test('image editor maps decoded STRETCH paints to Figma crop mode', () => {
  assert.equal(imageEditorScaleMode({ imageScaleMode: 'STRETCH' }), 'CROP');
  assert.equal(imageEditorScaleMode({ scaleMode: 'stretch' }), 'CROP');
  assert.equal(imageEditorScaleMode({ imageScaleMode: 'FIT' }), 'FIT');
  assert.equal(imageEditorScaleMode({ imageScaleMode: 'TILE' }), 'TILE');
  assert.equal(imageEditorScaleMode({ imageScaleMode: 'unknown' }), 'FILL');
  assert.equal(imageEditorScaleMode(null), 'FILL');
});

test('image-toolbar preset data exposes expected aspect-ratio options', () => {
  const values = IMAGE_TOOLBAR_CROP_PRESETS.map((item) => item.value);
  assert.deepEqual(values, ['custom', 'original', 'square', 'landscape', 'portrait']);
  const landscape = IMAGE_TOOLBAR_CROP_PRESETS.find((item) => item.value === 'landscape');
  assert.ok(Array.isArray(landscape?.submenu));
  assert.equal(landscape.submenu.length, 3);
});

test('React crop icons render every native preset plus its selected check', () => {
  const square = iconMarkup('crop-square');
  const check = iconMarkup('crop-check');
  const portrait = iconMarkup('crop-portrait');
  assert.match(square, /^<svg/);
  assert.match(check, /M9.55/);
  assert.match(portrait, /<path/);
  for (const item of IMAGE_TOOLBAR_CROP_PRESETS) {
    assert.match(iconMarkup(`crop-${item.icon}`), /^<svg[^>]*viewBox="0 0 24 24"/, item.value);
  }
});

test('image-toolbar crop chevron helper remains stable', () => {
  const chevron = iconMarkup('cropChevron');
  assert.match(chevron, /quick-toolbar-crop-preset-chevron/);
  assert.match(chevron, /viewBox="0 0 24 24"/);
});
