import { useLayoutEffect, useMemo } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { PrototypePlayerChrome } from '../../components/organisms/PrototypePlayerChrome';
import { PrototypeInlinePreview } from '../../components/organisms/PrototypeInlinePreview';
import { prototypePlayerStore, type PrototypePlayerState, type PlayerSlot } from './store';
import { prototypePlayerReactController, type PrototypePlayerReactController } from './controller';

interface HostProps { readonly container: HTMLElement; readonly store?: StoreApi<PrototypePlayerState>; readonly controller?: PrototypePlayerReactController }
function usePlayerHost({ container, store = prototypePlayerStore, controller = prototypePlayerReactController }: HostProps, slot: PlayerSlot) {
  const state = useStore(store, value => value);
  useLayoutEffect(() => { container.dataset.prototypePlayerReactOwner = slot;const cleanup = controller.render(slot, container);return () => { cleanup();delete container.dataset.prototypePlayerReactOwner; }; }, [container, controller, slot]);
  useLayoutEffect(() => { controller.commit(slot); });
  const actions = useMemo(() => slot === 'player' ? controller.playerActions() : controller.inlineActions(), [controller, slot]);
  return { state, actions, controller };
}
/** Persistent roots have no session/version keys. Native owns scene/runtime;
 * React owns complete chrome and local transients under exact private views. */
export function PrototypePlayerHost(props: HostProps) {
  const { state, controller } = usePlayerHost(props, 'player');
  return state.playerSnapshot ? <PrototypePlayerChrome snapshot={state.playerSnapshot} ui={state.playerUi} actions={controller.playerActions()} pending={state.playerPending} /> : null;
}
/** The iframe remains the same keyed child through frame/geometry publications.
 * Its explicit native href generation handles retry/new opening navigation. */
export function PrototypeInlinePreviewHost(props: HostProps) {
  const { state, controller } = usePlayerHost(props, 'inline');
  return state.inlineSnapshot ? <div style={{ display: 'contents' }} onLoadCapture={event => { const frame = event.target as HTMLIFrameElement;if (frame.id === 'prototype-inline-preview-frame') controller.frameEvent('load', frame); }} onErrorCapture={event => { const frame = event.target as HTMLIFrameElement;if (frame.id === 'prototype-inline-preview-frame') controller.frameEvent('error', frame); }}><PrototypeInlinePreview snapshot={state.inlineSnapshot} ui={state.inlineUi} actions={controller.inlineActions()} pending={state.inlinePending} /></div> : null;
}
