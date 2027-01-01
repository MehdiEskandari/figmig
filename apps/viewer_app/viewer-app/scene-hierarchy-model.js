import { autoLayoutIsActive } from './auto-layout-advanced-utils.js';

const OWNER_DOCUMENT = 'document';
const OWNER_LOCAL = 'local';

export function sceneNodeKey(owner, id) {
  const normalizedOwner = owner === OWNER_LOCAL ? OWNER_LOCAL : OWNER_DOCUMENT;
  return id == null || id === '' ? '' : `${normalizedOwner}:${String(id)}`;
}

export function parseSceneNodeKey(key) {
  const value = String(key || '');
  const separator = value.indexOf(':');
  if (separator <= 0) return null;
  const owner = value.slice(0, separator);
  if (owner !== OWNER_DOCUMENT && owner !== OWNER_LOCAL) return null;
  const id = value.slice(separator + 1);
  return id ? { owner, id } : null;
}

function positionNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const match = /^idx:(\d+)$/i.exec(String(value || '').trim());
  return match ? Number(match[1]) : null;
}

function resolveLocalParentKey(item, pageId, documentById, localById) {
  const parentId = String(item?.parentId || '');
  if (!parentId || parentId === pageId) return '';
  const explicitOwner = item?.parentOwner === OWNER_LOCAL || item?.parentOwner === OWNER_DOCUMENT
    ? item.parentOwner
    : '';
  if (explicitOwner === OWNER_LOCAL && localById.has(parentId)) return sceneNodeKey(OWNER_LOCAL, parentId);
  if (explicitOwner === OWNER_DOCUMENT && documentById.has(parentId)) return sceneNodeKey(OWNER_DOCUMENT, parentId);
  // Preserve the existing legacy Layers behavior for an ambiguous collision.
  if (localById.has(parentId)) return sceneNodeKey(OWNER_LOCAL, parentId);
  if (documentById.has(parentId)) return sceneNodeKey(OWNER_DOCUMENT, parentId);
  return '';
}

function resolveDocumentParentKey(node, fallbackParentId, pageId, documentById, localById) {
  const parentId = String(node?.parentId || fallbackParentId || '');
  if (!parentId || parentId === pageId) return '';
  if (node?.parentOwner === OWNER_LOCAL && localById.has(parentId)) {
    return sceneNodeKey(OWNER_LOCAL, parentId);
  }
  if (node?.parentOwner === OWNER_DOCUMENT && documentById.has(parentId)) {
    return sceneNodeKey(OWNER_DOCUMENT, parentId);
  }
  if (documentById.has(parentId)) return sceneNodeKey(OWNER_DOCUMENT, parentId);
  if (localById.has(parentId)) return sceneNodeKey(OWNER_LOCAL, parentId);
  return '';
}

export function createSceneHierarchyModel(options = {}) {
  const pageId = String(options.pageId || '');
  const documentById = options.documentById instanceof Map
    ? options.documentById
    : new Map((options.documentNodes || []).filter(Boolean).map((node) => [node.id, node]));
  const documentChildrenByParent = options.documentChildrenByParent instanceof Map
    ? options.documentChildrenByParent
    : new Map();
  const localObjects = Array.isArray(options.localObjects) ? options.localObjects.filter(Boolean) : [];
  const localById = new Map(localObjects.map((item) => [item.id, item]));
  const recordsByKey = new Map();
  const childrenByKey = new Map();
  const roots = [];
  const buckets = new Map();
  const rootDocumentIds = Array.isArray(options.rootDocumentIds)
    ? options.rootDocumentIds.filter((id) => documentById.has(id))
    : [];

  // documentChildrenByParent contains the entire imported file. Build a
  // page-scoped document set before creating buckets so the DOCUMENT root and
  // sibling pages cannot leak into the active page's Layers tree. Explicit
  // pageId membership keeps document nodes reparented under local containers;
  // root traversal keeps legacy manifests whose descendants omit pageId.
  const scopedDocumentIds = new Set(rootDocumentIds);
  const pendingDocumentIds = rootDocumentIds.slice();
  while (pendingDocumentIds.length) {
    const parentId = pendingDocumentIds.pop();
    for (const childId of documentChildrenByParent.get(parentId) || []) {
      if (!documentById.has(childId) || scopedDocumentIds.has(childId)) continue;
      scopedDocumentIds.add(childId);
      pendingDocumentIds.push(childId);
    }
  }
  documentById.forEach((node, id) => {
    if (String(node?.pageId || '') === pageId) scopedDocumentIds.add(id);
  });
  const scopedDocumentById = new Map();
  scopedDocumentIds.forEach((id) => {
    const node = documentById.get(id);
    if (node) scopedDocumentById.set(id, node);
  });

  const addCandidate = (parentKey, candidate) => {
    const bucketKey = parentKey || '';
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
    buckets.get(bucketKey).push(candidate);
  };

  const documentParentIds = new Set([
    pageId,
    ...scopedDocumentIds,
    ...localById.keys(),
  ]);
  const registeredDocumentKeys = new Set();
  documentParentIds.forEach((parentId) => {
    const childIds = parentId === pageId && rootDocumentIds.length
      ? rootDocumentIds
      : (documentChildrenByParent.get(parentId) || []);
    childIds.forEach((id, index) => {
      if (!scopedDocumentIds.has(id)) return;
      const node = documentById.get(id);
      if (!node) return;
      const key = sceneNodeKey(OWNER_DOCUMENT, id);
      if (registeredDocumentKeys.has(key)) return;
      registeredDocumentKeys.add(key);
      const parentKey = resolveDocumentParentKey(node, parentId, pageId, scopedDocumentById, localById);
      recordsByKey.set(key, { key, owner: OWNER_DOCUMENT, id, record: node, parentKey });
      addCandidate(parentKey, {
        key,
        explicitPosition: positionNumber(node.parentPosition),
        fallbackPosition: index,
        legacyLocal: false,
        stableIndex: index,
      });
    });
  });

  // Some manifests omit a page children bucket. Ensure supplied roots exist.
  rootDocumentIds.forEach((id, index) => {
    const key = sceneNodeKey(OWNER_DOCUMENT, id);
    if (recordsByKey.has(key)) return;
    const node = documentById.get(id);
    if (!node) return;
    registeredDocumentKeys.add(key);
    recordsByKey.set(key, { key, owner: OWNER_DOCUMENT, id, record: node, parentKey: '' });
    addCandidate('', { key, explicitPosition: positionNumber(node.parentPosition), fallbackPosition: index, legacyLocal: false, stableIndex: index });
  });

  localObjects.forEach((item, index) => {
    if (pageId && item.pageId !== pageId) return;
    const key = sceneNodeKey(OWNER_LOCAL, item.id);
    const parentKey = resolveLocalParentKey(item, pageId, documentById, localById);
    recordsByKey.set(key, { key, owner: OWNER_LOCAL, id: item.id, record: item, parentKey });
    addCandidate(parentKey, {
      key,
      explicitPosition: positionNumber(item.parentPosition),
      fallbackPosition: index,
      legacyLocal: positionNumber(item.parentPosition) == null,
      stableIndex: index,
    });
  });

  buckets.forEach((candidates, parentKey) => {
    const explicit = candidates.filter((entry) => entry.explicitPosition != null);
    const legacy = candidates.filter((entry) => entry.explicitPosition == null);
    explicit.sort((left, right) => (
      left.explicitPosition - right.explicitPosition ||
      Number(left.legacyLocal) - Number(right.legacyLocal) ||
      left.stableIndex - right.stableIndex
    ));
    // Legacy locals historically painted above imported children. Keep that
    // deterministic fallback until the first structural mutation persists a
    // shared parentPosition.
    legacy.sort((left, right) => (
      Number(left.legacyLocal) - Number(right.legacyLocal) ||
      left.fallbackPosition - right.fallbackPosition
    ));
    const keys = explicit.concat(legacy).map((entry) => entry.key);
    if (parentKey) childrenByKey.set(parentKey, keys);
    else roots.push(...keys);
  });

  recordsByKey.forEach((_entry, key) => {
    if (!childrenByKey.has(key)) childrenByKey.set(key, []);
  });

  return {
    pageId,
    roots,
    recordsByKey,
    childrenByKey,
    entry(key) {
      return recordsByKey.get(key) || null;
    },
    childKeys(parentKey = '') {
      return parentKey ? (childrenByKey.get(parentKey) || []) : roots;
    },
    displayChildKeys(parentKey = '') {
      const childKeys = this.childKeys(parentKey);
      const parentRecord = parentKey ? recordsByKey.get(parentKey)?.record : null;
      return autoLayoutIsActive(parentRecord) ? childKeys.slice() : childKeys.slice().reverse();
    },
  };
}

export function createLiveSceneHierarchyView(model, resolveRecord) {
  if (!model?.entry || !model?.childKeys || typeof resolveRecord !== 'function') {
    return null;
  }
  return {
    pageId: model.pageId,
    entry(key) {
      const entry = model.entry(key);
      if (!entry) return null;
      const record = resolveRecord(entry.owner, entry.id, entry);
      return record ? { ...entry, record } : null;
    },
    childKeys(parentKey = '') {
      return model.childKeys(parentKey);
    },
  };
}

export function moveDisplayKey(displayKeys, key, displayIndex) {
  const source = Array.isArray(displayKeys) ? displayKeys.slice() : [];
  const originalIndex = source.indexOf(key);
  if (originalIndex < 0) return source;
  const without = source.filter((entry) => entry !== key);
  // Layers computes the slot against the list that still contains the source.
  // Adjust that raw slot before clamping to the shortened list; doing it after
  // clamping turns a move to the final slot into the penultimate slot.
  let rawIndex = Number.isFinite(displayIndex) ? displayIndex : 0;
  if (rawIndex > originalIndex) rawIndex -= 1;
  const insertAt = Math.max(0, Math.min(rawIndex, without.length));
  without.splice(insertAt, 0, key);
  return without;
}

function normalizedPosition(index) {
  return `idx:${String(Math.max(Number(index) || 0, 0)).padStart(8, '0')}`;
}

function cloneHierarchyMutationDraft(model) {
  const recordsByKey = new Map();
  for (const [key, entry] of model?.recordsByKey || []) {
    recordsByKey.set(key, {
      ...entry,
      record: entry?.record && typeof entry.record === 'object'
        ? { ...entry.record }
        : entry?.record,
    });
  }
  const childrenByKey = new Map();
  for (const [key, childKeys] of model?.childrenByKey || []) {
    childrenByKey.set(key, Array.isArray(childKeys) ? childKeys.slice() : []);
  }
  recordsByKey.forEach((_entry, key) => {
    if (!childrenByKey.has(key)) childrenByKey.set(key, []);
  });
  return {
    pageId: String(model?.pageId || ''),
    roots: Array.isArray(model?.roots) ? model.roots.slice() : [],
    recordsByKey,
    childrenByKey,
    changedKeys: new Set(),
    removedKeys: new Set(),
    removedEntries: new Map(),
  };
}

function mutationChildKeys(draft, parentKey = '') {
  return parentKey ? (draft.childrenByKey.get(parentKey) || []) : draft.roots;
}

function setMutationChildKeys(draft, parentKey, childKeys) {
  const nextKeys = Array.isArray(childKeys) ? childKeys.slice() : [];
  if (parentKey) draft.childrenByKey.set(parentKey, nextKeys);
  else draft.roots = nextKeys;
}

function shallowRecordChanged(left, right) {
  if (left === right) return false;
  const keys = new Set([...Object.keys(left || {}), ...Object.keys(right || {})]);
  for (const key of keys) {
    if (left?.[key] !== right?.[key]) return true;
  }
  return false;
}

function normalizedHierarchyRecord(entry, parentKey, pageId, index) {
  const record = entry?.record && typeof entry.record === 'object' ? entry.record : {};
  const parsedParent = parseSceneNodeKey(parentKey);
  const nextRecord = {
    ...record,
    parentId: parsedParent?.id || pageId || record.parentId || null,
    parentPosition: normalizedPosition(index),
    index,
  };
  if (entry?.owner === OWNER_LOCAL || parsedParent?.owner === OWNER_LOCAL || record.parentOwner) {
    nextRecord.parentOwner = parsedParent?.owner || OWNER_DOCUMENT;
  }
  return nextRecord;
}

function normalizeMutationSiblings(draft, parentKey = '') {
  const currentKeys = mutationChildKeys(draft, parentKey);
  const seen = new Set();
  const nextKeys = [];
  for (const key of currentKeys) {
    if (!key || seen.has(key) || !draft.recordsByKey.has(key)) continue;
    seen.add(key);
    nextKeys.push(key);
  }
  setMutationChildKeys(draft, parentKey, nextKeys);
  nextKeys.forEach((key, index) => {
    const entry = draft.recordsByKey.get(key);
    if (!entry) return;
    const nextRecord = normalizedHierarchyRecord(entry, parentKey, draft.pageId, index);
    if (entry.parentKey !== parentKey || shallowRecordChanged(entry.record, nextRecord)) {
      draft.recordsByKey.set(key, {
        ...entry,
        parentKey,
        record: nextRecord,
      });
      draft.changedKeys.add(key);
    }
  });
}

function hierarchyMutationResult(draft) {
  const changedKeys = Array.from(draft.changedKeys);
  const removedKeys = Array.from(draft.removedKeys);
  return {
    pageId: draft.pageId,
    roots: draft.roots,
    recordsByKey: draft.recordsByKey,
    childrenByKey: draft.childrenByKey,
    changed: changedKeys.length > 0 || removedKeys.length > 0,
    changedKeys,
    removedKeys,
    removedEntries: new Map(draft.removedEntries),
    entry(key) {
      return this.recordsByKey.get(key) || null;
    },
    childKeys(parentKey = '') {
      return parentKey ? (this.childrenByKey.get(parentKey) || []) : this.roots;
    },
    displayChildKeys(parentKey = '') {
      const childKeys = this.childKeys(parentKey);
      const parentRecord = parentKey ? this.recordsByKey.get(parentKey)?.record : null;
      return autoLayoutIsActive(parentRecord) ? childKeys.slice() : childKeys.slice().reverse();
    },
  };
}

function hierarchyBranchKeys(draft, rootKey) {
  if (!draft.recordsByKey.has(rootKey)) return [];
  const result = [];
  const seen = new Set();
  const stack = [rootKey];
  while (stack.length) {
    const key = stack.pop();
    if (!key || seen.has(key) || !draft.recordsByKey.has(key)) continue;
    seen.add(key);
    result.push(key);
    const childKeys = draft.childrenByKey.get(key) || [];
    for (let index = childKeys.length - 1; index >= 0; index -= 1) {
      stack.push(childKeys[index]);
    }
  }
  return result;
}

/**
 * Returns an immutable hierarchy copy whose mixed document/local siblings have
 * contiguous canonical positions under `parentKey`: paint order for freeform
 * parents and flow order for Auto Layout parents.
 */
export function normalizeMixedHierarchySiblings(model, parentKey = '') {
  const draft = cloneHierarchyMutationDraft(model);
  if (parentKey && !draft.recordsByKey.has(parentKey)) {
    return hierarchyMutationResult(draft);
  }
  normalizeMutationSiblings(draft, parentKey);
  return hierarchyMutationResult(draft);
}

/**
 * Reparents or reorders one owner-qualified key. `displayIndex` is measured in
 * the top-to-bottom Layers order. Canonical storage is bottom-to-top paint order
 * for freeform parents and structural flow order for Auto Layout parents.
 */
export function reparentMixedHierarchyKey(model, key, targetParentKey = '', displayIndex = 0) {
  const draft = cloneHierarchyMutationDraft(model);
  const entry = draft.recordsByKey.get(key);
  if (!entry || (targetParentKey && !draft.recordsByKey.has(targetParentKey)) || key === targetParentKey) {
    return hierarchyMutationResult(draft);
  }
  if (targetParentKey && hierarchyBranchKeys(draft, key).includes(targetParentKey)) {
    return hierarchyMutationResult(draft);
  }

  const sourceParentKey = entry.parentKey || '';
  const sourceSceneKeys = mutationChildKeys(draft, sourceParentKey);
  if (!sourceSceneKeys.includes(key)) return hierarchyMutationResult(draft);
  const sameParent = sourceParentKey === targetParentKey;
  const displayKeysForParent = (parentKey, sceneKeys) => {
    const parentRecord = parentKey ? draft.recordsByKey.get(parentKey)?.record : null;
    return autoLayoutIsActive(parentRecord) ? sceneKeys.slice() : sceneKeys.slice().reverse();
  };
  const sceneKeysForParent = (parentKey, displayKeys) => {
    const parentRecord = parentKey ? draft.recordsByKey.get(parentKey)?.record : null;
    return autoLayoutIsActive(parentRecord) ? displayKeys.slice() : displayKeys.slice().reverse();
  };
  if (sameParent) {
    const displayKeys = displayKeysForParent(sourceParentKey, sourceSceneKeys);
    const nextDisplayKeys = moveDisplayKey(displayKeys, key, displayIndex);
    if (nextDisplayKeys.every((candidate, index) => candidate === displayKeys[index])) {
      return hierarchyMutationResult(draft);
    }
    setMutationChildKeys(draft, sourceParentKey, sceneKeysForParent(sourceParentKey, nextDisplayKeys));
    normalizeMutationSiblings(draft, sourceParentKey);
    return hierarchyMutationResult(draft);
  }

  setMutationChildKeys(draft, sourceParentKey, sourceSceneKeys.filter((candidate) => candidate !== key));
  const targetDisplayKeys = displayKeysForParent(targetParentKey, mutationChildKeys(draft, targetParentKey));
  const insertAt = Math.max(0, Math.min(Number.isFinite(displayIndex) ? displayIndex : 0, targetDisplayKeys.length));
  targetDisplayKeys.splice(insertAt, 0, key);
  setMutationChildKeys(draft, targetParentKey, sceneKeysForParent(targetParentKey, targetDisplayKeys));
  draft.recordsByKey.set(key, { ...entry, parentKey: targetParentKey });
  draft.changedKeys.add(key);
  normalizeMutationSiblings(draft, sourceParentKey);
  normalizeMutationSiblings(draft, targetParentKey);
  return hierarchyMutationResult(draft);
}

/**
 * Reparents selected owner-qualified root branches as one Layers drag block.
 * Descendants of another selected branch are omitted so each record moves once.
 */
export function reparentMixedHierarchyKeys(model, keys, targetParentKey = '', displayIndex = 0) {
  const draft = cloneHierarchyMutationDraft(model);
  if (targetParentKey && !draft.recordsByKey.has(targetParentKey)) {
    return hierarchyMutationResult(draft);
  }
  const requestedKeys = [...new Set(Array.isArray(keys) ? keys : [])]
    .filter((key) => draft.recordsByKey.has(key));
  const requestedSet = new Set(requestedKeys);
  const rootKeys = requestedKeys.filter((key) => {
    let parentKey = draft.recordsByKey.get(key)?.parentKey || '';
    while (parentKey) {
      if (requestedSet.has(parentKey)) return false;
      parentKey = draft.recordsByKey.get(parentKey)?.parentKey || '';
    }
    return true;
  });
  if (!rootKeys.length) return hierarchyMutationResult(draft);
  if (rootKeys.some((key) => key === targetParentKey || hierarchyBranchKeys(draft, key).includes(targetParentKey))) {
    return hierarchyMutationResult(draft);
  }

  const displayKeysForParent = (parentKey, sceneKeys) => {
    const parentRecord = parentKey ? draft.recordsByKey.get(parentKey)?.record : null;
    return autoLayoutIsActive(parentRecord) ? sceneKeys.slice() : sceneKeys.slice().reverse();
  };
  const sceneKeysForParent = (parentKey, displayKeys) => {
    const parentRecord = parentKey ? draft.recordsByKey.get(parentKey)?.record : null;
    return autoLayoutIsActive(parentRecord) ? displayKeys.slice() : displayKeys.slice().reverse();
  };
  const displayRank = new Map();
  const visitedDisplayKeys = new Set();
  let nextRank = 0;
  const visitDisplay = (parentKey = '') => {
    const displayKeys = displayKeysForParent(parentKey, mutationChildKeys(draft, parentKey));
    for (const key of displayKeys) {
      if (visitedDisplayKeys.has(key)) continue;
      visitedDisplayKeys.add(key);
      if (!displayRank.has(key)) displayRank.set(key, nextRank++);
      visitDisplay(key);
    }
  };
  visitDisplay();
  rootKeys.sort((left, right) => (
    (displayRank.get(left) ?? Number.MAX_SAFE_INTEGER)
    - (displayRank.get(right) ?? Number.MAX_SAFE_INTEGER)
  ));

  const rawDisplayIndex = Number.isFinite(displayIndex) ? displayIndex : 0;
  const targetDisplayBefore = displayKeysForParent(
    targetParentKey,
    mutationChildKeys(draft, targetParentKey),
  );
  const removedBefore = rootKeys.reduce((count, key) => {
    const entry = draft.recordsByKey.get(key);
    const index = targetDisplayBefore.indexOf(key);
    return count + (entry?.parentKey === targetParentKey && index >= 0 && index < rawDisplayIndex ? 1 : 0);
  }, 0);
  const targetWithoutRoots = targetDisplayBefore.filter((key) => !rootKeys.includes(key));
  const insertAt = Math.max(0, Math.min(rawDisplayIndex - removedBefore, targetWithoutRoots.length));
  const nextTargetDisplay = targetWithoutRoots.slice();
  nextTargetDisplay.splice(insertAt, 0, ...rootKeys);
  if (
    rootKeys.every((key) => draft.recordsByKey.get(key)?.parentKey === targetParentKey)
    && nextTargetDisplay.length === targetDisplayBefore.length
    && nextTargetDisplay.every((key, index) => key === targetDisplayBefore[index])
  ) {
    return hierarchyMutationResult(draft);
  }

  const affectedParentKeys = new Set([targetParentKey]);
  for (const key of rootKeys) {
    const entry = draft.recordsByKey.get(key);
    const sourceParentKey = entry?.parentKey || '';
    affectedParentKeys.add(sourceParentKey);
    setMutationChildKeys(
      draft,
      sourceParentKey,
      mutationChildKeys(draft, sourceParentKey).filter((candidate) => candidate !== key),
    );
    draft.recordsByKey.set(key, { ...entry, parentKey: targetParentKey });
    draft.changedKeys.add(key);
  }
  setMutationChildKeys(draft, targetParentKey, sceneKeysForParent(targetParentKey, nextTargetDisplay));
  affectedParentKeys.forEach((parentKey) => normalizeMutationSiblings(draft, parentKey));
  return hierarchyMutationResult(draft);
}

const MIXED_HIERARCHY_ARRANGE_MODES = new Set([
  'bring-forward',
  'send-backward',
  'bring-to-front',
  'send-to-back',
]);

function arrangeMixedSiblingKeysForMode(sceneKeys, selectedKeys, mode) {
  const source = Array.isArray(sceneKeys) ? sceneKeys.slice() : [];
  const selectedSet = selectedKeys instanceof Set ? selectedKeys : new Set(selectedKeys || []);
  const members = source.filter((key) => selectedSet.has(key));
  if (!members.length || source.length < 2 || members.length === source.length) return source;
  const withoutMembers = source.filter((key) => !selectedSet.has(key));
  if (mode === 'bring-to-front') return [...withoutMembers, ...members];
  if (mode === 'send-to-back') return [...members, ...withoutMembers];
  if (mode === 'bring-forward') {
    const maxIndex = Math.max(...members.map((key) => source.indexOf(key)));
    if (maxIndex >= source.length - 1) return source;
    const nextSiblingKey = source[maxIndex + 1];
    const insertIndex = Math.max(withoutMembers.indexOf(nextSiblingKey) + 1, 0);
    const next = withoutMembers.slice();
    next.splice(insertIndex, 0, ...members);
    return next;
  }
  if (mode === 'send-backward') {
    const minIndex = Math.min(...members.map((key) => source.indexOf(key)));
    if (minIndex <= 0) return source;
    const previousSiblingKey = source[minIndex - 1];
    const insertIndex = Math.max(withoutMembers.indexOf(previousSiblingKey), 0);
    const next = withoutMembers.slice();
    next.splice(insertIndex, 0, ...members);
    return next;
  }
  return source;
}

/**
 * Arranges mixed-owner selections independently inside each sibling bucket.
 * Modes use scene-order semantics: the final key is visually frontmost.
 */
export function arrangeMixedHierarchyKeys(model, keys, mode) {
  const draft = cloneHierarchyMutationDraft(model);
  if (!MIXED_HIERARCHY_ARRANGE_MODES.has(mode)) return hierarchyMutationResult(draft);
  const requestedKeys = [...new Set(Array.isArray(keys) ? keys : [])]
    .filter((key) => draft.recordsByKey.has(key));
  const selectedByParent = new Map();
  for (const key of requestedKeys) {
    const parentKey = draft.recordsByKey.get(key)?.parentKey || '';
    if (!selectedByParent.has(parentKey)) selectedByParent.set(parentKey, new Set());
    selectedByParent.get(parentKey).add(key);
  }
  for (const [parentKey, selectedKeys] of selectedByParent) {
    const before = mutationChildKeys(draft, parentKey);
    const after = arrangeMixedSiblingKeysForMode(before, selectedKeys, mode);
    if (after.length === before.length && after.every((key, index) => key === before[index])) continue;
    setMutationChildKeys(draft, parentKey, after);
    normalizeMutationSiblings(draft, parentKey);
  }
  return hierarchyMutationResult(draft);
}

export function bringMixedHierarchyForward(model, keys) {
  return arrangeMixedHierarchyKeys(model, keys, 'bring-forward');
}

export function sendMixedHierarchyBackward(model, keys) {
  return arrangeMixedHierarchyKeys(model, keys, 'send-backward');
}

export function bringMixedHierarchyToFront(model, keys) {
  return arrangeMixedHierarchyKeys(model, keys, 'bring-to-front');
}

export function sendMixedHierarchyToBack(model, keys) {
  return arrangeMixedHierarchyKeys(model, keys, 'send-to-back');
}

/** Removes an owner-qualified branch, including mixed-owner descendants. */
export function deleteMixedHierarchyBranch(model, key) {
  const draft = cloneHierarchyMutationDraft(model);
  const entry = draft.recordsByKey.get(key);
  if (!entry) return hierarchyMutationResult(draft);
  const parentKey = entry.parentKey || '';
  const removedKeys = hierarchyBranchKeys(draft, key);
  const removedSet = new Set(removedKeys);
  setMutationChildKeys(
    draft,
    parentKey,
    mutationChildKeys(draft, parentKey).filter((candidate) => !removedSet.has(candidate)),
  );
  for (const removedKey of removedKeys) {
    const removedEntry = draft.recordsByKey.get(removedKey);
    if (removedEntry) draft.removedEntries.set(removedKey, removedEntry);
    draft.recordsByKey.delete(removedKey);
    draft.childrenByKey.delete(removedKey);
    draft.changedKeys.delete(removedKey);
    draft.removedKeys.add(removedKey);
  }
  normalizeMutationSiblings(draft, parentKey);
  return hierarchyMutationResult(draft);
}

/** Removes multiple owner-qualified branches as one immutable mutation. */
export function deleteMixedHierarchyBranches(model, keys) {
  const draft = cloneHierarchyMutationDraft(model);
  const requestedKeys = [...new Set((Array.isArray(keys) ? keys : []).filter((key) => draft.recordsByKey.has(key)))];
  const requestedSet = new Set(requestedKeys);
  const rootKeys = requestedKeys.filter((key) => {
    let parentKey = draft.recordsByKey.get(key)?.parentKey || '';
    const seen = new Set();
    while (parentKey && !seen.has(parentKey)) {
      if (requestedSet.has(parentKey)) return false;
      seen.add(parentKey);
      parentKey = draft.recordsByKey.get(parentKey)?.parentKey || '';
    }
    return true;
  });
  const affectedParentKeys = new Set();
  for (const key of rootKeys) {
    const entry = draft.recordsByKey.get(key);
    if (!entry) continue;
    const parentKey = entry.parentKey || '';
    const removedKeys = hierarchyBranchKeys(draft, key);
    const removedSet = new Set(removedKeys);
    setMutationChildKeys(
      draft,
      parentKey,
      mutationChildKeys(draft, parentKey).filter((candidate) => !removedSet.has(candidate)),
    );
    affectedParentKeys.add(parentKey);
    for (const removedKey of removedKeys) {
      const removedEntry = draft.recordsByKey.get(removedKey);
      if (removedEntry) draft.removedEntries.set(removedKey, removedEntry);
      draft.recordsByKey.delete(removedKey);
      draft.childrenByKey.delete(removedKey);
      draft.changedKeys.delete(removedKey);
      draft.removedKeys.add(removedKey);
    }
  }
  affectedParentKeys.forEach((parentKey) => normalizeMutationSiblings(draft, parentKey));
  return hierarchyMutationResult(draft);
}

/**
 * Removes selected containers while promoting each container's mixed children
 * into its exact scene-order slot. Independent and nested containers are
 * handled in one immutable mutation so multi-edit Ungroup stays atomic.
 */
export function promoteMixedHierarchyChildrenKeys(model, keys) {
  const draft = cloneHierarchyMutationDraft(model);
  const requestedKeys = [...new Set((Array.isArray(keys) ? keys : []).filter((key) => draft.recordsByKey.has(key)))];
  const affectedParentKeys = new Set();
  for (const key of requestedKeys) {
    const entry = draft.recordsByKey.get(key);
    if (!entry) continue;
    const parentKey = entry.parentKey || '';
    const parentSceneKeys = mutationChildKeys(draft, parentKey);
    const containerIndex = parentSceneKeys.indexOf(key);
    if (containerIndex < 0) continue;
    const promotedKeys = (draft.childrenByKey.get(key) || []).filter((childKey) => draft.recordsByKey.has(childKey));
    const nextParentKeys = parentSceneKeys.slice();
    nextParentKeys.splice(containerIndex, 1, ...promotedKeys);
    setMutationChildKeys(draft, parentKey, nextParentKeys);
    for (const childKey of promotedKeys) {
      const childEntry = draft.recordsByKey.get(childKey);
      if (!childEntry) continue;
      draft.recordsByKey.set(childKey, { ...childEntry, parentKey });
      draft.changedKeys.add(childKey);
    }
    draft.removedEntries.set(key, entry);
    draft.removedKeys.add(key);
    draft.changedKeys.delete(key);
    draft.recordsByKey.delete(key);
    draft.childrenByKey.delete(key);
    affectedParentKeys.add(parentKey);
  }
  affectedParentKeys.forEach((parentKey) => {
    if (!parentKey || draft.recordsByKey.has(parentKey)) {
      normalizeMutationSiblings(draft, parentKey);
    }
  });
  return hierarchyMutationResult(draft);
}

/** Removes one container and promotes its mixed children. */
export function promoteMixedHierarchyChildren(model, key) {
  return promoteMixedHierarchyChildrenKeys(model, [key]);
}
