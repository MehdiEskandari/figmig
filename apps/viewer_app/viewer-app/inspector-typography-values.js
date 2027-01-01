import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
export const TYPOGRAPHY_METRIC_PROPERTIES = Object.freeze(['fontSize', 'lineHeight', 'letterSpacing']);
export function parseTypographyMetricInput(property, raw) {
  if (!TYPOGRAPHY_METRIC_PROPERTIES.includes(property) || typeof raw !== 'string' || raw.length > 512) return null;
  const text = raw.trim();
  if (property === 'lineHeight' && /^auto$/i.test(text)) return 'Auto';
  if (property === 'fontSize' && /[%°]/.test(text) || /°/.test(text)) return null;
  const value = parseInspectorNumericExpression(text);
  if (value === null) return null;
  const scalar = Math.max(property === 'fontSize' ? 1 : property === 'lineHeight' ? 0 : -Infinity, value);
  return property !== 'fontSize' && text.includes('%') ? `${scalar}%`
    : property !== 'fontSize' && /px/i.test(text) ? `${scalar}px` : scalar;
}
/** Unit stepping uses the visible authored scalar. Auto needs a native effective-height seed. */
export function stepTypographyMetricInput(property, raw, delta) {
  const value = parseTypographyMetricInput(property, raw);
  if (value === null || value === 'Auto' || !Number.isFinite(delta)) return null;
  const scalar = typeof value === 'number' ? value : parseInspectorNumericExpression(value);
  if (scalar === null) return null;
  const unit = typeof value === 'string' ? /%$/.test(value) ? '%' : 'px' : '';
  return parseTypographyMetricInput(property, `${Number((scalar + delta).toFixed(6))}${unit}`);
}
