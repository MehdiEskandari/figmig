import { useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { sidebarStore as store } from '../../features/sidebar/store';
import { PAGE_MENU_ACTIONS } from '../../features/sidebar/policy';
const labels = ['Copy link to page', 'Rename page', 'Duplicate page', 'Delete page'];
export function SidebarPageContextMenu() {
  const state = useStore(store), ref = useRef<HTMLDivElement>(null), menu = state.menu;
  function position() {
    const current = store.getState().menu, element = ref.current; if (!current || !element) return;
    const rect = element.getBoundingClientRect();
    element.style.left = `${Math.max(12, Math.min(current.x, window.innerWidth - rect.width - 12))}px`;
    element.style.top = `${Math.max(12, Math.min(current.y, window.innerHeight - rect.height - 12))}px`;
  }
  useLayoutEffect(position, [menu]);
  useLayoutEffect(() => {
    if (state.focus.target !== 'menu' || !menu) return;
    const action = PAGE_MENU_ACTIONS[menu.index];
    (action ? ref.current?.querySelector<HTMLElement>(`[data-context-action="${action}"]`) : ref.current)?.focus({ preventScroll: true });
  }, [state.focus, menu?.index]);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => { if (!event.composedPath().includes(ref.current!)) store.getState().closeMenu(); };
    const resized = () => { store.getState().publish(); position(); };
    document.addEventListener('pointerdown', outside, true); window.addEventListener('resize', resized);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', resized); };
  }, [!!menu]);
  return <div ref={ref} className="context-menu" id="sidebar-page-context-menu" data-editor-sidebar-context-menu="react" hidden={!menu} tabIndex={-1} role="menu" aria-label="Page menu" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onKeyDown={event => {
    event.stopPropagation();
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) { event.preventDefault(); store.getState().moveMenu(event.key); }
    else if (event.key === 'Escape') { event.preventDefault(); store.getState().closeMenu(true); }
    else if (event.key === 'Tab') { event.preventDefault(); store.getState().closeMenu(true); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); const action = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-context-action]')?.dataset.contextAction : null; if (action && PAGE_MENU_ACTIONS.includes(action as typeof PAGE_MENU_ACTIONS[number])) store.getState().activateMenu(action as typeof PAGE_MENU_ACTIONS[number]); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
  }}>
    <div className="context-menu-scroll">{PAGE_MENU_ACTIONS.map((action, index) => <div key={action} style={{ display: 'contents' }}>
      {(index === 1 || index === 3) && <div className="context-menu-divider" role="separator" />}
      <button type="button" className={`${index === 1 ? 'is-active' : ''}${index === 3 ? ' is-danger' : ''}`} data-context-action={action} data-context-id={menu?.pageId || ''} role="menuitem" aria-disabled={index !== 0 && (!state.snapshot.canMutate || index === 3 && state.snapshot.pages.length < 2)} tabIndex={-1} onClick={() => store.getState().activateMenu(action)}><span className="context-menu-item-row"><span className="context-menu-item-text">{labels[index]}</span></span></button>
    </div>)}</div>
  </div>;
}
