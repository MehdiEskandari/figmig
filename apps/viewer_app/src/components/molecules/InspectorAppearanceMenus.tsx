import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from 'zustand';
import type { AppearanceOpenMenu } from '../../features/inspector-appearance/ui-types';
import { inspectorAppearanceStore } from '../../features/inspector-appearance/store';
import { appearanceField, appearanceMenuKey } from '../../features/inspector-appearance/policy';
import { appearancePopoverPosition } from '../../features/inspector-appearance/menu-position';
import { trapAppearanceTab, trapAppearancePickerTab } from '../../features/inspector-appearance/interactions';
import { InspectorAppearanceIcon } from '../atoms/InspectorAppearanceIcon';
import { InspectorAppearanceNumericInput } from '../atoms/InspectorAppearanceField';
type Position = ReturnType<typeof appearancePopoverPosition>;
const styles = (position: Position): CSSProperties => ({ left: position.left, top: position.top, width: position.width, height: position.height, pointerEvents: 'auto', overflowY: 'auto' });
function ScrollArrow({ direction, root, visible }: { direction: 'up' | 'down'; root: HTMLElement | null; visible: boolean }) {
  const frame = useRef<number | null>(null);
  const stop = () => { if (frame.current !== null) cancelAnimationFrame(frame.current);frame.current = null; };
  useLayoutEffect(() => { if (!visible) stop();return stop; }, [root, visible]);
  return <div className="menu-primitive__scrollArrow__Om355 menu__scrollArrow__MLCVl" data-fpl-select-direction={direction} data-scroll-visible={visible} aria-hidden="true"
    onPointerEnter={() => { if (!root || !visible) return;stop();const tick = () => { root.scrollTop += direction === 'up' ? -7 : 7;frame.current = requestAnimationFrame(tick); };frame.current = requestAnimationFrame(tick); }} onPointerLeave={stop}>
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={direction === 'up' ? 'M11.646 10.146a.5.5 0 0 1 .708 0l2 2a.5.5 0 0 1-.708.708L12 11.207l-1.646 1.646a.5.5 0 1 1-.708-.707z' : 'M9.646 11.146a.5.5 0 0 1 .708 0L12 12.793l1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708'} /></svg>
  </div>;
}
export function InspectorAppearanceBlendMenu({ menu, depth, position }: { menu: AppearanceOpenMenu; depth: number; position: Position }) {
  const root = useRef<HTMLDivElement>(null), [scroll, setScroll] = useState({ up: false, down: false });
  const snapshot = menu.snapshot;
  const refresh = () => { const node = root.current;if (node) setScroll({ up: node.scrollTop > 0, down: node.scrollTop + node.clientHeight < node.scrollHeight - 1 }); };
  useLayoutEffect(refresh, [menu.anchor, position.height]);
  if (snapshot?.kind !== 'blend') return null;
  let index = 0, offset = 8;
  if (snapshot.source === 'row') return <div className="design-appearance-blend-select-menu" role="listbox" aria-label={snapshot.label} style={{ ...styles(position), overflow: 'hidden' }}>
    <div className="design-appearance-blend-select-list" role="menu" aria-label="Blend mode options" style={{ overflowY: 'auto' }}>
      <div className="design-appearance-blend-select-options" role="group" tabIndex={-1} style={{ height: position.contentHeight, minHeight: position.contentHeight }}>
        {snapshot.groups.map((group, groupIndex) => <span key={groupIndex} style={{ display: 'contents' }}>{group.map(option => {
          const current = index++, top = offset;offset += 24;
          return <div key={option.value} className={`design-appearance-blend-select-option${option.selected ? ' is-selected' : ''}`} role="option" aria-label={option.label} aria-selected={option.selected} aria-disabled={option.disabled}
            tabIndex={menu.index === current ? 0 : -1} style={{ top, height: 24 }} data-inspector-appearance-focus={`option:${depth}:${current}`}
            onPointerDown={event => event.preventDefault()} onClick={() => inspectorAppearanceStore.getState().chooseMenu(current, depth)}>
            {option.selected ? <InspectorAppearanceIcon name="checkSmall" /> : <span className="design-appearance-blend-select-check" />}<span className="design-appearance-blend-select-option-text">{option.label}</span>
          </div>;
        })}{groupIndex < snapshot.groups.length - 1 && (() => { const top = offset;offset += 17;return <div className="design-appearance-blend-select-separator" style={{ top, height: 17 }} aria-hidden="true" />; })()}</span>)}
      </div>
    </div>
  </div>;
  return <div ref={root} onScroll={refresh} className="design-appearance-blend-menu menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp" role="presentation" style={{ ...styles(position), height: undefined, maxHeight: position.height }}>
    <ul className="menu-primitive__list__i3VRn" role="menu" aria-label={snapshot.label} aria-orientation="vertical" tabIndex={-1}>
      <ScrollArrow direction="up" root={root.current} visible={scroll.up} />
      {snapshot.groups.map((group, groupIndex) => <ul className="menu__group__KwU4I" role="none" key={groupIndex}>{group.map(option => {
        const current = index++;
        return <li key={option.value} role="menuitemcheckbox" aria-checked={option.selected} aria-disabled={option.disabled} tabIndex={menu.index === current ? 0 : -1}
          className="menu__item__Tl2MO menu__selectItem__I9GzL" data-inspector-appearance-focus={`option:${depth}:${current}`}
          onPointerDown={event => event.preventDefault()} onClick={() => inspectorAppearanceStore.getState().chooseMenu(current, depth)}>
          <span className="menu__itemText__qcxtq menu__selectItemText__m9o3C"><span className="menu__selectIcon__zD-Q-" aria-hidden="true"><InspectorAppearanceIcon name="checkSmall" /></span>{option.label}</span>
        </li>;
      })}</ul>)}
      <ScrollArrow direction="down" root={root.current} visible={scroll.down} />
    </ul>
  </div>;
}
export function InspectorAppearanceModeMenu({ menu, depth, position }: { menu: AppearanceOpenMenu; depth: number; position: Position }) {
  const snapshot = menu.snapshot;
  const child = useStore(inspectorAppearanceStore, state => state.menus[1]?.descriptor);
  if (snapshot?.kind === 'variable-mode-main') return <div className="design-appearance-variable-menu design-appearance-variable-mode-menu" role="menu" aria-label="Apply variable mode" style={styles(position)}>
    <div className="design-appearance-variable-menu-item is-disabled" role="menuitemcheckbox" aria-checked="false" aria-disabled="true" tabIndex={-1}><span className="design-appearance-variable-menu-label">{snapshot.heading}</span></div>
    {snapshot.collections.map((row, index) => <button key={row.id} type="button" className="design-appearance-variable-menu-item design-appearance-variable-mode-collection" role="menuitemcheckbox" aria-checked={row.applied}
      aria-haspopup="menu" aria-expanded={child?.kind === 'variable-mode' && child.collectionId === row.id} disabled={row.disabled} tabIndex={menu.index === index ? 0 : -1}
      data-inspector-appearance-focus={`option:${depth}:${index}`} onPointerEnter={event => { if (event.pointerType !== 'touch') inspectorAppearanceStore.getState().openCollection(index); }}
      onClick={event => { const state = inspectorAppearanceStore.getState();if (state.openCollection(index, event.detail === 0) && event.detail !== 0) state.requestFocus(`option:${depth}:${index}`); }}><span className="design-appearance-variable-menu-label">{row.name}</span><span className="design-appearance-variable-menu-check design-appearance-variable-mode-chevron" aria-hidden="true"><InspectorAppearanceIcon name="caretRight" /></span></button>)}
  </div>;
  if (snapshot?.kind !== 'variable-mode') return null;
  const nested = snapshot.source === 'main';
  const option = (row: typeof snapshot.auto, index: number) => <button key={row.value} type="button" className={`design-appearance-variable-mode-option${row.selected ? ' is-selected' : ''}`}
    role={nested ? 'menuitemcheckbox' : 'option'} aria-checked={nested ? row.selected : undefined} aria-selected={nested ? undefined : row.selected}
    disabled={row.disabled} tabIndex={menu.index === index ? 0 : -1} data-inspector-appearance-focus={`option:${depth}:${index}`}
    onPointerDown={event => event.preventDefault()} onClick={() => inspectorAppearanceStore.getState().chooseMenu(index, depth)}><span className="design-appearance-variable-mode-check"><InspectorAppearanceIcon name="checkSmall" /></span><span>{row.label}</span></button>;
  return <div className={`design-appearance-variable-mode-select-menu${nested ? ' design-appearance-variable-mode-main-select-menu' : ''}`} role={nested ? 'menu' : 'listbox'} aria-label={snapshot.label} style={styles(position)}>
    {option(snapshot.auto, 0)}<div className="design-appearance-variable-mode-option-group" role={nested ? 'presentation' : 'group'} aria-label={nested ? undefined : 'Mode'}><div className="design-appearance-variable-mode-option-title" role={nested ? 'menuitemcheckbox' : undefined} aria-disabled={nested || undefined} aria-checked={nested ? false : undefined} tabIndex={-1}>Mode</div>{snapshot.modes.map((row, index) => option(row, index + 1))}</div>
  </div>;
}
export function InspectorAppearanceSmoothing({ position }: { position: Position }) {
  const snapshot = useStore(inspectorAppearanceStore, state => state.snapshot), field = appearanceField(snapshot, 'smoothing');
  const active = useStore(inspectorAppearanceStore, state => state.scope?.editable === true);
  if (!field) return null;
  const percent = field.value || 0;
  return <div className="design-corner-smoothing-dialog" role="dialog" aria-label="Corner smoothing" tabIndex={-1} data-inspector-appearance-focus="smoothing-dialog" style={styles(position)}
    onKeyDown={event => { if (event.key === 'Tab') trapAppearanceTab(event, event.currentTarget, event.currentTarget.ownerDocument.activeElement); }}>
    <div className="design-corner-smoothing-surface"><div className="design-corner-smoothing-header"><h2>Corner smoothing</h2><button type="button" className="design-corner-smoothing-close" aria-label="Close" onClick={() => inspectorAppearanceStore.getState().closeMenu(true, false)}><InspectorAppearanceIcon name="close" /></button></div>
      <div className="design-corner-smoothing-body" role="none"><div className="design-corner-smoothing-control" style={{ '--corner-smoothing-progress': percent / 100 } as CSSProperties}>
        <div className="design-corner-smoothing-slider-shell"><span className="design-corner-smoothing-track" aria-hidden="true" /><span className="design-corner-smoothing-fill" aria-hidden="true" /><span className="design-corner-smoothing-ios-marker" aria-hidden="true" /><span className="design-corner-smoothing-thumb" aria-hidden="true" />
          <input type="range" className="design-corner-smoothing-range" min="0" max="100" step="1" value={percent} aria-label="Corner smoothing" aria-valuetext={String(percent)} disabled={!active || !field.editable}
            onPointerDown={event => { if (event.button !== 0) return;if (inspectorAppearanceStore.getState().beginRange()) { try { event.currentTarget.setPointerCapture(event.pointerId); } catch { inspectorAppearanceStore.getState().finishRange(true); } } }}
            onChange={event => inspectorAppearanceStore.getState().setRange(Number(event.currentTarget.value))}
            onPointerUp={() => inspectorAppearanceStore.getState().finishRange()} onPointerCancel={() => inspectorAppearanceStore.getState().finishRange(true)} onLostPointerCapture={() => inspectorAppearanceStore.getState().finishRange(true)}
            onKeyDown={event => { if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) { event.stopPropagation();inspectorAppearanceStore.getState().beginRange(); } }}
            onKeyUp={event => { if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) { event.stopPropagation();inspectorAppearanceStore.getState().finishRange(); } }}
            onBlur={() => inspectorAppearanceStore.getState().finishRange()} /><span className="design-corner-smoothing-ios-label">iOS</span>
        </div><InspectorAppearanceNumericInput field={field} className="design-corner-smoothing-input" />
      </div></div>
    </div>
  </div>;
}
export function InspectorAppearanceVisibilityPicker({ position }: { position: Position }) {
  const catalog = useStore(inspectorAppearanceStore, state => state.catalog), query = useStore(inspectorAppearanceStore, state => state.query), source = useStore(inspectorAppearanceStore, state => state.sourceId);
  const sourceOpen = useStore(inspectorAppearanceStore, state => state.sourceMenuOpen), sourceIndex = useStore(inspectorAppearanceStore, state => state.sourceIndex), index = useStore(inspectorAppearanceStore, state => state.pickerIndex);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { root.current?.querySelector(`[data-inspector-appearance-focus="variable:${index}"]`)?.scrollIntoView({ block: 'nearest' }); }, [index, catalog]);
  const rows = catalog?.rows || [], sources = catalog?.sources || [];
  let collection = '', folder = '';
  return <div ref={root} className="design-flyout-popover design-text-variable-picker" role="dialog" aria-label="Visibility variable picker" tabIndex={-1} style={{ ...styles(position), overflow: 'hidden' }}
    onKeyDown={event => { event.stopPropagation();if (event.nativeEvent.isComposing) return;if (trapAppearancePickerTab(event, event.currentTarget, inspectorAppearanceStore.getState())) return;
      if (event.target instanceof HTMLInputElement && event.key === ' ') return;
      const key = (event.target as HTMLElement).dataset.inspectorAppearanceFocus;
      const origin = key === 'visibility-search' ? 'search' : key === 'visibility-list' ? 'list' : key?.startsWith('source:') ? 'source-option' : key === 'visibility-source' ? 'source-trigger' : 'other';
      if (inspectorAppearanceStore.getState().pickerKey(event.key, origin)) event.preventDefault(); }}>
    <div className="design-text-variable-search-row"><span className="design-text-variable-search-icon" aria-hidden="true"><InspectorAppearanceIcon name="search" /></span><input type="text" value={query} placeholder="Search" aria-label="Search visibility variables" autoComplete="off" spellCheck={false}
      data-inspector-appearance-focus="visibility-search" onChange={event => inspectorAppearanceStore.getState().setQuery(event.currentTarget.value)} /><button className="design-text-variable-close" data-inspector-appearance-focus="visibility-close" type="button" aria-label="Close" title="Close" onClick={() => inspectorAppearanceStore.getState().closeMenu()}><InspectorAppearanceIcon name="close" /></button></div>
    <div className="design-text-variable-set-row"><div className="design-text-variable-set-field"><div className="design-text-variable-set-label">Variable set</div><button className="design-text-variable-set-trigger" type="button" role="combobox" aria-label="Variable set" aria-haspopup="listbox" aria-expanded={sourceOpen}
      disabled={!sources.length} data-inspector-appearance-focus="visibility-source" onClick={() => inspectorAppearanceStore.getState().toggleSources()}><span>{sources.find(row => row.id === source)?.name || 'All libraries'}</span><InspectorAppearanceIcon name="caretDown" /></button></div>
      {catalog?.detachable ? <button className="design-text-variable-new" type="button" aria-label="Detach variable" title="Detach variable" onClick={() => inspectorAppearanceStore.getState().execute({ kind: 'detach-variable', property: 'visibility' })}><InspectorAppearanceIcon name="minus" /></button> : <span className="design-text-variable-new" aria-hidden="true" />}
      {sourceOpen && <div className="design-text-variable-set-menu" role="listbox" aria-label="Variable set options">{sources.map((row, sourceRowIndex) => row.divider ? <div key={`divider:${sourceRowIndex}`} className="design-text-variable-set-divider" role="separator" /> : <button key={row.id} className="design-text-variable-set-option" type="button" role="option" aria-selected={row.id === source} tabIndex={sourceIndex === sourceRowIndex ? 0 : -1}
        data-inspector-appearance-focus={`source:${sourceRowIndex}`} onClick={() => inspectorAppearanceStore.getState().setSource(row.id)}><span className="design-text-variable-set-check">{row.id === source && <InspectorAppearanceIcon name="checkSmall" />}</span><span>{row.name}{['IOS_27', 'MATERIAL_3', 'SIMPLE_DESIGN'].includes(row.id) && <span className="design-text-variable-set-library-icon" aria-hidden="true"><InspectorAppearanceIcon name="variableLibrary" /></span>}</span></button>)}</div>}
    </div>
    <div className={`design-text-variable-list${rows.length ? '' : ' is-empty'}`} role="listbox" aria-label="Variables" tabIndex={-1} data-inspector-appearance-focus="visibility-list">{rows.map((row, rowIndex) => {
      const heading = collection !== row.collectionId, folderHeading = heading || folder !== row.folder;collection = row.collectionId;folder = row.folder || '';
      return <span key={row.id} style={{ display: 'contents' }}>{heading && !query.trim() && <div className="design-text-variable-collection">{row.sourceLibraryName ? `${row.sourceLibraryName} / ` : ''}{row.collectionName}</div>}{folderHeading && row.folder && <div className="design-text-variable-folder">{row.folder}</div>}
        <button className={`design-text-variable-row${row.selected ? ' is-active' : ''}${row.disabled ? ' is-unavailable' : ''}${index === rowIndex ? ' is-keyboard-highlighted' : ''}`} type="button" role="option" aria-selected={row.selected} aria-disabled={row.disabled || undefined} aria-label={row.disabled ? `${row.leaf} · Unavailable` : row.leaf} disabled={row.disabled} tabIndex={-1}
          data-inspector-appearance-focus={`variable:${rowIndex}`} onClick={() => inspectorAppearanceStore.getState().execute({ kind: 'bind-visibility', variableId: row.id })}><span className="design-text-variable-row-icon" aria-hidden="true"><InspectorAppearanceIcon name="componentPropBoolean" /></span><span className="design-text-variable-row-name">{row.leaf}</span><span className="design-text-variable-row-value">{row.value}</span></button>
      </span>;
    })}{!rows.length && <div className="design-text-variable-empty">{query.trim() ? 'No matches found for this search' : 'No variables available'}</div>}</div>
  </div>;
}
export function InspectorAppearanceMenu({ menu, depth, viewport }: { menu: AppearanceOpenMenu; depth: number; viewport: { width: number; height: number; inspectorLeft: number } }) {
  const catalog = useStore(inspectorAppearanceStore, state => state.catalog), query = useStore(inspectorAppearanceStore, state => state.query);
  const position = appearancePopoverPosition(menu, viewport, catalog, query);
  return <div data-inspector-appearance-popup={appearanceMenuKey(menu.descriptor)} data-inspector-appearance-depth={depth} style={{ display: 'contents', pointerEvents: 'auto' }}
    onKeyDown={event => {
      event.stopPropagation();if (event.nativeEvent.isComposing) return;
      if (menu.descriptor.kind === 'visibility-variables') return;
      if (menu.descriptor.kind === 'smoothing') { if (event.key === 'Escape') { event.preventDefault();inspectorAppearanceStore.getState().closeMenu(true, true); }return; }
      if (event.key === 'Tab') { event.preventDefault();inspectorAppearanceStore.getState().closeMenu();return; }
      if (inspectorAppearanceStore.getState().menuKey(event.key, depth)) event.preventDefault();
    }}>
    {menu.descriptor.kind === 'blend' ? <InspectorAppearanceBlendMenu menu={menu} depth={depth} position={position} />
      : menu.descriptor.kind === 'smoothing' ? <InspectorAppearanceSmoothing position={position} />
      : menu.descriptor.kind === 'visibility-variables' ? <InspectorAppearanceVisibilityPicker position={position} />
      : <InspectorAppearanceModeMenu menu={menu} depth={depth} position={position} />}
  </div>;
}
