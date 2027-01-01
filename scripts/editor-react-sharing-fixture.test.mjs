import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createSharingFixture, assertSharingFixture, installSharingFixtureServices, waitForSharingEditorReady, sharingFixturePresentHref,
  SHARING_FIXTURE_NAME, SHARING_FIXTURE_MARKER, SHARING_FIXTURE_SESSION,
  SHARING_FIXTURE_DOCUMENT, SHARING_FIXTURE_WORKSPACE } from './editor-react-sharing-capture.mjs';
import { prototypeFlowPreviewStartup } from '../apps/viewer_app/viewer-app/prototype-flow-preview.js';

test('Sharing portable manifest keeps valid page geometry and standard runner frame IDs', () => {
  const fixture = createSharingFixture();
  assert.equal(fixture.meta.migration_fixture, SHARING_FIXTURE_MARKER);
  assert.equal(fixture.sourceFile, SHARING_FIXTURE_NAME);
  assert.equal(new Set(fixture.nodes.map(node => node.id)).size, 3);
  for (const node of fixture.nodes) {
    assert.ok(fixture.pages.some(page => page.id === node.parentId && page.id === node.pageId));
    assert.equal(node.absoluteTransform.m02, node.x); assert.equal(node.absoluteTransform.m12, node.y);
  }
  assert.deepEqual(fixture.pages[0].topLevelIds, ['frame-a', 'frame-b']);
  assert.equal(fixture.pages[1].id, 'sharing-other-page');
});

test('Sharing prototype fixture uses the real Present URL and native playback startup contract', () => {
  const fixture = createSharingFixture(), byId = new Map(fixture.nodes.map(node => [node.id, node]));
  const href = `http://127.0.0.1:8123/design/?manifest=/sharing-fixture.json&audit=1&doc=${SHARING_FIXTURE_DOCUMENT}`;
  const url = new URL(sharingFixturePresentHref(href, fixture));
  assert.equal(url.pathname, '/proto/'); assert.equal(url.searchParams.get('doc'), SHARING_FIXTURE_DOCUMENT);
  assert.equal(url.searchParams.get('manifest'), '/sharing-fixture.json');
  assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.deepEqual(prototypeFlowPreviewStartup(url.href, id => byId.get(id)), { nodeId: 'frame-a', pageId: 'page-1', mode: 'present' });
  assert.equal(prototypeFlowPreviewStartup(href.replace('/design/', '/proto/') + '&node-id=frame-a', id => byId.get(id)), null);
  assert.throws(() => sharingFixturePresentHref(href, { nodes: [] }), /presentable frame/);
});

test('Sharing entry guard rejects unflagged, real document and foreign URL scopes before fetching', async () => {
  const capture = process.env.FIGMIG_EDITOR_SHARING_CAPTURE, focus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  let calls = 0;
  const page = url => ({ url: () => url, request: { get: async () => { calls++; return { ok: () => true, json: async () => createSharingFixture() }; } } });
  try {
    delete process.env.FIGMIG_EDITOR_SHARING_CAPTURE; delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;
    const valid = 'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1';
    await assert.rejects(assertSharingFixture(page(valid)), /explicitly/);
    process.env.FIGMIG_EDITOR_SHARING_CAPTURE = '1';
    for (const url of [valid.replace('127.0.0.1:8123', 'example.test'), `${valid}&doc=real`, `${valid}&branch-id=x`, `${valid}&version-id=x`,
      valid.replace('/fixture.json', '/jobs/private/manifest.json'), valid.replace('/design/', '/proto/'), valid.replace('audit=1', 'audit=0')]) {
      await assert.rejects(assertSharingFixture(page(url)));
    }
    assert.equal(calls, 0); await assertSharingFixture(page(valid)); assert.equal(calls, 1);
    const bad = page(valid); bad.request.get = async () => ({ ok: () => true, json: async () => ({ sourceFile: SHARING_FIXTURE_NAME, meta: {} }) });
    await assert.rejects(assertSharingFixture(bad));
  } finally {
    if (capture === undefined) delete process.env.FIGMIG_EDITOR_SHARING_CAPTURE; else process.env.FIGMIG_EDITOR_SHARING_CAPTURE = capture;
    if (focus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = focus;
  }
});

function harness({ url = `http://127.0.0.1:8123/design/?manifest=/sharing-fixture.json&audit=1&doc=${SHARING_FIXTURE_DOCUMENT}`, marker = SHARING_FIXTURE_MARKER, role = 'owner' } = {}) {
  const native = [], window = { fetch: async (...args) => { native.push(args); return new Response('{}'); } }, navigator = {};
  const context = vm.createContext({ URL, Response, location: { href: url }, window, navigator, sessionStorage: { getItem: key => key === SHARING_FIXTURE_SESSION ? marker : key === `${SHARING_FIXTURE_SESSION}:role` ? role : null } });
  vm.runInContext(`(${installSharingFixtureServices.toString()})(${JSON.stringify({ marker: SHARING_FIXTURE_MARKER, sessionKey: SHARING_FIXTURE_SESSION,
    documentId: SHARING_FIXTURE_DOCUMENT, workspaceId: SHARING_FIXTURE_WORKSPACE, manifestPath: '/sharing-fixture.json', fixtureName: SHARING_FIXTURE_NAME })})`, context);
  return { window, navigator, native, fixture: window.__editorSharingFixture, fetch: (path, init) => window.fetch(path, init) };
}
const base = `/v1/documents/${SHARING_FIXTURE_DOCUMENT}`;

test('Service installs only for exact private session/document; unknown and cross-origin APIs never reach native fetch', async () => {
  for (const options of [{ marker: null }, { url: 'https://example.test/design/?audit=1' },
    { url: `http://127.0.0.1:8123/design/?manifest=/sharing-fixture.json&audit=1&doc=real` },
    { url: `http://127.0.0.1:8123/design/?manifest=/sharing-fixture.json&audit=1&doc=${SHARING_FIXTURE_DOCUMENT}&branch-id=real` }]) {
    const h = harness(options); assert.equal(h.fixture, undefined); assert.equal(h.navigator.clipboard, undefined);
  }
  const h = harness(); assert.equal(h.window.FIGMA_API_BASE, 'http://127.0.0.1:8123');
  assert.equal((await h.fetch('/v1/documents/real', { method: 'DELETE' })).status, 501);
  assert.equal((await h.fetch('https://example.test/v1/me')).status, 501);
  assert.equal(h.native.length, 0); assert.equal(h.fixture.unexpected.length, 2);
  await h.fetch('/sharing-fixture.json'); assert.equal(h.native.length, 1, 'Ordinary same-origin app assets use the real local server');
  const doc = await (await h.fetch(base)).json(); assert.equal(doc.id, SHARING_FIXTURE_DOCUMENT); assert.equal(doc.your_role, 'owner');
  assert.equal((await h.fetch(`${base}/session`, { method: 'POST' })).status, 503, 'No counterfeit successful realtime session');
});

test('Held transport and errors are deterministic and ignore abort to exercise stale accepted responses', async () => {
  const h = harness(), key = 'POST /v1/users/resolve'; h.fixture.holds.push(key);
  const controller = new AbortController(); const pending = h.fetch('/v1/users/resolve', { method: 'POST', body: JSON.stringify({ email: 'known@example.test' }), signal: controller.signal });
  assert.equal(h.fixture.held.length, 1); controller.abort(); h.fixture.release(key);
  assert.equal((await (await pending).json()).id, 'fixture-invited'); assert.equal(h.fixture.held.length, 0);
  h.fixture.failures[`POST ${base}/share`] = 403;
  assert.equal((await h.fetch(`${base}/share`, { method: 'POST', body: JSON.stringify({ principal_id: 'fixture-new', role: 'editor' }) })).status, 403);
  assert.equal(h.fixture.members.some(row => row.principal_id === 'fixture-new'), false);
  assert.equal((await h.fetch('/v1/users/resolve', { method: 'POST', body: JSON.stringify({ email: 'missing@example.test' }) })).status, 404);
});

test('Exact private job-asset POST satisfies the actual loader contract without minting credentials or admitting unknown auth routes', async () => {
  const h = harness(), source = readFileSync(new URL('../apps/viewer_app/viewer-loader.js', import.meta.url), 'utf8');
  const start = source.indexOf('  async function ensureJobAssetSession()'), end = source.indexOf('  function markDocumentViewed(', start);
  assert.ok(start >= 0 && end > start);
  const timers = [];
  const ensure = Function('apiFetch', 'window', `let jobAssetSessionInFlight=null, jobAssetSessionRefreshTimer=0; ${source.slice(start, end)}; return ensureJobAssetSession;`)(h.fetch, {
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
  });
  assert.equal(await ensure(), true); assert.equal(h.fixture.calls.length, 1);
  assert.equal(h.fixture.calls[0].path, '/v1/auth/job-assets/session'); assert.equal(h.fixture.calls[0].method, 'POST');
  assert.equal(timers[0].ms, 5 * 60 * 1000); assert.equal(h.native.length, 0);
  const response = await h.fetch('/v1/auth/job-assets/session', { method: 'POST' });
  assert.equal(response.status, 204); assert.equal(response.headers.has('set-cookie'), false);
  assert.equal((await h.fetch('/v1/auth/job-assets/session')).status, 501);
  assert.equal((await h.fetch('/v1/auth/job-assets/claim', { method: 'POST' })).status, 501);
  assert.equal(h.fixture.unexpected.length, 2);
});

test('Sharing readiness detects the real loading error immediately and does not wait for a permanently visible skeleton', async () => {
  let error = true, hidden = false, waits = 0;
  const context = vm.createContext({ document: { body: { classList: { contains: name => name === 'viewer-loading-error' && error } },
    getElementById: id => id === 'viewer-loading-skeleton' ? { hidden } : { textContent: 'job asset session 501' } } });
  const page = { waitForFunction: async fn => { waits++; assert.equal(vm.runInContext(`(${fn.toString()})()`, context), true); },
    evaluate: async fn => vm.runInContext(`(${fn.toString()})()`, context) };
  await assert.rejects(waitForSharingEditorReady(page), /Sharing fixture bootstrap failed: job asset session 501/);
  assert.equal(waits, 1); error = false; hidden = true; await waitForSharingEditorReady(page); assert.equal(waits, 2);
});

test('Fixture ACL, reviewer, token, destination and comment mutations stay in the detached service catalog', async () => {
  const h = harness(), mutate = (path, method, body) => h.fetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  await mutate(`${base}/share`, 'POST', { principal_id: 'fixture-member', role: 'editor' });
  assert.equal(h.fixture.members.find(row => row.principal_id === 'fixture-member').role, 'editor');
  await mutate(`${base}/share/fixture-member`, 'DELETE'); assert.equal(h.fixture.members.length, 1);
  await mutate(`${base}/edit-requests/fixture-request-a`, 'PATCH', { action: 'approve' }); assert.equal(h.fixture.requests.length, 1);
  const token = await (await mutate(`${base}/share-tokens`, 'POST', { role: 'viewer' })).json();
  assert.equal(token.token, 'private-fixture-token-never-live'); await mutate(`${base}/share-tokens/${token.id}`, 'DELETE'); assert.equal(h.fixture.tokens[0].revoked, true);
  await mutate(base, 'PATCH', { project_id: 'fixture-project-a' }); assert.equal(h.fixture.projectId, 'fixture-project-a');
  await mutate(base, 'PATCH', { project_id: null }); assert.equal(h.fixture.projectId, null);
  assert.equal((await mutate('/v1/comments/fixture-comment/read', 'POST', {})).status, 204);
  assert.ok(h.fixture.comments.every(comment => comment.read_at === '2026-01-01T12:02:00Z'));
  await mutate('/v1/comments/fixture-comment', 'DELETE'); assert.equal(h.fixture.comments.length, 0);
  await h.navigator.clipboard.writeText('Captured locally'); assert.equal(await h.navigator.clipboard.readText(), 'Captured locally');
  assert.equal(h.native.length, 0); assert.equal(h.fixture.unexpected.length, 0);
  const editor = harness({ role: 'editor' });
  assert.equal((await editor.fetch(`${base}/share`, { method: 'POST', body: JSON.stringify({ principal_id: 'fixture-new', role: 'editor' }) })).status, 403);
  assert.equal((await (await editor.fetch(base)).json()).your_role, 'editor');
});

test('Comment read transport accepts only the actual fixture thread POST and rejects unrelated read paths', async () => {
  const h = harness();
  for (const [path, method] of [['/v1/comments/real/read', 'POST'], ['/v1/comments/fixture-comment/read', 'DELETE'], ['/v1/documents/real/read', 'POST']]) {
    assert.equal((await h.fetch(path, { method })).status, 501);
  }
  assert.equal(h.fixture.unexpected.length, 3); assert.equal(h.native.length, 0);
});
