import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';

const key = value => JSON.stringify([value.owner, value.id]);
const same = (a, b) => a?.record === b?.record && a?.version === b?.version;
/** Native collector -> complete private receipt surface. Definitions and Page
 * are captured before the collector projects variable/style values. Every
 * visited node's ancestry, foreign lineage and child membership remain guarded;
 * missing or unvisited children cannot materialize unnoticed after publication.
 */
export function createSelectionColorsSurfaceReader(native) {
  return function read(context, previous = null, pinned = null) {
    if (!native.contextCurrent(context)) return null;
    const sources = new Map(), foreign = new Map(), children = new Map(), collections = [];
    let invalid = false;
    const catalog = native.readCatalog();
    if (!catalog || ['styles', 'variables', 'collections'].some(name => !Array.isArray(catalog[name]))) return null;
    const membership = JSON.stringify(['styles', 'variables', 'collections'].map(name => catalog[name].map(record => record.id)));
    function add(owner, id) {
      const value = native.readSource(owner, id, context);
      if (!value) {invalid = true;return null;}
      const before = sources.get(key({owner, id}));
      if (before && !same(before, value)) {invalid = true;return null;}
      sources.set(key(value), before || value);return before || value;
    }
    add('page', context.pageId);
    for (const owner of ['style', 'variable']) for (const record of catalog[owner === 'style' ? 'styles' : 'variables']) {
      if (add(owner, record.id)?.record !== record) invalid = true;
    }
    for (const record of catalog.collections) {
      const value = native.readCollection(record.id);
      if (!value || value.record !== record) return null;
      collections.push({id: record.id, ...value});
    }
    const visiting = new Set(), visited = new Set(), hierarchyByPage = new Map();
    function node(owner, id) {
      const identity = key({owner, id});if (visiting.has(identity)) {invalid = true;return;}
      if (visited.has(identity)) return;
      const value = native.readRecord(owner, id);if (!value?.record || value.record.id !== id) {invalid = true;return;}
      if (value.record.pageId === context.pageId) add(owner, id);
      else if (owner === 'document') foreign.set(identity, {owner, id, ...value});else {invalid = true;return;}
      visiting.add(identity);
      const parent = native.parentTarget(owner, value.record, hierarchyByPage);
      if (parent) node(parent.owner, parent.id);
      for (const id of [value.record.sourceNodeId, value.record.originInstanceId, value.record.symbolId].filter(Boolean)) {
        if (id !== value.record.id) node('document', String(id));
      }
      visiting.delete(identity);visited.add(identity);
    }
    const selection = native.readSelection();
    if (!selection?.primary || !selection.entries?.length) return null;
    for (const entry of selection.entries) {
      node(entry.owner, entry.sourceId);
      if (sources.get(key({owner: entry.owner, id: entry.sourceId}))?.record !== entry.record) invalid = true;
    }
    let model = native.readModel(selection, (owner, id, _projection, childIds) => {
      node(owner, id);
      if (owner !== 'document') return;
      const ids = [...childIds], refs = ids.map(id => native.readRecord('document', id));
      children.set(id, {ids, refs});
    });
    hierarchyByPage.clear();
    if (!model || invalid) return null;
    const guard = () => native.contextCurrent(context)
      && JSON.stringify(['styles', 'variables', 'collections'].map(name => native.readCatalog()?.[name]?.map(record => record.id))) === membership
      && collections.every(value => same(value, native.readCollection(value.id)))
      && [...foreign.values()].every(value => same(value, native.readRecord(value.owner, value.id)))
      && [...children].every(([id, value]) => JSON.stringify(native.childIds(id)) === JSON.stringify(value.ids)
        && value.ids.every((childId, index) => sources.has(key({owner: 'document', id: childId}))
          || same(value.refs[index], native.readRecord('document', childId))));
    const primary = selection.primary;
    const selectedSources = selection.entries.map(entry => sources.get(key({owner: entry.owner, id: entry.sourceId})));
    const slots = selectedSources.map(source => native.readSlot(source, {...source, collection: 'fills', index: 0}, context));
    if (selectedSources.some(value => !value) || slots.some(value => !value)) return null;
    const dependencies = createInspectorPaintDependencies({...native, readPage: native.readPageRecord,
      capturePrimary: () => ({owner: primary.owner, id: primary.sourceId})});
    const extra = dependencies.dependencies({request: {collection: 'fills', index: 0}, sources: [...sources.values()], slots,
      targets: selection.entries.map(entry => ({owner: entry.owner, id: entry.sourceId}))}, context);
    if (!extra || !guard()) return null;
    for (const source of extra.sources) if (add(source.owner, source.id)?.record !== source.record) return null;
    if (invalid || [...sources.values()].some(source => !same(source, native.readSource(source.owner, source.id, context))) || !guard()) return null;
    if (pinned && previous) {
      // The accepted inline preview keeps exactly its displayed grouping, row
      // key and summary order until terminal; an equal color must not merge it
      // into another group while the user is typing.
      const replacement = native.refreshEntry(pinned);
      if (!replacement) return null;
      const replace = entries => entries.map(entry => entry.key === pinned.key ? replacement : entry);
      model = {...previous.model, entries: replace(previous.model.entries), summaryEntries: replace(previous.model.summaryEntries)};
    }
    return {model, sources: [...sources.values()], guard: () => guard() && extra.guard()};
  };
}
