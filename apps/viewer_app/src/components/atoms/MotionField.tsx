import { useLayoutEffect, useRef, type InputHTMLAttributes, type Ref } from 'react';
import type { MotionFieldKey, MotionUiActions, MotionUiField } from '../../features/motion-timeline/types';

export interface MotionFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onFocus' | 'onChange' | 'onBlur' | 'onKeyDown' | 'onCompositionStart' | 'onCompositionEnd' | 'onPointerDown'> {
  readonly field: MotionFieldKey;
  readonly value: string;
  readonly opening?: MotionUiField;
  readonly actions: MotionUiActions;
  readonly inputRef?: Ref<HTMLInputElement>;
}

/** Holds only a receipt issued by this input's explicit opening gesture. Late
 * input/blur callbacks never capture a replacement native scope. */
export function MotionField({ field, value, opening, actions, inputRef, ...attributes }: MotionFieldProps) {
  const active = useRef<{ receipt: string; actions: MotionUiActions } | null>(null);
  const composing = useRef(false);
  const pendingBlur = useRef(false);
  useLayoutEffect(() => {
    if (active.current && active.current.receipt !== opening?.receipt) {
      active.current = null; composing.current = false; pendingBlur.current = false;
    }
  });
  const begin = (currentValue: string) => {
    if (attributes.disabled || active.current) return;
    const receipt = actions.begin(field, currentValue);
    if (receipt) active.current = { receipt, actions };
  };
  const finish = (reason: 'blur' | 'enter' | 'escape', currentValue: string) => {
    const held = active.current;
    if (!held) return;
    if (reason === 'blur' && composing.current) {
      pendingBlur.current = true;
      held.actions.finish(held.receipt, reason, currentValue);
      return;
    }
    active.current = null; pendingBlur.current = false;
    held.actions.finish(held.receipt, reason, currentValue);
  };
  return <input {...attributes} ref={inputRef} value={opening?.value ?? value}
    data-motion-ui-field={field} autoComplete={attributes.autoComplete ?? 'off'}
    onFocus={event => begin(event.currentTarget.value)}
    onPointerDown={event => {
      if (event.currentTarget.ownerDocument.activeElement === event.currentTarget) begin(event.currentTarget.value);
    }}
    onChange={event => {
      const held = active.current;
      if (held) held.actions.input(held.receipt, event.currentTarget.value);
    }}
    onBlur={event => finish('blur', event.currentTarget.value)}
    onCompositionStart={event => {
      const held = active.current;
      if (!held) return;
      composing.current = true; pendingBlur.current = false;
      held.actions.composition(held.receipt, true, event.currentTarget.value);
    }}
    onCompositionEnd={event => {
      const held = active.current;
      const endingBlur = pendingBlur.current;
      composing.current = false; pendingBlur.current = false;
      if (endingBlur) active.current = null;
      if (held) held.actions.composition(held.receipt, false, event.currentTarget.value);
    }}
    onKeyDown={event => {
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation();
      const input = event.currentTarget;
      finish(event.key === 'Enter' ? 'enter' : 'escape', input.value);
      if (input.ownerDocument.activeElement === input) input.blur();
    }} />;
}
