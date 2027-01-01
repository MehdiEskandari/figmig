import { useLayoutEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import type { EffectsState } from '../../features/inspector-effects/store';
import type { EffectField, EffectRow } from '../../features/inspector-effects/types';

/** Retain the focused input and its private native gesture across publications. */
export function InspectorEffectsField({ store, token, row, index, field, label, className = 'design-effect-settings-input' }: {
  store: StoreApi<EffectsState>; token: string; row: EffectRow; index: number; field: EffectField; label: string; className?: string;
}) {
  const session = useRef<number | null>(null), input = useRef<HTMLInputElement>(null);
  const state = store.getState(), edit = state.edit;
  const owned = edit?.id === session.current && edit.target.index === index && edit.target.field === field ? edit : null;
  function begin() {
    if (session.current !== null && store.getState().edit?.id === session.current) return session.current;
    session.current = store.getState().begin(token, { index, field });return session.current;
  }
  function finish(reason: 'enter' | 'blur' | 'cancel') {
    const id = session.current;if (id === null) return false;
    const accepted = store.getState().finish(token, id, reason);
    if (store.getState().edit?.id !== id) session.current = null;return accepted;
  }
  useLayoutEffect(() => () => {
    const id = session.current;if (id !== null && store.getState().edit?.id === id) store.getState().finish(token, id, 'cancel');
    session.current = null;
  }, [store, token, index, field]);
  return <input ref={input} className={className} type="text" aria-label={label} autoComplete="off" spellCheck={false}
    disabled={!state.snapshot?.editable} aria-invalid={owned?.invalid || undefined}
    data-design-effect-field={!['hex', 'opacity'].includes(field) ? field : undefined}
    data-design-effect-color-field={['hex', 'opacity'].includes(field) ? field : undefined} data-design-index={index}
    value={owned?.draft ?? row.fields[field].label} onFocus={begin}
    onChange={event => { const id = begin();if (id !== null) store.getState().input(token, id, event.currentTarget.value, (event.nativeEvent as InputEvent).isComposing || owned?.composing); }}
    onCompositionStart={event => { const id = begin();if (id !== null) store.getState().input(token, id, event.currentTarget.value, true); }}
    onCompositionEnd={event => { const id = begin();if (id !== null) store.getState().input(token, id, event.currentTarget.value, false); }}
    onBlur={() => finish('blur')} onPointerCancel={() => finish('cancel')}
    onKeyDown={event => {
      event.stopPropagation();if (event.nativeEvent.isComposing || owned?.composing) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();if (finish(event.key === 'Enter' ? 'enter' : 'cancel')) input.current?.blur();return;
      }
    }} />;
}
