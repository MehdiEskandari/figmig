import { sidebarStore as store } from '../../features/sidebar/store';
import { sidebarPassesGlobalShortcut } from '../../features/sidebar/policy';
import type { SidebarPage } from '../../features/sidebar/types';
import { SidebarIcon } from '../atoms/SidebarIcon';
export const SidebarPageRow = memo(function SidebarPageRow({ page, active, rename, previewClass }: {
  page: SidebarPage; active: boolean; rename: { draft: string; session: number } | null; previewClass: string;
}) {
  return <div className={`page-button-row${page.divider ? ' page-button-row--divider' : ''}${previewClass}`}>
    {rename ? <input className="page-inline-input" type="text" value={rename.draft} data-page-rename-input={page.id} aria-label="Page name" onChange={event => store.getState().setRenameDraft(event.currentTarget.value, rename.session)}
      onBlur={() => store.getState().commitRename({ session: rename.session })} onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); store.getState().commitRename({ focusPage: true, session: rename.session }); }
        else if (event.key === 'Escape') { event.preventDefault(); store.getState().cancelRename({ focusPage: true, session: rename.session }); }
      }} /> : <button type="button" className={`page-button page-button-main${page.divider ? ' page-button--divider' : ''}${active ? ' is-active' : ''}`} data-page-id={page.id} aria-current={active ? 'page' : undefined} aria-label={page.divider ? 'Page divider' : undefined}
      onClick={event => {
        if (store.getState().consumeClick(page.id)) { event.preventDefault(); event.stopPropagation(); return; }
        if (event.target instanceof Element && event.target.closest('[data-page-ready-target-id]') && page.readyTargetId) void store.getState().run({ type: 'focus-ready', pageId: page.id, nodeId: page.readyTargetId });
        else void store.getState().run({ type: 'select-page', pageId: page.id });
      }} onDoubleClick={event => { event.preventDefault(); event.stopPropagation(); store.getState().beginRename(page.id); }}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); store.getState().openMenu(page.id, event.clientX, event.clientY); }}
      onKeyDown={event => {
        if (sidebarPassesGlobalShortcut(event.nativeEvent)) return;
        event.stopPropagation();
        if (event.key === 'Escape' && store.getState().reorder) { event.preventDefault(); store.getState().finishReorder(store.getState().reorder!.pointerId, true); }
        else if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') { event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); store.getState().openMenu(page.id, rect.left + 8, rect.bottom); }
        else if (event.key === 'F2') { event.preventDefault(); store.getState().beginRename(page.id); }
      }}>
      {page.divider ? <span className="page-divider-line" aria-hidden="true" /> : <><strong>{page.name}</strong>{page.readyTargetId && <span className="page-ready-indicator-shell" data-page-ready-target-id={page.readyTargetId}><SidebarIcon name="ready" className="page-ready-indicator" aria-hidden={undefined} aria-label="Ready for dev" data-tooltip-type="text" data-tooltip="Ready for dev" data-testid="pageReadyIndicator" data-fpl-icon-size="16" /></span>}</>}
    </button>}
  </div>;
});
import { memo } from 'react';
