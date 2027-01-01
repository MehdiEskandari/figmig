import { createVariableIdentityMap, createVariableCollectionIdentityMap, createVariableResolver, VariableHelpers } from '../data/variable-resolver.js';
import { createCapturedPaintVariableModes } from './captured-paint-variable-modes.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { variableAliasIdFromBindingValue } from '../data/variable-binding-records.js';
import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { createLayoutGuideColorPolicy } from './layout-guide-color-policy.js';

const keyOf = value => JSON.stringify([value?.owner, value?.id]);
const nodeOwners = new Set(['document', 'local']);
const versioned = value => typeof value === 'string' && value.length > 0 || Number.isSafeInteger(value) && value >= 0;
const same = (a, b) => a?.record === b?.record && a?.version === b?.version;
const contextKey = value => JSON.stringify(['scopeKey', 'documentId', 'actorKey', 'pageId', 'selectionKey', 'routeKey',
  'generation', 'permissionEpoch', 'editorEpoch'].map(key => value?.[key]));
const requestKey = value => JSON.stringify([value?.collection, value?.index, value?.key]);
const memberKey = catalog => JSON.stringify(['styles', 'variables', 'collections'].map(key => (catalog?.[key] || []).map(item => item?.id)));
const styles = { fills: 'fillStyleRef', strokes: 'strokeStyleRef', effects: 'effectStyleRef', layoutGrids: 'gridStyleRef' };
const strokeWeightProperties = ['strokeWeight', 'strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'];
const strokeWeightBinding = value => /^(?:BORDER_WEIGHT|STROKE_WEIGHT|BORDER_(?:TOP|RIGHT|BOTTOM|LEFT)_WEIGHT)$/.test(String(value?.field || '').toUpperCase());

/** Native capture dependency/projection seam.
 *
 * readSource is inspector-paint-targets.readSource. readRecord(owner,id) reads
 * canonical document/local refs with readInspectorPositionTarget versions and
 * DOES NOT discard cross-page component source records. readPage/readCollection
 * return canonical {record,version}; readCollection uses the native definition
 * revision, advanced at replaceVariableDefinitionState, never on paint edits.
 * readCatalog returns canonical {styles,variables,collections}; every listed
 * variable/style is captured because the current picker projects all Libraries
 * rows even on its Custom tab. Newly added/removed members retire this lease.
 * No provider fetch occurs here. Missing/unloaded definitions fail closed.
 *
 * capturePrimary(input,context) runs ONCE at open and returns {owner,id}|null.
 * Optional input.targets is the exact original selected node subset when
 * input.sources also contains a captured geometry closure. Every source still
 * retains its canonical guard and ancestry; only validated target members are
 * projected/transferred as selected consumers. The default remains all node
 * sources. Unknown, duplicate and non-node target descriptors reject capture.
 * It pins selectedInspectorSelectionModel().primary for ordinary/mixed and aux
 * contrast; Selection Colors uses its captured scope.usages[0]. parentTarget
 * uses currentPageMixedHierarchy().entry(sceneNodeKey(owner,id)).parentKey (or
 * the canonical foreign-page document parent), resolving same-ID owner clashes.
 * resolveStyleNode is the native canonical style-ref resolver. Clone/project
 * ports are cloneNodeRecord/inspectorNodeForLocalObject; no backing synthetic
 * item is substituted for a source identity.
 *
 * dependencies returns {sources,guard}. Same-page ancestors are capture sources;
 * foreign component/page lineages and variable collections are immutable guarded
 * refs+versions because capture has no collection/cross-page document owner.
 * Ordinary own source writes are acknowledged by capture, not rejected by an old
 * record closure here. Definition/collection replacement requires reopening;
 * creating definitions is not falsely made an existing-record transaction.
 *
 * projectInput(snapshot,target,{isCurrent,selectionStyle?}) returns PRIVATE
 * {input,resources}. input feeds createPaintEditorPresentation.read; resources
 * supplies captured node/page/style/variable/collection maps, a fresh resolver,
 * active modes, and the captured contrast node. Bind the presentation's native
 * helpers to these resources, NOT live selectedNode/catalog lookups. Page swatch,
 * asset/provider resource observations remain explicit separate adapter inputs;
 * this seam does not claim to capture renderer-expanded page swatch pixels.
 * Optional contrast is createInspectorPaintContrast's native policy. With that
 * port, ordinary picker resources also provide contrastContext (primary) and
 * contrastForSlot(slot) (per captured slot). Both use this same detached,
 * owner-qualified, mode-resolved lineage; section-only reads skip that work.
 *
 * transfer(snapshot,{isCurrent}) is a NATIVE-ONLY handoff to a separately owned
 * definition lease. It validates the same current snapshot without cloning or
 * recapturing selection, then exposes shallow-frozen descriptors with original
 * record/version refs. parents is a detached owner-qualified Map. The receiver
 * must retain and guard every source, dependency and catalog member itself;
 * this is not an alias to this owner's active guard or a write permission.
 */
export function createInspectorPaintDependencies(native) {
  for (const name of ['readSource', 'readSlot', 'readRecord', 'readPage', 'readCollection', 'readCatalog', 'capturePrimary',
    'parentTarget', 'resolveStyleNode', 'cloneRecord', 'projectLocal', 'rgbaParts', 'rgbaFromParts', 'clamp',
    'pageBackgroundSyntheticPaint', 'effectTypeValue', 'effectDefaultColorForType', 'normalizeLayoutGuide',
    'selectionColorStyleReplacementPaint', 'gradientStopsForPaint']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint dependencies require ${name}`);
  }
  if (native.contrast != null && (typeof native.contrast.read !== 'function' || typeof native.paintDisplayColor !== 'function')) {
    throw new TypeError('Paint contrast resources require a contrast reader and native paintDisplayColor');
  }
  let active = null;
  function dependencies(input, context) {
    active = null;
    if (!input?.request || !Array.isArray(input.sources) || !Array.isArray(input.slots) || !context?.pageId) return null;
    const all = new Map(), guards = [], parents = new Map(), visiting = new Set(), visited = new Set();
    let invalid = false;
    const catalog = native.readCatalog();
    if (!catalog || ['variables', 'collections', 'styles'].some(key => !Array.isArray(catalog[key]))) return null;
    const membership = memberKey(catalog);
    function add(owner, id, expected) {
      const read = native.readSource(owner, id, context);
      if (!read || read.record?.id !== id && nodeOwners.has(owner) || !versioned(read.version)
        || expected && read.record !== expected || read.owner !== undefined && read.owner !== owner || read.id !== undefined && read.id !== id) {
        invalid = true;return null;
      }
      const value = { ...read, owner, id }, key = keyOf(value), before = all.get(key);
      if (before && !same(before, value)) { invalid = true;return null; }
      all.set(key, before || value);return before || value;
    }
    function guarded(kind, id, read) {
      if (!read?.record || read.record.id !== id || !versioned(read.version)) { invalid = true;return null; }
      if (!guards.some(item => item.kind === kind && item.id === id)) guards.push({ kind, id, ...read });
      return read.record;
    }
    function page(id) {
      return id === context.pageId ? add('page', id)?.record : guarded('page', id, native.readPage(id));
    }
    const hierarchyByPage = new Map();
    function visit(owner, id) {
      const key = keyOf({ owner, id });
      if (visiting.has(key)) { invalid = true;return; }
      if (visited.has(key)) return;
      const read = native.readRecord(owner, id);
      if (!nodeOwners.has(owner) || read?.record?.id !== id || !read.record.pageId || !versioned(read.version)) { invalid = true;return; }
      const record = read.record;
      if (record.pageId === context.pageId) add(owner, id, record);
      else if (owner === 'document') guarded('document', id, read);else { invalid = true;return; }
      visiting.add(key);page(record.pageId);
      const parent = native.parentTarget(owner, record, hierarchyByPage);
      if (record.parentId && record.parentId !== record.pageId && (!parent || !nodeOwners.has(parent.owner) || parent.id !== record.parentId)) invalid = true;
      if (parent) { parents.set(key, { owner: parent.owner, id: parent.id });visit(parent.owner, parent.id); }
      for (const ref of [record.sourceNodeId, record.originInstanceId, record.symbolId].filter(Boolean)) if (ref !== id) visit('document', String(ref));
      for (const field of Object.values(styles)) if (record[field]) {
        const style = native.resolveStyleNode(record[field]);
        if (!style?.id) invalid = true;else add('style', style.id, style);
      }
      visiting.delete(key);visited.add(key);
    }
    for (const value of input.sources) if (!add(value.owner, value.id, value.record)) return null;
    const nodeSources = input.sources.filter(value => nodeOwners.has(value.owner));
    const originalTargets = Object.hasOwn(input, 'targets') ? input.targets : nodeSources.map(({ owner, id }) => ({ owner, id }));
    if (!Array.isArray(originalTargets) || Object.hasOwn(input, 'targets') && !originalTargets.length
      || originalTargets.some(value => !nodeOwners.has(value?.owner) || typeof value.id !== 'string' || !value.id
        || !all.has(keyOf(value)))) return null;
    const targetKeys = new Set(originalTargets.map(keyOf));
    if (targetKeys.size !== originalTargets.length) return null;
    if (Object.hasOwn(input, 'targets') && input.slots.some(slot => !targetKeys.has(keyOf(slot)))) return null;
    let primary;
    if (input.request.collection === 'selectionColors') {
      const usage = input.scope?.usages?.[0];primary = usage ? { owner: usage.owner, id: usage.nodeId } : null;
      if (!primary || !input.slots.some(slot => keyOf(slot) === keyOf(primary))) return null;
    } else primary = native.capturePrimary(input, context);
    if (primary && (!nodeOwners.has(primary.owner) || typeof primary.id !== 'string' || !primary.id)) return null;
    if (Object.hasOwn(input, 'targets') && (!primary || !targetKeys.has(keyOf(primary)))) return null;
    for (const value of nodeSources) visit(value.owner, value.id);
    if (primary) visit(primary.owner, primary.id);
    hierarchyByPage.clear();
    page(context.pageId);
    for (const item of catalog.styles) if (!item?.id || !add('style', item.id, item)) invalid = true;
    for (const item of catalog.variables) if (!item?.id || !add('variable', item.id, item)) invalid = true;
    for (const item of catalog.collections) if (!item?.id || !guarded('collection', item.id, native.readCollection(item.id))) invalid = true;
    const variableById = createVariableIdentityMap(catalog.variables);
    const seenVariables = new Set();
    function binding(id, chain = new Set()) {
      if (!id) return;
      const variable = variableById.get(id);
      if (!variable || chain.has(variable.id)) { invalid = true;return; }
      if (seenVariables.has(variable.id)) return;
      const next = new Set(chain).add(variable.id);
      const values = Array.isArray(variable.values) ? variable.values.map(entry => entry.value) : Object.values(variable.valuesByMode || {});
      for (const value of values) if (VariableHelpers.isAlias(value)) binding(String(VariableHelpers.getAliasId(value) || ''), next);
      seenVariables.add(variable.id);
    }
    for (const slot of input.slots) {
      if (slot.exists) binding(paintColorVariableId(slot.item));
    }
    if (input.request.collection === 'strokes') for (const source of nodeSources) {
      for (const value of source.record.variableBindings || []) if (strokeWeightBinding(value)) binding(variableAliasIdFromBindingValue(value.value));
    }
    if (input.draft?.aliasVariableId) binding(String(input.draft.aliasVariableId));
    const captured = { context: contextKey(context), request: requestKey(input.request), primary,
      targets: originalTargets.map(({ owner, id }) => Object.freeze({ owner, id })), parents, guards, membership, catalogIds: Object.fromEntries(['styles', 'variables', 'collections']
        .map(key => [key, catalog[key].map(item => item.id)])), sourceKeys: new Set(all.keys()) };
    const guard = () => active === captured && memberKey(native.readCatalog()) === membership && guards.every(value => same(value,
      value.kind === 'collection' ? native.readCollection(value.id) : value.kind === 'page' ? native.readPage(value.id) : native.readRecord('document', value.id)));
    if (invalid) return null;
    for (const value of all.values()) if (!same(value, native.readSource(value.owner, value.id, context))) return null;
    active = captured;
    if (!guard()) { active = null;return null; }
    captured.guard = guard;
    const existing = new Set(input.sources.map(keyOf));
    return Object.freeze({ sources: Object.freeze([...all.values()].filter(value => !existing.has(keyOf(value)))
      .map(({ owner, id, record }) => Object.freeze({ owner, id, record }))), guard });
  }

  function inspectSnapshot(snapshot, isCurrent) {
    const captured = active;
    if (!captured || typeof isCurrent !== 'function' || isCurrent() !== true || !captured.guard()
      || contextKey(snapshot?.context) !== captured.context || requestKey(snapshot?.request) !== captured.request
      || !Array.isArray(snapshot.sources) || !Array.isArray(snapshot.slots)) return null;
    const values = new Map(snapshot.sources.map(value => [keyOf(value), value]));
    if (values.size !== snapshot.sources.length || values.size !== captured.sourceKeys.size
      || [...captured.sourceKeys].some(key => !values.has(key))) return null;
    const current = () => isCurrent() === true && captured.guard() && snapshot.sources.every(value => same(value,
      native.readSource(value.owner, value.id, snapshot.context))) && snapshot.slots.every(slot => {
      const value = native.readSlot(values.get(keyOf(slot)), slot, snapshot.context);
      return value?.exists === slot.exists && value?.item === slot.item && value?.version === slot.version;
    }) && isCurrent() === true;
    if (!current()) return null;
    return { captured, values, current };
  }

  function transfer(snapshot, { isCurrent } = {}) {
    const inspected = inspectSnapshot(snapshot, isCurrent);
    if (!inspected) return null;
    const { captured, values, current } = inspected;
    const descriptor = value => Object.freeze({ owner: value.owner, id: value.id,
      record: value.record, version: value.version });
    const dependencies = Object.freeze(captured.guards.map(value => Object.freeze({
      kind: value.kind, id: value.id, record: value.record, version: value.version,
    })));
    const catalog = Object.freeze({
      styles: Object.freeze(captured.catalogIds.styles.map(id => descriptor(values.get(keyOf({ owner: 'style', id }))))),
      variables: Object.freeze(captured.catalogIds.variables.map(id => descriptor(values.get(keyOf({ owner: 'variable', id }))))),
      collections: Object.freeze(captured.catalogIds.collections.map(id => dependencies.find(value => value.kind === 'collection' && value.id === id))),
    });
    const copyTarget = value => Object.freeze({ owner: value.owner, id: value.id });
    const result = Object.freeze({
      targets: Object.freeze(captured.targets.map(copyTarget)),
      primary: captured.primary ? copyTarget(captured.primary) : null,
      parents: new Map([...captured.parents].map(([key, value]) => [key, copyTarget(value)])),
      dependencies, catalog,
    });
    return current() ? result : null;
  }

  function projectInput(snapshot, target, { isCurrent, selectionStyle, sectionOnly = false } = {}) {
    if (target?.collection !== snapshot?.request?.collection || target?.index !== snapshot?.request?.index) return null;
    const inspected = inspectSnapshot(snapshot, isCurrent);
    if (!inspected) return null;
    const { captured, values, current } = inspected;
    const records = new Map([...values].map(([key, value]) => [key, native.cloneRecord(value.owner, value.record)]));
    const documentById = new Map(), localById = new Map(), pageById = new Map(), styleById = new Map();
    for (const value of snapshot.sources) {
      const map = { document: documentById, local: localById, page: pageById, style: styleById }[value.owner];
      if (map) map.set(value.id, records.get(keyOf(value)));
    }
    for (const value of captured.guards) if (value.kind !== 'collection') {
      const record = native.cloneRecord(value.kind, value.record);
      (value.kind === 'page' ? pageById : documentById).set(value.id, record);
      if (value.kind === 'document') records.set(keyOf({ owner: 'document', id: value.id }), record);
    }
    // Libraries and provider details read this captured catalog, never the live
    // global provider array. Include preview-only rows for read-only inspection;
    // the definition planner independently requires ready application status.
    const styleRecords = captured.catalogIds.styles.map(id => styleById.get(id));
    const localStyleRecords = styleRecords.filter(record => record.catalogOnly !== true);
    const providerFillStyles = styleRecords.filter(record => record.catalogOnly === true);
    const providerFillStyleById = new Map(providerFillStyles.map(record => [record.id, record]));
    const variableRecords = captured.catalogIds.variables.map(id => records.get(keyOf({ owner: 'variable', id })));
    const collectionRecords = captured.guards.filter(value => value.kind === 'collection').map(value => native.cloneRecord('collection', value.record));
    const variableById = createVariableIdentityMap(variableRecords), variableCollectionById = createVariableCollectionIdentityMap(collectionRecords);
    const variableResolver = createVariableResolver({ variables: variableRecords, variableCollections: collectionRecords });
    const projectedSources = new Map();
    const resolveModes = createCapturedPaintVariableModes({ sources: records, parents: captured.parents, pageById });
    function project(owner, id) {
      const key = keyOf({ owner, id });
      if (projectedSources.has(key)) return projectedSources.get(key);
      const raw = records.get(keyOf({ owner, id }));if (!raw) return null;
      let node = owner === 'local' ? native.projectLocal(raw) : raw;
      if (!node || owner === 'local' && node.sourceLocalObjectId !== id) return null;
      // Local projection omits mode metadata, while the canonical local record
      // owns it. It is private resolution input, never a UI document replica.
      if (owner === 'local' && raw.variableModeBySet) node = { ...node, variableModeBySet: raw.variableModeBySet };
      const modes = resolveModes({ owner, id }, node);
      if (!modes) return null;
      const resolved = { ...node };
      if (snapshot.request.collection === 'strokes') {
        // The same native scalar resolver consumes only captured definitions and
        // owner-qualified inherited modes. Preserve the authored binding carriers
        // and every unrelated field; this is private presentation, never a write.
        const bindings = (node.variableBindings || []).filter(strokeWeightBinding);
        const weights = resolveVariableBoundNode({ variableBindings: bindings }, modes,
          { resolveAlias: (id, activeModes) => variableResolver.resolveValue(id, activeModes) });
        for (const property of strokeWeightProperties) if (Object.hasOwn(weights, property)) resolved[property] = weights[property];
      }
      for (const collection of ['fills', 'strokes']) if (Array.isArray(node[collection])) resolved[collection] = node[collection].map(paint => {
        const binding = paintColorVariableId(paint), color = binding ? variableResolver.resolveColor(binding, modes) : null;
        return color && color !== paint.color ? { ...paint, color } : paint;
      });
      if (snapshot.request.collection === 'layoutGrids' && Array.isArray(node.layoutGrids)) {
        const guides = createLayoutGuideColorPolicy(native);
        resolved.layoutGrids = node.layoutGrids.map(guide => {
          const binding = paintColorVariableId(guide), color = binding && variableResolver.resolveColor(binding, modes);
          return color ? guides.project(guide, color) : guide;
        });
      }
      const value = { node: resolved, modes };
      projectedSources.set(key, value);
      return value;
    }
    const primary = captured.primary ? project(captured.primary.owner, captured.primary.id) : null;
    if (captured.primary && !primary) return null;
    const toolModes = snapshot.request.collection === 'designPencilStrokes'
      ? resolveActiveVariableModes({ pageId: snapshot.context.pageId }, { nodeById: new Map(), pageById }) : null;
    // Native mutation plans use each captured consumer's modes, never the
    // primary selection's modes or a re-read of the current mixed hierarchy.
    const modesForSource = source => {
      if (!current() || !captured.targets.some(target => keyOf(target) === keyOf(source))) return null;
      const modes = project(source.owner, source.id)?.modes;
      return modes && current() ? new Map(modes) : null;
    };
    const collection = snapshot.request.collection, index = snapshot.request.index;
    let node = primary?.node || { pageId: snapshot.context.pageId }, item, variantOverride, allowMissingPaint = false;
    if (['fills', 'strokes', 'effects', 'layoutGrids'].includes(collection)) {
      if (!primary || !snapshot.slots.some(slot => keyOf(slot) === keyOf(captured.primary))) return null;
      if (captured.targets.length > 1) {
        const entries = captured.targets.map(value => ({ owner: value.owner, sourceId: value.id, inspectorNode: project(value.owner, value.id)?.node }));
        node = buildMixedInspectorSelectionAggregate(entries);if (!node) return null;
      }
      item = node[collection]?.[index];
      if (!item && target.entrance === 'apply-style' && index === 0 && ['fills', 'strokes'].includes(collection)
        && snapshot.slots.every(slot => slot.exists === false) && typeof native.missingPaint === 'function') {
        item = native.missingPaint(snapshot);allowMissingPaint = !!item;
      }
      if (collection === 'effects' && item) {
        const rgba = native.rgbaParts(item.color || native.effectDefaultColorForType(native.effectTypeValue(item)));
        item = { ...item, type: 'SOLID', color: native.rgbaFromParts({ ...rgba, a: 1 }), opacity: native.clamp(rgba.a ?? 1, 0, 1) };
      } else if (collection === 'layoutGrids' && item) item = native.normalizeLayoutGuide(item);
    } else if (collection === 'selectionColors') {
      if (typeof selectionStyle !== 'boolean' || !primary) return null;
      const slot = snapshot.slots.find(value => keyOf(value) === keyOf(captured.primary));if (!slot) return null;
      const styleReplacement = selectionStyle && node[slot.collection === 'strokes' ? 'strokeStyleRef' : 'fillStyleRef'];
      item = styleReplacement ? native.selectionColorStyleReplacementPaint() : node[slot.collection]?.[selectionStyle ? 0 : slot.index];
      if (!styleReplacement && item && String(item.type || 'SOLID').toUpperCase() === 'SOLID') {
        const rgba = native.rgbaParts(item.color);item = { ...item, color: native.rgbaFromParts({ ...rgba, a: 1 }), opacity: rgba.a * (item.opacity ?? 1) };
      }
      node = { ...node, selectionColors: item ? [item] : [], __selectionColorStyleRef: node[slot.collection === 'strokes' ? 'strokeStyleRef' : 'fillStyleRef'] };
    } else {
      const slot = snapshot.slots[0], backing = slot && records.get(keyOf(slot));
      if (!backing || snapshot.slots.length !== 1) return null;
      if (collection === 'pageBackground') item = native.pageBackgroundSyntheticPaint(backing);
      else if (collection === 'drawColor') {
        item = backing;variantOverride = { name: 'drawColor', popoverClassName: 'design-color-picker-popover--draw-color',
          customTabLabel: 'Solid', librariesTabLabel: 'Gradient', showLibrariesTab: true, showCreateStyleAction: false,
          showPaintTypeControls: false, showBlendControls: false, showContrastControls: false, allowColorModelMenu: true,
          allowNonSolidPaintTypes: false, customHeight: 444 };
      } else if (collection === 'designPencilStrokes') {
        item = backing[index];
        const variableId = paintColorVariableId(item), color = variableId && variableResolver.resolveColor(variableId, toolModes);
        if (color) item = { ...item, color };
        // This is a detached presentation only. The captured source remains
        // the native tool array, while Libraries consumes real Stroke scopes.
        node = { ...node, type: 'VECTOR', __pencilToolPanel: true, strokes: backing };
      }
      else if (collection === 'styleVariableDraft') item = backing.tab === 'style' ? backing.stylePaints?.[backing.stylePaintIndex] : backing.draftPaint;
      else return null;
      const list = [];list[index] = item;node = { ...node, [collection]: list };
    }
    if (!current()) return null;
    // A Fill section owns the complete stack, including an authored empty
    // stack. Its sentinel slot is never permission to edit a missing paint.
    if (sectionOnly === true && ['fills', 'strokes'].includes(collection)) {
      return { input: { active: true, node, editable: snapshot.context.editable === true },
        resources: { documentById, localById, pageById, styleById, variableById, variableCollectionById, variableResolver,
          contrastNode: primary?.node || null, activeModes: primary?.modes || new Map(), modesForSource, variableRecords, collectionRecords,
          localStyleRecords, providerFillStyles, providerFillStyleById } };
    }
    if (!item) return null;
    const contrastContexts = new Map();
    if (native.contrast && captured.primary) {
      for (const descriptor of captured.targets) {
        const context = native.contrast.read({ target: descriptor, parents: captured.parents,
          projectSource: project, pageById }, { isCurrent: current });
        if (!context || !current()) return null;
        contrastContexts.set(keyOf(descriptor), context);
      }
    }
    let contrastContext = captured.primary ? contrastContexts.get(keyOf(captured.primary)) || null : null;
    if (collection === 'designPencilStrokes' && native.contrast?.readTool) {
      const slot = snapshot.slots[0], source = snapshot.sources.find(value => keyOf(value) === keyOf(slot));
      contrastContext = native.contrast.readTool({ source, pageId: snapshot.context.pageId, pageById }, { isCurrent: current });
      if (!contrastContext || !current()) return null;
    }
    const contrastForSlot = slot => {
      if (!current() || !snapshot.slots.some(value => keyOf(value) === keyOf(slot)
        && value.collection === slot?.collection && value.index === slot?.index)) return null;
      const context = contrastContexts.get(keyOf(slot));
      const paint = context && project(slot.owner, slot.id)?.node?.[slot.collection]?.[slot.index];
      if (!context || !paint) return null;
      const displayColor = native.paintDisplayColor(paint, 'rgba(255,255,255,1)');
      return current() && typeof displayColor === 'string' ? Object.freeze({ context, displayColor }) : null;
    };
    let editor = { collection, index }, extra = {};
    if (collection === 'designPencilStrokes') {
      editor = { collection: 'strokes', index };
      extra = { dataCollection: collection, dataIndex: index };
    }
    if (target.gradientStopIndex !== undefined) {
      if (!Number.isSafeInteger(target.gradientStopIndex) || target.gradientStopIndex < 0 || !String(item.type || '').startsWith('GRADIENT')) return null;
      const stop = native.gradientStopsForPaint(item)[target.gradientStopIndex];if (!stop) return null;
      const rgba = native.rgbaParts(stop.color);item = { type: 'SOLID', color: native.rgbaFromParts({ ...rgba, a: 1 }), opacity: rgba.a, visible: true };
      node = { ...node, gradientStopColor: [item] };editor = { collection: 'gradientStopColor', index: 0 };
      variantOverride = { name: 'gradientStop', showLibrariesTab: false, showCreateStyleAction: false, showPaintTypeControls: false,
        showBlendControls: false, showContrastControls: false, allowColorModelMenu: true, allowNonSolidPaintTypes: false };
      extra = { dataCollection: collection, dataIndex: index, gradientStopIndex: target.gradientStopIndex };
    }
    const selectionColorConsumers = collection === 'selectionColors' ? captured.targets.map(target => {
      const projected = project(target.owner, target.id);if (!projected) return null;
      return Object.freeze({ owner: target.owner, id: target.id, type: String(projected.node.type || '').toUpperCase(),
        modes: new Map(projected.modes), collections: Object.freeze([...new Set(snapshot.slots.filter(slot => keyOf(slot) === keyOf(target))
          .map(slot => slot.collection))]) });
    }) : null;
    if (selectionColorConsumers?.some(consumer => !consumer) || !current()) return null;
    return { input: { active: true, node, editor, editable: snapshot.context.editable === true, itemOverride: item,
      allowMissingPaint, ...(variantOverride ? { variantOverride } : {}), ...extra },
    resources: { documentById, localById, pageById, styleById, variableById, variableCollectionById, variableResolver,
      contrastNode: primary?.node || (collection === 'designPencilStrokes' ? node : null), activeModes: primary?.modes || toolModes || new Map(), modesForSource,
      contrastContext, contrastForSlot,
      variableRecords, collectionRecords, localStyleRecords, providerFillStyles, providerFillStyleById,
      ...(collection === 'selectionColors' ? { selectionStyle, selectionColorConsumers: Object.freeze(selectionColorConsumers),
        selectionColorSlots: Object.freeze(snapshot.slots.map(({ owner, id, collection, index, exists }) =>
          Object.freeze({ owner, id, collection, index, exists }))) } : {}) } };
  }
  return Object.freeze({ dependencies, projectInput, transfer });
}
