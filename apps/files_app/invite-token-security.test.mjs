import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const apiSource = await readFile(
  new URL('./modules/infra/api.js', import.meta.url),
  'utf8',
);
const orgAdminSource = await readFile(
  new URL('./modules/admin/org-admin.js', import.meta.url),
  'utf8',
);
const tagApiSource = await readFile(
  new URL('./modules/docs/tag-api.js', import.meta.url),
  'utf8',
);
const inviteAppSource = (await Promise.all([
  '../login_app/src/invite-main.tsx', '../login_app/src/features/account-entry/handoffs.ts',
  '../login_app/src/features/account-entry/entry-store.ts', '../login_app/src/platform/session-client.ts',
].map(file => readFile(new URL(file, import.meta.url), 'utf8')))).join('\n');
const workspaceSource = await readFile(
  new URL('./modules/admin/workspace.js', import.meta.url),
  'utf8',
);
const filesIndexSource = await readFile(
  new URL('./index.html', import.meta.url),
  'utf8',
);

class MemoryStorage {
  constructor() {
    this.values = new Map();
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null;
  }

  setItem(key, value) {
    this.values.set(key, String(value));
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

function storageHelpers(window) {
  const start = apiSource.indexOf('const PENDING_INVITE_SESSION_KEY');
  const end = apiSource.indexOf('\n// The parser-blocking head gate', start);
  assert.ok(start >= 0 && end > start, 'invite storage helpers should remain extractable');
  return Function(
    'window',
    'URLSearchParams',
    `${apiSource.slice(start, end)}\nreturn {\n` +
      '  PENDING_INVITE_SESSION_KEY, PENDING_INVITE_TTL_MS,\n' +
      '  clearPendingInviteToken, storePendingInviteToken,\n' +
      '  hasPendingInviteToken, consumePendingInviteToken, currentReturnPathWithoutInviteToken,\n' +
      '};',
  )(window, URLSearchParams);
}

function inviteHandler(dependencies) {
  dependencies = { hasPendingInviteToken: storageHelpers(dependencies.window).hasPendingInviteToken, ...dependencies };
  const start = orgAdminSource.indexOf('async function maybeHandleInviteToken()');
  const end = orgAdminSource.indexOf('\nasync function bootstrapFromApi()', start);
  assert.ok(start >= 0 && end > start, 'invite handler should remain extractable');
  const names = Object.keys(dependencies);
  return Function(
    ...names,
    `${orgAdminSource.slice(start, end)}\nreturn maybeHandleInviteToken;`,
  )(...names.map((name) => dependencies[name]));
}

function fakeWindow(search = '', hash = '#recently-viewed', pathname = '/files/') {
  const window = {
    localStorage: new MemoryStorage(),
    sessionStorage: new MemoryStorage(),
    location: {
      pathname,
      search,
      hash,
      reload() {},
    },
    history: {
      replaced: '',
      replaceState(_state, _title, next) {
        this.replaced = next;
      },
    },
  };
  return window;
}

function runFilesAuthGate(window) {
  const source = filesIndexSource.match(/<script>([\s\S]*?)<\/script>/u)?.[1] || '';
  assert.match(source, /Synchronous, blocks the parser|pendingInviteKey/u);
  const document = { documentElement: { style: {}, dataset: {} } };
  Function('window', 'document', 'URLSearchParams', source)(window, document, URLSearchParams);
  return document;
}

const tokenA = `fmwi_${'A'.repeat(43)}`;
const tokenB = `fmwi_${'B'.repeat(43)}`;

test('pending invite handoff is short-lived, session-only, and one-shot', () => {
  const window = fakeWindow('?billing=success');
  const helpers = storageHelpers(window);

  // A stale localStorage value is deleted, never migrated or read.
  window.localStorage.setItem(helpers.PENDING_INVITE_SESSION_KEY, tokenB);
  assert.equal(helpers.storePendingInviteToken(tokenA, 1_000), true);
  assert.equal(window.localStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY), null);
  assert.equal(helpers.consumePendingInviteToken(2_000), tokenA);
  assert.equal(window.sessionStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY), null);
  assert.equal(helpers.consumePendingInviteToken(2_001), '');

  assert.equal(helpers.storePendingInviteToken(tokenB, 5_000), true);
  assert.equal(
    helpers.consumePendingInviteToken(5_000 + helpers.PENDING_INVITE_TTL_MS),
    '',
    'expired handoff must fail closed',
  );
  assert.equal(window.sessionStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY), null);
});

test('login return path removes invite tokens while preserving unrelated state', () => {
  const window = fakeWindow('?billing=success', `#invite=${tokenA}`);
  const helpers = storageHelpers(window);
  const returnPath = helpers.currentReturnPathWithoutInviteToken();
  assert.equal(returnPath, '/files/?billing=success');
  assert.doesNotMatch(returnPath, /invite|fmwi_/);

  window.location.search = `?invite=${tokenA}&billing=success`;
  window.location.hash = '#recently-viewed';
  assert.equal(
    helpers.currentReturnPathWithoutInviteToken(),
    '/files/?billing=success#recently-viewed',
  );
});

test('unauthenticated invite is stripped synchronously and held only for login handoff', async () => {
  const window = fakeWindow('?billing=success', `#invite=${tokenA}`);
  const helpers = storageHelpers(window);
  let redirects = 0;
  let fetches = 0;
  const handler = inviteHandler({
    window,
    URLSearchParams,
    storePendingInviteToken: helpers.storePendingInviteToken,
    clearPendingInviteToken: helpers.clearPendingInviteToken,
    showToast() {},
    readStoredAuth: () => null,
    ensureStoredAuth: async () => null,
    redirectToLogin: () => { redirects += 1; },
    consumePendingInviteToken: helpers.consumePendingInviteToken,
    fetch: async () => { fetches += 1; throw new Error('must authenticate first'); },
    FIGMA_API_BASE: 'https://api.example.invalid',
    showAppConfirmModal: async () => true,
    authFetch: async () => { throw new Error('must authenticate first'); },
    bootstrapFromApi() {},
  });

  await handler();
  assert.equal(redirects, 1);
  assert.equal(fetches, 0);
  assert.equal(window.history.replaced, '/files/?billing=success');
  assert.doesNotMatch(window.history.replaced, /invite|fmwi_/);
  assert.ok(window.sessionStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY));
  assert.equal(window.localStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY), null);
});

test('authenticated accept consumes before fetch and clears on success or error', async () => {
  const window = fakeWindow('');
  const helpers = storageHelpers(window);
  const toasts = [];
  let accepted = 0;
  let bootstraps = 0;

  helpers.storePendingInviteToken(tokenA, Date.now());
  const successHandler = inviteHandler({
    window,
    URLSearchParams,
    storePendingInviteToken: helpers.storePendingInviteToken,
    clearPendingInviteToken: helpers.clearPendingInviteToken,
    showToast: (message) => toasts.push(message),
    readStoredAuth: () => ({ access_token: 'test-access' }),
    redirectToLogin() {},
    consumePendingInviteToken: helpers.consumePendingInviteToken,
    fetch: async (url, init) => {
      assert.equal(window.sessionStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY), null);
      assert.equal(url, 'https://api.example.invalid/v1/invites/inspect');
      assert.deepEqual(JSON.parse(init.body), { token: tokenA });
      return {
        ok: true,
        json: async () => ({
          workspace_name: 'QA workspace',
          role: 'editor',
          invited_by_display_name: 'Owner',
        }),
      };
    },
    FIGMA_API_BASE: 'https://api.example.invalid',
    showAppConfirmModal: async () => true,
    authFetch: async (path, init) => {
      assert.equal(path, '/v1/invites/accept');
      assert.deepEqual(JSON.parse(init.body), { token: tokenA });
      accepted += 1;
      return { ok: true };
    },
    bootstrapFromApi: () => { bootstraps += 1; },
  });
  await successHandler();
  assert.equal(accepted, 1);
  assert.equal(bootstraps, 1);
  assert.equal(window.sessionStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY), null);

  helpers.storePendingInviteToken(tokenB, Date.now());
  const errorHandler = inviteHandler({
    window,
    URLSearchParams,
    storePendingInviteToken: helpers.storePendingInviteToken,
    clearPendingInviteToken: helpers.clearPendingInviteToken,
    showToast: (message) => toasts.push(message),
    readStoredAuth: () => ({ access_token: 'test-access' }),
    redirectToLogin() {},
    consumePendingInviteToken: helpers.consumePendingInviteToken,
    fetch: async () => ({
      ok: true,
      json: async () => ({
        workspace_name: 'QA workspace',
        role: 'editor',
        invited_by_display_name: 'Owner',
      }),
    }),
    FIGMA_API_BASE: 'https://api.example.invalid',
    showAppConfirmModal: async () => true,
    authFetch: async () => ({
      ok: false,
      status: 403,
      json: async () => ({ message: 'forbidden' }),
    }),
    bootstrapFromApi() {},
  });
  await errorHandler();
  assert.equal(window.sessionStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY), null);
  assert.ok(toasts.includes('forbidden'));
});

test('invite token is not re-added to browser URLs or logs and logout clears it', () => {
  const start = orgAdminSource.indexOf('async function maybeHandleInviteToken()');
  const end = orgAdminSource.indexOf('\nasync function bootstrapFromApi()', start);
  const inviteBlock = orgAdminSource.slice(start, end);
  assert.doesNotMatch(inviteBlock, /localStorage\.(?:setItem|getItem)/);
  assert.doesNotMatch(inviteBlock, /location\.(?:replace|assign)\([^\n]*invite/);
  assert.doesNotMatch(inviteBlock, /\/v1\/invites\/\$\{/);
  assert.doesNotMatch(inviteBlock, /console\./);
  assert.match(inviteBlock, /finally \{\s*clearPendingInviteToken\(\);/);

  const clearAuthBlock = apiSource.match(/function clearStoredAuth\(capture\) \{[^\n]+/)?.[0] || '';
  const logoutBlock = tagApiSource.match(
    /async function performLogout\(\) \{[\s\S]*?\n\}/,
  )?.[0] || '';
  assert.match(clearAuthBlock, /filesSession\.clear\(capture\)/);
  assert.match(apiSource, /clearPendingInvite: clearPendingInviteToken/);
  assert.match(logoutBlock, /clearPendingInviteToken\(\)/);
});

test('legacy query token is rejected instead of migrated into secure storage', async () => {
  const window = fakeWindow(`?invite=${tokenA}&billing=success`, '#recently-viewed');
  const helpers = storageHelpers(window);
  const toasts = [];
  let fetches = 0;
  const handler = inviteHandler({
    window,
    URLSearchParams,
    storePendingInviteToken: helpers.storePendingInviteToken,
    clearPendingInviteToken: helpers.clearPendingInviteToken,
    showToast: (message) => toasts.push(message),
    readStoredAuth: () => ({ access_token: 'test-access' }),
    redirectToLogin() {},
    consumePendingInviteToken: helpers.consumePendingInviteToken,
    fetch: async () => { fetches += 1; throw new Error('legacy query must not be used'); },
    FIGMA_API_BASE: 'https://api.example.invalid',
    showAppConfirmModal: async () => true,
    authFetch: async () => { throw new Error('legacy query must not be used'); },
    bootstrapFromApi() {},
  });
  await handler();
  assert.equal(fetches, 0);
  assert.equal(window.sessionStorage.getItem(helpers.PENDING_INVITE_SESSION_KEY), null);
  assert.equal(window.history.replaced, '/files/?billing=success#recently-viewed');
  assert.ok(toasts.some((message) => message.includes('no longer accepted')));
});

test('React account entry keeps auth and invite credentials out of persistent storage and URLs', () => {
  assert.doesNotMatch(inviteAppSource, /persistent\.(?:getItem|setItem)\(/);
  assert.doesNotMatch(inviteAppSource, /\/v1\/invites\/\$\{/);
  assert.match(inviteAppSource, /fetch\(`\$\{apiBase\}\/v1\/invites\/inspect`, \{/);
  assert.match(inviteAppSource, /deps\.request\('\/v1\/invites\/accept', \{/);
  assert.match(inviteAppSource, /body: JSON\.stringify\(\{ token(?:: record\.token)? \}\)/);
  assert.match(inviteAppSource, /legacyPath \|\| legacyQuery \|\| legacyHash/);
  assert.match(inviteAppSource, /return 'rejected'/);
  assert.match(inviteAppSource, /storage\.setItem\(AUTH_STORAGE_KEY/);
});

test('workspace dialog delegates invitations to the typed boundary and retires the legacy token handler', async () => {
  assert.doesNotMatch(workspaceSource, /workspaceInviteByEmail|accept_token|accept_url/);
  assert.match(workspaceSource, /connectWorkspaceDialog/);
  const typed = await readFile(new URL('./src/features/workspace-dialog/api.ts', import.meta.url), 'utf8');
  assert.match(typed, /safeInviteUrl\(body\.accept_url, origin\)/);
  assert.doesNotMatch(typed, /body\.accept_token/);
});

test('parser-blocking auth gate captures fragment before login redirect without leaking it', () => {
  const window = fakeWindow('?billing=success', `#invite=${tokenA}`);
  window.location.replaced = '';
  window.location.replace = (next) => { window.location.replaced = next; };
  runFilesAuthGate(window);

  const pending = JSON.parse(window.sessionStorage.getItem('figma.pending_invite'));
  assert.equal(pending.token, tokenA);
  assert.ok(pending.expires_at > pending.created_at);
  assert.equal(window.localStorage.getItem('figma.pending_invite'), null);
  assert.doesNotMatch(window.history.replaced, /invite|fmwi_/u);
  assert.doesNotMatch(window.location.replaced, /invite|fmwi_/u);
  assert.match(window.location.replaced, /^\/login\/\?return=/u);
  assert.equal(
    decodeURIComponent(new URLSearchParams(window.location.replaced.split('?')[1]).get('return')),
    '/files/?billing=success',
  );
});

test('parser-blocking auth gate rejects legacy query invite before login redirect', () => {
  const window = fakeWindow(`?invite=${tokenA}&billing=success`, '#recently-viewed');
  window.location.replaced = '';
  window.location.replace = (next) => { window.location.replaced = next; };
  window.localStorage.setItem('figma.pending_invite', tokenA);
  runFilesAuthGate(window);

  assert.equal(window.sessionStorage.getItem('figma.pending_invite'), null);
  assert.equal(window.localStorage.getItem('figma.pending_invite'), null);
  assert.doesNotMatch(window.history.replaced, /invite|fmwi_/u);
  assert.doesNotMatch(window.location.replaced, /invite|fmwi_/u);
  assert.match(decodeURIComponent(window.location.replaced), /billing=success/u);
});

test('normal Files startup without an invite never begins a second authentication recovery', async () => {
  const window = fakeWindow(); let recoveries = 0;
  const handler = inviteHandler({ window, URLSearchParams, readStoredAuth: () => null, ensureStoredAuth: async () => { recoveries++; throw new Error('session changed'); } });
  await handler(); assert.equal(recoveries, 0);
});
test('pending invite recovery cancellation is contained without preview, acceptance or an unhandled rejection', async () => {
  const window = fakeWindow(), helpers = storageHelpers(window); helpers.storePendingInviteToken(tokenA); let recoveries = 0;
  const handler = inviteHandler({ window, URLSearchParams, readStoredAuth: () => null,
    ensureStoredAuth: async () => { recoveries++; helpers.clearPendingInviteToken(); throw new Error('session changed'); },
    fetch: async () => { throw new Error('must not preview after session retirement'); }, authFetch: async () => { throw new Error('must not accept after session retirement'); },
  });
  await handler(); assert.equal(recoveries, 1); assert.equal(helpers.hasPendingInviteToken(), false);
});
