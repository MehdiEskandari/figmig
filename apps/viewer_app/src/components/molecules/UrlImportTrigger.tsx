import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { urlImportStore as store } from '../../features/url-import/store';
import { UrlImportIcon } from '../atoms/UrlImportIcon';
export function UrlImportTrigger() {
  const open = useStore(store, state => state.open), ready = useStore(store, state => state.ready);
  return <Button className="sidebar-toolbar-icon-button" id="url-import-trigger" aria-haspopup="dialog" aria-expanded={open} aria-controls="url-import-modal-root" aria-label="Import URL" disabled={!ready} onKeyDown={event => event.stopPropagation()} onClick={event => {
    const trigger = event.currentTarget;
    store.getState().toggle(trigger.getClientRects().length ? trigger : document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }}><UrlImportIcon /></Button>;
}
