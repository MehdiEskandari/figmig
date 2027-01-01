import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { mainMenuStore as store } from '../../features/main-menu/store';
import { mainMenuGroups, mainMenuTriggerId } from '../../features/main-menu/data';
import { mainMenuPlacement } from '../../features/main-menu/placement';
import type { MainMenuEntry, MainMenuLevel } from '../../features/main-menu/types';
import { MainMenuItem } from '../molecules/MainMenuItem';
const panelClass = 'menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV';
export function MainMenu() {
  const state = useStore(store), main = useRef<HTMLDivElement>(null), submenu = useRef<HTMLDivElement>(null), nested = useRef<HTMLDivElement>(null);
  const panels = { main, submenu, nested };
  const sub = state.open ? state.snapshot.submenus[state.submenu] : undefined;
  const nest = sub ? state.snapshot.nestedSubmenus[state.nested] : undefined;
  function position() {
    const current = store.getState(); if (!current.open) return;
    const trigger = document.getElementById(mainMenuTriggerId(current.anchor));
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    function place(panel: HTMLDivElement | null, anchor: Element | null | undefined, gap: number, child = false) {
      if (!panel || panel.hidden || !anchor) return;
      const next = mainMenuPlacement(anchor.getBoundingClientRect(), panel.getBoundingClientRect(), viewport, gap, child);
      panel.style.left = `${next.left}px`; panel.style.top = `${next.top}px`;
    }
    place(main.current, trigger, current.anchor === 'left-rail' ? 16 : 5);
    place(submenu.current, Array.from(main.current?.querySelectorAll<HTMLElement>('[data-sidebar-main-menu-action]') || []).find(item => item.dataset.sidebarMainMenuAction === current.submenu), 4, true);
    place(nested.current, Array.from(submenu.current?.querySelectorAll<HTMLElement>('[data-sidebar-main-child-menu]') || []).find(item => item.dataset.sidebarMainChildMenu === current.nested), 4, true);
  }
  useLayoutEffect(position, [state.open, state.anchor, state.submenu, state.nested, state.snapshot]);
  useLayoutEffect(() => {
    if (!state.focus.sequence) return;
    if (state.focus.target === 'trigger') document.getElementById(mainMenuTriggerId(state.anchor))?.focus({ preventScroll: true });
    else if (state.open) {
      const panel = panels[state.focus.target].current;
      const index = state.focused[state.focus.target];
      (panel?.querySelector<HTMLElement>(`[data-sidebar-main-index="${index}"]`) || panel)?.focus({ preventScroll: true });
    }
  }, [state.focus]);
  useEffect(() => {
    if (!state.open) return;
    const outside = (event: MouseEvent) => {
      const path = event.composedPath();
      if (path.some(target => target instanceof Element && target.matches('#sidebar-main-menu, #sidebar-main-submenu, #sidebar-main-nested-submenu, #sidebar-menu-trigger, #sidebar-left-rail-main-menu-trigger'))) return;
      store.getState().close();
    };
    const resize = () => { store.getState().publish(); position(); };
    document.addEventListener('click', outside); window.addEventListener('resize', resize);
    return () => { document.removeEventListener('click', outside); window.removeEventListener('resize', resize); };
  }, [state.open]);
  function keyboard(event: KeyboardEvent, level: MainMenuLevel) {
    const current = store.getState(); if (!current.open) return;
    // This menu owns keyboard input while it has focus. Preserve browser
    // defaults for unhandled keys, but never send them to canvas commands.
    event.stopPropagation();
    const consume = () => { event.preventDefault(); event.stopPropagation(); };
    if (event.key === 'Escape') { consume(); current.close({ focusTrigger: true }); return; }
    if (event.key === 'Tab') { event.stopPropagation(); current.close(); return; }
    if (!(event.target instanceof Element)) return;
    const item = event.target.closest<HTMLElement>('[data-sidebar-main-index]'); if (!item) return;
    const index = Number(item.dataset.sidebarMainIndex);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') { consume(); current.navigate(level, event.key); }
    else if (event.key === 'ArrowRight') { consume(); current.enter(level, index); }
    else if (event.key === 'ArrowLeft') { consume(); if (level !== 'main') current.back(level); }
    else if (event.key === 'Enter' || event.key === ' ') { consume(); if (!current.enter(level, index)) current.activate(level, index); }
  }
  function item(entry: MainMenuEntry, index: number, level: MainMenuLevel) {
    if (entry === 'separator') return <li key={`separator-${index}`} className="menu__separator__asdZB" role="separator" />;
    const child = level === 'main' ? !!entry.action && !!state.snapshot.submenus[entry.action] : !!entry.childMenu && !!state.snapshot.nestedSubmenus[entry.childMenu];
    return <MainMenuItem key={entry.action || entry.childMenu || `${index}-${entry.label}`} item={entry} level={level} index={index} focused={state.focused[level] === index} child={child}
      expanded={child && (level === 'main' ? state.submenu === entry.action : state.nested === entry.childMenu)}
      onHover={() => store.getState().hover(level, index)} onFocus={() => store.getState().focusItem(level, index)} onSelect={() => store.getState().activate(level, index)} />;
  }
  let offset = 0;
  return <div data-editor-main-menu="react" style={{ display: 'contents' }}>
    <div ref={main} className={`sidebar-main-menu ${panelClass}`} id="sidebar-main-menu" tabIndex={-1} role="menu" aria-labelledby={mainMenuTriggerId(state.anchor)} hidden={!state.open}
      onKeyDown={event => keyboard(event, 'main')} onScroll={position}>
      <ul className="menu-primitive__list__i3VRn" role="none">{mainMenuGroups.map((group, groupIndex) => { const start = offset; offset += group.length; return <ul key={groupIndex} className="menu__group__KwU4I" role="none">{group.map((entry, index) => item(entry, start + index, 'main'))}</ul>; })}</ul>
    </div>
    <div ref={submenu} className={`sidebar-main-submenu ${panelClass}`} id="sidebar-main-submenu" tabIndex={-1} role="menu" aria-label={sub ? `${sub.label} submenu` : 'Main submenu'} hidden={!sub}
      data-sidebar-main-submenu-name={sub ? state.submenu : ''} style={{ '--sidebar-main-submenu-width': `${sub?.width || 216}px` } as CSSProperties}
      onKeyDown={event => keyboard(event, 'submenu')} onScroll={position}><ul className="menu-primitive__list__i3VRn" role="none">{sub?.items.map((entry, index) => item(entry, index, 'submenu'))}</ul></div>
    <div ref={nested} className={`sidebar-main-nested-submenu ${panelClass}`} id="sidebar-main-nested-submenu" tabIndex={-1} role="menu" aria-label={nest ? `${nest.label} submenu` : 'Nested submenu'} hidden={!nest}
      data-sidebar-main-nested-submenu-name={nest ? state.nested : ''} style={{ '--sidebar-main-nested-submenu-width': `${nest?.width || 216}px` } as CSSProperties}
      onKeyDown={event => keyboard(event, 'nested')}><ul className="menu-primitive__list__i3VRn" role="none">{nest?.items.map((entry, index) => item(entry, index, 'nested'))}</ul></div>
  </div>;
}
