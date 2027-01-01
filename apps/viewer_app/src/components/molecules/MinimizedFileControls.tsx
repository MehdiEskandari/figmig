import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { fileHeaderStore as store } from '../../features/file-header/store';
import { FileHeaderIcon } from '../atoms/FileHeaderIcon';

export function MinimizedFileExpand() {
  const ready = useStore(store, state => state.ready), snapshot = useStore(store, state => state.snapshot);
  return <Button className="sidebar-minimized-expand-button" id="sidebar-minimized-expand-button" aria-label={`Expand UI for file named ${snapshot.displayName}`} hidden={!snapshot.minimized} disabled={!ready} onClick={() => store.getState().setMinimized(false)}>
    <span className="sidebar-minimized-expand-copy"><span className="sidebar-minimized-file-name" id="sidebar-minimized-file-name">{snapshot.displayName}</span><span className="sidebar-workspace-pill">Free</span></span>
    <span className="sidebar-minimized-status-slot" id="sidebar-minimized-status-indicator" aria-hidden="true"><FileHeaderIcon kind="cloud" /></span>
  </Button>;
}
export function MinimizeUiButton({ title = false }: { title?: boolean }) {
  const ready = useStore(store, state => state.ready), minimized = useStore(store, state => state.snapshot.minimized);
  return <Button className={`sidebar-toolbar-icon-button${title ? ' sidebar-title-minimize-button' : ''}`} id={title ? 'sidebar-title-minimize-ui-trigger' : 'sidebar-minimize-ui-trigger'} aria-label={!title && minimized ? 'Expand UI' : 'Minimize UI'} disabled={!ready}
    onClick={() => title ? store.getState().setMinimized(true) : store.getState().toggleMinimized()}><FileHeaderIcon kind="minimize" /></Button>;
}
