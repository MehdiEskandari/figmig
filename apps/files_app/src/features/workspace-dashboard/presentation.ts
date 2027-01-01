import type { DashboardLimits } from './types';

export function planLimitTone(current: number, max: number) {
  if (max <= 0) return 'green';
  return current / max >= 0.9 ? 'red' : current / max >= 0.7 ? 'amber' : 'green';
}
export function documentCapacity(limits: DashboardLimits | null) {
  if (!limits) return null;
  if (limits.max_documents_per_project === -1 || limits.max_projects_per_workspace === -1) return -1;
  const capacity = limits.max_documents_per_project * limits.max_projects_per_workspace;
  return Number.isSafeInteger(capacity) ? capacity : null;
}
export function seatRequestAge(value: string, now = Date.now()) {
  const time = Date.parse(value); if (!Number.isFinite(time)) return '';
  const minutes = Math.max(0, Math.floor((now - time) / 60000));
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes}m ago` : minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
}
export function resetDate(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
