import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PROTOTYPE_CUSTOM_DEVICE_DEFAULT_HEIGHT,
  PROTOTYPE_CUSTOM_DEVICE_DEFAULT_ORIENTATION,
  PROTOTYPE_CUSTOM_DEVICE_DEFAULT_WIDTH,
  normalizePrototypeCustomDeviceDimension,
  normalizePrototypeDeviceValue,
  prototypeDeviceSettings,
  prototypePageWithCustomDeviceSetting,
  prototypePageWithDeviceValue,
  prototypePageWithNormalizedDeviceSettings,
  prototypePageWithPresetDeviceSetting,
  prototypePresetDeviceModels,
  prototypePresetDeviceOrientation,
} from './prototype-device-settings.js';

function basicSettings(page) {
  const {
    mode,
    value,
    orientation,
    width,
    height,
  } = prototypeDeviceSettings(page);
  return { mode, value, orientation, width, height };
}

test('device values normalize NONE, CUSTOM, PRESENTATION, and preserve presets', () => {
  assert.equal(normalizePrototypeDeviceValue('NONE'), 'No device');
  assert.equal(normalizePrototypeDeviceValue('No device'), 'No device');
  assert.equal(normalizePrototypeDeviceValue('CUSTOM'), 'Custom size');
  assert.equal(normalizePrototypeDeviceValue('Custom size'), 'Custom size');
  assert.equal(normalizePrototypeDeviceValue('PRESENTATION'), 'Presentation');
  assert.equal(normalizePrototypeDeviceValue('iPhone 17'), 'iPhone 17');
});

test('first Custom size selection owns the Figma Landscape 500 by 500 defaults', () => {
  const custom = prototypePageWithDeviceValue({
    id: '32:1261',
    prototypeDeviceValue: 'No device',
  }, 'Custom size');
  assert.deepEqual(basicSettings(custom), {
    mode: 'CUSTOM',
    value: 'Custom size',
    orientation: PROTOTYPE_CUSTOM_DEVICE_DEFAULT_ORIENTATION,
    width: PROTOTYPE_CUSTOM_DEVICE_DEFAULT_WIDTH,
    height: PROTOTYPE_CUSTOM_DEVICE_DEFAULT_HEIGHT,
  });
  assert.equal(custom.prototypeDeviceOrientation, 'LANDSCAPE');
  assert.equal(custom.prototypeDeviceWidth, 500);
  assert.equal(custom.prototypeDeviceHeight, 500);
});

test('Custom fields accept safe edits and reject invalid dimensions without mutation', () => {
  const baseline = prototypePageWithDeviceValue({
    id: '32:1261',
    prototypeDeviceValue: 'No device',
  }, 'CUSTOM');
  const portrait = prototypePageWithCustomDeviceSetting(
    baseline,
    'orientation',
    'portrait',
  );
  const resized = prototypePageWithCustomDeviceSetting(portrait, 'width', '834');
  const square = prototypePageWithCustomDeviceSetting(resized, 'height', 1194);
  assert.deepEqual(basicSettings(square), {
    mode: 'CUSTOM',
    value: 'Custom size',
    orientation: 'PORTRAIT',
    width: 834,
    height: 1194,
  });
  for (const invalid of ['', '0', '-1', '3.5', '100001', 'abc']) {
    assert.equal(
      prototypePageWithCustomDeviceSetting(square, 'width', invalid),
      square,
    );
  }
  assert.equal(normalizePrototypeCustomDeviceDimension('100000'), 100000);
});

test('No device and Presentation remove Custom-only fields and never expose them', () => {
  const custom = prototypePageWithCustomDeviceSetting(
    prototypePageWithDeviceValue({
      id: '32:1261',
      prototypeDeviceValue: 'No device',
    }, 'Custom size'),
    'width',
    720,
  );
  for (const value of ['No device', 'Presentation']) {
    const next = prototypePageWithDeviceValue(custom, value);
    assert.equal(prototypeDeviceSettings(next).mode, value === 'Presentation' ? 'PRESENTATION' : 'NONE');
    assert.equal(prototypeDeviceSettings(next).orientation, null);
    assert.equal(Object.hasOwn(next, 'prototypeDeviceOrientation'), false);
    assert.equal(Object.hasOwn(next, 'prototypeDeviceWidth'), false);
    assert.equal(Object.hasOwn(next, 'prototypeDeviceHeight'), false);
  }
});

test('standard device presets keep their labels without Custom-only fields', () => {
  const custom = prototypePageWithDeviceValue({
    id: '32:1261',
    prototypeDeviceValue: 'No device',
    prototypeBackgroundColor: '#343434',
  }, 'Custom size');
  const preset = prototypePageWithDeviceValue(custom, 'iPhone 17');
  assert.deepEqual(basicSettings(preset), {
    mode: 'PRESET',
    value: 'iPhone 17',
    orientation: null,
    width: null,
    height: null,
  });
  assert.equal(preset.prototypeBackgroundColor, '#343434');
  assert.equal(Object.hasOwn(preset, 'prototypeDeviceOrientation'), false);
  assert.equal(Object.hasOwn(preset, 'prototypeDeviceWidth'), false);
  assert.equal(Object.hasOwn(preset, 'prototypeDeviceHeight'), false);
});

test('normalization restores a persisted Custom model and repairs missing fields', () => {
  const restored = prototypePageWithNormalizedDeviceSettings({
    id: '32:1261',
    prototypeDeviceValue: 'CUSTOM',
    prototypeDeviceOrientation: 'PORTRAIT',
    prototypeDeviceWidth: 402,
    prototypeDeviceHeight: 874,
  });
  assert.deepEqual(basicSettings(restored), {
    mode: 'CUSTOM',
    value: 'Custom size',
    orientation: 'PORTRAIT',
    width: 402,
    height: 874,
  });

  const repaired = prototypePageWithNormalizedDeviceSettings({
    id: '32:1261',
    prototypeDeviceValue: 'Custom size',
  });
  assert.equal(repaired.prototypeDeviceOrientation, 'LANDSCAPE');
  assert.equal(repaired.prototypeDeviceWidth, 500);
  assert.equal(repaired.prototypeDeviceHeight, 500);
});

test('normalization leaves ordinary preset-less page records sparse', () => {
  const page = { id: '32:1261', name: '🖼 Frame interactions' };
  assert.equal(prototypePageWithNormalizedDeviceSettings(page), page);

  const stale = prototypePageWithNormalizedDeviceSettings({
    ...page,
    prototypeDeviceWidth: 720,
    prototypeDeviceHeight: 480,
  });
  assert.deepEqual(stale, page);
});

test('decoded Android Large identity becomes the Grey preset without label inference', () => {
  const restored = prototypePageWithNormalizedDeviceSettings({
    id: '94:1407',
    prototypeDevice: {
      type: 'PRESET',
      size: { x: 360, y: 800 },
      presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
      rotation: 'NONE',
    },
  });
  const settings = prototypeDeviceSettings(restored);
  assert.equal(restored.prototypeDeviceValue, 'Android Large');
  assert.equal(settings.mode, 'PRESET');
  assert.equal(settings.value, 'Android Large');
  assert.equal(settings.presetIdentifier, 'GOOGLE_ANDROID_L_GREY');
  assert.equal(settings.preset?.styleName, 'Grey');
  assert.equal(settings.preset?.frameWidth, 360);
  assert.equal(settings.preset?.frameHeight, 800);
});

test('Android Large Model and Rotation author canonical Silver and CCW_90 records', () => {
  const greyPortrait = prototypePageWithNormalizedDeviceSettings({
    id: '94:1407',
    prototypeDevice: {
      type: 'PRESET',
      size: { x: 360, y: 800 },
      presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
      rotation: 'NONE',
    },
  });
  assert.deepEqual(
    prototypePresetDeviceModels(greyPortrait).map((preset) => preset.styleName),
    ['Silver', 'Grey'],
  );

  const silverPortrait = prototypePageWithPresetDeviceSetting(
    greyPortrait,
    'model',
    'Silver',
  );
  assert.deepEqual(silverPortrait.prototypeDevice, {
    type: 'PRESET',
    size: { x: 360, y: 800 },
    presetIdentifier: 'GOOGLE_ANDROID_L_SILVER',
    rotation: 'NONE',
  });
  assert.equal(prototypeDeviceSettings(silverPortrait).preset?.styleName, 'Silver');

  const silverLandscape = prototypePageWithPresetDeviceSetting(
    silverPortrait,
    'rotation',
    'LANDSCAPE',
  );
  assert.deepEqual(silverLandscape.prototypeDevice, {
    type: 'PRESET',
    size: { x: 360, y: 800 },
    presetIdentifier: 'GOOGLE_ANDROID_L_SILVER',
    rotation: 'CCW_90',
  });
  assert.equal(
    prototypePresetDeviceOrientation(
      prototypeDeviceSettings(silverLandscape).rotation,
    ),
    'LANDSCAPE',
  );

  const restored = prototypePageWithNormalizedDeviceSettings(silverLandscape);
  assert.deepEqual(restored.prototypeDevice, silverLandscape.prototypeDevice);
  assert.equal(
    prototypePageWithPresetDeviceSetting(restored, 'rotation', 'invalid'),
    restored,
  );
  assert.equal(
    prototypePageWithPresetDeviceSetting({ id: '0:1' }, 'model', 'Silver').id,
    '0:1',
  );
});

test('direct device edits detach stale imported preset identity', () => {
  const imported = prototypePageWithNormalizedDeviceSettings({
    id: '94:1407',
    prototypeDevice: {
      type: 'PRESET',
      size: { x: 360, y: 800 },
      presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
      rotation: 'NONE',
    },
  });
  const none = prototypePageWithDeviceValue(imported, 'No device');
  assert.equal(Object.hasOwn(none, 'prototypeDevice'), false);
  assert.equal(prototypeDeviceSettings(none).mode, 'NONE');

  const presentation = prototypePageWithDeviceValue(imported, 'Presentation');
  assert.deepEqual(presentation.prototypeDevice, {
    type: 'PRESENTATION',
    size: { x: 0, y: 0 },
    rotation: 'NONE',
  });
});
