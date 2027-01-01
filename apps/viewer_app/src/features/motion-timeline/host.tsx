import { useLayoutEffect, useMemo } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { MotionTimeline } from '../../components/organisms/MotionTimeline';
import { MotionInspector } from '../../components/organisms/MotionInspector';
import { motionTimelineReactController, type MotionTimelineReactController } from './controller';
import { motionTimelineStore, type MotionTimelineState } from './store';
import type { MotionUiActions } from './types';

type HostProps = { store?: StoreApi<MotionTimelineState>; controller?: MotionTimelineReactController; container: HTMLElement };
function useMotionHost({ store = motionTimelineStore, controller = motionTimelineReactController, container }: HostProps, slot: 'timeline' | 'inspector') {
  const state = useStore(store, value => value);
  useLayoutEffect(() => {
    container.dataset.motionReactOwner = slot;
    const cleanup = controller.render(slot, container);
    return () => { cleanup();delete container.dataset.motionReactOwner; };
  }, [controller, container, slot]);
  const actions = useMemo<MotionUiActions>(() => ({
    begin: (field, value) => store.getState().begin(field, value),
    input: (receipt, value) => store.getState().input(receipt, value),
    finish: (receipt, reason, value) => store.getState().finish(receipt, reason, value),
    composition: (receipt, composing, value) => store.getState().composition(receipt, composing, value),
    beginCommand: command => store.getState().beginCommand(command),
    cancelCommand: receipt => store.getState().cancelCommand(receipt),
    command: (command, receipt) => store.getState().command(command, receipt),
    range: {
      begin: field => store.getState().beginRange(field),
      input: (receipt, value) => store.getState().inputRange(receipt, value),
      finish: (receipt, reason) => store.getState().finishRange(receipt, reason),
    },
  }), [store]);
  return { ...state, actions };
}

/** The outer section/root belongs to the application bridge and stays mounted.
 * Native RAF only changes these scalar props; field/range keys stay stable. */
export function MotionTimelineHost(props: HostProps) {
  const state = useMotionHost(props, 'timeline');
  if (!state.snapshot?.visible || !state.snapshot.timelineVisible) return null;
  return <MotionTimeline snapshot={state.snapshot} fields={state.fields} ranges={state.ranges} actions={state.actions} />;
}
export function MotionInspectorHost(props: HostProps) {
  const state = useMotionHost(props, 'inspector');
  if (!state.snapshot?.visible || !state.snapshot.inspectorVisible) return null;
  return <MotionInspector snapshot={state.snapshot} fields={state.fields} ranges={state.ranges} actions={state.actions} />;
}
