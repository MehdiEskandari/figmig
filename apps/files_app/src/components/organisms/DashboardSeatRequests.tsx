import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { AdminPanel } from '../molecules/AdminPanel';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { adminAvatarTone } from '../../features/admin/presentation';
import { seatRequestAge } from '../../features/workspace-dashboard/presentation';
import type { createDashboardStore } from '../../features/workspace-dashboard/store';

const sourceLabels: Record<string, string> = { dashboard: 'from dashboard', 'create-file': 'when creating a file', 'edit-access': 'when requesting edit access', share: 'when sharing a file' };
export function DashboardSeatRequests({ store }: { store: ReturnType<typeof createDashboardStore> }) {
  const { requests, decide, loadRequests } = useStore(store);
  return <AdminPanel title="Seat requests" seatRequests count={requests.data?.length || undefined} busy={requests.loading}>
    {requests.decisionError && <p className="admin-request-error" role="alert">{requests.decisionError}</p>}
    {requests.data === null ? requests.error ? <AdminPageStatus scope="workspace" subject="seat requests" retryMarker="seat-requests" error={requests.error} retry={() => { void loadRequests(true); }} />
      : <div className="admin-empty-copy" role="status"><span>Loading requests…</span></div>
      : requests.data.length === 0 ? <div className="admin-empty-copy"><strong>No requests to approve</strong><span>When a seat request needs to be reviewed and approved, it'll show up here.</span></div>
      : <div className="admin-seat-request-list">{requests.data.map(row => {
        const name = row.user_display_name || row.user_email || 'Member', note = row.note?.trim();
        const source = Object.hasOwn(sourceLabels, row.source) ? sourceLabels[row.source] : '';
        return <div className="admin-metric-row admin-seat-request-row" key={row.id} data-seat-request-id={row.id} aria-busy={requests.busyId === row.id || undefined}>
          <span className={`admin-person-avatar admin-person-avatar--${adminAvatarTone(name)}`}>{name.trim().charAt(0).toUpperCase() || '?'}</span>
          <span className="admin-seat-request-copy"><strong>{name}</strong><span>wants <strong>{row.requested_role}</strong>{` (currently ${row.current_role || 'no access'}) · ${source} · ${seatRequestAge(row.created_at)}`}</span>{note && <span className="admin-seat-request-note">{`“${note}”`}</span>}</span>
          <span className="admin-seat-request-actions"><Button className="admin-console-button admin-console-button--secondary" data-seat-request-deny={row.id} disabled={!!requests.busyId || requests.loading}
            onClick={event => { event.stopPropagation(); void decide(row.id, 'deny'); }}>Deny</Button><Button className="admin-console-button admin-console-button--primary" data-seat-request-approve={row.id} disabled={!!requests.busyId || requests.loading}
            onClick={event => { event.stopPropagation(); void decide(row.id, 'approve'); }}>Approve</Button></span>
        </div>;
      })}</div>}
  </AdminPanel>;
}
