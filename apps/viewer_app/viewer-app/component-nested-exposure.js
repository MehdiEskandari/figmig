function nestedExposureCandidatesForRoot(rootId, options) {
  const getNodeById = options.getNodeById;
  const getChildIds = options.getChildIds;
  const propertyOwnerIdForInstance = options.propertyOwnerIdForInstance;
  const candidates = [];
  const occurrences = new Map();
  const visited = new Set();

  const visit = (parentId) => {
    if (!parentId || visited.has(parentId)) return;
    visited.add(parentId);
    for (const childId of getChildIds(parentId) || []) {
      const node = getNodeById(childId);
      if (!node) continue;
      if (node.type === 'INSTANCE') {
        const ownerId = String(propertyOwnerIdForInstance(node) || '');
        if (ownerId) {
          const name = String(node.name || 'Nested instance');
          const baseKey = `${ownerId}\u001f${name}`;
          const occurrence = occurrences.get(baseKey) || 0;
          occurrences.set(baseKey, occurrence + 1);
          candidates.push({
            key: `${baseKey}\u001f${occurrence}`,
            id: node.id,
            name,
            ownerId,
            occurrence,
          });
        }
      }
      visit(node.id);
    }
  };

  visit(rootId);
  return candidates;
}

export function buildComponentNestedExposureCandidates(options = {}) {
  const rootIds = Array.isArray(options.rootIds) ? options.rootIds.filter(Boolean) : [];
  if (
    !rootIds.length
    || typeof options.getNodeById !== 'function'
    || typeof options.getChildIds !== 'function'
    || typeof options.propertyOwnerIdForInstance !== 'function'
  ) {
    return [];
  }

  const candidatesByRoot = rootIds.map((rootId) => ({
    rootId,
    candidates: nestedExposureCandidatesForRoot(rootId, options),
  }));
  const reference = candidatesByRoot.reduce((best, entry) => (
    !best || entry.candidates.length > best.candidates.length ? entry : best
  ), null);
  const order = [];
  const grouped = new Map();
  const add = (rootId, candidate) => {
    if (!grouped.has(candidate.key)) {
      grouped.set(candidate.key, {
        key: candidate.key,
        name: candidate.name,
        ownerId: candidate.ownerId,
        occurrence: candidate.occurrence,
        representativeId: candidate.id,
        nodeIds: [],
        rootIds: [],
      });
      order.push(candidate.key);
    }
    const group = grouped.get(candidate.key);
    group.nodeIds.push(candidate.id);
    group.rootIds.push(rootId);
    if (rootId === reference?.rootId) {
      group.representativeId = candidate.id;
    }
  };

  for (const candidate of reference?.candidates || []) {
    add(reference.rootId, candidate);
  }
  for (const entry of candidatesByRoot) {
    if (entry === reference) continue;
    for (const candidate of entry.candidates) {
      add(entry.rootId, candidate);
    }
  }

  return order.map((key) => {
    const group = grouped.get(key);
    const states = group.nodeIds.map((nodeId) => options.getNodeById(nodeId)?.propsAreBubbled === true);
    const checked = states.length > 0 && states.every(Boolean);
    const partiallyChecked = states.some(Boolean) && !checked;
    return { ...group, checked, partiallyChecked };
  });
}

export function collectExposedComponentNestedInstances(options = {}) {
  const rootId = String(options.rootId || '');
  if (
    !rootId
    || typeof options.getNodeById !== 'function'
    || typeof options.getChildIds !== 'function'
    || typeof options.propertyOwnerIdForInstance !== 'function'
  ) {
    return [];
  }

  const records = [];
  const visited = new Set();
  const visit = (parentId) => {
    if (!parentId || visited.has(parentId)) return;
    visited.add(parentId);
    for (const childId of options.getChildIds(parentId) || []) {
      const node = options.getNodeById(childId);
      if (!node) continue;
      if (node.type === 'INSTANCE' && node.propsAreBubbled === true) {
        const ownerId = String(options.propertyOwnerIdForInstance(node) || '');
        if (ownerId) {
          records.push({
            id: node.id,
            name: String(node.name || 'Nested instance'),
            ownerId,
          });
        }
      }
      visit(node.id);
    }
  };

  visit(rootId);
  return records;
}

export function componentNestedExposureUpdateRecords(candidate, checked, getNodeById) {
  if (!candidate || typeof getNodeById !== 'function') return [];
  return Array.from(new Set(candidate.nodeIds || [])).flatMap((nodeId) => {
    const node = getNodeById(nodeId);
    if (!node || node.type !== 'INSTANCE' || (node.propsAreBubbled === true) === checked) {
      return [];
    }
    return [{
      nodeId,
      node: { ...node, propsAreBubbled: checked },
    }];
  });
}
