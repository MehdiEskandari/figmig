import {
  compactPersistedNodeRecord,
  expandPersistedNodeRecord,
} from './persisted-node-delta.js';

export const HISTORY_RELOAD_STATE_VERSION = 1;

// Re-saving restored history must not expand and retain one complete document
// per undo entry. Weak ownership lets discarded history release its records.
const lazyHistoryStorageRecords = new WeakMap();

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function recordSignature(value) {
  return JSON.stringify(value || null);
}

function recordsById(records) {
  return new Map(
    (Array.isArray(records) ? records : [])
      .filter((record) => typeof record?.id === 'string' && record.id)
      .map((record) => [record.id, record]),
  );
}

function compactNodeCollection(nodes, baselineNodes, changedNodeIds = null) {
  const currentById = recordsById(nodes);
  const baselineById = recordsById(baselineNodes);
  const addedNodes = [];
  const updatedNodes = [];
  const removedNodeIds = [];

  const trackedNodeIds = Array.isArray(changedNodeIds)
    ? [...new Set(changedNodeIds.filter((nodeId) => typeof nodeId === 'string' && nodeId))]
    : null;
  const candidateNodeIds = trackedNodeIds || [
    ...new Set([...currentById.keys(), ...baselineById.keys()]),
  ];
  candidateNodeIds.forEach((nodeId) => {
    const node = currentById.get(nodeId);
    const baseline = baselineById.get(nodeId);
    if (node && !baseline) {
      addedNodes.push(clone(node));
    } else if (!node && baseline) {
      removedNodeIds.push(nodeId);
    } else if (node && baseline && recordSignature(node) !== recordSignature(baseline)) {
      updatedNodes.push(compactPersistedNodeRecord(baseline, node));
    }
  });
  return { addedNodes, updatedNodes, removedNodeIds };
}

function expandNodeCollection(documentState, baselineNodes) {
  const removed = new Set(
    Array.isArray(documentState?.removedNodeIds)
      ? documentState.removedNodeIds.filter((nodeId) => typeof nodeId === 'string' && nodeId)
      : [],
  );
  const updates = recordsById(documentState?.updatedNodes);
  const expanded = [];
  const seen = new Set();
  for (const baseline of Array.isArray(baselineNodes) ? baselineNodes : []) {
    if (!baseline?.id || removed.has(baseline.id) || seen.has(baseline.id)) {
      continue;
    }
    const persisted = updates.get(baseline.id);
    expanded.push(persisted
      ? expandPersistedNodeRecord(persisted, baseline)
      : clone(baseline));
    seen.add(baseline.id);
  }
  for (const added of Array.isArray(documentState?.addedNodes) ? documentState.addedNodes : []) {
    if (!added?.id || removed.has(added.id) || seen.has(added.id)) {
      continue;
    }
    expanded.push(clone(added));
    seen.add(added.id);
  }
  return expanded;
}

function compactPageCollection(pages, baselinePages) {
  const current = Array.isArray(pages) ? pages : [];
  const currentById = recordsById(current);
  const baselineById = recordsById(baselinePages);
  const changedPages = [];
  const removedPageIds = [];

  currentById.forEach((page, pageId) => {
    const baseline = baselineById.get(pageId);
    if (!baseline || recordSignature(page) !== recordSignature(baseline)) {
      changedPages.push(clone(page));
    }
  });
  baselineById.forEach((_page, pageId) => {
    if (!currentById.has(pageId)) {
      removedPageIds.push(pageId);
    }
  });
  return {
    order: current.map((page) => page?.id).filter(Boolean),
    changedPages,
    removedPageIds,
  };
}

function expandPageCollection(pageState, baselinePages) {
  const removed = new Set(
    Array.isArray(pageState?.removedPageIds)
      ? pageState.removedPageIds.filter((pageId) => typeof pageId === 'string' && pageId)
      : [],
  );
  const changed = recordsById(pageState?.changedPages);
  const pages = recordsById(baselinePages);
  changed.forEach((page, pageId) => pages.set(pageId, page));
  removed.forEach((pageId) => pages.delete(pageId));

  const expanded = [];
  const seen = new Set();
  for (const pageId of Array.isArray(pageState?.order) ? pageState.order : []) {
    const page = pages.get(pageId);
    if (!page || seen.has(pageId)) {
      continue;
    }
    expanded.push(clone(page));
    seen.add(pageId);
  }
  pages.forEach((page, pageId) => {
    if (!seen.has(pageId)) {
      expanded.push(clone(page));
    }
  });
  return expanded;
}

export function compactHistorySnapshot(snapshot, baseline = {}) {
  if (!snapshot || typeof snapshot !== 'object') {
    return null;
  }
  const compactLazyRecord = lazyHistoryStorageRecords.get(snapshot);
  if (compactLazyRecord) return compactLazyRecord();
  const snapshotNodes = snapshot.nodes;
  if (!Array.isArray(snapshotNodes)) {
    return {
      storageKind: 'direct',
      snapshot: clone(snapshot),
    };
  }
  // Exclude the heavy collections before cloning, rather than allocating a
  // second document only to delete it from the metadata immediately afterward.
  const { nodes: _nodes, pages: snapshotPages, ...metadata } = snapshot;
  const resolvedBaseline = typeof baseline === 'function' ? baseline() : baseline;
  return {
    storageKind: 'baseline-delta',
    metadata: clone(metadata),
    documentState: compactNodeCollection(
      snapshotNodes,
      resolvedBaseline.nodes,
      Array.isArray(snapshot.persistedDocumentChangedNodeIds)
        ? snapshot.persistedDocumentChangedNodeIds
        : null,
    ),
    pageState: compactPageCollection(snapshotPages, resolvedBaseline.pages),
  };
}

export function expandHistorySnapshot(record, baseline = {}) {
  if (!record || typeof record !== 'object') {
    return null;
  }
  if (record.storageKind === 'direct') {
    return record.snapshot && typeof record.snapshot === 'object'
      ? clone(record.snapshot)
      : null;
  }
  if (record.storageKind !== 'baseline-delta' || !record.metadata) {
    return null;
  }
  return {
    ...clone(record.metadata),
    nodes: expandNodeCollection(record.documentState, baseline.nodes),
    pages: expandPageCollection(record.pageState, baseline.pages),
  };
}

export function lazyHistorySnapshot(record, baseline = {}) {
  let expanded = null;
  const source = record && typeof record === 'object' ? record : null;
  const peek = source?.storageKind === 'baseline-delta'
    ? source.metadata
    : source?.storageKind === 'direct'
      ? source.snapshot
      : null;
  const materialize = () => {
    if (!expanded) {
      expanded = expandHistorySnapshot(source, typeof baseline === 'function' ? baseline() : baseline);
    }
    return expanded;
  };
  const target = {};
  const proxy = new Proxy(target, {
    get(_target, property) {
      if (property === '__figmigLazyHistoryRecord') return true;
      if (property === '__figmigMaterializeHistoryRecord') return materialize;
      if (property === 'toJSON') return () => materialize();
      if (property === Symbol.toStringTag) return 'Object';
      if (expanded) return expanded[property];
      if (peek && Object.prototype.hasOwnProperty.call(peek, property)) {
        return peek[property];
      }
      if (source?.storageKind === 'baseline-delta' && property !== 'nodes' && property !== 'pages') {
        return peek?.[property];
      }
      return materialize()?.[property];
    },
    has(_target, property) {
      return !!(
        (peek && Object.prototype.hasOwnProperty.call(peek, property))
        || (materialize() && property in expanded)
      );
    },
    ownKeys() {
      return Reflect.ownKeys(materialize() || {});
    },
    getOwnPropertyDescriptor(_target, property) {
      const value = materialize();
      if (!value || !Object.prototype.hasOwnProperty.call(value, property)) {
        return undefined;
      }
      return {
        configurable: true,
        enumerable: true,
        writable: true,
        value: value[property],
      };
    },
    set(_target, property, value) {
      const snapshot = materialize();
      if (!snapshot) return false;
      snapshot[property] = value;
      return true;
    },
  });
  lazyHistoryStorageRecords.set(proxy, () => expanded
    ? compactHistorySnapshot(expanded, baseline)
    : clone(source));
  return proxy;
}

export function readHistoryReloadCursor(value, limit = 100) {
  if (
    !value
    || typeof value !== 'object'
    || Number(value.version) !== HISTORY_RELOAD_STATE_VERSION
    || !Array.isArray(value.undo)
    || !Array.isArray(value.redo)
  ) {
    return null;
  }
  const boundedLimit = Math.max(1, Math.min(Number(limit) || 100, 100));
  return {
    undoRecords: value.undo.slice(-boundedLimit),
    redoRecords: value.redo.slice(-boundedLimit),
    current: value.current && typeof value.current === 'object'
      ? clone(value.current)
      : null,
  };
}

export function historyReloadStateForStorage(history, current, baseline = {}, limit = 100) {
  const boundedLimit = Math.max(1, Math.min(Number(limit) || 100, 100));
  let resolvedBaseline;
  const getBaseline = () => {
    if (!resolvedBaseline) {
      resolvedBaseline = typeof baseline === 'function' ? baseline() : baseline;
    }
    return resolvedBaseline;
  };
  const compactStack = (snapshots) => (
    (Array.isArray(snapshots) ? snapshots : [])
      .slice(-boundedLimit)
      .map((snapshot) => compactHistorySnapshot(snapshot, getBaseline))
      .filter(Boolean)
  );
  return {
    version: HISTORY_RELOAD_STATE_VERSION,
    undo: compactStack(history?.undo),
    redo: compactStack(history?.redo),
    current: clone(current || null),
  };
}

export function readHistoryReloadState(value, baseline = {}, limit = 100) {
  const cursor = readHistoryReloadCursor(value, limit);
  if (!cursor) {
    return null;
  }
  const restoreStack = (records) => (
    records
      .map((record) => lazyHistorySnapshot(record, baseline))
      .filter(Boolean)
  );
  return {
    undo: restoreStack(cursor.undoRecords),
    redo: restoreStack(cursor.redoRecords),
    current: cursor.current,
  };
}
