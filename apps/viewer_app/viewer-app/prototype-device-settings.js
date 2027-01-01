import {
  normalizePrototypeDeviceRecord,
  prototypeDeviceCanonicalRecord,
  prototypeDevicePresetByIdentifier,
  prototypeDevicePresetByStyle,
  prototypeDevicePresetByValue,
  prototypeDevicePresetsByValue,
} from './prototype-device-registry.js';

export const PROTOTYPE_DEVICE_NONE = 'No device';
export const PROTOTYPE_DEVICE_CUSTOM = 'Custom size';
export const PROTOTYPE_DEVICE_PRESENTATION = 'Presentation';
export const PROTOTYPE_CUSTOM_DEVICE_DEFAULT_ORIENTATION = 'LANDSCAPE';
export const PROTOTYPE_CUSTOM_DEVICE_DEFAULT_WIDTH = 500;
export const PROTOTYPE_CUSTOM_DEVICE_DEFAULT_HEIGHT = 500;

const CUSTOM_DEVICE_FIELDS = [
  'prototypeDeviceOrientation',
  'prototypeDeviceWidth',
  'prototypeDeviceHeight',
];

export function normalizePrototypeDeviceValue(rawValue) {
  const value = String(rawValue || '').trim();
  const normalized = value.toUpperCase().replace(/[\s_-]+/g, '');
  if (!normalized || normalized === 'NONE' || normalized === 'NODEVICE') {
    return PROTOTYPE_DEVICE_NONE;
  }
  if (normalized === 'CUSTOM' || normalized === 'CUSTOMSIZE') {
    return PROTOTYPE_DEVICE_CUSTOM;
  }
  if (normalized === 'PRESENTATION') {
    return PROTOTYPE_DEVICE_PRESENTATION;
  }
  return value;
}

export function normalizePrototypeCustomDeviceOrientation(rawValue) {
  const orientation = String(rawValue || '').trim().toUpperCase();
  return orientation === 'PORTRAIT' || orientation === 'LANDSCAPE'
    ? orientation
    : null;
}

export function normalizePrototypePresetDeviceRotation(rawValue) {
  const rotation = String(rawValue || '').trim().toUpperCase();
  if (rotation === 'CCW_90' || rotation === 'LANDSCAPE') {
    return 'CCW_90';
  }
  if (rotation === 'NONE' || rotation === 'PORTRAIT') {
    return 'NONE';
  }
  return null;
}

export function prototypePresetDeviceOrientation(rawRotation) {
  return normalizePrototypePresetDeviceRotation(rawRotation) === 'CCW_90'
    ? 'LANDSCAPE'
    : 'PORTRAIT';
}

export function normalizePrototypeCustomDeviceDimension(rawValue) {
  const value = String(rawValue ?? '').trim();
  if (!/^\d{1,6}$/.test(value)) {
    return null;
  }
  const dimension = Number(value);
  return Number.isSafeInteger(dimension) && dimension >= 1 && dimension <= 100000
    ? dimension
    : null;
}

export function prototypeDeviceSettings(page = {}) {
  const deviceRecord = normalizePrototypeDeviceRecord(page.prototypeDevice);
  const recordPreset = prototypeDevicePresetByIdentifier(
    deviceRecord?.presetIdentifier,
  );
  const recordType = String(deviceRecord?.type || '').toUpperCase();
  const hasExplicitValue = Object.hasOwn(page, 'prototypeDeviceValue');
  const inferredValue = recordPreset?.deviceName
    || (recordType === 'PRESENTATION'
      ? PROTOTYPE_DEVICE_PRESENTATION
      : recordType === 'CUSTOM'
        ? PROTOTYPE_DEVICE_CUSTOM
        : deviceRecord?.presetIdentifier || '');
  const value = normalizePrototypeDeviceValue(
    hasExplicitValue ? page.prototypeDeviceValue : inferredValue,
  );
  const mode = value === PROTOTYPE_DEVICE_NONE
    ? 'NONE'
    : value === PROTOTYPE_DEVICE_CUSTOM
      ? 'CUSTOM'
      : value === PROTOTYPE_DEVICE_PRESENTATION
        ? 'PRESENTATION'
        : 'PRESET';
  const preset = mode === 'PRESET'
    ? (
        recordPreset
        || prototypeDevicePresetByValue(value, deviceRecord?.presetIdentifier)
      )
    : null;
  if (mode !== 'CUSTOM') {
    return {
      mode,
      value,
      orientation: null,
      width: null,
      height: null,
      presetIdentifier: preset?.presetIdentifier
        || deviceRecord?.presetIdentifier
        || null,
      rotation: mode === 'PRESET'
        ? (
            normalizePrototypePresetDeviceRotation(
              deviceRecord?.rotation || preset?.rotation,
            ) || 'NONE'
          )
        : null,
      preset,
    };
  }
  return {
    mode,
    value,
    orientation: normalizePrototypeCustomDeviceOrientation(
      page.prototypeDeviceOrientation,
    ) || PROTOTYPE_CUSTOM_DEVICE_DEFAULT_ORIENTATION,
    width: normalizePrototypeCustomDeviceDimension(page.prototypeDeviceWidth)
      || normalizePrototypeCustomDeviceDimension(deviceRecord?.size?.x)
      || PROTOTYPE_CUSTOM_DEVICE_DEFAULT_WIDTH,
    height: normalizePrototypeCustomDeviceDimension(page.prototypeDeviceHeight)
      || normalizePrototypeCustomDeviceDimension(deviceRecord?.size?.y)
      || PROTOTYPE_CUSTOM_DEVICE_DEFAULT_HEIGHT,
    presetIdentifier: null,
    rotation: deviceRecord?.rotation || null,
    preset: null,
  };
}

function pageWithCustomFieldsRemoved(page, value) {
  const current = prototypeDeviceSettings(page);
  const preset = prototypeDevicePresetByValue(
    value,
    current.presetIdentifier,
  );
  const canonicalDevice = preset
    ? prototypeDeviceCanonicalRecord(
        preset,
        current.mode === 'PRESET' && current.value === value
          ? current.rotation
          : preset.rotation,
      )
    : value === PROTOTYPE_DEVICE_PRESENTATION
      ? {
          type: 'PRESENTATION',
          size: { x: 0, y: 0 },
          rotation: 'NONE',
        }
      : null;
  const next = {
    ...page,
    prototypeDeviceValue: value,
  };
  CUSTOM_DEVICE_FIELDS.forEach((field) => {
    delete next[field];
  });
  if (canonicalDevice) {
    next.prototypeDevice = canonicalDevice;
  } else {
    delete next.prototypeDevice;
  }
  const unchanged = (
    page.prototypeDeviceValue === value
    && CUSTOM_DEVICE_FIELDS.every((field) => !Object.hasOwn(page, field))
    && JSON.stringify(normalizePrototypeDeviceRecord(page.prototypeDevice))
      === JSON.stringify(canonicalDevice)
  );
  return unchanged ? page : next;
}

export function prototypePageWithDeviceValue(page = {}, rawValue) {
  const value = normalizePrototypeDeviceValue(rawValue);
  if (value !== PROTOTYPE_DEVICE_CUSTOM) {
    return pageWithCustomFieldsRemoved(page, value);
  }
  const current = prototypeDeviceSettings(page);
  const preserveCurrentCustom = current.mode === 'CUSTOM';
  const orientation = preserveCurrentCustom
    ? current.orientation
    : PROTOTYPE_CUSTOM_DEVICE_DEFAULT_ORIENTATION;
  const width = preserveCurrentCustom
    ? current.width
    : PROTOTYPE_CUSTOM_DEVICE_DEFAULT_WIDTH;
  const height = preserveCurrentCustom
    ? current.height
    : PROTOTYPE_CUSTOM_DEVICE_DEFAULT_HEIGHT;
  if (
    page.prototypeDeviceValue === value
    && page.prototypeDeviceOrientation === orientation
    && page.prototypeDeviceWidth === width
    && page.prototypeDeviceHeight === height
  ) {
    return page;
  }
  const next = {
    ...page,
    prototypeDeviceValue: value,
    prototypeDeviceOrientation: orientation,
    prototypeDeviceWidth: width,
    prototypeDeviceHeight: height,
  };
  delete next.prototypeDevice;
  return next;
}

export function prototypePageWithCustomDeviceSetting(page = {}, field, rawValue) {
  const settings = prototypeDeviceSettings(page);
  if (settings.mode !== 'CUSTOM') {
    return page;
  }
  if (field === 'orientation') {
    const orientation = normalizePrototypeCustomDeviceOrientation(rawValue);
    if (!orientation || orientation === settings.orientation) {
      return page;
    }
    const next = {
      ...page,
      prototypeDeviceValue: PROTOTYPE_DEVICE_CUSTOM,
      prototypeDeviceOrientation: orientation,
      prototypeDeviceWidth: settings.width,
      prototypeDeviceHeight: settings.height,
    };
    delete next.prototypeDevice;
    return next;
  }
  if (field !== 'width' && field !== 'height') {
    return page;
  }
  const dimension = normalizePrototypeCustomDeviceDimension(rawValue);
  if (!dimension || dimension === settings[field]) {
    return page;
  }
  const next = {
    ...page,
    prototypeDeviceValue: PROTOTYPE_DEVICE_CUSTOM,
    prototypeDeviceOrientation: settings.orientation,
    prototypeDeviceWidth: field === 'width' ? dimension : settings.width,
    prototypeDeviceHeight: field === 'height' ? dimension : settings.height,
  };
  delete next.prototypeDevice;
  return next;
}

export function prototypePageWithPresetDeviceSetting(page = {}, field, rawValue) {
  const settings = prototypeDeviceSettings(page);
  if (settings.mode !== 'PRESET' || !settings.preset) {
    return page;
  }
  let preset = settings.preset;
  let rotation = settings.rotation || 'NONE';
  if (field === 'model') {
    preset = prototypeDevicePresetByStyle(settings.value, rawValue);
    if (!preset || preset.presetIdentifier === settings.presetIdentifier) {
      return page;
    }
  } else if (field === 'rotation') {
    rotation = normalizePrototypePresetDeviceRotation(rawValue);
    if (!rotation || rotation === settings.rotation) {
      return page;
    }
  } else {
    return page;
  }
  const canonicalDevice = prototypeDeviceCanonicalRecord(preset, rotation);
  const next = {
    ...page,
    prototypeDeviceValue: preset.deviceName,
    prototypeDevice: canonicalDevice,
  };
  CUSTOM_DEVICE_FIELDS.forEach((customField) => {
    delete next[customField];
  });
  return next;
}

export function prototypePresetDeviceModels(page = {}) {
  const settings = prototypeDeviceSettings(page);
  return settings.mode === 'PRESET'
    ? prototypeDevicePresetsByValue(settings.value)
    : [];
}

export function prototypePageWithNormalizedDeviceSettings(page = {}) {
  if (!Object.hasOwn(page, 'prototypeDeviceValue')) {
    const canonicalDevice = normalizePrototypeDeviceRecord(page.prototypeDevice);
    if (canonicalDevice) {
      const settings = prototypeDeviceSettings({
        ...page,
        prototypeDevice: canonicalDevice,
      });
      const next = {
        ...page,
        prototypeDevice: canonicalDevice,
        prototypeDeviceValue: settings.value,
      };
      if (settings.mode === 'CUSTOM') {
        next.prototypeDeviceOrientation = settings.orientation;
        next.prototypeDeviceWidth = settings.width;
        next.prototypeDeviceHeight = settings.height;
      }
      return next;
    }
    const hasCustomFields = CUSTOM_DEVICE_FIELDS.some((field) => Object.hasOwn(page, field));
    if (!hasCustomFields) {
      return page;
    }
    const next = { ...page };
    CUSTOM_DEVICE_FIELDS.forEach((field) => {
      delete next[field];
    });
    return next;
  }
  return prototypePageWithDeviceValue(page, page.prototypeDeviceValue);
}
