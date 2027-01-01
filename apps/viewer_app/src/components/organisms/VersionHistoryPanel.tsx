import { useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { versionHistoryStore as store } from '../../features/version-history/store';
import { historyActionEnabled, versionHistoryActions, versionHistoryFilters } from '../../features/version-history/data';
import { VersionHistoryIcon } from '../atoms/VersionHistoryIcon';
import { VersionHistoryRow } from '../molecules/VersionHistoryRow';
export function VersionHistoryPanel() {
  const state = useStore(store), panel = useRef<HTMLElement>(null), rowMenu = useRef<HTMLDivElement>(null);
  const { snapshot } = state, activeEntry = snapshot.entries.find(entry => entry.id === state.rowMenuId);
  const named = snapshot.entries.filter(entry => entry.kind !== 'autosave'), autosaves = snapshot.entries.filter(entry => entry.kind === 'autosave');
  const filterEnabled = state.filter !== 'all' || !state.showAutosaves;
  function position() {
    if (store.getState().menu !== 'row' || !panel.current || !rowMenu.current) return;
    const entryId = store.getState().rowMenuId;
    const row = Array.from(panel.current.querySelectorAll<HTMLElement>('[data-version-history-entry-id]')).find(element => element.dataset.versionHistoryEntryId === entryId);
    const viewRect = panel.current.getBoundingClientRect(), rowRect = row?.getBoundingClientRect(), menuHeight = rowMenu.current.getBoundingClientRect().height || 120;
    rowMenu.current.style.top = `${panel.current.scrollTop + Math.max(8, Math.min((rowRect?.bottom || viewRect.top + 80) - viewRect.top, viewRect.height - menuHeight - 8))}px`;
  }
  useLayoutEffect(position, [state.menu, state.rowMenuId, snapshot]);
  useLayoutEffect(() => {
    if (!state.focus.sequence || !snapshot.open || state.focus.target === 'dialog-title') return;
    const root = panel.current; let target: HTMLElement | null | undefined;
    switch (state.focus.target) {
      case 'filter-trigger': target = root?.querySelector('#version-history-filter-trigger'); break;
      case 'close': target = root?.querySelector('#version-history-close'); break;
      // DialogSurface releases background inertness in its own React root;
      // that root restores Add focus after its modal cleanup completes.
      case 'add': return;
      case 'menu-item': target = root?.querySelector<HTMLElement>(`#version-history-${state.menu}-menu [data-history-menu-index="${state.menuIndex}"]`); break;
      case 'row': target = Array.from(root?.querySelectorAll<HTMLElement>('[data-version-history-select]') || []).find(element => element.dataset.versionHistorySelect === state.focus.id); break;
      case 'row-trigger': target = Array.from(root?.querySelectorAll<HTMLElement>('[data-version-history-row-menu]') || []).find(element => element.dataset.versionHistoryRowMenu === state.focus.id); break;
    }
    target?.focus({ preventScroll: true });
  }, [state.focus]);
  useEffect(() => {
    if (!state.ready) return;
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey && event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
        if (event.defaultPrevented || store.getState().dialog || panel.current?.closest('[inert]')) return;
        const modal = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"], dialog[open]'))
          .some(element => !element.closest('[hidden], [inert]') && element.getClientRects().length > 0);
        if (modal) return;
        event.preventDefault(); event.stopImmediatePropagation(); store.getState().addVersion();
      }
    };
    document.addEventListener('keydown', shortcut, true);
    return () => document.removeEventListener('keydown', shortcut, true);
  }, [state.ready]);
  useEffect(() => {
    if (!state.menu) return;
    const outside = (event: MouseEvent) => { if (!event.composedPath().includes(panel.current!)) store.getState().closeMenus(); };
    document.addEventListener('click', outside); window.addEventListener('resize', position);
    return () => { document.removeEventListener('click', outside); window.removeEventListener('resize', position); };
  }, [state.menu]);
  function keyboard(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault(); if (store.getState().menu) store.getState().closeMenus(true); else store.getState().closeHistory(); return;
    }
    if (!store.getState().menu || !(event.target instanceof Element) || !event.target.closest('.version-history-menu')) return;
    if (event.key === 'Tab') { store.getState().closeMenus(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') { event.preventDefault(); store.getState().navigateMenu(event.key); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
  }
  function row(entry: (typeof snapshot.entries)[number]) {
    return <VersionHistoryRow key={entry.id} entry={entry} selected={snapshot.selectedId === entry.id} menuOpen={state.menu === 'row' && state.rowMenuId === entry.id} onSelect={keyboard => store.getState().select(entry.id, keyboard)} onMore={() => store.getState().openRowMenu(entry.id)} />;
  }
  return <section ref={panel} className="version-history-view" id="version-history-view" aria-labelledby="version-history-title" data-editor-version-history="react" hidden={!snapshot.open} onKeyDown={keyboard} onScroll={position}
    onClick={event => { if (event.target instanceof Element && !event.target.closest('.version-history-menu, [data-version-history-row-menu], #version-history-filter-trigger')) store.getState().closeMenus(); }}>
    <div className="version-history-header">
      <h2 id="version-history-title">Version history</h2>
      <div className="version-history-header-actions">
        <Button className={`version-history-icon-button${filterEnabled ? ' is-enabled' : ''}`} id="version-history-filter-trigger" aria-label={filterEnabled ? 'Version history filter enabled' : 'Version history filter'} aria-haspopup="menu" aria-expanded={state.menu === 'filter'} aria-controls="version-history-filter-menu" onClick={() => store.getState().toggleFilterMenu()}><VersionHistoryIcon name="filter" /></Button>
        <Button className="version-history-icon-button" id="version-history-add-trigger" aria-label="Add to version history" onClick={() => store.getState().openDialog('add')}><VersionHistoryIcon name="add" /></Button>
        <Button className="version-history-icon-button" id="version-history-close" aria-label="Close version history" onClick={() => store.getState().closeHistory()}><VersionHistoryIcon name="close" /></Button>
      </div>
    </div>
    <p className="version-history-helper">Press <kbd>⌘ + ⌥ + S</kbd> to add to version history while editing.</p>
    <div className="version-history-list" id="version-history-list" role="list">
      {named.map(row)}
      {state.showAutosaves && <div className="version-history-autosave-group" role="group" aria-label="Autosave versions">
        <Button className="version-history-autosave-toggle" data-version-history-autosaves-toggle aria-expanded={state.autosavesExpanded} onClick={() => store.getState().toggleAutosaves()}><VersionHistoryIcon name="down" /><span>{autosaves.length} autosave version{autosaves.length === 1 ? '' : 's'}</span></Button>
        <div className="version-history-autosave-rows" hidden={!state.autosavesExpanded}>
          {autosaves.length ? autosaves.slice(0, state.visibleAutosaveLimit).map(row) : <div className="version-history-empty">No autosave versions yet</div>}
        </div>
      </div>}
    </div>
    <Button className="version-history-show-older" id="version-history-show-older" hidden={!state.showAutosaves} onClick={() => store.getState().showOlder()}>Show older</Button>
    <div className="version-history-menu version-history-filter-menu" id="version-history-filter-menu" role="menu" aria-label="Version history filter" hidden={state.menu !== 'filter'}>
      {versionHistoryFilters.map((filter, index) => <Button key={filter.id} role={filter.id === 'autosaves' ? 'menuitemcheckbox' : 'menuitemradio'} aria-checked={filter.id === 'autosaves' ? state.showAutosaves : state.filter === filter.id}
        data-version-history-filter={filter.id === 'autosaves' ? undefined : filter.id} data-version-history-autosaves={filter.id === 'autosaves' ? true : undefined} data-history-menu-index={index}
        tabIndex={state.menuIndex === index ? 0 : -1} onFocus={() => store.getState().focusMenuItem(index)} onClick={() => store.getState().chooseFilter(filter.id)}>
        <span className="version-history-menu-check" aria-hidden="true" /><span>{filter.label}</span>
      </Button>)}
    </div>
    <div ref={rowMenu} className="version-history-menu version-history-row-menu" id="version-history-row-menu" role="menu" aria-label="Version actions" hidden={state.menu !== 'row'}>
      {versionHistoryActions.map((action, index) => <Button key={action.id} role="menuitem" data-version-history-action={action.id} data-history-menu-index={index} disabled={!historyActionEnabled(action.id, activeEntry)} aria-disabled={!historyActionEnabled(action.id, activeEntry)}
        tabIndex={state.menuIndex === index ? 0 : -1} onFocus={() => store.getState().focusMenuItem(index)} onClick={() => { void store.getState().runAction(action.id); }}>{action.label}</Button>)}
    </div>
  </section>;
}
