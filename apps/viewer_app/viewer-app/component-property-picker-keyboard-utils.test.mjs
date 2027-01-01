import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { componentPropertyPickerRovingIndex } from './component-property-picker-keyboard-utils.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');
const fixtureManifest = JSON.parse(fs.readFileSync(
  path.join(
    currentDir,
    '..',
    '..',
    'converter_app',
    'jobs',
    'c31caf952c934ce0b30ef79a06014da0',
    'manifest.json',
  ),
  'utf8',
));

function sourceBetween(startToken, endToken, source = viewerSource) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing start token: ${startToken}`);
  assert.ok(end > start, `missing end token: ${endToken}`);
  return source.slice(start, end);
}

test('component property picker arrows wrap and enter from search edges', () => {
  assert.equal(componentPropertyPickerRovingIndex({ count: 4, currentIndex: -1, key: 'ArrowDown' }), 0);
  assert.equal(componentPropertyPickerRovingIndex({ count: 4, currentIndex: -1, key: 'ArrowUp' }), 3);
  assert.equal(componentPropertyPickerRovingIndex({ count: 4, currentIndex: 0, key: 'ArrowUp' }), 3);
  assert.equal(componentPropertyPickerRovingIndex({ count: 4, currentIndex: 3, key: 'ArrowDown' }), 0);
});

test('component property picker Home and End resolve row boundaries', () => {
  assert.equal(componentPropertyPickerRovingIndex({ count: 4, currentIndex: 2, key: 'Home' }), 0);
  assert.equal(componentPropertyPickerRovingIndex({ count: 4, currentIndex: 1, key: 'End' }), 3);
  assert.equal(componentPropertyPickerRovingIndex({ count: 0, currentIndex: 0, key: 'End' }), -1);
});

test('iOS LockScreen fixture exposes component properties and picker candidates', () => {
  const lockScreen = fixtureManifest.nodes.find((node) => node.id === '36:6705');
  assert.equal(lockScreen?.pageId, '1002:6666');
  assert.equal(lockScreen?.name, 'LockScreen');
  assert.deepEqual(
    lockScreen.componentPropDefs.map((prop) => prop.name),
    ['Focus', 'Locked', '✏️ Time', '✏️ Date', 'Widgets', 'Notification(s)', 'Notif. Type'],
  );
  assert.ok(
    fixtureManifest.nodes.some((node) => node.pageId === '1002:6666' && node.type === 'SYMBOL'),
    'the exact fixture page should provide symbols for the component-property picker',
  );
});

test('component property picker owns row navigation, activation, filtering, and focus restoration', () => {
  const pickerMarkup = sourceBetween(
    'function componentPropertyCreatePickerMarkup(',
    'function componentPropertySlotDialogMarkup(',
  );
  const keydownSource = sourceBetween(
    "const componentPropertyPicker = event.target.closest('[data-component-property-picker]');",
    "const componentPropertyCreateDialog = event.target.closest('[data-design-menu-popover=\"component-create-property-dialog\"]');",
  );
  const clickSource = sourceBetween(
    "const componentPropertyPickerSymbol = event.target.closest('[data-component-property-picker-symbol]');",
    "const componentPropertyBoolean = event.target.closest('[data-component-property-create-boolean]');",
  );
  const inputSource = sourceBetween(
    "const componentPropertyPickerSearch = event.target.closest('[data-component-property-picker-search]');",
    "const componentPropertyCreateDialog = event.target.closest('[data-design-menu-popover=\"component-create-property-dialog\"]');",
  );

  assert.match(pickerMarkup, /data-component-property-picker-row/);
  assert.match(pickerMarkup, /tabindex="-1"/);
  assert.match(keydownSource, /componentPropertyPickerRovingIndex\(\{/);
  assert.match(keydownSource, /\['ArrowDown', 'ArrowUp'\]/);
  assert.match(keydownSource, /\['ArrowDown', 'ArrowUp', 'Home', 'End'\]/);
  assert.match(keydownSource, /pickerRows\[nextIndex\]\?\.focus/);
  assert.match(keydownSource, /event\.key === 'Escape'/);
  assert.match(keydownSource, /data-component-property-open-picker/);
  assert.match(clickSource, /querySelector\(`\[data-component-property-picker-symbol=/);
  assert.match(clickSource, /\?\.focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(clickSource, /data-component-property-open-picker="default"/);
  assert.match(inputSource, /pickerSearch = componentPropertyPickerSearch\.value/);
  assert.match(inputSource, /setSelectionRange/);
  assert.match(pickerMarkup, /<button[^>]+data-component-property-picker-symbol/);
  assert.match(pickerMarkup, /<button[^>]+data-component-property-picker-page/);
});
