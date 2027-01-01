function prefixLimit(limit) {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError('A node prefix limit must be a nonnegative safe integer.');
  }
  return limit;
}

/** Preserve source order without copying/scanning the unused tail. */
export function existingNodeIdPrefix(ids, nodeById, limit) {
  const result = [];
  if (prefixLimit(limit) === 0) return result;
  for (const id of ids || []) {
    if (!nodeById.has(id)) continue;
    result.push(id);
    if (result.length === limit) break;
  }
  return result;
}

/**
 * Return the same preorder prefix as a complete branch traversal followed by
 * slice(), but stop at the consumer's limit. Iterator frames avoid copying a
 * wide sibling list and avoid recursive call-stack growth for deep documents.
 */
export function collectNodeBranchPrefix(rootIds, nodeById, childrenById, limit) {
  const result = [];
  if (prefixLimit(limit) === 0) return result;
  const seen = new Set();
  const frames = [(rootIds || [])[Symbol.iterator]()];
  while (frames.length) {
    const next = frames[frames.length - 1].next();
    if (next.done) {
      frames.pop();
      continue;
    }
    const node = nodeById.get(next.value);
    if (!node || seen.has(node.id)) continue;
    seen.add(node.id);
    result.push(node.id);
    if (result.length === limit) break;
    const children = childrenById.get(node.id);
    if (children?.length) frames.push(children[Symbol.iterator]());
  }
  return result;
}
