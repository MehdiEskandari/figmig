import { Button } from '@figmig/ui';
import { AdminIcon } from '../atoms/AdminIcon';
import type { AdminLoadError } from '../../features/admin/types';

export function AdminPageStatus({ subject, error, overview = false, scope = 'organization', retryMarker = scope === 'organization' ? 'organization' : 'activity', retry }: { subject: string; error: AdminLoadError; overview?: boolean; scope?: 'organization' | 'workspace'; retryMarker?: string; retry(): void }) {
  if (!error) return <div className="admin-content-loading" aria-label={`Loading ${subject}`} role="status"><span className="admin-content-spinner" aria-hidden="true" /></div>;
  return <div className="admin-content-empty" role="status"><AdminIcon name="activity" />
    <strong>{error === 'no_access' ? 'You don’t have access' : error === 'identity' ? (scope === 'workspace' ? 'Your workspace or account changed' : 'Your account changed') : `Couldn’t load ${subject}`}</strong>
    {overview && <span>{error === 'no_access' ? 'Ask an org admin to grant you access.' : error === 'identity' ? 'Reopen this organization to continue.' : 'Try refreshing the page.'}</span>}
    {error === 'failed' && <Button className="files-settings-link" data-admin-retry={retryMarker} data-org-admin-retry={retryMarker === 'organization' ? '' : undefined} data-activity-retry={retryMarker === 'activity' ? '' : undefined} onClick={retry}>Try again</Button>}
  </div>;
}
