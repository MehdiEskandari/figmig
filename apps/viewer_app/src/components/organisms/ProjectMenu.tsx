import { useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { projectMenuStore as store } from '../../features/project-menu/store';
import { projectMenuGroups, projectSubmenuItems } from '../../features/project-menu/data';
import { projectMenuPlacement } from '../../features/project-menu/placement';
import type { ProjectMenuItem as Item, ProjectMenuLevel, ProjectSubmenu } from '../../features/project-menu/types';
import { ProjectMenuItem } from '../molecules/ProjectMenuItem';
const menuClass = 'menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp';
export function ProjectMenu() {
  const state = useStore(store), root = useRef<HTMLDivElement>(null), main = useRef<HTMLDivElement>(null);
  const activeSubmenu = () => root.current?.querySelector<HTMLElement>(`[data-sidebar-project-submenu-panel="${store.getState().submenu}"]`) || null;
  function position() {
    if (!store.getState().open) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const place = (panel: HTMLElement | null, anchor: Element | null | undefined, child = false) => {
      if (!panel || panel.hidden || !anchor) return;
      const next = projectMenuPlacement(anchor.getBoundingClientRect(), panel.getBoundingClientRect(), viewport, child);
      panel.style.left = `${next.left}px`; panel.style.top = `${next.top}px`;
    };
    place(main.current, document.getElementById('sidebar-title-menu-trigger'));
    place(activeSubmenu(), main.current?.querySelector(`[data-sidebar-project-menu-submenu="${store.getState().submenu}"]`), true);
  }
  useLayoutEffect(position, [state.open, state.submenu, state.snapshot]);
  useLayoutEffect(() => {
    if (!state.focus.sequence) return;
    if (state.focus.target === 'trigger') document.getElementById('sidebar-title-menu-trigger')?.focus({ preventScroll: true });
    else if (state.open) {
      const panel = state.focus.target === 'submenu' ? activeSubmenu() : main.current;
      const id = state.focus.target === 'panel' ? '' : state.focused[state.focus.target];
      const target = id ? Array.from(panel?.querySelectorAll<HTMLElement>('[data-project-menu-id]') || []).find(element => element.dataset.projectMenuId === id) : panel;
      (target || panel)?.focus({ preventScroll: true });
    }
  }, [state.focus]);
  useEffect(() => {
    if (!state.open) return;
    const outside = (event: MouseEvent) => {
      if (event.composedPath().some(target => target === root.current || target instanceof Element && target.id === 'sidebar-title-menu-trigger')) return;
      store.getState().close();
    };
    const resize = () => { store.getState().publish(); position(); };
    document.addEventListener('click', outside); window.addEventListener('resize', resize);
    return () => { document.removeEventListener('click', outside); window.removeEventListener('resize', resize); };
  }, [state.open]);
  function keyboard(event: KeyboardEvent, level: ProjectMenuLevel) {
    const current = store.getState(); if (!current.open) return;
    event.stopPropagation();
    const consume = () => event.preventDefault();
    if (event.key === 'Escape') { consume(); current.close({ focusTrigger: true }); return; }
    if (event.key === 'Tab') { current.close(); return; }
    const id = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-project-menu-id]')?.dataset.projectMenuId || '' : '';
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') { consume(); current.navigate(level, event.key); }
    else if (event.key === 'ArrowLeft') { consume(); if (level === 'submenu') current.back(); }
    else if (event.key === 'ArrowRight') { consume(); if (level === 'main') current.enter(id); }
    else if (event.key === 'Enter' || event.key === ' ') { consume(); if (level !== 'main' || !current.enter(id)) current.activate(level, id); }
  }
  function row(item: Item, level: ProjectMenuLevel) {
    return <ProjectMenuItem key={item.id} item={item} level={level} focused={state.focused[level] === item.id} expanded={state.open && state.submenu === item.submenu}
      onFocus={() => store.getState().focusItem(level, item.id)} onHover={() => { if (level === 'main') store.getState().hover(item.id); }} onSelect={() => store.getState().activate(level, item.id)} />;
  }
  return <div ref={root} data-editor-project-menu="react" style={{ display: 'contents' }}>
    <div ref={main} className={`sidebar-project-menu ${menuClass}`} id="sidebar-project-menu" tabIndex={-1} hidden={!state.open} onKeyDown={event => keyboard(event, 'main')} onScroll={position}>
      <ul className="menu-primitive__list__i3VRn" role="menu" aria-labelledby="sidebar-title-menu-trigger" aria-orientation="vertical">
        {projectMenuGroups(state.snapshot).map((group, index) => index === 0 ? group.map(item => row(item, 'main')) : <ul key={index} className="menu__group__KwU4I" role="none">{group.map(item => row(item, 'main'))}</ul>)}
      </ul>
    </div>
    {(['add-to-sidebar', 'file-color-profile'] as ProjectSubmenu[]).map(submenu => <section key={submenu} className={`sidebar-project-submenu sidebar-project-submenu--${submenu} ${menuClass}`} id={`sidebar-project-submenu-${submenu}`} data-sidebar-project-submenu-panel={submenu} aria-labelledby={`sidebar-project-submenu-trigger-${submenu}`} tabIndex={-1} hidden={!state.open || state.submenu !== submenu} onKeyDown={event => keyboard(event, 'submenu')}>
      <ul className="menu-primitive__list__i3VRn" role="menu" aria-orientation="vertical">{projectSubmenuItems(state.snapshot, submenu).map(item => row(item, 'submenu'))}</ul>
    </section>)}
  </div>;
}
