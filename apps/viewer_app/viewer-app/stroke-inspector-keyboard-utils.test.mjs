import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { strokeInspectorRadioRovingIndex } from './stroke-inspector-keyboard-utils.js';
import { createStrokeSectionRenderer } from '../inspector/stroke-section.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function renderer() {
  return createStrokeSectionRenderer({
    state: {},
    utils: { formatMetric: (value) => String(value) },
    escapeHtml: (value) => String(value),
    figmaIconMarkup: (name) => `<i>${name}</i>`,
    designSectionMarkup: (_id, _title, _subtitle, body) => body,
    designControlDataAttrs: ({ property, min }) => `data-design-property="${property}" data-design-min="${min}"`,
    designMenuIsOpen: () => false,
    designFlyoutPosition: () => ({ left: 100, top: 120 }),
    strokeSettingsPopoverPosition: () => ({ left: 100, top: 120 }),
    getFillSectionRenderer: () => ({
      designFillRowMarkup: () => '',
      designFillHeaderActionsMarkup: () => '',
    }),
    strokeSideWeights: () => ({}),
    STROKE_ALIGN_OPTIONS: [],
    STROKE_ENDPOINT_OPTIONS: [
      { value: 'NONE', label: 'None', icon: 'strokeEndpointNone' },
      { value: 'ROUND', label: 'Round', icon: 'strokeEndpointRound' },
    ],
    STROKE_JOIN_OPTIONS: [],
    STROKE_SIDE_OPTIONS: [],
  });
}

function advancedStrokeMarkup(overrides = {}) {
  return renderer().designStrokeAdvancedPopoverMarkup({
    id: '1343:17099',
    name: 'pointer',
    type: 'VECTOR',
    strokes: [{ type: 'SOLID', color: '#ffffff', opacity: 1 }],
    strokeAlign: 'OUTSIDE',
    strokeWeight: 1,
    strokeCap: 'SQUARE',
    strokeJoin: 'MITER',
    ...overrides,
  }, {});
}

test('real iOS advanced Stroke groups expose exactly one tab stop per enabled radio group', () => {
  const markup = advancedStrokeMarkup();
  const typeGroup = markup.match(/<div class="design-stroke-settings-modes"[\s\S]*?<\/div>/)?.[0] || '';
  const joinGroup = markup.match(/<div class="design-stroke-settings-radio-group" role="radiogroup" aria-label="Join"[\s\S]*?<\/div>/)?.[0] || '';

  assert.match(typeGroup, /aria-label="Basic" aria-checked="true" tabindex="0"/);
  assert.equal((typeGroup.match(/tabindex="-1"/g) || []).length, 2);
  assert.match(joinGroup, /aria-label="Miter" aria-checked="true" tabindex="0"/);
  assert.equal((joinGroup.match(/tabindex="-1"/g) || []).length, 2);
});

test('advanced Stroke radio arrows wrap and Home End resolve exact boundaries', () => {
  assert.equal(strokeInspectorRadioRovingIndex({ count: 3, currentIndex: 0, key: 'ArrowLeft' }), 2);
  assert.equal(strokeInspectorRadioRovingIndex({ count: 3, currentIndex: 2, key: 'ArrowRight' }), 0);
  assert.equal(strokeInspectorRadioRovingIndex({ count: 3, currentIndex: 1, key: 'ArrowUp' }), 0);
  assert.equal(strokeInspectorRadioRovingIndex({ count: 3, currentIndex: 1, key: 'ArrowDown' }), 2);
  assert.equal(strokeInspectorRadioRovingIndex({ count: 3, currentIndex: 2, key: 'Home' }), 0);
  assert.equal(strokeInspectorRadioRovingIndex({ count: 3, currentIndex: 0, key: 'End' }), 2);
  assert.equal(strokeInspectorRadioRovingIndex({ count: 0, currentIndex: 0, key: 'End' }), -1);
});

test('advanced Stroke radio keyboard activates the existing mutation and restores exact option focus', () => {
  assert.match(
    viewerSource,
    /const strokeSettingsRadio = event\.target\.closest\([\s\S]*?strokeInspectorRadioRovingIndex\(\{[\s\S]*?nextRadio\.click\(\)/,
  );
  assert.match(
    viewerSource,
    /if \(strokeSettingsPopoverAction\) \{[\s\S]*?renderDesignFlyouts\(\);[\s\S]*?focusStrokeSettingsAction\([\s\S]*?menuOption\.dataset\.designAction[\s\S]*?menuOption\.dataset\.designValue/,
  );
  assert.match(
    viewerSource,
    /if \(action === 'set-stroke-join'\) \{[\s\S]*?strokeJoin: String\(value \|\| ''\)\.toUpperCase\(\)/,
  );
  assert.match(
    viewerSource,
    /commitSelectedNodeMutation\(\(node\) => \{[\s\S]*?kind: previewKind,[\s\S]*?skipInspector: preserveOpenStrokeSettingsInspector/,
  );
});
