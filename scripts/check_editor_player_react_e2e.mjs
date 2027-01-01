import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PLAYER_QA_MANIFEST, PLAYER_QA_SESSION, PLAYER_QA_MARKER, PLAYER_QA_ACTOR, PLAYER_QA_EXTERNAL,
  createEditorPlayerReactQaFixture, editorPlayerReactQaHref, playerQaApiResponse } from './editor-player-react-qa-fixture.mjs';
import { checkEditorPlayerReactQa } from './editor-player-react-qa-checks.mjs';

// This file is a fresh runner. Existing accepted QA and frozen release files
// are inputs only. Root owns execution after this script/fixture freeze.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.FIGMIG_EDITOR_WEB_ROOT || '';
const mode = process.env.FIGMIG_PLAYER_QA_MODE || 'react';
assert.ok(['baseline', 'native-candidate', 'react'].includes(mode));
const expectReact = mode === 'react', expectPreviewNonce = mode !== 'baseline';
const baselinePath = 'trash/editor-player-react-migration/ui-cutover-1/baseline-1.json';
const baselineBytes = await readFile(path.join(repo, baselinePath));
const baseline = JSON.parse(baselineBytes);
const acceptedBaseline = baseline.immutableBaseline;
assert.equal(acceptedBaseline.buildId, '5db50ea165f98175f53ac926958a5639499cb9dc613950e20853e36dcfe426f7');
if (mode === 'baseline') assert.equal(path.resolve(repo, root), path.resolve(repo, acceptedBaseline.root), 'Exact immutable pre-Player release');
const artifacts = path.resolve(repo, process.env.FIGMIG_EDITOR_ARTIFACTS || 'trash/editor-player-react-migration/ui-cutover-1/browser-source-1');
const sourcePlayerBundle = process.env.FIGMIG_PLAYER_QA_SOURCE_BUNDLE || '';
// The converter serves /proto/viewer-app.js from a separate minified bundle.
// Root may supply its already-built artifact explicitly; this runner never builds.
const fixture = createEditorPlayerReactQaFixture(), fixtureBytes = JSON.stringify(fixture, null, 2) + '\n';
const errors = [], missing = [], unexpected = [], checks = [], requests = [], consoleMessages = [], requestFailures = [], declaredFailures = [], downloads = [], effects = [];
const control = { childManifestFailures: 0, documentStatus: 0, role: 'viewer', manifestFailure: false };
let browser, context, page, origin = '', failure = null;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir(artifacts, { recursive: true });
const artifact = async (name, value) => { assert.equal(path.basename(name), name);await writeFile(path.join(artifacts, name), value); };
const inputs = [];
for (const name of [ 'scripts/check_editor_player_react_e2e.mjs', 'scripts/editor-player-react-qa-fixture.mjs', 'scripts/editor-player-react-qa-checks.mjs',
  'scripts/editor-prototype-react-qa-fixture.mjs', 'apps/viewer_app/viewer-app/persisted-node-delta.js', baselinePath,
  'package.json', 'node_modules/playwright/package.json', 'node_modules/playwright-core/package.json' ])
  inputs.push({ path: name, sha256: sha(await readFile(path.join(repo, name))) });
if (sourcePlayerBundle) inputs.push({ path: path.resolve(repo, sourcePlayerBundle), sha256: sha(await readFile(path.resolve(repo, sourcePlayerBundle))) });
let buildMetadata = null;
if (root) buildMetadata = JSON.parse(await readFile(path.join(path.resolve(repo, root), '../artifacts/web-build.json'), 'utf8'));
if (mode === 'baseline') assert.equal(buildMetadata.buildId, acceptedBaseline.buildId);
await artifact('fixture.json', fixtureBytes);
await artifact('qa-inputs.json', JSON.stringify({ mode, expectReact, expectPreviewNonce, fixtureSha256: sha(fixtureBytes), inputs, baselineSha256: sha(baselineBytes), buildMetadata, sourcePlayerBundle }, null, 2));
const pendingDownloads = new Set();let downloadSequence = 0;
const server = createServer(async (request, response) => {
  const url = new URL(request.url, origin || 'http://127.0.0.1'), pathname = url.pathname, method = request.method;
  const observed = { method, pathname, search: url.search, referer: request.headers.referer || '' };requests.push(observed);
  if (pathname.startsWith('/v1/')) {
    const reply = playerQaApiResponse(pathname, url.search, method, origin, control);
    if (!reply) { unexpected.push(observed);response.writeHead(501, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: 'Unknown private Player API' }));return; }
    observed.fixtureStatus = reply.status;
    response.writeHead(reply.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(reply.status === 204 ? undefined : JSON.stringify(reply.body));return;
  }
  if (!['GET', 'HEAD'].includes(method)) { unexpected.push(observed);response.writeHead(405).end();return; }
  if (pathname === PLAYER_QA_MANIFEST) {
    const child = observed.referer.includes('prototype-flow-session-mode=preview');
    if (control.manifestFailure || (child && control.childManifestFailures > 0)) {
      if (child) control.childManifestFailures--;observed.fixtureStatus = 503;declaredFailures.push({ ...observed, reason: 'Declared loader transport failure' });
      response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ message: 'Declared private manifest failure' }));return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(method === 'HEAD' ? undefined : fixtureBytes);return;
  }
  if (pathname === '/manifest.browser.json') { observed.declaredProbe = true;response.writeHead(404, { 'Content-Type': 'application/json' }).end('{}');return; }
  if (!root && ['/favicon.ico', '/favicon.svg'].includes(pathname)) {
    // Match the actual converter's two aliases (server.py FAVICON_PATH/GET),
    // while artifact mode continues to require its own shipped resources.
    const bytes = await readFile(path.join(repo, 'apps/figmig-favicon.svg'));
    response.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(method === 'HEAD' ? undefined : bytes);return;
  }
  // Files is a navigation sink only. The accepted Files application is not
  // re-tested here, and this fixture never fabricates a Player command result.
  if (pathname === '/files/') { response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Private Files navigation target</title><main data-player-qa-files-target>Player exit reached Files</main>');return; }
  let allowed, source;
  if (root) { allowed = path.resolve(repo, root);source = path.resolve(allowed, `.${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`); }
  else {
    const route = pathname.split('/')[1], owner = { design: 'apps/viewer_app', proto: 'apps/viewer_app', files: 'apps/files_app', fonts: 'apps/fonts', vendor: 'node_modules' }[route];
    if (owner) { allowed = path.resolve(repo, owner);source = path.resolve(allowed, pathname.slice(route.length + 2) || 'index.html'); }
    if (pathname === '/proto/viewer-app.js' && sourcePlayerBundle) { source = path.resolve(repo, sourcePlayerBundle);allowed = path.dirname(source); }
  }
  if (!source || pathname.includes('..')) { missing.push(pathname);response.writeHead(404).end();return; }
  try {
    assert.ok(source === allowed || source.startsWith(`${allowed}${path.sep}`));
    const bytes = await readFile(source);
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
      '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' }[path.extname(source)];
    // Real offline owner must be allowed to cache the actual static shell and
    // release assets. Fixture/API responses remain no-store above.
    response.writeHead(200, { 'Content-Type': type || 'application/octet-stream', 'Service-Worker-Allowed': '/', 'Cache-Control': 'no-cache' }).end(method === 'HEAD' ? undefined : bytes);
  } catch { missing.push(pathname);response.writeHead(404).end(); }
});

try {
  assert.equal(process.env.FIGMIG_QA_BROWSER_CHANNEL || 'chromium', 'chromium');
  await new Promise((resolve, reject) => { server.once('error', reject);server.listen(0, '127.0.0.1', resolve); });
  assert.notEqual(server.address().port, 8123);origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark', acceptDownloads: true, serviceWorkers: 'allow' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await context.addInitScript(({ session, marker, actor }) => {
    if (!['http:', 'https:'].includes(location.protocol)) return;
    window.FIGMIG_ENABLE_CODEX_BRIDGE = false;window.FIGMA_API_BASE = location.origin;
    sessionStorage.setItem(session, marker);
    const encode = value => btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    sessionStorage.setItem('figma.viewer.auth', JSON.stringify({ access_token: `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: actor, exp: Math.floor(Date.now() / 1000) + 3600 })}.private-fixture`, expires_at: Date.now() + 3600000 }));
    const evidence = window.__playerQaEvidence = { clipboard: [], fallback: [], fullscreen: [], messages: [], pagehide: [], sockets: [], accessibility: [], environment: [] };
    const providers = window.__playerQaProviders = { clipboardHold: false, clipboardReject: false, fullscreenReject: false, pendingClipboard: [], restore: null };
    // Observe actual browser effects; controlled failures are explicitly named.
    const nativeWrite = navigator.clipboard?.writeText?.bind(navigator.clipboard), nativeExec = document.execCommand.bind(document);
    if (nativeWrite) navigator.clipboard.writeText = async text => {
      const receipt = { text: String(text), state: 'started', declaredRejection: providers.clipboardReject };evidence.clipboard.push(receipt);
      if (providers.clipboardReject) { receipt.state = 'declared-rejection';throw new DOMException('Declared private clipboard refusal', 'NotAllowedError'); }
      try { await nativeWrite(text);receipt.state = 'external-write-completed'; }
      catch (error) { receipt.state = 'browser-rejected';receipt.error = String(error);throw error; }
      if (providers.clipboardHold) await new Promise(resolve => providers.pendingClipboard.push({ release() { receipt.state = 'completion-delivered';resolve(); } }));
      else receipt.state = 'completion-delivered';
    };
    document.execCommand = function(command, ...args) { if (String(command).toLowerCase() === 'copy') evidence.fallback.push({ text: document.activeElement?.value ?? '' });return nativeExec(command, ...args); };
    const nativeRequest = Element.prototype.requestFullscreen, nativeExit = document.exitFullscreen?.bind(document);
    if (nativeRequest) Element.prototype.requestFullscreen = function(...args) {
      const receipt = { kind: 'request', target: this.tagName, declaredRejection: providers.fullscreenReject, activation: navigator.userActivation?.isActive ?? null, state: 'started' };evidence.fullscreen.push(receipt);
      if (providers.fullscreenReject) { receipt.state = 'declared-rejection';return Promise.reject(new DOMException('Declared private fullscreen refusal', 'NotAllowedError')); }
      try { return Promise.resolve(nativeRequest.apply(this, args)).then(value => { receipt.state = 'browser-resolved';return value; }, error => { receipt.state = 'browser-rejected';receipt.error = String(error);throw error; }); }
      catch (error) { receipt.state = 'browser-rejected';receipt.error = String(error);throw error; }
    };
    if (nativeExit) document.exitFullscreen = (...args) => { evidence.fullscreen.push({ kind: 'exit', state: 'started' });return nativeExit(...args); };
    const nativeSocket = window.WebSocket;
    window.WebSocket = class PrivatePlayerQaSocket { static CONNECTING = 0;static OPEN = 1;static CLOSING = 2;static CLOSED = 3;
      constructor(url) { evidence.sockets.push(String(url));throw Error('Realtime socket unavailable in declared private Player fixture'); } };
    window.addEventListener('message', event => { if (String(event.data?.type || '').startsWith('figmig:prototype-flow-preview')) evidence.messages.push({ origin: event.origin, data: structuredClone(event.data), source: event.source === parent ? 'parent' : event.source === document.getElementById('prototype-inline-preview-frame')?.contentWindow ? 'child' : 'other' }); });
    window.addEventListener('pagehide', event => evidence.pagehide.push({ persisted: event.persisted }));
    for (const type of ['blur', 'focus', 'resize']) window.addEventListener(type, () => evidence.environment.push({ type, focus: document.hasFocus(), visibility: document.visibilityState, width: innerWidth, height: innerHeight }));
    document.addEventListener('visibilitychange', () => evidence.environment.push({ type: 'visibilitychange', focus: document.hasFocus(), visibility: document.visibilityState }));
    window.addEventListener('figma:accessibility-settings-changed', event => evidence.accessibility.push(structuredClone(event.detail)));
    providers.restore = () => { providers.clipboardHold = false;providers.clipboardReject = false;providers.fullscreenReject = false;
      for (const pending of providers.pendingClipboard.splice(0)) pending.release();
      if (nativeWrite) navigator.clipboard.writeText = nativeWrite;document.execCommand = nativeExec;
      if (nativeRequest) Element.prototype.requestFullscreen = nativeRequest;if (nativeExit) document.exitFullscreen = nativeExit;window.WebSocket = nativeSocket; };
  }, { session: PLAYER_QA_SESSION, marker: PLAYER_QA_MARKER, actor: PLAYER_QA_ACTOR });
  await context.route('**/*', async route => {
    const target = new URL(route.request().url());
    if (target.href === PLAYER_QA_EXTERNAL) { effects.push({ kind: 'declared-external-link-transport', url: target.href, method: route.request().method() });await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Private link target</title><main>Actual native link activation reached the bounded transport target</main>' });return; }
    if (target.origin !== origin) { unexpected.push({ url: target.href, method: route.request().method() });await route.abort();return; }
    await route.continue();
  });
  context.on('page', owned => {
    owned.setDefaultTimeout(15000);owned.on('pageerror', error => errors.push({ url: owned.url(), message: error.message }));
    owned.on('console', message => consoleMessages.push({ url: owned.url(), type: message.type(), text: message.text() }));
    owned.on('requestfailed', request => requestFailures.push({ url: request.url(), error: request.failure()?.errorText || '' }));
    owned.on('download', download => {
      const name = `${String(++downloadSequence).padStart(2, '0')}-${path.basename(download.suggestedFilename())}`;
      const work = (async () => {
        const item = { name, suggestedFilename: download.suggestedFilename(), url: download.url(), error: await download.failure() };downloads.push(item);
        if (!item.error) { await download.saveAs(path.join(artifacts, name));const bytes = await readFile(path.join(artifacts, name));Object.assign(item, { bytes: bytes.length, sha256: sha(bytes), prefixHex: bytes.subarray(0, 32).toString('hex') }); }
      })().catch(error => errors.push({ kind: 'download-observation', message: String(error) }));pendingDownloads.add(work);work.finally(() => pendingDownloads.delete(work));
    });
  });
  page = await context.newPage();
  const shot = (name, target = page) => target.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled', fullPage: true });
  await page.goto(editorPlayerReactQaHref(origin));
  let timer;
  try { await Promise.race([ checkEditorPlayerReactQa({ page, context, origin, fixture, checks, shot, emitArtifact: artifact,
    expectReact, expectPreviewNonce, baselineHiddenMenuWrap: mode === 'baseline', baselineChildLoaderErrorGap: mode === 'baseline', controls: control, effects }),
    new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Private Player checks exceeded the 20-minute watchdog')), 20 * 60 * 1000); }) ]); }
  finally { clearTimeout(timer); }
  await Promise.all(pendingDownloads);
  assert.deepEqual(errors, [], 'No uncaught native/browser errors');assert.deepEqual(missing, [], 'No missing app resources');assert.deepEqual(unexpected, [], 'No unknown external/API requests');
} catch (error) {
  failure = String(error?.stack || error);process.exitCode = 1;console.error(failure);
  const failurePage = context?.pages().filter(owned => !owned.isClosed() && owned.url().startsWith(`${origin}/`)).at(-1)
    || (page && !page.isClosed() ? page : null);
  if (failurePage) {
    const probe = async (name, read) => { let timer;try { const value = await Promise.race([read(), new Promise(resolve => { timer = setTimeout(() => resolve({ timeout: 5000 }), 5000); })]);await artifact(name, JSON.stringify(value, null, 2)); } catch (error) { await artifact(name, JSON.stringify({ error: String(error) })); } finally { clearTimeout(timer); } };
    await probe('failure-ui.json', () => failurePage.evaluate(() => ({ url: location.href, focus: document.activeElement?.outerHTML,
      bodyClass: document.body.className, bootError: document.getElementById('viewer-loading-error')?.textContent,
      root: document.getElementById('prototype-playback-chrome')?.outerHTML, inline: document.getElementById('prototype-inline-preview')?.outerHTML,
      state: window.FigmaViewerRuntime?.getStateSnapshot(), evidence: window.__playerQaEvidence })));
    try { await failurePage.screenshot({ path: path.join(artifacts, 'failure.png'), animations: 'disabled', fullPage: true, timeout: 5000 }); } catch {}
  }
} finally {
  const cleanupDetails = [];
  const close = async (name, action, timeoutMs) => { const entry = { name, status: 'closing' };cleanupDetails.push(entry);let timer;
    await artifact('cleanup-progress.json', JSON.stringify({ failure, cleanupDetails }, null, 2));
    try { Object.assign(entry, await Promise.race([Promise.resolve().then(action).then(() => ({ status: 'closed' }), error => ({ status: 'error', error: String(error) })), new Promise(resolve => { timer = setTimeout(() => resolve({ status: 'timeout', timeoutMs }), timeoutMs); })])); } finally { clearTimeout(timer); } };
  if (context) await close('provider-and-worker-restore', async () => { for (const owned of context.pages()) if (!owned.isClosed()) await owned.evaluate(async () => { window.__playerQaProviders?.restore();for (const registration of await navigator.serviceWorker?.getRegistrations?.() || []) await registration.unregister(); }); }, 8000);
  if (context) await close('browser-context', () => context.close(), 15000);
  if (browser) await close('browser', () => browser.close(), 45000);
  if (server.listening) await close('fixture-server', () => new Promise((resolve, reject) => { server.close(error => error ? reject(error) : resolve());server.closeAllConnections(); }), 5000);
  const cleanup = cleanupDetails.every(entry => entry.status === 'closed') ? 'closed' : 'failed';
  if (cleanup !== 'closed') { failure ||= 'Owned private Player cleanup did not finish';process.exitCode = 1; }
  const drift = [];
  for (const input of inputs) { const current = sha(await readFile(path.resolve(repo, input.path)));if (current !== input.sha256) drift.push({ ...input, currentSha256: current }); }
  if (drift.length) { failure ||= 'Player QA inputs changed during execution';process.exitCode = 1; }
  for (const [name, value] of Object.entries({ 'requests.json': requests, 'console.json': consoleMessages, 'request-failures.json': requestFailures, 'downloads.json': downloads, 'effects.json': effects, 'qa-input-drift.json': drift })) await artifact(name, JSON.stringify(value, null, 2));
  await artifact('result.json', JSON.stringify({ success: !failure, mode, expectReact, expectPreviewNonce, checks, errors, missing, unexpected,
    requestFailures, declaredFailures, downloads, effects, inputs, fixtureSha256: sha(fixtureBytes), buildMetadata,
    webRoot: { mode: root ? 'artifact' : 'source', path: path.resolve(repo, root || '.') }, sourcePlayerBundle, nodeVersion: process.version,
    failure, cleanup, cleanupDetails, drift, artifacts,
    qualifications: ['Private fixture only; no live backend/realtime/OS or Figma acceptance', ...(mode === 'native-candidate' ? ['Native candidate is repaired native-owner evidence before cutover; no React replacement acceptance'] : []), 'Fullscreen records actual headless browser result plus separately declared refusal',
      'Offline records actual native cache/service worker outcomes; unavailable capability is qualified, never converted to success',
      'Unknown clocks, ports, IDs, pixels and complete records remain literal in artifacts', 'Files and external link pages are bounded navigation transport sinks, not application acceptance'] }, null, 2) + '\n');
  console.log(JSON.stringify({ checks: checks.length, errors, missing, unexpected, failure, cleanup, drift, artifacts }));
}
