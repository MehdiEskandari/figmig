import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useStore } from 'zustand';
import { sidebarStore as store } from '../../features/sidebar/store';
import { sidebarPassesGlobalShortcut, sidebarVisibility } from '../../features/sidebar/policy';
import { revealActivePageRow, shouldRevealActivePageRow } from '../../../viewer-app/page-panel-utils.js';
import { SidebarIcon } from '../atoms/SidebarIcon';
import { SidebarPageRow } from '../molecules/SidebarPageRow';
import { SidebarSizeHandle } from '../molecules/SidebarSizeHandle';
export function SidebarPages() {
  const state = useStore(store), list = useRef<HTMLDivElement>(null), capture = useRef<{ element: HTMLElement; pointerId: number } | null>(null), lastRevealed = useRef(''), focusedSequence = useRef(0);
  const visible = !state.snapshot.minimized && sidebarVisibility(state.ui, state.snapshot).pages;
  const expanded = state.ui.pagesExpanded;
  const resizingPages = state.resize?.kind === 'pages';
  const lastHeight = useRef(state.snapshot.pagesHeight.value);
  const rowBounds = () => Array.from(list.current?.querySelectorAll<HTMLElement>('.page-button-row') || []).map(row => {
    const { top, bottom } = row.getBoundingClientRect();
    return { pageId: row.querySelector<HTMLButtonElement>('[data-page-id]')?.dataset.pageId || '', top, bottom };
  }).filter(row => !!row.pageId);
  const releaseCapture = () => { const owned = capture.current; capture.current = null; try { if (owned?.element.hasPointerCapture(owned.pointerId)) owned.element.releasePointerCapture(owned.pointerId); } catch { /* Already released by browser. */ } };
  useLayoutEffect(() => {
    if (!state.reorder) releaseCapture();
    document.body.classList.toggle('is-page-reordering', !!state.reorder?.active);
  }, [state.reorder]);
  useEffect(() => () => { releaseCapture(); document.body.classList.remove('is-page-reordering'); }, []);
  // Reopen on the active page, even if the user previously scrolled away.
  // Leave manual scrolling alone on ordinary sidebar publications.
  useLayoutEffect(() => { lastRevealed.current = ''; }, [state.snapshot.scopeKey, visible, expanded]);
  useLayoutEffect(() => { if (visible && expanded) store.getState().measureLayout(); }, [visible, expanded, state.snapshot.width.value]);
  useLayoutEffect(() => {
    if (!resizingPages) {
      if (state.snapshot.pagesHeight.value < lastHeight.current) lastRevealed.current = '';
      lastHeight.current = state.snapshot.pagesHeight.value;
    }
    if (visible && expanded && shouldRevealActivePageRow(state.snapshot.activePageId, lastRevealed.current) && revealActivePageRow(list.current)) lastRevealed.current = state.snapshot.activePageId;
  }, [visible, expanded, resizingPages, state.snapshot.activePageId, state.snapshot.pages, state.snapshot.pagesHeight.value]);
  useLayoutEffect(() => {
    if (!state.focus.sequence || focusedSequence.current === state.focus.sequence || !visible || !expanded) return;
    let target: HTMLInputElement | HTMLButtonElement | undefined;
    if (state.focus.target === 'rename') {
      target = Array.from(list.current?.querySelectorAll<HTMLInputElement>('[data-page-rename-input]') || []).find(element => element.dataset.pageRenameInput === state.focus.pageId);
    } else if (state.focus.target === 'page') {
      const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[data-page-id]') || []);
      target = buttons.find(button => button.dataset.pageId === state.focus.pageId) || buttons.find(button => button.dataset.pageId === state.snapshot.activePageId);
    }
    // Creation can replace the active button with a rename input before
    // the active-page reveal runs. Only scroll this list, never the canvas.
    if (target) revealActivePageRow(list.current, { target });
    target?.focus({ preventScroll: true });
    if (target && document.activeElement === target) {
      if (target instanceof HTMLInputElement) target.select();
      // A focus request belongs to one interaction, not later route/expand
      // changes that happen to make the same page row visible again.
      focusedSequence.current = state.focus.sequence;
    }
  }, [state.focus, visible, expanded]);
  const pageRows = useMemo(() => {
    const candidates = state.snapshot.pages.filter(page => page.id !== state.reorder?.pageId);
    const preview = (id: string) => {
      const drag = state.reorder; if (!drag?.active) return '';
      if (id === drag.pageId) return ' is-page-reorder-source';
      if (drag.targetIndex < candidates.length && candidates[drag.targetIndex]?.id === id) return ' is-page-reorder-before';
      return drag.targetIndex >= candidates.length && candidates.at(-1)?.id === id ? ' is-page-reorder-after' : '';
    };
    return state.snapshot.pages.map(page => <SidebarPageRow key={page.id} page={page} active={state.snapshot.activePageId === page.id} rename={state.rename?.pageId === page.id ? state.rename : null} previewClass={preview(page.id)} />);
  }, [state.snapshot.pages, state.snapshot.activePageId, state.rename, state.reorder]);
  return <div data-editor-sidebar-pages="react" style={{ display: 'contents' }} onKeyDown={event => {
    if (sidebarPassesGlobalShortcut(event.nativeEvent)) return;
    event.stopPropagation();
    if (event.key === 'Escape' && store.getState().reorder) { event.preventDefault(); store.getState().finishReorder(store.getState().reorder!.pointerId, true); }
  }}>
    <div className="section-head" id="pages-section-header" style={{ display: visible ? '' : 'none' }}>
      <button className="section-head-copy section-head-toggle" id="pages-section-toggle" type="button" aria-expanded={expanded} aria-controls="page-tabs" onClick={event => { store.getState().patchUi({ pagesExpanded: !store.getState().ui.pagesExpanded }); }}>
        <span className="section-head-chevron" aria-hidden="true"><SidebarIcon name={expanded ? 'down' : 'right'} /></span><h2 id="pages-section-title">{expanded ? 'Pages' : state.snapshot.pages.find(page => page.id === state.snapshot.activePageId)?.name || 'Page'}</h2>
      </button>
      <div className="section-head-actions"><button className="section-icon-button" id="pages-find-button" type="button" data-action="open-sidebar-find" aria-label="Find" onClick={event => { store.getState().openFind(event.currentTarget); }}><SidebarIcon name="search" /></button>
        <button className="section-icon-button section-icon-button--add" id="add-page-button" type="button" data-action="add-page" aria-label="Add new page" disabled={!state.snapshot.canMutate || state.pending.includes('create-page')} onClick={event => { void store.getState().run({ type: 'create-page' }); }}><SidebarIcon name="plus" /></button></div>
    </div>
    <div ref={list} className="page-tabs" id="page-tabs" style={{ display: visible && expanded ? '' : 'none', height: state.snapshot.pagesHeight.value, minHeight: state.snapshot.pagesHeight.value, maxHeight: state.snapshot.pagesHeight.value }}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary || event.pointerType === 'touch' || !(event.target instanceof Element) || event.target.closest('[data-page-ready-target-id]')) return;
        const button = event.target.closest<HTMLButtonElement>('button[data-page-id]'); if (!button?.dataset.pageId) return;
        if (store.getState().beginReorder(button.dataset.pageId, event.pointerId, event.clientX, event.clientY)) { event.stopPropagation(); capture.current = { element: button, pointerId: event.pointerId }; try { button.setPointerCapture(event.pointerId); } catch { /* Delegated events remain available. */ } }
      }}
      onPointerMove={event => { if (store.getState().moveReorder(event.pointerId, event.clientX, event.clientY, rowBounds)) { event.preventDefault(); event.stopPropagation(); } }}
      onPointerUp={event => {
        if (store.getState().reorder?.pointerId !== event.pointerId) return;
        store.getState().moveReorder(event.pointerId, event.clientX, event.clientY, rowBounds);
        if (store.getState().finishReorder(event.pointerId)) { event.preventDefault(); event.stopPropagation(); }
      }} onPointerCancel={event => { store.getState().finishReorder(event.pointerId, true); }} onLostPointerCapture={event => { store.getState().finishReorder(event.pointerId, true); }}>
      {pageRows}
    </div>
    <SidebarSizeHandle kind="pages" hidden={!visible || !expanded} />
  </div>;
}
