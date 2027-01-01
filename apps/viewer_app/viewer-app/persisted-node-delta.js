export const PERSISTED_NODE_DELTA_VERSION = 1;

const DELTA_MARKER = '__figmigPersistedNodeDelta';
const REMOVED_FIELDS = '__figmigRemovedFields';

function clone(value) {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value));
}

function jsonEquivalent(left, right) {
  if (Object.is(left, right)) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function isPersistedNodeDelta(value) {
  return isRecord(value) && Number(value[DELTA_MARKER]) === PERSISTED_NODE_DELTA_VERSION;
}

export function compactPersistedNodeRecord(baseline, current) {
  if (!isRecord(current) || !isRecord(baseline) || !String(current.id || '')) {
    return clone(current);
  }
  const delta = {
    id: String(current.id),
    type: String(current.type || baseline.type || ''),
    [DELTA_MARKER]: PERSISTED_NODE_DELTA_VERSION,
  };
  const removedFields = [];
  const fields = new Set([
    ...Object.keys(baseline),
    ...Object.keys(current),
  ]);
  fields.delete('id');
  fields.delete('type');
  fields.delete(DELTA_MARKER);
  fields.delete(REMOVED_FIELDS);
  fields.forEach((field) => {
    const hasCurrent = Object.prototype.hasOwnProperty.call(current, field)
      && typeof current[field] !== 'undefined';
    if (!hasCurrent) {
      if (Object.prototype.hasOwnProperty.call(baseline, field)) {
        removedFields.push(field);
      }
      return;
    }
    if (
      Object.prototype.hasOwnProperty.call(baseline, field)
      && jsonEquivalent(baseline[field], current[field])
    ) {
      return;
    }
    delta[field] = clone(current[field]);
  });
  if (current.type !== baseline.type) {
    delta.type = String(current.type || '');
  }
  if (removedFields.length) {
    delta[REMOVED_FIELDS] = removedFields;
  }
  return delta;
}

export function expandPersistedNodeRecord(persisted, baseline) {
  if (!isPersistedNodeDelta(persisted)) {
    return clone(persisted);
  }
  const expanded = isRecord(baseline) ? clone(baseline) : {};
  Object.entries(persisted).forEach(([field, value]) => {
    if (field === DELTA_MARKER || field === REMOVED_FIELDS) return;
    expanded[field] = clone(value);
  });
  const removedFields = Array.isArray(persisted[REMOVED_FIELDS])
    ? persisted[REMOVED_FIELDS]
    : [];
  removedFields.forEach((field) => {
    if (typeof field === 'string' && field && field !== 'id') {
      delete expanded[field];
    }
  });
  return expanded;
}
