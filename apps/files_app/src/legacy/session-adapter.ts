import { createFilesSession } from '../features/session/service';
import type { FilesSession } from '../features/session/service';
import type { FilesSessionHost, SessionCapture, SessionSnapshot } from '../features/session/types';
let session: FilesSession | null = null;
let cleanup: (() => void) | null = null;
const empty = Object.freeze({ epoch: 0, identity: '', authenticated: false, account: null });
export function connectFilesSession(host: FilesSessionHost) {
  cleanup?.(); const next = createFilesSession(host); session = next;
  const onHide = (event: PageTransitionEvent) => { if (!event.persisted) dispose(); };
  const dispose = () => {
    next.dispose(); window.removeEventListener('pagehide', onHide);
    if (session === next) { session = null; cleanup = null; }
  };
  window.addEventListener('pagehide', onHide); cleanup = dispose; return next;
}
export const filesSessionSnapshot = (): SessionSnapshot => session?.snapshot() || empty;
export const captureFilesSession = (): SessionCapture => session?.capture() || empty;
export const isFilesSessionCurrent = (ticket: SessionCapture) => session?.isCurrent(ticket) || false;
export const subscribeFilesSession = (listener: (snapshot: SessionSnapshot) => void) => session?.subscribe(listener) || (() => {});
export const backfillFilesSessionAccount = (profile: Record<string, unknown>, ticket: SessionCapture) => session?.backfillAccount(profile, ticket) || false;
export const disposeFilesSession = () => cleanup?.();
export { accessTokenSubject as filesAccessTokenSubject, accountIdentityKey as filesAccountIdentityKey } from '../features/session/repository';
