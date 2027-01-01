const OWNED_FIELDS = Object.freeze([
  'opacity', 'visible', 'blendMode', 'blendModeApplied',
  'cornerRadius', 'cornerRadii', 'cornerSmoothing',
  'appearanceCount', 'count', 'pointCount', 'starPointCount', 'polygonSides', 'sides',
  'innerRatio', 'starInnerRatio', 'ratio', 'variableModeBySet', 'variableBindings',
]);
const allowed = new Set(OWNED_FIELDS);
const overlayFields = OWNED_FIELDS.filter(field => ![
  'opacity', 'visible', 'cornerRadius', 'cornerRadii',
].includes(field));
const copy = value => value && typeof value === 'object'
  ? JSON.parse(JSON.stringify(value)) : value;
const hasValue = (record, field) => Object.hasOwn(record, field) && record[field] !== undefined;

/** Native-only record preparation. The captured transaction validates source
 * identity, capabilities and affected records before installing this result.
 * projectLocal and normalizeLocal are the existing local record owners; this
 * helper owns no geometry, history, renderer, source collection or UI state.
 */
export function createInspectorAppearanceLocalRecord({ projectLocal, normalizeLocal }) {
  if (typeof projectLocal !== 'function' || typeof normalizeLocal !== 'function') {
    throw new TypeError('Appearance local records require native projection and normalization');
  }

  function read(record) {
    if (!record) return null;
    const projected = projectLocal(record);
    if (!projected) return null;
    const result = { ...projected };
    for (const field of overlayFields) {
      if (hasValue(record, field)) result[field] = copy(record[field]);
      else delete result[field];
    }
    return result;
  }

  function write(record, draft, ownedFields) {
    if (!record || !draft || !Array.isArray(ownedFields)
      || ownedFields.some(field => !allowed.has(field))
      || (draft.sourceLocalObjectId != null && draft.sourceLocalObjectId !== record.id)
      || (draft.pageId != null && draft.pageId !== record.pageId)) return null;
    if (!ownedFields.length) return record;
    const fields = [...new Set(ownedFields)], candidate = { ...record };
    for (const field of fields) {
      if (hasValue(draft, field)) candidate[field] = copy(draft[field]);
      else delete candidate[field];
    }
    const normalized = normalizeLocal(candidate);
    if (!normalized) return null;
    // Normalization owns shape limits and required defaults. Publish only the
    // requested properties so it cannot materialize unrelated Inspector
    // defaults or round geometry during an Appearance-only operation.
    const result = { ...record };
    let changed = false;
    for (const field of fields) {
      const present = hasValue(normalized, field);
      if (present) result[field] = copy(normalized[field]);
      else delete result[field];
      changed ||= Object.hasOwn(record, field) !== present
        || (present && JSON.stringify(record[field]) !== JSON.stringify(result[field]));
    }
    return changed ? result : record;
  }

  return Object.freeze({ read, write });
}
