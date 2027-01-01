import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyTextStylePatch,
  normalizeTextStyleRuns,
  remapTextStyleRuns,
  textStyleAtIndex,
  textStylePatchFromNodeDiff,
  textStyleRangeValue,
  textStyleRunsFromDecodedSegments,
  textStyleSegments,
} from './text-style-run-utils.js';

test('range patches split, merge, and remove sparse character styles', () => {
  const bold = applyTextStylePatch([], 0, 3, { fontWeight: 700 }, 10);
  assert.deepEqual(bold, [{ start: 0, end: 3, fontWeight: 700 }]);
  const extended = applyTextStylePatch(bold, 3, 6, { fontWeight: 700 }, 10);
  assert.deepEqual(extended, [{ start: 0, end: 6, fontWeight: 700 }]);
  const unboldMiddle = applyTextStylePatch(extended, 2, 4, { fontWeight: null }, 10);
  assert.deepEqual(unboldMiddle, [
    { start: 0, end: 2, fontWeight: 700 },
    { start: 4, end: 6, fontWeight: 700 },
  ]);
});

test('overlapping imported runs normalize with later overrides winning', () => {
  assert.deepEqual(normalizeTextStyleRuns([
    { start: 0, end: 5, fontWeight: 500 },
    { start: 2, end: 4, fontStyle: 'Italic', fontWeight: 700 },
  ], 5), [
    { start: 0, end: 2, fontWeight: 500 },
    { start: 2, end: 4, fontWeight: 700, fontStyle: 'Italic' },
    { start: 4, end: 5, fontWeight: 500 },
  ]);
});

test('editing remaps trailing runs and makes inserted text inherit the active run', () => {
  const runs = [{ start: 0, end: 3, fontWeight: 700 }, { start: 6, end: 9, fontStyle: 'Italic' }];
  assert.deepEqual(remapTextStyleRuns('abcdefghi', 'abcXYZdefghi', runs), [
    { start: 0, end: 6, fontWeight: 700 },
    { start: 9, end: 12, fontStyle: 'Italic' },
  ]);
  assert.deepEqual(remapTextStyleRuns('abcdefghi', 'abfghi', runs), [
    { start: 0, end: 2, fontWeight: 700 },
    { start: 3, end: 6, fontStyle: 'Italic' },
  ]);
});

test('range summaries report uniform and mixed resolved values', () => {
  const runs = [
    { start: 0, end: 3, fontWeight: 700 },
    { start: 3, end: 6, fontWeight: 500 },
  ];
  assert.deepEqual(textStyleRangeValue(runs, 0, 3, 'fontWeight', 6, 400), {
    value: 700,
    mixed: false,
    empty: false,
  });
  assert.equal(textStyleRangeValue(runs, 0, 6, 'fontWeight', 6, 400).mixed, true);
});

test('decoded styles become editor runs without carrying placement geometry', () => {
  assert.deepEqual(textStyleRunsFromDecodedSegments([
    { startCharacter: 0, endCharacter: 2, baselineX: 10, fontFamily: 'Inter', fontWeight: 500 },
    { startCharacter: 2, endCharacter: 4, baselineX: 31, fontFamily: 'Inter', fontWeight: 700 },
  ], 4), [
    { start: 0, end: 2, fontFamily: 'Inter', fontWeight: 500 },
    { start: 2, end: 4, fontFamily: 'Inter', fontWeight: 700 },
  ]);
});

test('segments cover unstyled gaps and node diffs include only run-capable fields', () => {
  assert.deepEqual(textStyleSegments('abcd', [{ start: 1, end: 3, fontWeight: 700 }]), [
    { start: 0, end: 1, text: 'a', style: {} },
    { start: 1, end: 3, text: 'bc', style: { fontWeight: 700 } },
    { start: 3, end: 4, text: 'd', style: {} },
  ]);
  assert.deepEqual(textStylePatchFromNodeDiff(
    { fontWeight: 500, width: 100 },
    { fontWeight: 700, width: 120 },
  ), { fontWeight: 700 });
  assert.equal(textStyleAtIndex([{ start: 1, end: 3, fontStyle: 'Italic' }], 2, 4).fontStyle, 'Italic');
});
