import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';

// These are concrete paint slots, not the selected roots or a component's
// source master. A virtual occurrence needs an instance override writer first.
export function selectionColorDirectUsages(entry) {
  if (!entry?.usages?.length || entry.incompleteScope || entry.usages.some((usage) => usage.virtual)) return [];
  const unique = new Map();
  for (const usage of entry.usages) {
    if (!['document', 'local'].includes(usage.owner) || !usage.nodeId
      || !['fills', 'strokes'].includes(usage.collection)
      || !Number.isInteger(usage.paintIndex) || usage.paintIndex < 0) return [];
    unique.set(JSON.stringify([usage.owner, usage.nodeId, usage.collection, usage.paintIndex]), usage);
  }
  return [...unique.values()];
}

export function applySelectionColorPaintMutation(node, owner, nodeId, usages, mutator) {
  if (!node || typeof mutator !== 'function') return node;
  let next = node;
  for (const collection of ['fills', 'strokes']) {
    const indices = new Set(usages.filter((usage) => usage.owner === owner
      && usage.nodeId === nodeId && usage.collection === collection && !usage.virtual)
      .map((usage) => usage.paintIndex));
    if (!indices.size || !Array.isArray(node[collection])) continue;
    let changed = false;
    const paints = node[collection].map((paint, index) => {
      if (!indices.has(index) || !paint) return paint;
      const draft = mutator(JSON.parse(JSON.stringify(paint))) || paint;
      if (JSON.stringify(draft) === JSON.stringify(paint)) return paint;
      changed = true;
      return draft;
    });
    if (changed) next = nodeWithDetachedPaintStyle(next, collection, paints);
  }
  return next;
}
