import { captureInspectorLayoutTargets } from './inspector-layout-capture.js';

const keyOf = (owner, id) => `${owner}:${id}`;
const owners = new Set(['document', 'local']);
const valid = (record, id, page) => record?.id === id && record.pageId === page;
const projectionValid = (node, owner, id, page) => node?.pageId === page
  && (owner === 'local' ? node.sourceLocalObjectId === id : node.id === id && !node.sourceLocalObjectId);

/** Captured complete-record planner for ordinary Stroke geometry/settings.
 *
 * getHierarchy/layout/readTarget/cloneRecord are the existing mixed hierarchy,
 * Auto Layout policy and native record owners. dependencyLease(selection) must
 * retain page/catalog/actor/permission/route and parent-mode dependencies; it
 * must not reselect or reject the transaction's acknowledged selected records.
 * Reflow uses the actual autoLayoutReflowEntriesForDraft with ALL selected
 * drafts staged together. localRecords owns only Stroke metadata; native reflow
 * supplies geometry, then selected owned metadata is reapplied after conversion.
 * All output IDs must already be captured before any history/write is allowed.
 */
export function createInspectorStrokeRecordPlan({ readTarget, projectTarget, cloneRecord,
  getHierarchy, layout, dependencyLease, localRecords, reflow, stableDraft }) {
  for (const port of [readTarget, projectTarget, cloneRecord, getHierarchy, layout, dependencyLease, reflow, stableDraft, localRecords?.write]) {
    if (typeof port !== 'function') throw new TypeError('Stroke record plans require native capture/reflow/local record ports');
  }
  function capture(selection, mutation, { isCurrent, activePen = false, inspectOnly = false } = {}) {
    if (activePen || typeof isCurrent !== 'function' || !isCurrent() || !mutation
      || !Array.isArray(selection?.entries) || !selection.entries.length || !selection.primary) return null;
    const page = selection.primary.pageId, selected = [], seen = new Map();let invalid = false;
    if (!page) return null;
    function read(owner, id) {
      const live = readTarget(owner, id), key = keyOf(owner, id), previous = seen.get(key);
      if (!owners.has(owner) || !id || !valid(live?.record, id, page) || live.version == null
        || previous && (previous.record !== live.record || previous.version !== live.version)) { invalid = true;return null; }
      const target = previous || Object.freeze({ key, owner, id, record: live.record, version: live.version });seen.set(key, target);return target;
    }
    for (const entry of selection.entries) {
      const key = keyOf(entry?.owner, entry?.sourceId);
      if (entry?.key !== key || selected.some(target => target.key === key) || !inspectOnly && (entry.locked === true || entry.layerVirtual === true)
        || entry.pageId !== page || read(entry.owner, entry.sourceId)?.record !== entry.record) return null;
      selected.push(Object.freeze({ key, owner: entry.owner, id: entry.sourceId }));
    }
    if (!selected.some(target => target.key === selection.primary.key)
      || seen.get(selection.primary.key)?.record !== selection.primary.record) return null;
    const dependency = dependencyLease(selection);
    if (!dependency || typeof dependency.isCurrent !== 'function' || !dependency.isCurrent()) return null;
    const hierarchy = getHierarchy(page);
    if (hierarchy?.pageId !== page || typeof hierarchy.entry !== 'function' || typeof hierarchy.childKeys !== 'function') return null;
    const checked = { pageId: page,
      entry(key) {
        const entry = hierarchy.entry(key);
        if (!entry || entry.key !== key || key !== keyOf(entry.owner, entry.id)) { invalid = true;return null; }
        if (!['PAGE', 'CANVAS', 'DOCUMENT'].includes(String(entry.record?.type || '').toUpperCase()) && read(entry.owner, entry.id)?.record !== entry.record) { invalid = true;return null; }
        return entry;
      },
      childKeys(key) {
        const keys = hierarchy.childKeys(key);
        if (!Array.isArray(keys) || new Set(keys).size !== keys.length || keys.some(child => child === key || hierarchy.entry(child)?.parentKey !== key)) { invalid = true;return []; }
        return keys;
      },
    };
    for (const target of selected) {
      let cursor = checked.entry(target.key), path = new Set([target.key]);
      while (cursor?.parentKey) {
        if (path.has(cursor.parentKey)) return null;
        path.add(cursor.parentKey);cursor = checked.entry(cursor.parentKey);
        if (['PAGE', 'CANVAS', 'DOCUMENT'].includes(String(cursor?.record?.type || '').toUpperCase())) break;
      }
    }
    if (mutation.reflow === true && !captureInspectorLayoutTargets(selection, checked, { read, layout })) return null;
    if (invalid || !isCurrent() || !dependency.isCurrent()) return null;
    const targets = [...seen.values()], originals = targets.map(target => ({ ...target, record: cloneRecord(target.owner, target.record) }));
    if (originals.some((target, index) => !valid(target.record, target.id, page) || target.record === targets[index].record)) return null;
    for (const target of targets) if (!read(target.owner, target.id)) return null;
    if (invalid || !isCurrent() || !dependency.isCurrent()) return null;
    return { targets: Object.freeze(targets), originals: Object.freeze(originals.map(Object.freeze)),
      selected: Object.freeze(selected), primaryKey: selection.primary.key, primary: Object.freeze({ ...selected.find(target => target.key === selection.primary.key) }),
      reflow: mutation.reflow === true, dependency, pageId: page, inspectOnly };
  }
  function plan(captured, mutation, { isCurrent } = {}) {
    if (!captured || captured.inspectOnly || !mutation || mutation.reflow !== captured.reflow || typeof isCurrent !== 'function'
      || !isCurrent() || !captured.dependency.isCurrent()) return null;
    const live = new Map();
    for (const target of captured.targets) {
      const record = readTarget(target.owner, target.id);
      if (!valid(record?.record, target.id, captured.pageId) || record.version == null) return null;
      live.set(target.key, { ...target, record: record.record, version: record.version });
    }
    function current() {
      if (!isCurrent() || !captured.dependency.isCurrent()) return false;
      for (const target of live.values()) {
        const observed = readTarget(target.owner, target.id);
        if (observed?.record !== target.record || observed.version !== target.version) return false;
      }
      return isCurrent() && captured.dependency.isCurrent();
    }
    const documentRecords = new Map(), localDrafts = new Map(), selectedLocal = new Map();
    const maps = { document: documentRecords, local: localDrafts };
    for (const target of captured.selected) {
      if (!current()) return null;
      const source = live.get(target.key), node = projectTarget(target.owner, source.record);
      if (!projectionValid(node, target.owner, target.id, captured.pageId)) return null;
      const draft = mutation.mutate(node);
      if (!projectionValid(draft, target.owner, target.id, captured.pageId)) return null;
      const next = target.owner === 'local' ? localRecords.write(source.record, draft, mutation.ownedFields) : draft;
      if (!valid(next, target.id, captured.pageId)) return null;
      maps[target.owner].set(target.id, next);
      if (target.owner === 'local') selectedLocal.set(target.id, draft);
    }
    if (captured.reflow) {
      for (const target of captured.selected) {
        if (!current()) return null;
        const before = projectTarget(target.owner, live.get(target.key).record);
        const after = projectTarget(target.owner, maps[target.owner].get(target.id));
        const entries = reflow(stableDraft(before, after), { rootOwner: target.owner, rootId: target.id,
          documentDrafts: documentRecords, localDrafts, includeAncestors: true });
        if (!Array.isArray(entries) || !current()) return null;
        const touched = new Set();
        for (const entry of entries) {
          const owner = entry?.owner, id = owner === 'local' ? entry.localObjectId : entry.nodeId, key = keyOf(owner, id);
          let record = owner === 'local' ? entry.object : entry.node;
          if (!live.has(key) || touched.has(key) || !valid(record, id, captured.pageId)) return null;
          touched.add(key);
          if (owner === 'local' && selectedLocal.has(id)) record = localRecords.write(record, selectedLocal.get(id), mutation.ownedFields);
          if (!valid(record, id, captured.pageId)) return null;
          maps[owner].set(id, record);
        }
      }
    }
    for (const [owner, records] of Object.entries(maps)) for (const [id, record] of records) {
      if (!live.has(keyOf(owner, id)) || !valid(record, id, captured.pageId)) return null;
    }
    return current() ? { documentRecords, localRecords: localDrafts } : null;
  }
  return Object.freeze({ capture, plan });
}
