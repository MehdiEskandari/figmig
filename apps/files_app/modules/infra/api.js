// ── M13.3: API integration layer ──────────────────────────────────────
//
// Reads the auth token persisted by login_app, fetches the user's
// workspace + document list, keeps loading skeletons visible until
// live rows arrive, and wires the toolbar Import button to upload
// through converter_app -> POST /v1/documents/import.
//
// All overrides live behind `window.FIGMA_*` globals so the same
// file works under different hosting setups:
//
//   FIGMA_API_BASE       — default http://127.0.0.1:8080 (figma-api)
//   FIGMA_CONVERTER_BASE — default to current origin (converter_app
//                          serves /files/, so a same-origin POST to
//                          /api/convert works without CORS)
//   FIGMA_LOGIN_PATH     — default /login/
//   FIGMA_VIEWER_PATH    — default /design/ (the converter_app
//                          alias for viewer_app)

const FIGMA_API_BASE = (window.FIGMA_API_BASE || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const FIGMA_CONVERTER_BASE = (window.FIGMA_CONVERTER_BASE || window.location.origin).replace(/\/+$/, '');
const FIGMA_LOGIN_PATH = window.FIGMA_LOGIN_PATH || '/login/';
const FIGMA_VIEWER_PATH = window.FIGMA_VIEWER_PATH || '/design/';

// Email-targeted invite tokens are tab-scoped handoff credentials. Keep them
// out of localStorage and constrain the login round-trip to ten minutes. A
// successful read removes the record before returning it, so preview/accept
// errors and reloads cannot replay the browser-side handoff.
const PENDING_INVITE_SESSION_KEY = 'figma.pending_invite';
const PENDING_INVITE_TTL_MS = 10 * 60 * 1000;
const PENDING_INVITE_TOKEN_PATTERN = /^fmwi_[A-Za-z0-9_-]{32,128}$/;

function clearPendingInviteToken() {
  try { window.sessionStorage.removeItem(PENDING_INVITE_SESSION_KEY); } catch (_err) { /* swallow */ }
  // Never migrate legacy bearer material back into sessionStorage; remove it.
  try { window.localStorage.removeItem(PENDING_INVITE_SESSION_KEY); } catch (_err) { /* legacy */ }
}

function storePendingInviteToken(rawToken, now = Date.now()) {
  const token = String(rawToken || '').trim();
  const createdAt = Number(now);
  clearPendingInviteToken();
  if (!PENDING_INVITE_TOKEN_PATTERN.test(token) || !Number.isFinite(createdAt)) {
    return false;
  }
  try {
    window.sessionStorage.setItem(PENDING_INVITE_SESSION_KEY, JSON.stringify({
      token,
      created_at: createdAt,
      expires_at: createdAt + PENDING_INVITE_TTL_MS,
    }));
    return true;
  } catch (_err) {
    clearPendingInviteToken();
    return false;
  }
}

function hasPendingInviteToken() {
  try { return !!window.sessionStorage.getItem(PENDING_INVITE_SESSION_KEY); }
  catch (_err) { return false; }
}

function consumePendingInviteToken(now = Date.now()) {
  let raw = null;
  try {
    raw = window.sessionStorage.getItem(PENDING_INVITE_SESSION_KEY);
    // One-shot: remove before parsing or returning bearer material.
    window.sessionStorage.removeItem(PENDING_INVITE_SESSION_KEY);
  } catch (_err) { /* unavailable storage fails closed below */ }
  try { window.localStorage.removeItem(PENDING_INVITE_SESSION_KEY); } catch (_err) { /* legacy */ }
  if (!raw) return '';

  try {
    const record = JSON.parse(raw);
    const token = String(record?.token || '').trim();
    const createdAt = Number(record?.created_at);
    const expiresAt = Number(record?.expires_at);
    const currentTime = Number(now);
    const lifetime = expiresAt - createdAt;
    if (!PENDING_INVITE_TOKEN_PATTERN.test(token)
      || !Number.isFinite(createdAt)
      || !Number.isFinite(expiresAt)
      || !Number.isFinite(currentTime)
      || createdAt > currentTime + 60_000
      || lifetime <= 0
      || lifetime > PENDING_INVITE_TTL_MS
      || expiresAt <= currentTime) {
      return '';
    }
    return token;
  } catch (_err) {
    return '';
  }
}

function currentReturnPathWithoutInviteToken() {
  try {
    const params = new URLSearchParams(window.location.search);
    params.delete('invite');
    params.delete('token');
    const search = params.toString();
    let hash = window.location.hash || '';
    if (/^#\/?fmwi_[A-Za-z0-9_-]+$/.test(hash)) {
      hash = '';
    } else if (/(?:^|&)(?:invite|token)=/.test(hash.slice(1))) {
      const fragment = new URLSearchParams(hash.slice(1));
      fragment.delete('invite');
      fragment.delete('token');
      const serialized = fragment.toString();
      hash = serialized ? `#${serialized}` : '';
    }
    return `${window.location.pathname}${search ? `?${search}` : ''}${hash}`;
  } catch (_err) {
    return window.location.pathname;
  }
}

// The parser-blocking head gate already consumed OAuth/invite handoffs. The
// session owner adopts its tab credentials, owns every later credential write,
// and exposes only a safe immutable identity snapshot to UI stores.
const filesSession = window.FigmigFilesReact.connectFilesSession({
  storage: window.sessionStorage,
  persistent: window.localStorage,
  apiBase: FIGMA_API_BASE,
  fetch: (...args) => fetch(...args),
  clearPendingInvite: clearPendingInviteToken,
  redirect: reason => redirectToLogin({ reason }),
  planLimit: handlePlanLimitExceeded,
  schedule: (callback, delay) => window.setTimeout(callback, delay),
  cancel: timer => window.clearTimeout(timer),
  warn: (message, error) => console.warn(message, error),
});

// Typed preference state owns local/server hydration, account fencing and
// pending writes. These compatibility calls are retained while the remaining
// classic bootstrap and feature adapters are replaced.
window.FigmigFilesReact.connectFilesUiPreferences({
  identity() {
    const auth = readStoredAuthRaw();
    if (!auth?.access_token) return '';
    // Stable across token refresh and /me identity backfill. Never persist a
    // bearer token as a storage owner when a malformed token has no subject.
    return accessTokenSubject(auth.access_token) || accountIdentityKey(activeAccount());
  },
  storage: {
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
  },
  request: (path, init) => authFetch(path, init, { handlePlanLimit: false }),
});
function loadUiPrefs() { return window.FigmigFilesReact.readFilesUiPreferences(); }
function saveUiPref(key, value) { return window.FigmigFilesReact.saveFilesUiPreference(key, value); }
function hydrateUiPrefsFromServer() { return window.FigmigFilesReact.hydrateFilesUiPreferences(); }

// Phase 3 — IndexedDB cache for list endpoints (documents,
// members, projects). Stale-while-revalidate: a load reads the
// cache + paints instantly, then a network fetch refreshes both
// the cache and the painted UI when its result differs. Mutations
// (create / delete / rename / reorder / etc.) invalidate the
// affected store-prefix so the next read refetches.
//
// IndexedDB schema:
//   db   : "figma-cache"
//   stores: "documents", "members", "projects"
//   value : { key, data, fetched_at }   (stored by `key`)
//
// Keys are strings, namespaced by workspace id so different
// workspaces don't share entries:
//   documents : `${workspaceId}|${variant}|${query-fingerprint}`
//   members   : `${workspaceId}`
//   projects  : `${workspaceId}|${includeArchived ? 'archived' : 'live'}`
const IDB_DB_NAME = 'figma-cache';
const IDB_DB_VERSION = 1;
const IDB_STORES = ['documents', 'members', 'projects'];
let _idbOpenPromise = null;

function idbOpen() {
  if (_idbOpenPromise) return _idbOpenPromise;
  _idbOpenPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      // SSR / Safari private mode / disabled by user — fall back
      // to a no-op stub so callers don't have to branch.
      return reject(new Error('indexedDB unavailable'));
    }
    const req = indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of IDB_STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'key' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  // If open ever fails, allow a retry on the next call (the
  // failure was likely transient — quota / private-mode toggle).
  _idbOpenPromise.catch(() => { _idbOpenPromise = null; });
  return _idbOpenPromise;
}

async function idbGet(storeName, key) {
  try {
    const db = await idbOpen();
    return await new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result ? req.result : null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}

async function idbSet(storeName, key, data, current = () => true) {
  try {
    const db = await idbOpen();
    if (!current()) return;
    await new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put({ key, data, fetched_at: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch { /* quota / private mode — drop */ }
}

async function idbDeleteByPrefix(storeName, prefix) {
  try {
    const db = await idbOpen();
    await new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch { /* drop */ }
}

// Cheap stable hash for a query options bag. Keeps cache keys
// short + deterministic so the same logical request always hits
// the same cache row regardless of property insertion order.
function _hashOpts(opts) {
  if (!opts || typeof opts !== 'object') return 'default';
  const keys = Object.keys(opts).sort();
  const pairs = keys
    .filter((k) => opts[k] !== undefined && opts[k] !== null && opts[k] !== '')
    .map((k) => `${k}=${String(opts[k])}`);
  return pairs.length ? pairs.join('&') : 'default';
}

// Cache wrappers — typed entry points used by the load functions.
async function getCachedDocuments(workspaceId, variant, opts) {
  if (!workspaceId) return null;
  const key = `${workspaceId}|${variant}|${_hashOpts(opts)}`;
  const row = await idbGet('documents', key);
  return row ? row.data : null;
}
async function putCachedDocuments(workspaceId, variant, opts, data, current = () => true) {
  if (!workspaceId) return;
  const key = `${workspaceId}|${variant}|${_hashOpts(opts)}`;
  await idbSet('documents', key, data, current);
}
async function invalidateDocumentsCache(workspaceId) {
  if (!workspaceId) return;
  await idbDeleteByPrefix('documents', `${workspaceId}|`);
}

async function getCachedMembers(workspaceId) {
  if (!workspaceId) return null;
  const row = await idbGet('members', String(workspaceId));
  return row ? row.data : null;
}
async function putCachedMembers(workspaceId, data) {
  if (!workspaceId) return;
  await idbSet('members', String(workspaceId), data);
}
async function invalidateMembersCache(workspaceId) {
  if (!workspaceId) return;
  await idbDeleteByPrefix('members', String(workspaceId));
}

async function getCachedProjects(workspaceId, userId, includeArchived) {
  if (!workspaceId) return null;
  if (!userId) return null;
  const key = `${workspaceId}|user:${encodeURIComponent(userId)}|${includeArchived ? 'archived' : 'live'}`;
  const row = await idbGet('projects', key);
  return row ? row.data : null;
}
async function putCachedProjects(workspaceId, userId, includeArchived, data, current) {
  if (!workspaceId) return;
  if (!userId) return null;
  const key = `${workspaceId}|user:${encodeURIComponent(userId)}|${includeArchived ? 'archived' : 'live'}`;
  await idbSet('projects', key, data, current);
}
async function invalidateProjectsCache(workspaceId) {
  if (!workspaceId) return;
  await idbDeleteByPrefix('projects', `${workspaceId}|`);
}

// Credential storage and request lifetimes are owned by the typed session service.
// These names remain compatibility delegates for feature hosts during entry consolidation.
function loadAccounts() { return filesSession.accounts(); }
function saveAccounts(accounts, capture) { return filesSession.saveAccounts(accounts, capture); }
function activeAccount() { return filesSession.activeAccount(); }
function accountIdentityKey(account) { return window.FigmigFilesReact.filesAccountIdentityKey(account); }
function setActiveAccountId(userId) { return filesSession.selectAccount(userId); }
function removeAccountById(userId, capture) { return filesSession.removeAccount(userId, capture); }
function maybeMigrateLegacyAuth() { return filesSession.migrateSingleAccount(); }
function readStoredAuthRaw() { return filesSession.raw(); }
function readStoredAuth() { return filesSession.usable(); }
function clearStoredAuth(capture) { return filesSession.clear(capture); }
function accessTokenSubject(token) { return window.FigmigFilesReact.filesAccessTokenSubject(token); }
function refreshAccessToken() { return filesSession.refresh(); }
function ensureStoredAuth() { return filesSession.ensure(); }
function authFetch(path, init = {}, policy = {}) { return filesSession.request(path, init, policy); }
function ensureJobAssetSession() { return filesSession.ensureJobAssets(); }

// One-shot redirect guard — when many in-flight fetches see 401
// at once and all try to bounce to /login, only the first call
// actually navigates. Subsequent callers swallow silently so the
// page doesn't thrash through compounded redirects (which is
// what produced the "frontend hangs" reported in dev).
let redirectingToLogin = false;
function redirectToLogin(opts = {}) {
  if (redirectingToLogin) return;
  redirectingToLogin = true;
  // M16.x: when the redirect was triggered by a 401 + failed
  // refresh we hand `reason=expired` to the login page so it can
  // surface a "your session expired" toast. Otherwise the user
  // sees a silent bounce to login mid-action.
  const reason = opts.reason || '';
  // Never propagate an invite credential into the login `return` URL. The
  // short-lived tab handoff, when present, remains in sessionStorage.
  const here = currentReturnPathWithoutInviteToken();
  const ret = encodeURIComponent(here);
  if (reason === 'expired') {
    try { showToast('Your session expired — log in again'); } catch (_) { /* no-op */ }
  }
  const reasonParam = reason ? `&reason=${encodeURIComponent(reason)}` : '';
  window.location.replace(`${FIGMA_LOGIN_PATH}?return=${ret}${reasonParam}`);
}

// Open the upgrade modal + emit a toast carrying the API's cap
// message. Idempotent — repeated 402s while the modal is already
// open just refresh the toast.
function handlePlanLimitExceeded(message) {
  try { showToast(message); } catch (_err) { /* no-op pre-boot */ }
  try {
    if (typeof openUpgradeModal === 'function' && !isUpgradeModalOpen()) {
      openUpgradeModal(null);
    }
  } catch (_err) { /* no-op if modal isn't mounted yet */ }
}

async function listWorkspaces() {
  const resp = await authFetch('/v1/workspaces');
  if (!resp.ok) throw new Error(`workspaces ${resp.status}`);
  return resp.json();
}

async function fetchDocumentById(documentId) {
  const resp = await authFetch(`/v1/documents/${encodeURIComponent(documentId)}`);
  if (!resp.ok) throw new Error(`document ${resp.status}`);
  return resp.json();
}

async function markDocumentViewed(documentId) {
  const resp = await authFetch(`/v1/documents/${encodeURIComponent(documentId)}/viewed`, {
    method: 'POST',
    keepalive: true,
  });
  if (!resp.ok) throw new Error(`document-viewed ${resp.status}`);
}
