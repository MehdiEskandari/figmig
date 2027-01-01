import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { GuidesState } from './store';
import type { GuideMenu } from './types';
import { selectGuideVariables } from './catalog';
import { createGuideMenuDrag } from './menu-drag';
import { InspectorGuideIcon } from '../../components/atoms/InspectorGuideIcon';
import { InspectorGuideRow } from '../../components/molecules/InspectorGuideRow';
import { InspectorGuideSettings } from '../../components/organisms/InspectorGuideSettings';
import { InspectorGuideVariableCreate } from '../../components/organisms/InspectorGuideVariableCreate';

export function InspectorGuidesHost({ store }: { store: StoreApi<GuidesState> }) {
  const state = useStore(store, value => value), root = useRef<HTMLElement>(null), settings = useRef<HTMLDivElement>(null), child = useRef<HTMLDivElement>(null);
  const anchors = useRef<{ token: string; parent: HTMLElement; child: HTMLElement | null; childRect: DOMRect | null } | null>(null);
  const variableCreateAnchor = useRef<HTMLElement | null>(null);
  const menuDrag = useRef<ReturnType<typeof createGuideMenuDrag> | null>(null);
  useLayoutEffect(() => {
    const controller = createGuideMenuDrag(store);menuDrag.current = controller;
    return () => { if (menuDrag.current === controller) menuDrag.current = null;controller.dispose(); };
  }, [store]);
  const [parentStyle, setParentStyle] = useState<CSSProperties>({}), [childStyle, setChildStyle] = useState<CSSProperties>({});
  const { token, snapshot, menu } = state;
  function open(next: GuideMenu, anchor: HTMLElement) {
    const held = store.getState();if (!held.token) return;
    if (held.menu?.kind === next.kind && held.menu.index === next.index && held.menu.field === next.field) { close(!!next.parent);return; }
    if (next.parent && anchors.current?.token === held.token) {
      anchors.current.child = anchor;anchors.current.childRect = anchor.getBoundingClientRect();
    } else anchors.current = { token: held.token, parent: anchor, child: null, childRect: null };
    held.openMenu(held.token, next);
  }
  function close(parent = false) {
    const held = store.getState(), previous = document.activeElement;
    if (!held.token || !held.closeMenu(held.token, parent)) return;
    const target = parent ? anchors.current?.child : anchors.current?.parent;
    const trigger = target?.dataset.designMenuTrigger;
    requestAnimationFrame(() => {
      const restored = target?.isConnected ? target : trigger ? document.querySelector<HTMLElement>(`[data-inspector-guides-menus="react"] [data-design-menu-trigger="${CSS.escape(trigger)}"]`) : null;
      if (store.getState().token === held.token && restored?.isConnected && (document.activeElement === previous || document.activeElement === document.body)) restored.focus({ preventScroll: true });
    });
  }
  const row = menu && snapshot?.rows[menu.index];
  const savedPosition = menu && state.menuPositions?.[menu.index];
  const savedVariablePosition = menu?.kind === 'variables' && state.variableMenuPositions?.[`${menu.index}:${menu.field}`];
  useLayoutEffect(() => {
    if (!token || !menu || !root.current) return;
    if (!anchors.current || anchors.current.token !== token || menu.kind === 'settings' && anchors.current.parent.dataset.designMenuTrigger !== `layout-guide-settings-${menu.index}`) {
      const target = root.current.querySelector<HTMLElement>(`[data-design-menu-trigger="layout-guide-settings-${menu.index}"]`);
      if (!target) { store.getState().closeMenu(token);return; }
      anchors.current = { token, parent: target, child: null, childRect: null };
    }
    const held = anchors.current;
    const place = () => {
      if (!held.parent.isConnected || store.getState().token !== token) return;
      let parentPosition: { left: number; top: number } | null = null;
      if (menu.kind === 'settings' || menu.parent) {
        const position = store.getState().place(token, { kind: 'settings', index: menu.index }, held.parent.getBoundingClientRect());
        if (position) {
          const height = settings.current?.getBoundingClientRect().height || position.height;
          parentPosition = savedPosition ? {
            left: Math.max(12, Math.min(Math.max(12, innerWidth - position.width - 12), savedPosition.left)),
            top: Math.max(12, Math.min(Math.max(12, innerHeight - height - 12), savedPosition.top)),
          } : position;
        }
        setParentStyle(position && parentPosition ? { ...parentPosition, width: position.width, maxHeight: Math.max(1, innerHeight - parentPosition.top - 12) } : {});
      }
      if (menu.kind !== 'settings') {
        let rect = held.child?.isConnected ? held.child.getBoundingClientRect() : held.childRect || held.parent.getBoundingClientRect();
        if (parentPosition && settings.current && held.child && settings.current.contains(held.child)) {
          const previous = settings.current.getBoundingClientRect();
          rect = new DOMRect(rect.left + parentPosition.left - previous.left, rect.top + parentPosition.top - previous.top, rect.width, rect.height);
        }
        const position = store.getState().place(token, menu, rect);
        const height = child.current?.getBoundingClientRect().height || position?.height || 0;
        const childPosition = position && savedVariablePosition ? {
          left: Math.max(12, Math.min(Math.max(12, innerWidth - position.width - 12), savedVariablePosition.left)),
          top: Math.max(12, Math.min(Math.max(12, innerHeight - height - 12), savedVariablePosition.top)),
        } : position;
        setChildStyle(position && childPosition ? { left: childPosition.left, top: childPosition.top, width: position.width, ...(menu.kind === 'variables' || menu.kind === 'styles' ? { height: position.height } : {}) } : {});
      }
    };
    place();
    const outside = (event: PointerEvent) => {
      const element = event.target as Element;
      if (element.closest?.('[data-inspector-guides-menus="react"],[data-paint-editor-root="true"][data-paint-editor-collection="layoutGrids"],[data-paint-definition-collection="layoutGrids"],#design-flyout-root .design-color-picker-popover') || held.parent.contains(element)) return;
      close();
    };
    document.addEventListener('pointerdown', outside, true);window.addEventListener('resize', place);window.addEventListener('scroll', place, true);
    return () => { document.removeEventListener('pointerdown', outside, true);window.removeEventListener('resize', place);window.removeEventListener('scroll', place, true); };
  }, [token, menu, row?.type, savedPosition?.left, savedPosition?.top, savedVariablePosition && savedVariablePosition.left, savedVariablePosition && savedVariablePosition.top]);
  useLayoutEffect(() => {
    if (!token || !menu) return;
    const carrier = menu.kind === 'settings' ? settings.current : child.current;
    const options = Array.from(carrier?.querySelectorAll<HTMLElement>('[role="option"]:not([disabled])') || []);
    const selected = options.find(option => option.getAttribute('aria-selected') === 'true') || options[0];
    options.forEach(option => { option.tabIndex = option === selected ? 0 : -1; });
    (carrier?.querySelector<HTMLElement>('input:not([disabled])') || selected || carrier?.querySelector<HTMLElement>('button:not([disabled])'))?.focus({ preventScroll: true });
  }, [token, menu]);
  useLayoutEffect(() => {
    if (menu?.kind !== 'variables') return;
    const options = Array.from(child.current?.querySelectorAll<HTMLElement>('[role="option"]:not([disabled])') || []);
    const selected = options.find(option => option === document.activeElement) || options.find(option => option.getAttribute('aria-selected') === 'true') || options[0];
    options.forEach(option => { option.tabIndex = option === selected ? 0 : -1; });
  }, [token, menu, state.query, snapshot?.variables]);
  const dragHandlers = (carrier: 'settings' | 'variables') => ({
    onPointerDown(event: ReactPointerEvent<HTMLElement>) {
      const dialog = carrier === 'settings' ? settings.current : child.current;
      if (event.button !== 0 || (event.target as Element).closest('button,input,[role="combobox"]') || !dialog) return;
      if (menuDrag.current?.begin(event.currentTarget, event.pointerId, event.clientX, event.clientY, dialog.getBoundingClientRect(), carrier)) {
        event.preventDefault();event.stopPropagation();
      }
    },
    onPointerMove(event: ReactPointerEvent<HTMLElement>) { menuDrag.current?.move(event.pointerId, event.clientX, event.clientY, { width: innerWidth, height: innerHeight }); },
    onPointerUp(event: ReactPointerEvent<HTMLElement>) { if (menu) menuDrag.current?.end(event.pointerId, menu); },
    onPointerCancel(event: ReactPointerEvent<HTMLElement>) { if (menu) menuDrag.current?.end(event.pointerId, menu); },
    onLostPointerCapture(event: ReactPointerEvent<HTMLElement>) { if (menu && !event.currentTarget.hasPointerCapture(event.pointerId)) menuDrag.current?.end(event.pointerId, menu); },
  });
  if (!token || !snapshot?.visible) return null;
  const command = (kind: 'remove' | 'visibility', index: number) => { store.getState().command(token, { kind, index }); };
  const options = menu?.kind === 'alignment'
    ? [{ value: 'STRETCH', label: 'Stretch' }, { value: 'MIN', label: row?.type === 'ROWS' ? 'Top' : 'Left' }, { value: 'CENTER', label: 'Center' }, { value: 'MAX', label: row?.type === 'ROWS' ? 'Bottom' : 'Right' }]
    : [{ value: 'GRID', label: 'Grid' }, { value: 'COLUMNS', label: 'Columns' }, { value: 'ROWS', label: 'Rows' }];
  const variables = selectGuideVariables(snapshot.variables, menu?.field, state.query);
  const variableLabel = menu?.field === 'size' ? row?.type === 'ROWS' ? 'Height' : row?.type === 'COLUMNS' ? 'Width' : 'Size'
    : menu?.field === 'margin' ? 'Margin' : menu?.field === 'gutter' ? 'Gutter' : 'Count';
  const activeVariable = menu?.field && row?.fields[menu.field].bindingId;
  const groups = [...new Set(variables.map(variable => variable.collection))];
  return <>
    <section ref={root} className={`design-section${snapshot.rows.length ? '' : ' is-layout-guide-empty'}`} data-design-section="layoutGuide" data-inspector-guides="react" data-open={state.expanded ? 'true' : 'false'}
      onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <div className="design-section-toggle"><button className="design-section-toggle-button" type="button" data-action="toggle-design-section" data-section-id="layoutGuide"
        aria-expanded={state.expanded} aria-controls="design-section-body-layoutGuide" data-design-readonly-allowed="true" onClick={() => store.getState().toggle(token)}>
        <span className="design-section-leading-caret"><InspectorGuideIcon name="caretDown" /></span><h2 className="design-section-heading"><span className="design-section-title">Layout guide</span></h2>
      </button><span className="design-section-trailing"><span className="design-section-actions design-layout-guide-header-actions">
        <button className={`design-fill-header-action${menu?.kind === 'styles' ? ' is-open' : ''}`} type="button" title="Apply styles" aria-label="Layout guide, Apply styles"
          data-design-menu-trigger="layout-guide-apply-styles" data-design-readonly-allowed="true" aria-haspopup="dialog" aria-expanded={menu?.kind === 'styles'} onClick={event => open({ kind: 'styles', index: -1 }, event.currentTarget)}><InspectorGuideIcon name="fillStylesVariables" /></button>
        <button className="design-fill-header-action" type="button" title="Add layout guide" aria-label="Add layout guide" data-design-layout-guide-add="true" disabled={!snapshot.editable}
          onClick={() => store.getState().command(token, { kind: 'add' })}><InspectorGuideIcon name="plus" /></button>
      </span></span></div>
      <div className="design-section-body" id="design-section-body-layoutGuide">
        {snapshot.styleName && <div className="design-effect-consumed-style-row"><button className="design-effect-consumed-style-title is-active" type="button"
          data-design-menu-trigger="layout-guide-apply-styles" aria-haspopup="dialog" aria-expanded={menu?.kind === 'styles'} aria-current="true" aria-label={`Layout guide style: ${snapshot.styleName}`}
          onClick={event => open({ kind: 'styles', index: -1 }, event.currentTarget)}><span className="design-effect-consumed-style-icon"><InspectorGuideIcon name={snapshot.rows[0]?.type === 'COLUMNS' ? 'layoutGuideColumns' : snapshot.rows[0]?.type === 'ROWS' ? 'layoutGuideRows' : 'layoutGuideGrid'} /></span><span className="design-effect-consumed-style-name">{snapshot.styleName}</span></button></div>}
        <div className={`design-layout-guide-list${snapshot.rows.length ? '' : ' is-empty'}`}>{snapshot.rows.map((value, index) => ({ value, index })).reverse().map(({ value, index }) =>
          <InspectorGuideRow key={index} row={value} index={index} editable={snapshot.editable} menu={menu} open={open} command={command} />)}</div>
      </div>
    </section>
    {menu && createPortal(<div className="design-flyout-root" style={{ zIndex: 47 }} data-inspector-guides-menus="react" data-design-readonly-allowed="true"
      onClick={event => event.stopPropagation()} onInput={event => event.stopPropagation()} onChange={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()} onFocus={event => event.stopPropagation()} onBlur={event => event.stopPropagation()}
      onKeyDownCapture={event => {
        if (event.key === 'Escape' && menuDrag.current?.cancel()) { event.preventDefault();event.stopPropagation();close(!!menu.parent); }
      }}
      onKeyDown={event => {
        event.stopPropagation();if (event.key === 'Escape') { event.preventDefault();close(!!menu.parent);return; }
        const fromVariableSearch = menu.kind === 'variables' && (event.target as HTMLElement).classList.contains('design-layout-guide-variable-search-input');
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && ((event.target as HTMLElement).tagName !== 'INPUT' || fromVariableSearch)) {
          const rows = Array.from(child.current?.querySelectorAll<HTMLElement>('[role="option"]:not([disabled])') || []);if (!rows.length) return;
          event.preventDefault();const position = rows.indexOf(document.activeElement as HTMLElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : position < 0 ? event.key === 'ArrowDown' ? 0 : rows.length - 1 : (position + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
          rows.forEach((row, index) => { row.tabIndex = index === next ? 0 : -1; });rows[next]?.focus();
        }
      }}>
      {row && (menu.kind === 'settings' || menu.kind === 'variables' && menu.parent) && <InspectorGuideSettings store={store} token={token} row={row} index={menu.index} style={parentStyle} dialogRef={settings}
        open={open} close={() => close()} color={element => store.getState().openNative(token, 'color', menu.index, null, element)} drag={dragHandlers('settings')} />}
      {(menu.kind === 'type' || menu.kind === 'alignment') && <div ref={child} className="design-flyout-popover design-select-menu-popover design-layout-guide-type-menu" style={childStyle} role="listbox" aria-label={menu.kind === 'type' ? 'Layout guide type' : 'Layout guide stripe type'}>
        <div className="design-select-menu-list">{options.map(option => {
          const selected = (menu.kind === 'type' ? row?.type : row?.alignment) === option.value;
          return <button key={option.value} type="button" role="option" aria-selected={selected} className={`design-select-menu-option${selected ? ' is-active' : ''}`}
            data-design-value={option.value} disabled={!snapshot.editable} onClick={() => store.getState().command(token, { kind: menu.kind === 'type' ? 'type' : 'alignment', index: menu.index, value: option.value })}>
            <span className="design-select-menu-option-label">{option.label}</span><span className="design-select-menu-option-check">{selected && <InspectorGuideIcon name="checkSmall" />}</span>
          </button>;
        })}</div>
      </div>}
      {menu.kind === 'variables' && <div ref={child} className="design-flyout-popover design-layout-guide-variable-menu" style={childStyle} role="dialog" aria-label={`${variableLabel} variable menu`}>
        <div className="design-layout-guide-variable-head"><div className="design-layout-guide-variable-title">{variableLabel} variable</div><button className="design-layout-guide-variable-close" type="button" aria-label="Close variable picker" onClick={() => close(true)}><InspectorGuideIcon name="close" /></button></div>
        <label className="design-layout-guide-variable-search" aria-label="Search variables" data-layout-guide-variable-drag-handle="true" {...dragHandlers('variables')}><InspectorGuideIcon name="searchSmall" /><input type="text" className="design-layout-guide-variable-search-input" value={state.query} placeholder="Search" autoComplete="off" spellCheck={false} onChange={event => store.getState().search(token, event.target.value)} /></label>
        <div className="design-layout-guide-variable-set"><div className="design-layout-guide-variable-set-field"><div className="design-layout-guide-variable-set-label">Variable set</div><button className="design-layout-guide-variable-set-trigger" type="button" aria-label="Variable set"><span>All libraries</span><InspectorGuideIcon name="caretDown" /></button></div>
          <div className="design-layout-guide-variable-set-actions"><button className="design-layout-guide-variable-set-new" type="button" title="New variable" aria-label="New variable" disabled={!snapshot.editable}
            onClick={event => { variableCreateAnchor.current = event.currentTarget;
              if (menu.field) store.getState().openVariableCreation(token, menu.index, menu.field); }}><InspectorGuideIcon name="plus" /></button></div></div>
        <div className="design-layout-guide-variable-list" role="listbox" aria-label={`${variableLabel} variables`}>{groups.map(group => <div key={group} style={{ display: 'contents' }}><div className="design-layout-guide-variable-group">{group}</div>
          {variables.filter(variable => variable.collection === group).map(variable => <button key={variable.id} className={`design-layout-guide-variable-row${activeVariable === variable.id ? ' is-active' : ''}`} type="button" role="option" aria-selected={activeVariable === variable.id} data-design-value={variable.id} disabled={!snapshot.editable}
            onClick={() => menu.field && store.getState().command(token, { kind: 'bind', index: menu.index, field: menu.field, id: variable.id })}><span className="design-layout-guide-variable-token"><InspectorGuideIcon name="variableNumber" /></span><span className="design-layout-guide-variable-name" title={variable.name}>{variable.name.split('/').pop()?.trim()}</span><span className="design-layout-guide-variable-meta" title={[variable.collection, variable.value].filter(Boolean).join(' · ')}>{variable.value || variable.collection}</span><span className="design-layout-guide-variable-check">{activeVariable === variable.id && <InspectorGuideIcon name="checkSmall" />}</span></button>)}</div>)}
          {!variables.length && <div className="design-layout-guide-variable-empty">No matching number variables</div>}
        </div><div className="design-layout-guide-variable-footer"><button className="design-layout-guide-variable-row is-action" type="button" disabled={!snapshot.editable} onClick={() => menu.field && store.getState().command(token, { kind: 'detach-variable', index: menu.index, field: menu.field })}>
          <span className="design-layout-guide-variable-token"><InspectorGuideIcon name="minus" /></span><span className="design-layout-guide-variable-name">Detach variable</span><span className="design-layout-guide-variable-check" /></button></div>
      </div>}
      {menu.kind === 'styles' && <div ref={child} className="design-flyout-popover design-dialog-popover design-text-styles-popover" style={childStyle} role="dialog" aria-label="Layout guide styles" data-design-menu-popover="layout-guide-apply-styles">
        <div className="design-popover-header"><h2 className="design-popover-title">Layout guide styles</h2><div className="design-popover-header-actions"><button className="design-icon-button design-icon-button--ghost" type="button" aria-label="Close" onClick={() => close()}><InspectorGuideIcon name="close" /></button></div></div>
        <div className="design-popover-body design-popover-body--tight"><div className="design-text-styles-grid" role="listbox" aria-label="Layout guide styles"><div className="design-style-picker-list">
          {snapshot.styles.map(style => <button key={style.id} className={`design-style-picker-row${style.active ? ' is-active' : ''}`} type="button" role="option" aria-selected={style.active} disabled={!snapshot.editable || !snapshot.canApplyStyle}
            data-design-grid-style-id={style.id} onClick={() => store.getState().command(token, { kind: 'apply-style', id: style.id })}><span className="design-style-picker-prefix" /><span className="design-style-picker-name" title={style.name}>{style.name}</span></button>)}
          {!snapshot.styles.length && <div className="design-text-styles-empty">No layout guide styles found</div>}
        </div></div></div>
      </div>}
      {state.variableCreation && <InspectorGuideVariableCreate store={store} token={token} anchor={variableCreateAnchor.current} />}
    </div>, document.body)}
  </>;
}
