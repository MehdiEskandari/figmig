import {
  detachedInstanceRootWithPlacementFields,
} from './component-detach-root-fields.js';

const DETACHED_INSTANCE_RUNTIME_FIELDS = Object.freeze([
  'sourceNodeId',
  'originInstanceId',
  'prototypePlaybackInstanceId',
  'prototypePlaybackInstanceSymbolId',
  'prototypePlaybackScrollAncestorIds',
  'prototypePlaybackFixedContainerIds',
  'prototypePlaybackPositionOwnerIds',
  'prototypePlaybackScrollTranslated',
  'virtualOrderPath',
  'overridePath',
  'virtualSymbolRoot',
  'instanceBoxPaintVisible',
  'instanceEffectiveOpacity',
  'instanceDerivedWorldTransform',
  'clipRects',
  'visibleRect',
]);

const DETACHED_OUTER_COMPONENT_REFERENCE_FIELDS = Object.freeze([
  'componentPropRefs',
  'componentPropertyReferences',
]);

const DETACHED_ROOT_COMPONENT_FIELDS = Object.freeze([
  'symbolId',
  'componentPropAssignments',
  'componentPropDefs',
  'componentPropValues',
  'instanceOverrides',
  'instanceDerived',
  'instanceDerivedData',
  'variantProps',
  'variantProperties',
  'componentSetId',
  'overriddenSymbolId',
]);

function cloneValue(value) {
  if (Array.isArray(value)) {
    return value.map(cloneValue);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)]),
    );
  }
  return value;
}

function normalizedEntryPath(entry) {
  if (Array.isArray(entry?.path)) {
    return entry.path.map(String).filter(Boolean);
  }
  return String(entry?.pathKey || '').split('/').filter(Boolean);
}

function pathStartsWith(path, prefix) {
  return prefix.every((segment, index) => path[index] === segment);
}

export function stripDetachedInstanceRuntimeFields(record) {
  DETACHED_INSTANCE_RUNTIME_FIELDS.forEach((field) => {
    delete record[field];
  });
  return record;
}

export function stripDetachedOuterComponentMetadata(record, { root = false } = {}) {
  DETACHED_OUTER_COMPONENT_REFERENCE_FIELDS.forEach((field) => {
    delete record[field];
  });
  if (root) {
    DETACHED_ROOT_COMPONENT_FIELDS.forEach((field) => {
      delete record[field];
    });
  }
  return record;
}

export function detachedNestedInstanceEntries(entries, baseOverridePath, symbolId) {
  const basePath = (baseOverridePath || []).map(String).filter(Boolean);
  return Array.from(entries?.values?.() || entries || []).flatMap((entry) => {
    const fullPath = normalizedEntryPath(entry);
    if (!pathStartsWith(fullPath, basePath)) {
      return [];
    }
    const localPath = fullPath.slice(basePath.length);
    const rebasedPath = localPath.length ? localPath : [String(symbolId || '')].filter(Boolean);
    if (!rebasedPath.length) {
      return [];
    }
    return [{
      ...cloneValue(entry),
      path: rebasedPath,
      pathKey: rebasedPath.join('/'),
    }];
  });
}

export function detachedNestedInstanceWithResolvedData(
  record,
  nestedInstanceData,
  baseOverridePath,
) {
  if (!record || record.type !== 'INSTANCE' || !record.symbolId) {
    return record;
  }
  const next = stripDetachedOuterComponentMetadata(record);
  next.instanceOverrides = detachedNestedInstanceEntries(
    nestedInstanceData?.overrideByPath,
    baseOverridePath,
    next.symbolId,
  );
  next.instanceDerived = detachedNestedInstanceEntries(
    nestedInstanceData?.derivedByPath,
    baseOverridePath,
    next.symbolId,
  );
  delete next.instanceDerivedData;
  return next;
}

export function detachedRecordsFromMaterializedInstance({
  instance,
  materialized,
  createNodeId,
  masterName = '',
}) {
  if (!instance || !Array.isArray(materialized) || typeof createNodeId !== 'function') {
    return [];
  }
  const root = materialized.find((entry) => entry?.virtualSymbolRoot)
    || materialized[0]
    || null;
  if (!root?.id) {
    return [];
  }

  const idMap = new Map([[String(root.id), String(instance.id)]]);
  materialized.forEach((entry) => {
    if (!entry?.id || entry === root) return;
    idMap.set(String(entry.id), createNodeId());
  });
  const rootChildCount = materialized.filter((entry) => (
    entry !== root && String(entry?.parentId || '') === String(root.id)
  )).length;

  return materialized.map((entry) => {
    const isRoot = entry === root;
    const next = stripDetachedInstanceRuntimeFields(cloneValue(entry));
    next.id = idMap.get(String(entry.id));
    next.pageId = instance.pageId;
    next.parentId = isRoot
      ? instance.parentId
      : (idMap.get(String(entry.parentId || '')) || instance.id);
    if (!isRoot) {
      return stripDetachedOuterComponentMetadata(next);
    }

    next.type = 'FRAME';
    next.kind = 'FRAME';
    next.name = String(
      instance.name
      || masterName
      || 'Detached instance',
    ).replace(/\s+Instance$/i, '') || 'Detached instance';
    next.parentPosition = instance.parentPosition;
    next.index = instance.index;
    next.x = instance.x;
    next.y = instance.y;
    next.width = instance.width;
    next.height = instance.height;
    next.localWidth = instance.localWidth ?? instance.width;
    next.localHeight = instance.localHeight ?? instance.height;
    next.localTransform = cloneValue(instance.localTransform);
    next.absoluteTransform = cloneValue(instance.absoluteTransform);
    next.rotation = instance.rotation;
    next.visible = instance.visible !== false;
    next.locked = instance.locked === true;
    next.childCount = rootChildCount;
    const scrollDirection = instance.scrollDirection ?? next.scrollDirection;
    const scrollBehavior = instance.scrollBehavior ?? next.scrollBehavior;
    if (scrollDirection === undefined) {
      delete next.scrollDirection;
    } else {
      next.scrollDirection = scrollDirection;
    }
    if (scrollBehavior === undefined) {
      delete next.scrollBehavior;
    } else {
      next.scrollBehavior = scrollBehavior;
    }
    next.prototypeInteractions = cloneValue(
      instance.prototypeInteractions ?? next.prototypeInteractions ?? [],
    );
    return detachedInstanceRootWithPlacementFields(
      stripDetachedOuterComponentMetadata(next, { root: true }),
      instance,
    );
  });
}
