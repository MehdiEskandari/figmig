import { useCallback, useLayoutEffect, useRef } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { canvasPrototypeFlowsStore, type CanvasPrototypeFlowsState } from '../../features/canvas-prototype-flows/store';
import { CanvasPrototypeFlowBadge } from '../molecules/CanvasPrototypeFlowBadge';

/** The permanent native camera wraps this keyed Atomic tree. Replacing scene
 * document markup, pan, zoom and drag geometry cannot replace an input opening. */
export function CanvasPrototypeFlows({ store = canvasPrototypeFlowsStore }: { store?: StoreApi<CanvasPrototypeFlowsState> }) {
  const { snapshot, rename, focus } = useStore(store, state => state);
  const root = useRef<HTMLDivElement>(null);
  const inputs = useRef(new Map<string, { nodeId: string; element: HTMLInputElement }>());
  const bindInput = useCallback((receipt: string, nodeId: string, element: HTMLInputElement | null) => {
    if (element) inputs.current.set(receipt, { nodeId, element });
    else inputs.current.delete(receipt);
  }, []);
  useLayoutEffect(() => {
    if (!focus) return;
    const request = focus;
    const doc = root.current?.ownerDocument, view = doc?.defaultView;
    if (!doc || !view) { store.getState().consumeFocus(focus.sequence);return; }
    const ownerDocument = doc;
    const frame = view.requestAnimationFrame(() => {
      const state = store.getState();
      try {
        if (!state.canApplyFocus(request.sequence)) return;
        function resolve(): HTMLElement | null {
          if (request.kind === 'input') {
            const held = inputs.current.get(request.receipt), carrier = root.current;
            if (!held || held.nodeId !== request.nodeId || !carrier?.isConnected || !held.element.isConnected || !carrier.contains(held.element)) return null;
            const matches = Array.from(carrier.querySelectorAll<HTMLInputElement>('[data-prototype-flow-starting-point-name-input]'))
              .filter(input => input.dataset.prototypeFlowStartingPointNameInput === request.nodeId && input.isConnected);
            return matches.length === 1 && matches[0] === held.element ? held.element : null;
          }
          const matches = Array.from(ownerDocument.querySelectorAll<HTMLElement>('.viewer-canvas-focus-target')).filter(element => element.isConnected);
          return matches.length === 1 ? matches[0] ?? null : null;
        }
        const target = resolve();
        if (!target || target.closest('[hidden],[inert]') || !store.getState().canApplyFocus(request.sequence)
          || resolve() !== target || !target.isConnected) return;
        target.focus({ preventScroll: true });
        if (request.kind === 'input' && store.getState().isFocusCurrent(request.sequence) && resolve() === target
          && target.isConnected && ownerDocument.activeElement === target) (target as HTMLInputElement).select();
      } finally { store.getState().consumeFocus(request.sequence); }
    });
    return () => view.cancelAnimationFrame(frame);
  }, [focus?.sequence, store]);
  if (!snapshot?.visible || !snapshot.badges.length) return null;
  return <div ref={root} className="prototype-flow-starting-points" data-prototype-flow-starting-points="true" data-editor-prototype-flows="react"
    onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    {snapshot.badges.map(badge => <CanvasPrototypeFlowBadge key={badge.nodeId} badge={badge} rename={rename}
      bindInput={bindInput}
      onBegin={nodeId => store.getState().begin(nodeId)} onSelect={nodeId => store.getState().select(nodeId)}
      onPreview={nodeId => store.getState().preview(nodeId)} onPan={pointer => store.getState().pan(pointer)}
      onBeginDrag={(nodeId, pointer) => store.getState().beginDrag(nodeId, pointer)}
      onDraft={(receipt, value) => store.getState().draft(receipt, value)}
      onComposition={(receipt, active, value) => store.getState().composition(receipt, active, value)}
      onFinish={(receipt, reason, value) => store.getState().finish(receipt, reason, value)} />)}
  </div>;
}
