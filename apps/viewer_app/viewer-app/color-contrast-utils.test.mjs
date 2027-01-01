import assert from 'node:assert/strict';
import test from 'node:test';

import {
  autocorrectColorForContrast,
  contrastCategoryLabel,
  contrastLevelAvailable,
  contrastLevelLabel,
  contrastRatio,
  contrastThresholdForCategory,
  normalizedContrastCategory,
  rgbHex,
} from './color-contrast-utils.js';

test('contrast categories use the live Figma AA thresholds', () => {
  assert.equal(contrastThresholdForCategory('graphics'), 3);
  assert.equal(contrastThresholdForCategory('large-text'), 3);
  assert.equal(contrastThresholdForCategory('normal-text'), 4.5);
  assert.equal(contrastThresholdForCategory('auto', { isText: false }), 3);
  assert.equal(contrastThresholdForCategory('auto', { isText: true, fontSize: 16, fontWeight: 400 }), 4.5);
  assert.equal(contrastThresholdForCategory('auto', { isText: true, fontSize: 24, fontWeight: 400 }), 3);
  assert.equal(contrastThresholdForCategory('auto', { isText: true, fontSize: 18.67, fontWeight: 700 }), 3);
  assert.equal(contrastThresholdForCategory('normal-text', {}, 'AAA'), 7);
  assert.equal(contrastThresholdForCategory('large-text', {}, 'AAA'), 4.5);
  assert.equal(contrastThresholdForCategory('graphics', {}, 'AAA'), Number.POSITIVE_INFINITY);
});

test('Auto category labels expose the inferred live Figma target', () => {
  assert.equal(normalizedContrastCategory('auto', { isText: false }), 'graphics');
  assert.equal(contrastCategoryLabel('auto', { isText: false }), 'Auto (Graphics)');
  assert.equal(contrastCategoryLabel('auto', { isText: true, fontSize: 16 }), 'Auto (Normal text)');
  assert.equal(contrastCategoryLabel('auto', { isText: true, fontSize: 24 }), 'Auto (Large text)');
});

test('level rows follow the live Figma category matrix', () => {
  assert.equal(contrastLevelLabel('AA', 'graphics'), 'AA · Essential (3 : 1)');
  assert.equal(contrastLevelLabel('AAA', 'graphics'), 'AAA · Only for text');
  assert.equal(contrastLevelAvailable('AAA', 'graphics'), false);
  assert.equal(contrastLevelLabel('AA', 'normal-text'), 'AA · Essential (4.5 : 1)');
  assert.equal(contrastLevelLabel('AAA', 'normal-text'), 'AAA · Highest (7 : 1)');
  assert.equal(contrastLevelAvailable('AAA', 'normal-text'), true);
  assert.equal(contrastLevelLabel('AA', 'large-text'), 'AA · Essential (3 : 1)');
  assert.equal(contrastLevelLabel('AAA', 'large-text'), 'AAA · Highest (4.5 : 1)');
});

test('WCAG contrast ratios match the live Figma readout', () => {
  assert.equal(contrastRatio('9747FF', 'F5F5F5').toFixed(2), '4.13');
  assert.equal(contrastRatio('8D8D8D', 'F5F5F5').toFixed(2), '3.04');
  assert.equal(contrastRatio('707070', 'F5F5F5').toFixed(2), '4.54');
});

test('autocorrect reproduces the recovered live Figma color fixtures', () => {
  const fixtures = [
    ['FFFFFF', 3, '8D8D8D'],
    ['FFFFFF', 4.5, '707070'],
    ['FF0000', 4.5, 'E20000'],
    ['00FF00', 4.5, '008300'],
    ['FFFF00', 4.5, '747400'],
    ['FF8000', 4.5, 'B05800'],
    ['9747FF', 4.5, '8F40F6'],
  ];
  for (const [foreground, threshold, expected] of fixtures) {
    const corrected = autocorrectColorForContrast(foreground, 'F5F5F5', threshold);
    assert.equal(rgbHex(corrected), expected, `${foreground} at ${threshold}:1`);
    assert.ok(contrastRatio(corrected, 'F5F5F5') >= threshold);
  }
});

test('autocorrect is stable for a passing color and can correct toward white', () => {
  assert.equal(rgbHex(autocorrectColorForContrast('000000', 'F5F5F5', 4.5)), '000000');
  const corrected = autocorrectColorForContrast('222222', '101010', 4.5);
  assert.ok(contrastRatio(corrected, '101010') >= 4.5);
});
