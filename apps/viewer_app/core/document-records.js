export function cloneNodeRecord(node) {
  return node ? JSON.parse(JSON.stringify(node)) : node;
}
export function persistenceComparableValue(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => persistenceComparableValue(entry));
  }
  if (value && typeof value === 'object') {
    const comparable = {};
    Object.keys(value).sort().forEach((key) => {
      if (typeof value[key] === 'undefined') {
        return;
      }
      comparable[key] = persistenceComparableValue(value[key]);
    });
    return comparable;
  }
  return value;
}

export function persistenceSignature(value) {
  return JSON.stringify(persistenceComparableValue(value));
}

export function documentRecordsEquivalent(left, right) {
  if (left === right) {
    return true;
  }
  if (!left || !right) {
    return false;
  }
  try {
    return persistenceSignature(left) === persistenceSignature(right);
  } catch (_error) {
    return false;
  }
}

export function clonePageRecord(page) {
  return page ? JSON.parse(JSON.stringify(page)) : page;
}

export function normalizedPageBounds(bounds) {
  return {
    x: Number.isFinite(Number(bounds?.x)) ? Number(bounds.x) : 0,
    y: Number.isFinite(Number(bounds?.y)) ? Number(bounds.y) : 0,
    w: Number.isFinite(Number(bounds?.w)) ? Number(bounds.w) : 1440,
    h: Number.isFinite(Number(bounds?.h)) ? Number(bounds.h) : 1024,
  };
}
