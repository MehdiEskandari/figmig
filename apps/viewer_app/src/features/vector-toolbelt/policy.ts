import type { VectorToolbeltContext, VectorToolbeltDescriptor } from './types';
export const sameVectorToolbeltOwner = (a: VectorToolbeltContext, b: VectorToolbeltContext) => a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.ownerKey === b.ownerKey;
export function detachedVectorToolbeltDescriptor(value: VectorToolbeltDescriptor | null): VectorToolbeltDescriptor | null {
  if (!value || !Number.isSafeInteger(value.id) || value.id <= 0 || !['simplify', 'offset'].includes(value.kind)
    || !Number.isFinite(value.value) || !Number.isFinite(value.range?.min) || !Number.isFinite(value.range?.max)
    || value.range.min > value.range.max || !(value.range.step > 0)) return null;
  return Object.freeze({id: value.id, kind: value.kind, range: Object.freeze({min: value.range.min, max: value.range.max, step: value.range.step}),
    value: value.value, join: value.join === 'round' ? 'round' : 'miter', canConfirm: value.canConfirm === true});
}
/** Preserve native input/Tab/copy defaults while preventing canvas commands.
 * Enter on a real button keeps its native click (Cancel must not Apply). */
export function vectorToolbeltKey(event: {key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; isComposing?: boolean; nativeEvent?: {isComposing?: boolean}; stopPropagation(): void; preventDefault(): void}, button: boolean, commands: {cancel(): void; confirm(): void}) {
  event.stopPropagation();
  if (event.isComposing || event.nativeEvent?.isComposing) return;
  if (event.key === 'Escape' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) { event.preventDefault(); commands.cancel(); }
  else if (event.key === 'Enter' && !button && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) { event.preventDefault(); commands.confirm(); }
}
