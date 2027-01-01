import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { fileHeaderStore as store } from '../../features/file-header/store';
import { FileHeaderIcon } from '../atoms/FileHeaderIcon';
import { FileTitleRow } from '../molecules/FileTitleRow';
import { MinimizedFileExpand, MinimizeUiButton } from '../molecules/MinimizedFileControls';
import { MainMenuTrigger } from '../molecules/MainMenuTrigger';
import { UrlImportTrigger } from '../molecules/UrlImportTrigger';

// Mount on the existing sidebar-topbar. Its two children retain the exact
// toolbar hierarchy, including the minimized CSS's direct-child selectors.
export function FileHeader() {
  const state = useStore(store), { snapshot } = state;
  const fontsLabel = snapshot.missingFontsCount ? `Missing fonts (${snapshot.missingFontsCount})` : 'Missing fonts';
  return <>
    <div className="sidebar-toolbar" onKeyDown={event => event.stopPropagation()}>
      <MainMenuTrigger anchor="header" />
      <div className="sidebar-toolbar-actions">
        <span className="sidebar-toolbar-status-slot" id="sidebar-toolbar-status-indicator" hidden={!snapshot.missingFontsCount} aria-hidden="true"><FileHeaderIcon kind="cloud" /></span>
        <MinimizedFileExpand />
        <Button className={`sidebar-toolbar-icon-button${snapshot.missingFontsOpen ? ' is-active' : ''}`} id="missing-fonts-trigger" aria-label={fontsLabel} title={fontsLabel} disabled={!state.ready} onClick={() => state.openMissingFonts()}><FileHeaderIcon kind="fonts" /></Button>
        <UrlImportTrigger />
        <MinimizeUiButton />
      </div>
    </div>
    <div className={`sidebar-file-header${state.renaming ? ' is-renaming' : ''}`} data-editor-file-header="react" style={{ display: snapshot.headerVisible ? undefined : 'none' }} onKeyDown={event => event.stopPropagation()}>
      <FileTitleRow />
      <MinimizeUiButton title />
      <div className="sidebar-workspace-meta"><span className="sidebar-folder-name">Drafts</span><span className="sidebar-workspace-pill">Free</span></div>
    </div>
  </>;
}
