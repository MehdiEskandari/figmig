import { browserStorage } from './platform/browser-storage';
import { createRoot } from 'react-dom/client';
import { AuthApp } from './AuthApp';
import { createAuthStore } from './features/auth/auth-store';
import { cleanResetLocation, parseInitialView, safeReturnPath } from './features/auth/navigation';
import { readStoredAuth, prepareSession, commitSession, storeVerificationNotice } from './platform/session';
import type { Language } from './features/auth/messages';
import './auth-react.css';
import { createAuthApi } from './platform/api';
import { startOAuth } from './platform/oauth';
import { createOAuthReturnHandoff } from '../../../packages/session/src/oauth-return';
declare const __FIGMIG_PRODUCTION__: boolean;
declare global { interface Window { FIGMA_API_BASE?: string; FIGMA_FILES_PATH?: string } }
const tabStorage = browserStorage('sessionStorage');
const persistentStorage = browserStorage('localStorage');
const oauthReturn = createOAuthReturnHandoff(tabStorage, persistentStorage);
const apiBase = (window.FIGMA_API_BASE || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const params = new URLSearchParams(location.search);
const addAccount = params.get('add') === '1';
// Validate configured destinations with the same boundary as user-provided return paths.
const filesPath = safeReturnPath({ search: `?return=${encodeURIComponent(window.FIGMA_FILES_PATH || '/files/')}`, origin: location.origin });
const returnPath = addAccount
  ? params.get('account-entry') === 'invite' ? '/invite/' : filesPath
  : safeReturnPath(location, filesPath);
const initial = parseInitialView(location);
let lang: Language = 'en';
try { const requested = params.get('lang'); const saved = requested === 'en' || requested === 'fa' ? requested : persistentStorage.getItem('figma.login.lang'); if (saved === 'en' || saved === 'fa') lang = saved; } catch { /* Default language. */ }
const development = !__FIGMIG_PRODUCTION__ && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname) && params.get('qa') === '1';
function clearResetLocation() { history.replaceState(null, '', cleanResetLocation(location)); }
const store = createAuthStore({
  request: createAuthApi(apiBase, window.fetch.bind(window)),
  prepareSession: (token, signal) => prepareSession(token, window.fetch.bind(window), apiBase, signal),
  commitSession: session => { commitSession(session, tabStorage, persistentStorage, addAccount); oauthReturn.clear(); },
  storeVerificationNotice: () => storeVerificationNotice(tabStorage, persistentStorage),
  navigate: destination => location.replace(destination), clearResetLocation,
  saveLanguage(value) { try { persistentStorage.setItem('figma.login.lang', value); } catch { /* Preference is optional. */ } },
  now: Date.now, returnPath, allowDevelopmentCodes: development,
}, { ...initial, lang, expired: params.get('reason') === 'expired' });
// Capture reset secrets once in memory and remove them before any provider or application navigation.
if (initial.mode === 'reset') clearResetLocation();
let activeSession = null;
try { activeSession = readStoredAuth(tabStorage, persistentStorage); } catch { /* Render login even when browser storage is unavailable. */ }
if (!addAccount && initial.mode !== 'reset' && activeSession) {
  location.replace(returnPath);
} else {
  const host = document.getElementById('auth-root');
  if (!host) throw new Error('Auth root is missing');
  createRoot(host).render(<AuthApp store={store} development={development} onOAuth={provider => startOAuth(provider, {
    store, handoff: oauthReturn, returnPath, origin: location.origin, apiBase, navigate: url => location.assign(url),
  })}/>);
}
window.addEventListener('pageshow', event => { if (event.persisted) oauthReturn.clear(); });
window.addEventListener('pagehide', event => { if (!event.persisted) store.getState().dispose(); });
