import { checkAuth } from './auth-react-checks.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.FIGMIG_AUTH_WEB_ROOT;
const artifacts = path.resolve(repo, process.env.FIGMIG_AUTH_ARTIFACTS || 'trash/auth-react-migration/after');
const captureOnly = process.argv.includes('--capture-only');
await mkdir(artifacts, { recursive: true });
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const relative = root ? `${root}${pathname}${pathname.endsWith('/') ? 'index.html' : ''}` : pathname.startsWith('/login/') ? `apps/login_app/${pathname.slice(7) || 'index.html'}` : null;
  if (!relative || relative.includes('..')) { res.writeHead(404).end(); return; }
  try {
    const contents = await readFile(path.join(repo, relative));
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
let handler = async (url, request) => {
  if (url.pathname === '/v1/auth/phone/request-code') return { challenge_token: 'fixture-phone-challenge', resend_after: 2, expires_in: 120 };
  if (url.pathname === '/v1/auth/password') return { status: 401, message: 'Invalid credentials' };
  throw new Error(`Unexpected API ${request.method()} ${url.pathname}`);
};
await context.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url());
  if (url.hostname === 'static.figma.com') { await route.fulfill({ status: 204, body: '' }); return; }
  if (url.origin !== origin) { unexpected.push(request.url()); await route.abort(); return; }
  if (url.pathname.startsWith('/v1/')) {
    requests.push({ path: url.pathname, method: request.method(), body: request.postDataJSON() });
    try { const result = await handler(url, request); await route.fulfill({ status: result.status || 200, json: result }); }
    catch (error) { unexpected.push(error.message); await route.fulfill({ status: 500, json: {} }); }
    return;
  }
  if (['/files/', '/invite/', '/design/'].includes(url.pathname)) { await route.fulfill({ contentType: 'text/html', body: '<h1>Fixture destination</h1>' }); return; }
  await route.continue();
});
const page = await context.newPage();
page.setDefaultTimeout(10000);
page.on('pageerror', error => errors.push(error.message));
async function open(query = '') { await page.goto(`${origin}/login/${query}`); await page.locator('#loginSection').waitFor(); await page.evaluate(() => document.fonts.ready); }
async function shot(name) { await page.screenshot({ path: path.join(artifacts, `${name}.png`), fullPage: true, animations: 'disabled' }); }
try {
  for (const lang of ['en', 'fa']) {
    await open(`?lang=${lang}`); await shot(`${lang}-phone`);
    await page.locator('[data-login-credential-mode="email"]').click(); await shot(`${lang}-email`);
    await page.locator('[data-login-action="forgot"]').click(); await shot(`${lang}-forgot`);
    await open(`?lang=${lang}`);
    await page.locator('[data-login-mode-action="signup"]').click(); await shot(`${lang}-signup`);
    await page.locator('#signup-email-input').fill('auth-fixture@example.test');
    await page.locator('button[type="submit"]').click(); await shot(`${lang}-signup-details`);
    await open(`?lang=${lang}#/reset/fixture-reset-secret`); await shot(`${lang}-reset`);
    await open(`?lang=${lang}`);
    await page.locator('#login-phone-input').fill('09123456789');
    await page.locator('button[type="submit"]').click(); await page.locator('#login-otp-input').waitFor(); await shot(`${lang}-otp`);
  }
  if (!captureOnly) {
    checks.push('English and Persian routes render all seven authentication views');
    await checkAuth({ page, context, origin, open, shot, setHandler: next => { handler = next; }, requests, checks, production: !!root });
    assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  }
  await writeFile(path.join(artifacts, 'result.json'), JSON.stringify({ checks, errors, unexpected, requests }, null, 2));
  console.log(JSON.stringify({ checks: checks.length, captures: captureOnly ? 14 : 16, errors, unexpected, artifacts }));
} finally { await context.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); }
