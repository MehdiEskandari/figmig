import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { blendPickerRovingIndex } from './blend-picker-keyboard-utils.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');

function sourceBetween(startToken, endToken, source = viewerSource) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing start token: ${startToken}`);
  assert.ok(end > start, `missing end token: ${endToken}`);
  return source.slice(start, end);
}

test('blend picker arrows wrap through one roving option', () => {
  assert.equal(blendPickerRovingIndex({ count: 4, currentIndex: 0, key: 'ArrowUp' }), 3);
  assert.equal(blendPickerRovingIndex({ count: 4, currentIndex: 3, key: 'ArrowDown' }), 0);
  assert.equal(blendPickerRovingIndex({ count: 4, currentIndex: 1, key: 'ArrowDown' }), 2);
});

test('blend picker Home and End resolve exact boundaries', () => {
  assert.equal(blendPickerRovingIndex({ count: 4, currentIndex: 2, key: 'Home' }), 0);
  assert.equal(blendPickerRovingIndex({ count: 4, currentIndex: 1, key: 'End' }), 3);
  assert.equal(blendPickerRovingIndex({ count: 0, currentIndex: 0, key: 'End' }), -1);
});

test('paint blend picker opens into one selected tab stop and restores its trigger', () => {
  const markupSource = sourceBetween(
    'const blendMenuMarkup =',
    'const contrastCategory =',
  );
  const ownershipSource = sourceBetween(
    'function setPaintCollectionBlendMode(',
    'function colorContrastRatio(',
  );

  assert.match(markupSource, /tabindex="\$\{active \? '0' : '-1'\}"/);
  assert.match(markupSource, /role="menuitemcheckbox"/);
  assert.match(markupSource, /aria-checked="\$\{active \? 'true' : 'false'\}"/);
  assert.match(ownershipSource, /function focusColorPickerBlendMenuOption\(/);
  assert.match(ownershipSource, /options\.findIndex\(\(option\) => option\.getAttribute\('aria-checked'\) === 'true'\)/);
  assert.match(ownershipSource, /function focusColorPickerBlendTrigger\(/);
  assert.match(ownershipSource, /querySelector\('\[data-color-picker-blend-toggle\]'\)/);
});

test('paint blend picker owns Arrow Home End activation and Escape without node mutation', () => {
  const keydownSource = sourceBetween(
    "el.designFlyoutRoot?.addEventListener('keydown', (event) => {",
    'const prototypeDeviceOption =',
  );
  const clickSource = sourceBetween(
    "const blendToggle = event.target.closest('[data-color-picker-blend-toggle]');",
    "const contrastToggle = event.target.closest('[data-color-picker-contrast-toggle]');",
  );
  const paintMutationSource = sourceBetween(
    'function setPaintCollectionBlendMode(',
    'function colorPickerBlendMenuOptions(',
  );

  assert.match(keydownSource, /\['ArrowDown', 'ArrowUp', 'Home', 'End'\]\.includes\(event\.key\)/);
  assert.match(keydownSource, /blendPickerRovingIndex\(\{/);
  assert.match(keydownSource, /event\.key === 'Enter' \|\| event\.key === ' '/);
  assert.match(keydownSource, /colorPickerBlendOption\.click\?\.\(\)/);
  assert.match(keydownSource, /event\.key === 'Escape'/);
  assert.match(keydownSource, /setColorPickerBlendMenuOpen\(false, \{ restoreFocus: true \}\)/);
  assert.match(clickSource, /focusMenu: willOpen && event\.detail === 0/);
  assert.match(
    clickSource,
    /state\.colorPickerBlendMenuOpen = false;[\s\S]*setPaintCollectionBlendMode\(/,
  );
  assert.match(paintMutationSource, /updatePaintCollection\(collection, index, \(paint\) => \(\{/);
  assert.doesNotMatch(paintMutationSource, /commitSelectedNodeMutation|blendModeApplied/);
});
