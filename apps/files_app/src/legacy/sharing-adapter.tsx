import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SharingDialog } from '../components/organisms/SharingDialog';
import { createSharingApi } from '../features/sharing/sharing-api';
import { createSharingStore } from '../features/sharing/sharing-store';
import type { InviteRole, SharingModel } from '../features/sharing/types';
interface SharingHost {
  request(url: string, init?: RequestInit): Promise<Response>;
  linksChanged(workspaceId: string): void;
  membersChanged(workspaceId: string): void;
  confirmReset(role: InviteRole): Promise<boolean>;
  modalChanged(): void;
}
let host: SharingHost | null = null; let returnFocus: HTMLElement | null = null;
const api = createSharingApi(async (url, init) => {
  if (!host) throw new Error('Sharing is unavailable. Reload the page.');
  return host.request(url, init);
}, window.location.origin, workspaceId => host?.linksChanged(workspaceId));
const store = createSharingStore({ ...api,
  invite: async (model, email, role) => { const result = await api.invite(model, email, role); if (model.kind === 'workspace') host?.membersChanged(model.workspaceId); return result; },
  copy: url => navigator.clipboard.writeText(url),
  confirmReset: role => host?.confirmReset(role) ?? Promise.resolve(false),
});
export function connectSharing(next: SharingHost) { host = next; }
export function showSharing(model: SharingModel, opener: HTMLElement | null) {
  returnFocus = opener; flushSync(() => store.getState().present(model)); host?.modalChanged(); void store.getState().load();
}
export function closeSharing({ restoreFocus = true } = {}) {
  if (!store.getState().model) return;
  flushSync(() => store.getState().close()); host?.modalChanged();
  if (restoreFocus) {
    const target = returnFocus?.isConnected && returnFocus.getClientRects().length ? returnFocus : document.querySelector<HTMLElement>('.sidebar-link[data-sidebar-route="all-projects"]');
    target?.focus({ preventScroll: true });
  }
  returnFocus = null;
}
export function isSharingOpen() { return Boolean(store.getState().model); }
export function mountSharing(element: HTMLElement) { const root = createRoot(element); flushSync(() => root.render(<SharingDialog store={store} dismiss={() => closeSharing()} />)); }
