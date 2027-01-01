import type { CSSProperties, KeyboardEvent, RefObject } from 'react';
import type { PageCommand, PageMenu, PageSnapshot } from '../../features/inspector-page/types';
import { InspectorAppearanceIcon } from '../atoms/InspectorAppearanceIcon';

export function InspectorPageVariableMenus({ snapshot, menu, mainStyle, modeStyle, mainRef, modeRef, choose, submenu, back, close }: {
  snapshot: PageSnapshot; menu: PageMenu; mainStyle: CSSProperties; modeStyle: CSSProperties;
  mainRef: RefObject<HTMLDivElement | null>; modeRef: RefObject<HTMLDivElement | null>;
  choose(command: PageCommand): void; submenu(id: string): void; back(id: string): void; close(): void;
}) {
  const fromMain = menu.kind === 'collections' || menu.fromMain;
  const collection = menu.kind === 'modes' ? snapshot.collections.find(entry => entry.id === menu.collectionId) : null;
  const key = (event: KeyboardEvent<HTMLDivElement>, modes: boolean) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'ArrowLeft', 'Enter', ' ', 'Escape'].includes(event.key)) return;
    event.preventDefault();event.stopPropagation();
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(modes ? '.design-appearance-variable-mode-option' : '.design-page-variable-mode-collection'));
    const index = Math.max(0, buttons.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLButtonElement));
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : ['ArrowDown', 'ArrowUp'].includes(event.key) ? (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length : -1;
    if (next >= 0) { buttons.forEach((button, i) => { button.tabIndex = i === next ? 0 : -1; });buttons[next]?.focus({ preventScroll: true }); }
    else if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight' && !modes) buttons[index]?.click();
    else if ((event.key === 'ArrowLeft' || event.key === 'Escape') && modes && fromMain && collection) back(collection.id);
    else if (event.key === 'Escape') close();
  };
  const option = (label: string, value: string, selected: boolean) => <button key={value} type="button"
    className={`design-appearance-variable-mode-option${selected ? ' is-selected' : ''}`} tabIndex={selected ? 0 : -1}
    role={fromMain ? 'menuitemcheckbox' : 'option'} aria-checked={fromMain ? selected : undefined} aria-selected={!fromMain ? selected : undefined}
    aria-disabled={!snapshot.editable} data-design-menu-option="true" data-design-action="set-page-variable-mode"
    data-design-property={collection?.id} data-design-value={value}
    onClick={() => { if (snapshot.editable && collection) choose({ kind: 'mode', collectionId: collection.id, modeId: value }); }}>
    <span className="design-appearance-variable-mode-check"><InspectorAppearanceIcon name="checkSmall" /></span><span>{label}</span>
  </button>;
  return <>
    {fromMain && <div ref={mainRef} className="design-appearance-variable-menu design-page-variable-mode-menu" style={mainStyle}
      role="menu" aria-label="Apply variable mode" data-inspector-page-mode-menu="react" onKeyDown={event => key(event, false)}>
      <div className="design-appearance-variable-menu-item is-disabled" role="menuitemcheckbox" aria-checked="false" aria-disabled="true" tabIndex={-1}>
        <span className="design-appearance-variable-menu-label">Created in this file</span>
      </div>
      {snapshot.availableCollectionIds.map((id, index) => {
        const entry = snapshot.collections.find(candidate => candidate.id === id);if (!entry) return null;
        return <button key={id} className="design-appearance-variable-menu-item design-page-variable-mode-collection" type="button" role="menuitemcheckbox"
          aria-checked={snapshot.rows.some(row => row.collectionId === id)} aria-disabled="false" tabIndex={index === 0 ? 0 : -1}
          data-design-page-variable-collection={id} onClick={() => submenu(id)}>
          <span className="design-appearance-variable-menu-label">{entry.name}</span>
          <span className="design-appearance-variable-menu-check design-page-variable-mode-chevron" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path fill="currentColor" d="M6.768 5.525a.5.5 0 0 1 .707 0l2.121 2.121a.5.5 0 0 1 0 .707l-2.121 2.122a.5.5 0 0 1-.707-.708L8.535 8 6.768 6.232a.5.5 0 0 1 0-.707" /></svg>
          </span>
        </button>;
      })}
    </div>}
    {collection && <div ref={modeRef} className="design-appearance-variable-mode-select-menu design-page-variable-mode-select-menu" style={modeStyle}
      role={fromMain ? 'menu' : 'listbox'} aria-label={`${collection.name || 'Variable set'} modes`} data-inspector-page-mode-menu="react" onKeyDown={event => key(event, true)}>
      {option(`Auto (${collection.defaultLabel})`, fromMain ? 'INHERIT' : 'DEFAULT', !collection.modeId || collection.modeId === 'DEFAULT')}
      <div className="design-appearance-variable-mode-option-group" role="group" aria-label="Mode">
        <div className="design-appearance-variable-mode-option-title">Mode</div>
        {collection.modes.map(mode => option(mode.name, mode.id, mode.id === collection.modeId))}
      </div>
    </div>}
  </>;
}
