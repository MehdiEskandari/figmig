import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createDrawPresetsData } from './draw-presets-data.js';

const {
  DEFAULT_DRAW_BRUSH_PRESET_ID,
  DEFAULT_DRAW_PENCIL_PRESET_ID,
  DRAW_BRUSH_PRESET_BY_ID,
  DRAW_BRUSH_PRESETS,
  DRAW_PENCIL_PRESET_BY_ID,
  DRAW_PENCIL_PRESETS,
} = createDrawPresetsData();

test('viewer creates fresh draw preset state inside each bootstrap invocation', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const bootstrapIndex = source.indexOf('function bootstrapViewer(');
  const factoryCallIndex = source.indexOf('createDrawPresetsData()', bootstrapIndex);

  assert.ok(bootstrapIndex >= 0, 'viewer must define bootstrapViewer');
  assert.ok(factoryCallIndex > bootstrapIndex, 'viewer must create draw presets inside bootstrapViewer');
  assert.doesNotMatch(source, /const\s+DRAW_BRUSH_PRESETS\s*=\s*\[/, 'viewer must not own an inline preset copy');
});

test('separate factory calls do not share mutable collections or records', () => {
  const left = createDrawPresetsData();
  const right = createDrawPresetsData();

  assert.notStrictEqual(left.DRAW_BRUSH_PRESETS, right.DRAW_BRUSH_PRESETS);
  assert.notStrictEqual(left.DRAW_PENCIL_PRESETS, right.DRAW_PENCIL_PRESETS);
  assert.notStrictEqual(left.DRAW_BRUSH_PRESET_BY_ID, right.DRAW_BRUSH_PRESET_BY_ID);
  assert.notStrictEqual(left.DRAW_PENCIL_PRESET_BY_ID, right.DRAW_PENCIL_PRESET_BY_ID);
  assert.notStrictEqual(left.DRAW_BRUSH_PRESETS[0], right.DRAW_BRUSH_PRESETS[0]);
  assert.notStrictEqual(left.DRAW_PENCIL_PRESETS[0], right.DRAW_PENCIL_PRESETS[0]);

  left.DRAW_BRUSH_PRESETS[0].label = 'Changed only on the left';
  left.DRAW_BRUSH_PRESETS.push({ id: '__left-only__' });
  left.DRAW_BRUSH_PRESET_BY_ID.set('__left-only__', left.DRAW_BRUSH_PRESETS.at(-1));

  assert.equal(right.DRAW_BRUSH_PRESETS[0].label, 'Heist');
  assert.equal(right.DRAW_BRUSH_PRESETS.some((preset) => preset.id === '__left-only__'), false);
  assert.equal(right.DRAW_BRUSH_PRESET_BY_ID.has('__left-only__'), false);
});

test('preserves the brush and pencil preset ID order', () => {
  assert.deepEqual(
    DRAW_BRUSH_PRESETS.map((preset) => preset.id),
    [
      'heist',
      'blockbuster',
      'grindhouse',
      'biopic',
      'spaghetti-western',
      'slasher',
      'hardboiled',
      'verite',
      'epic',
      'screwball',
      'rom-com',
      'noir',
      'propaganda',
      'melodrama',
      'new-wave',
      'bubblegum',
      'witch-house',
      'shoegaze',
      'honky-tonk',
      'screamo',
      'drone',
      'doo-wop',
      'spoken-word',
      'vaporwave',
      'oi',
    ],
  );
  assert.deepEqual(DRAW_PENCIL_PRESETS.map((preset) => preset.id), ['smooth', 'wiggle', 'rough']);
});

test('derives defaults and map values from the same preset objects', () => {
  assert.equal(DEFAULT_DRAW_BRUSH_PRESET_ID, 'heist');
  assert.equal(DEFAULT_DRAW_PENCIL_PRESET_ID, 'smooth');
  assert.strictEqual(DRAW_BRUSH_PRESET_BY_ID.get(DEFAULT_DRAW_BRUSH_PRESET_ID), DRAW_BRUSH_PRESETS[0]);
  assert.strictEqual(DRAW_PENCIL_PRESET_BY_ID.get(DEFAULT_DRAW_PENCIL_PRESET_ID), DRAW_PENCIL_PRESETS[0]);

  for (const preset of DRAW_BRUSH_PRESETS) {
    assert.strictEqual(DRAW_BRUSH_PRESET_BY_ID.get(preset.id), preset);
  }
  for (const preset of DRAW_PENCIL_PRESETS) {
    assert.strictEqual(DRAW_PENCIL_PRESET_BY_ID.get(preset.id), preset);
  }
});

test('preserves representative brush and pencil fields exactly', () => {
  assert.deepEqual(DRAW_BRUSH_PRESET_BY_ID.get('heist'), {
    id: 'heist',
    label: 'Heist',
    weightMultiplier: 1,
    roughness: 0.42,
    previewImage: 'assets/toolbar-draw/brushes/heist.png',
    triggerImage: 'assets/toolbar-draw/brushes/heist-trigger.png',
    previewPath: 'M4 25 C37 12 61 12 88 18 C111 23 134 35 184 10',
    previewWidth: 188,
    previewHeight: 27,
  });
  assert.equal(DRAW_BRUSH_PRESET_BY_ID.get('verite').label, 'Vérité');
  assert.equal(DRAW_BRUSH_PRESET_BY_ID.get('bubblegum').group, 'scatter');
  assert.deepEqual(DRAW_PENCIL_PRESET_BY_ID.get('wiggle'), {
    id: 'wiggle',
    label: 'Wiggle',
    previewImage: 'assets/toolbar-draw/pencils/wiggle.png',
    pointDistance: 1.49,
    smoothing: 1,
    roughness: 0.2,
    cssClass: 'wiggle',
  });
});

test('preserves the current mutable collection and record behavior', () => {
  const brush = DRAW_BRUSH_PRESETS[0];
  const originalLabel = brush.label;
  const sentinel = { id: '__test-preset__' };

  assert.equal(Object.isFrozen(DRAW_BRUSH_PRESETS), false);
  assert.equal(Object.isFrozen(DRAW_PENCIL_PRESETS), false);
  assert.equal(Object.isFrozen(brush), false);
  assert.equal(Object.isFrozen(DRAW_BRUSH_PRESET_BY_ID), false);

  try {
    brush.label = 'Temporary label';
    DRAW_BRUSH_PRESETS.push(sentinel);
    DRAW_BRUSH_PRESET_BY_ID.set(sentinel.id, sentinel);
    assert.equal(brush.label, 'Temporary label');
    assert.strictEqual(DRAW_BRUSH_PRESETS.at(-1), sentinel);
    assert.strictEqual(DRAW_BRUSH_PRESET_BY_ID.get(sentinel.id), sentinel);
  } finally {
    brush.label = originalLabel;
    if (DRAW_BRUSH_PRESETS.at(-1) === sentinel) {
      DRAW_BRUSH_PRESETS.pop();
    }
    DRAW_BRUSH_PRESET_BY_ID.delete(sentinel.id);
  }
});
