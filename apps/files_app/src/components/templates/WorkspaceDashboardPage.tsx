import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { AdminIcon } from '../atoms/AdminIcon';
import { AdminPanel } from '../molecules/AdminPanel';
import { AdminPageHeader } from '../molecules/AdminPageHeader';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { DashboardSkeleton } from '../organisms/DashboardSkeleton';
import { DashboardUsage } from '../organisms/DashboardUsage';
import { DashboardSeatRequests } from '../organisms/DashboardSeatRequests';
import { resetDate } from '../../features/workspace-dashboard/presentation';
import type { createDashboardStore } from '../../features/workspace-dashboard/store';
import type { DashboardCommands } from '../../features/workspace-dashboard/types';

export function WorkspaceDashboardPage({ store, commands }: { store: ReturnType<typeof createDashboardStore>; commands: DashboardCommands }) {
  const { context, data, loading, error, requests, load, refresh } = useStore(store);
  if (!data) return error ? <><AdminPageHeader title={`${context.label} admin`} /><AdminPageStatus scope="workspace" subject="dashboard" retryMarker="dashboard" error={error} retry={() => { void load(true); }} /></> : <DashboardSkeleton />;
  const { seats, ai_credits: ai } = data.overview;
  return <><header className="admin-console-header admin-console-header--dashboard"><div className="admin-console-header-inner">
    <div className="admin-console-title-with-avatar"><Button className="admin-console-avatar-button" aria-label="Edit team avatar" data-admin-edit-team-avatar="" onClick={event => { event.stopPropagation(); commands.editAvatar(); }}>
      {context.logoUrl ? <img className="admin-console-avatar admin-console-avatar--image" src={context.logoUrl} alt="" loading="lazy" decoding="async" /> : <span className="admin-console-avatar">{context.initial || context.label.charAt(0) || 'D'}</span>}
    </Button><h1>{context.label} admin</h1></div>
    <Button className="admin-icon-button" aria-label="Refresh dashboard" data-admin-dashboard-refresh="" aria-disabled={loading || !!requests.busyId} onClick={event => { event.stopPropagation(); if (!loading) refresh(); }}><AdminIcon name="activity" /></Button>
  </div></header>
  <div className="admin-console-dashboard" aria-busy={loading}>
    <DashboardSeatRequests store={store} /><DashboardUsage data={data} />
    <div className="admin-dashboard-side">
      <AdminPanel title="Total seats" count={seats.total} actions={<div className="admin-panel-actions">
        <Button className="admin-console-button admin-console-button--secondary" data-admin-open-add-seats="" onClick={event => { event.stopPropagation(); commands.addSeats(event.currentTarget, data.overview); }}><span>Add seats</span></Button>
        <Button className="admin-console-button admin-console-button--secondary" data-admin-open-manage-seats="" onClick={event => { event.stopPropagation(); commands.manageSeats(event.currentTarget); }}><span>Manage</span></Button>
      </div>}><div className="admin-metric-list">
        <div className="admin-metric-row"><AdminIcon name="dashboard" /><span>Assigned seats</span><strong>{seats.assigned}</strong></div>
        <div className="admin-metric-row"><AdminIcon name="empty" /><span>Available seats</span><strong>{seats.available === 2147483647 ? '∞' : seats.available}</strong></div>
        <div className="admin-metric-row"><AdminIcon name="eye" /><span>View seats (free)</span><strong>{seats.view_only}</strong></div>
      </div></AdminPanel>
      <AdminPanel title="AI credits" actions={<Button className="admin-console-button admin-console-button--secondary" data-dashboard-view-usage="" onClick={event => { event.stopPropagation(); commands.viewUsage(); }}><span>View usage</span></Button>}>
        <div className="admin-metric-list"><div className="admin-metric-row"><AdminIcon name="people" /><span>{`${ai.people_using} people using AI credits`}</span></div><div className="admin-metric-row"><AdminIcon name="empty" /><span>{`${ai.people_at_limit} people out of seat credits`}</span></div></div>
        <div className="admin-panel-footer">Reset: <u>{resetDate(ai.reset_at)}</u></div>
      </AdminPanel>
    </div>
  </div></>;
}
