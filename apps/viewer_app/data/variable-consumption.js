import { variableAliasIdFromBindingValue } from './variable-binding-records.js';
import { fontWeightForStyle } from '../viewer-app/typography-mutation-utils.js';

const CORNER_KEYS = Object.freeze([
  'topLeft',
  'topRight',
  'bottomRight',
  'bottomLeft',
]);

const TEXT_GEOMETRY_BINDING_FIELDS = new Set([
  'FONT_FAMILY',
  'FONT_STYLE',
  'FONT_WEIGHT',
  'FONT_SIZE',
  'LINE_HEIGHT',
  'LETTER_SPACING',
  'PARAGRAPH_SPACING',
  'PARAGRAPH_INDENT',
]);

function finiteNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function nestedScalar(value, depth = 0) {
  if (value === null || typeof value === 'undefined' || depth > 4) {
    return undefined;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  for (const key of ['numberValue', 'boolValue', 'stringValue', 'textValue']) {
    if (typeof value?.[key] === ({ numberValue: 'number', boolValue: 'boolean' }[key] || 'string')) {
      return value[key];
    }
  }
  for (const key of ['fontStyle', 'fontStyleValue', 'value']) {
    const scalar = nestedScalar(value?.[key], depth + 1);
    if (typeof scalar !== 'undefined') {
      return scalar;
    }
  }
  return undefined;
}

/**
 * Return the primitive value carried by a decoded Figma variable binding.
 * Alias resolution is injected so this module stays independent from the
 * manifest index/cache implementation.
 */
export function variableBindingScalar(
  binding,
  activeModes = null,
  resolveAlias = null,
  resolveExpression = null,
) {
  const sourceValue = binding?.value ?? null;
  const aliasType = String(sourceValue?.type || '').trim().toUpperCase();
  if (
    (aliasType === 'EXPRESSION' || sourceValue?.expression)
    && typeof resolveExpression === 'function'
  ) {
    const expressionValue = resolveExpression(sourceValue, activeModes);
    if (typeof expressionValue !== 'undefined') {
      return expressionValue;
    }
  }
  const aliasId = variableAliasIdFromBindingValue(sourceValue);
  const value = aliasId && typeof resolveAlias === 'function'
    ? resolveAlias(aliasId, activeModes)
    : sourceValue;
  return nestedScalar(value);
}

function compatibilityBindings(node) {
  const bindings = Array.isArray(node?.variableBindings) ? [...node.variableBindings] : [];
  const fields = new Set(bindings.map((binding) => String(binding?.field || '').toUpperCase()));
  const textVariableId = String(
    node?.textVariableId
    || node?.stringVariableId
    || node?.boundTextVariableId
    || '',
  ).trim();
  if (textVariableId && !fields.has('TEXT_DATA')) {
    bindings.push({ field: 'TEXT_DATA', value: { type: 'ALIAS', resolvedType: 'STRING', aliasId: textVariableId } });
  }
  const fontStyleVariableId = String(
    node?.fontStyleVariableId
    || node?.boundFontStyleVariableId
    || '',
  ).trim();
  if (fontStyleVariableId && !fields.has('FONT_STYLE')) {
    bindings.push({ field: 'FONT_STYLE', value: { type: 'ALIAS', resolvedType: 'STRING', aliasId: fontStyleVariableId } });
  }
  return bindings;
}

/**
 * Materialize every decoded/plugin-supported scalar binding into the node
 * fields consumed by the renderer. The original binding carriers are kept so
 * a different inherited/explicit mode can be resolved on the next render.
 */
export function resolveVariableBoundNode(node, activeModes = null, options = {}) {
  if (!node) {
    return node;
  }
  const bindings = compatibilityBindings(node);
  if (!bindings.length) {
    return node;
  }
  const resolveAlias = typeof options.resolveAlias === 'function' ? options.resolveAlias : null;
  const resolveExpression = typeof options.resolveExpression === 'function' ? options.resolveExpression : null;
  const resolveTextGeometry = typeof options.resolveTextGeometry === 'function'
    ? options.resolveTextGeometry
    : null;
  const clampOpacity = typeof options.clampOpacity === 'function'
    ? options.clampOpacity
    : (value) => Math.max(0, Math.min(1, Number(value) || 0));
  let next = node;
  let nextCornerRadii = null;
  let textBindingChanged = false;
  let textGeometryBindingApplied = false;
  const assign = (fields) => {
    if (next === node) {
      next = { ...node };
    }
    Object.assign(next, fields);
  };
  const assignCorner = (key, rawValue) => {
    const value = finiteNumber(rawValue);
    if (value === null) return;
    if (!nextCornerRadii) {
      nextCornerRadii = {
        topLeft: Number(node.cornerRadii?.topLeft ?? node.cornerRadius) || 0,
        topRight: Number(node.cornerRadii?.topRight ?? node.cornerRadius) || 0,
        bottomRight: Number(node.cornerRadii?.bottomRight ?? node.cornerRadius) || 0,
        bottomLeft: Number(node.cornerRadii?.bottomLeft ?? node.cornerRadius) || 0,
      };
    }
    nextCornerRadii[key] = Math.max(value, 0);
  };
  const assignNumber = (rawValue, fields, minimum = null) => {
    const numeric = finiteNumber(rawValue);
    if (numeric === null) return;
    const value = minimum === null ? numeric : Math.max(numeric, minimum);
    assign(Object.fromEntries(fields.map((field) => [field, value])));
  };

  for (const binding of bindings) {
    const value = variableBindingScalar(binding, activeModes, resolveAlias, resolveExpression);
    if (typeof value === 'undefined') {
      continue;
    }
    const bindingField = String(binding?.field || '').toUpperCase();
    if (TEXT_GEOMETRY_BINDING_FIELDS.has(bindingField)) {
      textGeometryBindingApplied = true;
    }
    switch (bindingField) {
      case 'CORNER_RADIUS':
      case 'RECTANGLE_CORNER_RADIUS':
        CORNER_KEYS.forEach((key) => assignCorner(key, value));
        break;
      case 'RECTANGLE_TOP_LEFT_CORNER_RADIUS':
        assignCorner('topLeft', value);
        break;
      case 'RECTANGLE_TOP_RIGHT_CORNER_RADIUS':
        assignCorner('topRight', value);
        break;
      case 'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS':
        assignCorner('bottomRight', value);
        break;
      case 'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS':
        assignCorner('bottomLeft', value);
        break;
      case 'STACK_SPACING':
      case 'GRID_COLUMN_GAP':
        assignNumber(value, ['itemSpacing', 'primaryAxisSpacing', 'stackSpacing', 'gridColumnGap'], 0);
        break;
      case 'STACK_COUNTER_SPACING':
      case 'GRID_ROW_GAP':
        assignNumber(value, ['counterAxisSpacing', 'stackCounterSpacing', 'gridRowGap'], 0);
        break;
      case 'STACK_PADDING_TOP':
        assignNumber(value, ['paddingTop', 'stackVerticalPadding'], 0);
        break;
      case 'STACK_PADDING_RIGHT':
        assignNumber(value, ['paddingRight', 'stackHorizontalPadding'], 0);
        break;
      case 'STACK_PADDING_BOTTOM':
        assignNumber(value, ['paddingBottom', 'stackVerticalPadding'], 0);
        break;
      case 'STACK_PADDING_LEFT':
        assignNumber(value, ['paddingLeft', 'stackHorizontalPadding'], 0);
        break;
      case 'BORDER_WEIGHT':
      case 'STROKE_WEIGHT':
        assignNumber(value, ['strokeWeight'], 0);
        break;
      case 'BORDER_TOP_WEIGHT':
        assignNumber(value, ['strokeTopWeight'], 0);
        break;
      case 'BORDER_RIGHT_WEIGHT':
        assignNumber(value, ['strokeRightWeight'], 0);
        break;
      case 'BORDER_BOTTOM_WEIGHT':
        assignNumber(value, ['strokeBottomWeight'], 0);
        break;
      case 'BORDER_LEFT_WEIGHT':
        assignNumber(value, ['strokeLeftWeight'], 0);
        break;
      case 'WIDTH':
        assignNumber(value, ['width'], 0);
        break;
      case 'HEIGHT':
        assignNumber(value, ['height'], 0);
        break;
      case 'MIN_WIDTH':
        assignNumber(value, ['minWidth'], 0);
        break;
      case 'MAX_WIDTH':
        assignNumber(value, ['maxWidth'], 0);
        break;
      case 'MIN_HEIGHT':
        assignNumber(value, ['minHeight'], 0);
        break;
      case 'MAX_HEIGHT':
        assignNumber(value, ['maxHeight'], 0);
        break;
      case 'OPACITY':
        assign({ opacity: clampOpacity(value, 1) });
        break;
      case 'VISIBLE':
        assign({ visible: typeof value === 'string' ? value.toLowerCase() !== 'false' : !!value });
        break;
      case 'TEXT_DATA': {
        const text = String(value);
        textBindingChanged = textBindingChanged
          || text !== String(node.text ?? node.characters ?? '');
        assign({ text, characters: text });
        break;
      }
      case 'FONT_FAMILY':
        assign({ fontFamily: String(value) });
        break;
      case 'FONT_STYLE': {
        const fontStyle = String(value);
        assign({
          fontStyle,
          fontWeight: fontWeightForStyle(fontStyle, node.fontWeight),
        });
        break;
      }
      case 'FONT_WEIGHT': {
        const numeric = finiteNumber(value);
        assign({ fontWeight: numeric === null ? String(value) : numeric });
        break;
      }
      case 'FONT_SIZE':
        assignNumber(value, ['fontSize'], 1);
        break;
      case 'LINE_HEIGHT':
        assignNumber(value, ['lineHeight', 'lineHeightPx'], 0);
        assign({ lineHeightUnit: 'PIXELS' });
        break;
      case 'LETTER_SPACING':
        assignNumber(value, ['letterSpacing']);
        assign({ letterSpacingUnit: 'PIXELS' });
        break;
      case 'PARAGRAPH_SPACING':
        assignNumber(value, ['paragraphSpacing'], 0);
        break;
      case 'PARAGRAPH_INDENT':
        assignNumber(value, ['paragraphIndent']);
        break;
      default:
        break;
    }
  }
  if (nextCornerRadii) {
    const values = Object.values(nextCornerRadii);
    assign({
      cornerRadii: nextCornerRadii,
      cornerRadius: values.every((value) => Math.abs(value - values[0]) < 0.001)
        ? values[0]
        : next.cornerRadius,
    });
  }
  if ((textBindingChanged || textGeometryBindingApplied) && resolveTextGeometry) {
    const bindingFields = new Set(
      bindings.map((binding) => String(binding?.field || '').trim().toUpperCase()),
    );
    const geometry = resolveTextGeometry(next, {
      activeModes,
      sourceNode: node,
      text: String(next.text ?? next.characters ?? ''),
    });
    if (geometry && typeof geometry === 'object') {
      const geometryFields = {};
      const width = finiteNumber(geometry.width);
      const height = finiteNumber(geometry.height);
      const lineHeightPx = finiteNumber(geometry.lineHeightPx);
      if (width !== null && !bindingFields.has('WIDTH')) {
        geometryFields.width = Math.max(width, 0);
        geometryFields.localWidth = Math.max(width, 0);
      }
      if (height !== null && !bindingFields.has('HEIGHT')) {
        geometryFields.height = Math.max(height, 0);
        geometryFields.localHeight = Math.max(height, 0);
      }
      if (lineHeightPx !== null) {
        geometryFields.lineHeightPx = Math.max(lineHeightPx, 0);
      }
      if (Object.keys(geometryFields).length) {
        assign(geometryFields);
      }
    }
  }
  return next;
}
