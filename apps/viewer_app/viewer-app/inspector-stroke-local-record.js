export const INSPECTOR_STROKE_RECORD_FIELDS = Object.freeze(['strokeWeight', 'strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight',
  'strokeSideMode', 'strokeAlign', 'strokeStartCap', 'strokeEndCap', 'strokeCap', 'strokeEndpointCustomized',
  'strokeJoin', 'strokeDashCap', 'strokeType', 'strokeStyleMode', 'dashPattern', 'miterLimit',
  'strokeDynamicFrequency', 'strokeDynamicWiggle', 'strokeDynamicSmoothen', 'strokeBrush', 'strokeBrushDirection',
  'strokeBrushGap', 'strokeBrushWiggle', 'strokeBrushSizeJitter', 'strokeBrushAngularJitter', 'strokeBrushRotation',
  'strokeWidthProfile', 'strokeWidthProfileFlipped', 'brushPreset', 'variableBindings',
  'strokes', 'strokeStyleRef', 'strokeStyleName']);
const fields = new Set(INSPECTOR_STROKE_RECORD_FIELDS);
const copy = value => value && typeof value === 'object' ? structuredClone(value) : value;
const present = (record, field) => Object.hasOwn(record, field) && record[field] !== undefined;

/** Bounded Stroke-only overlay. The receiver still owns identity, geometry,
 * points, hierarchy and non-Stroke metadata. Absence is intentional, not a
 * request to retain a stale normalized default. */
export function copyInspectorStrokeRecordFields(source, destination, ownedFields = INSPECTOR_STROKE_RECORD_FIELDS) {
  if (!source || !destination || !Array.isArray(ownedFields) || ownedFields.some(field => !fields.has(field))) return null;
  const next = { ...destination };
  for (const field of ownedFields) {
    if (present(source, field)) next[field] = copy(source[field]);else delete next[field];
  }
  return next;
}

/** Finalization keeps the native builder's geometry and applies only the
 * matching provisional path's authored Stroke fields. The caller captures the
 * provisional identity before clearing its draft; this helper never reselects. */
export function finalizedInspectorStrokePenRecord(built, provisional) {
  return built?.kind === 'pen' && provisional?.kind === 'pen' && built.pageId === provisional.pageId
    ? copyInspectorStrokeRecordFields(provisional, built) : built;
}

/** Existing local projection/normalizer remain authoritative. Overlay only
 * Stroke metadata omitted by the generic inspector projection/converter.
 * Geometry is never copied from a synthetic local Inspector box; the native
 * solver separately supplies solved local records when reflow is required. */
export function createInspectorStrokeLocalRecord({ projectLocal, normalizeLocal, convertLocal }) {
  for (const port of [projectLocal, normalizeLocal, convertLocal]) if (typeof port !== 'function') throw new TypeError('Stroke local records require native ports');
  return Object.freeze({
    read(record) {
      const node = projectLocal(record);if (!node) return null;
      const next = { ...node };
      for (const field of fields) if (present(record, field)) next[field] = copy(record[field]);
      return next;
    },
    write(record, draft, ownedFields) {
      if (!record || !draft || draft.sourceLocalObjectId !== record.id || draft.pageId !== record.pageId
        || !Array.isArray(ownedFields) || ownedFields.some(field => !fields.has(field))) return null;
      const candidate = { ...record }, owned = [...new Set(ownedFields)];
      for (const field of owned) {
        if (field === 'brushPreset') continue;
        if (present(draft, field)) candidate[field] = copy(draft[field]);else delete candidate[field];
      }
      // The existing converter owns the Draw brush name -> tool preset ID map.
      if (owned.includes('brushPreset')) {
        const converted = convertLocal(record, draft);if (!converted) return null;
        if (present(converted, 'brushPreset')) candidate.brushPreset = converted.brushPreset;else delete candidate.brushPreset;
      }
      const normalized = normalizeLocal(candidate);if (!normalized || normalized.id !== record.id || normalized.pageId !== record.pageId) return null;
      const next = { ...record };
      for (const field of owned) {
        if (present(normalized, field)) next[field] = copy(normalized[field]);else delete next[field];
      }
      return owned.some(field => present(next, field) !== present(record, field) || JSON.stringify(next[field]) !== JSON.stringify(record[field])) ? next : record;
    },
  });
}
