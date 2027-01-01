import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decodedGlyphLineMetrics,
  decodedTextLineHeight,
  normalizedTextMetricLetterSpacingAdjustmentPx,
  normalizedTextMetricScaleX,
  resolveTextEditorMetricCalibration,
  resolveTextEditorMetricScale,
  resolveTextEditorMetricTrackingAdjustment,
} from './text-editor-metric-continuity.js';

test('decoded glyph positions recover exact multiline baseline spans', () => {
  const source = 'First line\nSecond\n\nLast';
  assert.deepEqual(decodedGlyphLineMetrics([
    { firstCharacter: 0, x: 2, y: 12, advance: 0.5, fontSize: 10 },
    { firstCharacter: 9, x: 42, y: 12, advance: 0.6, fontSize: 10 },
    { firstCharacter: 11, x: 2, y: 26, advance: 0.5, fontSize: 10 },
    { firstCharacter: 16, x: 32, y: 26, advance: 0.5, fontSize: 10 },
    { firstCharacter: 19, x: 2, y: 54, advance: 0.5, fontSize: 10 },
  ], source), [
    { startCharacter: 0, endCharacter: 11, text: 'First line', baselineX: 2, baselineY: 12, lineWidth: 46 },
    { startCharacter: 11, endCharacter: 19, text: 'Second', baselineX: 2, baselineY: 26, lineWidth: 35 },
    { startCharacter: 19, endCharacter: 23, text: 'Last', baselineX: 2, baselineY: 54, lineWidth: 5 },
  ]);
});

test('decoded line advances produce one weighted editor scale', () => {
  assert.equal(resolveTextEditorMetricScale([
    { measuredWidth: 700, targetWidth: 770, glyphCount: 90 },
    { measuredWidth: 500, targetWidth: 550, glyphCount: 60 },
    { measuredWidth: 240, targetWidth: 264, glyphCount: 28 },
  ]), 1.1);
});

test('consistent per-gap drift preserves glyph outlines with tracking instead of scale', () => {
  const measurements = [
    { measuredWidth: 757.16, targetWidth: 794.46, glyphCount: 108 },
    { measuredWidth: 746.83, targetWidth: 782.76, glyphCount: 104 },
    { measuredWidth: 426.52, targetWidth: 447.3, glyphCount: 60 },
    { measuredWidth: 758.34, targetWidth: 795.67, glyphCount: 108 },
  ];
  assert.equal(resolveTextEditorMetricTrackingAdjustment(measurements), 0.348835);
  assert.deepEqual(resolveTextEditorMetricCalibration(measurements), {
    scaleX: 1,
    letterSpacingAdjustmentPx: 0.348835,
  });
});

test('a short emoji line cannot override the dominant decoded tracking calibration', () => {
  assert.deepEqual(resolveTextEditorMetricCalibration([
    { measuredWidth: 757.16, targetWidth: 794.46, glyphCount: 108 },
    { measuredWidth: 746.83, targetWidth: 782.76, glyphCount: 104 },
    { measuredWidth: 426.52, targetWidth: 447.3, glyphCount: 60 },
    { measuredWidth: 758.34, targetWidth: 795.67, glyphCount: 108 },
    { measuredWidth: 250.61, targetWidth: 255.64, glyphCount: 33 },
  ]), {
    scaleX: 1,
    letterSpacingAdjustmentPx: 0.348835,
  });
});

test('tracking calibration fails closed when most decoded lines disagree', () => {
  assert.equal(resolveTextEditorMetricTrackingAdjustment([
    { measuredWidth: 700, targetWidth: 728, glyphCount: 81 },
    { measuredWidth: 500, targetWidth: 510, glyphCount: 51 },
    { measuredWidth: 400, targetWidth: 420, glyphCount: 41 },
  ]), 0);
});

test('unsafe tracking drift falls back to the bounded horizontal scale', () => {
  assert.deepEqual(resolveTextEditorMetricCalibration([
    { measuredWidth: 700, targetWidth: 770, glyphCount: 90 },
    { measuredWidth: 500, targetWidth: 550, glyphCount: 60 },
  ]), {
    scaleX: 1.1,
    letterSpacingAdjustmentPx: 0,
  });
});

test('inconsistent or unsafe line metrics fail closed to native scale', () => {
  assert.equal(resolveTextEditorMetricScale([
    { measuredWidth: 700, targetWidth: 770, glyphCount: 90 },
    { measuredWidth: 500, targetWidth: 620, glyphCount: 60 },
  ]), 1);
  assert.equal(resolveTextEditorMetricScale([
    { measuredWidth: 500, targetWidth: 700, glyphCount: 60 },
  ]), 1);
  assert.equal(resolveTextEditorMetricScale([], {}), 1);
});

test('subpixel noise does not create a visible ownership handoff', () => {
  assert.equal(resolveTextEditorMetricScale([
    { measuredWidth: 799, targetWidth: 800, glyphCount: 100 },
  ]), 1);
});

test('decoded baselines recover line advance across an authored blank line', () => {
  assert.equal(decodedTextLineHeight([
    { baselineY: 17.04 },
    { baselineY: 39.04 },
    { baselineY: 61.04 },
    { baselineY: 105.04 },
    { baselineY: 127.04 },
  ], 21), 22);
  assert.equal(decodedTextLineHeight([{ baselineY: 17 }], 21), 21);
  assert.equal(decodedTextLineHeight([
    { baselineY: 10 },
    { baselineY: 30 },
    { baselineY: 61 },
  ], 18), 18);
});

test('persisted text metric scale is bounded and deterministic', () => {
  assert.equal(normalizedTextMetricScaleX(1.1423012), 1.142301);
  assert.equal(normalizedTextMetricScaleX(0.79), 1);
  assert.equal(normalizedTextMetricScaleX(1.26), 1);
  assert.equal(normalizedTextMetricScaleX('not-a-number'), 1);
  assert.equal(normalizedTextMetricLetterSpacingAdjustmentPx(0.3485984), 0.348598);
  assert.equal(normalizedTextMetricLetterSpacingAdjustmentPx(-0.25), -0.25);
  assert.equal(normalizedTextMetricLetterSpacingAdjustmentPx(1.01), 0);
  assert.equal(normalizedTextMetricLetterSpacingAdjustmentPx('not-a-number'), 0);
});
