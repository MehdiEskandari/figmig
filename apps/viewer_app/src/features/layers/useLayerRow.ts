import { useMemo } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { layersStore } from './store';

/** Subscribe once per mounted row. All snapshots still come from the same
 * authoritative store, including between render and subscription. */
export function useLayerRow(id: string) {
  const source = useMemo(() => ({
    getState: layersStore.getState,
    getInitialState: layersStore.getInitialState,
    subscribe: (listener: Parameters<typeof layersStore.subscribe>[0]) =>
      layersStore.getState().subscribeRow(id, listener),
  }), [id]);
  return useStore(source, useShallow(state => ({
    row: state.rows.get(id),
    rename: state.rename?.id === id ? state.rename : null,
    dragSource: state.drag?.id === id,
    drop: state.drag?.target?.rowId === id ? state.drag.target : null,
  })));
}
