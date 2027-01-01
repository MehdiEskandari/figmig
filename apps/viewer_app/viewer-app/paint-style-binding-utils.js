function paintStyleFields(collection) {
  return collection === 'strokes'
    ? { collection: 'strokes', ref: 'strokeStyleRef', name: 'strokeStyleName' }
    : { collection: 'fills', ref: 'fillStyleRef', name: 'fillStyleName' };
}

/**
 * A direct paint edit is the explicit detach boundary for a linked Fill or
 * Stroke style. Keep the materialized paint stack, but clear the style
 * identity so later hydration, reload, or history restore cannot overwrite
 * the authored override.
 */
export function nodeWithDetachedPaintStyle(node = {}, collection = 'fills', paints = undefined) {
  const fields = paintStyleFields(collection);
  const next = {
    ...node,
    ...(Array.isArray(paints) ? { [fields.collection]: paints } : {}),
  };
  if (!node?.[fields.ref] && !String(node?.[fields.name] || '')) {
    return next;
  }
  return {
    ...next,
    [fields.ref]: null,
    [fields.name]: '',
  };
}
