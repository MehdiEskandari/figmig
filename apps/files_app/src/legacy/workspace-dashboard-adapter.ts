import { createDashboardStore } from '../features/workspace-dashboard/store';
import type { DashboardHost, DashboardCommands } from '../features/workspace-dashboard/types';

let host: DashboardHost | null = null;
export let dashboardCommands: DashboardCommands | null = null;
export const dashboardStore = createDashboardStore({
  identity: () => host?.identity() || '', workspace: () => host?.workspace() || { id: '', label: 'Workspace', initial: '', logoUrl: '' },
  request: (url, init) => { if (!host) throw new Error('Dashboard is not ready'); return host.request(url, init); },
  notify: message => host?.notify(message), membersChanged: id => host?.membersChanged(id),
});
export function connectWorkspaceDashboard(next: DashboardHost, commands: DashboardCommands) { host = next; dashboardCommands = commands; }
export function leaveWorkspaceDashboard() { dashboardStore.getState().leave(); }
export function invalidateWorkspaceDashboard(id: string) { dashboardStore.getState().invalidate(id); }
export function getDashboardPlanLimits(id: string) { return dashboardStore.getState().planLimits(id); }
