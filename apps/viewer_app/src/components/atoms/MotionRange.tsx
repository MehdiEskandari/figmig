import { useLayoutEffect, useRef, type InputHTMLAttributes } from 'react';
import type { MotionRangeActions, MotionRangeKey, MotionUiField } from '../../features/motion-timeline/types';

export interface MotionRangeProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange' | 'onPointerDown' | 'onPointerUp' | 'onPointerCancel' | 'onKeyDown' | 'onKeyUp' | 'onBlur'> {
  readonly field: MotionRangeKey;
  readonly value: number;
  readonly opening?: MotionUiField;
  readonly actions: MotionRangeActions;
}
const rangeKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** Native range gestures issue one private UI receipt; native Motion remains
 * the seek/zoom owner and projects the observed value back to this input. */
export function MotionRange({ field, value, opening, actions, ...attributes }: MotionRangeProps) {
  const active = useRef<{ receipt: string; pointerId: number | null; actions: MotionRangeActions } | null>(null);
  useLayoutEffect(() => {
    if (active.current && active.current.receipt !== opening?.receipt) active.current = null;
  });
  const begin = (pointerId: number | null = null) => {
    if (attributes.disabled || active.current) return;
    const receipt = actions.begin(field);
    if (receipt) active.current = { receipt, pointerId, actions };
  };
  const finish = (reason: 'end' | 'cancel') => {
    const held = active.current; active.current = null;
    if (held) held.actions.finish(held.receipt, reason);
  };
  return <input {...attributes} type="range" value={opening?.value ?? value} data-motion-ui-range={field}
    onPointerDown={event => {
      finish('cancel');begin(event.pointerId);
      if (active.current) event.currentTarget.setPointerCapture?.(event.pointerId);
    }}
    onChange={event => { const held = active.current; if (held) held.actions.input(held.receipt, event.currentTarget.value); }}
    onPointerUp={event => { if (active.current?.pointerId === event.pointerId) finish('end'); }}
    onPointerCancel={event => { if (active.current?.pointerId === event.pointerId) finish('cancel'); }}
    onLostPointerCapture={event => { if (active.current?.pointerId === event.pointerId) finish('cancel'); }}
    onBlur={() => finish('end')}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish('cancel'); }
      else if (rangeKeys.has(event.key)) begin();
    }}
    onKeyUp={event => { if (active.current?.pointerId === null && rangeKeys.has(event.key)) finish('end'); }} />;
}
