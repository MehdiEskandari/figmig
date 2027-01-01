import type { StoreApi } from 'zustand';
import type { PencilState } from '../../store';
import type { PencilFieldTarget } from '../../types';

export const samePencilField = (a: PencilFieldTarget, b: PencilFieldTarget) => a.kind === b.kind && a.field === b.field
  && (a.kind !== 'paint' || b.kind === 'paint' && a.index === b.index);

/** Controlled draft only. Native Pencil owns parsing and accepted preferences. */
export function PencilField({ store, token, target, value, label, enabled, hex = false }: {
  store: StoreApi<PencilState>; token: string; target: PencilFieldTarget; value: string; label: string; enabled: boolean; hex?: boolean;
}) {
  const state = store.getState(), edit = state.edit && samePencilField(state.edit.target, target) ? state.edit : null;
  const ensure = () => {
    const edit = store.getState().edit;
    return edit && samePencilField(edit.target, target) ? edit.id : store.getState().begin(token, target);
  };
  const input = (value: string, composing: boolean) => {
    const id = ensure();if (id !== null) store.getState().input(token, id, value, composing);
  };
  const finish = (reason: 'enter' | 'blur' | 'escape') => {
    const edit = store.getState().edit;
    if (edit && samePencilField(edit.target, target)) store.getState().finish(token, edit.id, reason);
  };
  return <input type="text" role={hex ? 'combobox' : undefined} aria-label={label} readOnly={!enabled}
    value={edit?.draft ?? value} aria-invalid={edit?.valid === false || undefined} maxLength={hex ? 6 : undefined}
    data-inspector-invalid={edit?.valid === false ? 'true' : undefined}
    data-design-pencil-color-hex={target.kind === 'paint' && target.field === 'hex' ? 'true' : undefined}
    data-design-pencil-opacity={target.kind === 'paint' && target.field === 'opacity' ? 'true' : undefined}
    data-design-pencil-paint-index={target.kind === 'paint' ? target.index : undefined}
    data-design-pencil-weight={target.kind === 'setting' && target.field === 'strokeWeight' ? 'true' : undefined}
    inputMode={hex ? undefined : 'decimal'} autoComplete="off" spellCheck={false}
    onFocus={() => { if (enabled) ensure(); }} onBlur={() => finish('blur')}
    onChange={event => { if (enabled) input(event.currentTarget.value, !!edit?.composing || (event.nativeEvent as InputEvent).isComposing); }}
    onCompositionStart={event => { if (enabled) input(event.currentTarget.value, true); }}
    onCompositionEnd={event => { if (enabled) input(event.currentTarget.value, false); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (!enabled || edit?.composing || event.nativeEvent.isComposing) return;
      if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault();finish(event.key === 'Enter' ? 'enter' : 'escape'); }
    }} />;
}
