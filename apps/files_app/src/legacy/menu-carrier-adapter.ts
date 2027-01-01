import { createMenuCarrierStore } from '../features/menus/carrier-store';
import type { MenuCarrierHost } from '../features/menus/carrier-store';
import type { ContextMenuModel } from '../features/menus/context-menu-store';
import { renderContextMenu, releaseContextMenu } from './context-menu-adapter';
import { releaseFloatingMenu } from './floating-menu-adapter';
let store: ReturnType<typeof createMenuCarrierStore> | null = null;
let cleanup: (() => void) | null = null;
export function connectMenuCarriers(host: Omit<MenuCarrierHost, 'document' | 'window' | 'renderContext' | 'releaseContext' | 'releaseFloating'>) {
  cleanup?.(); const next = createMenuCarrierStore({ ...host, document, window, renderContext: renderContextMenu, releaseContext: releaseContextMenu, releaseFloating: releaseFloatingMenu }); store = next;
  const onHide = (event: PageTransitionEvent) => { if (!event.persisted) dispose(); };
  const dispose = () => { next.getState().dispose(); window.removeEventListener('pagehide', onHide); if (store === next) { store = null; cleanup = null; } };
  window.addEventListener('pagehide', onHide); cleanup = dispose;
  const readers = { openFloatingMenuKind: () => store?.getState().floating?.kind || '', projectCreateMenuOpen: () => store?.getState().floating?.kind === 'project-create',
    openContextCardId: () => store?.getState().context?.owner === 'document' ? store.getState().context!.id : '',
    openContextProjectId: () => store?.getState().context?.owner === 'project' ? store.getState().context!.id : '', contextMenuReturnFocus: () => store?.getState().context?.returnFocus || null };
  for (const [name, get] of Object.entries(readers)) Object.defineProperty(window, name, { configurable: true, get });
  return dispose;
}
export const openFilesFloatingMenu = (kind: string, trigger: HTMLElement | null) => store?.getState().openFloating(kind, trigger);
export const closeFilesFloatingMenu = (restoreFocus = false) => store?.getState().closeFloating(restoreFocus);
export const openFilesContextMenu = (model: ContextMenuModel, point: { x: number; y: number }, trigger?: HTMLElement | null) => store?.getState().openContext(model, point, trigger);
export const closeFilesContextMenu = (restoreFocus = false) => store?.getState().closeContext(restoreFocus);
export const closeFilesMenus = () => store?.getState().closeAll();
export const disposeMenuCarriers = () => cleanup?.();
