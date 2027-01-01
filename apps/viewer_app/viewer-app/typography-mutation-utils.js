import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { nodeWithoutVariableBindingFields } from '../data/variable-binding-records.js';

export const TYPOGRAPHY_LIVE_METRIC_PROPERTIES = Object.freeze([
  'fontSize',
  'lineHeight',
  'letterSpacing',
]);

export const LOCAL_TEXT_TYPOGRAPHY_PROPERTIES = Object.freeze([
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'lineHeight',
  'lineHeightPx',
  'lineHeightUnit',
  'lineHeightPercent',
  'letterSpacing',
  'letterSpacingUnit',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textDecoration',
  'textDecorationStyle',
  'textDecorationThickness',
  'textDecorationOffset',
  'textDecorationSkipInk',
  'textDecorationColor',
  'textCase',
  'textListStyle',
  'textVerticalTrim',
  'textTruncateEnabled',
  'textDirection',
  'paragraphDirection',
  'paragraphIndent',
  'paragraphSpacing',
  'hangingPunctuation',
  'hangingList',
  'textStyleRef',
  'textStyleName',
  'styleName',
]);

export const TEXT_STYLE_MATERIALIZED_PROPERTIES = Object.freeze([
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'lineHeight',
  'lineHeightPx',
  'lineHeightUnit',
  'lineHeightPercent',
  'letterSpacing',
  'letterSpacingUnit',
  'textCase',
  'textDecoration',
  'textDecorationStyle',
  'textDecorationThickness',
  'textDecorationOffset',
  'textDecorationSkipInk',
  'textDecorationColor',
  'textListStyle',
  'textVerticalTrim',
  'textTruncateEnabled',
  'textDirection',
  'paragraphDirection',
  'paragraphIndent',
  'paragraphSpacing',
  'fontVariationSettings',
  'textFeatures',
  'textNumberStyle',
  'textPosition',
  'hangingPunctuation',
  'hangingList',
]);

export function typographyMutationKindForProperty(property) {
  return TYPOGRAPHY_LIVE_METRIC_PROPERTIES.includes(String(property || '')) ? 'text' : '';
}

function normalizedTypographyMetricUnit(value, fallback = 'PIXELS') {
  const unit = String(value || '').trim().toUpperCase();
  return unit === 'AUTO' || unit === 'PERCENT' || unit === 'PIXELS' ? unit : fallback;
}

function roundedTypographyMetric(value) {
  return Math.round((Number(value) || 0) * 1000) / 1000;
}

export function typographyMetricDisplayValue(node, property) {
  const metricProperty = String(property || '');
  if (metricProperty === 'lineHeight') {
    const unit = normalizedTypographyMetricUnit(node?.lineHeightUnit);
    if (unit === 'AUTO') return 'Auto';
    const value = unit === 'PERCENT'
      ? Number(node?.lineHeightPercent ?? node?.lineHeight)
      : Number(node?.lineHeight ?? node?.lineHeightPx);
    if (!Number.isFinite(value)) return unit === 'PERCENT' ? '100%' : '0';
    return `${roundedTypographyMetric(value)}${unit === 'PERCENT' ? '%' : ''}`;
  }
  if (metricProperty === 'letterSpacing') {
    const value = Number(node?.letterSpacing);
    const normalizedValue = Number.isFinite(value) ? roundedTypographyMetric(value) : 0;
    const unit = normalizedTypographyMetricUnit(node?.letterSpacingUnit);
    // Figma canonicalizes a zero letter-spacing value as a percentage.
    const displayUnit = normalizedValue === 0 ? 'PERCENT' : unit;
    return `${normalizedValue}${displayUnit === 'PERCENT' ? '%' : 'px'}`;
  }
  const value = Number(node?.[metricProperty]);
  return Number.isFinite(value) ? String(roundedTypographyMetric(value)) : '0';
}

export function nodeWithTypographyMetricValue(node, property, rawValue, options = {}) {
  const metricProperty = String(property || '');
  if (metricProperty !== 'lineHeight' && metricProperty !== 'letterSpacing') {
    return node;
  }
  const rawText = String(rawValue ?? '').trim();
  const currentUnit = normalizedTypographyMetricUnit(
    metricProperty === 'lineHeight' ? node?.lineHeightUnit : node?.letterSpacingUnit,
  );
  if (metricProperty === 'lineHeight' && rawText.toLowerCase() === 'auto') {
    const fontSize = Math.max(Number(node?.fontSize) || 14, 1);
    const lineHeightPx = roundedTypographyMetric(fontSize * (4 / 3));
    return {
      ...(node || {}),
      lineHeight: Number.isFinite(Number(node?.lineHeight)) && Number(node.lineHeight) > 0
        ? Number(node.lineHeight)
        : lineHeightPx,
      lineHeightPx,
      lineHeightUnit: 'AUTO',
      lineHeightPercent: undefined,
    };
  }
  const value = parseInspectorNumericExpression(rawText);
  if (value === null) return node;
  const explicitPercent = rawText.includes('%');
  const unit = explicitPercent
    ? 'PERCENT'
    : /px/i.test(rawText)
      ? 'PIXELS'
    : options.preserveUnit === true
      ? currentUnit
      : normalizedTypographyMetricUnit(options.unit, 'PIXELS');
  const roundedValue = roundedTypographyMetric(value);
  if (metricProperty === 'lineHeight') {
    const fontSize = Math.max(Number(node?.fontSize) || 14, 1);
    if (unit === 'PERCENT') {
      return {
        ...(node || {}),
        lineHeight: roundedValue,
        lineHeightPercent: roundedValue,
        lineHeightPx: roundedTypographyMetric((fontSize * roundedValue) / 100),
        lineHeightUnit: 'PERCENT',
      };
    }
    return {
      ...(node || {}),
      lineHeight: roundedValue,
      lineHeightPx: roundedValue,
      lineHeightPercent: undefined,
      lineHeightUnit: 'PIXELS',
    };
  }
  return {
    ...(node || {}),
    letterSpacing: roundedValue,
    letterSpacingUnit: unit === 'PERCENT' ? 'PERCENT' : 'PIXELS',
  };
}

export function fontWeightForStyle(fontStyle, fallback = 400) {
  const normalized = String(fontStyle || '')
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!normalized) {
    return Math.max(Number(fallback) || 400, 100);
  }
  const numeric = normalized.match(/^(\d+(?:\.\d+)?)(?: italic)?$/);
  if (numeric && Number(numeric[1]) >= 1 && Number(numeric[1]) <= 1000) return Number(numeric[1]);
  if (/\b(thin|hairline)\b/.test(normalized)) return 100;
  if (/\b(extra|ultra)\s*light\b/.test(normalized)) return 200;
  if (/\blight\b/.test(normalized)) return 300;
  if (/\bmedium\b/.test(normalized)) return 500;
  if (/\b(semi|demi)\s*bold\b/.test(normalized)) return 600;
  if (/\b(extra|ultra)\s*bold\b/.test(normalized) || /\bheavy\b/.test(normalized)) return 800;
  if (/\bblack\b/.test(normalized)) return 900;
  if (/\bbold\b/.test(normalized)) return 700;
  return 400;
}

export function nodeWithFontStyle(node, fontStyle) {
  const resolvedStyle = String(fontStyle || '').trim() || String(node?.fontStyle || '').trim() || 'Regular';
  return {
    ...(node || {}),
    fontStyle: resolvedStyle,
    fontWeight: fontWeightForStyle(resolvedStyle, node?.fontWeight),
  };
}

export function nodeWithTypographyVariableValue(node, property, rawValue) {
  const value = rawValue?.numberValue ?? rawValue?.stringValue ?? rawValue;
  if (property === 'fontFamily') {
    return { ...(node || {}), fontFamily: String(value || '') };
  }
  if (property === 'fontStyle') {
    return nodeWithFontStyle(node, value);
  }
  if (property === 'fontWeight') {
    const numeric = Number(value);
    return { ...(node || {}), fontWeight: Number.isFinite(numeric) ? numeric : String(value || '') };
  }
  if (property === 'fontSize') {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? { ...(node || {}), fontSize: Math.max(numeric, 1) } : { ...(node || {}) };
  }
  if (property === 'lineHeight' || property === 'letterSpacing') {
    return nodeWithTypographyMetricValue(node, property, value);
  }
  if (property === 'paragraphSpacing' || property === 'paragraphIndent') {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return { ...(node || {}) };
    }
    return {
      ...(node || {}),
      [property]: property === 'paragraphSpacing' ? Math.max(numeric, 0) : numeric,
    };
  }
  return { ...(node || {}) };
}

function cloneTypographyValue(value) {
  if (Array.isArray(value)) {
    return value.map(cloneTypographyValue);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cloneTypographyValue(entry)]));
  }
  return value;
}

export function nodeWithDetachedTextStyle(node, styleNode = null) {
  const next = { ...(node || {}) };
  if (styleNode && typeof styleNode === 'object') {
    TEXT_STYLE_MATERIALIZED_PROPERTIES.forEach((property) => {
      if (Object.prototype.hasOwnProperty.call(styleNode, property)) {
        next[property] = cloneTypographyValue(styleNode[property]);
      }
    });
    if (
      !Object.prototype.hasOwnProperty.call(styleNode, 'fontWeight')
      && Object.prototype.hasOwnProperty.call(styleNode, 'fontStyle')
    ) {
      next.fontWeight = fontWeightForStyle(styleNode.fontStyle, next.fontWeight);
    }
    const fontSize = Math.max(Number(next.fontSize) || 1, 1);
    const lineHeightUnit = normalizedTypographyMetricUnit(next.lineHeightUnit, 'PIXELS');
    if (lineHeightUnit === 'PERCENT') {
      const percent = Number(next.lineHeightPercent ?? next.lineHeight);
      if (Number.isFinite(percent) && percent > 0) {
        next.lineHeight = percent;
        next.lineHeightPercent = percent;
        next.lineHeightPx = roundedTypographyMetric((fontSize * percent) / 100);
      }
    } else if (lineHeightUnit === 'AUTO') {
      next.lineHeightPx = roundedTypographyMetric(fontSize * (4 / 3));
      delete next.lineHeightPercent;
    } else {
      const pixels = Number(next.lineHeightPx ?? next.lineHeight);
      if (Number.isFinite(pixels) && pixels > 0) {
        next.lineHeight = pixels;
        next.lineHeightPx = pixels;
      }
      delete next.lineHeightPercent;
    }
  }
  delete next.textStyleRef;
  delete next.textStyleName;
  delete next.styleName;
  return next;
}

export function applyTypographyDraftToLocalTextRecord(record, draftNode) {
  if (!record || String(record.kind || '').toLowerCase() !== 'text' || !draftNode) {
    return record;
  }
  let next = { ...record };
  LOCAL_TEXT_TYPOGRAPHY_PROPERTIES.forEach((property) => {
    if (Object.prototype.hasOwnProperty.call(draftNode, property)) {
      next[property] = draftNode[property];
    }
  });
  // A complete local inspector draft can explicitly detach style metadata.
  // Partial metric drafts do not own that link.
  if (draftNode.sourceLocalObjectId === record.id) {
    for (const property of ['textStyleRef', 'textStyleName', 'styleName']) {
      if (!Object.hasOwn(draftNode, property)) delete next[property];
    }
  }
  // The local inspector projection owns only this Typography alias. Preserve
  // every unrelated binding/private field, including on direct font detach.
  const fontBindings = value => (Array.isArray(value?.variableBindings) ? value.variableBindings : [])
    .filter(binding => String(binding?.field || '').trim().toUpperCase() === 'FONT_STYLE');
  const originalBindings = fontBindings(record), draftBindings = fontBindings(draftNode);
  const ownsFontAlias = Object.hasOwn(draftNode, 'fontStyle') || Object.hasOwn(draftNode, 'fontStyleVariableId')
    || Object.hasOwn(draftNode, 'boundFontStyleVariableId') || Array.isArray(draftNode.variableBindings);
  if (ownsFontAlias && JSON.stringify(originalBindings) !== JSON.stringify(draftBindings)) {
    next = nodeWithoutVariableBindingFields(next, ['FONT_STYLE']);
    if (draftBindings.length) next.variableBindings = [...(next.variableBindings || []), ...draftBindings];
  }
  for (const property of ownsFontAlias ? ['fontStyleVariableId', 'boundFontStyleVariableId'] : []) {
    if (Object.hasOwn(draftNode, property)) next[property] = draftNode[property];
    else delete next[property];
  }

  const fontSize = Math.max(Number(next.fontSize) || 16, 1);
  const lineHeightUnit = String(next.lineHeightUnit || '').trim().toUpperCase();
  if (lineHeightUnit === 'PERCENT') {
    const percent = Number.isFinite(Number(next.lineHeightPercent))
      ? Number(next.lineHeightPercent)
      : Number(next.lineHeight);
    if (Number.isFinite(percent) && percent > 0) {
      next.lineHeightPercent = percent;
      next.lineHeight = percent;
      next.lineHeightPx = (fontSize * percent) / 100;
    }
  } else if (lineHeightUnit === 'AUTO') {
    next.lineHeightPx = fontSize * (4 / 3);
  } else if (Number.isFinite(Number(next.lineHeight)) && Number(next.lineHeight) > 0) {
    next.lineHeight = Number(next.lineHeight);
    next.lineHeightUnit = lineHeightUnit || 'PIXELS';
    next.lineHeightPx = Number(next.lineHeight);
  }
  return next;
}

export function titleCaseText(text, locale) {
  const value = String(text || '');
  return value.replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (match, prefix, letter) => (
    `${prefix}${letter.toLocaleUpperCase(locale)}`
  ));
}

export function textWithCase(text, textCase, locale) {
  const value = String(text || '');
  const normalized = String(textCase || '').trim().toUpperCase();
  if (normalized === 'UPPER') {
    return value.toLocaleUpperCase(locale);
  }
  if (normalized === 'LOWER') {
    return value.toLocaleLowerCase(locale);
  }
  if (normalized === 'TITLE') {
    return titleCaseText(value, locale);
  }
  return value;
}
