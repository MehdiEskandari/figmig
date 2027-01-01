function androidLargeAssetBase(pageHref = globalThis.location?.href) {
  if (pageHref && /^https?:/i.test(String(pageHref))) {
    return new URL(
      './assets/prototype-devices/android-large/',
      new URL('./', pageHref),
    );
  }
  return new URL('../assets/prototype-devices/android-large/', import.meta.url);
}

export function prototypeDeviceAssetUrl(name, pageHref) {
  return new URL(name, androidLargeAssetBase(pageHref)).href;
}

function frozenPreset({
  presetIdentifier,
  styleName,
  frameAsset,
  thumbnailAsset,
}) {
  return Object.freeze({
    deviceName: 'Android Large',
    archived: true,
    presetIdentifier,
    styleName,
    rotation: 'NONE',
    frameWidth: 360,
    frameHeight: 800,
    scaleFactor: 3,
    imageWidth: 1179,
    imageHeight: 2490,
    offsetX: 15,
    offsetY: 15,
    frameUrl: prototypeDeviceAssetUrl(frameAsset),
    thumbnailUrl: prototypeDeviceAssetUrl(thumbnailAsset),
    hitTargetUrl: prototypeDeviceAssetUrl('hit-target.svg'),
  });
}

export const PROTOTYPE_DEVICE_PRESETS = Object.freeze([
  frozenPreset({
    presetIdentifier: 'GOOGLE_ANDROID_L_SILVER',
    styleName: 'Silver',
    frameAsset: 'frame-silver@3x.png',
    thumbnailAsset: 'thumbnail-silver.png',
  }),
  frozenPreset({
    presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
    styleName: 'Grey',
    frameAsset: 'frame-grey@3x.png',
    thumbnailAsset: 'thumbnail-grey.png',
  }),
]);

export const PROTOTYPE_DEVICE_DEFAULT_PRESET_IDENTIFIER = 'GOOGLE_ANDROID_L_GREY';

const PRESET_BY_IDENTIFIER = new Map(
  PROTOTYPE_DEVICE_PRESETS.map((preset) => [preset.presetIdentifier, preset]),
);

function normalizedIdentifier(value) {
  return String(value || '').trim().toUpperCase();
}

function normalizedLabel(value) {
  return String(value || '').trim().toLowerCase();
}

function finiteMetric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizePrototypeDeviceRecord(device) {
  if (!device || typeof device !== 'object') {
    return null;
  }
  const type = normalizedIdentifier(device.type);
  const presetIdentifier = normalizedIdentifier(
    device.presetIdentifier || device.presetId,
  );
  const rotation = normalizedIdentifier(device.rotation) || 'NONE';
  const width = finiteMetric(device.size?.x ?? device.size?.width);
  const height = finiteMetric(device.size?.y ?? device.size?.height);
  if (!type && !presetIdentifier && width === null && height === null) {
    return null;
  }
  return {
    ...(type ? { type } : {}),
    ...(width !== null || height !== null
      ? {
          size: {
            ...(width !== null ? { x: width } : {}),
            ...(height !== null ? { y: height } : {}),
          },
        }
      : {}),
    ...(presetIdentifier ? { presetIdentifier } : {}),
    ...(rotation ? { rotation } : {}),
  };
}

export function prototypeDevicePresetByIdentifier(identifier) {
  return PRESET_BY_IDENTIFIER.get(normalizedIdentifier(identifier)) || null;
}

export function prototypeDevicePresetByValue(value, preferredIdentifier = '') {
  const preferred = prototypeDevicePresetByIdentifier(preferredIdentifier);
  if (preferred && normalizedLabel(preferred.deviceName) === normalizedLabel(value)) {
    return preferred;
  }
  if (normalizedLabel(value) !== 'android large') {
    return null;
  }
  return (
    prototypeDevicePresetByIdentifier(PROTOTYPE_DEVICE_DEFAULT_PRESET_IDENTIFIER)
    || PROTOTYPE_DEVICE_PRESETS[0]
    || null
  );
}

export function prototypeDevicePresetsByValue(value) {
  const label = normalizedLabel(value);
  if (!label) {
    return [];
  }
  return PROTOTYPE_DEVICE_PRESETS.filter(
    (preset) => normalizedLabel(preset.deviceName) === label,
  );
}

export function prototypeDevicePresetByStyle(value, styleName) {
  const style = normalizedLabel(styleName);
  return prototypeDevicePresetsByValue(value).find(
    (preset) => normalizedLabel(preset.styleName) === style,
  ) || null;
}

export function prototypeDeviceCanonicalRecord(preset, rotation = preset?.rotation) {
  if (!preset?.presetIdentifier) {
    return null;
  }
  return {
    type: 'PRESET',
    size: {
      x: preset.frameWidth,
      y: preset.frameHeight,
    },
    presetIdentifier: preset.presetIdentifier,
    rotation: normalizedIdentifier(rotation) === 'CCW_90' ? 'CCW_90' : 'NONE',
  };
}
