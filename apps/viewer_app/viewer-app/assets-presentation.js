import { assetComponentInsertSourceId, assetComponentSearchResults } from './assets-component-search.js';
import { ASSET_LIBRARY_PRESETS } from './assets-data.js';

/** @typedef {import('../src/features/assets/types').AssetItem} AssetItem */
/** @typedef {import('../src/features/assets/types').AssetDetails} AssetDetails */
/** @typedef {import('../src/features/assets/types').ComponentBrowserRow} ComponentBrowserRow */
/** @typedef {import('../src/features/assets/types').AssetsProjection} AssetsProjection */
/** @typedef {import('../src/features/assets/types').AssetsContext} AssetsContext */

const noItems = Object.freeze([]);
const kinds = new Set(['set', 'standalone', 'variant']);
/** @type {AssetsProjection} */
const emptyProjection = Object.freeze({ libraries: noItems, results: noItems, sections: noItems, validSetIds: noItems,
  localCount: 0, variableCount: 0, familyCount: 0, variantCount: 0, totalComponents: 0 });
const sameList = (left, right) => left.length === right.length && left.every((value, index) => value === right[index]);
const stableList = (before, next) => before && sameList(before, next) ? before : Object.freeze(next);
const stringList = values => Object.freeze((values || []).filter(Boolean).map(String));
const equalMetadata = (before, next) => !!before && Object.keys(next).every(key => (
  Array.isArray(next[key]) ? Array.isArray(before[key]) && sameList(before[key], next[key]) : before[key] === next[key]
));
const retain = (cache, id, next) => {
  const before = cache.get(id);
  if (equalMetadata(before, next)) return before;
  const value = Object.freeze(next); cache.set(id, value); return value;
};

/**
 * Detached metadata for the current native registry. Selection is deliberately
 * absent: native selection publication must never redo search, properties or
 * icon projection. `kind` selects the existing generic component/component-set
 * glyph; the old Assets UI has no rendered source thumbnail to transport.
 *
 * getSourceVersion may provide an authoritative revision for in-place source
 * edits (including descendant edits). It is combined with a weak record token
 * so a same-ID replacement is always a new source. Without it, replacement
 * identity is detected but in-place edits require the native catalog revision.
 */
export function createAssetsPresentation({
  getEntries, getInfo, getNode, getVariableCount = () => 0,
  nodeSummary = () => '', variantLabel = () => '', propertyChips = (values, max) => values.slice(0, max),
  getSourceVersion, formatCount = value => Number(value).toLocaleString('en-US'),
}) {
  let sequence = 0, scopeKey = '', lastProjection = emptyProjection;
  const identities = new WeakMap(), items = new Map(), rows = new Map(), detailsCache = new Map(), libraries = new Map();
  function versionForNode(id, node) {
    if (!node || typeof node !== 'object') return '';
    if (!identities.has(node)) identities.set(node, String(++sequence));
    if (!getSourceVersion) return `${id}:${identities.get(node)}`;
    const revision = getSourceVersion(id);
    if (revision === null || revision === undefined || revision === '') return '';
    return `${id}:${identities.get(node)}:${String(revision)}`;
  }
  /** @returns {AssetItem|null} */
  function item(entry) {
    if (!entry || !kinds.has(entry.kind)) return null;
    const id = String(entry.nodeId || entry.id || ''), node = id ? getNode(id) : null;
    if (!node) return null;
    const sourceId = String(assetComponentInsertSourceId(entry) || ''), source = sourceId === id ? node : sourceId ? getNode(sourceId) : null;
    const entryVersion = versionForNode(id, node);
    const sourceVersion = source?.type === 'SYMBOL' ? versionForNode(sourceId, source) : '';
    return retain(items, `${entry.kind}:${id}`, {
      id, kind: entry.kind, name: String(entry.name || node.name || id), pageName: String(entry.pageName || 'Local file'),
      entryVersion, sourceId, sourceVersion, canInsert: !!sourceVersion,
      variantCount: Array.isArray(entry.variantIds) ? entry.variantIds.length : 0, properties: stringList(entry.propNames),
    });
  }
  /** @returns {AssetDetails|null} */
  function details(id) {
    const entry = getInfo(id);
    if (!entry || !['set', 'standalone'].includes(entry.kind)) return null;
    const value = item(entry);
    return value ? retain(detailsCache, value.id, { ...value, description: String(getNode(value.id)?.description || '').trim() }) : null;
  }
  /** @returns {ComponentBrowserRow} */
  function row(value, metadata) {
    return retain(rows, value.id, { ...value, ...metadata });
  }
  /** @param {AssetsContext} context @returns {AssetsProjection} */
  function project(context, query = '', expandedIds = []) {
    // The cheap context owner may be read on every native render. A closed
    // surface must not enumerate the registry, source nodes or variables.
    if (context.mode !== 'assets' && context.mode !== 'components') return emptyProjection;
    if (scopeKey !== context.scopeKey) {
      scopeKey = context.scopeKey; items.clear(); rows.clear(); detailsCache.clear(); libraries.clear(); lastProjection = emptyProjection;
    }
    const entries = getEntries(), expanded = new Set(expandedIds);
    const normalized = String(context.componentQuery || '').trim().toLowerCase();
    const output = { libraries: [], results: [], sections: [], validSetIds: [], localCount: entries.length,
      variableCount: getVariableCount(), familyCount: 0, variantCount: 0, totalComponents: 0 };
    const liveEntries = new Set(), liveRows = new Set();
    for (const entry of entries) {
      if (entry.kind === 'set' || entry.kind === 'standalone') output.totalComponents++;
      if (entry.kind === 'set') output.validSetIds.push(String(entry.id || entry.nodeId));
      liveEntries.add(`${entry.kind}:${String(entry.nodeId || entry.id)}`);
      if (entry.kind === 'set') for (const id of entry.variantIds || []) liveEntries.add(`variant:${id}`);
    }
    if (context.mode === 'assets') {
      if (String(query).trim()) output.results = assetComponentSearchResults(entries, query).map(item).filter(Boolean);
      else output.libraries = ASSET_LIBRARY_PRESETS.map((library, index) => retain(libraries, library.key, {
        key: String(library.key), name: String(library.name), components: library.components, art: library.art,
        // Preserve the native placeholder card mapping, not a remote library.
        nodeId: String(entries[index]?.nodeId || ''),
      }));
    } else {
      for (const [kind, label] of [['set', 'Local components'], ['standalone', 'Standalone components']]) {
        const sectionRows = []; let count = 0;
        for (const entry of entries) {
          if (entry.kind !== kind || normalized && !String(entry.searchText || '').includes(normalized)) continue;
          const family = item(entry); if (!family) continue;
          const isExpanded = kind === 'set' && (!!normalized || expanded.has(entry.id));
          sectionRows.push(row(family, {
            parentSetId: '', expanded: isExpanded,
            summary: kind === 'set' ? `${formatCount(family.variantCount)} variant${family.variantCount === 1 ? '' : 's'} · ${family.pageName}` : String(nodeSummary(getNode(family.id)) || ''),
            chips: Object.freeze(propertyChips(family.properties, 5).map(String)),
          }));
          count++; output.familyCount++; output.variantCount += family.variantCount;
          if (isExpanded) {
            // Native sectionRows appends one joined child block, including an
            // empty block. Preserve its displayed count while rows stay flat.
            count++;
            for (const id of entry.variantIds || []) {
              const node = getNode(id); if (!node) continue;
              const variant = item({ id, nodeId: id, kind: 'variant', name: node.name, variantIds: [], pageName: entry.pageName });
              if (!variant) continue;
              sectionRows.push(row(variant, { parentSetId: family.id, expanded: false,
                summary: String(variantLabel(node) || family.name),
                chips: Object.freeze(propertyChips((node.variantProps || []).map(prop => prop?.value || '').filter(Boolean), 4).map(String)),
              }));
            }
          }
        }
        if (sectionRows.length) {
          sectionRows.forEach(value => liveRows.add(value.id));
          const previous = lastProjection.sections.find(section => section.label === label);
          const stableRows = stableList(previous?.rows, sectionRows);
          output.sections.push(previous && previous.count === count && previous.rows === stableRows ? previous : Object.freeze({ label, count, rows: stableRows }));
        }
      }
    }
    // Retain detached values only for live registry members/current rows. The
    // WeakMap version tokens never keep retired native records alive.
    for (const key of items.keys()) if (!liveEntries.has(key)) items.delete(key);
    for (const id of rows.keys()) if (!liveRows.has(id)) rows.delete(id);
    for (const id of detailsCache.keys()) if (!liveEntries.has(`set:${id}`) && !liveEntries.has(`standalone:${id}`)) detailsCache.delete(id);
    for (const key of ['libraries', 'results', 'sections', 'validSetIds']) output[key] = stableList(lastProjection[key], output[key]);
    const result = equalMetadata(lastProjection, output) ? lastProjection : Object.freeze(output);
    lastProjection = result; return result;
  }
  return Object.freeze({ project, details,
    sourceVersion(id) { const node = getNode(id); return node?.type === 'SYMBOL' ? versionForNode(id, node) : ''; },
    hasEntry(id) { const entry = getInfo(id); return !!entry && kinds.has(entry.kind) && !!getNode(id); },
  });
}
