import { useStore, type StoreApi } from 'zustand';
import type { ScaleState } from '../../features/inspector-scale/store';
import type { ScaleField } from '../../features/inspector-scale/types';

export function InspectorScaleField({ store, field, openMenu }: { store: StoreApi<ScaleState>; field: ScaleField; openMenu?(): void }) {
  const state = useStore(store, value => value), { snapshot, token, edit } = state;
  if (!snapshot || !token) return null;
  const active = edit?.token === token && edit.field === field, label = field === 'factor' ? 'Scale' : field === 'width' ? 'Width' : 'Height';
  return <input type="text" role="spinbutton" value={active ? edit.draft : snapshot.display[field]}
    aria-label={label} aria-valuetext={snapshot.display[field]} aria-invalid={active && edit.invalid || undefined}
    aria-description={field === 'factor' ? 'Press Command + Down to open options menu' : undefined}
    data-scale-tool-input={field} autoComplete="off" spellCheck={false} disabled={!snapshot.editable}
    onFocus={() => store.getState().begin(token, field)}
    onChange={event => { event.stopPropagation();store.getState().draft(token, field, event.currentTarget.value); }}
    onBlur={event => { event.stopPropagation();store.getState().finish(token, field, event.currentTarget, 'blur'); }}
    onKeyDown={event => {
      event.stopPropagation();if (event.nativeEvent.isComposing) return;
      if (field === 'factor' && event.metaKey && event.key === 'ArrowDown') { event.preventDefault();openMenu?.(); }
      else if (event.key === 'Enter') { event.preventDefault();store.getState().finish(token, field, event.currentTarget, 'enter'); }
      else if (event.key === 'Escape') { event.preventDefault();store.getState().finish(token, field, event.currentTarget, 'escape');event.currentTarget.blur(); }
    }} />;
}
