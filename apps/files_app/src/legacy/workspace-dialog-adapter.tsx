import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { WorkspaceDialog } from '../components/templates/WorkspaceDialog';
import { createWorkspaceDialogStore } from '../features/workspace-dialog/store';
import type { WorkspaceDialogHost } from '../features/workspace-dialog/types';
type Host = Omit<WorkspaceDialogHost, 'origin' | 'copy' | 'closed'> & { modalChanged(): void; upgrade(trigger: HTMLElement | null): void };
let host: Host | null = null, root: Root | null = null, opener: HTMLElement | null = null, lifecycle = 0, restore = true;
const store = createWorkspaceDialogStore({
  request: (url, init) => { if (!host) throw new Error('Workspace settings are not ready'); return host.request(url, init); },
  scope: () => host?.scope() || { workspaceId: '', identity: '', userId: '', route: '', role: '', name: '', plan: '' },
  origin: window.location.origin, copy: url => navigator.clipboard.writeText(url),
  profileChanged: profile => host?.profileChanged(profile), membersChanged: id => host?.membersChanged(id), notify: message => host?.notify(message),
  confirmRemove: member => host?.confirmRemove(member) || Promise.resolve(false), cancelConfirmation: () => host?.cancelConfirmation(),
  closed(reason) {
    const ticket = ++lifecycle;
    queueMicrotask(() => {
      if (ticket !== lifecycle || store.getState().open) return;
      flushSync(render); host?.modalChanged();
      if (restore && reason !== 'scope') {
        const target = opener?.isConnected && opener.getClientRects().length ? opener : document.querySelector<HTMLElement>('.workspace-button, .profile-button');
        target?.focus({ preventScroll: true });
      }
      opener = null;
    });
  },
});
function upgrade() { const trigger = opener; closeWorkspaceDialog({ restoreFocus: false }); host?.upgrade(trigger); }
function render() { root?.render(<WorkspaceDialog store={store} dismiss={closeWorkspaceDialog} upgrade={upgrade} />); }
export function connectWorkspaceDialog(next: Host) { host = next; }
export function mountWorkspaceDialog(element: HTMLElement) { root = createRoot(element); flushSync(render); }
export function showWorkspaceDialog(trigger: HTMLElement | null) {
  lifecycle++; opener = trigger; restore = true; flushSync(() => store.getState().present()); host?.modalChanged();
  void store.getState().load('members'); void store.getState().load('invites');
}
export function closeWorkspaceDialog({ restoreFocus = true } = {}) { restore = restoreFocus; flushSync(() => store.getState().close()); }
export function isWorkspaceDialogOpen() { return store.getState().open; }
export function syncWorkspaceDialog() { store.getState().sync(); }
