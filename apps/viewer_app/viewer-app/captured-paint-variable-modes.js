import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';

const key = source => JSON.stringify([source.owner, source.id]);

/** Keep native mode precedence while preserving captured document/local
 * identities. A local ancestor can share a raw ID with its document parent;
 * flattening that lineage by raw ID silently selects the wrong variable mode.
 * These qualified records exist only for resolution, never for UI or writes.
 */
export function createCapturedPaintVariableModes({ sources, parents, pageById }) {
  const nodes = new Map();
  function qualified(source, record) {
    const parent = parents.get(key(source));
    return { ...record, id: key(source),
      parentId: parent ? key(parent) : record.parentId === record.pageId ? record.pageId : null,
      ...(record.sourceNodeId ? { sourceNodeId: key({ owner: 'document', id: record.sourceNodeId }) } : {}),
      ...(record.originInstanceId ? { originInstanceId: key({ owner: 'document', id: record.originInstanceId }) } : {}),
    };
  }
  for (const [identity, record] of sources) {
    const [owner, id] = JSON.parse(identity);
    if (owner === 'document' || owner === 'local') nodes.set(identity, qualified({ owner, id }, record));
  }
  return (source, node) => {
    if (!node || !nodes.has(key(source))) return null;
    const leaf = qualified(source, node), lookup = new Map(nodes);
    lookup.set(key(source), leaf);
    return resolveActiveVariableModes(leaf, { nodeById: lookup, pageById });
  };
}
