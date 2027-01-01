import type { StoreApi } from 'zustand/vanilla';
import type { PaintEditorState } from './store';
import type { PaintEditorTarget } from './engine-types';
import type { PaintEditorHostPorts } from './dom-controller';

export interface PaintEditorOpenOptions {
  /** Native entrance positioning, privately captured with the exact anchor.
   * It may read captured DOM bounds and scalar snapshot/viewport metadata, but
   * must never rediscover a selection. No callback enters the UI store. */
  readonly placement?: PaintEditorHostPorts['placement'];
  readonly returnFocus?: () => HTMLElement | null;
}

/** DOM resources belong to the captured entrance, outside the public store. */
export function createPaintEditorHostBridge(store: StoreApi<PaintEditorState>) {
  let anchor: { token: string; element: HTMLElement; placement?: PaintEditorHostPorts['placement']; returnFocus?: () => HTMLElement | null } | null = null;
  let opening: { element: HTMLElement; placement?: PaintEditorHostPorts['placement']; returnFocus?: () => HTMLElement | null } | null = null;
  const unsubscribe = store.subscribe(state => {
    if (opening && state.editorToken && anchor?.token !== state.editorToken) {
      anchor = { token: state.editorToken, ...opening };
    }
  });
  const ports: PaintEditorHostPorts = {
    placement(token, snapshot, viewport) {
      if (anchor?.token === token && anchor.placement) return anchor.placement(token, snapshot, viewport);
      const element = anchor?.token === token ? anchor.element : null;
      const rect = element?.isConnected ? element.getBoundingClientRect() : null;
      const width = snapshot.metrics.width;
      // Draw's original entrance starts above the actual toolbar trigger.
      // The host owns subsequent dragging and viewport clamping.
      return rect ? { left: rect.left + rect.width / 2 - width / 2, top: rect.top - 444 - 8 }
        : { left: (viewport.width - width) / 2, top: Math.max(12, viewport.height - 464) };
    },
    surface(action, scope) {
      if (action !== 'create-definition' || store.getState().editorToken !== scope.editorToken) return;
      store.getState().execute({ kind: 'create-definition', entryType: 'variable',
        ...(scope.gradientStopIndex === undefined ? {} : { gradientStopIndex: scope.gradientStopIndex }) });
    },
    returnFocus(token) {
      return anchor?.token === token ? anchor.element.isConnected ? anchor.element : anchor.returnFocus?.() || null : null;
    },
  };
  return {
    ports,
    open(target: PaintEditorTarget, element: HTMLElement, options: PaintEditorOpenOptions = {}) {
      if (opening || !element?.isConnected) return false;
      opening = { element, placement: options.placement, returnFocus: options.returnFocus };
      try { return store.getState().open(target); }
      finally { opening = null; }
    },
    dispose() { unsubscribe();anchor = null;opening = null; },
  };
}
