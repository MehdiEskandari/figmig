import { INSPECTOR_STROKE_RECORD_FIELDS } from './inspector-stroke-local-record.js';

const allowed = new Set(INSPECTOR_STROKE_RECORD_FIELDS);
const copy = value => value && typeof value === 'object' ? structuredClone(value) : value;
const paintFields = ['strokePaint', 'strokePaints'];
const signature = draft => JSON.stringify([...INSPECTOR_STROKE_RECORD_FIELDS, ...paintFields]
  .map(field => [field, Object.hasOwn(draft, field), draft[field]]));

/** Explicit active-Pen companion to the ordinary complete-record owner.
 * Captures the original draft, point array/content, provisional identity and
 * interaction; the shared record transaction separately guards/ACKs record
 * successors and owns history. No selection lookup or extra history lives here.
 *
 * mirror is called ONLY from the native silent install's beforeAcknowledge,
 * after its planned local successor is installed. It mirrors the exact owned
 * Stroke fields into this draft, then the ordinary kernel ACKs the whole batch.
 * rollback restores the captured draft field presence, never a new draft or
 * newer point list. The native terminal must release the same lease. */
export function createInspectorStrokePenLease({ getDraft, readLocal, scopeCurrent }) {
  for (const port of [getDraft, readLocal, scopeCurrent]) if (typeof port !== 'function') throw new TypeError('Pen Stroke requires actual draft, local and scope ports');
  return function capture(selection) {
    if (!scopeCurrent() || selection?.entries?.length !== 1 || selection.primary !== selection.entries[0]) return null;
    const entry = selection.primary, draft = getDraft(), record = readLocal(entry.sourceId);
    if (entry.owner !== 'local' || record !== entry.record || record?.kind !== 'pen' || entry.locked || entry.layerVirtual
      || draft?.tool !== 'pen' || draft.freehand === true || draft.localObjectId !== record.id || draft.pageId !== record.pageId
      || !Array.isArray(draft.points) || !draft.points.length) return null;
    const points = draft.points, pointSignature = JSON.stringify(points), interaction = draft.interactionId;
    const captureFields = () => new Map([...INSPECTOR_STROKE_RECORD_FIELDS, ...paintFields].map(field => [field,
      { present: Object.hasOwn(draft, field), value: copy(draft[field]) }]));
    let original = captureFields();
    let expected = signature(draft), retired = false;
    function current() {
      if (retired || !scopeCurrent() || getDraft() !== draft || draft.tool !== 'pen' || draft.freehand === true
        || draft.localObjectId !== record.id || draft.pageId !== record.pageId || draft.interactionId !== interaction
        || draft.points !== points || JSON.stringify(draft.points) !== pointSignature || signature(draft) !== expected) {
        retired = true;return false;
      }
      return true;
    }
    function mirror(next, fields, { rollback = false } = {}) {
      if (!current() || next?.id !== record.id || next.pageId !== record.pageId || next.kind !== 'pen'
        || readLocal(record.id) !== next || !Array.isArray(fields) || fields.some(field => !allowed.has(field))) return false;
      const names = new Set(fields);
      if (names.has('strokes')) paintFields.forEach(field => names.add(field));
      for (const field of names) {
        if (rollback) {
          const previous = original.get(field);
          if (previous.present) draft[field] = copy(previous.value);else delete draft[field];
        } else if (field === 'strokePaint') {
          if (next.strokes?.length) draft.strokePaint = copy(next.strokes[0]);else delete draft.strokePaint;
        } else if (field === 'strokePaints') {
          draft.strokePaints = copy(next.strokes || []);
        } else if (Object.hasOwn(next, field) && next[field] !== undefined) draft[field] = copy(next[field]);
        else delete draft[field];
      }
      expected = signature(draft);return current();
    }
    return Object.freeze({ draft, sourceId: record.id, isCurrent: current, mirror,
      checkpoint() { if (!current()) return false;original = captureFields();return true; },
      release() { retired = true; } });
  };
}
