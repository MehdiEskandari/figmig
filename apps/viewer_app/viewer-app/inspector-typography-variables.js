import { nodeWithTypographyVariableValue } from './typography-mutation-utils.js';
import { nodeWithoutTypographyVariableBindings, typographyVariableFieldsForProperty } from '../inspector/typography-variable-binding-utils.js';
import { nodeWithVariableAliasBindings, nodeWithoutVariableBindingFields, variableBindingAliasIdForField } from '../data/variable-binding-records.js';
import { textVariablePickerGroups } from './text-variable-picker.js';

export const TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES = Object.freeze([
  'fontSize', 'lineHeight', 'letterSpacing', 'fontWeight', 'paragraphSpacing', 'paragraphIndent',
]);
export const TYPOGRAPHY_NUMBER_VARIABLE_SETS = Object.freeze([
  Object.freeze({ id: 'ALL_LIBRARIES', label: 'All libraries' }),
  Object.freeze({ id: 'CREATED_IN_FILE', label: 'Created in this file' }),
  Object.freeze({ id: 'LIBRARY_IOS_27', label: 'iOS and iPadOS 27' }),
  Object.freeze({ id: 'LIBRARY_MATERIAL_3', label: 'Material 3 Design Kit' }),
  Object.freeze({ id: 'LIBRARY_SIMPLE_SYSTEM', label: 'Simple Design System' }),
]);
export const TYPOGRAPHY_FONT_VARIABLE_SETS = Object.freeze([
  Object.freeze({ id: 'ALL_LIBRARIES', label: 'All libraries' }),
  Object.freeze({ id: 'LOCAL_FILE', label: 'Created in this file' }),
  Object.freeze({ id: 'IOS_27', label: 'iOS and iPadOS 27' }),
  Object.freeze({ id: 'MATERIAL_3', label: 'Material 3 Design Kit' }),
  Object.freeze({ id: 'SIMPLE_DESIGN', label: 'Simple Design System' }),
]);
export const TYPOGRAPHY_PICKER_VARIABLE_PROPERTIES = Object.freeze([...TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES, 'fontStyle']);
export function typographyPickerVariableMenuId(property) {
  return property === 'fontStyle' ? 'typography-font-style-variable' : `typography-${property}-variable`;
}
export function typographyVariableChoiceAllowed(choice) {
  return typographyNumberVariableChoiceAllowed(choice) || choice?.action === 'bind-typography-font-style-variable'
    && choice.property === 'fontStyle' && typeof choice.id === 'string' && !!choice.id && choice.id.length <= 4096;
}

/** Preserve native compatibility, grouping, folders and unavailable active rows;
 * only detached display primitives leave the resource boundary. */
export function readTypographyFontStyleVariables(node, variables, collections, { query = '', set = 'ALL_LIBRARIES', property = 'fontStyle' } = {}) {
  const activeId = property === 'fontFamily' ? variableBindingAliasIdForField(node, 'FONT_FAMILY') : String(node?.fontStyleVariableId || node?.boundFontStyleVariableId || variableBindingAliasIdForField(node, 'FONT_STYLE') || '');
  const groups = textVariablePickerGroups(variables, collections, { query, collectionId: set, bindingTarget: property === 'fontFamily' ? 'font-family' : 'font-style', activeVariableId: activeId });
  const rows = groups.flatMap(group => group.folders.flatMap(folder => folder.rows.map(entry => Object.freeze({
    id: String(entry.variable.id), name: String(entry.variable.name || entry.variable.id), leaf: String(entry.leaf),
    groupId: String(group.collection.id), collection: [group.collection.sourceLibraryName, group.collection.name || 'Variables'].filter(Boolean).join(' / '),
    folder: String(folder.name), value: String(entry.value ?? ''), selected: String(entry.variable.id) === activeId, unavailable: entry.unavailable === true,
  }))));
  return Object.freeze({ rows: Object.freeze(rows), sets: TYPOGRAPHY_FONT_VARIABLE_SETS, activeId });
}

export function nodeWithTypographyFontStyleVariable(node, { id = '', value } = {}) {
  const next = { ...nodeWithoutVariableBindingFields(node, ['FONT_STYLE']) };
  delete next.fontStyleVariableId; delete next.boundFontStyleVariableId;
  const resolved = typeof value === 'string' && value.trim() ? nodeWithTypographyVariableValue(next, 'fontStyle', value) : next;
  return !id ? resolved : nodeWithVariableAliasBindings({ ...resolved, fontStyleVariableId: id, boundFontStyleVariableId: id }, ['FONT_STYLE'], id, 'STRING');
}

export function typographyNumberVariableChoiceAllowed(choice) {
  return choice?.action === 'bind-typography-number-variable'
    && TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES.includes(choice.property)
    && typeof choice.id === 'string' && !!choice.id && choice.id.length <= 4096;
}

/** Native resolved values enter here; no catalog or record is copied into UI state. */
export function nodeWithTypographyNumberVariable(node, property, { id = '', resolvedType = 'FLOAT', value } = {}) {
  if (!TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES.includes(property) || node?.sourceLocalObjectId) return node;
  const unbound = nodeWithoutTypographyVariableBindings(node, property);
  const resolved = value === undefined ? unbound : nodeWithTypographyVariableValue(unbound, property, value);
  return !id ? resolved : { ...resolved, variableBindings: [
    ...(Array.isArray(resolved.variableBindings) ? resolved.variableBindings : []),
    ...typographyVariableFieldsForProperty(property).map(field => ({
      field, value: { type: 'ALIAS', resolvedType, aliasId: id },
    })),
  ] };
}
