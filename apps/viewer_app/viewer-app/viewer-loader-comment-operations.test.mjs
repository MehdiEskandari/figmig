import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createCommentsAccountService } from './comments-account-service.js';

const source = readFileSync(new URL('../viewer-loader.js', import.meta.url), 'utf8');
function between(start, end) {
  const index = source.indexOf(start), finish = source.indexOf(end, index + start.length);
  assert.ok(index >= 0 && finish > index, `Missing native operation boundary: ${start}`);
  return source.slice(index, finish);
}
const nativeScope = between('    function commentOperationScope(', '    function refresh(');
const subject = between('  function accessTokenSubject(', '  async function refreshAccessToken(');
const token = (actor, nonce = '') => `header.${Buffer.from(JSON.stringify({ sub: actor, nonce })).toString('base64url')}.signature`;
const tick = async () => { for (let index = 0; index < 8; index++) await Promise.resolve(); };
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function harness() {
  const requests = [], snapshots = [], warnings = [], panel = {}, state = { pageId: 'page-a', auth: { access_token: token('actor-a') }, mounted: panel, renders: 0, notifications: 0 };
  const window = {
    location: { search: '?doc=doc-a' },
    FigmaViewerRuntime: { getStateSnapshot: () => ({ pageId: state.pageId }) },
    FigmaViewerSessionAccess: { role: 'owner', mode: 'edit' },
  };
  const apiFetch = (path, init = {}) => {
    const pending = deferred(); requests.push({ path, init, ...pending }); return pending.promise;
  };
  const getScope = Function('window', 'readStoredAuth', 'URLSearchParams', 'atob', `
    const docId = 'doc-a', doc = { your_role: 'owner' };
    ${subject}
    ${nativeScope}
    return commentOperationScope;
  `)(window, () => state.auth, URLSearchParams, atob);
  let records = [{ id: 'original', body: 'Keep until a valid response' }];
  let metadata = { me: null, mentionCandidates: [], notificationMode: 'everything', notificationModeExplicit: false };
  const service = createCommentsAccountService({ documentId: 'doc-a', role: 'owner', apiFetch, getScope,
    isMounted: () => state.mounted === panel && (!new URLSearchParams(window.location.search).get('doc') || new URLSearchParams(window.location.search).get('doc') === 'doc-a'),
    getRecords: () => records, setRecords: value => { records = value; },
    getMetadata: () => metadata, setMetadata: value => { metadata = {...metadata,...value}; state.notifications++; },
    render: () => state.renders++, renderMenus: () => {}, publish: () => snapshots.push(records.map(record => ({...record}))), warn: (...args) => warnings.push(args),
  });
  const api = { refresh: service.refresh, remove: service.remove, comments: () => records.map(record => ({...record})) };
  const respond = (index, comments = [], { status = 200, json } = {}) => {
    const request = requests[index]; assert.ok(request, `Missing request ${index}`);
    request.jsonReads = 0;
    request.resolve({ ok: status >= 200 && status < 300, status, json: () => { request.jsonReads++; return json ? json() : Promise.resolve({ comments }); } });
  };
  return { api, window, state, panel, requests, snapshots, warnings, respond };
}

test('scoped deletion sends its signal to DELETE and its own GET, publishes once and returns detached comments', async () => {
  const h = harness(), controller = new AbortController();
  const operation = h.api.remove(' comment/a ', { signal: controller.signal, isCurrent: () => true });
  assert.equal(h.requests[0].path, '/v1/comments/comment%2Fa'); assert.equal(h.requests[0].init.method, 'DELETE'); assert.equal(h.requests[0].init.signal, controller.signal);
  h.respond(0); await tick(); assert.equal(h.requests[1].path, '/v1/documents/doc-a/comments'); assert.equal(h.requests[1].init.signal, controller.signal);
  h.respond(1, [{ id: 'survivor', body: 'Current' }]); assert.equal(await operation, true);
  assert.deepEqual(h.snapshots, [[{ id: 'survivor', body: 'Current' }]]); assert.equal(h.state.renders, 1); assert.equal(h.state.notifications, 1);
  const copy = h.api.comments(); copy[0].body = 'External change'; assert.equal(h.api.comments()[0].body, 'Current');
});

test('retired, aborted and wrong-document operations are rejected before a DELETE request', async () => {
  for (const kind of ['retired', 'abort', 'document', 'unmounted']) {
    const h = harness(), controller = new AbortController();
    if (kind === 'abort') controller.abort();
    if (kind === 'document') h.window.location.search = '?doc=doc-b';
    if (kind === 'unmounted') h.state.mounted = {};
    assert.equal(await h.api.remove('root', { signal: controller.signal, isCurrent: () => kind !== 'retired' }), false);
    assert.equal(h.requests.length, 0); assert.equal(h.snapshots.length, 0);
  }
});

test('scope retirement after DELETE cannot start a refresh for another page, actor, route, permission or panel', async () => {
  const changes = {
    page: h => { h.state.pageId = 'page-b'; },
    actor: h => { h.state.auth = { access_token: token('actor-b') }; },
    signout: h => { h.state.auth = null; },
    document: h => { h.window.location.search = '?doc=doc-b'; },
    branch: h => { h.window.location.search += '&branch-id=branch-b'; },
    version: h => { h.window.location.search += '&version-id=revision-b'; },
    permission: h => { h.window.FigmaViewerSessionAccess.role = 'viewer'; },
    mode: h => { h.window.FigmaViewerSessionAccess.mode = 'view'; },
    mount: h => { h.state.mounted = {}; },
  };
  for (const [name, change] of Object.entries(changes)) {
    const h = harness(), pending = h.api.remove('root', { isCurrent: () => true });
    change(h); h.respond(0); assert.equal(await pending, false, name);
    assert.equal(h.requests.length, 1, name); assert.equal(h.snapshots.length, 0, name); assert.equal(h.state.renders, 0, name);
  }
});

test('same-actor access-token refresh preserves the captured comment operation', async () => {
  const h = harness(), pending = h.api.remove('root', { isCurrent: () => true });
  h.state.auth.access_token = token('actor-a', 'refreshed'); h.respond(0, [], { status: 404 }); await tick();
  h.respond(1, []); assert.equal(await pending, true); assert.deepEqual(h.snapshots, [[]]);
});

test('held GET response is fenced before JSON parsing or publication', async () => {
  const h = harness(); let current = true;
  const pending = h.api.remove('root', { isCurrent: () => current });
  h.respond(0); await tick(); current = false; h.respond(1, [{ id: 'stale' }]);
  assert.equal(await pending, false); assert.equal(h.requests[1].jsonReads, 0); assert.equal(h.snapshots.length, 0); assert.equal(h.api.comments()[0].id, 'original');
});

test('held JSON decoding is fenced before comments, notification state, rendering or snapshot publication', async () => {
  const h = harness(), json = deferred(), controller = new AbortController();
  const pending = h.api.remove('root', { signal: controller.signal });
  h.respond(0); await tick(); h.respond(1, [], { json: () => json.promise }); await tick();
  assert.equal(h.requests[1].jsonReads, 1); controller.abort(); json.resolve({ comments: [{ id: 'stale' }] });
  assert.equal(await pending, false); assert.equal(h.snapshots.length, 0); assert.equal(h.state.renders, 0); assert.equal(h.state.notifications, 0); assert.equal(h.api.comments()[0].id, 'original');
});

test('retired DELETE, GET and JSON rejection is silent and resolves false', async () => {
  for (const stage of ['delete', 'get', 'json']) {
    const h = harness(), json = deferred(); let current = true;
    const pending = h.api.remove('root', { isCurrent: () => current });
    if (stage !== 'delete') { h.respond(0); await tick(); }
    if (stage === 'json') { h.respond(1, [], { json: () => json.promise }); await tick(); }
    current = false;
    if (stage === 'json') json.reject(new Error('retired JSON')); else h.requests[stage === 'delete' ? 0 : 1].reject(new Error('retired network'));
    assert.equal(await pending, false, stage); assert.equal(h.warnings.length, 0); assert.equal(h.snapshots.length, 0);
  }
});

test('current DELETE and scoped GET failures propagate to the operation owner', async () => {
  for (const stage of ['delete', 'get', 'json']) {
    const h = harness(), pending = h.api.remove('root', { isCurrent: () => true });
    const rejection = assert.rejects(pending, stage === 'json' ? /invalid JSON/ : new RegExp(`${stage === 'delete' ? 'delete' : 'comments'} 503`));
    if (stage === 'delete') h.respond(0, [], { status: 503 });
    else { h.respond(0); await tick(); h.respond(1, [], stage === 'get' ? { status: 503 } : { json: () => Promise.reject(new Error('invalid JSON')) }); }
    await rejection; assert.equal(h.snapshots.length, 0); assert.equal(h.warnings.length, 0);
  }
});

test('scoped refresh neither inherits nor replaces an ordinary in-flight refresh', async () => {
  const h = harness(), background = h.api.refresh(); assert.equal(h.api.refresh(), background);
  const removal = h.api.remove('root', { isCurrent: () => true }); h.respond(1); await tick();
  assert.equal(h.requests.length, 3); assert.equal(h.api.refresh(), background);
  h.respond(2, [{ id: 'after-delete' }]); assert.equal(await removal, true);
  assert.equal(h.api.refresh(), background, 'Scoped completion must not clear the background promise');
  h.respond(0, [{ id: 'deleted-root' }]); assert.deepEqual(await background, [{ id: 'after-delete' }]);
  assert.deepEqual(h.snapshots, [[{ id: 'after-delete' }]], 'An older GET cannot resurrect deleted comments after a newer publication');
  const fresh = h.api.refresh(); assert.notEqual(fresh, background); h.respond(3, []); await fresh;
});

test('cancelled scoped refresh cannot poison an independent older background response', async () => {
  const h = harness(), background = h.api.refresh(); let current = true;
  const scoped = h.api.refresh({ isCurrent: () => current }); assert.notEqual(scoped, background);
  current = false; h.respond(1, [{ id: 'retired' }]); assert.equal(await scoped, false);
  assert.equal(h.api.refresh(), background); h.respond(0, [{ id: 'ordinary' }]);
  assert.deepEqual(await background, [{ id: 'ordinary' }]); assert.deepEqual(h.snapshots, [[{ id: 'ordinary' }]]);
});

test('ordinary refresh retains coalescing and cached-data error behavior for legacy callers', async () => {
  const h = harness(), refresh = h.api.refresh(); assert.equal(h.api.refresh(), refresh);
  h.respond(0, [], { status: 500 }); assert.deepEqual(await refresh, [{ id: 'original', body: 'Keep until a valid response' }]); assert.equal(h.warnings.length, 1);
  const removal = h.api.remove('root'); h.respond(1, [], { status: 404 }); await tick();
  h.respond(2, [], { status: 500 }); assert.equal(await removal, true); assert.equal(h.warnings.length, 2);
  assert.equal(h.snapshots.length, 0); assert.equal(h.requests[1].init.signal, undefined);
  await assert.rejects(h.api.remove(''), /comment id is required/);
});
