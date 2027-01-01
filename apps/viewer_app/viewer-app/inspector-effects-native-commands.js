import { EFFECT_TYPE_OPTIONS, EFFECT_BLEND_MODE_GROUPS } from './inspector-options-data.js';

export const EFFECT_NUMERIC_FIELDS = Object.freeze([
  'offset.x', 'offset.y', 'radius', 'spread', 'progressiveStart',
  'noiseSize.x', 'noiseSize.y', 'density', 'textureSize.x', 'textureSize.y',
  'lightAngle', 'lightIntensity', 'refraction', 'depth', 'dispersion', 'frost', 'splay',
]);
const fields = new Set(EFFECT_NUMERIC_FIELDS);
const types = new Set(EFFECT_TYPE_OPTIONS.filter(option => option.value !== 'SHADER').map(option => option.value));
const blends = new Set(EFFECT_BLEND_MODE_GROUPS.flat().map(option => option.value));
const choices = Object.freeze({ blurType: ['NORMAL', 'PROGRESSIVE'], noiseType: ['MONOTONE', 'DUOTONE', 'MULTITONE'] });
const checkboxes = new Set(['showShadowBehindNode', 'clipToShape']);

/** Captured Effects policies. The native normalizer and color codecs remain
 * authoritative. These functions neither look up selection nor write records,
 * publish a preview, own history, or store authored data in UI state. */
export function createInspectorEffectsNativeCommands({ normalize, parseColor, rgbaParts, rgbaFromParts, defaultColor, typeOf, clamp, shaderPresets = () => [] }) {
  for (const port of [normalize, parseColor, rgbaParts, rgbaFromParts, defaultColor, typeOf, clamp]) {
    if (typeof port !== 'function') throw new TypeError('Effects commands require native normalization and color codecs');
  }
  const numeric = (field, value) => {
    if (!fields.has(field) || !Number.isFinite(value)) return null;
    const nested = /^(offset|noiseSize|textureSize)\.(x|y)$/.exec(field);
    return nested ? effect => ({ ...effect, [nested[1]]: { ...effect[nested[1]], [nested[2]]: value } })
      : effect => ({ ...effect, [field]: field === 'radius' ? Math.max(value, 0) : value });
  };
  function row(command) {
    if (!command) return null;
    if (command.kind === 'field') return numeric(command.field, command.value);
    if (command.kind === 'visibility') return effect => ({ ...effect, visible: effect.visible === false });
    if (command.kind === 'type') {
      const type = String(command.value || '').trim().toUpperCase();
      return types.has(type) ? effect => normalize({ ...effect, type }, type) : null;
    }
    if (command.kind === 'shader-preset') {
      const preset = shaderPresets().find(item => item.id === command.id);
      return preset ? effect => ({ ...effect, type: 'SHADER', shaderPreset: preset.id, shaderName: preset.name, shaderPreview: preset.preview }) : null;
    }
    if (command.kind === 'blend') {
      const value = String(command.value || 'NORMAL').trim().toUpperCase();
      return blends.has(value) ? effect => ({ ...effect, blendMode: value }) : null;
    }
    if (command.kind === 'choice') {
      const value = String(command.value || '').trim().toUpperCase();
      return choices[command.field]?.includes(value) ? effect => ({ ...effect, [command.field]: value }) : null;
    }
    if (command.kind === 'checkbox' && checkboxes.has(command.field) && typeof command.value === 'boolean')
      return effect => ({ ...effect, [command.field]: command.value });
    if (command.kind === 'hex') {
      const value = String(command.value || '').trim().replace(/^#/, '');
      return /^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value)
        ? effect => ({ ...effect, color: parseColor(`#${value}`, effect.color || defaultColor(typeOf(effect))) }) : null;
    }
    if (command.kind === 'opacity' && Number.isFinite(command.value)) {
      const opacity = clamp(command.value, 0, 100) / 100;
      return effect => ({ ...effect, color: rgbaFromParts({ ...rgbaParts(effect.color || defaultColor(typeOf(effect)), defaultColor(typeOf(effect))), a: opacity }) });
    }
    return null;
  }
  function defaultEffect(type = 'DROP_SHADOW') {
    if (!types.has(type)) return null;
    return normalize({ type, radius: 4, spread: 0, offset: { x: 0, y: 4 }, color: 'rgba(0,0,0,0.25)',
      blendMode: 'NORMAL', visible: true, showShadowBehindNode: false }, type);
  }
  function record(command) {
    if (!command) return null;
    if (command.kind === 'detach-style') return node => ({ ...node, effectStyleRef: null, effectStyleName: '' });
    if (command.kind === 'remove-style') return node => ({ ...node, effects: [], effectStyleRef: null, effectStyleName: '' });
    if (command.kind === 'add') {
      const effect = defaultEffect(command.type || 'DROP_SHADOW');if (!effect) return null;
      return node => ({ ...node, effects: [...(node.effects || []).filter(Boolean), normalize(effect, effect.type)] });
    }
    if (command.kind === 'remove' && Number.isInteger(command.index) && command.index >= 0)
      return node => {
        const effects = (node.effects || []).filter(Boolean);if (!effects[command.index]) return null;
        return { ...node, effects: effects.filter((_, index) => index !== command.index) };
      };
    if (command.kind === 'reorder' && Number.isInteger(command.index) && Number.isInteger(command.toIndex))
      return node => {
        const effects = (node.effects || []).filter(Boolean);
        if (!effects[command.index] || !effects[command.toIndex]) return null;
        if (command.index === command.toIndex) return node;
        const next = effects.slice(), [effect] = next.splice(command.index, 1);next.splice(command.toIndex, 0, effect);
        return { ...node, effects: next };
      };
    const mutate = row(command);
    if (!mutate || !Number.isInteger(command.index) || command.index < 0) return null;
    return node => {
      const effects = (node.effects || []).filter(Boolean);if (!effects[command.index]) return null;
      // A preset is an intentional type edit, but an unchanged preset must not
      // normalize sparse decoded fields or consume a native history receipt.
      const next = effects.slice(), current = command.kind === 'shader-preset' ? effects[command.index] : normalize(effects[command.index]);
      const effect = mutate(current);if (!effect) return null;
      if (command.kind === 'shader-preset' && current.type === effect.type && current.shaderPreset === effect.shaderPreset
        && current.shaderName === effect.shaderName && current.shaderPreview === effect.shaderPreview) return node;
      next[command.index] = normalize(effect, effect.type || current.type);
      return { ...node, effects: next };
    };
  }
  return Object.freeze({ row, record, defaultEffect });
}
