import { typographyMetricDisplayValue } from './typography-mutation-utils.js';
import { variableBindingAliasIdForField } from '../data/variable-binding-records.js';
import {
  typographyVariableBindingForProperty,
  typographyVariableFieldsForProperty,
  typographyVariableMenuIdForProperty,
} from '../inspector/typography-variable-binding-utils.js';

const FONT_STYLES = Object.freeze([
  'Thin', 'Extra Light', 'Light', 'Regular', 'Medium', 'Semi Bold', 'Bold',
  'Extra Bold', 'Black', 'Thin Italic', 'Extra Light Italic', 'Light Italic',
  'Italic', 'Medium Italic', 'Semi Bold Italic', 'Bold Italic', 'Extra Bold Italic', 'Black Italic',
]);
const POPULAR_FAMILIES = new Set(['inter', 'arial', 'helvetica neue', 'roboto', 'open sans', 'lato', 'montserrat', 'poppins']);
const familyKey = value => String(value || '').trim().toLowerCase();
const mixedValue = (nodes, read, fallback) => {
  const values = nodes.map(node => read(node) ?? fallback), first = values[0];
  return values.every(value => String(value) === String(first)) ? first : '';
};

export function typographyVerticalAlignment(node) {
  const value = String(node?.textAlignVertical || 'TOP').trim().toUpperCase();
  return value === 'CENTER' || value === 'MIDDLE' ? 'CENTER' : value === 'BOTTOM' ? 'BOTTOM' : 'TOP';
}

/** Canonical detached display data. Native records/catalogs remain private to
 * these ports; no HTML, document record, binding record or mutable map escapes. */
export function createInspectorTypographyPresentation({
  isText, primaryFamily, formatMetric, fontAvailability,
  installedFamilies = [], embeddedFamilies = [], familyStacks = {},
  styleNameForRef = () => '', resolveStyle = () => null, rangeSummary = () => '',
  variableById, nodeById, variableDisplayName = variable => String(variable?.name || ''),
}) {
  function styleLabel(node) {
    // Imported and API-created text can carry only a numeric weight.
    // Range formatting can also change the weight without changing the
    // base face name. Match the canvas while preserving custom face names.
    const face = String(node?.fontStyle || '').trim();
    const weight = Number(node?.fontWeight);
    if (!Number.isFinite(weight) || weight <= 0) return face || 'Regular';
    const normalized = face.toLowerCase().replace(/[\s_-]+/g, '');
    if (face && !['normal', 'oblique'].includes(normalized)
      && !FONT_STYLES.some(style => style.toLowerCase().replaceAll(' ', '') === normalized)
      && !/^\d+(?:\.\d+)?(?:italic)?$/.test(normalized)) return face;
    const italic = /italic|oblique/i.test(face);
    if (weight % 100 === 0 && weight >= 100 && weight <= 900) {
      return FONT_STYLES[weight / 100 - 1 + (italic ? 9 : 0)];
    }
    return String(weight) + (italic ? ' Italic' : '');
  }
  function fontStyleBindingId(node) {
    return String(node?.fontStyleVariableId || node?.boundFontStyleVariableId
      || variableBindingAliasIdForField(node, 'FONT_STYLE') || '');
  }
  function fontStyleLabel(node) {
    const variable = variableById?.get?.(fontStyleBindingId(node));
    return (variable ? variableDisplayName(variable) : '') || styleLabel(node);
  }
  function styleName(node) {
    const name = styleNameForRef(node?.textStyleRef)
      || String(node?.styleName || node?.textStyleName || '').trim();
    return String(name || '').split('/').map(segment => segment.trim()).join('/');
  }
  function missingFont(node) {
    const family = primaryFamily(node?.fontFamily), key = familyKey(family);
    if (key && [...installedFamilies, ...embeddedFamilies].some(value => familyKey(value) === key)) return false;
    if ((installedFamilies.length || embeddedFamilies.length) && family
      && Array.isArray(familyStacks[family]) && familyStacks[family].length) return true;
    return fontAvailability(node?.fontFamily).installed === false;
  }
  function fontFamilies({ query = '', dirty = false, fontSet = 'ALL' } = {}) {
    const seen = new Set();
    let families = [...installedFamilies, ...embeddedFamilies, ...Object.keys(familyStacks),
      'System', 'Inter', 'Roboto Slab', 'Helvetica Neue', 'Arial']
      .map(value => String(value || '').trim())
      .filter(value => { const key = familyKey(value);if (!key || seen.has(key)) return false;seen.add(key);return true; })
      .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' }));
    const installed = new Set(installedFamilies.map(familyKey));
    const inFile = new Set([...embeddedFamilies, ...Object.keys(familyStacks)].map(familyKey));
    const set = String(fontSet || 'ALL').trim().toUpperCase();
    if (set === 'THIS_FILE') families = families.filter(value => inFile.has(familyKey(value)));
    else if (set === 'POPULAR') families = families.filter(value => POPULAR_FAMILIES.has(familyKey(value)));
    else if (set === 'GOOGLE') families = families.filter(value => !installed.has(familyKey(value)));
    else if (set === 'VARIABLE') families = families.filter(value => /\b(variable|vf)\b/i.test(value));
    else if (set === 'INSTALLED') families = families.filter(value => installed.has(familyKey(value)));
    const search = String(query || '').trim().toLowerCase();
    return Object.freeze(dirty && search ? families.filter(value => value.toLowerCase().includes(search)) : families);
  }
  function fontStyles(node) {
    return Object.freeze([...FONT_STYLES, styleLabel(node)]
      .map(value => String(value || '').trim())
      .filter((value, index, values) => value && values.findIndex(entry => entry.toLowerCase() === value.toLowerCase()) === index)
      .map(value => Object.freeze({ label: value, value })));
  }
  function metricBinding(node, property) {
    if (!typographyVariableFieldsForProperty(property).length || node?.sourceLocalObjectId
      || !node?.id || (nodeById?.size && !nodeById.has(node.id))) return null;
    const id = typographyVariableBindingForProperty(node, property)?.aliasId || '';
    return Object.freeze({ menuId: typographyVariableMenuIdForProperty(property), id, active: !!id });
  }
  function metric(node, property, display, editorValue, min) {
    const value = Number(node?.[property]);
    return Object.freeze({ property, display: String(display), editorValue: String(editorValue),
      value: Number.isFinite(value) ? value : null, ...(min === undefined ? {} : { min }),
      binding: metricBinding(node, property) });
  }
  function styleSummary(node, name = styleName(node)) {
    const linked = resolveStyle(node?.textStyleRef);
    const linkedUnit = String(linked?.lineHeightUnit || '').trim().toUpperCase();
    const linkedHeight = linkedUnit === 'AUTO' ? 'Auto'
      : Number.isFinite(Number(linked?.lineHeightPercent ?? linked?.lineHeight))
        ? formatMetric(linked.lineHeightPercent ?? linked.lineHeight) : '';
    const metricSource = linked || node;
    return Object.freeze({ name,
      metric: `${formatMetric(metricSource?.fontSize || node?.fontSize || 0)}/${linkedHeight || typographyMetricDisplayValue(metricSource, 'lineHeight')}`,
      range: String(rangeSummary(node) || '').trim() });
  }
  function read(node) {
    if (!isText(node)) return null;
    const name = styleName(node), summary = name ? styleSummary(node, name) : null;
    const size = node?.fontSize || 0, height = typographyMetricDisplayValue(node, 'lineHeight'),
      tracking = typographyMetricDisplayValue(node, 'letterSpacing');
    return Object.freeze({ variant: 'single', family: primaryFamily(node?.fontFamily) || 'System',
      missingFont: missingFont(node), fontStyle: fontStyleLabel(node),
      fontStyleBindingId: fontStyleBindingId(node), style: summary,
      fields: Object.freeze({ fontSize: metric(node, 'fontSize', formatMetric(size), size, 1),
        lineHeight: metric(node, 'lineHeight', height, height, 0),
        letterSpacing: metric(node, 'letterSpacing', tracking, tracking) }),
      horizontal: String(node?.textAlignHorizontal || 'LEFT').toUpperCase(),
      vertical: typographyVerticalAlignment(node),
      textOnPath: node?.textOnPath === true || String(node?.shapeType || '').trim().toUpperCase() === 'TEXT_ON_PATH',
      pathFlipped: node?.textPathFlipped === true });
  }
  function readMixed(nodes) {
    const text = Array.isArray(nodes) ? nodes.filter(isText) : [];
    if (text.length < 2) return null;
    const height = mixedValue(text, node => typographyMetricDisplayValue(node, 'lineHeight'), ''),
      tracking = mixedValue(text, node => typographyMetricDisplayValue(node, 'letterSpacing'), '');
    const field = (property, display, min) => Object.freeze({ property, display: String(display),
      editorValue: String(display), value: null, ...(min === undefined ? {} : { min }), binding: null });
    return Object.freeze({ variant: 'mixed', fields: Object.freeze({ lineHeight: field('lineHeight', height, 0),
      letterSpacing: field('letterSpacing', tracking) }),
      horizontal: mixedValue(text, node => String(node?.textAlignHorizontal || 'LEFT').toUpperCase(), 'LEFT'),
      vertical: mixedValue(text, typographyVerticalAlignment, 'TOP') });
  }
  return Object.freeze({ read, readMixed, fontFamilies, fontStyles, missingFont,
    styleLabel, fontStyleLabel, fontStyleBindingId, styleName, styleSummary, metricBinding });
}
