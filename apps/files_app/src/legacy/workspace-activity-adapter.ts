import { createActivityStore, type ActivityHost } from '../features/workspace-activity/store';

let host: ActivityHost | null = null;
export const activityStore = createActivityStore({
  identity: () => host?.identity() || '', workspace: () => host?.workspace() || '',
  request: (url, init) => { if (!host) throw new Error('Activity is not ready'); return host.request(url, init); },
});
export function connectWorkspaceActivity(next: ActivityHost) { host = next; }
export function leaveWorkspaceActivity() { activityStore.getState().leave(); }
