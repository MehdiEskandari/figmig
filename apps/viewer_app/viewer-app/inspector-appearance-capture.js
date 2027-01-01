import { captureInspectorLayoutTargets } from './inspector-layout-capture.js';

const owners = new Set(['document', 'local']);
const corners = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
const keyOf = (owner, id) => `${owner}:${id}`;
const sourceValid = (owner, id, record, pageId) => owners.has(owner)
  && typeof id === 'string' && id.length > 0 && record?.id === id && record.pageId === pageId;
const versioned = value => value?.record && Object.hasOwn(value, 'version') && value.version != null;

/** Native-only capture. The transaction owns route/capability/context epochs;
 * this helper owns exact source identity, detached originals and numeric
 * baselines. projectTarget must use the canonical document projection or the
 * Appearance-specific local overlay; cloneRecord must use native record clones.
 *
 * modeReflow is an explicit result of the caller's native mode-change policy.
 * It is never inferred from a scalar field or from the existence of children.
 * The ordinary path does not read the hierarchy or unselected records.
 */
export function createInspectorAppearanceCapture({
  readTarget, projectTarget, readRadii, cloneRecord, getHierarchy, layout,
}) {
  for (const port of [readTarget, projectTarget, readRadii, cloneRecord]) {
    if (typeof port !== 'function') throw new TypeError('Appearance capture requires native record/projection/clone ports');
  }

  return function capture(selection, options = {}) {
    const entries = selection?.entries;
    if (!Array.isArray(entries) || !entries.length || !selection.primary
      || (options.modeReflow !== undefined && typeof options.modeReflow !== 'boolean')) return null;
    const pageId = selection.primary.pageId;
    if (typeof pageId !== 'string' || !pageId.length) return null;
    let invalid = false;
    const seen = new Map();
    function read(owner, id) {
      if (!owners.has(owner) || typeof id !== 'string' || !id.length) { invalid = true;return null; }
      const live = readTarget(owner, id), key = keyOf(owner, id);
      if (!versioned(live) || !sourceValid(owner, id, live.record, pageId)
        || (Object.hasOwn(live, 'owner') && live.owner !== owner)
        || (Object.hasOwn(live, 'id') && live.id !== id)) {
        invalid = true;return null;
      }
      const previous = seen.get(key);
      if (previous && (previous.record !== live.record || previous.version !== live.version)) {
        invalid = true;return null;
      }
      if (!previous) seen.set(key, Object.freeze({ key, owner, id, record: live.record, version: live.version }));
      return seen.get(key);
    }

    const selectedKeys = new Set(), selected = [];
    for (const entry of entries) {
      const owner = entry?.owner, id = entry?.sourceId, key = keyOf(owner, id);
      if (!sourceValid(owner, id, entry?.record, pageId) || entry.pageId !== pageId
        || entry.key !== key || entry.layerVirtual === true || selectedKeys.has(key)) return null;
      selectedKeys.add(key);
      const live = read(owner, id);
      if (!live || live.record !== entry.record) return null;
      const node = projectTarget(owner, live.record);
      if (!node || node.pageId !== pageId || (owner === 'local'
        ? node.sourceLocalObjectId !== id : node.id !== id || node.sourceLocalObjectId != null)) return null;
      const radii = readRadii(node), baseline = corners.map(corner => radii?.[corner]);
      if (baseline.some(value => !Number.isFinite(value))) return null;
      selected.push(Object.freeze({ key, owner, id, cornerRadii: Object.freeze(baseline) }));
    }
    const primaryKey = keyOf(selection.primary.owner, selection.primary.sourceId);
    if (!selectedKeys.has(primaryKey) || selection.primary.key !== primaryKey
      || selection.primary.record !== seen.get(primaryKey)?.record) return null;

    let targets = selected.map(entry => seen.get(entry.key));
    if (options.modeReflow === true) {
      if (typeof getHierarchy !== 'function' || typeof layout !== 'function') return null;
      const hierarchy = getHierarchy(pageId);
      if (!hierarchy || hierarchy.pageId !== pageId || typeof hierarchy.entry !== 'function'
        || typeof hierarchy.childKeys !== 'function') return null;
      // The shared closure intentionally deduplicates overlapping selections.
      // Validate source/edge corruption before it can silently shrink a batch.
      const checkedHierarchy = {
        pageId,
        entry(key) {
          const entry = hierarchy.entry(key);
          if (!entry || entry.key !== key || key !== keyOf(entry.owner, entry.id)) {
            invalid = true;return null;
          }
          const live = read(entry.owner, entry.id);
          if (!live || live.record !== entry.record) { invalid = true;return null; }
          return entry;
        },
        childKeys(key) {
          const children = hierarchy.childKeys(key);
          if (!Array.isArray(children) || new Set(children).size !== children.length
            || children.some(child => typeof child !== 'string' || !child.length || child === key
              || hierarchy.entry(child)?.parentKey !== key)) {
            invalid = true;return [];
          }
          return children;
        },
      };
      const closure = captureInspectorLayoutTargets(selection, checkedHierarchy, { read, layout });
      if (invalid || !closure) return null;
      const closureKeys = new Set();
      targets = [];
      for (const target of closure) {
        const key = keyOf(target.owner, target.id), accepted = seen.get(key);
        if (!accepted || closureKeys.has(key) || target.record !== accepted.record
          || target.version !== accepted.version) return null;
        closureKeys.add(key);targets.push(accepted);
      }
      if ([...selectedKeys].some(key => !closureKeys.has(key))) return null;
    }

    const originals = [];
    for (const target of targets) {
      const record = cloneRecord(target.owner, target.record);
      if (!record || record === target.record || !sourceValid(target.owner, target.id, record, pageId)) return null;
      originals.push(Object.freeze({ ...target, record }));
    }
    // Native projection, cloning and hierarchy ports are synchronous but can
    // reenter an owner. Return no partial capture if any source/version changed.
    for (const target of targets) if (!read(target.owner, target.id)) return null;
    if (invalid) return null;
    return Object.freeze({ targets: Object.freeze(targets), originals: Object.freeze(originals),
      selected: Object.freeze(selected), primaryKey });
  };
}
