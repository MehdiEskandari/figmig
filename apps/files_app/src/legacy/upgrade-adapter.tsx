import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { UpgradeDialog } from '../components/templates/UpgradeDialog';
import { createUpgradeStore } from '../features/upgrade/store';
import type { UpgradeHost } from '../features/upgrade/types';
import { getDashboardPlanLimits } from './workspace-dashboard-adapter';
import { documentCapacity, planLimitTone } from '../features/workspace-dashboard/presentation';
type Host = Pick<UpgradeHost, 'request' | 'scope'> & { modalChanged(open: boolean): void };
let host: Host | null = null, root: Root | null = null, opener: HTMLElement | null = null, lifecycle = 0, restore = true;
let targetWorkspaceId: string | undefined;
const store = createUpgradeStore({
  request: (url, init) => { if (!host) throw new Error('Upgrade is not ready. Reload the page.'); return host.request(url, init); },
  scope: () => {
    const scope = host?.scope(targetWorkspaceId) || { workspaceId: '', identity: '', name: '', role: '', plan: '' };
    const limits = getDashboardPlanLimits(scope.workspaceId);
    const pairs = limits ? [[limits.current_member_count, limits.max_workspace_members], [limits.current_project_count, limits.max_projects_per_workspace], [limits.current_document_count, documentCapacity(limits) ?? -1]] : [];
    return { ...scope, nearLimit: pairs.some(([count, max]) => planLimitTone(count!, max!) === 'red') };
  },
  origin: window.location.origin, checkout: url => window.location.assign(url),
  closed(reason) {
    const ticket = ++lifecycle;
    queueMicrotask(() => {
      if (ticket !== lifecycle || store.getState().open) return;
      flushSync(render); host?.modalChanged(false);
      if (restore && reason === 'dismiss') {
        const target = opener?.isConnected && opener.getClientRects().length ? opener : document.querySelector<HTMLElement>('.profile-button');
        target?.focus({ preventScroll: true });
      }
      opener = null; targetWorkspaceId = undefined;
    });
  },
});
function render() { root?.render(<UpgradeDialog store={store} dismiss={closeUpgradeDialog} />); }
export function mountUpgradeDialog(element: HTMLElement) { root = createRoot(element); flushSync(render); }
export function connectUpgradeDialog(next: Host) { host = next; }
export function showUpgradeDialog(trigger: HTMLElement | null, plan?: unknown, workspaceId?: string) {
  store.getState().sync();
  if (!store.getState().open) { lifecycle++; opener = trigger; restore = true; targetWorkspaceId = workspaceId; }
  flushSync(() => store.getState().present(plan)); host?.modalChanged(true);
}
export function closeUpgradeDialog({ restoreFocus = true } = {}) { restore = restoreFocus; flushSync(() => store.getState().close()); }
export function syncUpgradeDialog() { store.getState().sync(); }
export function isUpgradeDialogOpen() { return store.getState().open; }
