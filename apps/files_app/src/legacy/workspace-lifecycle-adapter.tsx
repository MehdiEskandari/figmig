import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { WorkspaceLifecycleDialog } from '../components/organisms/WorkspaceLifecycleDialog';
import { createWorkspaceLifecycleStore } from '../features/workspace-lifecycle/store';
import type { WorkspaceLifecycleHost, WorkspaceLifecycleKind, WorkspaceProfile } from '../features/workspace-lifecycle/types';
type Host = Omit<WorkspaceLifecycleHost, 'closed'> & { modalChanged(): void };
let host: Host | null = null, root: Root | null = null, opener: HTMLElement | null = null, lifecycle = 0, restore = true;
const store = createWorkspaceLifecycleStore({
  request: (url, init) => { if (!host) throw new Error('Workspaces are not ready'); return host.request(url, init); },
  scope: () => host?.scope() || { workspaceId: '', identity: '', route: '', name: '', role: '' },
  created: workspace => host?.created(workspace), left: id => host?.left(id), notify: message => host?.notify(message),
  closed(reason) {
    const ticket = ++lifecycle;
    queueMicrotask(() => {
      if (ticket !== lifecycle || store.getState().kind) return;
      flushSync(render); host?.modalChanged();
      if (restore && reason !== 'scope') {
        const target = opener?.isConnected && opener.getClientRects().length ? opener : document.querySelector<HTMLElement>('.workspace-button, .profile-button');
        target?.focus({ preventScroll: true });
      }
      opener = null;
    });
  },
});
function render() { root?.render(<WorkspaceLifecycleDialog store={store} dismiss={closeWorkspaceLifecycle} />); }
export function connectWorkspaceLifecycle(next: Host) { host = next; }
export function mountWorkspaceLifecycle(element: HTMLElement) { root = createRoot(element); flushSync(render); }
export function showWorkspaceLifecycle(kind: WorkspaceLifecycleKind, trigger: HTMLElement | null) {
  lifecycle++; opener = trigger; restore = true;
  let result!: Promise<WorkspaceProfile | null>;
  flushSync(() => { result = store.getState().present(kind); }); host?.modalChanged(); return result;
}
export function closeWorkspaceLifecycle({ restoreFocus = true } = {}) { restore = restoreFocus; flushSync(() => store.getState().close()); }
export function syncWorkspaceLifecycle() { store.getState().sync(); }
export function isWorkspaceLifecycleOpen() { return store.getState().kind !== null; }
