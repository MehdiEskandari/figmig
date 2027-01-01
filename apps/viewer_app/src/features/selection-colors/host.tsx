import { useLayoutEffect, useRef } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { SelectionColorsSection } from '../../components/organisms/SelectionColorsSection';
import type { SelectionColorField, SelectionColorsCallbacks } from './presentation-types';
import { selectionColorRowUi, type SelectionColorsState } from './store';

export function SelectionColorsHost({store}: {store: StoreApi<SelectionColorsState>}) {
  const state = useStore(store, value => value), root = useRef<HTMLDivElement>(null);
  const field = useRef<{token: string; id: number; rowId: string; name: SelectionColorField; input: HTMLInputElement} | null>(null);
  const token = state.sectionToken;
  useLayoutEffect(() => {if (field.current && (field.current.token !== token || state.edit?.id !== field.current.id)) field.current = null;}, [token, state.edit?.id]);
  const callbacks: SelectionColorsCallbacks = {
    disclose(open) {if (token) store.getState().disclose(token, open);},
    command(key, kind, event) {if (token) store.getState().command(token, key, kind, event.currentTarget);},
    field(key, name, input) {
      if (!token || !store.getState().current(token)) return false;
      if (input.kind === 'focus') {
        const id = store.getState().begin(token, key, name), row = store.getState().snapshot?.rows.find(row => row.key === key);
        if (id !== null && row) {field.current = {token, id, rowId: row.id, name, input: input.event.currentTarget};input.event.currentTarget.select();}return;
      }
      const held = field.current, row = store.getState().snapshot?.rows.find(row => row.key === key);
      if (!held || held.token !== token || held.name !== name || held.rowId !== row?.id || store.getState().edit?.id !== held.id) return false;
      if (input.kind === 'blur') {
        const destination = input.event.relatedTarget;
        if (destination instanceof Element && root.current?.contains(destination)
          && destination.closest('[data-inspector-selection-colors-field], [data-inspector-selection-colors-action]')) return;
        field.current = null;store.getState().finish(token, held.id, 'blur');return;
      }
      if (input.kind === 'input') {store.getState().input(token, held.id, input.value, input.composing);return;}
      if (input.kind === 'composition-start') {store.getState().input(token, held.id, input.value, true);return;}
      if (input.kind === 'composition-end') {store.getState().input(token, held.id, input.value, false);return;}
      if (input.kind !== 'key' || input.event.nativeEvent.isComposing || store.getState().edit?.composing) return false;
      const event = input.event;
      if (name === 'opacity' && ['ArrowUp', 'ArrowDown'].includes(event.key)) {store.getState().step(token, held.id, event.key, event.shiftKey);return true;}
      if (['Enter', 'Escape'].includes(event.key)) {
        field.current = null;store.getState().finish(token, held.id, event.key === 'Escape' ? 'escape' : 'enter');
        held.input.blur();root.current?.ownerDocument.getElementById('viewport')?.focus({preventScroll: true});return true;
      }
      return false;
    },
  };
  return <div ref={root} data-editor-selection-colors-host="react" style={{display: 'contents'}}>
    {token && state.snapshot && <SelectionColorsSection snapshot={state.snapshot} callbacks={callbacks} open={state.ui.open ?? undefined} rowUi={selectionColorRowUi(state)}/>}
  </div>;
}
