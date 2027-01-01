import { documentRecordsEquivalent } from '../core/document-records.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';

/** A Guide color entrance owns RGBA and its COLOR alias, never Guide geometry
 * or a node's Fill stack. Color definitions contain Solid paints, not Guides.
 * Authored Guide alpha survives variable resolution; an explicit definition
 * draft or a sampled style supplies its own effective alpha. */
export function createLayoutGuideColorPolicy(native) {
  for (const name of ['rgbaParts', 'rgbaFromParts', 'clamp']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Guide color requires ${name}`);
  }
  const parts = guide => native.rgbaParts(guide.color || 'rgba(255,0,0,0.12)');
  function project(guide, color) {
    const before = parts(guide), after = { ...native.rgbaParts(color), a: before.a };
    return documentRecordsEquivalent(before, after) ? guide : { ...guide, color: native.rgbaFromParts(after) };
  }
  function replace(guide, color, { alpha, colorVariableId = '' } = {}) {
    const before = parts(guide), after = { ...native.rgbaParts(color),
      a: alpha === undefined ? before.a : native.clamp(alpha, 0, 1) };
    if (documentRecordsEquivalent(before, after) && paintColorVariableId(guide) === colorVariableId) return guide;
    const next = paintWithoutColorVariableBinding(guide, native.rgbaFromParts(after));
    for (const field of ['variableBindings', 'boundVariables']) {
      if (Object.hasOwn(guide, field) && guide[field] && typeof guide[field] === 'object' && next[field] === undefined) {
        next[field] = Array.isArray(guide[field]) ? [] : {};
      }
    }
    return colorVariableId ? { ...next, colorVariableId } : next;
  }
  function definitionPaint(guide, { preserveAlias = true } = {}) {
    const rgba = parts(guide), alias = preserveAlias ? paintColorVariableId(guide) : '';
    return { type: 'SOLID', color: native.rgbaFromParts({ ...rgba, a: 1 }), opacity: native.clamp(rgba.a, 0, 1),
      visible: true, blendMode: 'NORMAL', ...(alias ? { colorVariableId: alias } : {}) };
  }
  function sampleStyle(guide, style, resolveColor) {
    const paint = style?.fills?.[0];
    if (!paint || String(paint.type || 'SOLID').toUpperCase() !== 'SOLID') return null;
    const alias = paintColorVariableId(paint), color = alias ? resolveColor(alias) : paint.color;
    if (!color) return null;
    const rgba = native.rgbaParts(color);
    return replace(guide, color, { alpha: native.clamp(rgba.a * (paint.opacity ?? 1), 0, 1) });
  }
  return Object.freeze({ project, replace, definitionPaint, sampleStyle });
}
