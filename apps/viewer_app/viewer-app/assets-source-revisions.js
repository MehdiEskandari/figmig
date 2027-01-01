/** Tracks component source changes without walking the registry or descendants. */
export function createAssetsSourceRevisions({ getNode, isSource }) {
  const revisions = new Map();
  let revision = 0;
  function sourceAncestors(record, result) {
    const visited = new Set();
    for (let node = record; node?.id && !visited.has(node.id); node = node.parentId ? getNode(node.parentId) : null) {
      visited.add(node.id);
      if (isSource(node)) result.add(node.id);
    }
  }
  return Object.freeze({
    // Call before replacing the record so both old and new parent chains exist.
    changed(previous, next) {
      const affected = new Set();
      sourceAncestors(previous, affected);
      sourceAncestors(next, affected);
      if (!affected.size) return false;
      const nextRevision = ++revision;
      for (const id of affected) revisions.set(id, nextRevision);
      return true;
    },
    version: id => revisions.get(id) || 0,
    revision: () => revision,
    retain(ids) {
      const live = new Set(ids);
      for (const id of revisions.keys()) if (!live.has(id)) revisions.delete(id);
    },
  });
}
