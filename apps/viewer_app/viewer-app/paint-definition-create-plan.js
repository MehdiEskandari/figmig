import { createVariableCollectionDefinition, createVariableDefinition } from '../data/variable-lifecycle.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { applySelectionColorPaintMutation } from './selection-color-edit-utils.js';
import { colorStylePaintsAfterAction } from './color-style-editor.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';
import { isPaintDefinitionConsumer, isPencilPaintDefinitionConsumer, paintDefinitionCollectionAllowed, pencilPaintCollection } from './paint-definition-consumer-policy.js';
import { createLayoutGuideColorPolicy } from './layout-guide-color-policy.js';
import { documentRecordsEquivalent } from '../core/document-records.js';

const copy = value => JSON.parse(JSON.stringify(value));
const key = value => JSON.stringify([value.owner, value.id]);

/** Private creation planning. The entrance captures concrete consumers, NOT
 * selected roots: {sources, targets:[{owner,id,usages:[{collection,index}]}],
 * primary:{owner,id,collection,index}, context}. Sources include every native
 * catalog/ancestor dependency. No record or paint returned here is a UI DTO.
 *
 * native.variableState and native.activeModes read the captured dependency
 * closure; native.createStyle is the existing createLocalStyleNode policy.
 * The native installer must separately preflight new IDs and the entire
 * definition successor before starting history. This planner writes nothing.
 */
export function createPaintDefinitionCreatePlan(native) {
  const required = ['readSource', 'canEdit', 'projectSource', 'readPaintCollection',
    'localObjectFromInspectorPaintDraft', 'variableState', 'collectionWritable',
    'activeModes', 'createStyle', 'paintStylePatch', 'defaultPaintForType',
    'parseColor', 'nextCollectionId', 'nextModeId', 'nextVariableId', 'nextCollectionName'];
  for (const name of required) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint definition plan requires ${name}`);
  }

  function current(snapshot, isCurrent) {
    if (!isCurrent()) return false;
    for (const source of snapshot.sources) {
      const live = native.readSource(source.owner, source.id, snapshot.context);
      if (live?.record !== source.record || live.version !== source.version) return false;
    }
    return isCurrent();
  }

  function consumers(snapshot, isCurrent, requireSlots = false) {
    if (!snapshot || !Array.isArray(snapshot.sources) || !Array.isArray(snapshot.targets)
      || !snapshot.targets.length || !current(snapshot, isCurrent)) return null;
    const sources = new Map(snapshot.sources.map(source => [key(source), source]));
    if (sources.size !== snapshot.sources.length) return null;
    const seen = new Set(), result = [];
    for (const target of snapshot.targets) {
      const identity = key(target), source = sources.get(identity);
      if (!isPaintDefinitionConsumer(source, native.pencilToolId) || !target.id || seen.has(identity)
        || !source || !native.canEdit(source, snapshot) || !Array.isArray(target.usages)
        || !target.usages.length) return null;
      seen.add(identity);
      const node = native.projectSource(source, snapshot);
      if (!node) return null;
      const usageKeys = new Set();
      for (const usage of target.usages) {
        const usageKey = JSON.stringify([usage.collection, usage.index]);
        if (!paintDefinitionCollectionAllowed(source, usage.collection, native.pencilToolId) || !Number.isInteger(usage.index)
          || usage.index < 0 || usage.virtual === true || usageKeys.has(usageKey)
          || (requireSlots && !native.readPaintCollection(node, usage.collection)[usage.index])) return null;
        usageKeys.add(usageKey);
      }
      result.push({ target, source, node });
    }
    const primary = snapshot.primary;
    if (!primary || !result.some(({ target }) => key(target) === key(primary)
      && target.usages.some(usage => usage.collection === primary.collection && usage.index === primary.index))) return null;
    return current(snapshot, isCurrent) ? result : null;
  }

  function records(snapshot, entries, mutate, definition, label, isCurrent) {
    const documentRecords = new Map(), localRecords = new Map(), toolRecords = new Map();
    for (const entry of entries) {
      const draft = mutate(entry);
      if (!draft || !current(snapshot, isCurrent)) return null;
      if (isPencilPaintDefinitionConsumer(entry.source, native.pencilToolId)) {
        const paints = draft[pencilPaintCollection];
        if (!Array.isArray(paints) || !paints.length || paints.some(paint => !paint || typeof paint !== 'object' || Array.isArray(paint))) return null;
        toolRecords.set(entry.target.id, copy(paints));continue;
      }
      const collections = new Set(entry.target.usages.map(usage => usage.collection));
      const owned = collections.has('layoutGrids') ? [...collections].flatMap(collection => collection === 'layoutGrids'
        ? ['layoutGrids', 'gridStyleRef', 'gridStyleName'] : collection === 'strokes'
          ? ['strokes', 'strokeStyleRef', 'strokeStyleName'] : ['fills', 'fillStyleRef', 'fillStyleName']) : undefined;
      const next = entry.target.owner === 'local'
        ? native.localObjectFromInspectorPaintDraft(entry.source.record, draft, entry.node, owned)
        : draft;
      if (!next || next.id !== entry.source.record.id) return null;
      (entry.target.owner === 'local' ? localRecords : documentRecords).set(entry.target.id, next);
    }
    return current(snapshot, isCurrent)
      ? { documentRecords, localRecords, ...(toolRecords.size ? { toolRecords } : {}), definition, historyLabel: label, targets: snapshot.targets }
      : null;
  }

  function writable(state) {
    return state.collections.filter(collection => native.collectionWritable(collection)
      && collection.isSoftDeleted !== true && collection.catalogOnly !== true
      && collection.readOnly !== true && collection.modes?.length);
  }

  function guideColors(node, usages, mutate) {
    if (!Array.isArray(node.layoutGrids)) return null;
    const indices = new Set(usages.filter(usage => usage.collection === 'layoutGrids').map(usage => usage.index));
    if ([...indices].some(index => !node.layoutGrids[index])) return null;
    const guides = [];
    for (let index = 0; index < node.layoutGrids.length; index++) {
      const next = indices.has(index) ? mutate(node.layoutGrids[index]) : node.layoutGrids[index];
      if (!next) return null;guides.push(next);
    }
    return documentRecordsEquivalent(guides, node.layoutGrids) ? node
      : { ...node, layoutGrids: guides, gridStyleRef: null, gridStyleName: '' };
  }

  function create(snapshot, draft, { isCurrent }) {
    const entries = consumers(snapshot, isCurrent, draft?.tab === 'variable');
    if (!entries || !draft || !['style', 'variable'].includes(draft.tab)) return null;
    const definitions = native.variableState(snapshot);
    if (!definitions?.collections || !definitions.variables || !current(snapshot, isCurrent)) return null;
    if (draft.tab === 'style') {
      const paints = copy(draft.stylePaints || []);
      if (!paints.length) return null;
      const primary = entries.find(entry => key(entry.target) === key(snapshot.primary));
      const base = native.createStyle('FILL', String(draft.name || '').trim() || 'Style',
        primary.node, snapshot.primary.collection === pencilPaintCollection ? 'strokes'
          : snapshot.primary.collection === 'layoutGrids' ? 'fills' : snapshot.primary.collection);
      if (!base?.id || !current(snapshot, isCurrent)) return null;
      const style = { ...base, fills: paints, description: String(draft.description || '').trim() };
      const resolver = createVariableResolver({ variableCollections: definitions.collections, variables: definitions.variables });
      return records(snapshot, entries, ({ node, target }) => {
        const modes = native.activeModes(node, snapshot);
        for (const paint of paints) {
          const id = paintColorVariableId(paint);
          if (id && !resolver.resolveColor(id, modes)) return null;
        }
        let next = node;
        for (const collection of new Set(target.usages.map(usage => usage.collection))) {
          if (collection === 'layoutGrids') {
            const guides = createLayoutGuideColorPolicy(native);
            next = guideColors(next, target.usages, guide => guides.sampleStyle(guide, style,
              id => resolver.resolveColor(id, modes)));
            if (!next) return null;
          } else if (collection === pencilPaintCollection) next = { ...next,
            [collection]: native.paintStylePatch(style, 'strokes').strokes };
          else next = { ...next, ...native.paintStylePatch(style, collection) };
        }
        return next;
      }, { kind: 'style', record: style }, 'create color style', isCurrent);
    }

    let nextState = definitions;
    const collections = writable(definitions);
    let collection = collections.find(value => value.id === draft.collectionId) || null;
    if (!collection) {
      if (draft.collectionId || collections.length) return null;
      const created = createVariableCollectionDefinition(nextState, {
        id: native.nextCollectionId(), name: native.nextCollectionName('Variable collection', definitions),
        modeId: native.nextModeId(), modeName: 'Mode 1',
      });
      if (!created.collection) return null;
      nextState = created.state;
      collection = created.collection;
    }
    const aliasId = draft.detached === true ? '' : String(draft.aliasVariableId || '');
    const value = aliasId ? { type: 'VARIABLE_ALIAS', id: aliasId }
      : { color: native.parseColor(draft.sourceColor, 'rgba(255,255,255,1)') };
    const created = createVariableDefinition(nextState, collection.id, {
      id: native.nextVariableId(), name: String(draft.name || '').trim() || 'Color',
      resolvedType: 'COLOR', scopes: ['ALL_SCOPES'],
      sortPosition: `local:${(native.now?.() ?? Date.now()).toString(36)}`,
      values: collection.modes.map(mode => ({ modeId: String(mode.id), value: copy(value) })),
    });
    if (!created.variable || !current(snapshot, isCurrent)) return null;
    const resolver = createVariableResolver({ variableCollections: created.state.collections, variables: created.state.variables });
    return records(snapshot, entries, ({ node, target }) => {
      const color = resolver.resolveColor(created.variable.id, native.activeModes(node, snapshot));
      if (!color) return null;
      const mutate = paint => {
        const solid = String(paint.type || '').toUpperCase() === 'SOLID'
          ? paint : native.defaultPaintForType('SOLID', paint);
        return { ...paintWithoutColorVariableBinding(solid, color), opacity: 1,
          colorVariableId: created.variable.id };
      };
      if (target.owner === 'tool') {
        const indices = new Set(target.usages.map(usage => usage.index));
        return { ...node, [pencilPaintCollection]: node[pencilPaintCollection].map((paint, index) => indices.has(index) ? mutate(paint) : paint) };
      }
      const usages = target.usages.filter(usage => usage.collection !== 'layoutGrids');
      let next = usages.length ? applySelectionColorPaintMutation(node, target.owner, target.id,
        usages.map(usage => ({ owner: target.owner, nodeId: target.id,
          collection: usage.collection, paintIndex: usage.index })), mutate)
        : node;
      if (target.usages.some(usage => usage.collection === 'layoutGrids')) {
        const guides = createLayoutGuideColorPolicy(native), alpha = native.rgbaParts(draft.sourceColor).a;
        next = next && guideColors(next, target.usages, guide => guides.replace(guide, color,
          { alpha, colorVariableId: created.variable.id }));
      }
      return next;
    }, { kind: 'variable', previous: definitions, state: created.state, variableId: created.variable.id },
    'create color variable', isCurrent);
  }

  function structural(snapshot, action, index, { isCurrent }) {
    if (!['add', 'remove'].includes(action) || action === 'remove' && (!Number.isSafeInteger(index) || index < 0)) return null;
    const entries = consumers(snapshot, isCurrent);
    if (!entries) return null;
    return records(snapshot, entries, ({ node, target }) => {
      let next = node;
      for (const collection of new Set(target.usages.map(usage => usage.collection))) {
        // A Guide entrance edits definition draft paints only. Add/Remove must
        // not turn those colors into new or deleted Guide rows on the canvas.
        if (collection === 'layoutGrids') continue;
        const paints = native.readPaintCollection(node, collection);
        if (action === 'remove' && (!Number.isInteger(index) || index < 0)) return null;
        const after = colorStylePaintsAfterAction(paints, action, index);
        next = collection === pencilPaintCollection ? { ...next, [collection]: after }
          : nodeWithDetachedPaintStyle(next, collection, after);
      }
      return next;
    }, null, `${action} color style paint`, isCurrent);
  }

  return Object.freeze({ create, structural });
}
