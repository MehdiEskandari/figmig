import { useLayoutEffect, useMemo } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { DevModeInspector } from '../../components/organisms/DevModeInspector';
import { DevModeReadySidebar } from '../../components/organisms/DevModeReadySidebar';
import { devModeReactController, type DevModeReactController, type DevModeSlot } from './controller';
import { devModeStore, type DevModeState } from './store';
import type { DevModeActions } from './types';

interface HostProps { readonly container: HTMLElement; readonly store?: StoreApi<DevModeState>; readonly controller?: DevModeReactController }
function useDevHost({ container, store = devModeStore, controller = devModeReactController }: HostProps, slot: DevModeSlot) {
  const state = useStore(store, value => value);
  useLayoutEffect(() => {
    container.dataset.devModeReactOwner = slot;const cleanup = controller.render(slot, container);
    return () => { cleanup();delete container.dataset.devModeReactOwner; };
  }, [container, controller, slot]);
  const actions = useMemo<DevModeActions>(() => ({
    begin: (command, version) => store.getState().begin(command, version),
    cancel: receipt => store.getState().cancel(receipt),
    run: (command, version, receipt) => store.getState().run(command, version, receipt),
    changeUi: patch => state.snapshot?.version === store.getState().snapshot?.version && store.getState().changeUi(patch),
  }), [store, state.snapshot?.version]);
  return { ...state, actions };
}
/** The application owns the permanent containers. Changing scalar selection or
 * preferences never keys/recreates the Inspector search/select controls. */
export function DevModeInspectorHost(props: HostProps) {
  const state = useDevHost(props, 'inspector');
  return state.snapshot?.context.inspectorVisible && state.snapshot.inspector.visible
    ? <div data-dev-mode-host="inspector" style={{ display: 'contents' }} onInput={event => event.stopPropagation()} onChange={event => event.stopPropagation()} onKeyDown={event => {
      const editable = !!(event.target as Element).closest('input,textarea,select,[contenteditable="true"]');
      if (editable || event.nativeEvent.isComposing || !event.metaKey && !event.ctrlKey) event.stopPropagation();
    }}><DevModeInspector snapshot={state.snapshot} ui={state.ui} actions={state.actions} pending={state.pending} /></div> : null;
}
export function DevModeReadyHost(props: HostProps) {
  const state = useDevHost(props, 'ready');
  return state.snapshot?.context.readyVisible && state.snapshot.ready.visible
    ? <div data-dev-mode-host="ready" style={{ display: 'contents' }} onKeyDown={event => {
      if (event.nativeEvent.isComposing || !event.metaKey && !event.ctrlKey && event.key !== 'Home' && event.key !== 'End') event.stopPropagation();
    }}><DevModeReadySidebar snapshot={state.snapshot} ui={state.ui} actions={state.actions} pending={state.pending} /></div> : null;
}
