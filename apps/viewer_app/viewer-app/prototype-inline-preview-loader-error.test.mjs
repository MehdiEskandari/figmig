import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import * as loaderErrorModule from './prototype-inline-preview-loader-error.js';
import { createPrototypeInlinePreviewLoaderErrorReporter, prototypeInlinePreviewLoaderErrorStartup } from './prototype-inline-preview-loader-error.js';
import { readPrototypeInlinePreviewChildMessage } from './prototype-inline-preview-protocol.js';
import { createPrototypeFlowPreviewBootstrapController } from './prototype-flow-preview-load.js';

const loaderSource = readFileSync(new URL('../viewer-loader.js', import.meta.url), 'utf8');
const href = 'http://127.0.0.1:49123/design/?manifest=%2Fjobs%2Fqa%2Fmanifest.json&prototype-flow-session=qa-frame&prototype-flow-session-mode=preview&prototype-flow-preview-nonce=load_1';
const secondHref = href.replace('load_1', 'load_2');
const declarations = ['manifestLoadRequestCurrent', 'retireManifestLoadRequest',
  'createManifestPreviewLoaderErrorReporter', 'createBlankDocument', 'loadManifestPayload', 'failViewerLoading', 'loadManifest']
  .map(name => viewerFunctionSource(loaderSource, name));

function installedPagehideCall() {
  const pending = [parseAst(loaderSource)], matches = [];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression'
      && node.callee.object?.name === 'window' && node.callee.property?.name === 'addEventListener'
      && node.arguments[0]?.value === 'pagehide' && node.arguments[1]?.name === 'retireManifestLoadRequest') matches.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value);
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  assert.equal(matches.length, 1, 'exact installed request-retirement listener');
  return loaderSource.slice(matches[0].start, matches[0].end);
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const drain = async () => { for (let index = 0; index < 12; index += 1) await Promise.resolve(); };

function childScope(url = href) {
  const sent = [], listeners = new Map();
  const classNames = new Set(['viewer-ready', 'viewer-content-ready']);
  const documentRef = { body: { classList: {
    add(...names) { names.forEach(name => classNames.add(name)); },
    remove(...names) { names.forEach(name => classNames.delete(name)); },
    contains(name) { return classNames.has(name); },
  } } };
  const parentWindow = { postMessage(message, targetOrigin) { sent.push({ message, targetOrigin, receiver: this }); } };
  const windowRef = { document: documentRef, parent: parentWindow,
    location: { href: url, origin: new URL(url).origin },
    addEventListener(type, listener) {
      const entries = listeners.get(type) || []; entries.push(listener); listeners.set(type, entries);
    },
    removeEventListener(type, listener) {
      listeners.set(type, (listeners.get(type) || []).filter(entry => entry !== listener));
    },
  };
  documentRef.defaultView = windowRef;
  return { windowRef, documentRef, parentWindow, sent, listeners, classNames,
    dispatch(type) { for (const listener of [...(listeners.get(type) || [])]) listener({ type }); },
    navigate(next) { windowRef.location = { href: next, origin: new URL(next).origin }; },
  };
}

function reporterScope() {
  const scope = childScope(); let current = true;
  const reporter = createPrototypeInlinePreviewLoaderErrorReporter({ ...scope, href,
    isCurrent: () => current });
  assert.ok(reporter);
  return { ...scope, reporter, stale() { current = false; } };
}

/** Execute actual AST-delimited loader declarations and installed pagehide listener.
 * DOM, module transport, manifest transport and native bootstrap are explicit injected
 * service boundaries. Response503, catch/handoff code and protocol parser are real.
 * A stubbed bootstrap completion here is not a navigation/paint acknowledgement. */
function loaderHarness(options = {}) {
  const scope = childScope(options.href || href);
  if (options.topLevel) scope.windowRef.parent = scope.windowRef;
  if (options.browserTransport) scope.windowRef.FigmaBrowserManifestTransport = options.browserTransport;
  const calls = { fetch: [], modules: 0, statuses: [], busy: [], show: [], audit: [], progress: [],
    readJson: 0, normalize: 0, bootstrap: [], finish: 0, warnings: [] };
  const loadingSkeleton = { hidden: true, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } };
  const loadingLabel = { textContent: '' }, loadingError = { textContent: '' };
  const payload = { sourceFile: 'Sentinel.fig', fontFaceCss: '', sentinel: { unknown: ['retained'] } };
  const fontStyle = { textContent: '' }, shell = { hidden: false };
  const viewerApp = { async bootstrapViewer(value, context) {
    calls.bootstrap.push({ value, context });
    return options.bootstrap?.(value, context, scope);
  } };
  const environment = {
    window: scope.windowRef, document: scope.documentRef, manifestParam: options.manifestParam ?? '/jobs/qa/manifest.json',
    localEditor: options.localEditor === true, params: new URLSearchParams(options.search || ''),
    converterBase: 'http://127.0.0.1:49123', viewerSurface: 'editor', IS_PRODUCTION_BUILD: false,
    loadingSkeleton, loadingLabel, loadingError, shell,
    fetch: async url => { calls.fetch.push(url); return options.fetch?.(url, calls.fetch.length) ?? new Response('', { status: 503 }); },
    loadModule: () => { calls.modules += 1; return options.loadModule?.(calls.modules) ?? Promise.resolve(loaderErrorModule); },
    setStatus: (message, error) => calls.statuses.push({ message, error }),
    setBusy: value => calls.busy.push(value), showViewerLoading: message => calls.show.push(message),
    setViewerLoadingProgress: value => calls.progress.push(value), markViewerLoadingAudit: value => calls.audit.push(value),
    runtimeFontStyle: () => fontStyle,
    waitForViewerBootstrap: async () => options.waitForBootstrap ? options.waitForBootstrap(viewerApp) : viewerApp,
    waitForAnimationFrame: async () => options.waitForAnimationFrame?.(),
    finishViewerLoading: async () => { calls.finish += 1; return options.finish?.(); },
    showManifestIntegrityWarning: value => calls.warnings.push(value),
    readJson: async response => { calls.readJson += 1; return options.readJson ? options.readJson(response) : response.json(); },
    normalizeManifestPayload: value => { calls.normalize += 1; return value; },
  };
  const functions = Function(...Object.keys(environment), `let manifestLoadRequest = null;
    ${declarations.join('\n')}
    const actualCreateReporter = createManifestPreviewLoaderErrorReporter;
    createManifestPreviewLoaderErrorReporter = request => actualCreateReporter(request, loadModule);
    ${installedPagehideCall()};
    return {loadManifest, request:()=>manifestLoadRequest, retireManifestLoadRequest};`)(...Object.values(environment));
  return { ...scope, ...functions, calls, payload, fontStyle, shell, loadingSkeleton, loadingLabel, loadingError,
    successResponse() { return new Response(JSON.stringify(payload), { status: 200 }); },
  };
}

test('declared negative startup is detached, scalar and frozen', () => {
  const startup = prototypeInlinePreviewLoaderErrorStartup(href);
  assert.deepEqual(startup, { href, origin: 'http://127.0.0.1:49123', nodeId: 'qa-frame', nonce: 'load_1' });
  assert.equal(Object.isFrozen(startup), true);
});

const invalidUrls = [
  ['legacy nonce-less', href.replace('&prototype-flow-preview-nonce=load_1', '')],
  ['empty nonce', href.replace('nonce=load_1', 'nonce=')],
  ['duplicate nonce', `${href}&prototype-flow-preview-nonce=load_2`],
  ['duplicate same nonce', `${href}&prototype-flow-preview-nonce=load_1`],
  ['invalid nonce', href.replace('nonce=load_1', 'nonce=bad%20nonce')],
  ['oversize nonce', href.replace('nonce=load_1', `nonce=${'a'.repeat(129)}`)],
  ['present mode', href.replace('mode=preview', 'mode=present')],
  ['unknown mode', href.replace('mode=preview', 'mode=unknown')],
  ['missing mode', href.replace('&prototype-flow-session-mode=preview', '')],
  ['duplicate mode', `${href}&prototype-flow-session-mode=preview`],
  ['empty node', href.replace('session=qa-frame', 'session=')],
  ['blank node', href.replace('session=qa-frame', 'session=%20%20')],
  ['missing node', href.replace('&prototype-flow-session=qa-frame', '')],
  ['duplicate node', `${href}&prototype-flow-session=qa-frame`],
  ['credentials', href.replace('127.0.0.1', 'name:secret@127.0.0.1')],
  ['file protocol', href.replace('http:', 'file:')],
  ['data protocol', 'data:text/html,preview'],
  ['relative URL', '/design/?prototype-flow-session=qa-frame'],
];
for (const [label, value] of invalidUrls) test(`negative startup denies ${label} without nonce compatibility downgrade`, () => {
  assert.equal(prototypeInlinePreviewLoaderErrorStartup(value), null);
});

test('one observed error uses exact parent receiver/origin and actual shared protocol grammar', () => {
  const h = reporterScope();
  assert.equal(h.reporter.report('manifest 503'), true);
  assert.equal(h.reporter.report('second error'), false);
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].receiver, h.parentWindow);
  assert.equal(h.sent[0].targetOrigin, h.windowRef.location.origin);
  assert.equal(Object.isFrozen(h.sent[0].message), true);
  const event = { data: h.sent[0].message, source: h.windowRef, origin: h.sent[0].targetOrigin };
  const source = { window: h.windowRef, origin: h.windowRef.location.origin, nodeId: 'qa-frame', nonce: 'load_1' };
  assert.deepEqual(readPrototypeInlinePreviewChildMessage(event, source), {
    kind: 'load', status: 'error', nodeId: 'qa-frame', nonce: 'load_1', pageId: '', frameId: '', error: 'manifest 503',
  });
  for (const changed of [{ nonce: 'load_2' }, { nodeId: 'foreign-frame' }, { window: {} }, { origin: 'https://foreign.test' }]) {
    assert.equal(readPrototypeInlinePreviewChildMessage(event, { ...source, ...changed }), null);
  }
});

const currencyChanges = [
  ['request', h => h.stale()],
  ['Document', h => { h.windowRef.document = { defaultView: h.windowRef }; }],
  ['defaultView', h => { h.documentRef.defaultView = {}; }],
  ['parent', h => { h.windowRef.parent = { postMessage() {} }; }],
  ['same-node retry', h => h.navigate(secondHref)],
  ['origin', h => { h.windowRef.location.origin = 'https://foreign.test'; }],
  ['postMessage owner', h => { h.parentWindow.postMessage = () => assert.fail('foreign sender'); }],
  ['retirement', h => h.reporter.retire()],
  ['native handoff', h => h.reporter.handoff()],
];
for (const [label, change] of currencyChanges) test(`negative report denies retired ${label} before dispatch`, () => {
  const h = reporterScope(); change(h);
  assert.equal(h.reporter.report('manifest 503'), false);
  assert.deepEqual(h.sent, []);
});

test('actual top-level Window has no authenticated parent error owner', () => {
  const h = childScope(); h.windowRef.parent = h.windowRef;
  assert.equal(createPrototypeInlinePreviewLoaderErrorReporter({ ...h, parentWindow: h.windowRef, href, isCurrent: () => true }), null);
});

test('non-string/empty alleged errors cannot consume or emit a terminal', () => {
  const h = reporterScope();
  for (const invalid of ['', null, undefined, {}, new Error('not a caught string')]) assert.equal(h.reporter.report(invalid), false);
  assert.equal(h.reporter.report('actual caught error'), true);
  assert.equal(h.sent.length, 1);
});

test('physical scope is checked again after reentrant current callback', () => {
  const h = childScope(); let checks = 0, changeAt = Infinity;
  const reporter = createPrototypeInlinePreviewLoaderErrorReporter({ ...h, href,
    isCurrent: () => { checks += 1; if (checks === changeAt) h.navigate(secondHref); return true; } });
  assert.ok(reporter);
  changeAt = checks + 2;
  assert.equal(reporter.report('manifest 503'), false);
  assert.deepEqual(h.sent, []);
});

test('throwing current owner fails closed', () => {
  const h = childScope();
  assert.equal(createPrototypeInlinePreviewLoaderErrorReporter({ ...h, href, isCurrent() { throw new Error('retired owner'); } }), null);
});

test('reentrant current callback cannot replace the captured postMessage owner before dispatch', () => {
  const h = childScope(); let checks = 0, changeAt = Infinity;
  const reporter = createPrototypeInlinePreviewLoaderErrorReporter({ ...h, href,
    isCurrent: () => { checks += 1; if (checks === changeAt) h.parentWindow.postMessage = () => assert.fail('foreign sender'); return true; } });
  assert.ok(reporter);
  changeAt = checks + 4;
  assert.equal(reporter.report('manifest 503'), false);
  assert.deepEqual(h.sent, []);
});

test('terminal is consumed before synchronous postMessage reentry', () => {
  const h = childScope(); let reporter, reentered;
  h.parentWindow.postMessage = function(message, targetOrigin) {
    h.sent.push({ message, targetOrigin }); reentered = reporter.report('reentrant error');
  };
  reporter = createPrototypeInlinePreviewLoaderErrorReporter({ ...h, href, isCurrent: () => true });
  assert.equal(reporter.report('manifest 503'), true);
  assert.equal(reentered, false);
  assert.equal(h.sent.length, 1);
});

test('dispatch throwing or retiring does not renew the consumed terminal', () => {
  for (const throws of [false, true]) {
    const h = childScope(); let reporter;
    h.parentWindow.postMessage = () => { reporter.retire(); if (throws) throw new Error('window retired'); };
    reporter = createPrototypeInlinePreviewLoaderErrorReporter({ ...h, href, isCurrent: () => true });
    assert.equal(reporter.report('manifest 503'), false);
    assert.equal(reporter.report('retry'), false);
  }
});

test('actual loader Response503 is caught before bootstrap and emitted once with child DOM error', async () => {
  const h = loaderHarness(); await h.loadManifest();
  assert.equal(h.calls.fetch.length, 1); assert.equal(h.calls.readJson, 0); assert.equal(h.calls.normalize, 0);
  assert.equal(h.calls.bootstrap.length, 0); assert.equal(h.calls.finish, 0);
  assert.equal(h.sent.length, 1); assert.equal(h.sent[0].message.error, 'manifest 503');
  assert.equal(h.sent[0].message.nonce, 'load_1'); assert.equal(h.sent[0].targetOrigin, h.windowRef.location.origin);
  assert.equal(h.loadingError.textContent, 'manifest 503'); assert.equal(h.loadingLabel.textContent, 'manifest 503');
  assert.equal(h.loadingSkeleton.hidden, false); assert.equal(h.loadingSkeleton.attributes['aria-hidden'], 'false');
  assert.equal(h.classNames.has('viewer-loading-error'), true); assert.equal(h.classNames.has('viewer-ready'), false);
  assert.deepEqual(h.calls.busy, [true, false]); assert.equal(h.request(), null);
});

test('actual browser manifest transport failure preserves original caught error', async () => {
  const h = loaderHarness({ browserTransport: { async load(fetch, url) {
    assert.equal(typeof fetch, 'function'); assert.match(url, /manifest\.json$/);
    throw new Error('manifest shard 503');
  } } });
  await h.loadManifest();
  assert.deepEqual(h.calls.fetch, []); assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].message.error, 'manifest shard 503'); assert.equal(h.request(), null);
});

test('actual malformed JSON failure is still pre-bootstrap negative transport observation', async () => {
  const h = loaderHarness({ fetch: () => new Response('{', { status: 200 }) }); await h.loadManifest();
  assert.equal(h.calls.readJson, 1); assert.equal(h.calls.normalize, 0); assert.equal(h.calls.bootstrap.length, 0);
  assert.equal(h.sent.length, 1); assert.equal(h.sent[0].message.error, h.loadingError.textContent);
});

test('actual pre-bootstrap readiness rejection reports only its caught failure', async () => {
  const h = loaderHarness({ fetch: () => new Response('{}', { status: 200 }),
    waitForBootstrap() { throw new Error('Viewer bootstrap failed to initialize'); } });
  await h.loadManifest(); assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].message.error, 'Viewer bootstrap failed to initialize'); assert.equal(h.calls.bootstrap.length, 0);
});

const loadableInvalidUrls = invalidUrls.filter(([, value]) => {
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
});
for (const [label, value] of loadableInvalidUrls) test(`actual loader ${label} updates error DOM without authenticated report`, async () => {
  const h = loaderHarness({ href: value });
  await h.loadManifest(); assert.deepEqual(h.sent, []); assert.equal(h.loadingError.textContent, 'manifest 503');
  assert.equal(h.calls.bootstrap.length, 0); assert.equal(h.request(), null);
});

test('ordinary top-level manifest failure does not load the Preview helper', async () => {
  const h = loaderHarness({ topLevel: true }); await h.loadManifest();
  assert.equal(h.calls.modules, 0); assert.deepEqual(h.sent, []); assert.equal(h.loadingError.textContent, 'manifest 503');
});

test('ordinary editor route does not load the Preview helper', async () => {
  const h = loaderHarness({ href: 'http://127.0.0.1:49123/design/?manifest=/jobs/qa/manifest.json' }); await h.loadManifest();
  assert.equal(h.calls.modules, 0); assert.deepEqual(h.sent, []); assert.equal(h.loadingError.textContent, 'manifest 503');
});

test('missing manifest cannot manufacture a failure or parent observation', async () => {
  const h = loaderHarness({ manifestParam: '' }); await h.loadManifest();
  assert.deepEqual(h.sent, []); assert.equal(h.calls.modules, 0); assert.deepEqual(h.calls.fetch, []);
  assert.equal(h.request(), null); assert.deepEqual(h.calls.busy, [false]);
});

test('helper import rejection preserves original503 and releases current request', async () => {
  const h = loaderHarness({ loadModule: () => Promise.reject(new Error('helper transport unavailable')) });
  await h.loadManifest(); assert.equal(h.loadingError.textContent, 'manifest 503'); assert.deepEqual(h.sent, []);
  assert.equal(h.request(), null); assert.deepEqual(h.calls.busy, [true, false]);
});

test('installed pagehide retires a pending503 before it can update old child DOM or report', async () => {
  const response = deferred(); const h = loaderHarness({ fetch: () => response.promise });
  const run = h.loadManifest(); const request = h.request(); assert.ok(request);
  assert.equal(h.listeners.get('pagehide').length, 1); h.dispatch('pagehide');
  assert.equal(request.active, false); assert.equal(h.request(), null);
  response.resolve(new Response('', { status: 503 })); await run;
  assert.deepEqual(h.sent, []); assert.equal(h.loadingError.textContent, '');
  assert.deepEqual(h.calls.busy, [true]);
});

test('pending helper after caught503 cannot report when pagehide retires actual request', async () => {
  const module = deferred(); const h = loaderHarness({ loadModule: () => module.promise });
  const run = h.loadManifest(); await drain(); assert.equal(h.loadingError.textContent, 'manifest 503');
  h.dispatch('pagehide'); module.resolve(loaderErrorModule); await run;
  assert.deepEqual(h.sent, []); assert.equal(h.request(), null);
});

test('same-node retry replaces request and denies old late helper; only newnonce error is emitted', async () => {
  const module = deferred(); const h = loaderHarness({ loadModule: index => index === 1 ? module.promise : Promise.resolve(loaderErrorModule) });
  const oldRun = h.loadManifest(); const oldRequest = h.request(); await drain();
  h.navigate(secondHref); const newRun = h.loadManifest(); await newRun;
  assert.equal(oldRequest.active, false); assert.equal(h.sent.length, 1); assert.equal(h.sent[0].message.nonce, 'load_2');
  module.resolve(loaderErrorModule); await oldRun;
  assert.equal(h.sent.length, 1); assert.equal(h.request(), null); assert.deepEqual(h.calls.busy, [true, true, false]);
});

test('same-node retry denies old late transport503 without clearing newer busy ownership', async () => {
  const first = deferred(), second = deferred();
  const h = loaderHarness({ fetch: (_url, index) => index === 1 ? first.promise : second.promise });
  const oldRun = h.loadManifest(); const oldRequest = h.request(); h.navigate(secondHref);
  const newRun = h.loadManifest(); const newRequest = h.request();
  first.resolve(new Response('', { status: 503 })); await oldRun;
  assert.equal(oldRequest.active, false); assert.equal(h.request(), newRequest); assert.deepEqual(h.calls.busy, [true, true]);
  assert.deepEqual(h.sent, []); assert.equal(h.loadingError.textContent, '');
  second.resolve(new Response('', { status: 503 })); await newRun;
  assert.equal(h.sent.length, 1); assert.equal(h.sent[0].message.nonce, 'load_2'); assert.equal(h.request(), null);
});

test('changed physical Document during fetch denies old completion without sameproxy adoption', async () => {
  const response = deferred(); const h = loaderHarness({ fetch: () => response.promise });
  const run = h.loadManifest(); h.windowRef.document = { defaultView: h.windowRef };
  response.resolve(new Response('', { status: 503 })); await run;
  assert.deepEqual(h.sent, []); assert.equal(h.loadingError.textContent, ''); assert.equal(h.request(), null);
});

test('native bootstrap handoff suppresses a second loader error after real native error emission', async () => {
  const h = loaderHarness({ fetch: () => new Response('{}', { status: 200 }),
    async bootstrap(_payload, _context, scope) {
      const controller = createPrototypeFlowPreviewBootstrapController({
        windowLike: scope.windowRef, documentLike: scope.documentRef,
        startPlayback: async () => false, waitForPaint: async () => assert.fail('failed start cannot paint'),
      });
      assert.equal(controller.arm({ nodeId: 'qa-frame', mode: 'preview', nonce: 'load_1' }), true);
      assert.equal(await controller.run(), false); controller.dispose();
      throw new Error('bootstrap terminal caught by loader');
    } });
  await h.loadManifest();
  assert.equal(h.calls.bootstrap.length, 1); assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].message.error, 'Prototype starting frame is unavailable.');
  assert.equal(h.loadingError.textContent, 'bootstrap terminal caught by loader'); assert.equal(h.request(), null);
});

test('late helper resolution after native handoff never creates a second reporter', async () => {
  const module = deferred(), bootstrap = deferred();
  const h = loaderHarness({ fetch: () => new Response('{}', { status: 200 }), loadModule: () => module.promise,
    bootstrap: () => bootstrap.promise });
  const run = h.loadManifest(); await drain();
  assert.equal(h.request()?.phase, 'native'); module.resolve(loaderErrorModule); await drain();
  assert.equal(h.request()?.reporter, null); bootstrap.reject(new Error('native bootstrap rejection')); await run;
  assert.deepEqual(h.sent, []); assert.equal(h.loadingError.textContent, 'native bootstrap rejection'); assert.equal(h.request(), null);
});

test('successful load hands off without fabricating a helper ready/paint acknowledgement', async () => {
  let h; h = loaderHarness({ fetch: () => h.successResponse() }); await h.loadManifest();
  assert.equal(h.calls.bootstrap.length, 1); assert.deepEqual(h.calls.bootstrap[0].value, h.payload);
  assert.equal(h.calls.finish, 1); assert.equal(h.shell.hidden, true); assert.deepEqual(h.sent, []);
  assert.equal(h.request(), null); assert.deepEqual(h.calls.busy, [true, false]);
});

test('initial URL change before native handoff retires old loading authority', async () => {
  let h; h = loaderHarness({ fetch: () => new Response('{}', { status: 200 }),
    waitForBootstrap(viewerApp) { h.navigate(secondHref); return viewerApp; } });
  await h.loadManifest();
  assert.equal(h.calls.bootstrap.length, 0); assert.equal(h.calls.finish, 0); assert.deepEqual(h.sent, []);
  assert.equal(h.loadingError.textContent, ''); assert.equal(h.request(), null);
});

test('native bootstrap URL updates preserve ordinary loader finish without renewing old reporter', async () => {
  let h; h = loaderHarness({ fetch: () => h.successResponse(),
    bootstrap(_payload, _context, scope) { scope.navigate(`${href}#page=qa-page&selection=qa-frame`); } });
  await h.loadManifest();
  assert.equal(h.calls.bootstrap.length, 1); assert.equal(h.calls.finish, 1); assert.equal(h.shell.hidden, true);
  assert.deepEqual(h.sent, []); assert.equal(h.request(), null); assert.deepEqual(h.calls.busy, [true, false]);
});

test('pagehide during native bootstrap denies later child UI error/report', async () => {
  const bootstrap = deferred(); const h = loaderHarness({ fetch: () => new Response('{}', { status: 200 }), bootstrap: () => bootstrap.promise });
  const run = h.loadManifest(); await drain(); assert.equal(h.request()?.phase, 'native');
  h.dispatch('pagehide'); bootstrap.reject(new Error('old native terminal')); await run;
  assert.deepEqual(h.sent, []); assert.equal(h.loadingError.textContent, ''); assert.equal(h.request(), null);
});

test('literal helper import is bundled by actual existing production transform policy', () => {
  const source = viewerFunctionSource(loaderSource, 'createManifestPreviewLoaderErrorReporter');
  const ast = parseAst(source); const pending = [ast], imports = [];
  while (pending.length) {
    const node = pending.pop(); if (!node || typeof node !== 'object') continue;
    if (node.type === 'ImportExpression') imports.push(node.source.value);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value); else if (value && typeof value === 'object') pending.push(value);
    }
  }
  assert.deepEqual(imports, ['./viewer-app/prototype-inline-preview-loader-error.js']);
  const build = readFileSync(new URL('../../../scripts/production/build-web.mjs', import.meta.url), 'utf8');
  const transform = viewerFunctionSource(build, 'transformJavaScript');
  assert.match(transform, /bundle:\s*true/); assert.match(transform, /format:\s*isModule\s*\?\s*'esm'\s*:\s*'iife'/);
  assert.match(build, /'viewer-loader\.js'/);
});

test('the local draft boots with a page and no transport or account request', async () => {
  const h = loaderHarness({ localEditor: true, manifestParam: '', search: '?draft=local' });
  await h.loadManifest();
  assert.equal(h.calls.fetch.length, 0);
  assert.equal(h.calls.bootstrap.length, 1);
  assert.equal(h.calls.bootstrap[0].context.manifestUrl, null);
  assert.deepEqual(h.calls.bootstrap[0].value.nodes, []);
  assert.equal(h.calls.bootstrap[0].value.pages[0].id, 'page-1');
});

test('the standalone loader rejects remote design URLs before fetching', async () => {
  const h = loaderHarness({ localEditor: true, manifestParam: 'https://example.org/jobs/123456789abc/manifest.json' });
  await h.loadManifest();
  assert.equal(h.calls.fetch.length, 0);
  assert.equal(h.calls.bootstrap.length, 0);
  assert.match(h.loadingError.textContent, /Open a local file/);
});
