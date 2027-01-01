const supported = new Set(['fills', 'strokes', 'effects', 'layoutGrids', 'selectionColors']);

/** Each installed native entrance explicitly chooses its record domains. The
 * default preserves Fill/Stroke authorization; configuring Effects does not
 * grant it to an existing Fill/Stroke editor. Copy before retaining the policy. */
export function paintEditorRecordCollections(configured = ['fills', 'strokes']) {
  if (!Array.isArray(configured) || !configured.length
    || configured.some(value => !supported.has(value)) || new Set(configured).size !== configured.length) {
    throw new TypeError('Record paint collections require unique supported node domains');
  }
  return new Set(configured);
}
