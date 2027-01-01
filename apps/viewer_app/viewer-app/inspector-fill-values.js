const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const invalid = draft => Object.freeze({ valid: false, ...(draft !== undefined ? { draft } : {}) });

/** Private native row policy, with no capture, writes, history or UI ownership.
 *
 * initial(paint,field,kind) preserves raw fractional scrub values; field opacity
 * starts at the displayed rounded percent. preview keeps the current authored
 * opacity draft for Arrow parsing. Hex preview ONLY validates/normalizes text;
 * commit supplies its paint mutation on Enter/blur. Hex Escape must cancel in
 * the adapter, while opacity Escape commits per the existing row lifecycle.
 * Invalid terminal input restores the captured draft in that adapter.
 *
 * Numeric text uses the shared Inspector expression parser, including percent,
 * consistently with Arrow. This deliberately repairs the old row's stripping
 * `50/2` into `502`. Invalid text is rejected, never coerced to zero. step uses
 * the native Arrow policy and current draft, then the native display formatter.
 * Only native paintValues creates paint changes (binding/color/alpha policy).
 * nextPaint remains private; bridge only valid/draft/scalar value to React.
 */
export function createInspectorFillRowValues(native) {
  for (const name of ['normalizedDesignHexInputValue', 'parseInspectorNumericValue',
    'inspectorNumericArrowAdjustment', 'roundMetric', 'paintDisplayColor', 'colorHexToken']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Fill row values require ${name}`);
  }
  if (typeof native.utils?.clamp !== 'function' || typeof native.utils?.formatMetric !== 'function'
    || typeof native.paintValues?.value !== 'function') throw new TypeError('Fill row values require native formatting and paint values');
  const validTarget = (paint, field, kind) => object(paint) && ['hex', 'opacity'].includes(field)
    && ['field', 'scrub'].includes(kind) && (field !== 'hex' || kind === 'field' && paint.type === 'SOLID');
  function initial(paint, field, kind) {
    if (!validTarget(paint, field, kind)) return null;
    if (field === 'hex') return native.colorHexToken(native.paintDisplayColor(paint, 'rgba(255,255,255,1)'));
    const opacity = Number(paint.opacity ?? 1);
    if (!Number.isFinite(opacity)) return null;
    const value = native.utils.clamp(opacity, 0, 1);
    return kind === 'scrub' ? value : String(Math.round(value * 100));
  }
  function policy(paint, field, kind, value, terminal) {
    if (!validTarget(paint, field, kind)) return invalid();
    if (field === 'hex') {
      if (typeof value !== 'string') return invalid();
      const draft = native.normalizedDesignHexInputValue(value);
      if (!/^[0-9A-F]{3}([0-9A-F]{3})?$/.test(draft)) return invalid(draft);
      if (!terminal) return Object.freeze({ valid: true, draft, value: draft });
      const mutation = native.paintValues.value(paint, { kind: 'field', field: 'hex' }, draft, { collection: 'fills' });
      return mutation?.valid ? Object.freeze({ ...mutation, draft, value: draft }) : invalid(draft);
    }
    if (kind === 'scrub' && (typeof value !== 'number' || !Number.isFinite(value))
      || kind === 'field' && typeof value !== 'string' && typeof value !== 'number') return invalid();
    const parsed = kind === 'scrub' ? value : native.parseInspectorNumericValue(value);
    if (!Number.isFinite(parsed)) return invalid(kind === 'field' ? String(value) : undefined);
    const opacity = kind === 'scrub' ? native.utils.clamp(parsed, 0, 1) : native.utils.clamp(parsed, 0, 100) / 100;
    const mutation = native.paintValues.value(paint, { kind: 'alpha' }, opacity, { collection: 'fills' });
    if (!mutation?.valid) return invalid();
    return Object.freeze({ ...mutation, value: opacity,
      draft: kind === 'field' && !terminal ? String(value) : String(native.roundMetric(opacity * 100, 2)) });
  }
  function step(paint, field, draft, direction, shift) {
    if (field !== 'opacity' || ![-1, 1].includes(direction) || typeof shift !== 'boolean'
      || !validTarget(paint, field, 'field')) return invalid();
    const parsed = native.parseInspectorNumericValue(draft);
    const adjustment = native.inspectorNumericArrowAdjustment({ key: direction === 1 ? 'ArrowUp' : 'ArrowDown', shiftKey: shift }, { action: 'paint-opacity' });
    if (!Number.isFinite(parsed) || !Number.isFinite(adjustment?.delta)) return invalid(typeof draft === 'string' ? draft : undefined);
    const next = native.utils.formatMetric(native.utils.clamp(parsed + adjustment.delta, 0, 100));
    return policy(paint, field, 'field', next, true);
  }
  return Object.freeze({ initial, preview: (paint, field, kind, value) => policy(paint, field, kind, value, false),
    commit: (paint, field, kind, value) => policy(paint, field, kind, value, true), step });
}
