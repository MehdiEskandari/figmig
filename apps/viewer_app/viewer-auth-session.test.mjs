import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const authGateSource = await readFile(new URL('./auth-gate.js', import.meta.url), 'utf8');

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
    json(key) {
      const raw = values.get(key);
      return raw ? JSON.parse(raw) : null;
    },
  };
}

function auth(accessToken, expiresAt = Date.now() + 60_000) {
  return {
    access_token: accessToken,
    expires_at: expiresAt,
  };
}

function runAuthGate({
  tabAuth = null,
  globalAuth = null,
  accounts = null,
  publicShare = null,
  search = '?doc=doc-1',
} = {}) {
  const sessionStorage = createStorage({
    ...(tabAuth ? { 'figma.viewer.auth': JSON.stringify(tabAuth) } : {}),
    ...(globalAuth ? { 'figma.auth': JSON.stringify(globalAuth) } : {}),
    ...(accounts ? { 'figma.accounts': JSON.stringify(accounts) } : {}),
    ...(publicShare ? { 'figma.public-share': JSON.stringify(publicShare) } : {}),
  });
  const localStorage = createStorage();
  const redirects = [];
  const document = { documentElement: { style: {} } };
  const window = {
    sessionStorage,
    localStorage,
    location: {
      pathname: '/design/',
      search,
      hash: '',
      replace(value) {
        redirects.push(value);
      },
    },
  };
  vm.runInNewContext(authGateSource, {
    Date,
    JSON,
    URLSearchParams,
    document,
    window,
  });
  return { sessionStorage, localStorage, redirects, document };
}

test('viewer auth gate preserves the account already owned by this tab', () => {
  const tab = auth('account-a');
  const global = auth('account-b');
  const result = runAuthGate({ tabAuth: tab, globalAuth: global });

  assert.deepEqual(result.sessionStorage.json('figma.viewer.auth'), tab);
  assert.deepEqual(result.sessionStorage.json('figma.auth'), global);
  assert.deepEqual(result.redirects, []);
});

test('viewer auth gate snapshots the active global account for a new tab', () => {
  const global = auth('account-a');
  const result = runAuthGate({ globalAuth: global });

  assert.deepEqual(result.sessionStorage.json('figma.viewer.auth'), global);
  assert.deepEqual(result.redirects, []);
});

test('viewer auth gate preserves an expired tab session for HttpOnly refresh', () => {
  const global = auth('account-b');
  const recovered = runAuthGate({
    tabAuth: auth('expired-account', Date.now() - 1),
    globalAuth: global,
  });
  assert.equal(
    recovered.sessionStorage.json('figma.viewer.auth').access_token,
    'expired-account',
  );
  assert.deepEqual(recovered.redirects, []);
});

test('viewer auth gate rejects missing auth', () => {
  const missing = runAuthGate();
  assert.equal(missing.sessionStorage.getItem('figma.viewer.auth'), null);
  assert.equal(missing.document.documentElement.style.visibility, 'hidden');
  assert.deepEqual(missing.redirects, ['/login/?return=%2Fdesign%2F%3Fdoc%3Ddoc-1']);
});

test('public share marker bypasses account auth only for its exact document', () => {
  const share = {
    token: 'fmshr_secret',
    document_id: 'doc-public',
    role: 'editor',
    guest_id: 'guest-1',
  };
  const valid = runAuthGate({
    publicShare: share,
    search: '?doc=doc-public&public=1',
  });
  assert.deepEqual(valid.redirects, []);
  assert.equal(valid.sessionStorage.getItem('figma.viewer.auth'), null);

  const mismatched = runAuthGate({
    publicShare: share,
    search: '?doc=other-doc&public=1',
  });
  assert.equal(mismatched.document.documentElement.style.visibility, 'hidden');
  assert.deepEqual(mismatched.redirects, ['/files/']);
});

test('viewer, files, and login surfaces keep per-tab auth wiring intact', async () => {
  const [loader, filesApi, loginStorage] = await Promise.all([
    readFile(new URL('./viewer-loader.js', import.meta.url), 'utf8'),
    readFile(new URL('../files_app/modules/infra/api.js', import.meta.url), 'utf8'),
    readFile(new URL('../login_app/src/platform/session.ts', import.meta.url), 'utf8'),
  ]);

  assert.match(loader, /const TAB_AUTH_STORAGE_KEY = 'figma\.viewer\.auth'/);
  assert.match(loader, /window\.sessionStorage\.getItem\(AUTH_STORAGE_KEY\)/);
  assert.doesNotMatch(loader, /window\.localStorage\.setItem\(AUTH_STORAGE_KEY/);
  assert.match(loader, /credentials: 'include'/);
  assert.match(loader, /body: JSON\.stringify\(\{\}\)/);
  assert.doesNotMatch(loader, /refresh_token: tok\.refresh_token/);
  assert.match(loader, /refreshAccessToken\(auth\)/);
  assert.match(loader, /persistRefreshedTabAuth\(previousAuth, nextAuth\)/);
  assert.match(filesApi, /window\.sessionStorage\.setItem\(VIEWER_TAB_AUTH_STORAGE_KEY/);
  assert.doesNotMatch(filesApi, /localStorage\.setItem\(AUTH_STORAGE_KEY/);
  assert.match(filesApi, /credentials: 'include'/);
  assert.match(loginStorage, /storage\.setItem\('figma\.viewer\.auth'/);
  assert.doesNotMatch(loginStorage, /localStorage\.setItem\(AUTH_STORAGE_KEY/);
});

test('public share flow stays per-tab and uses only dedicated public endpoints', async () => {
  const [landing, loader, publicMode] = await Promise.all([
    readFile(new URL('../share_viewer_app/index.html', import.meta.url), 'utf8'),
    readFile(new URL('./viewer-loader.js', import.meta.url), 'utf8'),
    readFile(new URL('./public-mode.js', import.meta.url), 'utf8'),
  ]);

  assert.match(landing, /const PUBLIC_SHARE_STORAGE_KEY = 'figma\.public-share'/);
  assert.match(landing, /const PENDING_PUBLIC_SHARE_STORAGE_KEY = 'figma\.pending-public-share'/);
  assert.match(landing, /window\.sessionStorage\.setItem\(PUBLIC_SHARE_STORAGE_KEY/);
  assert.match(landing, /window\.sessionStorage\.setItem\(PENDING_PUBLIC_SHARE_STORAGE_KEY/);
  assert.match(landing, /window\.history\.replaceState\([\s\S]*?storePendingShareToken/);
  assert.doesNotMatch(landing, /localStorage\.setItem\(['"]figma\.auth/);
  assert.match(landing, /fetch\(`\$\{API_BASE\}\/v1\/share\/inspect`/);
  assert.match(landing, /fetch\(`\$\{API_BASE\}\/v1\/share\/session`/);
  assert.match(loader, /`\$\{FIGMA_API_BASE\}\/v1\/share\/inspect`/);
  assert.match(loader, /`\$\{FIGMA_API_BASE\}\/v1\/share\/session`/);
  assert.doesNotMatch(loader, /\/share\/\?token=/);
  assert.doesNotMatch(loader, /\/v1\/share\/\$\{encodeURIComponent/);
  assert.match(loader, /function mountDocumentComments\(doc\)[\s\S]*?if \(isPublicShareMode\(\)\) return;[\s\S]*?import\('\.\/viewer-app\/comments-account-service\.js'\)/);
  assert.match(loader, /window\.FigmaViewerApi = isPublicShareMode\(\)/);
  assert.match(publicMode, /window\.sessionStorage\.getItem\('figma\.public-share'\)/);
  assert.doesNotMatch(publicMode, /figma\.share_role/);
});

test('coarse-pointer phone sessions keep role identity but become view-only and minimized', async () => {
  const [loader, viewerApp] = await Promise.all([
    readFile(new URL('./viewer-loader.js', import.meta.url), 'utf8'),
    readFile(new URL('./viewer-app.js', import.meta.url), 'utf8'),
  ]);

  assert.match(loader, /function isMobileTouchViewport\(\)/);
  assert.match(
    loader,
    /const mobileTouchReadOnly = admittedMode === 'edit' && isMobileTouchViewport\(\)/,
  );
  assert.match(loader, /const mode = mobileTouchReadOnly \? 'view' : admittedMode/);
  assert.match(loader, /mobileTouchReadOnly[\s\S]*?'mobile_touch'/);
  assert.match(loader, /Figmig Design is view-only on phones\./);
  assert.match(
    viewerApp,
    /if \(mobileTouchViewport\) \{[\s\S]*?state\.uiMinimized = true;[\s\S]*?state\.showRulers = false;/,
  );
  assert.doesNotMatch(
    viewerApp,
    /mobileTouchViewport[\s\S]{0,120}!\['owner', 'editor'\]\.includes/,
  );
});

test('a cabled physical phone can bridge loopback API and realtime URLs through the viewer host', async () => {
  const loader = await readFile(new URL('./viewer-loader.js', import.meta.url), 'utf8');

  assert.match(loader, /function isLoopbackHostname\(value\)/);
  assert.match(loader, /function localNetworkServiceUrl\(port\)/);
  assert.match(loader, /const DEFAULT_CONVERTER = localNetworkServiceUrl\(window\.location\.port \|\| 8123\)/);
  assert.match(loader, /window\.FIGMA_API_BASE[\s\S]*localNetworkServiceUrl\(8080\)/);
  assert.match(loader, /function bridgeLoopbackServiceUrl\(value\)/);
  assert.match(loader, /session\.ws_url = bridgeLoopbackServiceUrl\(session\.ws_url\)/);
});
