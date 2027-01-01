import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { sidebarStore as store } from '../../features/sidebar/store';
import { sidebarPassesGlobalShortcut, sidebarVisibility } from '../../features/sidebar/policy';
import type { SidebarMode } from '../../features/sidebar/types';
import { SidebarIcon } from '../atoms/SidebarIcon';
function navigationKey(event: KeyboardEvent, modes: readonly SidebarMode[], mode: SidebarMode) {
  if (sidebarPassesGlobalShortcut(event.nativeEvent)) return;
  event.stopPropagation();
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const index = modes.indexOf(mode), previous = ['ArrowUp', 'ArrowLeft'].includes(event.key);
  const next = event.key === 'Home' ? modes[0] : event.key === 'End' ? modes.at(-1) : modes[(index + (previous ? -1 : 1) + modes.length) % modes.length];
  if (!next) return;
  store.getState().setRoute(next);
  event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-sidebar-mode="${next}"]`)?.focus({ preventScroll: true });
}
export function SidebarRailActions() {
  const { ui, snapshot } = useStore(store), modes = ['file', 'agents', 'assets'] as const;
  return <div data-editor-sidebar-navigation="react" style={{ display: 'contents' }} onKeyDown={event => { if (!sidebarPassesGlobalShortcut(event.nativeEvent)) event.stopPropagation(); }}>
    <div className="sidebar-left-rail-separator" role="separator" />
    {modes.map(mode => <button key={mode} className={`sidebar-left-rail-button${ui.mode === mode ? ' is-active' : ''}`} type="button" data-sidebar-mode={mode} role="tab" tabIndex={ui.mode === mode ? 0 : -1} aria-selected={ui.mode === mode} aria-label={mode[0]!.toUpperCase() + mode.slice(1)} title={mode[0]!.toUpperCase() + mode.slice(1)}
      onKeyDown={event => navigationKey(event, modes, mode)} onClick={event => { store.getState().setRoute(mode); }}>
      <span className="sidebar-left-rail-icon-shell" aria-hidden="true"><SidebarIcon name={mode} /></span><span className="sidebar-left-rail-label" aria-hidden="true">{mode[0]!.toUpperCase() + mode.slice(1)}</span>
    </button>)}
    <button className="sidebar-left-rail-button" type="button" aria-label="Tools" title="Tools"><span className="sidebar-left-rail-icon-shell" aria-hidden="true"><SidebarIcon name="tools" /></span><span className="sidebar-left-rail-label" aria-hidden="true">Tools</span></button>
    <div className="sidebar-left-rail-separator" role="separator" />
    <button className={`sidebar-left-rail-button sidebar-left-rail-button--variables${snapshot.variablesOpen ? ' is-open' : ''}`} id="sidebar-left-rail-variables-trigger" type="button" aria-label="Variables" title="Variables" aria-haspopup="dialog" aria-expanded={snapshot.variablesOpen} aria-pressed={snapshot.variablesOpen} aria-controls="design-flyout-root" onClick={event => { void store.getState().run({ type: 'toggle-variables' }); }}>
      <span className="sidebar-left-rail-icon-shell" aria-hidden="true"><SidebarIcon name="variables" /></span><span className="sidebar-left-rail-label" aria-hidden="true">Variables</span>
    </button>
  </div>;
}
export function SidebarModeStrip() {
  const { ui, snapshot } = useStore(store), visible = sidebarVisibility(ui, snapshot), modes = ['file', 'assets'] as const;
  return <div className="sidebar-mode-strip" data-editor-sidebar-mode="react" style={{ display: visible.modeStrip ? '' : 'none' }} onKeyDown={event => { if (!sidebarPassesGlobalShortcut(event.nativeEvent)) event.stopPropagation(); }}>
    <div className="sidebar-topbar-actions" role="tablist" aria-label="Sidebar mode">
      {modes.map(mode => <button key={mode} className={`sidebar-topbar-button${ui.mode === mode ? ' is-active' : ''}`} type="button" data-sidebar-mode={mode} role="tab" tabIndex={ui.mode === mode ? 0 : -1} aria-selected={ui.mode === mode} onKeyDown={event => navigationKey(event, modes, mode)} onClick={event => { store.getState().setRoute(mode); }}>{mode === 'file' ? 'File' : 'Assets'}</button>)}
    </div>
    <button className={`sidebar-search-button${visible.utilitiesActive ? ' is-active' : ''}`} id="sidebar-utilities-toggle" type="button" aria-label={ui.mode === 'assets' ? 'Libraries' : 'Find'} aria-expanded={visible.utilitiesActive} aria-controls={visible.utilityToggle ? 'sidebar-utilities' : undefined} data-action={visible.utilityToggle ? 'toggle-sidebar-utilities' : undefined}
      onClick={event => { if (visible.utilityToggle) store.getState().patchUi({ utilitiesOpen: !store.getState().ui.utilitiesOpen }); }}><SidebarIcon name={ui.mode === 'assets' ? 'libraries' : 'search'} /></button>
  </div>;
}
