import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PROTOTYPE_QA_MANIFEST, PROTOTYPE_QA_SESSION, PROTOTYPE_QA_MARKER,
  createEditorDevModeReactQaFixture } from './editor-dev-mode-react-qa-fixture.mjs';
import { checkEditorDevModeReactQa } from './editor-dev-mode-react-qa-checks.mjs';

// Ephemeral server and fresh private Chromium only. Baseline mode is an
// explicit comparison input, never the human converter/browser on 8123.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.FIGMIG_EDITOR_WEB_ROOT || '';
const mode = process.env.FIGMIG_DEV_QA_MODE || 'react';
assert.ok(['baseline', 'react'].includes(mode), 'Explicit Dev QA mode must be baseline or react');
const baselineRoot = 'trash/editor-motion-react-migration/ui-cutover-1/production-2/web';
assert.ok(!process.env.FIGMIG_PROTOTYPE_QA_BASELINE, 'Use explicit Dev mode and immutable web root');
if (mode === 'baseline') assert.equal(path.resolve(repo, root), path.resolve(repo, baselineRoot), 'Dev baseline is the frozen pre-Dev Motion release');
const artifacts = path.resolve(repo, process.env.FIGMIG_EDITOR_ARTIFACTS || 'trash/editor-dev-mode-react-migration/ui-cutover-1/browser-source-1');

const fixture = createEditorDevModeReactQaFixture();
const errors = [], missing = [], unexpected = [], checks = [], requests = [], failureDiagnostics = [];
let manifestFallbackProbes = 0, browser, context, page, failure = null;
await mkdir(artifacts, { recursive: true });
const artifact = async (name, value) => {
  assert.equal(path.basename(name), name, 'QA artifacts stay in the owned directory');
  await writeFile(path.join(artifacts, name), value);
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fixtureBytes = JSON.stringify(fixture, null, 2) + '\n';
const inputs = [];
for (const name of ['scripts/check_editor_dev_mode_react_e2e.mjs', 'scripts/editor-dev-mode-react-qa-checks.mjs', 'scripts/editor-dev-mode-react-qa-fixture.mjs',
  'scripts/editor-prototype-react-qa-fixture.mjs', 'apps/viewer_app/viewer-app/dev-mode-inspector.js', 'apps/viewer_app/viewer-app/dev-mode-code-connect.js',
  'apps/viewer_app/viewer-app/dev-mode-plugin-result.js']) inputs.push({ path: name, sha256: sha(await readFile(path.join(repo, name))) });
let buildMetadata = null;
if (root) { try { buildMetadata = JSON.parse(await readFile(path.join(path.resolve(repo, root), '../artifacts/web-build.json'), 'utf8')); }
  catch (error) { throw Error(`Release mode requires saved build metadata: ${error.message}`); } }
if (mode === 'baseline') assert.equal(buildMetadata?.buildId, '24e4b2adb343e7aad28dba90034a084538a3bd9b5c388427f4ec247984a97e34', 'Exact pre-Dev immutable build');
await artifact('fixture.json', fixtureBytes);
await artifact('qa-inputs.json', JSON.stringify({ mode, fixtureSha256: sha(fixtureBytes), inputs, buildMetadata }, null, 2) + '\n');
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  requests.push({ method: request.method, pathname });
  if (request.method !== 'GET' && request.method !== 'HEAD') { unexpected.push({ method: request.method, pathname }); response.writeHead(405).end(); return; }
  if (pathname === PROTOTYPE_QA_MANIFEST) { response.writeHead(200, { 'Content-Type': 'application/json' }).end(request.method === 'HEAD' ? undefined : JSON.stringify(fixture)); return; }
  if (pathname === '/manifest.browser.json') { manifestFallbackProbes++; response.writeHead(404, { 'Content-Type': 'application/json' }).end('{}'); return; }
  let source, allowed;
  if (root) { allowed = path.resolve(repo, root); source = path.resolve(allowed, `.${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`); }
  else {
    const route = pathname.split('/')[1];
    const owner = { design: 'apps/viewer_app', proto: 'apps/viewer_app', files: 'apps/files_app', fonts: 'apps/fonts', vendor: 'node_modules' }[route];
    if (owner) {
      allowed = path.resolve(repo, owner); source = path.resolve(allowed, pathname.slice(route.length + 2) || 'index.html');
    }
  }
  if (!source || pathname.includes('..')) { missing.push(pathname); response.writeHead(404).end(); return; }
  try {
    assert.ok(source === allowed || source.startsWith(`${allowed}${path.sep}`), 'Private static input is inside the selected owner');
    const content = await readFile(source);
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
      '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' }[path.extname(source)];
    response.writeHead(200, { 'Content-Type': type || 'application/octet-stream' }).end(request.method === 'HEAD' ? undefined : content);
  } catch { missing.push(pathname); response.writeHead(404).end(); }
});

try {
  assert.equal(process.env.FIGMIG_QA_BROWSER_CHANNEL || 'chromium', 'chromium', 'Dev Mode QA uses private Chromium');
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`; assert.notEqual(server.address().port, 8123);
  browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark' });
  await context.addInitScript(({ session, marker }) => {
    if (!['http:', 'https:'].includes(location.protocol)) return;
    try { if (navigator.serviceWorker) navigator.serviceWorker.register = async () => { throw Error('Service Worker blocked by private Dev Mode QA'); }; } catch {}
    window.FIGMIG_ENABLE_CODEX_BRIDGE = false; window.FIGMA_API_BASE = location.origin;
    window.__devModeQaSocketAttempts = [];
    window.WebSocket = class PrivateDevModeQaWebSocket {
      static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
      constructor(url) { window.__devModeQaSocketAttempts.push(String(url)); throw Error('Socket provider blocked by private Dev Mode QA'); }
    };
    window.__devQaProviderEvidence = { clipboard: [], fallback: [] };
    window.__devQaProviders = { clipboardHold: false, clipboardReject: false, fallbackReject: false, pendingClipboard: [], restore: null };
    const providers = window.__devQaProviders, evidence = window.__devQaProviderEvidence;
    const nativeWrite = navigator.clipboard?.writeText?.bind(navigator.clipboard);
    const nativeExec = document.execCommand.bind(document);
    if (nativeWrite) navigator.clipboard.writeText = async text => {
      const entry = { text: String(text), state: 'started', syntheticRejection: providers.clipboardReject };evidence.clipboard.push(entry);
      if (providers.clipboardReject) { entry.state = 'synthetic-rejection';throw new DOMException('Declared private clipboard provider rejection', 'NotAllowedError'); }
      await nativeWrite(text);entry.state = 'external-write-completed';
      if (providers.clipboardHold) await new Promise(resolve => providers.pendingClipboard.push({ entry, release() { entry.state = 'completion-delivered';resolve(); } }));
      else entry.state = 'completion-delivered';
    };
    document.execCommand = function(command, ...args) {
      if (String(command).toLowerCase() === 'copy') {
        const text = document.activeElement?.value ?? '';evidence.fallback.push({ text, syntheticRejection: providers.fallbackReject });
        if (providers.fallbackReject) return false;
      }
      return nativeExec(command, ...args);
    };
    providers.restore = () => { providers.clipboardHold = false;providers.clipboardReject = false;providers.fallbackReject = false;
      for (const pending of providers.pendingClipboard.splice(0)) pending.release();
      if (nativeWrite) navigator.clipboard.writeText = nativeWrite;document.execCommand = nativeExec; };
    sessionStorage.setItem(session, marker);
    sessionStorage.setItem('figma.viewer.auth', JSON.stringify({ access_token: 'prototype-atomic-private-fixture-token', expires_at: Date.now() + 3600000 }));
  }, { session: PROTOTYPE_QA_SESSION, marker: PROTOTYPE_QA_MARKER });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await context.route('**/*', async route => {
    const target = new URL(route.request().url());
    if (target.origin !== origin) { unexpected.push({ url: target.href, method: route.request().method() }); await route.abort(); return; }
    if (target.pathname.startsWith('/v1/')) { unexpected.push({ url: target.href, method: route.request().method() }); await route.fulfill({ status: 501, json: { message: 'Unknown private Dev Mode fixture API' } }); return; }
    await route.continue();
  });
  context.on('page', child => child.on('pageerror', error => errors.push(error.message)));
  page = await context.newPage(); page.setDefaultTimeout(15000);
  const shot = name => page.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled', fullPage: true });
  await page.goto(`${origin}/design/?manifest=${PROTOTYPE_QA_MANIFEST}&audit=1#page=qa-page`);
  // Playwright action timeouts do not bound a renderer evaluate/font/RAF read.
  // A Node watchdog enters failure handling even if the renderer is wedged;
  // closing this owned context then rejects its remaining browser operations.
  let checksTimer;
  try {
    await Promise.race([
      checkEditorDevModeReactQa({ page, fixture, checks, shot, emitArtifact: artifact, expectReact: mode === 'react' }),
      new Promise((_, reject) => { checksTimer = setTimeout(() => reject(Error('Private Dev Mode checks exceeded the 15-minute watchdog')), 15 * 60 * 1000); }),
    ]);
  } finally { clearTimeout(checksTimer); }
  assert.deepEqual(await page.evaluate(() => window.__devModeQaSocketAttempts), [], 'No socket provider attempts');
  assert.deepEqual(errors, [], 'No browser/native errors'); assert.deepEqual(missing, [], 'No missing app resources');
  assert.deepEqual(unexpected, [], 'No unknown/external provider requests');
} catch (error) {
  failure = String(error?.stack || error); process.exitCode = 1; console.error(failure);
  if (page) {
    const probe = async (name, read) => {
      let timer; const entry = { name, startedAt: new Date().toISOString() };
      try {
        const result = await Promise.race([Promise.resolve().then(read).then(value => ({ status: 'ok', value }), error => ({ status: 'error', error: String(error?.stack || error) })),
          new Promise(resolve => { timer = setTimeout(() => resolve({ status: 'timeout', timeoutMs: 5000 }), 5000); })]);
        failureDiagnostics.push({ ...entry, status: result.status, finishedAt: new Date().toISOString(), ...(result.status === 'error' ? { error: result.error } : {}) });
        await artifact('failure-diagnostics.json', JSON.stringify(failureDiagnostics, null, 2)); return result;
      } finally { clearTimeout(timer); }
    };
    const dom = await probe('dom', () => page.evaluate(() => ({ url: location.href, focus: document.activeElement?.outerHTML,
      bootError: document.getElementById('viewer-loading-error')?.textContent, bodyClass: document.body.className,
      sockets: window.__devModeQaSocketAttempts })));
    await artifact('failure-ui.json', JSON.stringify(dom.status === 'ok' ? dom.value : dom, null, 2));
    const nativeState = await probe('native-state', () => page.evaluate(() => window.FigmaViewerRuntime?.getStateSnapshot() || null));
    await artifact('failure-state.json', JSON.stringify(nativeState.status === 'ok' ? nativeState.value : nativeState, null, 2));
    await probe('screenshot', () => page.screenshot({ path: path.join(artifacts, 'failure.png'), animations: 'disabled', fullPage: true, timeout: 5000 }).then(() => true));
  }
} finally {
  const cleanupDetails = [];
  const closeOwned = async (name, close, timeoutMs) => {
    const entry = { name, status: 'closing', startedAt: new Date().toISOString() }; cleanupDetails.push(entry);
    await artifact('cleanup-progress.json', JSON.stringify({ failure, cleanupDetails }, null, 2)); let timer;
    try { Object.assign(entry, await Promise.race([Promise.resolve().then(close).then(() => ({ status: 'closed' }), error => ({ status: 'error', error: String(error?.stack || error) })),
      new Promise(resolve => { timer = setTimeout(() => resolve({ status: 'timeout', timeoutMs }), timeoutMs); })]), { finishedAt: new Date().toISOString() }); }
    finally { clearTimeout(timer); }
  };
  if (page) await closeOwned('provider-restore', () => page.evaluate(() => { window.__devQaCodec?.restore();window.__devQaProviders?.restore(); }), 5000);
  if (context) await closeOwned('browser-context', () => context.close(), 15000);
  if (browser) await closeOwned('browser', () => browser.close(), 45000);
  if (server.listening) await closeOwned('fixture-server', () => new Promise((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); }), 5000);
  const cleanup = cleanupDetails.every(entry => entry.status === 'closed') ? 'closed' : 'failed';
  if (cleanup !== 'closed') { failure ||= 'Owned Dev Mode QA cleanup did not finish'; process.exitCode = 1; }
  await artifact('requests.json', JSON.stringify(requests, null, 2));
  await artifact('result.json', JSON.stringify({ success: !failure, checks, errors, missing, unexpected, manifestFallbackProbes,
    mode, expectReact: mode === 'react', fixtureSha256: sha(fixtureBytes), inputs, buildMetadata,
    webRoot: { mode: root ? 'artifact' : 'source', path: path.resolve(repo, root || '.') },
    failure, failureDiagnostics, cleanup, cleanupDetails, artifacts }, null, 2) + '\n');
  console.log(JSON.stringify({ checks: checks.length, errors, missing, unexpected, failure, cleanup, artifacts }));
}
