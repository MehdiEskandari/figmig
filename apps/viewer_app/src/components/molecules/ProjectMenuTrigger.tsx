import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { projectMenuStore as store } from '../../features/project-menu/store';
export function ProjectMenuTrigger() {
  const state = useStore(store);
  return <Button className={`sidebar-title-menu-button${state.open ? ' is-open' : ''}`} id="sidebar-title-menu-trigger" aria-label="Edit file menu" aria-haspopup="menu" aria-expanded={state.open} aria-controls="sidebar-project-menu" disabled={!state.ready} hidden={state.snapshot.renaming}
    onClick={() => state.toggle()} onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); state.openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
      } else if (event.key === 'Escape') { event.preventDefault(); state.close(); }
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
    }}>
    <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.768 6.768a.5.5 0 0 1 .707.707l-2.12 2.121a.5.5 0 0 1-.708 0L5.525 7.475a.5.5 0 0 1 .708-.707l1.768 1.767z" /></svg>
  </Button>;
}
