import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PROTOTYPE_QA_MANIFEST, PROTOTYPE_QA_SESSION, PROTOTYPE_QA_MARKER } from './editor-prototype-react-qa-fixture.mjs';
import { createPrototypeInteractionReactQaFixture } from './editor-prototype-interaction-react-qa-fixture.mjs';
import { checkMotionTimelineReactQa } from './editor-motion-react-qa-checks.mjs';

// Fresh headless context + ephemeral local static server. No 8123, human
// browser/profile, external provider, runtime mutation stub or fake ACK.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.FIGMIG_EDITOR_WEB_ROOT || '';
const artifacts = path.resolve(repo, process.env.FIGMIG_EDITOR_ARTIFACTS || 'trash/editor-motion-react-migration/ui-cutover-1/browser-source-1');
const fixture = createPrototypeInteractionReactQaFixture();
// Complete private document inputs consumed by the actual native loader.
// Enrichment occurs before bootstrap; no runtime state or ACK is substituted.
const motionTarget = fixture.nodes.find(node => node.id === 'qa-direct');
Object.assign(motionTarget, {
  strokeWeight: 2.75,
  strokes: [{ type: 'SOLID', color: '#B475D6', opacity: 0.73, visible: true,
    qaMotionPaintPrivate: { retain: ['stroke', 7, true] } }],
  effects: [{ type: 'DROP_SHADOW', visible: true, radius: 6.25, spread: 1.5,
    offset: { x: 2.5, y: 3.75 }, color: '#22334488',
    qaMotionEffectPrivate: { retain: ['shadow', 9, false] } }],
});
const errors = [], missing = [], unexpected = [], checks = [], requests = [], failureDiagnostics = [];
let manifestFallbackProbes = 0, browser, context, page, failure = null;
await mkdir(artifacts, { recursive: true });
const artifact = async (name, value) => {
  assert.equal(path.basename(name), name, 'QA artifacts stay in the owned directory');
  await writeFile(path.join(artifacts, name), value);
};
await artifact('fixture.json', JSON.stringify(fixture, null, 2) + '\n');
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  requests.push({ method: request.method, pathname });
  if (request.method !== 'GET' && request.method !== 'HEAD') { unexpected.push({ method: request.method, pathname }); response.writeHead(405).end(); return; }
  if (pathname === PROTOTYPE_QA_MANIFEST) {
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(request.method === 'HEAD' ? undefined : JSON.stringify(fixture)); return;
  }
  if (pathname === '/manifest.browser.json') { manifestFallbackProbes++; response.writeHead(404, { 'Content-Type': 'application/json' }).end('{}'); return; }
  let relative;
  if (root) relative = `${root}${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`;
  else {
    const route = pathname.split('/')[1];
    const owner = { design: 'apps/viewer_app', proto: 'apps/viewer_app', files: 'apps/files_app', fonts: 'apps/fonts', vendor: 'node_modules' }[route];
    if (owner) relative = `${owner}/${pathname.slice(route.length + 2) || 'index.html'}`;
  }
  if (!relative || pathname.includes('..')) { missing.push(pathname); response.writeHead(404).end(); return; }
  try {
    const source = path.resolve(repo, relative);
    const allowed = path.resolve(repo, root || relative.split('/')[0]);
    assert.ok(source === allowed || source.startsWith(`${allowed}${path.sep}`), 'Static asset is inside its private source/release root');
    const content = await readFile(source);
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
      '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' }[path.extname(source)];
    response.writeHead(200, { 'Content-Type': type || 'application/octet-stream' }).end(request.method === 'HEAD' ? undefined : content);
  } catch { missing.push(pathname); response.writeHead(404).end(); }
});

try {
  assert.equal(process.env.FIGMIG_QA_BROWSER_CHANNEL || 'chromium', 'chromium', 'Motion QA uses its private Chromium channel');
  assert.equal(process.env.FIGMIG_PROTOTYPE_QA_BASELINE || '', '', 'Motion replacement QA requires the actual current source/release owner');
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`; assert.notEqual(server.address().port, 8123);
  browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark', serviceWorkers: 'allow' });
  await context.addInitScript(({ session, marker }) => {
    if (!['http:', 'https:'].includes(location.protocol)) return;
    try { if (navigator.serviceWorker) navigator.serviceWorker.register = async () => { throw Error('Service Worker registration blocked by private Motion QA'); }; } catch {}
    window.FIGMIG_ENABLE_CODEX_BRIDGE = false;
    window.FIGMA_API_BASE = location.origin;
    window.__motionQaEvents = [];
    for (const type of ['pointerdown', 'focusin', 'focusout', 'input', 'change', 'click']) document.addEventListener(type, event => {
      const element = event.target;
      if (!element?.closest?.('#motion-timeline, #editor-inspector-motion-root')) return;
      const observe = moment => {
        window.__motionQaEvents.push({ type, moment, tag: element.tagName,
          field: element.getAttribute('data-motion-field') || element.getAttribute('data-motion-ui-field'),
          keyframe: element.getAttribute('data-motion-keyframe'), value: element.value,
          interaction: window.FigmigEditorUI?.readMotionTimelineInteraction?.(),
          focus: document.activeElement?.getAttribute('data-motion-ui-field') || document.activeElement?.tagName });
        if (window.__motionQaEvents.length > 240) window.__motionQaEvents.shift();
      };
      observe('capture');queueMicrotask(() => observe('settled'));
    }, true);
    window.__prototypeInteractionQaSocketAttempts = [];
    // This harness does not need a provider. Fail before opening any socket,
    // including sockets outside the HTTP route interception surface.
    window.WebSocket = class PrivateInteractionQaWebSocket {
      static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
      constructor(url) { window.__prototypeInteractionQaSocketAttempts.push(String(url)); throw Error('Socket provider blocked by private Motion QA'); }
    };
    sessionStorage.setItem(session, marker);
    sessionStorage.setItem('figma.viewer.auth', JSON.stringify({ access_token: 'prototype-atomic-private-fixture-token', expires_at: Date.now() + 3600000 }));
  }, { session: PROTOTYPE_QA_SESSION, marker: PROTOTYPE_QA_MARKER });
  await context.route('**/*', async route => {
    const target = new URL(route.request().url());
    if (target.origin !== origin) { unexpected.push({ url: target.href, method: route.request().method() }); await route.abort(); return; }
    if (target.pathname.startsWith('/v1/')) {
      unexpected.push({ url: target.href, method: route.request().method() });
      await route.fulfill({ status: 501, json: { message: 'Unknown private Motion fixture API' } }); return;
    }
    await route.continue();
  });
  context.on('page', child => child.on('pageerror', error => errors.push(error.message)));
  page = await context.newPage(); page.setDefaultTimeout(15000);
  const shot = name => page.screenshot({ path: path.join(artifacts, `${name}.png`), animations: 'disabled', fullPage: true });
  await page.goto(`${origin}/design/?manifest=${PROTOTYPE_QA_MANIFEST}&audit=1#page=qa-page`);
  await checkMotionTimelineReactQa({ page, fixture, checks, shot, emitArtifact: artifact });
  assert.deepEqual(await page.evaluate(() => window.__prototypeInteractionQaSocketAttempts), [], 'No socket provider attempts');
  assert.deepEqual(errors, [], 'No native/browser errors');
  assert.deepEqual(missing, [], 'No missing app resources');
  assert.deepEqual(unexpected, [], 'No unrecognized/external provider requests');
} catch (error) {
  failure = String(error?.stack || error); process.exitCode = 1; console.error(failure);
  if (page) {
    // A wedged renderer may never answer evaluate/screenshot, even after the
    // action timeout. Node-side deadlines let owned cleanup start regardless.
    const probe = async (name, read) => {
      const startedAt = new Date().toISOString(); let timer;
      try {
        const result = await Promise.race([
          Promise.resolve().then(read).then(value => ({ status: 'ok', value }), error => ({ status: 'error', error: String(error?.stack || error) })),
          new Promise(resolve => { timer = setTimeout(() => resolve({ status: 'timeout', timeoutMs: 5000 }), 5000); }),
        ]);
        failureDiagnostics.push({ name, startedAt, finishedAt: new Date().toISOString(), status: result.status,
          ...(result.status === 'error' ? { error: result.error } : {}), ...(result.status === 'timeout' ? { timeoutMs: result.timeoutMs } : {}) });
        await artifact('failure-diagnostics.json', JSON.stringify(failureDiagnostics, null, 2));
        return result;
      } finally { clearTimeout(timer); }
    };
    const dom = await probe('dom', () => page.evaluate(() => ({ url: location.href, focus: document.activeElement?.outerHTML,
      bootError: document.getElementById('viewer-loading-error')?.textContent, bodyClass: document.body.className,
      sockets: window.__prototypeInteractionQaSocketAttempts, motionEvents: window.__motionQaEvents })));
    await artifact('failure-ui.json', JSON.stringify(dom.status === 'ok' ? dom.value : dom, null, 2));
    const nativeState = await probe('native-state', () => page.evaluate(() => window.FigmaViewerRuntime?.getStateSnapshot() || null));
    await artifact('failure-state.json', JSON.stringify(nativeState.status === 'ok' ? nativeState.value : nativeState, null, 2));
    await probe('screenshot', () => page.screenshot({ path: path.join(artifacts, 'failure.png'), animations: 'disabled', fullPage: true, timeout: 5000 }).then(() => true));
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
  if (cleanup !== 'closed') { failure ||= 'Owned Motion QA cleanup did not finish'; process.exitCode = 1; }
  await artifact('requests.json', JSON.stringify(requests, null, 2));
  await artifact('result.json', JSON.stringify({ success: !failure, checks, errors, missing, unexpected, manifestFallbackProbes,
    webRoot: { mode: root ? 'artifact' : 'source', path: path.resolve(repo, root || '.') },
    failure, failureDiagnostics, cleanup, cleanupDetails, artifacts }, null, 2) + '\n');
  console.log(JSON.stringify({ checks: checks.length, errors, missing, unexpected, failure, cleanup, artifacts }));
}
