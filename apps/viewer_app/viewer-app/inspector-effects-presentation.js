import { EFFECT_TYPE_OPTIONS, EFFECT_BLEND_MODE_GROUPS } from './inspector-options-data.js';

/** Only immutable scalar interface values cross the native/React boundary. */
export function projectInspectorEffects(source, context, native) {
  const rows = source.rows.map(raw => {
    const effect = native.normalize(raw), type = native.typeOf(effect), opacity = Math.round(native.opacity(effect) * 100);
    const hex = native.hex(effect.color || native.defaultColor(type));
    const fields = {}, metric = (field, value, fallback = 0, label) => {
      const numeric = Number(String(value ?? fallback).replace(/[%°]$/, ''));
      fields[field] = Object.freeze({ value: Number.isFinite(numeric) ? numeric : fallback,
        label: label ?? native.format(Number.isFinite(numeric) ? numeric : fallback) });
    };
    metric('offset.x', effect.offset?.x);metric('offset.y', effect.offset?.y);
    metric('radius', effect.radius, type === 'GRAIN' ? 64 : 0);metric('spread', effect.spread);metric('progressiveStart', effect.progressiveStart);
    for (const field of ['noiseSize', 'textureSize']) for (const axis of ['x', 'y']) metric(`${field}.${axis}`, effect[field]?.[axis], .5);
    const rawDensity = Number(effect.density), density = Number.isFinite(rawDensity) ? Math.round((rawDensity <= 1 ? rawDensity * 100 : rawDensity) * 100) / 100 : 100;
    metric('density', density, 100, `${density}%`);
    metric('lightAngle', effect.lightAngle, -45, String(effect.lightAngle ?? '-45°'));
    metric('lightIntensity', effect.lightIntensity, 80, String(effect.lightIntensity ?? '80%'));
    for (const [field, fallback] of [['refraction', 80], ['depth', 20], ['dispersion', 50], ['frost', 64], ['splay', 0]]) metric(field, effect[field], fallback);
    metric('hex', 0, 0, hex);metric('opacity', opacity);
    return Object.freeze({ type, label: native.label(effect), visible: effect.visible !== false, blendMode: String(effect.blendMode || 'NORMAL').trim().toUpperCase(),
      hex, opacity, fields: Object.freeze(fields), blurType: String(effect.blurType || 'NORMAL').toUpperCase(), noiseType: String(effect.noiseType || 'MONOTONE').toUpperCase(),
      showShadowBehindNode: effect.showShadowBehindNode === true, clipToShape: effect.clipToShape === true });
  });
  return Object.freeze({ visible: context.available, editable: context.editable, mixedNumericOnly: source.mixedNumericOnly,
    styleName: source.styleName, stylesOpen: context.stylesOpen === true, nativeSettingsIndex: Number.isInteger(context.nativeSettingsIndex) ? context.nativeSettingsIndex : null, rows: Object.freeze(rows),
    types: Object.freeze(EFFECT_TYPE_OPTIONS.map(option => Object.freeze({ ...option }))),
    shaderPresets: Object.freeze((native.shaderPresets || []).map(preset => Object.freeze({ id: preset.id, name: preset.name, preview: preset.preview, previewSize: preset.previewSize || '' }))),
    blends: Object.freeze(EFFECT_BLEND_MODE_GROUPS.map(group => Object.freeze(group.map(option => Object.freeze({ ...option }))))),
  });
}

export function restoreInspectorEffects(source, original) {
  if (source.targets.length !== original.targets.length) return null;
  return source.targets.map((target, index) => {
    const previous = original.targets[index];if (target.owner !== previous.owner || target.id !== previous.id) return null;
    const record = { ...target.record };
    for (const field of ['effects', 'effectStyleRef', 'effectStyleName']) {
      if (Object.hasOwn(previous.record, field)) record[field] = previous.record[field];else delete record[field];
    }
    return { ...target, record };
  });
}
