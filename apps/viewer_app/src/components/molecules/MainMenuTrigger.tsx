import { useStore } from 'zustand';
import { Button, FigmigMark } from '@figmig/ui';
import { mainMenuStore as store } from '../../features/main-menu/store';
import { mainMenuTriggerId } from '../../features/main-menu/data';
import type { MainMenuAnchor } from '../../features/main-menu/types';
export function MainMenuTrigger({ anchor }: { anchor: MainMenuAnchor }) {
  const ready = useStore(store, state => state.ready), open = useStore(store, state => state.open && state.anchor === anchor);
  const rail = anchor === 'left-rail';
  return <Button className={`${rail ? 'sidebar-left-rail-button sidebar-left-rail-button--main' : 'sidebar-menu-button'}${open ? ' is-open' : ''}`}
    id={mainMenuTriggerId(anchor)} aria-label="Main menu" title={rail ? 'Main menu' : undefined} aria-haspopup="menu" aria-expanded={open} aria-controls="sidebar-main-menu" disabled={!ready}
    onClick={() => store.getState().toggle(anchor)} onKeyDown={event => {
      // Native Enter/Space activation and Tab navigation remain browser-owned;
      // a focused toolbar control never sends editing shortcuts to canvas.
      event.stopPropagation();
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); store.getState().openMenu(anchor);
        if (event.key === 'ArrowUp') store.getState().navigate('main', 'End');
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
      else if (event.key === 'Escape') { event.preventDefault(); store.getState().close(); }
    }}>
    <FigmigMark />
    {!rail && <span className="sidebar-menu-button-chevron" aria-hidden="true"><svg width="16" height="16" fill="none" viewBox="0 0 16 16"><path fill="currentColor" d="M9.768 6.768a.5.5 0 0 1 .707.707l-2.12 2.121a.5.5 0 0 1-.708 0L5.525 7.475a.5.5 0 0 1 .708-.707l1.768 1.767z" /></svg></span>}
  </Button>;
}
