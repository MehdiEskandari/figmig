import { browserStorage } from './platform/browser-storage';
import { createRoot } from 'react-dom/client';
import { AccountEntryApp } from './AccountEntryApp';
import { createEntryStore } from './features/account-entry/entry-store';
import { createEntryHandoffs } from './features/account-entry/handoffs';
import { createSessionClient } from './platform/session-client';
import { safeReturnPath } from './features/auth/navigation';
import './invite-react.css';
declare global { interface Window { FIGMA_LOGIN_PATH?: string } }
const tabStorage = browserStorage('sessionStorage');
const persistentStorage = browserStorage('localStorage');
const apiBase = (window.FIGMA_API_BASE || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const configuredPath = (value: string, fallback: string) => safeReturnPath({ origin: location.origin, search: `?return=${encodeURIComponent(value)}` }, fallback);
const filesPath = configuredPath(window.FIGMA_FILES_PATH || '/files/', '/files/');
const loginPath = configuredPath(window.FIGMA_LOGIN_PATH || '/login/', '/login/');
const handoffs = createEntryHandoffs(tabStorage, persistentStorage);
const client = createSessionClient({ storage: tabStorage, persistent: persistentStorage, apiBase, fetcher: window.fetch.bind(window), onExpired: () => store.getState().sessionExpired() });
const store = createEntryStore({
  handoffs, identity: client.identity,
  capture: () => handoffs.capture(location, path => history.replaceState(null, '', path)),
  inspect: (token, signal) => fetch(`${apiBase}/v1/invites/inspect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }), signal }),
  request: client.authFetch,
  navigateFiles(workspaceId) {
    const destination = new URL(filesPath, location.origin);
    if (workspaceId) destination.searchParams.set('workspace', workspaceId);
    location.replace(destination.pathname + destination.search + destination.hash);
  },
  navigateLogin(options) {
    const destination = new URL(loginPath, location.origin);
    destination.searchParams.set('return', '/invite/');
    if (options?.expired) destination.searchParams.set('reason', 'expired');
    if (options?.otherAccount) { destination.searchParams.set('add', '1'); destination.searchParams.set('account-entry', 'invite'); }
    location.replace(destination.pathname + destination.search);
  },
  now: Date.now,
  schedule(callback, delay) { const timer = window.setTimeout(callback, delay); return () => window.clearTimeout(timer); },
});
const host = document.getElementById('account-entry-root');
if (!host) throw new Error('Account entry root is missing');
// start captures fragments synchronously before its first await or auth handoff.
void store.getState().start();
createRoot(host).render(<AccountEntryApp store={store}/>);
window.addEventListener('hashchange', () => { void store.getState().start(); });
window.addEventListener('pageshow', event => { if (event.persisted) void store.getState().start(); });
window.addEventListener('pagehide', event => { if (!event.persisted) { store.getState().dispose(); client.dispose(); } });
