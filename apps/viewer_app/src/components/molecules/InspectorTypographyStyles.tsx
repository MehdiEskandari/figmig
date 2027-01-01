import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { inspectorTypographyStore } from '../../features/inspector-typography/store';
import type { TypographyStyleRow } from '../../features/inspector-typography/types';
import { InspectorTypographyIcon } from '../atoms/InspectorTypographyIcon';
import { EffectStyleIcon } from '../atoms/EffectStyleIcon';

export function InspectorTypographyStyles() {
  const menu = useStore(inspectorTypographyStore, state => state.styles), scope = useStore(inspectorTypographyStore, state => state.scope);
  const root = useRef<HTMLDivElement>(null), form = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null), name = useRef<HTMLInputElement>(null);
  const sequence = menu?.sequence, creating = !!menu?.form;
  useLayoutEffect(() => { (creating ? name.current : search.current)?.focus({ preventScroll: true }); }, [sequence, creating]);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || root.current?.contains(target) || form.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-inspector-typography-root] [data-design-menu-trigger="typography-apply-styles"], [data-inspector-typography-root] [data-design-menu-trigger="typography-style-pill"]')) return;
      inspectorTypographyStore.getState().closeStyles(menu.sequence);
    };
    const resize = () => inspectorTypographyStore.getState().closeStyles(menu.sequence);
    document.addEventListener('pointerdown', outside, true); window.addEventListener('resize', resize);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', resize); };
  }, [sequence]);
  if (!menu || !scope?.available) return null;
  const width = 216, height = 381, clamp = (value: number, max: number) => Math.max(12, Math.min(value, Math.max(12, max)));
  const left = clamp(menu.anchor.inspectorLeft - width, window.innerWidth - width - 12);
  const top = Math.max(12, clamp(menu.anchor.top - 8, window.innerHeight - height - 12) - 4);
  const groups = new Map<string, { row: TypographyStyleRow; index: number }[]>();
  menu.catalog.rows.forEach((row, index) => { if (!groups.has(row.group)) groups.set(row.group, []); groups.get(row.group)!.push({ row, index }); });
  const close = () => {
    inspectorTypographyStore.getState().closeStyles(menu.sequence);
    document.querySelector<HTMLElement>(`[data-inspector-typography-root] [data-design-menu-trigger="${menu.trigger}"]`)?.focus({ preventScroll: true });
  };
  const choose = (row: TypographyStyleRow) => {
    if (inspectorTypographyStore.getState().chooseStyle(row.id, row.kind, menu.sequence))
      document.querySelector<HTMLElement>('.viewer-canvas-focus-target[role="application"]')?.focus({ preventScroll: true });
  };
  const key = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    const state = inspectorTypographyStore.getState(); if (!state.stylesCurrent(menu.sequence)) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (menu.query) { state.searchStyles('', menu.sequence); search.current?.focus({ preventScroll: true }); } else close();
      return;
    }
    const target = event.target as HTMLElement, focused = target.closest<HTMLElement>('[data-typography-style-index]');
    if (target !== search.current && !focused) return;
    const index = focused ? Number(focused.dataset.typographyStyleIndex) : menu.index;
    if (['Enter', ' '].includes(event.key) && (focused || event.key === 'Enter')) {
      const row = menu.catalog.rows[index]; if (row) { event.preventDefault(); event.stopPropagation(); choose(row); } return;
    }
    if (target === search.current && ['Home', 'End', ' '].includes(event.key)) return;
    const count = menu.catalog.rows.length; if (!count || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : (Math.max(0, index) + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
    state.highlightStyle(next, menu.sequence); root.current?.querySelector<HTMLElement>(`[data-typography-style-index="${next}"]`)?.focus({ preventScroll: true });
  };
  return <>
    <div ref={root} className="design-flyout-popover design-dialog-popover design-text-styles-popover" role="dialog" aria-label="Text styles"
      data-design-menu-popover="typography-text-styles" data-inspector-typography-styles={menu.sequence} style={{ left, top, width, height, zIndex: 48 }} onKeyDown={key}>
      <div className="design-popover-header"><h2 className="design-popover-title">Text styles</h2><div className="design-popover-header-actions">
        <button type="button" className="design-icon-button design-icon-button--ghost" aria-label="Team library" title="Team library" onClick={() => inspectorTypographyStore.getState().styleLibrary(menu.sequence)}><EffectStyleIcon name="teamLibrary" /></button>
        <button type="button" className="design-icon-button design-icon-button--ghost" aria-label="Create style" title="Create style" disabled={!scope.editable || creating}
          onClick={() => inspectorTypographyStore.getState().styleForm(true, menu.sequence)}><InspectorTypographyIcon name="plus" /></button>
        <button type="button" className="design-icon-button design-icon-button--ghost" aria-label="Close" title="Close" onClick={close}><InspectorTypographyIcon name="close" /></button>
      </div></div>
      <div className="design-popover-body design-popover-body--tight">
        <div className={`design-text-styles-search${menu.query ? ' is-populated' : ''}`}><span className="design-text-styles-search-icon" aria-hidden="true"><InspectorTypographyIcon name="search" /></span>
          <input ref={search} type="search" aria-label="Search" placeholder="Search" autoComplete="off" spellCheck={false} value={menu.query}
            onChange={event => inspectorTypographyStore.getState().searchStyles(event.currentTarget.value, menu.sequence)} />
          <button type="button" className="design-text-styles-search-clear" tabIndex={-1} aria-label="Clear search" onClick={() => { inspectorTypographyStore.getState().searchStyles('', menu.sequence); search.current?.focus({ preventScroll: true }); }}><InspectorTypographyIcon name="clearSearch" /></button>
        </div>
        <div className="design-text-styles-grid" role="grid" aria-label="Text styles">{[...groups].map(([group, rows]) =>
          <div className="design-text-style-group" role="rowgroup" data-design-text-style-group={group} key={group}>
            <div className="design-text-style-group-row" role="row"><div className="design-text-style-group-label" role="columnheader">{group}</div></div>
            {rows.map(({ row, index }) => <div className={`design-text-style-row${row.active ? ' is-active' : ''}`} role="row" aria-selected={row.active} key={`${row.kind}:${row.id}`}>
              <button type="button" className="design-text-style-row-main" role="rowheader" data-typography-style-index={index}
                tabIndex={menu.index === index ? 0 : -1} disabled={!scope.editable || row.unavailable || creating} onFocus={() => inspectorTypographyStore.getState().highlightStyle(index, menu.sequence)}
                onPointerEnter={() => inspectorTypographyStore.getState().highlightStyle(index, menu.sequence)} onClick={() => choose(row)}>
                <span className="design-text-style-row-preview" aria-hidden="true">Ag</span><span className="design-text-style-row-name">{row.name}</span><span className="design-text-style-row-metric"> · {row.metric}</span>
              </button>
              <button type="button" className="design-text-style-row-edit" aria-label="Edit style" title="Edit style" aria-haspopup="dialog" disabled={!scope.editable || row.kind !== 'style' || row.unavailable || creating}
                onClick={() => { const rect = root.current?.getBoundingClientRect(); if (rect) inspectorTypographyStore.getState().editStyle(row.id, { left: rect.left, bottom: rect.bottom }, menu.sequence); }}><InspectorTypographyIcon name="more" /></button>
            </div>)}
          </div>)}{!menu.catalog.rows.length && <div className="design-text-styles-empty">No styles found</div>}
        </div>
      </div>
    </div>
    {menu.form && createPortal(<div ref={form} className="design-text-style-editor design-typography-style-create" role="dialog" aria-label="Create text style" data-inspector-typography-style-create
      style={{ left: Math.max(8, left - 304), top: Math.max(8, Math.min(top + height - 240, window.innerHeight - 248)), width: 304, zIndex: 49 }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); inspectorTypographyStore.getState().styleForm(false, menu.sequence); }
        else if (event.key === 'Enter' && (event.target === name.current || event.metaKey || event.ctrlKey)) {
          event.preventDefault(); event.stopPropagation(); inspectorTypographyStore.getState().createStyle(menu.sequence);
        }
      }}>
      <header className="design-text-style-editor-head"><h2>Create text style</h2><div className="design-text-style-editor-head-actions"><button type="button" aria-label="Close" onClick={() => inspectorTypographyStore.getState().styleForm(false, menu.sequence)}><InspectorTypographyIcon name="close" /></button></div></header>
      <div className="design-text-style-editor-meta"><label><span>Name</span><input ref={name} aria-label="Name" placeholder="New text style" autoComplete="off" value={menu.form.name} disabled={!scope.editable}
        onChange={event => inspectorTypographyStore.getState().styleDraft('name', event.currentTarget.value, menu.sequence)} /></label>
        <label><span>Description</span><textarea aria-label="Description" placeholder="What's it for?" value={menu.form.description} disabled={!scope.editable} rows={2}
          onChange={event => inspectorTypographyStore.getState().styleDraft('description', event.currentTarget.value, menu.sequence)} /></label>
      </div><footer><button type="button" className="design-effect-style-create-submit" disabled={!scope.editable || !menu.form.name.trim()} onClick={() => inspectorTypographyStore.getState().createStyle(menu.sequence)}>Create style</button></footer>
    </div>, document.body)}
  </>;
}
