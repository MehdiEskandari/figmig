import { colorStylePaintsAfterAction } from './color-style-editor.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { createLayoutGuideColorPolicy } from './layout-guide-color-policy.js';

const clone = value => JSON.parse(JSON.stringify(value));
const key = control => `${control?.kind}:${control?.sourceIndex ?? ''}:${control?.field ?? ''}`;
const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
let sequence = 0;

/** Captured creation draft owner for the existing controlled Atomic form.
 * Paints, concrete usages, dependency records and definition drafts stay here.
 * read() returns only the existing scalar projector DTO plus scalar field edits.
 * `edits` preserves partial values in other fields; a form bridge must select
 * the matching control entry, not replace an unfocused invalid draft with the
 * last valid projected paint. `edit` is the current-control convenience value.
 * No DOM/event, current-selection lookup, history implementation, or async work.
 *
 * consumeEntrance must consume a one-use section/picker capture and return its
 * original private snapshot; it must not discover the current selection. The
 * transaction returns an acknowledged successor snapshot after live Add/Remove.
 * Final Create closes only after real transaction acceptance. Cancel discards
 * drafts; it never rolls back already acknowledged Add/Remove history entries.
 */
export function createPaintDefinitionCreateLifecycle(native) {
  for (const name of ['consumeEntrance', 'current', 'projectSource', 'readPaintCollection',
    'variableState', 'collectionWritable', 'paintCssColorWithOpacity', 'rgbaParts',
    'rgbaFromParts', 'project', 'publish', 'release']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint definition lifecycle requires ${name}`);
  }
  if (typeof native.plan?.create !== 'function' || typeof native.plan?.structural !== 'function'
    || typeof native.transaction?.commit !== 'function') throw new TypeError('Paint definition lifecycle requires plan and transaction');
  let active = null, entranceRevision = 0, customPending = null, customActive = null;
  const invalidateCustom = () => { customPending = null;customActive = null; };

  function current(handle) {
    return active === handle && native.current(handle.snapshot) === true;
  }
  function retire(handle, reason) {
    if (!handle || active !== handle) return;
    active = null;invalidateCustom();
    native.release(handle.snapshot, reason);
  }
  function get(token) {
    const handle = active;
    if (!handle || handle.token !== token) return null;
    if (!current(handle)) { retire(handle, 'retire');return null; }
    return handle;
  }
  function source(snapshot) {
    const primary = snapshot.primary;
    const record = snapshot.sources.find(value => value.owner === primary?.owner && value.id === primary.id);
    return record ? native.projectSource(record, snapshot) : null;
  }
  function seed(snapshot, tab = 'variable', previous = null) {
    const node = source(snapshot), primary = snapshot.primary;
    if (!node || !primary || !(['fills', 'strokes', 'layoutGrids'].includes(primary.collection)
      || primary.owner === 'tool' && primary.id === native.pencilToolId && primary.collection === 'designPencilStrokes'
        && node.__pencilToolPanel === true)) return null;
    const sourcePaints = native.readPaintCollection(node, primary.collection);
    const sourcePaint = sourcePaints[primary.index] || (previous ? sourcePaints[0] : null);
    const guide = primary.collection === 'layoutGrids';
    const paints = guide && sourcePaint
      ? [createLayoutGuideColorPolicy(native).definitionPaint(sourcePaint, { preserveAlias: tab !== 'style' })] : clone(sourcePaints);
    const paint = guide ? paints[0] : paints[primary.index] || (previous ? paints[0] : null);
    if (!paint) return null;
    const state = native.variableState(snapshot);
    const rows = state.collections.filter(collection => native.collectionWritable(collection)
      && !collection.isSoftDeleted && !collection.catalogOnly && !collection.readOnly && collection.modes?.length);
    const alias = state.variables.find(value => value.id === paintColorVariableId(paint));
    return {
      tab, collection: primary.collection === 'designPencilStrokes' ? 'strokes' : primary.collection, paintIndex: guide ? 0 : primary.index,
      collectionId: previous?.collectionId ?? rows.find(row => row.id === alias?.collectionId)?.id ?? rows[0]?.id ?? '',
      collectionMenuOpen: false, name: tab === 'style' ? '' : 'Color', description: '',
      aliasVariableId: paintColorVariableId(paint), detached: false,
      aliasPickerOpen: false, aliasPickerTab: 'libraries', aliasSearch: '', aliasLibraryMenuOpen: false,
      sourceColor: native.paintCssColorWithOpacity(paint, 'rgba(255,255,255,1)'),
      draftPaint: clone(paint), stylePaints: paints,
    };
  }
  function publish(handle) {
    if (!current(handle)) return false;
    try { native.publish(); }
    catch (error) { retire(handle, 'error');throw error; }
    if (!current(handle)) { retire(handle, 'retire');return false; }
    return true;
  }
  function clearValueEdits(handle, index = null) {
    const matches = control => index === null ? control?.kind === 'definition-value'
      : control?.kind === 'definition-paint' && control.sourceIndex === index;
    for (const [id, edit] of handle.fields) if (matches(edit.control)) { handle.fields.delete(id);handle.invalid.delete(id); }
    if (matches(handle.edit?.control)) handle.edit = null;
  }
  function validControl(handle, control) {
    if (control?.kind === 'alias-search') return handle.draft.aliasPickerOpen && handle.draft.aliasPickerTab === 'libraries';
    if (control?.kind === 'definition-metadata') return ['name', 'description'].includes(control.field);
    if (control?.kind === 'definition-value') return handle.draft.tab === 'variable' && ['color', 'opacity'].includes(control.field);
    return control?.kind === 'definition-paint' && handle.draft.tab === 'style'
      && ['color', 'opacity'].includes(control.field) && Number.isInteger(control.sourceIndex)
      && !!handle.draft.stylePaints[control.sourceIndex]
      && (control.field !== 'color' || (handle.draft.stylePaints[control.sourceIndex].type === 'SOLID'
        && !paintColorVariableId(handle.draft.stylePaints[control.sourceIndex])));
  }
  function applyInput(handle, control, value, composing) {
    if (!validControl(handle, control)) return { accepted: false, valid: false };
    const raw = String(value ?? '');
    if (control.kind === 'alias-search') { handle.draft.aliasSearch = raw;return { accepted: true, valid: true }; }
    invalidateCustom();
    const metadata = control.kind === 'definition-metadata';
    const normalized = raw.trim().replace(/^#/, '');
    const valid = metadata || (control.field === 'color'
      ? /^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(normalized)
      : /^(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(normalized) && Number.isFinite(Number.parseFloat(normalized)));
    handle.edit = { control: { ...control }, draft: raw, composing: composing === true, invalid: !valid };
    handle.fields.set(key(control), handle.edit);
    if (composing) { handle.invalid.set(key(control), { ...control });return { accepted: true, valid: false }; }
    if (!valid) { handle.invalid.set(key(control), { ...control });return { accepted: true, valid: false }; }
    handle.invalid.delete(key(control));
    if (metadata) handle.draft[control.field] = raw;
    else if (control.kind === 'definition-paint') {
      // Retain the actual native three-digit style-field quirk: validation
      // accepts it, while colorStylePaintsAfterAction leaves that paint unchanged.
      handle.draft.stylePaints = colorStylePaintsAfterAction(handle.draft.stylePaints, control.field, control.sourceIndex, raw);
    } else {
      const before = native.rgbaParts(handle.draft.sourceColor);
      const next = control.field === 'color'
        ? { ...native.rgbaParts(`#${normalized.length === 3 ? [...normalized].map(part => part + part).join('') : normalized}`), a: before.a }
        : { ...before, a: Math.min(1, Math.max(0, Number.parseFloat(normalized) / 100)) };
      handle.draft.sourceColor = native.rgbaFromParts(next);
      handle.draft.draftPaint = { ...paintWithoutColorVariableBinding(handle.draft.draftPaint,
        native.rgbaFromParts({ ...next, a: 1 })), opacity: next.a };
      handle.draft.detached = true;
    }
    return { accepted: true, valid: true };
  }
  function submit(handle) {
    if (handle.invalid.size || handle.edit?.composing) {
      return { accepted: false, focus: { kind: 'field', control: handle.invalid.values().next().value || handle.edit.control } };
    }
    let plan;
    try { plan = native.plan.create(handle.snapshot, handle.draft, { isCurrent: () => current(handle) }); }
    catch (error) { retire(handle, 'error');throw error; }
    if (!plan || !current(handle)) return { accepted: false };
    let result;
    handle.pending = true;
    try {
      result = native.transaction.commit(handle.snapshot, plan, {
        acknowledge(snapshot) {
          if (active !== handle) return false;
          handle.snapshot = snapshot;
          return current(handle);
        },
      });
    } finally { handle.pending = false; }
    if (!result.accepted && active === handle && !current(handle)) retire(handle, 'retire');
    if (!result.accepted || result.status !== 'committed' || active !== handle) return { accepted: false };
    handle.snapshot = result.snapshot;
    if (!current(handle)) { retire(handle, 'retire');return { accepted: false }; }
    retire(handle, 'created');
    native.publish();
    return { accepted: true, closed: true };
  }

  function command(token, intent) {
    const handle = get(token);
    if (!handle || handle.pending || !intent) return { accepted: false };
    if (intent.kind === 'definition-submit') return submit(handle);
    invalidateCustom();
    if (intent.kind === 'definition-close') {
      retire(handle, 'cancel');native.publish();return { accepted: true, closed: true };
    }
    if (intent.kind === 'definition-tab') {
      if (!['style', 'variable'].includes(intent.tab)) return { accepted: false };
      if (intent.tab === handle.draft.tab) return { accepted: true };
      const next = seed(handle.snapshot, intent.tab, handle.draft);
      if (!next || !current(handle)) return { accepted: false };
      handle.draft = next;handle.edit = null;handle.invalid.clear();handle.fields.clear();
    } else if (intent.kind === 'definition-collection-toggle') {
      handle.draft.collectionMenuOpen = !handle.draft.collectionMenuOpen;
    } else if (intent.kind === 'definition-collection') {
      const collection = native.variableState(handle.snapshot).collections.find(row => row.id === intent.id);
      if (!collection || !native.collectionWritable(collection) || collection.isSoftDeleted || collection.catalogOnly
        || collection.readOnly || !collection.modes?.length || !current(handle)) return { accepted: false };
      handle.draft.collectionId = collection.id;handle.draft.collectionMenuOpen = false;
    } else if (['definition-add', 'definition-remove'].includes(intent.kind)) {
      if (handle.draft.tab !== 'style') return { accepted: false };
      const action = intent.kind === 'definition-add' ? 'add' : 'remove';
      if (action === 'remove' && !handle.draft.stylePaints[intent.sourceIndex]) return { accepted: false };
      let plan;
      try { plan = native.plan.structural(handle.snapshot, action, intent.sourceIndex, { isCurrent: () => current(handle) }); }
      catch (error) { retire(handle, 'error');throw error; }
      if (!plan || !current(handle)) return { accepted: false };
      let result, adopted = false;
      handle.pending = true;
      try {
        result = native.transaction.commit(handle.snapshot, plan, {
          acknowledge(snapshot) {
            if (active !== handle) return false;
            handle.snapshot = snapshot;
            handle.draft.stylePaints = colorStylePaintsAfterAction(handle.draft.stylePaints, action, intent.sourceIndex);
            handle.edit = null;handle.invalid.clear();handle.fields.clear();adopted = true;
            return current(handle);
          },
        });
      } finally { handle.pending = false; }
      if (!result.accepted && (adopted || !current(handle))) retire(handle, 'retire');
      if (!result.accepted || active !== handle) return { accepted: false };
      handle.snapshot = result.snapshot;
      if (!current(handle)) { retire(handle, 'retire');return { accepted: false }; }
      if (!adopted) {
        handle.draft.stylePaints = colorStylePaintsAfterAction(handle.draft.stylePaints, action, intent.sourceIndex);
        handle.edit = null;handle.invalid.clear();handle.fields.clear();
      }
    } else if (intent.kind === 'alias-open' || intent.kind === 'alias-tab') {
      if (!['custom', 'libraries'].includes(intent.tab)) return { accepted: false };
      handle.draft.aliasPickerOpen = true;handle.draft.aliasPickerTab = intent.tab;handle.draft.aliasLibraryMenuOpen = false;
      if (intent.tab === 'custom' && handle.draft.tab === 'variable') handle.draft.detached = true;
    } else if (intent.kind === 'alias-close') {
      handle.draft.aliasPickerOpen = false;handle.draft.aliasLibraryMenuOpen = false;
    } else if (intent.kind === 'alias-detach') {
      handle.draft.detached = true;
    } else if (intent.kind === 'alias-source-toggle') {
      if (!handle.draft.aliasPickerOpen || handle.draft.aliasPickerTab !== 'libraries') return { accepted: false };
      handle.draft.aliasLibraryMenuOpen = !handle.draft.aliasLibraryMenuOpen;
    } else if (intent.kind === 'alias-source-dismiss') {
      const alias = native.projectAlias?.(handle.snapshot, handle.draft);
      if (!alias?.sources?.some(row => row.value === intent.sourceId && row.enabled) || !current(handle)) return { accepted: false };
      // Native sources dismiss this menu; they do not fetch or switch catalogs.
      handle.draft.aliasLibraryMenuOpen = false;
    } else if (intent.kind === 'alias-grid-toggle') {
      if (!handle.draft.aliasPickerOpen || handle.draft.aliasPickerTab !== 'libraries' || handle.draft.aliasSearch.trim()) return { accepted: false };
      handle.draft.aliasGrid = !handle.draft.aliasGrid;
    } else if (intent.kind === 'alias-select') {
      const alias = native.projectAlias?.(handle.snapshot, handle.draft);
      const eligible = alias?.kind === 'libraries' && alias.groups.some(group => group.rows.some(row => row.id === intent.id && row.enabled));
      const resolved = eligible && native.resolveAlias?.(handle.snapshot, intent.id);
      if (!resolved?.id || !resolved.color || !current(handle)) return { accepted: false };
      // This is the native alias-list route, not the shared-picker library route:
      // selecting an alias deliberately leaves the prior direct draft unchanged.
      handle.draft.aliasVariableId = resolved.id;handle.draft.detached = false;
      if (handle.draft.tab === 'variable') clearValueEdits(handle);
      handle.draft.aliasPickerOpen = false;handle.draft.aliasLibraryMenuOpen = false;
    } else if (intent.kind === 'definition-paint-open') {
      if (handle.draft.tab !== 'style' || !handle.draft.stylePaints[intent.sourceIndex]) return { accepted: false };
      handle.draft.stylePaintIndex = intent.sourceIndex;handle.draft.aliasPickerOpen = true;
      handle.draft.aliasPickerTab = 'custom';handle.draft.aliasLibraryMenuOpen = false;
    } else if (intent.kind === 'definition-toggle') {
      if (handle.draft.tab !== 'style' || !handle.draft.stylePaints[intent.sourceIndex]) return { accepted: false };
      handle.draft.stylePaints = colorStylePaintsAfterAction(handle.draft.stylePaints, 'toggle', intent.sourceIndex, intent.visible);
    } else return { accepted: false };
    return { accepted: publish(handle) };
  }

  return Object.freeze({
    open(entrance) {
      const revision = ++entranceRevision;
      if (active) retire(active, 'replace');
      const snapshot = native.consumeEntrance(entrance);
      if (!snapshot) return null;
      if (!native.current(snapshot)) { native.release(snapshot, 'retire');return null; }
      let draft;
      try { draft = seed(snapshot); }
      catch (error) { native.release(snapshot, 'error');throw error; }
      if (!draft || revision !== entranceRevision || !native.current(snapshot)) {
        native.release(snapshot, 'retire');return null;
      }
      const handle = { token: `paint-definition-dialog:${++sequence}`, snapshot, draft,
        edit: null, invalid: new Map(), fields: new Map() };
      active = handle;
      return publish(handle) ? handle.token : null;
    },
    isCurrent(token) { return !!get(token); },
    read(token) {
      const handle = get(token);
      if (!handle) return null;
      let snapshot, alias;
      try { snapshot = native.project(handle.snapshot, handle.draft);alias = native.projectAlias?.(handle.snapshot, handle.draft) || null; }
      catch (error) { retire(handle, 'error');throw error; }
      return current(handle) && snapshot ? freeze({ snapshot, edit: handle.edit ? clone(handle.edit) : null,
        edits: clone([...handle.fields.values()]), alias }) : null;
    },
    input(token, control, value, { composing = false } = {}) {
      const handle = get(token);
      if (!handle || handle.pending) return { accepted: false, valid: false };
      let result;
      try { result = applyInput(handle, control, value, composing); }
      catch (error) { retire(handle, 'error');throw error; }
      return result.accepted && publish(handle) ? result : { accepted: false, valid: false };
    },
    fieldKey(token, control, event) {
      const handle = get(token);
      if (!handle || handle.pending || !validControl(handle, control) || event?.isComposing || handle.edit?.composing) return { accepted: false, handled: false };
      if (event?.key === 'Escape') return { ...command(token, { kind: 'definition-close' }), handled: true };
      if (event?.key !== 'Enter' || event.shiftKey) {
        return { accepted: false, handled: false };
      }
      if (control.kind === 'alias-search') return { accepted: false, handled: false };
      if (control.kind === 'definition-metadata') return { ...submit(handle), handled: true };
      if (handle.invalid.has(key(control))) return { accepted: false, handled: true, focus: { kind: 'field', control } };
      handle.fields.delete(key(control));
      if (key(handle.edit?.control) === key(control)) handle.edit = null;
      const accepted = publish(handle);
      return { accepted, handled: true, ...(accepted ? { focus: { kind: 'dialog' } } : {}) };
    },
    command,
    // Native-only Custom draft lease. Typed UI receives captureCustom's opaque
    // ticket; records/paint are consumed solely by paint-definition-custom-engine.
    captureCustom(token) {
      const handle = get(token);
      if (!handle || handle.pending || !handle.draft.aliasPickerOpen || handle.draft.aliasPickerTab !== 'custom') return null;
      const paint = handle.draft.tab === 'style' ? handle.draft.stylePaints[handle.draft.stylePaintIndex] : handle.draft.draftPaint;
      if (!paint) return null;
      const ticket = `paint-definition-custom:${++sequence}`;
      customPending = { token: ticket, handle, draft: handle.draft, tab: handle.draft.tab,
        index: handle.draft.tab === 'style' ? handle.draft.stylePaintIndex : 0, paint, version: 0 };
      return ticket;
    },
    consumeCustom(ticket) {
      const lease = customPending;customPending = null;
      if (!lease || lease.token !== ticket || !current(lease.handle)) return null;
      customActive = lease;return ticket;
    },
    readCustom(ticket) {
      const lease = customActive;
      if (!lease || lease.token !== ticket || !get(lease.handle.token) || lease.handle.draft !== lease.draft
        || lease.handle.draft.tab !== lease.tab || !lease.draft.aliasPickerOpen || lease.draft.aliasPickerTab !== 'custom'
        || (lease.tab === 'style' ? lease.draft.stylePaints[lease.index] : lease.draft.draftPaint) !== lease.paint) return null;
      return { snapshot: lease.handle.snapshot, draft: lease.draft, paint: lease.paint, version: lease.version,
        definitionToken: lease.handle.token, index: lease.index };
    },
    applyCustom(ticket, previous, plan) {
      const lease = customActive;
      if (!lease || lease.token !== ticket || !current(lease.handle) || lease.version !== previous?.version
        || lease.draft !== previous.draft || lease.paint !== previous.paint || !plan?.fields || plan.previousRecord !== lease.draft) return false;
      const allowed = lease.tab === 'style' ? ['stylePaints'] : ['draftPaint', 'sourceColor', 'aliasVariableId', 'detached'];
      if (Object.keys(plan.fields).some(field => !allowed.includes(field))) return false;
      Object.assign(lease.draft, plan.fields);lease.version++;
      lease.paint = lease.tab === 'style' ? lease.draft.stylePaints[lease.index] : lease.draft.draftPaint;
      clearValueEdits(lease.handle, lease.tab === 'style' ? lease.index : null);
      return publish(lease.handle) && customActive === lease;
    },
    releaseCustom(ticket) {
      if (customPending?.token === ticket) customPending = null;
      if (customActive?.token === ticket) customActive = null;
    },
    close(token) { return command(token, { kind: 'definition-close' }).accepted; },
    dispose() { entranceRevision++;if (active) retire(active, 'disconnect'); },
  });
}
