import { useId } from 'react';
import { useStore } from 'zustand';
import { activityFilters, filterActivity, type createActivityStore } from '../../features/workspace-activity/store';
import { AdminPageHeader } from '../molecules/AdminPageHeader';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { ActivityFilters } from '../molecules/ActivityFilters';
import { AdminAuditLog } from '../organisms/AdminAuditLog';

export function WorkspaceActivityPage({ store }: { store: ReturnType<typeof createActivityStore> }) {
  const { filter, entries, loading, error, load, setFilter } = useStore(store); const id = useId();
  return <><AdminPageHeader title="Activity" /><div className="admin-console-body admin-console-body--activity">
    <ActivityFilters selected={filter} select={setFilter} id={id} />
    <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${activityFilters.findIndex(item => item.id === filter)}`} aria-busy={loading}>
      {entries === null ? <AdminPageStatus subject="activity" scope="workspace" error={error} retry={() => { void load(true); }} />
        : <div className="admin-data-table-scroll" role="region" aria-label="Workspace activity" tabIndex={0}>
          <AdminAuditLog entries={filterActivity(entries, filter)} scope="workspace" />
        </div>}
    </div>
  </div></>;
}
