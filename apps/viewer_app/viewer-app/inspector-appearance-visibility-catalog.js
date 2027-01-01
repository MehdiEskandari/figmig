import { appearanceVariableBindingForProperty } from '../inspector/appearance-variable-binding-utils.js';
import { textVariablePickerGroups } from './text-variable-picker.js';

const freeze = value => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freeze);return Object.freeze(value);
};
const EMPTY = freeze({ rows: [], collections: [], sources: [], detachable: false });
const SOURCES = freeze([
  { id: 'ALL_LIBRARIES', name: 'All libraries' },
  { id: '', name: '', divider: true },
  { id: 'LOCAL_FILE', name: 'Created in this file' },
]);
const ROUTES = new Set(['node', 'mixed', 'mixed-text']);
const supportedSource = source => source === 'ALL_LIBRARIES' || source === 'LOCAL_FILE';
const valueLabel = value => value === true ? 'True' : value === false ? 'False'
  : value === null || value === undefined ? '' : String(value);

/** Native-only Boolean catalog projection. getVariables/getCollections return
 * the current native resolver's definitions; variableById is its authoritative
 * identity map (including unambiguous published aliases). No definitions escape.
 *
 * `sourceId` is a library-source choice, never a collection id. The retained
 * picker implements All libraries and Created in this file over the same native
 * loaded definition list. Its advertised external presets produce no rows; this
 * catalog does not advertise or fabricate those unsupported sources.
 *
 * Grouping, type/scopes/publishability/soft-delete eligibility and stored scalar
 * labels remain the shared native picker policy. Applying a Boolean alias still
 * resolves the selected node's active modes in the native command owner.
 */
export function createInspectorAppearanceVisibilityCatalog(deps) {
  return Object.freeze({
    read(input, query = '', sourceId = 'ALL_LIBRARIES') {
      // Keep every definition/index read behind the actual section capability.
      if (input?.active !== true || !ROUTES.has(input.route || 'node')
        || input.editable === false || input.visibilityVariableAvailable === false
        || !input.node || typeof input.node !== 'object' || input.node.sourceLocalObjectId) return EMPTY;
      const binding = appearanceVariableBindingForProperty(input.node, 'visibility');
      const source = String(sourceId || 'ALL_LIBRARIES');
      const detachable = !!binding;
      if (!supportedSource(source)) return freeze({ rows: [], collections: [], sources: SOURCES, detachable });
      const variables = deps.getVariables(), collections = deps.getCollections();
      const bound = binding ? deps.variableById.get(binding.aliasId) : null;
      const activeVariableId = String(bound?.id || binding?.aliasId || '');
      const groups = textVariablePickerGroups(variables, collections, {
        bindingTarget: 'visibility', activeVariableId, query: String(query || ''), collectionId: source,
      });
      const rows = [], scalarCollections = [];
      for (const group of groups) {
        const collectionId = String(group.collection.id || ''), collectionName = String(group.collection.name || 'Variables');
        const sourceLibraryName = String(group.collection.sourceLibraryName || '').trim();
        scalarCollections.push({ id: collectionId, name: collectionName });
        for (const folder of group.folders) for (const entry of folder.rows) {
          const id = String(entry.variable.id || '');
          rows.push({ id, name: String(entry.variable.name || id || 'Variable'), leaf: String(entry.leaf),
            collectionId, collectionName, folder: String(folder.name || ''), sourceLibraryName,
            value: valueLabel(entry.value), selected: id === activeVariableId, disabled: entry.unavailable === true });
        }
      }
      return freeze({ rows, collections: scalarCollections, sources: SOURCES, detachable });
    },
  });
}
