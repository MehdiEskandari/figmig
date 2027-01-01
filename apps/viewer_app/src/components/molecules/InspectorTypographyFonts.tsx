import { useTypographyControls } from '../../features/inspector-typography/context';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import type { TypographyFontSet } from '../../features/inspector-typography/types';
import { InspectorTypographyIcon } from '../atoms/InspectorTypographyIcon';

const FONT_SETS: readonly [TypographyFontSet, string][] = [
  ['ALL', 'All fonts'], ['THIS_FILE', 'In this file'], ['POPULAR', 'Popular fonts'],
  ['GOOGLE', 'Google fonts'], ['VARIABLE', 'Variable fonts'], ['INSTALLED', 'Installed by you'],
];
/** Semantic rows and UI drafts only. Captured records and every font write stay native. */
export function InspectorTypographyFonts() {
  const { store: inspectorTypographyStore, selector: typographyOwnerSelector, definition: definitionOwner } = useTypographyControls();
  const menu = useStore(inspectorTypographyStore, state => state.fonts),
    scope = useStore(inspectorTypographyStore, state => state.scope),
    snapshot = useStore(inspectorTypographyStore, state => state.snapshot),
    root = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null), fontSet = useRef<HTMLButtonElement>(null),
    sets = useRef<HTMLDivElement>(null);
  const sequence = menu?.sequence;
  useLayoutEffect(() => {
    if (!menu) return;
    if (menu.kind === 'family') { search.current?.focus({ preventScroll: true }); search.current?.select(); }
    else root.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, [sequence]);
  useLayoutEffect(() => {
    if (!menu || menu.fontSetOpen) return;
    root.current?.querySelector<HTMLElement>(`[data-typography-font-index="${menu.index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sequence, menu?.index, menu?.fontSetOpen]);
  useLayoutEffect(() => {
    if (menu?.fontSetOpen) sets.current?.querySelector<HTMLElement>(`[data-typography-font-set-index="${menu.fontSetIndex}"]`)?.focus({ preventScroll: true });
  }, [sequence, menu?.fontSetOpen, menu?.fontSetIndex]);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => {
      if (inspectorTypographyStore.getState().fonts?.sequence !== menu.sequence) return;
      const target = event.target;
      if (!(target instanceof Node) || root.current?.contains(target) || sets.current?.contains(target)) return;
      const trigger = target instanceof Element ? target.closest(`[data-design-menu-trigger="typography-font-${menu.kind === 'family' ? 'family' : 'style'}"]`) : null;
      if (!trigger) inspectorTypographyStore.getState().closeFonts();
    };
    const resize = () => { if (inspectorTypographyStore.getState().fonts?.sequence === menu.sequence) inspectorTypographyStore.getState().closeFonts(); };
    document.addEventListener('pointerdown', outside, true); window.addEventListener('resize', resize);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', resize); };
  }, [sequence]);
  if (!menu || !scope?.available) return null;
  const family = menu.kind === 'family', width = family ? 240 : 167.453125, height = family ? 469 : 419;
  const clamp = (value: number, max: number) => Math.max(12, Math.min(value, Math.max(12, max)));
  const left = clamp(family ? menu.anchor.inspectorLeft - width : menu.anchor.left - 8, window.innerWidth - width - 12);
  const top = family ? Math.max(12, clamp(menu.anchor.top - 8, window.innerHeight - height - 12) - 4)
    : clamp(menu.anchor.top - 8, window.innerHeight - height - 12);
  const active = snapshot?.presentation?.variant === 'single' ? family ? snapshot.presentation.family : snapshot.presentation.fontStyle : '';
  const setRect = fontSet.current?.getBoundingClientRect();
  const restoreTrigger = () => {
    document.querySelector<HTMLElement>(`${typographyOwnerSelector} [data-design-menu-trigger="typography-font-${family ? 'family' : 'style'}"]`)?.focus({ preventScroll: true });
  };
  const choose = (index: number) => {
    if (!inspectorTypographyStore.getState().fontsCurrent(menu.sequence)) return;
    if (!family && index === menu.rows.length) {
      const trigger = document.querySelector<HTMLElement>(`${typographyOwnerSelector} [data-design-menu-trigger="typography-type-settings"]`);
      if (trigger) {
        const rect = trigger.getBoundingClientRect(), inspector = trigger.closest('.inspector-body')?.getBoundingClientRect();
        inspectorTypographyStore.getState().execute({ kind: 'font-axes', anchor: { left: rect.left, right: rect.right,
          top: rect.top, bottom: rect.bottom, inspectorLeft: inspector?.left ?? rect.left } });
        return;
      }
    }
    if (inspectorTypographyStore.getState().chooseFont(index) && index < menu.rows.length && !definitionOwner)
      document.querySelector<HTMLElement>('.viewer-canvas-focus-target[role="application"]')?.focus({ preventScroll: true });
  };
  return <div ref={root} className={`design-flyout-popover ${family ? `design-dialog-popover design-typography-font-family-popover${menu.dirty ? ' is-searching' : ''}` : 'design-select-menu-popover design-typography-font-style-popover'}`}
    style={{ left, top, width, height, zIndex: definitionOwner ? 128 : 48 }} role={family ? 'dialog' : 'listbox'} aria-label={family ? 'Fonts' : 'Font style'}
    data-design-menu-popover={family ? 'typography-font-family' : 'typography-font-style'} data-inspector-typography-font-menu={menu.kind} data-typography-owner={definitionOwner ? 'definition' : 'selection'}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const state = inspectorTypographyStore.getState(), before = state.fonts;
      if (!before || !state.fontsCurrent(before.sequence)) return;
      // Text caret keys and button activation keep their own browser behavior.
      const target = event.target as HTMLElement;
      const focusedRow = target.closest<HTMLElement>('[data-typography-font-index]'), focusedIndex = focusedRow ? Number(focusedRow.dataset.typographyFontIndex) : -1;
      // Pointer hover and scroll-induced enter must not choose a different row
      // from the one that actually owns this keyboard event.
      if (focusedRow && Number.isInteger(focusedIndex)) state.highlightFont(focusedIndex);
      if (target === search.current && ['Home', 'End', ' '].includes(event.key)) return;
      if (['Enter', ' '].includes(event.key) && target.closest('button') && !target.closest('[data-typography-font-index], [data-typography-font-set-index]')) return;
      if ((event.key === 'Enter' || event.key === ' ' && !family) && !before.fontSetOpen) {
        event.preventDefault(); event.stopPropagation(); choose(focusedRow ? focusedIndex : before.index); return;
      }
      if (!state.fontKey(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      if (before.fontSetOpen && ['Escape', 'Enter', ' '].includes(event.key)) {
        fontSet.current?.focus({ preventScroll: true });
      } else if (event.key === 'Escape') {
        restoreTrigger();
      } else if (!family) root.current?.querySelector<HTMLElement>(`[data-typography-font-index="${inspectorTypographyStore.getState().fonts?.index}"]`)?.focus({ preventScroll: true });
    }}>
    {family && <>
      <div className="design-typography-font-modal-header"><h2 className="design-typography-font-modal-title">Fonts</h2>
        <div className="design-popover-header-actions">
          <button type="button" className="design-icon-button design-icon-button--ghost" title="Apply variable" aria-label="Apply variable"
            onClick={() => inspectorTypographyStore.getState().execute({ kind: 'font-variables' })}><InspectorTypographyIcon name="applyVariable" /></button>
          <button type="button" className="design-icon-button design-icon-button--ghost" title="Close" aria-label="Close"
            onClick={() => { inspectorTypographyStore.getState().closeFonts(); restoreTrigger(); }}><InspectorTypographyIcon name="close" /></button>
        </div>
      </div>
      <div className="design-typography-font-modal-search-row"><label className="design-typography-font-search-shell">
        <span className="design-typography-font-search-icon" aria-hidden="true"><InspectorTypographyIcon name="search" /></span>
        <input ref={search} className="design-typography-font-search-input" type="search" role="searchbox" aria-label="Search fonts" placeholder="Search fonts" value={menu.query}
          aria-controls={`typography-font-results-${sequence}`} aria-activedescendant={menu.index >= 0 ? `typography-font-${sequence}-${menu.index}` : undefined}
          autoComplete="off" spellCheck={false} onChange={event => inspectorTypographyStore.getState().searchFonts(event.currentTarget.value)} />
        {menu.query ? <button type="button" className="design-typography-font-search-clear" title="Clear search" aria-label="Clear search"
          onClick={() => { inspectorTypographyStore.getState().searchFonts(''); search.current?.focus({ preventScroll: true }); }}><InspectorTypographyIcon name="clearSearch" /></button>
          : <span className="design-typography-font-search-clear" aria-hidden="true" />}
      </label></div>
      {!menu.dirty && <div className="design-typography-font-modal-set-row">
        <button ref={fontSet} type="button" role="combobox" className="design-typography-font-set-button" aria-label="Font set" aria-haspopup="listbox" aria-expanded={menu.fontSetOpen}
          onClick={() => inspectorTypographyStore.getState().toggleFontSet()}>
          <span className="design-typography-font-set-button-label">{FONT_SETS.find(row => row[0] === menu.fontSet)?.[1]}</span>
          <span className="design-typography-font-set-button-caret" aria-hidden="true"><InspectorTypographyIcon name="caretDown" /></span>
        </button>
      </div>}
      <div className="design-typography-font-result-count inspector-visually-hidden" aria-live="polite">{menu.rows.length} result{menu.rows.length === 1 ? '' : 's'} found</div>
    </>}
    <div id={`typography-font-results-${sequence}`} className={family ? 'design-typography-font-modal-list' : 'design-typography-font-style-list'} role={family ? 'listbox' : undefined} aria-label={family ? 'Font family' : undefined}>
      {menu.rows.map((row, index) => <span key={row.value} style={{ display: 'contents' }}>
        {!family && index === 9 && <div className="design-typography-font-style-divider" role="separator" />}
        <button type="button" className={`${family ? 'design-typography-font-menu-option' : 'design-typography-font-style-option'}${row.value.toLowerCase() === active.toLowerCase() ? ' is-active' : ''}${index === menu.index ? ' is-highlighted' : ''}`}
          role="option" aria-label={row.label} aria-selected={row.value.toLowerCase() === active.toLowerCase()} aria-posinset={index + 1} aria-setsize={menu.rows.length}
          id={`typography-font-${sequence}-${index}`} tabIndex={family ? -1 : index === menu.index ? 0 : -1} aria-disabled={!scope.editable || undefined} data-typography-font-index={index}
          onFocus={() => inspectorTypographyStore.getState().highlightFont(index)}
          onPointerMove={event => { if (event.pointerType !== 'touch' && (event.movementX || event.movementY)) inspectorTypographyStore.getState().highlightFont(index); }}
          onClick={() => choose(index)}>
          {!family && <InspectorTypographyIcon name="checkSmall16" size={16} />}
          <span className={family ? 'design-typography-font-menu-preview' : 'design-typography-font-style-label'} style={family ? { fontFamily: row.fontFamilyCss } : undefined}>{row.label}</span>
        </button>
      </span>)}
      {!menu.rows.length && <div className="design-typography-font-menu-empty">No fonts found</div>}
      {!family && <>
        <div className="design-typography-font-style-divider" role="separator" />
        <button type="button" className={`design-typography-font-style-option${menu.index === menu.rows.length ? ' is-highlighted' : ''}`} role="option" aria-selected="false"
          data-typography-font-index={menu.rows.length} tabIndex={menu.index === menu.rows.length ? 0 : -1}
          onFocus={() => inspectorTypographyStore.getState().highlightFont(menu.rows.length)} onClick={() => choose(menu.rows.length)}><InspectorTypographyIcon name="checkSmall16" size={16} /><span className="design-typography-font-style-label">Variable font axes…</span></button>
        <div className="design-typography-font-style-divider" role="separator" />
        <button type="button" className={`design-typography-font-style-option${menu.index === menu.rows.length + 1 ? ' is-highlighted' : ''}`} role="option" aria-selected="false"
          data-typography-font-index={menu.rows.length + 1} data-typography-font-aux="variable" tabIndex={menu.index === menu.rows.length + 1 ? 0 : -1}
          onFocus={() => inspectorTypographyStore.getState().highlightFont(menu.rows.length + 1)} onClick={() => choose(menu.rows.length + 1)}><InspectorTypographyIcon name="variableApply16" size={16} /><span className="design-typography-font-style-label">Apply variable…</span></button>
      </>}
    </div>
    {menu.fontSetOpen && setRect && createPortal(<div ref={sets} className="design-flyout-popover design-select-menu-popover design-typography-font-set-popover" role="listbox" aria-label="Font set"
      data-inspector-typography-font-set="true" data-typography-owner={definitionOwner ? 'definition' : 'selection'} style={{ width: 224, left: clamp(setRect.left, window.innerWidth - 236), top: clamp(setRect.top, window.innerHeight - 199), zIndex: definitionOwner ? 129 : 49 }}>
      {FONT_SETS.map(([value, label], index) => <span key={value} style={{ display: 'contents' }}>
        {[1, 2, 5].includes(index) && <div className="design-select-menu-divider" role="separator" />}
        <button type="button" className={`design-select-menu-option${value === menu.fontSet ? ' is-active' : ''}${index === menu.fontSetIndex ? ' is-highlighted' : ''}`}
          role="option" aria-selected={value === menu.fontSet} tabIndex={index === menu.fontSetIndex ? 0 : -1} data-typography-font-set-index={index}
          onFocus={() => inspectorTypographyStore.getState().highlightFontSet(index)}
          onPointerEnter={() => inspectorTypographyStore.getState().highlightFontSet(index)}
          onClick={() => { inspectorTypographyStore.getState().chooseFontSet(value); fontSet.current?.focus({ preventScroll: true }); }}>
          <span className="design-select-menu-option-label">{label}</span><span className="design-select-menu-option-check">{value === menu.fontSet && <InspectorTypographyIcon name="checkSmall16" size={16} />}</span>
        </button>
      </span>)}
    </div>, document.body)}
  </div>;
}
