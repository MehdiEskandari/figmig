import { variableAliasIdFromBindingValue } from './variable-binding-records.js';
import { variableBindingScalar } from './variable-consumption.js';

export const LAYOUT_GUIDE_NUMBER_FIELDS = Object.freeze({
  size: Object.freeze(['sectionSize', 'size', 'gridSize']),
  margin: Object.freeze(['margin', 'offset']),
  gutter: Object.freeze(['gutterSize', 'gutter']),
});
const key = value => String(value || '').replace(/_/g, '').toLowerCase();
const matches = (value, field) => LAYOUT_GUIDE_NUMBER_FIELDS[field]?.some(name => key(name) === key(value));
const arrayField = binding => binding?.field || binding?.property;

function entryForField(carrier, field) {
  return Array.isArray(carrier) ? carrier.find(entry => matches(arrayField(entry), field))
    : Object.entries(carrier || {}).find(([name]) => matches(name, field))?.[1];
}

/** Read only known Guide fields. Unknown decoded bindings remain opaque. */
export function layoutGuideNumberVariableId(guide, field) {
  const entry = entryForField(guide?.variableBindings, field) ?? entryForField(guide?.boundVariables, field);
  return typeof entry === 'string' ? entry.trim() : variableAliasIdFromBindingValue(entry);
}

export function layoutGuideWithoutNumberBinding(guide, field) {
  if (!LAYOUT_GUIDE_NUMBER_FIELDS[field]) return guide;
  let next = guide;
  for (const name of ['variableBindings', 'boundVariables']) {
    const carrier = guide?.[name];if (!carrier || typeof carrier !== 'object') continue;
    const filtered = Array.isArray(carrier) ? carrier.filter(entry => !matches(arrayField(entry), field))
      : Object.fromEntries(Object.entries(carrier).filter(([name]) => !matches(name, field)));
    if ((Array.isArray(carrier) ? filtered.length : Object.keys(filtered).length)
      === (Array.isArray(carrier) ? carrier.length : Object.keys(carrier).length)) continue;
    if (next === guide) next = { ...guide };
    next[name] = filtered;
  }
  return next;
}

/** Replace just the addressed alias, retaining array/object carrier shape and
 * unrelated numeric/color bindings and decoded entry metadata. */
export function layoutGuideWithNumberBinding(guide, field, variableId) {
  const id = String(variableId || '').trim();if (!id || !LAYOUT_GUIDE_NUMBER_FIELDS[field]) return null;
  if (layoutGuideNumberVariableId(guide, field) === id) return guide;
  const name = Object.hasOwn(guide, 'variableBindings') || !Object.hasOwn(guide, 'boundVariables') ? 'variableBindings' : 'boundVariables';
  const previous = guide[name], next = { ...layoutGuideWithoutNumberBinding(guide, field) };
  if (Array.isArray(previous)) {
    const index = previous.findIndex(entry => matches(arrayField(entry), field));
    const entry = index < 0 ? { field: field.toUpperCase() } : previous[index];
    const binding = { ...entry, value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: id } };
    // The shared decoder accepts a root alias before its nested value. Keep
    // both owned identities current instead of leaving a stale shadow alias.
    if (Object.hasOwn(entry, 'aliasId')) binding.aliasId = id;
    if (['ALIAS', 'VARIABLE_ALIAS'].includes(String(entry.type || '').toUpperCase()) && Object.hasOwn(entry, 'id')) binding.id = id;
    const carrier = [...(next[name] || [])];carrier.splice(index < 0 ? carrier.length : index, 0, binding);next[name] = carrier;
  } else {
    const previousKey = Object.keys(previous || {}).find(name => matches(name, field));
    next[name] = { ...next[name], [previousKey || field]: name === 'boundVariables'
      ? { type: 'VARIABLE_ALIAS', id } : id };
  }
  return next;
}

/** A render/Inspector projection only. The active native resolver owns modes,
 * aliases and cycles; neither the authored Guide nor a variable is rewritten. */
export function resolveLayoutGuideNumbers(guide, activeModes, resolveAlias) {
  let next = guide;
  for (const [field, names] of Object.entries(LAYOUT_GUIDE_NUMBER_FIELDS)) {
    const id = layoutGuideNumberVariableId(guide, field);if (!id) continue;
    const value = variableBindingScalar({ value: { aliasId: id } }, activeModes, resolveAlias);
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const numeric = Math.max(field === 'size' ? 1 : 0, value);
    if (names.slice(0, 2).every(name => guide[name] === numeric)) continue;
    if (next === guide) next = { ...guide };
    for (const name of names.slice(0, 2)) next[name] = numeric;
  }
  return next;
}
