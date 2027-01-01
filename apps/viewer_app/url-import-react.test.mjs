import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createUrlImportController } from './viewer-app/url-import-controller.js';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/url-import/store'; export * from './src/features/url-import/api';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createUrlImportStore, requestUrlImport, validImportSource, importViewerDestination } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const origin = 'http://127.0.0.1:8123', jobId = '1234567890abcdef1234567890abcdef';
const destination = `/design/?manifest=${encodeURIComponent(`/jobs/${jobId}/manifest.json`)}`;
const payload = { viewerUrl: `${origin}${destination}`, jobId };
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function harness(request) {
  const requests = [], calls = []; let context = 'self:doc';
  const store = createUrlImportStore((url, signal) => { requests.push({ url, signal }); return request ? request(url, signal) : Promise.resolve(payload); });
  const engine = { origin, contextKey: () => context, closeOtherSurfaces: () => calls.push('close-other'), navigate: url => calls.push(['navigate', url]) };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), engine, requests, calls, context: value => { context = value; } };
}
test('source validation matches real http(s) URLs and rejects incomplete or executable input', () => {
  for (const value of ['', 'https://', 'javascript:alert(1)', 'file:///tmp/a', '//example.com', 'https://example.com\\@other.com', 'http://example.com\n/x']) assert.equal(validImportSource(value), null, value);
  assert.equal(validImportSource(' HTTPS://example.com/path?q=a#section '), 'HTTPS://example.com/path?q=a#section');
});
test('only converter-owned same-origin generated-job design destinations are accepted', () => {
  assert.equal(importViewerDestination(payload, origin), destination);
  assert.equal(importViewerDestination({ viewerUrl: destination }, origin), destination);
  assert.equal(importViewerDestination({ viewerUrl: '/design/?manifest=%2Fjobs%2F012345abcdef%2Fmanifest.json' }, origin), '/design/?manifest=%2Fjobs%2F012345abcdef%2Fmanifest.json');
  const invalid = [null, {}, { viewerUrl: 'javascript:alert(1)' }, { viewerUrl: `https://external.test${destination}` }, { viewerUrl: `${origin}/files/` }, { viewerUrl: `${origin}${destination}#x` }, { viewerUrl: `${origin}${destination}&return=https://external.test` }, { viewerUrl: '/design/?manifest=/jobs/../secret/manifest.json' }, { viewerUrl: '/design/?manifest=https://external.test/x.json' }, { viewerUrl: '/design/?manifest=/jobs/abc/manifest.json' }, { viewerUrl: `${destination}&manifest=/jobs/012345abcdef/manifest.json` }, { viewerUrl: ` ${destination}` }, { ...payload, jobId: 'ffffffffffff' }, { viewerUrl: `http://user:pass@127.0.0.1:8123${destination}` }];
  for (const value of invalid) assert.throws(() => importViewerDestination(value, origin), /invalid viewer address/);
});
test('gateway sends the real endpoint, JSON payload and cancellation signal', async () => {
  const controller = new AbortController(); let received;
  assert.deepEqual(await requestUrlImport('https://example.test/page', controller.signal, async (...args) => { received = args; return { ok: true, json: async () => payload }; }), payload);
  assert.equal(received[0], '/api/import-url'); assert.equal(received[1].method, 'POST'); assert.deepEqual(JSON.parse(received[1].body), { url: 'https://example.test/page' }); assert.equal(received[1].signal, controller.signal); assert.equal(received[1].headers['Content-Type'], 'application/json');
});
test('gateway handles error messages and aborted JSON parsing without treating it as a successful import', async () => {
  await assert.rejects(requestUrlImport('https://example.test', new AbortController().signal, async () => ({ ok: false, json: async () => ({ error: '<img src=x> unavailable' }) })), /<img src=x> unavailable/);
  await assert.rejects(requestUrlImport('https://example.test', new AbortController().signal, async () => ({ ok: false, json: async () => { throw new Error('not JSON'); } })), /Import failed/);
  const body = deferred(), controller = new AbortController();
  const pending = requestUrlImport('https://example.test', controller.signal, async () => ({ ok: true, json: () => body.promise }));
  await Promise.resolve(); controller.abort(); body.resolve(payload); await assert.rejects(pending, { name: 'AbortError' });
});
test('unconnected or closed form cannot send a request', async () => {
  let requests = 0; const store = createUrlImportStore(async () => { requests++; return payload; });
  store.getState().openModal(); await store.getState().submit(); assert.equal(store.getState().open, false); assert.equal(requests, 0);
  const h = harness(); h.state().setUrl('https://example.test'); await h.state().submit(); assert.equal(h.requests.length, 0); assert.equal(h.state().url, '');
});
test('opening preserves draft and focus target, clears old error and closes other surfaces', async () => {
  const h = harness(), target = { id: 'focus-owner' }; h.state().openModal(target);
  assert.equal(h.state().url, 'https://soft98.ir/'); assert.equal(h.state().returnFocus(), target); assert.deepEqual(h.calls, ['close-other']);
  h.state().setUrl('broken'); await h.state().submit(); assert.equal(h.state().tone, 'error'); assert.equal(h.state().focus.target, 'input'); assert.equal(h.requests.length, 0);
  h.state().setUrl('https://example.test'); assert.equal(h.state().status, ''); h.state().close({ focusTrigger: true });
  assert.equal(h.state().focus.target, 'return'); h.state().openModal(); assert.equal(h.state().url, 'https://example.test');
});
test('pending submit is single-flight, locks edits, and successful response uses validated navigation', async () => {
  const response = deferred(), h = harness(() => response.promise); h.state().openModal(); h.state().setUrl(' https://example.test/path ');
  const pending = h.state().submit(); await h.state().submit(); h.state().setUrl('https://different.test');
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].url, 'https://example.test/path'); assert.equal(h.state().url, ' https://example.test/path '); assert.equal(h.state().submitting, true);
  response.resolve(payload); await pending;
  assert.equal(h.state().tone, 'success'); assert.equal(h.state().submitting, true); assert.deepEqual(h.calls.at(-1), ['navigate', destination]);
});
test('failed import exposes an editable retry without overwriting the draft', async () => {
  let fails = true; const h = harness(async () => { if (fails) throw new Error('Service unavailable'); return payload; });
  h.state().openModal(); h.state().setUrl('https://example.test'); await h.state().submit();
  assert.equal(h.state().tone, 'error'); assert.equal(h.state().status, 'Service unavailable'); assert.equal(h.state().submitting, false);
  fails = false; await h.state().submit(); assert.equal(h.requests.length, 2); assert.deepEqual(h.calls.at(-1), ['navigate', destination]);
});
test('unsafe or malformed successful responses remain in the form and permit retry', async () => {
  const h = harness(async () => ({ viewerUrl: 'https://external.test/' })); h.state().openModal(); await h.state().submit();
  assert.equal(h.state().open, true); assert.equal(h.state().submitting, false); assert.equal(h.state().tone, 'error'); assert.match(h.state().status, /invalid viewer address/); assert.deepEqual(h.calls, ['close-other']);
});
test('cancel aborts its signal and a non-cancellable late success cannot navigate or repopulate status', async () => {
  const response = deferred(), h = harness(() => response.promise); h.state().openModal(); const pending = h.state().submit();
  h.state().close({ focusTrigger: true }); assert.equal(h.requests[0].signal.aborted, true);
  response.resolve(payload); await pending; assert.equal(h.state().open, false); assert.equal(h.state().status, ''); assert.equal(h.state().submitting, false); assert.deepEqual(h.calls, ['close-other']);
});
test('closing and reopening fences late errors without clearing the newer pending request', async () => {
  const old = deferred(), next = deferred(); let count = 0; const h = harness(() => (++count === 1 ? old.promise : next.promise));
  h.state().openModal(); const first = h.state().submit(); h.state().close(); h.state().openModal(); h.state().setUrl('https://new.test'); const second = h.state().submit();
  old.reject(new Error('Old request failed')); await first; assert.equal(h.state().status, 'Importing page…'); assert.equal(h.state().submitting, true); assert.equal(h.requests[1].signal.aborted, false);
  next.resolve(payload); await second; assert.deepEqual(h.calls.at(-1), ['navigate', destination]);
});
test('replacement engine and actor/document changes abort old context requests and suppress navigation', async () => {
  for (const mode of ['connect', 'publish', 'result']) {
    const response = deferred(), h = harness(() => response.promise); h.state().openModal(); const pending = h.state().submit();
    if (mode === 'connect') h.state().connect({ ...h.engine, contextKey: () => 'other:doc' });
    else { h.context('other:doc'); if (mode === 'publish') h.state().publish(); }
    response.resolve(payload); await pending;
    assert.equal(h.requests[0].signal.aborted, true, mode); assert.equal(h.state().open, false, mode); assert.equal(h.state().url, '', mode); assert.deepEqual(h.calls, ['close-other'], mode);
  }
});
test('cancel during the success publication still suppresses navigation', async () => {
  const h = harness(); h.state().openModal();
  h.store.subscribe(state => { if (state.tone === 'success') state.close(); }); await h.state().submit();
  assert.deepEqual(h.calls, ['close-other']); assert.equal(h.state().open, false);
});
test('controller exports explicit commands and reflects current identity without owning form state', () => {
  let engine; const calls = [], viewerContext = { documentId: 'doc-a', me: { id: 'self' } };
  const controller = createUrlImportController({ viewerContext, closeOtherSurfaces: () => calls.push('close-other'), windowRef: { location: { origin, assign: path => calls.push(['navigate', path]) } },
    editorUi: { connectUrlImport: next => { engine = next; }, openUrlImport: () => calls.push('open'), closeUrlImport: options => calls.push(['close', options]), publishUrlImport: () => calls.push('publish') } });
  assert.equal(engine.origin, origin); const context = engine.contextKey(); viewerContext.documentId = 'doc-b'; assert.notEqual(engine.contextKey(), context);
  engine.closeOtherSurfaces(); engine.navigate(destination); controller.openUrlImportModal(); controller.closeUrlImportModal({ focusTrigger: true }); controller.renderUrlImportModal();
  assert.deepEqual(calls, ['close-other', ['navigate', destination], 'open', ['close', { focusTrigger: true }], 'publish']);
});
