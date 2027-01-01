/**
 * One native export dependency watch. Records stay here, outside React state.
 * A document revision asks whether this source changed; it is not itself the
 * source's version. Unrelated edits therefore preserve a retained Make draft.
 *
 * getDependencies(record) returns IDs whose descendants affect this export, or
 * { id, descendants: false } for a shallow dependency (styles and ancestors).
 * The native caller owns that dependency policy and reference resolution.
 */
export function createMakeSourceTracker({
  getNode, getChildIds, getRevision, getScopeKey = () => '', getDependencies = () => [], onCollect = () => {},
}) {
  let watch = null, sequence = 0, invalidation = 0;
  const changedIds = new Set();
  const key = value => typeof value === 'string' ? value : '';
  const ids = values => [...new Set(Array.from(values || [], key).filter(Boolean))];
  const dependencies = record => Array.from(getDependencies(record) || [], value => (
    typeof value === 'string' ? { id: value, descendants: true }
      : { id: key(value?.id), descendants: value?.descendants !== false }
  )).filter(value => value.id);

  function collect(rootId, root) {
    const records = new Map(), queue = [{ id: rootId, descendants: true }];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const entry = queue[cursor], previous = records.get(entry.id);
      if (previous && (!entry.descendants || previous.descendants)) continue;
      const record = previous?.record ?? (entry.id === rootId ? root : getNode(entry.id)) ?? null;
      const refs = previous?.dependencies ?? (record ? dependencies(record) : []);
      const children = record && entry.descendants ? ids(getChildIds(record.id || entry.id)) : [];
      records.set(entry.id, { record, dependencies: refs, children, descendants: entry.descendants });
      if (!previous) queue.push(...refs);
      queue.push(...children.map(id => ({ id, descendants: true })));
    }
    return records;
  }

  function sameRecords(before, after) {
    if (before.size !== after.size) return false;
    for (const [id, record] of after) {
      const old = before.get(id);
      if (!old || old.record !== record.record || old.descendants !== record.descendants
        || old.children.length !== record.children.length || old.dependencies.length !== record.dependencies.length
        || old.children.some((child, index) => child !== record.children[index])
        || old.dependencies.some((ref, index) => ref.id !== record.dependencies[index].id
          || ref.descendants !== record.dependencies[index].descendants)) return false;
    }
    return true;
  }

  function hasChangedDependency(records) {
    for (const [id, {record}] of records) {
      // A style asset lookup key can differ from its canonical mutation ID.
      if (changedIds.has(id) || changedIds.has(record?.id)) return true;
    }
    return false;
  }

  function clear() { watch = null; changedIds.clear(); onCollect([]); }
  return Object.freeze({
    getSource(id) {
      const rootId = key(id), root = rootId ? getNode(rootId) : null;
      if (!root || root.type === 'PAGE' || root.id !== rootId) { clear(); return null; }
      const scope = getScopeKey(), revision = getRevision();
      if (watch?.id === rootId && watch.scope === scope && watch.root === root
        && Object.is(watch.revision, revision) && watch.invalidation === invalidation) return watch.source;
      const records = collect(rootId, root);
      onCollect(records.keys());
      const same = watch?.id === rootId && watch.scope === scope && sameRecords(watch.records, records)
        && !hasChangedDependency(watch.records) && !hasChangedDependency(records);
      const source = same ? watch.source : Object.freeze({
        nodeId: rootId, name: String(root.name || 'Untitled Make'), nodeType: String(root.type || 'Layer'),
        version: `make-source:${++sequence}`,
      });
      watch = { id: rootId, root, scope, revision, invalidation, records, source };
      changedIds.clear();
      return source;
    },
    // Call once for a completed native mutation batch. IDs also cover in-place
    // updates that intentionally do not replace a record or advance its revision.
    // With no watch there is no work, retained catalog or accumulated ID queue.
    invalidate(nodeIds = []) {
      if (!watch) return;
      invalidation++;
      for (const id of ids(nodeIds)) changedIds.add(id);
    },
    clear,
  });
}
