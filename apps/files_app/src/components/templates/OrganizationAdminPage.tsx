import { useStore } from 'zustand';
import { organizationTabLabels } from '../../features/organization-admin/types';
import type { createOrganizationStore } from '../../features/organization-admin/store';
import { AdminPageHeader } from '../molecules/AdminPageHeader';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { OrganizationOverview } from '../organisms/OrganizationOverview';
import { OrganizationWorkspaces } from '../organisms/OrganizationWorkspaces';
import { AdminAuditLog } from '../organisms/AdminAuditLog';

export function OrganizationAdminPage({ store }: { store: ReturnType<typeof createOrganizationStore> }) {
  const { route, name, resources, load } = useStore(store); const resource = resources[route.tab];
  return <><AdminPageHeader title={`${name} · ${organizationTabLabels[route.tab]}`} /><div className="admin-console-body admin-console-body--activity" aria-busy={resource.loading}>
    {resource.data === null ? <AdminPageStatus subject={organizationTabLabels[route.tab].toLowerCase()} overview={route.tab === 'overview'} error={resource.error} retry={() => { void load(route.tab, true); }} />
      : route.tab === 'overview' ? <OrganizationOverview data={resources.overview.data!} />
      : <div className="admin-data-table-scroll" role="region" aria-label={organizationTabLabels[route.tab]} tabIndex={0}>
        {route.tab === 'workspaces' ? <OrganizationWorkspaces rows={resources.workspaces.data!} />
          : <AdminAuditLog entries={resources['audit-log'].data!} />}
      </div>}
  </div></>;
}
