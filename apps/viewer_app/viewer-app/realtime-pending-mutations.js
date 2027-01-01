let fallbackTokenSequence = 0;

function jsonClone(value) {
  if (value == null) return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
}

function jsonEquivalent(left, right) {
  if (Object.is(left, right)) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function normalizedNodeIds(nodeIds) {
  return [...new Set(Array.from(nodeIds || [], (nodeId) => String(nodeId || '').trim())
    .filter(Boolean))];
}

function normalizedMutationToken(token) {
  return String(token || '').trim();
}

function normalizedNodePatch(patch) {
  const operation = String(patch?.operation || '').trim().toLowerCase();
  if (operation === 'delete') {
    return { operation: 'delete' };
  }
  if (operation === 'replace') {
    if (!Object.prototype.hasOwnProperty.call(patch || {}, 'value')) {
      return { operation: 'replace' };
    }
    const value = jsonClone(patch.value);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? { operation: 'replace', value }
      : { operation: 'replace' };
  }
  if (operation !== 'update' || !patch?.fields || typeof patch.fields !== 'object') {
    return null;
  }
  const fields = {};
  Object.entries(patch.fields).forEach(([field, change]) => {
    const key = String(field || '');
    if (!key || !change || typeof change !== 'object') return;
    if (change.remove === true) {
      fields[key] = { remove: true };
      return;
    }
    if (change.valueFromRecord === true) {
      fields[key] = { valueFromRecord: true };
      return;
    }
    if (Object.prototype.hasOwnProperty.call(change, 'value')) {
      fields[key] = { value: jsonClone(change.value) };
    }
  });
  return Object.keys(fields).length > 0
    ? { operation: 'update', fields }
    : null;
}

function normalizedRecordPatches(recordPatches) {
  const source = recordPatches instanceof Map
    ? recordPatches.entries()
    : Object.entries(
        recordPatches && typeof recordPatches === 'object'
          ? recordPatches
          : {},
      );
  const patches = new Map();
  for (const [nodeId, patch] of source) {
    const normalizedId = String(nodeId || '').trim();
    const normalizedPatch = normalizedNodePatch(patch);
    if (normalizedId && normalizedPatch) patches.set(normalizedId, normalizedPatch);
  }
  return patches;
}

function recordPatchesForMutationEntry(entry) {
  if (entry instanceof Set) {
    return normalizedRecordPatches(entry.recordPatches);
  }
  return normalizedRecordPatches(entry?.patches);
}

export function createPendingRealtimeNodePatch(previousNode, nextNode) {
  if (nextNode == null) return { operation: 'delete' };
  if (
    previousNode == null
    || typeof previousNode !== 'object'
    || Array.isArray(previousNode)
    || typeof nextNode !== 'object'
    || Array.isArray(nextNode)
  ) {
    return { operation: 'replace' };
  }
  const fields = {};
  const keys = new Set([
    ...Object.keys(previousNode),
    ...Object.keys(nextNode),
  ]);
  keys.forEach((field) => {
    const hasNext = Object.prototype.hasOwnProperty.call(nextNode, field)
      && typeof nextNode[field] !== 'undefined';
    if (
      hasNext
      && Object.prototype.hasOwnProperty.call(previousNode, field)
      && jsonEquivalent(previousNode[field], nextNode[field])
    ) {
      return;
    }
    fields[field] = hasNext
      ? { valueFromRecord: true }
      : { remove: true };
  });
  return Object.keys(fields).length > 0
    ? { operation: 'update', fields }
    : null;
}

export function mergePendingRealtimeNodePatches(currentPatch, nextPatch) {
  const current = normalizedNodePatch(currentPatch);
  const next = normalizedNodePatch(nextPatch);
  if (!current) return next;
  if (!next) return current;
  if (next.operation === 'delete' || next.operation === 'replace') return next;
  if (current.operation === 'replace') {
    return current;
  }
  if (current.operation === 'delete') {
    return next;
  }
  return {
    operation: 'update',
    fields: {
      ...current.fields,
      ...next.fields,
    },
  };
}

export function applyPendingRealtimeNodePatch(currentRecord, fallbackRecord, patch) {
  const normalized = normalizedNodePatch(patch);
  if (!normalized) return jsonClone(fallbackRecord);
  if (normalized.operation === 'delete') return null;
  if (normalized.operation === 'replace') {
    return jsonClone(
      Object.prototype.hasOwnProperty.call(normalized, 'value')
        ? normalized.value
        : fallbackRecord,
    );
  }
  const current = currentRecord && typeof currentRecord === 'object' && !Array.isArray(currentRecord)
    ? currentRecord
    : fallbackRecord;
  const next = current && typeof current === 'object' && !Array.isArray(current)
    ? jsonClone(current)
    : {};
  Object.entries(normalized.fields).forEach(([field, change]) => {
    if (change.remove === true) {
      delete next[field];
    } else if (change.valueFromRecord === true) {
      if (
        fallbackRecord
        && typeof fallbackRecord === 'object'
        && Object.prototype.hasOwnProperty.call(fallbackRecord, field)
      ) {
        next[field] = jsonClone(fallbackRecord[field]);
      } else {
        delete next[field];
      }
    } else {
      next[field] = jsonClone(change.value);
    }
  });
  return next;
}

// Reduce once in mutation order. Normalizing the complete set of patches
// separately for every node makes undo and reconnect quadratic on big frames.
export function pendingRealtimePatchesById(mutations, ids) {
  const merged = new Map();
  if (!ids.size) return merged;
  const source = mutations instanceof Map ? mutations.values() : Array.isArray(mutations) ? mutations : [];
  for (const entry of source) {
    for (const [id, patch] of recordPatchesForMutationEntry(entry)) {
      if (ids.has(id)) merged.set(id, mergePendingRealtimeNodePatches(merged.get(id), patch));
    }
  }
  return merged;
}

export function pendingRealtimeNodePatchForMutations(mutations, nodeId) {
  const key = String(nodeId || '').trim();
  return key ? pendingRealtimePatchesById(mutations, new Set([key])).get(key) || null : null;
}

export function createRealtimeMutationToken(prefix = 'viewer-node') {
  const normalizedPrefix = String(prefix || 'viewer-node').trim() || 'viewer-node';
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `${normalizedPrefix}:${uuid}`;
  fallbackTokenSequence += 1;
  return `${normalizedPrefix}:${Date.now().toString(36)}:${fallbackTokenSequence.toString(36)}`;
}

export function registerPendingRealtimeMutation(
  mutations,
  nodeIds,
  token = '',
  recordPatches = null,
) {
  if (!(mutations instanceof Map)) return '';
  const normalizedIds = normalizedNodeIds(nodeIds);
  if (!normalizedIds.length) return '';
  const normalizedToken = normalizedMutationToken(token) || createRealtimeMutationToken();
  const existing = mutations.get(normalizedToken) instanceof Set
    ? mutations.get(normalizedToken)
    : new Set();
  normalizedIds.forEach((nodeId) => existing.add(nodeId));
  const patches = recordPatchesForMutationEntry(existing);
  normalizedRecordPatches(recordPatches).forEach((patch, nodeId) => {
    if (!existing.has(nodeId)) return;
    patches.set(
      nodeId,
      mergePendingRealtimeNodePatches(patches.get(nodeId), patch),
    );
  });
  existing.recordPatches = patches;
  mutations.set(normalizedToken, existing);
  return normalizedToken;
}

export function removePendingRealtimeNodes(mutations, nodeIds) {
  if (!(mutations instanceof Map)) return [];
  const removedNodeIds = new Set(normalizedNodeIds(nodeIds));
  if (!removedNodeIds.size) return [];
  for (const [token, pendingNodeIds] of mutations.entries()) {
    const remaining = new Set(Array.from(pendingNodeIds || [], (nodeId) => String(nodeId || '').trim())
      .filter((nodeId) => nodeId && !removedNodeIds.has(nodeId)));
    if (remaining.size) {
      const remainingPatches = recordPatchesForMutationEntry(pendingNodeIds);
      removedNodeIds.forEach((nodeId) => remainingPatches.delete(nodeId));
      remaining.recordPatches = remainingPatches;
      mutations.set(token, remaining);
    }
    else mutations.delete(token);
  }
  return [...removedNodeIds];
}

export function replacePendingRealtimeMutation(mutations, nodeIds, token = '') {
  const normalizedIds = normalizedNodeIds(nodeIds);
  const recordPatches = pendingRealtimePatchesById(mutations, new Set(normalizedIds));
  removePendingRealtimeNodes(mutations, normalizedIds);
  return registerPendingRealtimeMutation(
    mutations,
    normalizedIds,
    token,
    recordPatches,
  );
}

export function acknowledgePendingRealtimeMutations(mutations, tokens) {
  if (!(mutations instanceof Map)) return [];
  const acknowledged = [];
  normalizedNodeIds(tokens).forEach((token) => {
    if (mutations.delete(token)) acknowledged.push(token);
  });
  return acknowledged;
}

export function pendingRealtimeNodeIdsForMutations(mutations) {
  const result = new Set();
  if (!(mutations instanceof Map)) return result;
  for (const nodeIds of mutations.values()) {
    normalizedNodeIds(nodeIds).forEach((nodeId) => result.add(nodeId));
  }
  return result;
}

export function serializePendingRealtimeMutations(mutations) {
  if (!(mutations instanceof Map)) return [];
  return Array.from(mutations.entries()).flatMap(([token, nodeIds]) => {
    const normalizedToken = normalizedMutationToken(token);
    const normalizedIds = normalizedNodeIds(nodeIds);
    if (!normalizedToken || !normalizedIds.length) return [];
    const recordPatches = recordPatchesForMutationEntry(nodeIds);
    const patches = Object.fromEntries(normalizedIds.flatMap((nodeId) => {
      const patch = recordPatches.get(nodeId);
      return patch ? [[nodeId, patch]] : [];
    }));
    return [{
      token: normalizedToken,
      nodeIds: normalizedIds,
      ...(Object.keys(patches).length > 0 ? { patches } : {}),
    }];
  });
}

export function restorePendingRealtimeMutations(entries, legacyNodeIds = []) {
  const restored = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    registerPendingRealtimeMutation(
      restored,
      entry?.nodeIds,
      entry?.token,
      entry?.patches,
    );
  }
  if (!restored.size) {
    const legacyIds = normalizedNodeIds(legacyNodeIds);
    if (legacyIds.length) {
      registerPendingRealtimeMutation(
        restored,
        legacyIds,
        createRealtimeMutationToken('viewer-node-legacy-recovery'),
      );
    }
  }
  return restored;
}
