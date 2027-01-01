import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { vectorToolbeltStore as store } from '../../features/vector-toolbelt/store';
import { vectorToolbeltKey } from '../../features/vector-toolbelt/policy';
import { VectorSimplifyControls } from '../molecules/VectorSimplifyControls';
import { VectorOffsetControls } from '../molecules/VectorOffsetControls';
import { VectorToolbeltActions } from '../molecules/VectorToolbeltActions';
const visible = (target: HTMLElement | null | undefined): target is HTMLElement => !!target?.isConnected && !target.closest('[hidden],[inert]') && !!target.getClientRects().length && getComputedStyle(target).visibility !== 'hidden';
/** Floating nonmodal editors: preserve outside pointer ownership and native
 * input defaults. No document paths, geometry or markup enter the component. */
export function VectorToolbelts() {
  const state = useStore(store), {active, focus} = state, toolbar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const outside = (event: PointerEvent) => { if (store.getState().active?.id !== active.id) return; if (event.target instanceof Node && !toolbar.current?.contains(event.target)) store.getState().cancel({quiet: true, restoreFocus: false}); };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [active?.id]);
  useLayoutEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() => {
      if (store.getState().canApplyFocus(focus.id)) {
        const target = focus.target === 'input' ? toolbar.current?.querySelector<HTMLInputElement>('[data-vector-offset-number],[data-vector-simplify-threshold]')
          : [store.getState().returnFocus(), document.querySelector<HTMLElement>('.viewer-canvas-focus-target[role="application"]')].find(visible);
        if (visible(target)) target.focus({preventScroll: true});
      }
      store.getState().consumeFocus(focus.id);
    });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  const current = (command: (state: ReturnType<typeof store.getState>) => void) => {
    const owner = active?.id; store.getState().publish();
    if (owner && store.getState().active?.id === owner) command(store.getState());
  };
  return <>{(['simplify', 'offset'] as const).map(kind => <div key={kind} className={`vector-${kind}-toolbelt-root`} id={`vector-${kind}-toolbelt-root`} data-editor-vector-toolbelt="react" hidden={active?.kind !== kind}>
    {active?.kind === kind && <div ref={toolbar} className={`vector-${kind}-toolbelt`} role="toolbar" aria-label={`${kind === 'simplify' ? 'Simplify' : 'Offset'} vector`}
      onKeyDown={event => vectorToolbeltKey(event, event.target instanceof Element && !!event.target.closest('button'), {cancel: () => current(value => value.cancel()), confirm: () => current(value => value.confirm())})}>
      {kind === 'simplify' ? <VectorSimplifyControls value={active.value} onValue={value => current(state => state.setValue(value))}/>
        : <VectorOffsetControls active={active} numberDraft={state.numberDraft} onNumber={value => current(state => state.setNumberDraft(value))} onSettle={() => current(state => state.settleNumberDraft())} onValue={value => current(state => state.setValue(value))} onJoin={value => current(state => state.setJoin(value))}/>}
      <span className="vector-simplify-divider" aria-hidden="true"/><VectorToolbeltActions kind={kind} canConfirm={active.canConfirm} onCancel={() => current(state => state.cancel())} onConfirm={() => current(state => state.confirm())}/>
      {state.error && <span role="alert">{state.error}</span>}
    </div>}
  </div>)}</>;
}
