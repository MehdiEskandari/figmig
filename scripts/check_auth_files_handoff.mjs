import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createAuthFilesHandoffFixture, handoffUsers, handoffWorkspaces, handoffJwt, handoffInvite, handoffVerification } from './auth-files-handoff-fixture.mjs';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = process.env.FIGMIG_HANDOFF_WEB_ROOT;
const artifacts = path.resolve(repo, process.env.FIGMIG_HANDOFF_ARTIFACTS || 'trash/auth-finalization/handoff-source');
await mkdir(artifacts, { recursive: true });
const fixture = createAuthFilesHandoffFixture(), checks = [], errors = [], unexpected = [], missing = [];
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/fixture/') { res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Isolated handoff fixture</h1>'); return; }
  const surface = [['/login/', 'login_app'], ['/invite/', 'invite_app'], ['/files/', 'files_app'], ['/fonts/', 'fonts']].find(([prefix]) => pathname.startsWith(prefix));
  if ((!webRoot && !surface) || pathname.includes('..')) { res.writeHead(404).end(); return; }
  const root = path.resolve(repo, webRoot || `apps/${surface[1]}`);
  const relative = webRoot ? `.${pathname}${pathname.endsWith('/') ? 'index.html' : ''}` : pathname.slice(surface[0].length) || 'index.html';
  const filename = path.resolve(root, relative);
  if (!filename.startsWith(`${root}${path.sep}`)) { res.writeHead(404).end(); return; }
  try {
    const body = await readFile(filename);
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png' };
    res.writeHead(200, { 'Content-Type': mime[path.extname(relative)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
let origin, browser, context, page, terminal, providerBackRestored = false;
const record = name => { checks.push(name); process.stdout.write(`PASS ${name}\n`); };
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, channel: process.env.FIGMIG_QA_BROWSER_CHANNEL || 'chrome' });
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.on('page', target => target.on('pageerror', error => errors.push(`${error.message}\n${error.stack || ''}`)));
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === origin && !url.pathname.startsWith('/v1/') && response.status() >= 400 && /\.(?:js|css|woff2?|ttf|svg|png)$/.test(url.pathname)) missing.push(`${response.status()} ${url.pathname}`);
  });
  await context.addInitScript(() => {
    window.FIGMA_API_BASE = location.origin;
    window.addEventListener('pageshow', event => { document.documentElement.dataset.handoffPersisted = String(event.persisted); });
  });
  await context.routeWebSocket('**/*', () => {});
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'static.figma.com') { await route.fulfill({ status: 204, body: '' }); return; }
    if (url.origin !== origin) { unexpected.push(`External request ${url.origin}${url.pathname}`); await route.abort(); return; }
    if (!url.pathname.startsWith('/v1/')) { await route.continue(); return; }
    try {
      const result = fixture.response(url, { method: request.method(), body: request.postDataJSON(), headers: request.headers() });
      await route.fulfill({ status: result.status || 200, headers: result.headers, ...(result.html ? { contentType: 'text/html', body: result.html } : result.status === 204 || result.status === 302 ? { body: '' } : { json: result.data }) });
    } catch (error) { unexpected.push(String(error)); await route.fulfill({ status: 500, json: {} }); }
  });
  page = await context.newPage(); page.setDefaultTimeout(12000);
  const snapshot = () => page.evaluate(() => ({ auth: JSON.parse(sessionStorage.getItem('figma.auth') || 'null'), viewer: JSON.parse(sessionStorage.getItem('figma.viewer.auth') || 'null'), accounts: JSON.parse(sessionStorage.getItem('figma.accounts') || '[]'), session: { ...sessionStorage }, local: { ...localStorage } }));
  async function reset() {
    await page.goto(`${origin}/fixture/`); await context.clearCookies();
    await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
    fixture.state.denied.clear(); fixture.state.alreadyMember = false; fixture.state.providerFailure = false; fixture.state.providerAccount = 'a'; fixture.state.refreshAccount = null;
    fixture.state.preferences = { a: { workspaceId: handoffWorkspaces.a, pageRoute: 'drafts' }, b: { workspaceId: handoffWorkspaces.b, pageRoute: 'drafts' } };
  }
  async function login(key = 'a') {
    await page.locator('#auth-root form').waitFor();
    if (await page.locator('[data-login-credential-mode="email"]').isVisible()) await page.locator('[data-login-credential-mode="email"]').click();
    await page.locator('#login-username-input').fill(handoffUsers[key].email); await page.locator('#login-password-input').fill('HandoffPassword123!'); await page.locator('#login-password-input').press('Enter');
  }
  async function files(key = 'a', workspaceName = `Account ${key.toUpperCase()} workspace`) {
    await page.waitForURL(url => url.pathname === '/files/');
    await page.waitForFunction(({ id, workspaceName }) => {
      const accounts = JSON.parse(sessionStorage.getItem('figma.accounts') || '[]');
      return accounts.find(row => row.active)?.user_id === id
        && document.querySelector('.workspace-name')?.textContent?.trim() === workspaceName
        && document.querySelector('#files-grid[data-renderer="react"]')
        && [...document.querySelectorAll('article.file-card')].some(card => card.getAttribute('data-card-id')?.startsWith(`${id}-`))
        && !document.querySelector('.files-skeleton-card');
    }, { id: handoffUsers[key].id, workspaceName });
    assert.equal((await page.locator('.workspace-name').first().textContent()).trim(), workspaceName);
    const state = await snapshot(); assert.equal(state.accounts.find(row => row.active)?.user_id, handoffUsers[key].id); assert.deepEqual(state.viewer, state.auth);
    assert.equal(await page.locator(`article.file-card[data-card-id^="${handoffUsers[key === 'a' ? 'b' : 'a'].id}-"]`).count(), 0);
    assert.equal(state.local['figma.auth'], undefined); assert.equal(state.local['figma.accounts'], undefined);
  }
  const accountMenu = () => page.getByRole('button', { name: 'Open account dropdown', exact: true }).click();
  async function seedExpired(key) {
    await page.evaluate(({ key, token, user }) => {
      const auth = { access_token: token, expires_at: Date.now() - 1000 };
      sessionStorage.setItem('figma.auth', JSON.stringify(auth)); sessionStorage.setItem('figma.viewer.auth', JSON.stringify(auth));
      sessionStorage.setItem('figma.accounts', JSON.stringify([{ user_id: user.id, email: user.email, display_name: user.display_name, avatar_url: null, ...auth, added_at: Date.now(), active: true }]));
    }, { key, token: handoffJwt(key, 'expired'), user: handoffUsers[key] });
    await context.addCookies([{ name: 'handoff_fixture_session', value: key, url: origin, httpOnly: true, sameSite: 'Lax' }]);
  }

  await reset(); await page.goto(`${origin}/files/#drafts`); await page.locator('#login-phone-input').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('return'), '/files/#drafts');
  await login(); await files(); assert.equal(new URL(page.url()).hash, '#drafts');
  await page.reload(); await files();
  record('Unauthenticated Files return survives real Login, mounts the React collection, and reloads without a login bounce');

  await accountMenu(); await page.locator('[data-utility-action="add-account"]').click(); await login('b'); await files('b');
  let state = await snapshot(); assert.equal(state.accounts.length, 2); assert.equal(state.accounts.find(row => row.user_id === handoffUsers.a.id).active, false);
  await accountMenu(); await page.locator(`[data-account-switch="${handoffUsers.a.id}"]`).click(); await files('a');
  await page.reload(); await files('a');
  await accountMenu(); await page.locator(`[data-account-switch="${handoffUsers.b.id}"]`).click(); await files('b');
  await accountMenu(); await page.locator('[data-utility-action="log-out"]').click(); await files('a');
  state = await snapshot(); assert.deepEqual(state.accounts.map(row => row.user_id), [handoffUsers.a.id]);
  record('Real Files add-account, existing-account switching and logout promotion preserve the selected identity and private collection');

  await reset(); await page.goto(`${origin}/invite/#invite=${handoffInvite}`); await login(); await page.locator('[data-role="primary"]').click(); await files();
  assert.equal((await snapshot()).session['figma.pending_invite'], undefined); assert.doesNotMatch(page.url(), /fmwi_|fmve_/);
  record('Anonymous Invite passes through real Login and acceptance to the actual Files app');

  await reset(); fixture.state.denied.add('a'); await page.goto(`${origin}/invite/#invite=${handoffInvite}`); await login(); await page.locator('[data-role="primary"]').click();
  await page.getByRole('button', { name: 'ورود با حساب دیگر' }).click(); await login('b'); await page.locator('[data-role="primary"]').click(); await files('b');
  assert.equal(fixture.state.requests.findLast(request => request.path === '/v1/invites/accept').account, 'b');
  record('A denied invitation retains its handoff through adding B and reaches Files with B credentials');

  await reset(); fixture.state.alreadyMember = true; await page.goto(`${origin}/invite/#invite=${handoffInvite}`); await login(); await page.locator('[data-role="primary"]').click();
  const beforeWorkspace = fixture.state.requests.length;
  const workspaceSaved = page.waitForResponse(response => response.request().method() === 'PATCH'
    && new URL(response.url()).pathname === '/v1/me/ui-preferences'
    && response.request().postDataJSON()?.prefs?.workspaceId === handoffWorkspaces.shared);
  await page.getByRole('button', { name: 'رفتن به فضای کاری' }).click(); await files('a', 'Shared handoff workspace');
  await page.waitForFunction(() => document.querySelector('.workspace-name')?.textContent === 'Shared handoff workspace');
  assert.ok(fixture.state.requests.slice(beforeWorkspace).some(request => request.path === `/v1/workspaces/${handoffWorkspaces.shared}/projects`));
  await page.reload(); await files('a', 'Shared handoff workspace'); await workspaceSaved;
  for (const query of ['?workspace=private', '?workspace=private&workspace=handoff-workspace-a']) {
    const before = fixture.state.requests.length; await page.goto(`${origin}/files/${query}#drafts`); await files('a', 'Shared handoff workspace');
    assert.equal(fixture.state.requests.slice(before).some(request => request.query.includes('workspace=private') || request.path.includes('/private/')), false);
  }
  record('Already-member navigation selects the allowed URL workspace over preferences; reload and rejected query input stay authorized');

  await reset(); await page.goto(`${origin}/invite/#verify-email=${handoffVerification}`); await login(); await files();
  assert.equal(fixture.state.requests.findLast(request => request.path === '/v1/auth/email-verification/confirm').account, 'a');
  assert.equal((await snapshot()).session['figma.pending_email_verification'], undefined);
  record('Anonymous verification resumes after real Login, consumes its credential, and mounts Files');

  await reset(); await page.goto(`${origin}/invite/#invite=${handoffInvite}`); await page.locator('#login-phone-input').waitFor();
  await page.goto(`${origin}/invite/#verify-email=${handoffVerification}`); await login();
  await page.locator('[data-role="primary"]').waitFor();
  state = await snapshot();
  assert.equal(state.session['figma.pending_email_verification'], undefined);
  assert.equal(state.session['figma.email_verification_notice'], undefined);
  assert.doesNotMatch(page.url(), /fmwi_|fmve_/);
  await page.locator('[data-role="primary"]').click(); await files();
  assert.equal((await snapshot()).session['figma.pending_invite'], undefined);
  record('Verification after an anonymous invitation resumes its pending acceptance before entering real Files');

  await reset(); await seedExpired('a'); await page.goto(`${origin}/files/#drafts`); await files(); assert.equal((await snapshot()).auth.access_token, handoffJwt('a', 'refreshed'));
  await reset(); await seedExpired('a'); fixture.state.refreshAccount = 'b'; await page.goto(`${origin}/files/#drafts`); await page.locator('#login-phone-input').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('reason'), 'expired'); assert.equal((await snapshot()).auth, null);
  record('Actual Files refreshes an expired same-account session and rejects a different refresh-cookie identity before rendering private data');

  await reset(); await page.goto(`${origin}/login/?return=${encodeURIComponent('/files/#drafts')}`); await page.locator('[data-oauth="google"]').click(); await files();
  assert.equal(new URL(page.url()).hash, '#drafts'); assert.equal((await snapshot()).session['figma.oauth_return'], undefined);
  await accountMenu(); await page.locator('[data-utility-action="add-account"]').click(); fixture.state.providerAccount = 'b'; await page.locator('[data-oauth="github"]').click(); await files('b');
  state = await snapshot(); assert.equal(state.accounts.length, 2); assert.equal(state.accounts.find(row => row.user_id === handoffUsers.a.id).active, false);
  record('Local OAuth callback resumes the validated Files hash and preserves account merge through real add-account navigation');

  await reset(); await page.goto(`${origin}/invite/#verify-email=${handoffVerification}`); await page.locator('[data-oauth="github"]').click(); await files();
  assert.equal(fixture.state.requests.findLast(request => request.path === '/v1/auth/email-verification/confirm').account, 'a');
  state = await snapshot(); assert.equal(state.session['figma.pending_email_verification'], undefined); assert.equal(state.session['figma.oauth_return'], undefined); assert.doesNotMatch(page.url(), /fmwi_|fmve_|access_token/);
  record('OAuth callback returns from Files ingress to verification, then reenters real Files without exposing or retaining the handoff');

  await reset(); fixture.state.providerFailure = true; await page.goto(`${origin}/login/?return=%2Ffiles%2F`); await page.locator('[data-oauth="google"]').click();
  await page.getByRole('heading', { name: 'Fixture provider unavailable' }).waitFor(); await page.goBack();
  await page.locator('#auth-root form').waitFor();
  providerBackRestored = await page.evaluate(() => document.documentElement.dataset.handoffPersisted === 'true');
  await login(); await files();
  record('Back from a local provider failure leaves Login usable for a normal password sign-in');

  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); assert.deepEqual(missing, []);
  await page.screenshot({ path: path.join(artifacts, 'files-after-auth.png'), fullPage: true });
  terminal = { checks, errors, unexpected, missing, providerBackRestored, requests: fixture.state.requests };
} catch (error) {
  terminal = { error: String(error), checks, errors, unexpected, missing, providerBackRestored, requests: fixture.state.requests };
  if (page) await page.screenshot({ path: path.join(artifacts, 'failure.png'), fullPage: true }).catch(() => {});
  throw error;
} finally {
  const cleanup = [];
  for (const [name, close] of [['context', () => context?.close()], ['browser', () => browser?.close()], ['server', () => server.listening ? new Promise(resolve => server.close(resolve)) : undefined]]) {
    try { await close(); cleanup.push(`${name}:closed`); } catch (error) { cleanup.push(`${name}: ${String(error)}`); }
  }
  await writeFile(path.join(artifacts, terminal?.error ? 'failure.json' : 'result.json'), JSON.stringify({ ...terminal, cleanup }, null, 2));
  console.log(JSON.stringify({ checks: checks.length, errors, unexpected, missing, cleanup, artifacts }));
}
