import { useLayoutEffect, useRef, type InputHTMLAttributes } from 'react';

export type PrototypeInteractionFieldEvent =
  | { readonly phase: 'begin' | 'draft' | 'composition-start' | 'composition-end'; readonly value: string }
  | { readonly phase: 'commit'; readonly value: string; readonly reason: 'change' | 'blur' | 'enter' }
  | { readonly phase: 'cancel'; readonly value: string; readonly reason: 'escape' };

export interface PrototypeInteractionFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'onFocus' | 'onKeyDown' | 'onCompositionStart' | 'onCompositionEnd'> {
  /** Authored scalar baseline, distinct from the private React draft. */
  readonly value: string;
  readonly draftValue?: string;
  readonly lifecycle: (event: PrototypeInteractionFieldEvent) => void;
}

/** A field publishes explicit draft/IME/terminal intent. Its host consumes a
 * captured authority receipt before a terminal can dispatch a native command. */
export function PrototypeInteractionField({ value, draftValue, lifecycle, ...attributes }: PrototypeInteractionFieldProps) {
  const composing = useRef(false);
  const pendingBlur = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const committedLifecycle = useRef(lifecycle);
  useLayoutEffect(() => { committedLifecycle.current = lifecycle; });
  useLayoutEffect(() => {
    const element = input.current;
    if (attributes.type !== 'color' || !element) return;
    // Color pickers emit input drafts before a final same-value change. React's
    // value tracker can suppress that final synthetic change, so the color
    // terminal has one native owner and still consumes the host's receipt.
    const commitColor = () => {
      if (!composing.current) committedLifecycle.current({ phase: 'commit', value: element.value, reason: 'change' });
    };
    element.addEventListener('change', commitColor);
    return () => element.removeEventListener('change', commitColor);
  }, [attributes.type]);
  const currentValue = draftValue ?? value;
  return <input {...attributes} ref={input} value={currentValue} autoComplete={attributes.autoComplete ?? 'off'}
    onFocus={event => lifecycle({ phase: 'begin', value: event.currentTarget.value })}
    onChange={event => {
      const next = event.currentTarget.value;
      lifecycle({ phase: 'draft', value: next });
      if (attributes.type !== 'color' && !composing.current && event.nativeEvent.type === 'change') {
        lifecycle({ phase: 'commit', value: next, reason: 'change' });
      }
    }}
    onCompositionStart={event => { composing.current = true; pendingBlur.current = false; lifecycle({ phase: 'composition-start', value: event.currentTarget.value }); }}
    onCompositionEnd={event => {
      composing.current = false;
      lifecycle({ phase: 'composition-end', value: event.currentTarget.value });
      if (pendingBlur.current) {
        pendingBlur.current = false;
        lifecycle({ phase: 'commit', value: event.currentTarget.value, reason: 'blur' });
      }
    }}
    onBlur={event => {
      if (composing.current) pendingBlur.current = true;
      else lifecycle({ phase: 'commit', value: event.currentTarget.value, reason: 'blur' });
    }}
    onKeyDown={event => {
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation();
      if (event.key === 'Escape') lifecycle({ phase: 'cancel', value: event.currentTarget.value, reason: 'escape' });
      else lifecycle({ phase: 'commit', value: event.currentTarget.value, reason: 'enter' });
    }} />;
}
