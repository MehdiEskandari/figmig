import { createStore } from 'zustand/vanilla';
import { isFocusShortcut, shouldMoveFocus } from '../sidebar/search-policy';
import type { ContextMenuModel } from './context-menu-store';
export interface MenuCarrierHost {
  document: Document; window: Window;
  contextMenu: HTMLElement | null; floatingMenu: HTMLElement | null; pageTitle: HTMLElement | null;
  renderContext(node: HTMLElement, model: ContextMenuModel): void; releaseContext(node: HTMLElement): void;
  renderFloating(kind: string): void; releaseFloating(node: HTMLElement): void;
  changed(kind: string): void; notificationsOpened(): void; modalOpen(): boolean;
}
interface FloatingCarrier { readonly kind: string; readonly trigger: HTMLElement }
interface ContextCarrier { readonly owner: ContextMenuModel['owner']; readonly id: string; readonly returnFocus: HTMLElement | null; readonly card: HTMLElement | null }
interface CarrierState {
  floating: FloatingCarrier | null; context: ContextCarrier | null;
  openFloating(kind: string, trigger: HTMLElement | null): void;
  openContext(model: ContextMenuModel, point: { x: number; y: number }, trigger?: HTMLElement | null): void;
  closeFloating(restoreFocus?: boolean): void; closeContext(restoreFocus?: boolean): void; closeAll(restoreFocus?: boolean): void;
  dispose(): void;
}
type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width'>;
export function floatingMenuPosition(kind: string, rect: Rect, width: number, height: number, viewport: { width: number; height: number }, titleLeft?: number) {
  let left = rect.left - 8, top = rect.top - 8;
  if (['draft-create', 'product-more', 'workspace', 'profile', 'sort'].includes(kind)) { left = kind === 'product-more' ? rect.right - width : rect.left; top = rect.bottom + 4; }
  else if (kind === 'project-create') { left = rect.left; top = rect.bottom + 12; }
  else if (kind === 'project-menu') { left = rect.left + rect.width / 2 - width / 2; top = rect.bottom + 12; }
  else if (kind === 'team-title-menu') { left = titleLeft === undefined ? rect.left : titleLeft + 10; top = rect.bottom + 4; }
  else if (kind === 'notifications') { left = rect.left - 62; top = rect.bottom + 2; }
  else if (kind === 'help') { left = rect.right - width + 2; top = rect.top - height - 10; }
  else if (kind === 'tag-filter') { left = rect.right - width; top = rect.bottom + 6; }
  return menuPoint(left, top, width, height, viewport);
}
export function menuPoint(x: number, y: number, width: number, height: number, viewport: { width: number; height: number }) {
  return { left: Math.max(8, Math.min(x, viewport.width - width - 8)), top: Math.max(8, Math.min(y, viewport.height - height - 8)) };
}
export function createMenuCarrierStore(host: MenuCarrierHost) {
  let disposed = false;
  const viewport = () => ({ width: host.window.innerWidth, height: host.window.innerHeight });
  const restore = (target: HTMLElement | null) => { if (target?.isConnected) target.focus({ preventScroll: true }); };
  const store = createStore<CarrierState>((set, get) => {
    function closeContext(restoreFocus = false) {
      const current = get().context; set({ context: null });
      if (host.contextMenu) { host.releaseContext(host.contextMenu); host.contextMenu.hidden = true; }
      current?.card?.classList.remove('is-menu-open');
      if (restoreFocus) restore(current?.returnFocus || null);
    }
    function closeFloating(restoreFocus = false) {
      const current = get().floating; set({ floating: null });
      const trigger = current?.trigger;
      if (trigger && !trigger.closest('.files-sidebar, .page-header-row, .files-toolbar, #files-help-root')) { trigger.setAttribute('aria-expanded', 'false'); trigger.classList.remove('is-open'); }
      const shell = trigger?.closest('.filter-chip-shell'); if (shell && !shell.closest('.page-header-row')) shell.classList.remove('is-open');
      if (host.floatingMenu) { host.releaseFloating(host.floatingMenu); host.floatingMenu.hidden = true; host.floatingMenu.removeAttribute('data-floating-kind'); host.floatingMenu.style.removeProperty('--notifications-available-height'); }
      host.changed(''); if (restoreFocus) restore(trigger || null);
    }
    const closeAll = (focus = false) => { closeContext(focus); closeFloating(focus); };
    return { floating: null, context: null, closeContext, closeFloating, closeAll,
      openFloating(kind, trigger) {
        const node = host.floatingMenu; if (disposed || !node || !trigger || !kind) return;
        if (get().floating?.kind === kind && !node.hidden) { closeFloating(); return; }
        closeAll(); set({ floating: Object.freeze({ kind, trigger }) }); host.changed(kind); host.renderFloating(kind);
        if (kind === 'notifications') host.notificationsOpened();
        node.hidden = false; node.setAttribute('data-floating-kind', kind);
        if (!trigger.closest('.files-sidebar, .page-header-row, .files-toolbar, #files-help-root')) { trigger.setAttribute('aria-expanded', 'true'); trigger.classList.add('is-open'); }
        const shell = trigger.closest('.filter-chip-shell'); if (shell && !shell.closest('.page-header-row')) shell.classList.add('is-open');
        node.style.left = '0px'; node.style.top = '0px';
        const rect = trigger.getBoundingClientRect();
        if (kind === 'notifications') node.style.setProperty('--notifications-available-height', `${Math.max(0, host.window.innerHeight - rect.bottom - 10)}px`);
        const point = floatingMenuPosition(kind, rect, node.offsetWidth, node.offsetHeight, viewport(), host.pageTitle?.getBoundingClientRect().left);
        node.style.left = `${point.left}px`; node.style.top = `${point.top}px`;
        node.querySelector<HTMLElement>("[data-floating-value], [data-tag-filter-value], [data-workspace-id], [data-workspace-action], [data-org-admin-id], [data-utility-action], [data-notification-tab], [data-project-create-action]:not([aria-disabled='true']), [data-project-top-action], [data-team-title-action]")?.focus({ preventScroll: true });
      },
      openContext(model, point, trigger = null) {
        const node = host.contextMenu; if (disposed || !node) return;
        closeAll();
        const card = model.owner === 'document' ? [...host.document.querySelectorAll<HTMLElement>('[data-card-id]')].find(element => element.getAttribute('data-card-id') === model.id && element.classList.contains('file-card')) || null : null;
        set({ context: Object.freeze({ owner: model.owner, id: model.id, returnFocus: trigger || card, card }) }); host.renderContext(node, model);
        node.hidden = false; node.style.left = '0px'; node.style.top = '0px';
        const position = menuPoint(point.x, point.y, node.offsetWidth, node.offsetHeight, viewport()); node.style.left = `${position.left}px`; node.style.top = `${position.top}px`;
        card?.classList.add('is-menu-open');
        node.querySelector<HTMLElement>(model.owner === 'project' ? '.context-menu-item' : '.context-menu-group')?.focus({ preventScroll: true });
      },
      dispose() { if (disposed) return; disposed = true; removeListeners(); closeAll(); },
    };
  });
  const click = (event: MouseEvent) => {
    const target = event.target; if (!(target instanceof Node)) return;
    if (store.getState().context && !host.contextMenu?.contains(target)) store.getState().closeContext();
    if (!store.getState().floating || host.floatingMenu?.contains(target)) return;
    if (target instanceof Element && target.closest('[data-filter-menu], [data-floating-panel], [data-all-projects-new-project], [data-all-projects-title-menu]')) return;
    store.getState().closeFloating();
  };
  const keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || host.modalOpen()) return;
    if (isFocusShortcut(event)) {
      const input = host.document.querySelector<HTMLElement>('.search-field input[type="search"]');
      if (input) { event.preventDefault(); store.getState().closeAll(); if (shouldMoveFocus(host.document.activeElement, input)) input.focus({ preventScroll: true }); }
    } else if (event.key === 'Escape') store.getState().closeAll(true);
  };
  const resize = () => store.getState().closeAll();
  const scroll = (event: Event) => {
    const target = event.target; if (target instanceof Node && (host.floatingMenu?.contains(target) || host.contextMenu?.contains(target))) return;
    store.getState().closeAll();
  };
  function removeListeners() {
    host.document.removeEventListener('click', click); host.document.removeEventListener('keydown', keydown);
    host.window.removeEventListener('resize', resize); host.window.removeEventListener('scroll', scroll, true);
  }
  host.document.addEventListener('click', click); host.document.addEventListener('keydown', keydown);
  host.window.addEventListener('resize', resize); host.window.addEventListener('scroll', scroll, true);
  return store;
}
