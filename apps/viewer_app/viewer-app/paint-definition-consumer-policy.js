export const pencilPaintCollection = 'designPencilStrokes';

/** Definitions may consume concrete node stacks or the actual initialized
 * Pencil array. A tool presentation record is never a writable source. */
export function isPencilPaintDefinitionConsumer(source, pencilToolId) {
  return typeof pencilToolId === 'string' && !!pencilToolId && source?.owner === 'tool'
    && source.id === pencilToolId && Array.isArray(source.record);
}

export function isPaintDefinitionConsumer(source, pencilToolId) {
  return ['document', 'local'].includes(source?.owner)
    || isPencilPaintDefinitionConsumer(source, pencilToolId);
}

export function paintDefinitionCollectionAllowed(source, collection, pencilToolId) {
  return isPencilPaintDefinitionConsumer(source, pencilToolId) ? collection === pencilPaintCollection
    : ['document', 'local'].includes(source?.owner) && ['fills', 'strokes', 'layoutGrids'].includes(collection);
}
