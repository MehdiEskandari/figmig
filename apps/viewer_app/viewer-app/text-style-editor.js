import {
  documentStyleDescription,
  documentStyleNodeWithDescription,
} from './document-style-metadata.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';

const TEXT_STYLE_NUMERIC_FIELDS = new Set([
  'fontSize',
  'fontWeight',
  'fontSlant',
  'listSpacing',
  'paragraphSpacing',
  'paragraphIndent',
  'textDecorationThickness',
  'textDecorationOffset',
]);

const TEXT_STYLE_DEFINITION_FIELDS = [
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'fontSlant',
  'lineHeight',
  'lineHeightPx',
  'lineHeightUnit',
  'lineHeightPercent',
  'letterSpacing',
  'letterSpacingUnit',
  'textDecoration',
  'textDecorationStyle',
  'textDecorationSkipInk',
  'textDecorationThickness',
  'textDecorationOffset',
  'textDecorationColor',
  'textCase',
  'textVerticalTrim',
  'listSpacing',
  'paragraphSpacing',
  'paragraphIndent',
  'hangingPunctuation',
  'hangingList',
  'textFeatures',
  'textNumberStyle',
  'textPosition',
  'textDirection',
  'paragraphDirection',
  'fontStyleVariableId',
  'boundFontStyleVariableId',
];

const TEXT_STYLE_PROPAGATED_VARIABLE_FIELDS = Object.freeze([
  'FONT_FAMILY', 'FONT_STYLE', 'FONT_SIZE', 'FONT_WEIGHT', 'LINE_HEIGHT',
  'LETTER_SPACING', 'PARAGRAPH_SPACING', 'PARAGRAPH_INDENT',
]);

const TEXT_STYLE_VARIABLE_FIELDS = Object.freeze({
  fontFamily: 'FONT_FAMILY',
  fontStyle: 'FONT_STYLE',
});

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function splitTextStyleName(value) {
  const parts = String(value || '').split('/').map((part) => part.trim()).filter(Boolean);
  const leaf = parts.pop() || 'Text style';
  return { path: parts.join('/'), leaf };
}

export function joinTextStyleName(path, leaf, fallback = 'Text style') {
  const cleanLeaf = String(leaf || '').trim() || fallback;
  const cleanPath = String(path || '').trim().replace(/^\/+|\/+$/g, '');
  return cleanPath ? `${cleanPath}/${cleanLeaf}` : cleanLeaf;
}

export function textStyleMetricLabel(styleNode, property) {
  const unitProperty = property === 'lineHeight' ? 'lineHeightUnit' : 'letterSpacingUnit';
  const unit = String(styleNode?.[unitProperty] || 'PIXELS').trim().toUpperCase();
  if (unit === 'AUTO') return 'Auto';
  const preferredValue = property === 'lineHeight' && unit === 'PERCENT'
    ? styleNode?.lineHeightPercent ?? styleNode?.lineHeight
    : styleNode?.[property];
  const value = finiteNumber(preferredValue, 0);
  return `${Number.isInteger(value) ? value : Number(value.toFixed(2))}${unit === 'PERCENT' ? '%' : ''}`;
}

export function parseTextStyleMetricInput(value, fallbackValue, fallbackUnit = 'PIXELS') {
  const text = String(value ?? '').trim();
  if (/^auto$/i.test(text)) return { value: finiteNumber(fallbackValue, 0), unit: 'AUTO' };
  const parsed = parseInspectorNumericExpression(text);
  if (parsed === null) return null;
  const unit = text.includes('%')
    ? 'PERCENT'
    : /px/i.test(text)
      ? 'PIXELS'
      : String(fallbackUnit || 'PIXELS').trim().toUpperCase() === 'PERCENT'
        ? 'PERCENT'
        : 'PIXELS';
  return { value: parsed, unit };
}

export function createTextStyleEditorDraft(styleNode, position = {}) {
  const name = splitTextStyleName(styleNode?.name);
  return {
    styleId: String(styleNode?.id || ''),
    namePath: name.path,
    name: name.leaf,
    description: documentStyleDescription(styleNode),
    fontFamily: String(styleNode?.fontFamily || 'Inter'),
    fontStyle: String(styleNode?.fontStyle || 'Regular'),
    fontSize: String(finiteNumber(styleNode?.fontSize, 16)),
    lineHeight: textStyleMetricLabel(styleNode, 'lineHeight'),
    letterSpacing: textStyleMetricLabel(styleNode, 'letterSpacing'),
    left: finiteNumber(position.left, 12),
    top: finiteNumber(position.top, 12),
    detailsOpen: false,
    fontMenu: '',
    fontFamilyOpened: false,
    fontSetOpen: false,
    fontVariableTarget: '',
  };
}

function variableBindingForField(node, rawField) {
  const field = String(rawField || '').trim().toUpperCase();
  return Array.isArray(node?.variableBindings)
    ? node.variableBindings.find((binding) => String(binding?.field || '').trim().toUpperCase() === field) || null
    : null;
}

function nodeWithoutVariableBindingField(node, rawField) {
  const field = String(rawField || '').trim().toUpperCase();
  if (!field || !Array.isArray(node?.variableBindings)) return { ...node };
  const variableBindings = node.variableBindings.filter((binding) => (
    String(binding?.field || '').trim().toUpperCase() !== field
  ));
  const nextNode = { ...node };
  if (variableBindings.length) nextNode.variableBindings = variableBindings;
  else delete nextNode.variableBindings;
  return nextNode;
}

function variableBindingSignature(node, field) {
  const binding = variableBindingForField(node, field);
  return binding ? JSON.stringify(binding) : '';
}

function nodeWithVariableBindingFromStyle(node, styleNode, field) {
  const nextNode = nodeWithoutVariableBindingField(node, field);
  const binding = variableBindingForField(styleNode, field);
  if (!binding) return nextNode;
  nextNode.variableBindings = [
    ...(Array.isArray(nextNode.variableBindings) ? nextNode.variableBindings : []),
    JSON.parse(JSON.stringify(binding)),
  ];
  return nextNode;
}

export function textStyleNodeWithEditorField(styleNode, draft, field, rawValue) {
  if (!styleNode || !field) return styleNode;
  const value = String(rawValue ?? '');
  if (field === 'name') {
    const cleanLeaf = value.trim();
    if (!cleanLeaf) return styleNode;
    const current = splitTextStyleName(styleNode.name), nextName = joinTextStyleName(draft?.namePath, cleanLeaf, current.leaf);
    // The editor shows the leaf and a normalized folder path. Merely blurring
    // that display must not rewrite the authored path spacing or add history.
    return nextName === joinTextStyleName(current.path, current.leaf) ? styleNode : { ...styleNode, name: nextName };
  }
  if (field === 'description') return documentStyleNodeWithDescription(styleNode, value);
  if (field === 'fontFamily') {
    const cleanValue = value.trim();
    return cleanValue ? { ...styleNode, fontFamily: cleanValue } : styleNode;
  }
  if (field === 'fontStyle') {
    const cleanValue = value.trim();
    return cleanValue ? { ...styleNode, fontStyle: cleanValue } : styleNode;
  }
  if (field === 'fontSize') {
    const nextValue = parseInspectorNumericExpression(value);
    return Number.isFinite(nextValue) && nextValue > 0 ? { ...styleNode, fontSize: nextValue } : styleNode;
  }
  if (field === 'lineHeight' || field === 'letterSpacing') {
    const unitProperty = field === 'lineHeight' ? 'lineHeightUnit' : 'letterSpacingUnit';
    const parsed = parseTextStyleMetricInput(value, styleNode[field], styleNode[unitProperty]);
    if (!parsed) return styleNode;
    const nextNode = { ...styleNode, [field]: parsed.value, [unitProperty]: parsed.unit };
    if (field === 'lineHeight') {
      if (parsed.unit === 'PERCENT') nextNode.lineHeightPercent = parsed.value;
      else delete nextNode.lineHeightPercent;
    }
    return nextNode;
  }
  if (TEXT_STYLE_NUMERIC_FIELDS.has(field)) {
    const nextValue = parseInspectorNumericExpression(value);
    return Number.isFinite(nextValue) ? { ...styleNode, [field]: nextValue } : styleNode;
  }
  if (field === 'textDecorationColor') {
    return /^#[0-9a-f]{6}$/i.test(value.trim()) ? { ...styleNode, textDecorationColor: value.trim() } : styleNode;
  }
  return styleNode;
}

export function textStyleNodeWithChoice(styleNode, action, property, value) {
  if (!styleNode) return styleNode;
  const token = String(value || '').trim().toUpperCase();
  if (action === 'set-font-family') {
    const cleanValue = String(value || '').trim();
    return cleanValue
      ? { ...nodeWithoutVariableBindingField(styleNode, TEXT_STYLE_VARIABLE_FIELDS.fontFamily), fontFamily: cleanValue }
      : styleNode;
  }
  if (action === 'set-font-style') {
    const cleanValue = String(value || '').trim();
    if (!cleanValue) return styleNode;
    const nextNode = nodeWithoutVariableBindingField(styleNode, TEXT_STYLE_VARIABLE_FIELDS.fontStyle);
    delete nextNode.fontStyleVariableId;
    delete nextNode.boundFontStyleVariableId;
    return { ...nextNode, fontStyle: cleanValue };
  }
  if (action === 'set-text-align') {
    const targetProperty = property === 'textAlignVertical' ? 'textAlignVertical' : 'textAlignHorizontal';
    const normalizedValue = targetProperty === 'textAlignVertical'
      ? (token === 'MIDDLE' ? 'CENTER' : (token || 'TOP'))
      : (token === 'JUSTIFY' ? 'JUSTIFIED' : (token || 'LEFT'));
    return { ...styleNode, [targetProperty]: normalizedValue };
  }
  if (action === 'set-text-decoration') return { ...styleNode, textDecoration: ['UNDERLINE', 'STRIKETHROUGH'].includes(token) ? token : 'NONE' };
  if (action === 'set-text-decoration-style') {
    return {
      ...styleNode,
      textDecoration: styleNode.textDecoration === 'STRIKETHROUGH' ? 'STRIKETHROUGH' : 'UNDERLINE',
      textDecorationStyle: ['DOTTED', 'WAVY'].includes(token) ? token : 'SOLID',
    };
  }
  if (action === 'set-text-decoration-skip-ink') {
    return {
      ...styleNode,
      textDecoration: styleNode.textDecoration === 'STRIKETHROUGH' ? 'STRIKETHROUGH' : 'UNDERLINE',
      textDecorationSkipInk: token !== 'OFF',
    };
  }
  if (action === 'set-text-case') return { ...styleNode, textCase: ['UPPER', 'LOWER', 'TITLE'].includes(token) ? token : 'ORIGINAL' };
  if (action === 'set-text-list-style') return { ...styleNode, textListStyle: ['BULLETED', 'NUMBERED'].includes(token) ? token : 'NONE' };
  if (action === 'set-text-vertical-trim') return { ...styleNode, textVerticalTrim: token === 'TRIM' ? 'TRIM' : 'OFF' };
  if (action === 'set-text-truncation') return { ...styleNode, textTruncateEnabled: token === 'TRUNCATE' };
  if (action === 'set-text-direction') {
    const direction = token === 'RTL' ? 'RTL' : 'LTR';
    return { ...styleNode, textDirection: direction, paragraphDirection: direction };
  }
  if (action === 'set-text-toggle' && ['hangingPunctuation', 'hangingList'].includes(property)) return { ...styleNode, [property]: token === 'ENABLED' };
  if (action === 'set-text-feature' && /^[a-z0-9]{4}$/i.test(String(property || ''))) {
    const featureTag = String(property).toLowerCase();
    return {
      ...styleNode,
      textFeatures: {
        ...(styleNode.textFeatures || styleNode.fontFeatures || styleNode.fontFeatureSettings || {}),
        [featureTag]: token === 'ENABLED',
      },
    };
  }
  if (action === 'set-text-number-style') return { ...styleNode, textNumberStyle: ['PROPORTIONAL_LINING', 'TABULAR_LINING'].includes(token) ? token : 'DEFAULT' };
  if (action === 'set-text-position') return { ...styleNode, textPosition: ['SUBSCRIPT', 'SUPERSCRIPT'].includes(token) ? token : 'NORMAL' };
  return styleNode;
}

export function textStyleNodeWithVariableBinding(styleNode, property, variableId, resolvedValue, resolvedType = 'STRING') {
  const field = TEXT_STYLE_VARIABLE_FIELDS[property];
  const aliasId = String(variableId || '').trim();
  const cleanValue = String(resolvedValue || '').trim();
  if (!styleNode || !field || !aliasId || !cleanValue) return styleNode;
  const nextNode = nodeWithoutVariableBindingField(styleNode, field);
  nextNode[property] = cleanValue;
  nextNode.variableBindings = [
    ...(Array.isArray(nextNode.variableBindings) ? nextNode.variableBindings : []),
    {
      field,
      value: {
        type: 'ALIAS',
        resolvedType: String(resolvedType || 'STRING').trim().toUpperCase() || 'STRING',
        aliasId,
      },
    },
  ];
  if (property === 'fontStyle') {
    nextNode.fontStyleVariableId = aliasId;
    nextNode.boundFontStyleVariableId = aliasId;
  }
  return nextNode;
}

function styleValuesEqual(left, right) {
  if (left === right) return true;
  if (left === undefined || right === undefined) return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

export function textStyleDefinitionChangedFields(previousStyle, nextStyle) {
  return TEXT_STYLE_DEFINITION_FIELDS.filter((field) => (
    !styleValuesEqual(previousStyle?.[field], nextStyle?.[field])
  ));
}

export function linkedTextNodeWithTextStyleChanges(targetNode, previousStyle, nextStyle) {
  if (!targetNode || !previousStyle || !nextStyle) return targetNode;
  const changedFields = textStyleDefinitionChangedFields(previousStyle, nextStyle);
  let nextNode = targetNode;
  if (previousStyle.name !== nextStyle.name) {
    nextNode = {
      ...nextNode,
      textStyleName: nextStyle.name || '',
      styleName: nextStyle.name || '',
    };
  }
  for (const field of changedFields) {
    if (nextNode === targetNode) nextNode = { ...targetNode };
    if (Object.prototype.hasOwnProperty.call(nextStyle, field)) {
      const value = nextStyle[field];
      nextNode[field] = value && typeof value === 'object'
        ? JSON.parse(JSON.stringify(value))
        : value;
    } else {
      delete nextNode[field];
    }
  }
  for (const variableField of TEXT_STYLE_PROPAGATED_VARIABLE_FIELDS) {
    if (variableBindingSignature(previousStyle, variableField) === variableBindingSignature(nextStyle, variableField)) {
      continue;
    }
    nextNode = nodeWithVariableBindingFromStyle(nextNode, nextStyle, variableField);
  }
  return nextNode;
}

/** Full native records only. This plan never belongs to a UI store. */
export function textStyleDefinitionRecordPlan(previousStyle, nextStyle, {
  documentNodes = [], localRecords = [], matches, equivalent,
}) {
  if (!previousStyle?.id || nextStyle?.id !== previousStyle.id) return null;
  const document = new Map(), local = new Map();
  const metricsChanged = textStyleDefinitionChangedFields(previousStyle, nextStyle)
    .some(field => ['fontSize', 'lineHeight', 'lineHeightUnit', 'lineHeightPercent'].includes(field));
  if (!equivalent(previousStyle, nextStyle)) document.set(previousStyle.id, nextStyle);
  for (const node of documentNodes) {
    if (!node || node.styleType || !matches(node.textStyleRef, previousStyle)) continue;
    const next = linkedTextNodeWithTextStyleChanges(node, previousStyle, nextStyle);
    if (!equivalent(node, next)) document.set(node.id, next);
  }
  for (const record of localRecords) {
    if (String(record?.kind || '').toLowerCase() !== 'text' || !matches(record.textStyleRef, previousStyle)) continue;
    let next = linkedTextNodeWithTextStyleChanges(record, previousStyle, nextStyle);
    if (next === record) continue;
    const unit = String(next.lineHeightUnit || '').toUpperCase(), size = Math.max(Number(next.fontSize) || 16, 1);
    if (metricsChanged && unit === 'PERCENT') next = { ...next, lineHeightPx: size * Number(next.lineHeightPercent ?? next.lineHeight) / 100 };
    else if (metricsChanged && unit === 'AUTO') next = { ...next, lineHeightPx: size * 4 / 3 };
    else if (metricsChanged && Number.isFinite(Number(next.lineHeight))) next = { ...next, lineHeightPx: Number(next.lineHeight) };
    if (!equivalent(record, next)) local.set(record.id, next);
  }
  return Object.freeze({ document, local });
}
