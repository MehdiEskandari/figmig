import { checkInvite } from './invite-react-checks.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.FIGMIG_AUTH_WEB_ROOT;
const baseline = process.env.FIGMIG_INVITE_BASELINE_ROOT;
const artifacts = path.resolve(repo, process.env.FIGMIG_INVITE_ARTIFACTS || 'trash/invite-react-migration/after');
const captureOnly = process.argv.includes('--capture-only');
await mkdir(artifacts, { recursive: true });
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const route = pathname.startsWith('/login/') ? ['login', 'login_app'] : pathname.startsWith('/invite/') ? ['invite', 'invite_app'] : null;
  const relative = root ? `${root}${pathname}${pathname.endsWith('/') ? 'index.html' : ''}` : route ? `apps/${route[1]}/${pathname.slice(route[0].length + 2) || 'index.html'}` : null;
  if (!relative || relative.includes('..')) { res.writeHead(404).end(); return; }
  try {
    const contents = await readFile(path.join(repo, baseline && pathname.startsWith('/invite/') ? baseline : '', relative));
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' }[path.extname(relative)];
    res.writeHead(200, { 'Content-Type': type || 'application/octet-stream' }).end(contents);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, channel: process.env.FIGMIG_QA_BROWSER_CHANNEL || 'chrome' });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const errors = [], unexpected = [], requests = [], checks = [];
await context.addInitScript(() => { window.FIGMA_API_BASE = location.origin; });
const jwt = (subject, nonce = '') => `e30.${Buffer.from(JSON.stringify({ sub: subject, nonce })).toString('base64url')}.signature`;
const accessToken = jwt('fixture-user');
const invite = `fmwi_${'A'.repeat(43)}`, verification = `fmve_${'B'.repeat(43)}`;
const preview = { workspace_id: 'fixture-workspace', workspace_name: 'فضای طراحی', role: 'editor', invited_by_display_name: 'مهدی', kind: 'link' };
let handler = async url => url.pathname.endsWith('/inspect') ? preview : { message: 'fixture' };
await context.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url());
  if (url.hostname === 'static.figma.com') { await route.fulfill({ status: 204, body: '' }); return; }
  if (url.origin !== origin) { unexpected.push(request.url()); await route.abort(); return; }
  if (url.pathname.startsWith('/v1/')) {
    requests.push({ path: url.pathname, method: request.method(), body: request.postDataJSON(), authorization: request.headers().authorization });
    try { const result = await handler(url, request); await route.fulfill({ status: result.status || 200, json: result }); }
    catch (error) { unexpected.push(error.message); await route.fulfill({ status: 500, json: {} }); }
    return;
  }
  if (url.pathname === '/files/') { await route.fulfill({ contentType: 'text/html', body: '<h1>Fixture Files destination</h1>' }); return; }
  await route.continue();
});
const page = await context.newPage(); page.setDefaultTimeout(10000);
page.on('pageerror', error => errors.push(error.message));
await page.goto(`${origin}/files/`);
async function open(fragment = '', { notice = false, loggedIn = true, pendingInvite = false } = {}) {
  await page.goto(`${origin}/files/`);
  await page.evaluate(({ accessToken, notice, loggedIn, pendingInvite, invite }) => {
    sessionStorage.clear(); localStorage.clear();
    if (loggedIn) { const auth = { access_token: accessToken, expires_at: Date.now() + 3600000 }; sessionStorage.setItem('figma.auth', JSON.stringify(auth)); sessionStorage.setItem('figma.viewer.auth', JSON.stringify(auth)); sessionStorage.setItem('figma.accounts', JSON.stringify([{ ...auth, user_id: 'fixture-user', email: 'fixture@example.test', active: true }])); }
    if (notice) sessionStorage.setItem('figma.email_verification_notice', JSON.stringify({ created_at: Date.now(), expires_at: Date.now() + 86400000 }));
    if (pendingInvite) sessionStorage.setItem('figma.pending_invite', JSON.stringify({ token: invite, created_at: Date.now(), expires_at: Date.now() + 600000 }));
  }, { accessToken, notice, loggedIn, pendingInvite, invite });
  await page.goto(`${origin}/invite/${fragment}`);
}
async function shot(name) { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(artifacts, `${name}.png`), fullPage: true, animations: 'disabled' }); }
try {
  await open(); await page.getByText('این دعوت در دسترس نیست', { exact: true }).waitFor(); await shot('unavailable');
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').waitFor(); await shot('public-invite');
  handler = async () => ({ ...preview, kind: 'email', recipient_hint: 'f***@example.test', email: 'private-recipient@example.test' });
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').waitFor(); await shot('targeted-invite');
  assert.equal((await page.textContent('body')).includes('private-recipient@example.test'), false);
  handler = async () => ({ status: 503 }); await open(`#invite=${invite}`); await page.getByText('دسترسی به سرور ممکن نشد', { exact: true }).waitFor(); await shot('preview-error');
  handler = async url => url.pathname.endsWith('/inspect') ? preview : { status: 409, workspace_id: preview.workspace_id, workspace_name: preview.workspace_name };
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').click(); await page.getByText('رفتن به فضای کاری', { exact: true }).waitFor(); await shot('already-member');
  await open('', { notice: true }); await page.locator('[data-role="verification-resend"]').waitFor(); await shot('verification-pending');
  handler = async () => ({ status: 503 }); await open(`#verify-email=${verification}`); await page.getByText('تأیید ایمیل فعلاً انجام نشد', { exact: true }).waitFor(); await shot('verification-retry');
  handler = async url => url.pathname.endsWith('/inspect') ? preview : { status: 403 };
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').click(); await page.locator('[data-role="verification-resend"]').waitFor(); await shot('accept-denied');
  if (!captureOnly) {
    checks.push('eight invitation and verification views render without exposing a raw recipient address');
    await checkInvite({ page, origin, open, shot, setHandler: next => { handler = next; }, requests, checks, invite, verification, preview, jwt, accessToken });
    assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  }
  await writeFile(path.join(artifacts, 'result.json'), JSON.stringify({ checks, errors, unexpected, requests }, null, 2));
  console.log(JSON.stringify({ checks: checks.length, errors, unexpected, artifacts }));
} catch (error) { await writeFile(path.join(artifacts, 'failure.json'), JSON.stringify({ error: String(error), checks, errors, unexpected, requests }, null, 2)); await shot('failure'); throw error; } finally { await context.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); }
