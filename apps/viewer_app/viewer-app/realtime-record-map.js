import {
  applyPendingRealtimeNodePatch,
  pendingRealtimePatchesById,
} from './realtime-pending-mutations.js';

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

export function isSharedText(value) {
  return !!(
    value
    && typeof value === 'object'
    && typeof value.insert === 'function'
    && typeof value.delete === 'function'
    && typeof value.observe === 'function'
    && typeof value.toJSON === 'function'
    && typeof value.toString === 'function'
  );
}

export function textReplacementDelta(currentValue, nextValue) {
  const current = String(currentValue ?? '');
  const next = String(nextValue ?? '');
  let start = 0;
  const sharedLength = Math.min(current.length, next.length);
  while (start < sharedLength && current[start] === next[start]) {
    start += 1;
  }
  let suffixLength = 0;
  while (
    suffixLength < current.length - start
    && suffixLength < next.length - start
    && current[current.length - 1 - suffixLength] === next[next.length - 1 - suffixLength]
  ) {
    suffixLength += 1;
  }
  return {
    start,
    deleteCount: current.length - start - suffixLength,
    insert: next.slice(start, next.length - suffixLength),
  };
}

export function remapTextSelection(currentValue, nextValue, selectionStart, selectionEnd) {
  const current = String(currentValue ?? '');
  const next = String(nextValue ?? '');
  const delta = textReplacementDelta(current, next);
  const oldEnd = delta.start + delta.deleteCount;
  const newEnd = delta.start + delta.insert.length;
  const lengthDelta = next.length - current.length;
  const mapIndex = (candidate) => {
    const index = Math.max(0, Math.min(Number(candidate) || 0, current.length));
    if (index < delta.start) return index;
    if (index > oldEnd) return Math.max(0, Math.min(index + lengthDelta, next.length));
    return newEnd;
  };
  const start = mapIndex(selectionStart);
  const end = mapIndex(selectionEnd);
  return {
    start: Math.min(start, end),
    end: Math.max(start, end),
  };
}

export function applySharedTextValue(sharedText, nextValue) {
  if (!isSharedText(sharedText)) return false;
  const current = sharedText.toString();
  const next = String(nextValue ?? '');
  if (current === next) return false;
  const delta = textReplacementDelta(current, next);
  if (delta.deleteCount > 0) {
    sharedText.delete(delta.start, delta.deleteCount);
  }
  if (delta.insert) {
    sharedText.insert(delta.start, delta.insert);
  }
  return true;
}

function collaborativeTextFields(record, options) {
  if (typeof options.createText !== 'function') return new Set();
  const configured = typeof options.collaborativeTextFields === 'function'
    ? options.collaborativeTextFields(record)
    : options.collaborativeTextFields;
  if (configured && typeof configured[Symbol.iterator] === 'function') {
    return new Set(Array.from(configured, (field) => String(field)));
  }
  const nodeType = String(record?.type || record?.kind || '').trim().toUpperCase();
  if (nodeType !== 'TEXT') return new Set();
  if (typeof record.text === 'string') return new Set(['text']);
  return typeof record.characters === 'string' ? new Set(['characters']) : new Set();
}

function sharedTextForField(shared, field, fallbackValue, options) {
  const current = shared.get(field);
  if (isSharedText(current)) return current;
  const createText = options.createText;
  const nextText = typeof createText === 'function' ? createText() : null;
  if (!isSharedText(nextText)) return null;
  shared.set(field, nextText);
  const baseline = typeof current === 'string' ? current : String(fallbackValue ?? '');
  if (baseline) nextText.insert(0, baseline);
  return nextText;
}

export function isSharedRecordMap(value) {
  return !!(
    value
    && typeof value === 'object'
    && typeof value.get === 'function'
    && typeof value.set === 'function'
    && typeof value.delete === 'function'
    && typeof value.forEach === 'function'
    && typeof value.toJSON === 'function'
  );
}

export function sharedRecordToPlain(value) {
  if (value == null) return value;
  if (isSharedRecordMap(value)) {
    return jsonClone(value.toJSON());
  }
  return jsonClone(value);
}

export function writeSharedRecord(rootMap, key, nextRecord, options = {}) {
  if (!rootMap || !key || typeof rootMap.set !== 'function') {
    return null;
  }
  if (nextRecord == null) {
    rootMap.set(key, null);
    return null;
  }
  const clone = jsonClone(nextRecord);
  if (!clone || typeof clone !== 'object' || Array.isArray(clone)) {
    return null;
  }

  const textFields = collaborativeTextFields(clone, options);

  let shared = rootMap.get(key);
  if (!isSharedRecordMap(shared)) {
    const createMap = options.createMap;
    shared = typeof createMap === 'function' ? createMap() : null;
    if (!isSharedRecordMap(shared)) {
      rootMap.set(key, clone);
      return clone;
    }
    rootMap.set(key, shared);
  }

  const nextKeys = new Set(Object.keys(clone));
  const existingKeys = [];
  shared.forEach((_value, field) => existingKeys.push(field));
  existingKeys.forEach((field) => {
    if (!nextKeys.has(field)) {
      shared.delete(field);
    }
  });
  Object.entries(clone).forEach(([field, value]) => {
    if (textFields.has(field) && typeof value === 'string') {
      const sharedText = sharedTextForField(shared, field, value, options);
      if (sharedText) {
        applySharedTextValue(sharedText, value);
        return;
      }
    }
    if (!jsonEquivalent(shared.get(field), value)) {
      shared.set(field, jsonClone(value));
    }
  });
  return shared;
}

// Local document-state persistence predates the realtime delta map. On the
// first connected boot, recover only records the server does not already
// own; an existing remote value or tombstone always wins over stale browser
// storage. The caller wraps this in one untracked Yjs transaction so the
// recovery becomes durable without polluting the user's undo stack.
export function seedMissingSharedRecords(rootMap, entries, options = {}) {
  if (
    !rootMap
    || typeof rootMap.has !== 'function'
    || typeof rootMap.set !== 'function'
  ) {
    return [];
  }
  const source = entries instanceof Map ? entries.entries() : entries;
  if (!source || typeof source[Symbol.iterator] !== 'function') {
    return [];
  }
  const written = [];
  for (const entry of source) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const key = String(entry[0] || '').trim();
    if (!key || rootMap.has(key)) continue;
    writeSharedRecord(rootMap, key, entry[1], options);
    written.push(key);
  }
  return written;
}

// Durable offline edits are different from ordinary browser-restored state:
// the outbox has not acknowledged them yet, so replay only the explicitly
// pending record ids on top of the remote snapshot. Non-pending remote values
// keep the same server-wins behavior as seedMissingSharedRecords().
export function replayPendingSharedRecords(rootMap, entries, pendingKeys, options = {}) {
  if (!rootMap || typeof rootMap.set !== 'function') {
    return [];
  }
  const source = entries instanceof Map ? entries.entries() : entries;
  if (!source || typeof source[Symbol.iterator] !== 'function') {
    return [];
  }
  const pending = pendingKeys instanceof Set
    ? pendingKeys
    : new Set(Array.isArray(pendingKeys) ? pendingKeys : []);
  if (!pending.size) {
    return [];
  }
  const patches = pendingRealtimePatchesById(options.pendingMutations, pending);
  const written = [];
  for (const entry of source) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const key = String(entry[0] || '').trim();
    if (!key || !pending.has(key)) continue;
    const pendingPatch = patches.get(key);
    const nextRecord = pendingPatch
      ? applyPendingRealtimeNodePatch(
          typeof rootMap.has === 'function' && rootMap.has(key)
            ? sharedRecordToPlain(rootMap.get(key))
            : undefined,
          entry[1],
          pendingPatch,
        )
      : entry[1];
    if (
      typeof rootMap.has === 'function'
      && rootMap.has(key)
      && jsonEquivalent(sharedRecordToPlain(rootMap.get(key)), nextRecord)
    ) {
      continue;
    }
    writeSharedRecord(rootMap, key, nextRecord, options);
    written.push(key);
  }
  return written;
}

export function sharedRecordKeysFromEvents(events, rootMap) {
  const keys = new Set();
  for (const event of events || []) {
    const path = Array.isArray(event?.path) ? event.path : [];
    if (path.length > 0 && path[0] != null) {
      keys.add(String(path[0]));
      continue;
    }
    if (event?.target !== rootMap && path.length === 0) {
      continue;
    }
    if (!event?.keys) continue;
    for (const [key] of event.keys.entries()) {
      if (key != null) keys.add(String(key));
    }
  }
  return keys;
}
