import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SeatDialogs } from '../components/templates/SeatDialogs';
import { createSeatDialogStore } from '../features/seat-dialogs/store';
import type { SeatDialogHost, SeatDialogKind, SeatOverview, SeatRequestSource } from '../features/seat-dialogs/types';
type Host = Omit<SeatDialogHost, 'origin' | 'closed' | 'checkout'> & { modalChanged(): void };
let host: Host | null = null, root: Root | null = null, opener: HTMLElement | null = null, lifecycle = 0, restoreOpener = true;
const store = createSeatDialogStore({
  request: (url, init) => { if (!host) throw new Error('Seats are unavailable. Reload the page.'); return host.request(url, init); },
  scope: () => host?.scope() ?? { workspaceId: '', identity: '', userId: '' }, origin: window.location.origin,
  checkout: url => window.location.assign(url), membersChanged: id => host?.membersChanged(id), requestSent: id => host?.requestSent(id), notify: message => host?.notify(message),
  confirmRemove: member => { flushSync(() => {}); return host?.confirmRemove(member) ?? Promise.resolve(false); },
  closed() {
    const ticket = ++lifecycle;
    queueMicrotask(() => {
      if (ticket !== lifecycle || store.getState().kind) return;
      flushSync(render); host?.modalChanged();
      const target = opener?.isConnected && opener.getClientRects().length ? opener : document.querySelector<HTMLElement>('.profile-button');
      if (restoreOpener) target?.focus({ preventScroll: true }); opener = null;
    });
  },
});
function render() { root?.render(<SeatDialogs store={store} dismiss={closeSeatDialog} />); }
export function mountSeatDialogs(element: HTMLElement) { root = createRoot(element); flushSync(render); }
export function connectSeatDialogs(next: Host) { host = next; }
export function showSeatDialog(kind: SeatDialogKind, trigger: HTMLElement | null, overview?: SeatOverview, source?: SeatRequestSource) {
  lifecycle++; opener = trigger; restoreOpener = true; flushSync(() => store.getState().present(kind, overview, source)); host?.modalChanged();
  if (kind === 'manage') void store.getState().load();
}
export function closeSeatDialog({ restoreFocus = true } = {}) { restoreOpener = restoreFocus; flushSync(() => store.getState().close()); }
export function isSeatDialogOpen() { return store.getState().kind !== null; }
