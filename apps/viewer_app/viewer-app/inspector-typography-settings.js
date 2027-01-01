import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { nodeWithTextTruncationChoice } from './text-truncation.js';

export const TYPOGRAPHY_SETTINGS_PROPERTIES = Object.freeze(['paragraphSpacing', 'paragraphIndent', 'listSpacing', 'fontWeight', 'fontSlant', 'textDecorationThickness', 'textDecorationOffset']);
export const TYPOGRAPHY_SETTING_FEATURES = Object.freeze(['case', 'cpsp', 'frac', 'zero', 'dlig', 'calt', 'ordn', 'salt', 'ss01', 'ss02', 'ss03', 'ss04',
  'cv01', 'cv02', 'cv03', 'cv04', 'cv05', 'cv06', 'cv07', 'cv08', 'cv09', 'cv10', 'cv11', 'kern', 'dnom', 'numr', 'sinf']);
const choices = Object.freeze({
  'set-text-align': ['LEFT', 'CENTER', 'RIGHT', 'JUSTIFY'],
  'set-text-decoration': ['NONE', 'UNDERLINE', 'STRIKETHROUGH'], 'set-text-decoration-style': ['SOLID', 'DOTTED', 'WAVY'],
  'set-text-decoration-skip-ink': ['OFF', 'ON'], 'set-text-case': ['ORIGINAL', 'UPPER', 'LOWER', 'TITLE'],
  'set-text-list-style': ['NONE', 'BULLETED', 'NUMBERED'], 'set-text-vertical-trim': ['OFF', 'TRIM'], 'set-text-truncation': ['NONE', 'TRUNCATE'],
  'set-text-number-style': ['DEFAULT', 'PROPORTIONAL_LINING', 'TABULAR_LINING'], 'set-text-position': ['SUBSCRIPT', 'NORMAL', 'SUPERSCRIPT'],
  'set-text-toggle': ['DISABLED', 'ENABLED'], 'set-text-feature': ['DISABLED', 'ENABLED'], 'set-text-decoration-color': null,
});
export function typographySettingsChoiceAllowed(choice) {
  if (!choice || !Object.hasOwn(choices, choice.action)) return false;
  const { action, property = '', value } = choice;
  if (action === 'set-text-decoration-color') return !property && /^#[a-f0-9]{6}$/i.test(value);
  if (!choices[action].includes(value)) return false;
  return action === 'set-text-feature' ? TYPOGRAPHY_SETTING_FEATURES.includes(property)
    : action === 'set-text-toggle' ? ['hangingPunctuation', 'hangingList'].includes(property)
      : action === 'set-text-align' ? property === 'textAlignHorizontal' : !property;
}
/** Native record mutations for the captured settings command port. */
export function nodeWithTypographySettingsChoice(node, choice) {
  if (!typographySettingsChoiceAllowed(choice)) return node;
  const { action, property, value } = choice;
  if (action === 'set-text-align') return { ...node, textAlignHorizontal: value === 'JUSTIFY' ? 'JUSTIFIED' : value };
  if (action === 'set-text-truncation') return nodeWithTextTruncationChoice(node, value);
  if (action === 'set-text-toggle') return { ...node, [property]: value === 'ENABLED' };
  if (action === 'set-text-feature') return { ...node, textFeatures: { ...(node.textFeatures || node.fontFeatures || node.fontFeatureSettings || {}), [property]: value === 'ENABLED' } };
  const keys = { 'set-text-decoration': 'textDecoration', 'set-text-case': 'textCase', 'set-text-list-style': 'textListStyle',
    'set-text-vertical-trim': 'textVerticalTrim', 'set-text-number-style': 'textNumberStyle', 'set-text-position': 'textPosition',
    'set-text-decoration-style': 'textDecorationStyle', 'set-text-decoration-skip-ink': 'textDecorationSkipInk', 'set-text-decoration-color': 'textDecorationColor' };
  return { ...node, ...(action.startsWith('set-text-decoration-') ? { textDecoration: node.textDecoration === 'STRIKETHROUGH' ? 'STRIKETHROUGH' : 'UNDERLINE' } : {}),
    [keys[action]]: action === 'set-text-decoration-skip-ink' ? value !== 'OFF' : value };
}
export function parseTypographySettingsInput(property, raw) {
  if (!TYPOGRAPHY_SETTINGS_PROPERTIES.includes(property) || typeof raw !== 'string' || raw.length > 512) return null;
  const decoration = property.startsWith('textDecoration');
  if (decoration && (!raw.trim() || /^auto$/i.test(raw.trim()))) return 'Auto';
  if (/[%°]/.test(raw)) return null;
  const value = parseInspectorNumericExpression(raw);
  if (value === null) return null;
  return property === 'fontWeight' ? Math.min(900, Math.max(100, value)) : property === 'fontSlant' ? Math.min(0, Math.max(-10, value))
    : property === 'paragraphIndent' ? value : Math.max(0, value);
}
export function stepTypographySettingsInput(property, raw, delta) {
  const value = parseTypographySettingsInput(property, raw);
  return typeof value === 'number' && Number.isFinite(delta) ? parseTypographySettingsInput(property, String(Number((value + delta).toFixed(6)))) : null;
}

/** Detached display values. Native helpers resolve fonts, links and aliases. */
export function createTypographySettingsPresentation(ports) {
  return Object.freeze({ read(node) {
    if (!ports.isText(node)) return null;
    const decoration = ports.decoration(node), linked = ports.linked(node), advanced = decoration === 'UNDERLINE';
    const number = (property, fallback = 0) => Number.isFinite(Number(node?.[property])) ? Number(node[property]) : fallback;
    const features = node?.textFeatures || node?.fontFeatures || node?.fontFeatureSettings || {};
    const fields = Object.fromEntries(TYPOGRAPHY_SETTINGS_PROPERTIES.map(property => {
      const fallback = property === 'fontWeight' ? ports.weight(node) || 400 : property === 'textDecorationThickness' ? 3.3 : property === 'textDecorationOffset' ? 7.8 : 0;
      const value = property === 'fontWeight' ? Math.min(900, Math.max(100, number(property, fallback) || fallback))
        : property === 'fontSlant' ? Math.min(0, Math.max(-10, number(property))) : number(property, fallback);
      const auto = property.startsWith('textDecoration') && (!Object.hasOwn(node, property) || node[property] === undefined);
      return [property, Object.freeze({ property, editorValue: auto ? 'Auto' : ports.format(value), value,
        disabled: property.startsWith('textDecoration') ? !advanced : linked })];
    }));
    const underline = Object.freeze({ style: ports.underlineStyle(node), skipInk: node?.textDecorationSkipInk !== false, ...ports.underlineColor(node) });
    return Object.freeze({ linked, alignment: String(node?.textAlignHorizontal || 'LEFT').replace('JUSTIFIED', 'JUSTIFY'), decoration,
      textCase: ports.textCase(node), listStyle: ports.listStyle(node), verticalTrim: ports.verticalTrim(node), truncation: ports.truncation(node),
      position: ports.position(node), numberStyle: String(node?.textNumberStyle || 'DEFAULT').toUpperCase(),
      features: Object.freeze(Object.fromEntries(TYPOGRAPHY_SETTING_FEATURES.map(tag => [tag, Object.hasOwn(features, tag) ? features[tag] !== false : ['calt', 'kern'].includes(tag)]))),
      toggles: Object.freeze({ hangingPunctuation: node?.hangingPunctuation === true, hangingList: node?.hangingList === true }),
      fields: Object.freeze(fields), underline, paragraphUpgrade: node?.paragraphSpacingUpgradeAvailable === true,
      preview: Object.freeze({ fontFamily: ports.family(node?.fontFamily), fontSize: Math.max(Number(node?.fontSize) || 24, 1), lineHeight: ports.lineHeight(node),
        fontWeight: ports.weight(node) || 400, letterSpacing: ports.spacing(node), textAlign: String(node?.textAlignHorizontal || 'LEFT').toLowerCase().replace('justified', 'justify'),
        textDecoration: decoration === 'STRIKETHROUGH' ? 'line-through' : decoration === 'UNDERLINE' ? 'underline' : 'none',
        textDecorationStyle: underline.style.toLowerCase(), textDecorationThickness: fields.textDecorationThickness.editorValue === 'Auto' ? 'auto' : `${fields.textDecorationThickness.value}px`,
        textUnderlineOffset: fields.textDecorationOffset.editorValue === 'Auto' ? 'auto' : `${fields.textDecorationOffset.value}px`,
        textDecorationSkipInk: underline.skipInk ? 'auto' : 'none', textDecorationColor: String(node?.textDecorationColor || 'currentColor') }) });
  } });
}
