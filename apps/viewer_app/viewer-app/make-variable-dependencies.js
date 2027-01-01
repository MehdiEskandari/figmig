import {paintColorVariableId} from '../data/paint-variable-bindings.js';
import {variableAliasIdFromBindingValue} from '../data/variable-binding-records.js';
import {componentPropertyVariableId} from './component-property-variable-binding.js';

const PREFIX = 'make:export:';
const dependencyKey = (kind, id) => `${PREFIX}${kind}:${encodeURIComponent(String(id))}`;
const shallow = id => ({id, descendants:false});
const text = value => typeof value === 'string' ? value.trim() : '';

function aliases(value, result, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  const id = variableAliasIdFromBindingValue(value) || componentPropertyVariableId(value);
  if (id) result.add(id);
  if (Array.isArray(value)) {for (const entry of value) aliases(entry,result,seen);return;}
  for (const field of ['expression','expressionValue','arguments','expressionArguments','value','fontStyle','fontStyleValue']) {
    aliases(value[field],result,seen);
  }
}

function nodeVariables(node, result, seen = new Set()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  for (const paint of [...(node.fills || []),...(node.strokes || [])]) {
    const id = paintColorVariableId(paint);if (id) result.add(id);
  }
  for (const field of ['textVariableId','stringVariableId','boundTextVariableId','fontStyleVariableId','boundFontStyleVariableId']) {
    const id = text(node[field]);if (id) result.add(id);
  }
  for (const binding of node.variableBindings || []) aliases(binding?.value,result);
  for (const assignment of node.componentPropAssignments || []) aliases(assignment?.value,result);
  for (const definition of node.componentPropDefs || []) aliases(definition?.defaultValue,result);
  for (const entry of [...(node.instanceOverrides || []),...(node.instanceDerived || [])]) nodeVariables(entry,result,seen);
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return value ?? null;
  if (Array.isArray(value)) return value.map(canonical);
  return Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])]));
}

/** Only requested variable records are projected; this never scans a catalog.
 * Stable semantic records survive catalog normalization that clones every item.
 * Values and mode ownership remain native. These records only track freshness.
 */
export function createMakeVariableDependencies({getVariable,getCollection,getPage,getCurrentPageId = () => ''}) {
  const cache = new Map();
  const owned = new WeakSet();
  function intern(id, data, dependencies) {
    const signature = JSON.stringify(data), previous = cache.get(id);
    if (previous?.signature === signature) return previous.record;
    const record = Object.freeze({id,type:'MAKE_EXPORT_VARIABLE_DEPENDENCY',signature,
      dependencies:Object.freeze(dependencies.map(value => Object.freeze(shallow(value))))});
    owned.add(record);cache.set(id,{signature,record});return record;
  }
  function resolve(key) {
    if (typeof key !== 'string' || !key.startsWith(PREFIX)) return undefined;
    const separator = key.indexOf(':',PREFIX.length);
    if (separator < 0) return null;
    const kind = key.slice(PREFIX.length,separator);
    let id;try{id=decodeURIComponent(key.slice(separator+1));}catch{return null;}
    if (kind === 'variable') {
      const variable = getVariable(id);if (!variable) return null;
      const values = Array.isArray(variable.values)
        ? variable.values.map(entry => ({modeId:String(entry?.modeId || ''),value:canonical(entry?.value)})) : null;
      // Preserve valuesByMode insertion order: native missing-mode fallback uses
      // the first value. Object property order inside scalar values is irrelevant.
      const valuesByMode = variable.valuesByMode && typeof variable.valuesByMode === 'object'
        ? Object.entries(variable.valuesByMode).map(([mode,value]) => [mode,canonical(value)]) : null;
      const refs = new Set();
      for (const entry of values || []) aliases(entry.value,refs);
      for (const [,value] of valuesByMode || []) aliases(value,refs);
      const collectionId = String(variable.collectionId || '');
      const dependencies = [...refs].sort().map(value => dependencyKey('variable',value));
      if (collectionId) dependencies.push(dependencyKey('collection',collectionId));
      return intern(key,{collectionId,resolvedType:String(variable.resolvedType || variable.type || ''),
        deleted:variable.isSoftDeleted === true,values,valuesByMode},dependencies);
    }
    if (kind === 'collection') {
      const collection = getCollection(id);if (!collection) return null;
      return intern(key,{defaultModeId:String(collection.defaultModeId || ''),deleted:collection.isSoftDeleted === true,
        modes:(collection.modes || []).map(mode => String(mode?.id || mode?.modeId || ''))},[]);
    }
    if (kind === 'page-modes') {
      const page = getPage(id);if (!page) return null;
      const modes = new Map();
      for (const entry of page.variableModeBySet || []) {
        const setId = text(entry?.setId),modeId = text(entry?.modeId);
        if (setId && modeId && modeId !== 'DEFAULT' && modeId !== 'INHERIT') modes.set(setId,modeId);
      }
      return intern(key,[...modes].sort(([a],[b]) => a.localeCompare(b)),[]);
    }
    return null;
  }
  return Object.freeze({
    resolve,
    dependencies(record) {
      if (owned.has(record)) return record.dependencies;
      const variables = new Set();nodeVariables(record,variables);
      if (!variables.size) return [];
      const result = [...variables].sort().map(id => shallow(dependencyKey('variable',id)));
      // Placed instances inherit the active page, while referenced source nodes
      // can also carry a source-page baseline. Neither page's name/tree is owned.
      for (const pageId of new Set([text(record?.pageId),text(getCurrentPageId())].filter(Boolean))) {
        result.push(shallow(dependencyKey('page-modes',pageId)));
      }
      return result;
    },
    retain(keys) {const live=new Set(keys);for(const key of cache.keys())if(!live.has(key))cache.delete(key);},
    clear() {cache.clear();},
  });
}
