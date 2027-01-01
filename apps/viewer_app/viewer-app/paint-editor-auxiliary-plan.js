const domains = new Set(['pageBackground', 'drawColor', 'designPencilStrokes', 'styleVariableDraft']);
const key = value => JSON.stringify([value.owner, value.id]);

/** Prepare the existing auxiliary paint writers' data without installing it.
 * Records, patches and mirrors are NATIVE ONLY, never presentation DTOs.
 *
 * Page/draft use an in-place patch because their existing canonical owners are
 * shared. Tool paints use replacement. The native installer MUST advance its
 * actual auxiliary revision before capture acknowledgment, then publish the
 * page/history/tool/definition effects through their existing owners. This
 * helper owns no revision, history, rollback, publication or authorization.
 * `isCurrent` is the exact captured closure guard, including dependency records.
 * A valid unchanged plan still needs explicit native acceptUnchanged().
 */
export function createPaintEditorAuxiliaryPlan(native) {
  for (const name of ['readSource', 'readSlot', 'clonePaint', 'equivalent', 'rgbaParts', 'rgbaFromParts',
    'rgbaToHex', 'parseColorString', 'clamp', 'paintDisplayColor', 'defaultPaintForType', 'localSolidPaint',
    'gradientStopsForPaint', 'pageBackgroundSyntheticPaint', 'currentPageStoredBackgroundColor',
    'readDrawDefaults']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Auxiliary paint plans require ${name}`);
  }
  return function plan(snapshot, mutate, { isCurrent } = {}) {
    const request = snapshot?.request;
    if (!domains.has(request?.collection) || !Number.isSafeInteger(request.index) || request.index < 0
      || typeof mutate !== 'function' || typeof isCurrent !== 'function' || !isCurrent()
      || !Array.isArray(snapshot.sources) || !Array.isArray(snapshot.slots) || snapshot.slots.length !== 1) return null;
    const sources = new Map();
    for (const source of snapshot.sources) {
      if (!source?.record || sources.has(key(source))) return null;
      sources.set(key(source), source);
    }
    const slot = snapshot.slots[0], source = sources.get(key(slot));
    if (!source || slot.collection !== request.collection || slot.index !== request.index) return null;
    const owner = ({ pageBackground: 'page', drawColor: 'tool', designPencilStrokes: 'tool', styleVariableDraft: 'draft' })[request.collection];
    if (source.owner !== owner || (request.collection !== 'designPencilStrokes' && request.index !== 0)) return null;
    function current() {
      if (!isCurrent()) return false;
      for (const entry of sources.values()) {
        const live = native.readSource(entry.owner, entry.id, snapshot.context);
        if (live?.record !== entry.record || live.version !== entry.version) return false;
      }
      const liveSlot = native.readSlot(source, slot, snapshot.context);
      return liveSlot?.exists === slot.exists && Object.is(liveSlot.item, slot.item)
        && liveSlot.version === slot.version && isCurrent();
    }
    if (!current()) return null;
    const record = source.record;
    let paint;
    if (request.collection === 'pageBackground') paint = native.pageBackgroundSyntheticPaint(record);
    else if (request.collection === 'drawColor') paint = record;
    else if (request.collection === 'designPencilStrokes') paint = record[request.index];
    else {
      if (!['style', 'variable'].includes(record.tab)) return null;
      paint = (record.tab === 'style' ? record.stylePaints?.[record.stylePaintIndex] : record.draftPaint)
        || { ...native.defaultPaintForType('SOLID'), color: record.sourceColor || 'rgba(255,255,255,1)', opacity: 1 };
    }
    if (!paint || !current()) return null;
    const value = mutate(native.clonePaint(paint));
    if (value && typeof value.then === 'function') {
      Promise.resolve(value).catch(error => { try { native.report?.(error); } catch {} });
      return null;
    }
    if (!value || value.valid !== true || !value.nextPaint || typeof value.nextPaint !== 'object'
      || !current()) return null;
    const nextPaint = native.clonePaint(value.nextPaint);
    let kind = 'replace', nextRecord, fields = null, mirror = null, nextSlot, historyChanged = false;
    if (request.collection === 'pageBackground') {
      const rgb = native.rgbaParts(nextPaint.color || native.currentPageStoredBackgroundColor(record));
      const backgroundColor = native.rgbaFromParts({ r: rgb.r, g: rgb.g, b: rgb.b,
        a: native.clamp(nextPaint.opacity ?? 1, 0, 1) });
      fields = { backgroundColor, backgroundVisible: nextPaint.visible !== false };
      historyChanged = backgroundColor !== native.currentPageStoredBackgroundColor(record)
        || fields.backgroundVisible !== (record.backgroundVisible !== false);
      kind = 'patch';nextRecord = { ...record, ...fields };nextSlot = backgroundColor;
    } else if (request.collection === 'drawColor') {
      const defaults = native.readDrawDefaults(snapshot.context);
      if (!defaults || !current()) return null;
      const type = String(nextPaint.type || 'SOLID').toUpperCase(), gradient = type.startsWith('GRADIENT');
      const normalized = gradient ? native.defaultPaintForType(type, nextPaint)
        : { ...native.localSolidPaint(native.rgbaToHex(native.parseColorString(nextPaint.color,
          defaults.color || defaults.defaultInkColor))),
          opacity: native.clamp(Number(nextPaint.opacity ?? defaults.opacity ?? 1), 0, 1) };
      const display = gradient ? native.gradientStopsForPaint(normalized)[0]?.color
        || native.paintDisplayColor(normalized, defaults.color || '#FFFFFF') : normalized.color;
      const color = native.parseColorString(display, defaults.color || defaults.defaultInkColor);
      nextRecord = native.clonePaint(normalized);nextSlot = nextRecord;
      mirror = { drawPaint: native.clonePaint(normalized), drawColor: native.rgbaToHex(color),
        drawOpacity: gradient ? native.clamp(native.rgbaParts(color).a ?? normalized.opacity ?? 1, 0, 1) : normalized.opacity };
    } else if (request.collection === 'designPencilStrokes') {
      if (!Array.isArray(record) || !record[request.index]) return null;
      nextRecord = record.map((entry, index) => native.clonePaint(index === request.index ? nextPaint : entry));
      nextSlot = nextRecord[request.index];
    } else {
      kind = 'patch';
      if (record.tab === 'style') {
        if (!Array.isArray(record.stylePaints) || !Number.isSafeInteger(record.stylePaintIndex)
          || !record.stylePaints[record.stylePaintIndex]) return null;
        fields = { stylePaints: record.stylePaints.map((entry, index) => index === record.stylePaintIndex
          ? native.clonePaint(nextPaint) : entry) };
        nextSlot = fields.stylePaints[record.stylePaintIndex];
      } else {
        const parts = native.rgbaParts(native.paintDisplayColor(nextPaint, record.sourceColor || 'rgba(255,255,255,1)'));
        fields = { draftPaint: native.clonePaint(nextPaint), sourceColor: native.rgbaFromParts({
          r: parts.r, g: parts.g, b: parts.b, a: native.clamp((parts.a ?? 1) * (nextPaint.opacity ?? 1), 0, 1),
        }), aliasVariableId: '', detached: true };
        nextSlot = fields.draftPaint;
      }
      nextRecord = { ...record, ...fields };
    }
    if (!current()) return null;
    return Object.freeze({ owner, id: source.id, collection: request.collection, index: request.index,
      kind, previousRecord: record, nextRecord, fields: fields && Object.freeze(fields),
      mirror: mirror && Object.freeze(mirror), previousSlot: slot.item, nextSlot,
      changed: !native.equivalent(record, nextRecord), historyChanged, paint: nextPaint });
  };
}
