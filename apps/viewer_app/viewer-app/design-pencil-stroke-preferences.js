import { nativeLineBrushPresetNodeFields } from './native-line-brush-presets.js';

// Actual native tool preferences. They configure later Pencil strokes; they
// are neither a synthetic document node nor a document-history transaction.
export const PENCIL_STROKE_PREFERENCE_FIELDS = Object.freeze([
  'drawPencilSize', 'designPencilStrokeCap', 'designPencilStrokeType',
  'designPencilStrokeStyleMode', 'designPencilStrokeWidthProfile',
  'designPencilStrokeWidthProfileFlipped', 'designPencilStrokeJoin',
  'designPencilStrokeDashCap', 'designPencilDashPattern',
  'designPencilDynamicFrequency', 'designPencilDynamicWiggle',
  'designPencilDynamicSmoothen', 'designPencilDynamicStartCap',
  'designPencilDynamicEndCap', 'designPencilBrush', 'designPencilBrushDirection',
  'designPencilBrushGap', 'designPencilBrushWiggle', 'designPencilBrushSizeJitter',
  'designPencilBrushAngularJitter', 'designPencilBrushRotation',
]);
const profiles = new Set(['UNIFORM', 'WEDGE', 'TAPER', 'QUARTER_TAPER', 'EYE', 'MIRRORED_TAPER']);
const percentFields = {
  dynamicFrequency: 'designPencilDynamicFrequency', dynamicWiggle: 'designPencilDynamicWiggle',
  dynamicSmoothen: 'designPencilDynamicSmoothen', brushGap: 'designPencilBrushGap',
  brushWiggle: 'designPencilBrushWiggle', brushSizeJitter: 'designPencilBrushSizeJitter',
  brushAngularJitter: 'designPencilBrushAngularJitter', brushRotation: 'designPencilBrushRotation',
};
const patch = value => Object.freeze(value);

/** Pure policies extracted from the Design Pencil owner. In particular,
 * choosing Dashed/Custom resets its pattern, while ordinary document Stroke
 * preserves an eligible authored pattern. Rotation is a displayed native
 * preset value, not an editable Pencil preference. No DOM or publication. */
export function createDesignPencilStrokePreferences({ clamp, normalizedDrawStrokeSize }) {
  if (typeof clamp !== 'function' || typeof normalizedDrawStrokeSize !== 'function') {
    throw new TypeError('Pencil preferences require native numeric normalization');
  }
  function choice(action, value, preferences) {
    const token = String(value || '').trim().toUpperCase();
    if (action === 'set-stroke-type') {
      const type = ['DYNAMIC', 'BRUSH'].includes(token) ? token : 'BASIC';
      return patch({ designPencilStrokeType: type, ...(type === 'BASIC' ? {} : {
        designPencilStrokeWidthProfile: 'UNIFORM', designPencilStrokeWidthProfileFlipped: false,
      }) });
    }
    if (action === 'set-stroke-style') {
      const style = ['DASHED', 'CUSTOM'].includes(token) ? token : 'SOLID';
      return patch({ designPencilStrokeStyleMode: style,
        designPencilDashPattern: Object.freeze(style === 'SOLID' ? [] : style === 'DASHED' ? [4] : [4, 8, 12, 16]),
        ...(style === 'SOLID' ? {} : { designPencilStrokeWidthProfile: 'UNIFORM', designPencilStrokeWidthProfileFlipped: false }),
      });
    }
    if (action === 'set-stroke-width-profile') return profiles.has(token)
      ? patch({ designPencilStrokeWidthProfile: token, designPencilStrokeWidthProfileFlipped: false }) : null;
    if (action === 'flip-stroke-width-profile') return patch({ designPencilStrokeWidthProfileFlipped: preferences.designPencilStrokeWidthProfileFlipped !== true });
    if (action === 'set-stroke-dash-cap') return patch({ designPencilStrokeDashCap: ['SQUARE', 'ROUND'].includes(token) ? token : 'NONE' });
    if (action === 'set-stroke-join') return patch({ designPencilStrokeJoin: ['BEVEL', 'ROUND'].includes(token) ? token : 'MITER' });
    if (action === 'set-stroke-brush') {
      const brush = String(value || 'Heist'), preset = nativeLineBrushPresetNodeFields(brush);
      const next = { designPencilBrush: brush };
      for (const suffix of ['Gap', 'Wiggle', 'SizeJitter', 'AngularJitter', 'Rotation']) {
        if (preset[`strokeBrush${suffix}`] !== undefined) next[`designPencilBrush${suffix}`] = preset[`strokeBrush${suffix}`];
      }
      return patch(next);
    }
    if (action === 'set-stroke-brush-direction') return patch({ designPencilBrushDirection: token === 'REVERSE' ? 'REVERSE' : 'FORWARD' });
    if (action === 'set-stroke-start-cap') return patch({ designPencilDynamicStartCap: token || 'NONE' });
    if (action === 'set-stroke-end-cap') return patch({ designPencilDynamicEndCap: token || 'NONE' });
    if (action === 'set-pencil-cap' && ['NONE', 'SQUARE', 'ROUND'].includes(token)) return patch({ designPencilStrokeCap: token });
    return null;
  }
  function field(id, raw, preferences) {
    if (id === 'dashPattern') {
      const values = String(raw || '').trim().split(/[\s,]+/).map(part => Number.parseFloat(part))
        .filter(value => Number.isFinite(value) && value >= 0);
      return { patch: patch({ designPencilDashPattern: Object.freeze(values) }), formatted: values.join(', ') };
    }
    const value = Number.parseFloat(String(raw || '').replace(/[^0-9+-.]/g, ''));
    if (!Number.isFinite(value)) return null;
    if (id === 'strokeWeight') {
      const next = normalizedDrawStrokeSize(value, 2);
      return { patch: patch({ drawPencilSize: next }), formatted: String(next) };
    }
    if (id === 'dashLength' || id === 'dashGap') {
      if (value < 0) return null;
      const pattern = Array.isArray(preferences.designPencilDashPattern) ? preferences.designPencilDashPattern.slice(0, 2) : [];
      if (!pattern.length) pattern[0] = 4;
      pattern[id === 'dashLength' ? 0 : 1] = value;
      return { patch: patch({ designPencilDashPattern: Object.freeze(pattern) }), formatted: String(value) };
    }
    const property = percentFields[id];
    if (!property) return null;
    if (id === 'brushRotation') return { patch: patch({}), formatted: `${Number(preferences[property] ?? 0)}°`, readonly: true };
    const next = id === 'brushGap' ? Math.max(value, 25)
      : id === 'brushWiggle' || id === 'dynamicWiggle' ? Math.max(value, 0)
      : id === 'brushSizeJitter' ? clamp(value, 0, 300)
      : id === 'dynamicFrequency' ? Math.max(value, 1)
      : id === 'brushAngularJitter' ? value <= -180 ? 180 : Math.min(value, 180)
      : clamp(value, 0, 100);
    return { patch: patch({ [property]: next }), formatted: `${next}${id === 'brushAngularJitter' ? '°' : '%'}` };
  }
  return Object.freeze({ choice, field });
}
