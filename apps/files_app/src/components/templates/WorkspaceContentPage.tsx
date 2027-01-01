import { Button, Input } from '@figmig/ui';
import { useStore } from 'zustand';
import { AdminIcon } from '../atoms/AdminIcon';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { ContentTabs } from '../molecules/ContentTabs';
import { ContentTable } from '../organisms/ContentTable';
import { visibleContent } from '../../features/workspace-content/presentation';
import type { createContentStore } from '../../features/workspace-content/store';
import './workspace-content.css';
export function WorkspaceContentPage({ store }: { store: ReturnType<typeof createContentStore> }) {
  const s = useStore(store), resource = s.resources[s.tab], query = s.queries[s.tab];
  return <div className="workspace-content-page" onClick={event => event.stopPropagation()}>
    <header className="admin-console-header"><div className="admin-console-header-inner"><h1>Content</h1><Button className="admin-icon-button" aria-label="Refresh content" data-content-refresh="" aria-disabled={resource.loading} onClick={() => { if (!resource.loading) void s.refresh(); }}><AdminIcon name="activity" /></Button></div></header>
    {!s.context.id ? <p className="content-resource-note">Select a workspace to view its content.</p> : <div className="admin-console-body admin-console-body--content">
      <ContentTabs selected={s.tab} select={s.selectTab} />
      <div className={`admin-content-panel admin-content-panel--${s.tab}`} role="tabpanel" id={`content-panel-${s.tab}`} aria-labelledby={`content-tab-${s.tab}`} aria-busy={resource.loading}>
        {s.tab === 'drafts' && <div className="admin-info-banner admin-info-banner--content"><AdminIcon name="info16" /><div><strong>Drafts from former members of {s.context.label}</strong><span>This page shows their file counts and the latest activity in those drafts.</span></div></div>}
        <label className="admin-search-field content-search"><AdminIcon name="search" /><Input type="search" aria-label={s.tab === 'drafts' ? 'Search unassigned drafts' : 'Search connected projects'} placeholder={s.tab === 'drafts' ? 'Search names or email addresses…' : 'Search projects…'} value={query} onChange={event => s.setQuery(event.currentTarget.value)} /></label>
        {resource.data === null ? <AdminPageStatus scope="workspace" subject={s.tab === 'drafts' ? 'unassigned drafts' : 'connected projects'} error={resource.error} retryMarker={`content-${s.tab}`} retry={() => void s.refresh()} /> : <ContentTable rows={visibleContent(resource.data,query,s.sorts[s.tab])} tab={s.tab} sort={s.sorts[s.tab]} sortBy={s.sortBy} filtered={!!query.trim()} />}
      </div>
    </div>}
  </div>;
}
