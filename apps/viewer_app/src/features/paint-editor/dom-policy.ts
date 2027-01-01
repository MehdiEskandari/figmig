import { scrubStep } from '../../../viewer-app/numeric-scrub-utils.js';
import type { PaintEditorControl, PaintEditorValue } from './engine-types';
import type { PaintEditorSnapshot } from './presentation-types';
import type { PaintEditorDraft, PaintEditorPosition } from './components/types';

export type PaintRect = Readonly<{ left: number; top: number; width: number; height: number }>;
export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
export function samePaintControl(a: PaintEditorControl, b: PaintEditorControl): boolean {
  return a.kind === b.kind && a.gradientStopIndex === b.gradientStopIndex
    && (!('field' in a) || 'field' in b && a.field === b.field)
    && (!('stopIndex' in a) || 'stopIndex' in b && a.stopIndex === b.stopIndex);
}
/** Presentation leaves use relative control names. Only their own scoped draft
 * is handed down; the private callback boundary reattaches the stop marker. */
export function paintDraftForSurface(edit: PaintEditorDraft | null, stopIndex?: number): PaintEditorDraft | null {
  if (!edit || edit.control.gradientStopIndex !== stopIndex) return null;
  const { gradientStopIndex: _index, ...control } = edit.control;
  return { ...edit, control: control as PaintEditorControl };
}
export function clampPaintPosition(position: Readonly<{left:number;top:number}>, size: Readonly<{width:number;height:number;bottomGap?:number;topInset?:number}>, viewport: Readonly<{width:number;height:number}>): PaintEditorPosition {
  const bottom = size.bottomGap ?? 16;
  const left = clamp(position.left, 12, Math.max(12, viewport.width - size.width - 12));
  const inset=size.topInset??12;
  const top = clamp(position.top, inset, Math.max(inset, viewport.height - size.height - bottom));
  return Object.freeze({left, top, availableHeight: Math.max(0, viewport.height - top - bottom)});
}
export function paintPointerValue(control: PaintEditorControl, rect: PaintRect, event: Readonly<{clientX:number;clientY:number;shiftKey?:boolean;altKey?:boolean}>, snapshot: PaintEditorSnapshot, start?: Readonly<{x:number;value:number}>): PaintEditorValue | null {
  if (![rect.left,rect.top,rect.width,rect.height,event.clientX,event.clientY].every(Number.isFinite) || rect.width <= 0) return null;
  if (control.kind === 'spectrum') return rect.height > 0 ? {x:clamp((event.clientX-rect.left)/rect.width,0,1),y:clamp((event.clientY-rect.top)/rect.height,0,1)} : null;
  if (control.kind === 'hue' || control.kind === 'alpha') return clamp((event.clientX-rect.left-12)/Math.max(rect.width-24,1),0,1);
  if (control.kind === 'gradient-stop') return clamp((event.clientX-rect.left)/rect.width,0,1);
  if (control.kind === 'gradient-field' && start && ['position','opacity'].includes(control.field)) {
    return clamp(Math.round(start.value + (event.clientX-start.x)*scrubStep(event,1)/4),0,100);
  }
  if (control.kind === 'media-adjustment') {
    const field=snapshot.media?.adjustments.find(value=>value.key===control.field);if(!field)return null;
    const value=field.min+(field.max-field.min)*clamp((event.clientX-rect.left)/rect.width,0,1);
    return clamp(Math.round((value-field.min)/field.step)*field.step+field.min,field.min,field.max);
  }
  return null;
}
export function paintOpacityArrow(draft: string, key: string, modifiers: Readonly<{shiftKey?:boolean;ctrlKey?:boolean;metaKey?:boolean}>): string | null {
  if (modifiers.ctrlKey || modifiers.metaKey || !['ArrowUp','ArrowDown'].includes(key) || !/^-?(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(draft.trim())) return null;
  return String(Number(clamp(Number.parseFloat(draft)+(key==='ArrowUp'?1:-1)*(modifiers.shiftKey?10:1),0,100).toFixed(4)));
}
