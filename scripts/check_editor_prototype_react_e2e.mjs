import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createPrototypeReactQaFixture, PROTOTYPE_QA_MANIFEST, PROTOTYPE_QA_SESSION, PROTOTYPE_QA_MARKER } from './editor-prototype-react-qa-fixture.mjs';
import { checkPrototypeReactQa } from './editor-prototype-react-qa-checks.mjs';

// New independent source/release harness. This runner never connects to 8123,
// never opens a human browser profile and never supplies native mutation ACKs.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.FIGMIG_EDITOR_WEB_ROOT || '';
const baseline = process.env.FIGMIG_PROTOTYPE_QA_BASELINE || '';
const artifacts = path.resolve(repo, process.env.FIGMIG_EDITOR_ARTIFACTS || 'trash/editor-prototype-react-migration/qa-source');
const fixture = createPrototypeReactQaFixture();
const errors = [], missing = [], unexpected = [], checks = [], requests = [];
let manifestFallbackProbes = 0, browser, context, page, failure = null;
await mkdir(artifacts, { recursive: true });
const artifact = async (name, value) => {
  assert.equal(path.basename(name), name, 'QA artifacts remain in the owned directory');
  await writeFile(path.join(artifacts, name), value);
};
await artifact('fixture.json', JSON.stringify(fixture, null, 2) + '\n');
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  requests.push({ method: request.method, pathname });
  if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
  if (pathname === PROTOTYPE_QA_MANIFEST) { response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(fixture)); return; }
  if (pathname === '/manifest.browser.json') { manifestFallbackProbes++; response.writeHead(404, { 'Content-Type': 'application/json' }).end('{}'); return; }
  let relative;
  if (root) relative = `${root}${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`;
  else {
    const route = pathname.split('/')[1];
    const owner = { design: 'apps/viewer_app', proto: 'apps/viewer_app', files: 'apps/files_app', fonts: 'apps/fonts', vendor: 'node_modules' }[route];
    if (owner) relative = `${owner}/${pathname.slice(route.length + 2) || 'index.html'}`;
  }
  if (!relative || pathname.includes('..')) { response.writeHead(404).end(); return; }
  try {
    let source = path.resolve(repo, relative);
    if (baseline && !root && pathname.startsWith('/design/')) source = path.resolve(repo, baseline, 'apps/viewer_app', pathname.slice('/design/'.length) || 'index.html');
    const content = await readFile(source);
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
      '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' }[path.extname(source)];
    response.writeHead(200, { 'Content-Type': type || 'application/octet-stream' }).end(request.method === 'HEAD' ? undefined : content);
  } catch { missing.push(pathname); response.writeHead(404).end(); }
});

try {
  assert.equal(process.env.FIGMIG_QA_BROWSER_CHANNEL || 'chromium', 'chromium', 'Prototype QA uses its private Chromium channel');
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`; assert.notEqual(server.address().port, 8123);
  browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark', serviceWorkers: 'allow' });
  await context.addInitScript(({ session, marker }) => {
    if (!['http:', 'https:'].includes(location.protocol)) return;
    try { if (navigator.serviceWorker) navigator.serviceWorker.register = async () => { throw Error('Service Worker registration blocked by private Prototype QA'); }; } catch {}
    window.FIGMIG_ENABLE_CODEX_BRIDGE = false;
    window.FIGMA_API_BASE = location.origin;
    sessionStorage.setItem(session, marker);
    sessionStorage.setItem('figma.viewer.auth', JSON.stringify({ access_token: 'prototype-atomic-private-fixture-token', expires_at: Date.now() + 3600000 }));
  }, { session: PROTOTYPE_QA_SESSION, marker: PROTOTYPE_QA_MARKER });
  await context.route('**/*', async route => {
    const target = new URL(route.request().url());
    if (target.origin !== origin) { unexpected.push({ url: target.href, method: route.request().method() }); await route.abort(); return; }
    if (target.pathname.startsWith('/v1/')) {
      unexpected.push({ url: target.href, method: route.request().method() });
      await route.fulfill({ status: 501, json: { message: 'Unknown private Prototype fixture API' } }); return;
    }
    await route.continue();
  });
  context.on('page', child => child.on('pageerror', error => errors.push(error.message)));
  page = await context.newPage(); page.setDefaultTimeout(15000);
  const shot = name => page.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled' });
  await page.goto(`${origin}/design/?manifest=${PROTOTYPE_QA_MANIFEST}&audit=1#page=qa-page`);
  await checkPrototypeReactQa({ page, fixture, checks, shot, emitArtifact: artifact, expectReact: !baseline });
  assert.deepEqual(errors, [], 'No native/browser errors'); assert.deepEqual(missing, [], 'No missing app resources'); assert.deepEqual(unexpected, [], 'No unrecognized/external provider requests');
} catch (error) {
  failure = String(error?.stack || error); process.exitCode = 1; console.error(failure);
  if (page) {
    await artifact('failure-ui.json', JSON.stringify(await page.evaluate(() => ({ url: location.href, focus: document.activeElement?.outerHTML,
      bootError: document.getElementById('viewer-loading-error')?.textContent, bodyClass: document.body.className })).catch(() => null), null, 2));
    await page.screenshot({ path: path.join(artifacts, 'failure.png'), animations: 'disabled' }).catch(() => {});
  }
} finally {
  const cleanupDetails = [];
  const closeOwned = async (name, close, timeoutMs) => {
    const entry = { name, status: 'closing', startedAt: new Date().toISOString() }; cleanupDetails.push(entry);
    await artifact('cleanup-progress.json', JSON.stringify({ failure, cleanupDetails }, null, 2));
    let timer;
    try {
      const result = await Promise.race([Promise.resolve().then(close).then(() => ({ status: 'closed' }), error => ({ status: 'error', error: String(error?.stack || error) })),
        new Promise(resolve => { timer = setTimeout(() => resolve({ status: 'timeout', timeoutMs }), timeoutMs); })]);
      Object.assign(entry, result, { finishedAt: new Date().toISOString() });
    } finally { clearTimeout(timer); }
  };
  if (context) await closeOwned('browser-context', () => context.close(), 15000);
  if (browser) await closeOwned('browser', () => browser.close(), 45000);
  if (server.listening) await closeOwned('fixture-server', () => new Promise((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); }), 5000);
  const cleanup = cleanupDetails.every(entry => entry.status === 'closed') ? 'closed' : 'failed';
  if (cleanup !== 'closed') { failure ||= 'Owned Prototype QA cleanup did not finish'; process.exitCode = 1; }
  await artifact('requests.json', JSON.stringify(requests, null, 2));
  await artifact('result.json', JSON.stringify({ success: !failure, checks, errors, missing, unexpected, manifestFallbackProbes,
    webRoot: { mode: root ? 'artifact' : baseline ? 'native-baseline' : 'source', path: path.resolve(repo, root || baseline || '.') },
    failure, cleanup, cleanupDetails, artifacts }, null, 2) + '\n');
  console.log(JSON.stringify({ checks: checks.length, errors, missing, unexpected, failure, cleanup, artifacts }));
}
