import { useTypographyControls } from '../../features/inspector-typography/context';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { typographyPickerHeight, typographyPickerMenuId } from '../../features/inspector-typography/store';
import { InspectorLayoutIcon } from '../atoms/InspectorLayoutIcon';
import { InspectorTypographyIcon } from '../atoms/InspectorTypographyIcon';

const labels: Record<string, string> = { fontSize: 'Font size', lineHeight: 'Line height', letterSpacing: 'Letter spacing',
  fontWeight: 'Font weight', paragraphSpacing: 'Paragraph spacing', paragraphIndent: 'Paragraph indent', fontStyle: 'Font style', fontFamily: 'Font family' };

/** Catalog labels and picker UI only; definition/binding records remain native. */
export function InspectorTypographyVariables() {
  const { store: inspectorTypographyStore, selector: typographyOwnerSelector, definition: definitionOwner } = useTypographyControls();
  const menu = useStore(inspectorTypographyStore, state => state.variables), scope = useStore(inspectorTypographyStore, state => state.scope),
    root = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null), sets = useRef<HTMLDivElement>(null), setTrigger = useRef<HTMLButtonElement>(null),
    drag = useRef<{ sequence: number; pointerId: number; x: number; y: number; left: number; top: number; element: HTMLElement } | null>(null);
  const sequence = menu?.sequence;
  const endDrag = (cancel = false) => {
    const active = drag.current; drag.current = null;
    if (!active) return;
    if (cancel) inspectorTypographyStore.getState().moveVariables(active.left, active.top, active.sequence);
    if (active.element.hasPointerCapture(active.pointerId)) active.element.releasePointerCapture(active.pointerId);
  };
  useLayoutEffect(() => { search.current?.focus({ preventScroll: true }); }, [sequence]);
  useLayoutEffect(() => {
    if (!menu) return;
    if (menu.setOpen) sets.current?.querySelector<HTMLElement>(`[data-typography-variable-set-index="${menu.setIndex}"]`)?.focus({ preventScroll: true });
    else root.current?.querySelector<HTMLElement>(`[data-typography-variable-index="${menu.index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sequence, menu?.index, menu?.setIndex, menu?.setOpen]);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => {
      if (!inspectorTypographyStore.getState().variablesCurrent(menu.sequence)) return;
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest(`${typographyOwnerSelector} [data-design-menu-trigger="${definitionOwner && menu.property === 'fontFamily' ? 'typography-font-family' : typographyPickerMenuId(menu.property)}"]`)) return;
      inspectorTypographyStore.getState().closeVariables(menu.sequence);
    };
    const resize = () => inspectorTypographyStore.getState().closeVariables(menu.sequence);
    const blur = () => endDrag(true);
    document.addEventListener('pointerdown', outside, true); window.addEventListener('resize', resize); window.addEventListener('blur', blur);
    return () => { endDrag(); document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', resize); window.removeEventListener('blur', blur); };
  }, [sequence]);
  if (!menu || !scope?.available) return null;
  const state = () => inspectorTypographyStore.getState(), height = typographyPickerHeight(menu.property, menu.catalog, menu.query, window.innerHeight);
  const font = menu.property === 'fontStyle' || menu.property === 'fontFamily', prefix = font ? 'design-text-variable' : 'design-layout-guide-variable';
  const close = () => {
    if (!state().variablesCurrent(menu.sequence)) { state().closeVariables(menu.sequence); return; }
    state().closeVariables(menu.sequence);
    document.querySelector<HTMLElement>(`${typographyOwnerSelector} [data-design-menu-trigger="${definitionOwner && menu.property === 'fontFamily' ? 'typography-font-family' : typographyPickerMenuId(menu.property)}"]`)?.focus({ preventScroll: true });
  };
  const choose = (id: string) => {
    if (state().chooseVariable(id, menu.sequence) && !definitionOwner) document.querySelector<HTMLElement>('.viewer-canvas-focus-target[role="application"]')?.focus({ preventScroll: true });
  };
  const groups = new Map<string, typeof menu.catalog.rows[number][]>();
  menu.catalog.rows.forEach(row => { const key = font ? row.groupId || row.collection : row.collection;
    if (!groups.has(key)) groups.set(key, []); groups.get(key)!.push(row); });
  const submenu = menu.setOpen && <div ref={sets} id={`typography-number-variable-sets-${sequence}`} className={font ? 'design-text-variable-set-menu' : 'design-variable-set-menu'} role="listbox" aria-label="Variable set options">
    {menu.catalog.sets.map((row, index) => <span key={row.id} style={{ display: 'contents' }}>
      {(index === 1 || index === 2) && <div className={font ? 'design-text-variable-set-divider' : 'design-variable-set-menu-separator'} role="separator" />}
      <button className={font ? undefined : `design-variable-set-menu-option${row.id === menu.set ? ' is-selected' : ''}`} type="button" role="option" aria-selected={row.id === menu.set}
        tabIndex={index === menu.setIndex ? 0 : -1} data-typography-variable-set-index={index} onFocus={() => state().highlightVariableSet(index, menu.sequence)}
        onClick={() => { state().chooseVariableSet(row.id, menu.sequence); setTrigger.current?.focus({ preventScroll: true }); }}>
        <span className={font ? 'design-text-variable-set-check' : 'design-variable-set-menu-check'}>{(!font || row.id === menu.set) && <InspectorLayoutIcon name="checkSmall" />}</span>
        <span className={font ? undefined : 'design-variable-set-menu-label'}>{row.label}{index > 1 && (font ? <span className="design-text-variable-set-library-icon"><InspectorLayoutIcon name="variableLibrary" /></span> : <InspectorLayoutIcon name="variableLibrary" />)}</span>
      </button>
    </span>)}
  </div>;
  return <div ref={root} className={`design-flyout-popover ${font ? 'design-text-variable-picker' : 'design-layout-guide-variable-menu design-layout-dimension-variable-menu design-typography-metric-variable-menu'}`}
    style={{ left: menu.left, top: menu.top, width: 216, height, zIndex: definitionOwner ? 128 : 48 }} role="dialog" aria-label={`${labels[menu.property]} variable menu`} tabIndex={-1}
    data-design-menu-popover={typographyPickerMenuId(menu.property)} data-inspector-typography-variable-menu={menu.property} data-typography-owner={definitionOwner ? 'definition' : 'selection'} onKeyDown={event => {
      event.stopPropagation();
      if (!state().variablesCurrent(menu.sequence) || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Tab') {
        const all = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')].filter(element => element.offsetParent !== null);
        const index = all.indexOf(document.activeElement as HTMLElement);
        if (all.length && (event.shiftKey && index <= 0 || !event.shiftKey && index === all.length - 1)) { event.preventDefault(); all[event.shiftKey ? all.length - 1 : 0]?.focus(); }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (drag.current) endDrag(true);
        else if (menu.setOpen) { state().toggleVariableSet(menu.sequence); setTrigger.current?.focus({ preventScroll: true }); }
        else close();
        return;
      }
      const target = event.target as HTMLElement;
      if (target === search.current && ['Home', 'End', ' '].includes(event.key)) return;
      const count = menu.setOpen ? menu.catalog.sets.length : menu.catalog.rows.length;
      const index = menu.setOpen ? menu.setIndex : menu.index;
      if (count && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : (Math.max(0, index) + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
        if (menu.setOpen) state().highlightVariableSet(next, menu.sequence);
        else { state().highlightVariable(next, menu.sequence); if (target !== search.current) root.current?.querySelector<HTMLElement>(`[data-typography-variable-index="${next}"]`)?.focus({ preventScroll: true }); }
      } else if (['Enter', ' '].includes(event.key) && (target === search.current || target.closest('[data-typography-variable-index], [data-typography-variable-set-index]'))) {
        event.preventDefault();
        if (menu.setOpen) { const row = menu.catalog.sets[menu.setIndex]; if (row) state().chooseVariableSet(row.id, menu.sequence); setTrigger.current?.focus({ preventScroll: true }); }
        else { const row = menu.catalog.rows[menu.index]; if (row) choose(row.id); }
      }
    }}>
    {!font && <div className="design-layout-guide-variable-head" style={{ left: 0, right: 0, top: 0, width: 'auto', height: 8, minHeight: 8 }} onPointerDown={event => {
      if (event.button !== 0 || (event.target as Element).closest('button') || !state().variablesCurrent(menu.sequence)) return;
      event.preventDefault(); endDrag(); drag.current = { sequence: menu.sequence, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
        left: menu.left, top: menu.top, element: event.currentTarget }; event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      const active = drag.current;
      if (!active || active.pointerId !== event.pointerId || !state().variablesCurrent(active.sequence)) return;
      event.preventDefault(); state().moveVariables(Math.max(12, Math.min(window.innerWidth - 228, active.left + event.clientX - active.x)),
        Math.max(12, Math.min(window.innerHeight - height - 12, active.top + event.clientY - active.y)), active.sequence);
    }} onPointerUp={event => { if (drag.current?.pointerId === event.pointerId) endDrag(); }}
      onPointerCancel={event => { if (drag.current?.pointerId === event.pointerId) endDrag(true); }}
      onLostPointerCapture={event => { if (drag.current?.pointerId === event.pointerId) endDrag(true); }}>
      <button type="button" className="design-layout-guide-variable-close" style={{ position: 'absolute', right: 8, top: 8 }} aria-label="Close" title="Close" onClick={close}><InspectorLayoutIcon name="close" /></button>
    </div>}
    <label className={font ? 'design-text-variable-search-row' : 'design-layout-guide-variable-search'}>{font ? <span className="design-text-variable-search-icon"><InspectorTypographyIcon name="search" /></span> : <InspectorLayoutIcon name="searchSmall" />}
      <input ref={search} className={`${prefix}-search-input`} type="text" placeholder="Search" aria-label="Search" autoComplete="off" spellCheck={false}
        value={menu.query} aria-controls={`typography-number-variables-${sequence}`} aria-activedescendant={menu.index >= 0 ? `typography-number-variable-${sequence}-${menu.index}` : undefined}
        onChange={event => state().searchVariables(event.currentTarget.value, menu.sequence)} />
      {font && <button type="button" className="design-text-variable-close" aria-label="Close" title="Close" onClick={close}><InspectorLayoutIcon name="close" /></button>}
    </label>
    <div className={font ? 'design-text-variable-set-row' : 'design-layout-guide-variable-set'}><div className={`${prefix}-set-field`}>
      <div className={`${prefix}-set-label`}>Variable set</div>
      <button ref={setTrigger} className={`${prefix}-set-trigger`} type="button" role="combobox" aria-label="Variable set" aria-haspopup="listbox"
        aria-expanded={menu.setOpen} aria-controls={`typography-number-variable-sets-${sequence}`} onClick={() => state().toggleVariableSet(menu.sequence)}>
        <span>{menu.catalog.sets.find(row => row.id === menu.set)?.label || 'All libraries'}</span><InspectorLayoutIcon name="caretDown" /></button>
    </div><div className={font ? undefined : 'design-layout-guide-variable-set-actions'}>
      <button className={font ? 'design-text-variable-new' : 'design-layout-guide-variable-set-new'} type="button" title="New variable" aria-label="New variable" aria-disabled={!scope.editable || undefined}
        onClick={() => state().createVariable(menu.sequence)}><InspectorLayoutIcon name="plus" /></button>
    </div>{font && submenu}</div>
    {!font && submenu}
    <div id={`typography-number-variables-${sequence}`} className={`${prefix}-list${font && !menu.catalog.rows.length ? ' is-empty' : ''}`} role="listbox" aria-label={`${labels[menu.property]} variables`}>
      {[...groups].map(([groupId, rows]) => <div key={groupId} className={font ? 'design-text-variable-group' : undefined}>
        {(!font || !menu.query.trim()) && <div className={font ? 'design-text-variable-collection' : 'design-layout-guide-variable-group'}>{rows[0]?.collection}</div>}
        {rows.map((row, inGroup) => { const index = menu.catalog.rows.indexOf(row); return <span key={row.id} style={{ display: 'contents' }}>
          {font && row.folder && row.folder !== rows[inGroup - 1]?.folder && <div className="design-text-variable-folder">{row.folder}</div>}
          <button type="button" role="option" aria-selected={row.selected} disabled={row.unavailable}
          aria-label={row.unavailable ? `${row.leaf} · Unavailable` : undefined}
          aria-disabled={!scope.editable || row.unavailable || undefined} className={`${prefix}-row${row.selected ? ' is-active' : ''}${row.unavailable ? ' is-unavailable' : ''}${index === menu.index ? ' is-keyboard-highlighted' : ''}`}
          id={`typography-number-variable-${sequence}-${index}`} data-typography-variable-index={index} tabIndex={index === menu.index ? 0 : -1}
          onFocus={() => state().highlightVariable(index, menu.sequence)} onClick={() => choose(row.id)}>
          <span className={font ? 'design-text-variable-row-icon' : 'design-layout-guide-variable-token'}>{font ? <InspectorTypographyIcon name="variableString" /> : <InspectorLayoutIcon name="variableNumber" />}</span>
          <span className={font ? 'design-text-variable-row-name' : 'design-layout-guide-variable-name'} title={row.name}>{row.leaf}</span>
          <span className={font ? 'design-text-variable-row-value' : 'design-layout-guide-variable-meta'} title={[row.collection, row.value].filter(Boolean).join(' · ')}>{font ? row.value : row.value || row.collection}</span>
          {!font && <span className="design-layout-guide-variable-check">{row.selected && <InspectorLayoutIcon name="checkSmall" />}</span>}
        </button></span>; })}
      </div>)}
      {!menu.catalog.rows.length && <div className={`${prefix}-empty`}>{font ? menu.query.trim() ? 'No matches found for this search' : 'No variables available' : 'No matching number variables'}</div>}
    </div>
  </div>;
}
