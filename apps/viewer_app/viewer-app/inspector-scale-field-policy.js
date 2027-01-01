import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';

/** A Scale field consumes the complete authored expression, including its unit. */
export function parseInspectorScaleField(field, text) {
  if (!['width', 'height', 'factor'].includes(field) || typeof text !== 'string' || text.length > 512) return null;
  let value = text.trim();
  if (field === 'factor') {
    value = value.replace(/x$/i, '').trim();
    if (/px|%|°/i.test(value)) return null;
  } else if (/%|°/u.test(value)) return null;
  return parseInspectorNumericExpression(value);
}
