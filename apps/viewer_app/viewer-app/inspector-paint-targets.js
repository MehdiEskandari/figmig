import { selectionColorDirectUsages } from './selection-color-edit-utils.js';

const nodeOwners = new Set(['document', 'local']);
const nodeCollections = new Set(['fills', 'strokes', 'effects', 'layoutGrids']);
const collections = new Set([...nodeCollections, 'selectionColors', 'pageBackground', 'drawColor',
  'designPencilStrokes', 'styleVariableDraft']);
const sourceKey = source => JSON.stringify([source.owner, source.id]);
const slotKey = slot => JSON.stringify([slot.owner, slot.id, slot.collection, slot.index]);
const versioned = version => typeof version === 'string' && version.length > 0
  || Number.isSafeInteger(version) && version >= 0;
const sameSource = (left, right) => left?.record === right?.record && left?.version === right?.version;
const sameSlot = (left, right) => left?.exists === right?.exists && Object.is(left?.item, right?.item)
  && left?.version === right?.version;

/** Canonical style ports shared by the native catalog and captured sources.
 * Providers are the actual bootstrap mergeProviderFillStyleCatalogs records,
 * registered in styleNodeByRef, not thumbnails or presentation clones. Their
 * authored version is the definition revision; native contextMenuIdentity adds
 * replacement identity. The current provider catalog has no in-place writer.
 * Any future such writer must advance its authored version before publication.
 * Document styles instead use the existing document record write revision.
 * Preview-only provider records remain inspectable but are not apply permission.
 */
export function createInspectorPaintStyleSources(native) {
  for (const name of ['localStyleNodes', 'readProviderStyles', 'resolveStyleNode', 'readDocumentVersion', 'identity']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint style sources require ${name}`);
  }
  const providerPositions = new WeakMap();
  function currentProviderMember(record) {
    const providers = native.readProviderStyles();
    if (!Array.isArray(providers)) return false;
    // An index is only a search hint. Always read the current array and exact
    // canonical record; neither membership nor versions are cached here.
    const index = providerPositions.get(record);
    if (index !== undefined && providers[index] === record) return true;
    const found = providers.indexOf(record);
    if (found < 0) { providerPositions.delete(record);return false; }
    providerPositions.set(record, found);return true;
  }
  function canonicalStyle(id, membership) {
    if (typeof id !== 'string' || !id) return null;
    const record = native.resolveStyleNode({ nodeId: id });
    if (!record || record.id !== id) return null;
    if (record.catalogOnly === true) {
      if (!(membership ? membership.has(record) : currentProviderMember(record)) || record.styleType !== 'FILL'
        || typeof record.version !== 'string' || !record.version.trim()) return null;
    }
    return record;
  }
  function readStyle(id) { return canonicalStyle(id); }
  function canonicalVersion(id, record, membership) {
    if (canonicalStyle(id, membership) !== record) return null;
    const revision = record.catalogOnly === true ? record.version : native.readDocumentVersion(record.id);
    const identity = native.identity(record);
    if (!versioned(revision) || !versioned(identity) || canonicalStyle(id, membership) !== record) return null;
    return JSON.stringify([record.catalogOnly === true ? 'provider-style' : 'document-style', revision, identity]);
  }
  function readStyleVersion(id, record) { return canonicalVersion(id, record); }
  function readCatalogStyles() {
    const providers = native.readProviderStyles();
    if (!Array.isArray(providers)) return null;
    // Only this synchronous enumeration shares membership. Standalone source
    // reads still observe the current catalog, including in-place replacement.
    const providerRecords = [...providers], membership = new Set(providerRecords);
    providerRecords.forEach((record, index) => {
      if (record && typeof record === 'object') providerPositions.set(record, index);
    });
    const byId = new Map(), versions = new Map();
    for (const list of [...['FILL', 'TEXT', 'EFFECT', 'GRID'].map(kind => native.localStyleNodes(kind)), providerRecords]) {
      if (!Array.isArray(list)) return null;
      for (const record of list) {
        const version = record?.id ? canonicalVersion(record.id, record, membership) : null;
        if (version === null
          || byId.has(record.id) && byId.get(record.id) !== record) return null;
        byId.set(record.id, record);versions.set(record.id, version);
      }
    }
    const sameProviders = () => {
      const current = native.readProviderStyles();
      return Array.isArray(current) && current.length === providerRecords.length
        && providerRecords.every((record, index) => current[index] === record);
    };
    if (!sameProviders()) return null;
    for (const [id, record] of byId) if (canonicalVersion(id, record, membership) !== versions.get(id)) return null;
    if (!sameProviders()) return null;
    return [...byId.values()];
  }
  return Object.freeze({ readStyle, readStyleVersion, readCatalogStyles });
}

/** Native-only resolver/readers for createInspectorPaintCapture. No writes,
 * projection, version synthesis, history or current-selection lookup on read.
 *
 * Native ports:
 * - getState, selectedInspectorSelectionModel, readTarget(owner,id)
 *   (readInspectorPositionTarget), readPage(id), normalizedDrawToolName;
 * - selectionColorEntry(key), selectionColorScopeForEntry,
 *   selectionColorScopeIsCurrent, and pencilToolId;
 * - readStyle(id), readVariable(id), readAuxiliaryVersion(owner,id,record);
 * - dependencies({request,sources,slots,scope,draft},context) returns
 *   {sources:[{owner,id,record?}],guard?}, or null to reject an incomplete scope.
 *   It owns definition/alias/mode/instance dependency policy. Use canonical
 *   resolveStyleNode/variableById identities, not resolver-produced clones.
 *   This explicit port also supplies extra affected records for native style
 *   consumers or reflow. [] is only a proven empty dependency closure.
 * - allowMissingSlot(request,source,context) explicitly permits Libraries at
 *   missing fills/strokes[0]. No other missing document slot is authorized.
 *
 * Wiring constraints from current native bodies:
 * readTarget has a real document counter; most local changes replace records.
 * Page picker writes backgroundColor/backgroundVisible IN PLACE. Draft writes
 * replace paints inside the SAME dialog object. Both need a mutation revision
 * advanced at the native write, before acknowledge/publication. There is no
 * current page/tool/draft revision owner to assume: absent versions fail closed.
 * activeDrawPaint now retains value-equivalent backing storage but can still
 * normalize/materialize it; initialize before capture, then read the backing
 * state.drawToolPaints[tool] directly while the lease is active.
 * Likewise initialize Pencil via its existing owner before capture; never use
 * designPencilToolStateRecord()/synthetic page/effect/guide paints as identity.
 * Native draft index/tab and Draw tool changes retire the captured target;
 * unrelated draft/menu fields do not. Context retirement epochs remain in the
 * capture owner. Definition guard must not reject acknowledged own writes.
 *
 * Existing installInspectorRecordPlan already acknowledges before realtime and
 * Context publication. Page/Draw/Pencil/draft writers publish internally and
 * must split their exact install from publish before they can use that protocol.
 * The resolver deliberately does not claim those old writers are safe ports.
 */
export function createInspectorPaintTargets(native) {
  for (const name of ['getState', 'selectedInspectorSelectionModel', 'readTarget', 'readPage',
    'normalizedDrawToolName', 'selectionColorEntry', 'selectionColorScopeForEntry',
    'selectionColorScopeIsCurrent', 'readStyle', 'readVariable', 'readAuxiliaryVersion',
    'dependencies', 'allowMissingSlot']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint targets require ${name}`);
  }
  if (typeof native.pencilToolId !== 'string' || !native.pencilToolId) throw new TypeError('Paint targets require pencilToolId');

  function readSource(owner, id, context) {
    if (typeof id !== 'string' || !id) return null;
    let record, version;
    if (nodeOwners.has(owner)) {
      const value = native.readTarget(owner, id);
      if (value?.owner !== undefined && value.owner !== owner || value?.id !== undefined && value.id !== id) return null;
      record = value?.record;version = value?.version;
      if (record?.id !== id || record.pageId !== context?.pageId) return null;
    } else {
      const state = native.getState();
      if (owner === 'page') record = id === context?.pageId ? native.readPage(id) : null;
      else if (owner === 'tool') record = id === native.pencilToolId ? state.designPencilStrokePaints
        : ['pen', 'brush', 'pencil'].includes(id) ? state.drawToolPaints?.[id] : null;
      else if (owner === 'draft') record = state.styleVariableCreateDialog?.scope?.key === id ? state.styleVariableCreateDialog : null;
      else if (owner === 'style') record = native.readStyle(id);
      else if (owner === 'variable') record = native.readVariable(id);
      else return null;
      if ((owner === 'page' || owner === 'style' || owner === 'variable') && record?.id !== id) return null;
      if (record && typeof record === 'object') version = native.readAuxiliaryVersion(owner, id, record);
    }
    return record && typeof record === 'object' && versioned(version)
      ? Object.freeze({ owner, id, record, version }) : null;
  }

  function readSlot(source, slot) {
    if (!source || !slot || source.owner !== slot.owner || source.id !== slot.id
      || !Number.isSafeInteger(slot.index) || slot.index < 0) return null;
    const record = source.record;
    let item;
    if (nodeOwners.has(source.owner) && nodeCollections.has(slot.collection)) {
      if (record[slot.collection] != null && !Array.isArray(record[slot.collection])) return null;
      item = record[slot.collection]?.[slot.index];
    }
    else if (source.owner === 'page' && slot.collection === 'pageBackground' && slot.index === 0) item = record.backgroundColor;
    else if (source.owner === 'tool' && slot.collection === 'drawColor' && slot.index === 0 && source.id !== native.pencilToolId) item = record;
    else if (source.owner === 'tool' && slot.collection === 'designPencilStrokes' && source.id === native.pencilToolId
      && Array.isArray(record)) item = record[slot.index];
    else if (source.owner === 'draft' && slot.collection === 'styleVariableDraft' && slot.index === 0) {
      item = record.tab === 'style' ? record.stylePaints?.[record.stylePaintIndex]
        : record.tab === 'variable' ? record.draftPaint : undefined;
    } else return null;
    return Object.freeze({ owner: source.owner, id: source.id, collection: slot.collection, index: slot.index,
      exists: item != null, item: item ?? null, version: source.version });
  }

  function resolveTarget(request, context) {
    if (!request || !collections.has(request.collection) || !Number.isSafeInteger(request.index) || request.index < 0
      || !context?.pageId || !context.available) return null;
    const sources = new Map(), slots = new Map();
    let invalid = false, scope = null, draft = null, selectionStyle, targetGuard = () => true;
    function add(owner, id, expectedRecord) {
      const live = readSource(owner, id, context);
      if (!live || expectedRecord !== undefined && live.record !== expectedRecord) { invalid = true;return null; }
      const key = sourceKey(live), previous = sources.get(key);
      if (previous && !sameSource(previous, live)) { invalid = true;return null; }
      sources.set(key, previous || live);return previous || live;
    }
    function addSlot(source, collection, index) {
      const slot = source && readSlot(source, { owner: source.owner, id: source.id, collection, index });
      if (!slot) { invalid = true;return; }
      // Page background can be unauthored; its canonical page is still the
      // backing owner. Libraries missing-slot permission is explicit and narrow.
      if (!slot.exists && collection !== 'pageBackground'
        && !(index === 0 && ['fills', 'strokes'].includes(collection)
          && native.allowMissingSlot(request, source, context) === true)) { invalid = true;return; }
      const key = slotKey(slot);
      if (slots.has(key)) { invalid = true;return; }
      slots.set(key, slot);
    }
    function addEntries(entries, { exact = true } = {}) {
      if (!Array.isArray(entries) || !entries.length) { invalid = true;return []; }
      const keys = new Set(), result = [];
      for (const entry of entries) {
        const key = sourceKey({ owner: entry?.owner, id: entry?.sourceId });
        if (!nodeOwners.has(entry?.owner) || entry.layerVirtual === true || entry.pageId !== context.pageId || keys.has(key)
          || exact && (!entry.record || typeof entry.record !== 'object')) {
          invalid = true;continue;
        }
        keys.add(key);
        const value = add(entry.owner, entry.sourceId, exact ? entry.record : undefined);
        if (value) result.push(value);
      }
      return result;
    }

    if (request.collection === 'selectionColors') {
      if (request.index !== 0 || typeof request.key !== 'string' || !request.key) return null;
      const entry = native.selectionColorEntry(request.key);
      if (entry?.key !== request.key) return null;
      selectionStyle = !!entry.styleId;
      const usages = selectionColorDirectUsages(entry);
      scope = native.selectionColorScopeForEntry(entry);
      if (!usages.length || !scope || !native.selectionColorScopeIsCurrent(scope)) return null;
      addEntries(scope.selection?.entries);
      const usageKeys = values => values.map(value => slotKey({ owner: value.owner, id: value.nodeId,
        collection: value.collection, index: value.paintIndex })).sort();
      if (!Array.isArray(scope.usages) || JSON.stringify(usageKeys(scope.usages)) !== JSON.stringify(usageKeys(usages))) return null;
      const planned = new Map();
      for (const usage of usages) {
        const source = sources.get(sourceKey({ owner: usage.owner, id: usage.nodeId }));
        if (!source) return null;
        // A Selection Colors style replacement replaces its entire stack.
        const indices = entry.styleId ? (source.record[usage.collection] || []).map((_, index) => index) : [usage.paintIndex];
        if (!indices.length) return null;
        for (const index of indices) planned.set(slotKey({ ...source, collection: usage.collection, index }), { source, collection: usage.collection, index });
      }
      for (const item of planned.values()) addSlot(item.source, item.collection, item.index);
    } else if (request.collection === 'styleVariableDraft') {
      if (request.index !== 0) return null;
      draft = native.getState().styleVariableCreateDialog;scope = draft?.scope;
      if (!scope?.key || !native.selectionColorScopeIsCurrent(scope)) return null;
      // The retained draft scope refreshes expected JSON after own writes but
      // keeps its original entry.record references. Native currentness proves
      // those consumer keys; capture the current records, not the stale copies.
      addEntries(scope.selection?.entries, { exact: false });
      const source = add('draft', scope.key, draft), tab = draft.tab, paintIndex = tab === 'style' ? draft.stylePaintIndex : null;
      if (!['style', 'variable'].includes(tab) || tab === 'style' && (!Number.isSafeInteger(paintIndex) || paintIndex < 0)) return null;
      targetGuard = () => native.getState().styleVariableCreateDialog === draft && draft.scope === scope
        && draft.tab === tab && (tab !== 'style' || draft.stylePaintIndex === paintIndex);
      addSlot(source, request.collection, 0);
    } else if (request.collection === 'pageBackground') {
      if (request.index !== 0) return null;
      addSlot(add('page', context.pageId), request.collection, 0);
    } else if (request.collection === 'drawColor') {
      if (request.index !== 0) return null;
      const tool = native.normalizedDrawToolName();
      targetGuard = () => native.normalizedDrawToolName() === tool;
      addSlot(add('tool', tool), request.collection, 0);
    } else if (request.collection === 'designPencilStrokes') {
      addSlot(add('tool', native.pencilToolId), request.collection, request.index);
    } else {
      const selection = native.selectedInspectorSelectionModel(), targets = addEntries(selection?.entries);
      if (!targets.length || !selection.primary || !targets.some(source => source.owner === selection.primary.owner
        && source.id === selection.primary.sourceId && source.record === selection.primary.record)) return null;
      for (const target of targets) addSlot(target, request.collection, request.index);
      if (request.collection === 'layoutGrids' && [...slots.values()].some(slot => !slot.exists)) return null;
    }
    if (invalid || !slots.size) return null;
    const dependencies = native.dependencies(Object.freeze({ request, sources: Object.freeze([...sources.values()]),
      slots: Object.freeze([...slots.values()]), scope, draft }), context);
    if (!dependencies || !Array.isArray(dependencies.sources)
      || dependencies.guard !== undefined && typeof dependencies.guard !== 'function') return null;
    const dependencyKeys = new Set();
    for (const dependency of dependencies.sources) {
      const key = sourceKey(dependency || {});
      if (dependencyKeys.has(key)) return null;
      dependencyKeys.add(key);add(dependency?.owner, dependency?.id, dependency?.record);
    }
    const guard = () => targetGuard() && (!dependencies.guard || dependencies.guard() === true);
    if (invalid || !guard()) return null;
    // Native dependency readers can reenter: return only a complete, still
    // identical source and backing-slot closure after they finish.
    for (const source of sources.values()) if (!sameSource(source, readSource(source.owner, source.id, context))) return null;
    for (const slot of slots.values()) if (!sameSlot(slot, readSlot(sources.get(sourceKey(slot)), slot))) return null;
    return Object.freeze({ sources: Object.freeze([...sources.values()]), slots: Object.freeze([...slots.values()]), guard,
      ...(request.collection === 'selectionColors' ? { selectionStyle } : {}) });
  }

  return Object.freeze({ resolveTarget, readSource, readSlot });
}
