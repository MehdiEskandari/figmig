const text = value => String(value ?? '');

/** Plan the existing translated matching-interaction mutation without writing
 * any canonical record. Complete records stay inside the native boundary.
 * Supplied native owners retain inheritance, cloning and equality semantics.
 * Every matching member is checked before the first user mutator runs. The
 * resulting unique-ID batch can share one captured install/history receipt
 * with incidental destination/first-flow changes. */
export function planPrototypeInteractionMutation({
  nodeId, interactionId = '', targets, pageId, getNodeById, getResolvedInteractions,
  nodeEffectivelyLocked, clone, equivalent, mutate, isCurrent,
}) {
  for (const [name, port] of Object.entries({ getNodeById, getResolvedInteractions,
    nodeEffectivelyLocked, clone, equivalent, mutate, isCurrent })) {
    if (typeof port !== 'function') throw new TypeError(`Prototype interaction planning requires ${name}`);
  }
  if (typeof nodeId !== 'string' || !nodeId || typeof pageId !== 'string' || !pageId
    || !Array.isArray(targets) || !targets.length || !isCurrent()) return null;
  const sourceId = text(interactionId), ids = new Set(), captured = [];
  for (const target of targets) {
    const id = target?.nodeId, ownId = text(target?.interactionId || sourceId);
    if (typeof id !== 'string' || !id || ids.has(id) || sourceId && !ownId) return null;
    const before = getNodeById(id);
    if (!before || before.id !== id || before.pageId !== pageId || nodeEffectivelyLocked(before)) return null;
    const interactions = getResolvedInteractions(before);
    if (!Array.isArray(interactions) || sourceId && interactions.filter(item => text(item?.id) === ownId).length !== 1
      || ownId !== sourceId && interactions.some(item => text(item?.id) === sourceId)) return null;
    let fingerprint;
    try { fingerprint = JSON.stringify(before); } catch { return null; }
    if (typeof fingerprint !== 'string') return null;
    ids.add(id);captured.push({ id, ownId, before, fingerprint, interactions });
  }
  if (!captured.some(entry => entry.id === nodeId && entry.ownId === sourceId)) return null;
  const entries = [];
  if (!isCurrent()) return null;
  for (const entry of captured) {
    // The mutator may update its private array in place. Keep its comparison
    // baseline separate, so that mutation cannot erase the change itself.
    const baseline = entry.interactions.map(item => clone(item));
    const previous = entry.interactions.map(item => clone(item));
    const translated = entry.ownId && entry.ownId !== sourceId
      ? previous.map(item => text(item?.id) === entry.ownId ? { ...item, id: sourceId } : item)
      : previous;
    const mutated = mutate(translated);
    if (!Array.isArray(mutated)) return null;
    const next = entry.ownId && entry.ownId !== sourceId
      ? mutated.map(item => text(item?.id) === sourceId ? { ...item, id: entry.ownId } : item)
      : mutated;
    if (equivalent(next, baseline)) continue;
    entries.push(Object.freeze({ nodeId: entry.id, before: entry.before,
      node: { ...entry.before, prototypeInteractions: next } }));
  }
  // Native readers can be reentrant. Fail closed before returning a plan if
  // any captured identity, complete interaction data or permission changed.
  for (const entry of captured) {
    if (getNodeById(entry.id) !== entry.before || JSON.stringify(entry.before) !== entry.fingerprint
      || nodeEffectivelyLocked(entry.before)
      || entry.before.pageId !== pageId
      || !equivalent(getResolvedInteractions(entry.before), entry.interactions)) return null;
  }
  return isCurrent() ? Object.freeze(entries) : null;
}
