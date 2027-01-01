import { useLayoutEffect } from 'react';
import { useStore } from 'zustand';
import { sidebarStore as store } from '../../features/sidebar/store';
import { sidebarPassesGlobalShortcut, sidebarVisibility } from '../../features/sidebar/policy';
import type { SidebarCommand, SidebarTab } from '../../features/sidebar/types';
import { SidebarIcon } from '../atoms/SidebarIcon';
const tools = [['collapse-all', 'Collapse'], ['expand-selection', 'Expand selection'], ['fit-canvas', 'Fit canvas'], ['download-frame', 'Download frame'], ['toggle-overlay-mode', 'Sharp: focus'], ['toggle-preview', 'Paint only']] as const;
export function SidebarPanelChrome() {
  const { ui, snapshot } = useStore(store), visibility = sidebarVisibility(ui, snapshot);
  // Existing Layers/Assets/Agents engines keep their child content. React owns
  // only their shared shell presentation until those bodies migrate separately.
  useLayoutEffect(() => {
    const panel = document.getElementById('sidebar-panel'), section = panel?.closest<HTMLElement>('.layers-panel-section');
    if (section) { section.style.display = ui.mode === 'agents' ? 'none' : ''; section.classList.toggle('is-dev-mode', snapshot.devMode); section.classList.toggle('is-search-open', snapshot.findVisible); section.classList.toggle('is-draw-mode-layers-section', snapshot.drawMode); }
    panel?.classList.toggle('is-assets-browser', ui.mode === 'assets'); panel?.classList.toggle('is-draw-mode-layers', snapshot.drawMode);
  }, [ui.mode, snapshot.devMode, snapshot.findVisible, snapshot.drawMode]);
  const command = (type: SidebarCommand['type']) => { void store.getState().run({ type } as SidebarCommand); };
  return <div data-editor-sidebar-panel-chrome="react" style={{ display: 'contents' }} onKeyDown={event => {
    const editable = event.target instanceof HTMLElement && !!event.target.closest('input,textarea,[contenteditable="true"]');
    if (!sidebarPassesGlobalShortcut(event.nativeEvent, editable)) event.stopPropagation();
  }}>
    <div className="layers-panel-header" id="sidebar-panel-header" style={{ display: visibility.panelHeader ? '' : 'none' }}>
      <div className="layers-panel-label"><span className="layers-panel-chevron"><SidebarIcon name="down" /></span><div className="layers-panel-title-wrap"><h2 id="sidebar-section-title">{snapshot.sectionTitle}</h2><div className="layers-count" id="sidebar-section-count">{snapshot.sectionCount}</div></div></div>
      <button className="layers-panel-action" type="button" data-action="collapse-all" aria-label="Collapse layers" title="Collapse layers" onClick={() => command('collapse-all')}><SidebarIcon name="collapse" /></button>
    </div>
    <div className={`sidebar-utilities${visibility.utilitiesActive ? ' is-open' : ''}`} id="sidebar-utilities" hidden={!visibility.utilities}>
      <div className="layer-tools"><input id="search-input" className="search-input" type="search" value={ui.query} aria-label={ui.tab === 'fonts' ? 'Search font families or styles' : ui.tab === 'components' ? 'Search components, variants, and properties' : 'Filter layers'} placeholder={ui.tab === 'components' ? 'Search components, variants, and properties' : ui.tab === 'fonts' ? 'Search font families or styles' : 'Filter layers by name, kind, font, text, or GUID'} onChange={event => store.getState().patchUi({ query: event.currentTarget.value })} />
        <div className="tool-row">{tools.map(([action, label]) => <button key={action} type="button" className={`tool-button${action === 'toggle-overlay-mode' && snapshot.overlayMode === 'frame' || action === 'toggle-preview' && !snapshot.showPreview ? ' is-active' : ''}`} id={action === 'toggle-overlay-mode' ? 'overlay-mode-toggle' : action === 'toggle-preview' ? 'preview-toggle' : undefined} data-action={action} onClick={() => command(action)}>{action === 'toggle-overlay-mode' ? `Sharp: ${snapshot.overlayMode}` : action === 'toggle-preview' ? snapshot.showPreview ? 'Preview guide' : 'Paint only' : label}</button>)}</div>
      </div>
      <div className="sidebar-switcher" id="sidebar-switcher" role="tablist" aria-label="Sidebar content">{(['layers', 'components', 'fonts'] as SidebarTab[]).map(tab => <button key={tab} type="button" className={`sidebar-switch${ui.tab === tab ? ' is-active' : ''}`} data-sidebar-tab={tab} role="tab" aria-selected={ui.tab === tab} tabIndex={ui.tab === tab ? 0 : -1} onClick={() => store.getState().patchUi({ tab })} onKeyDown={event => {
        if (sidebarPassesGlobalShortcut(event.nativeEvent)) return;
        const tabs: SidebarTab[] = ['layers', 'components', 'fonts']; if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault(); const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[2] : tabs[(tabs.indexOf(tab) + (event.key === 'ArrowLeft' ? 2 : 1)) % 3];
        if (next) { store.getState().patchUi({ tab: next }); event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-sidebar-tab="${next}"]`)?.focus({ preventScroll: true }); }
      }}>{tab[0]!.toUpperCase() + tab.slice(1)}</button>)}</div>
    </div>
  </div>;
}
