import test from 'node:test';
import assert from 'node:assert/strict';
import { createFileNamePersistence } from './file-name-persistence.js';
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const tick = async () => { for (let index = 0; index < 8; index++) await Promise.resolve(); };
function harness() {
  let name = 'Original', context = { key: 'actor:document', documentId: 'doc/a' }, fetchEnabled = true;
  const requests = [], reverts = [], errors = [];
  const owner = createFileNamePersistence({ getContext: () => context, currentName: () => name,
    getApiFetch: () => fetchEnabled ? (url, options) => { const result = deferred(); requests.push({ url, options, ...result }); return result.promise; } : undefined,
    onRevert: value => { name = value; reverts.push(value); }, onError: (error, detail) => errors.push({ message: error.message, ...detail }),
  });
  return { owner, requests, reverts, errors, name: () => name, rename(value) { const previous = name; name = value; return owner.persist(value, previous); }, remote(value) { owner.invalidate(); name = value; }, context(value) { context = value; }, fetch(value) { fetchEnabled = value; }, rawName(value) { name = value; } };
}
test('manifest or missing API mode does not issue document writes', async () => {
  const h = harness(); h.context({ key: 'manifest', documentId: null }); assert.equal(await h.rename('Local'), false); assert.deepEqual(h.requests, []);
  h.context({ key: 'doc', documentId: 'doc' }); h.fetch(false); await h.rename('Still local'); assert.deepEqual(h.requests, []); assert.deepEqual(h.reverts, []);
});
test('canonical title request uses encoded document id, PATCH JSON and an AbortSignal', async () => {
  const h = harness(), pending = h.rename('Changed'); await tick();
  assert.equal(h.requests[0].url, '/v1/documents/doc%2Fa'); assert.equal(h.requests[0].options.method, 'PATCH'); assert.deepEqual(JSON.parse(h.requests[0].options.body), { name: 'Changed' }); assert.equal(h.requests[0].options.signal.aborted, false);
  h.requests[0].resolve({ ok: true }); assert.equal(await pending, true); assert.deepEqual(h.reverts, []); assert.deepEqual(h.errors, []);
});
test('two failed queued names restore the original acknowledged baseline, never the failed intermediate name', async () => {
  const h = harness(), first = h.rename('First'), second = h.rename('Second'); await tick(); assert.equal(h.requests.length, 1);
  h.requests[0].resolve({ ok: false, status: 500 }); await first; await tick();
  assert.equal(h.name(), 'Second'); assert.deepEqual(h.reverts, []); assert.equal(h.requests.length, 2); assert.equal(h.errors[0].reverted, false);
  h.requests[1].reject(new Error('offline')); await second;
  assert.equal(h.name(), 'Original'); assert.deepEqual(h.reverts, ['Original']); assert.equal(h.errors[1].reverted, true);
});
test('successful earlier save becomes the baseline for a failed newer optimistic title', async () => {
  const h = harness(), first = h.rename('Accepted'), second = h.rename('Failed'); await tick();
  h.requests[0].resolve({ ok: true }); await first; await tick(); h.requests[1].resolve({ ok: false, status: 403 }); await second;
  assert.equal(h.name(), 'Accepted'); assert.deepEqual(h.reverts, ['Accepted']);
});
test('failed earlier save never prevents a later successful queued title', async () => {
  const h = harness(), first = h.rename('Failed'), second = h.rename('Accepted'); await tick();
  h.requests[0].reject(new Error('network')); await first; await tick(); h.requests[1].resolve({ ok: true }); await second;
  assert.equal(h.name(), 'Accepted'); assert.deepEqual(h.reverts, []);
});
test('remote title ingress aborts in-flight transport and retires every old queued request, revert and hint', async () => {
  const h = harness(), first = h.rename('First'), second = h.rename('Second'); await tick(); h.remote('Remote');
  assert.equal(h.requests[0].options.signal.aborted, true); h.requests[0].reject(new Error('late failure')); await Promise.all([first, second]);
  assert.equal(h.name(), 'Remote'); assert.equal(h.requests.length, 1); assert.deepEqual(h.reverts, []); assert.deepEqual(h.errors, []);
});
test('same-name remote ingress is still a new authoritative generation', async () => {
  const h = harness(), pending = h.rename('Same'); await tick(); h.remote('Same'); h.requests[0].resolve({ ok: false, status: 500 }); await pending;
  assert.equal(h.name(), 'Same'); assert.deepEqual(h.reverts, []); assert.deepEqual(h.errors, []);
});
test('new local rename after remote publication uses the remote baseline and remains serialized after retired work', async () => {
  const h = harness(), first = h.rename('Old'); await tick(); h.remote('Remote'); const next = h.rename('New'); await tick(); assert.equal(h.requests.length, 1);
  h.requests[0].resolve({ ok: true }); await first; await tick(); assert.equal(h.requests.length, 2);
  h.requests[1].resolve({ ok: false, status: 500 }); await next; assert.equal(h.name(), 'Remote'); assert.deepEqual(h.reverts, ['Remote']);
});
test('document or actor replacement detected at request start or completion cannot revert or send obsolete queued writes', async () => {
  for (const afterStart of [false, true]) {
    const h = harness(), first = h.rename('Old'), next = h.rename('Queued');
    if (afterStart) await tick();
    h.context({ key: 'different:doc', documentId: 'new-doc' }); h.rawName('New document');
    if (afterStart) h.requests[0].resolve({ ok: false, status: 403 });
    await Promise.all([first, next]); assert.equal(h.requests.length, afterStart ? 1 : 0); assert.deepEqual(h.reverts, []); assert.deepEqual(h.errors, []); assert.equal(h.name(), 'New document');
  }
});
test('a retired transport ignoring abort cannot block another document or actor context', async () => {
  for (const context of [{ key: 'actor:other-document', documentId: 'doc/b' }, { key: 'other-actor:document', documentId: 'doc/a' }]) {
    for (const lateSuccess of [false, true]) {
      const h = harness(), first = h.rename('Old pending'); await tick();
      const obsoleteQueued = h.rename('Old queued');
      h.context(context); h.remote('New context baseline');
      assert.equal(h.requests[0].options.signal.aborted, true);
      // The first promise deliberately ignores AbortSignal, matching a fetch
      // wrapper that is currently waiting for an uncancellable token refresh.
      const next = h.rename('New context saved'); await tick();
      assert.equal(h.requests.length, 2, 'new context PATCH starts before old transport settles');
      assert.equal(h.requests[1].url, `/v1/documents/${encodeURIComponent(context.documentId)}`);
      h.requests[1].resolve({ ok: true }); assert.equal(await next, true);
      if (lateSuccess) h.requests[0].resolve({ ok: true });
      else h.requests[0].reject(new Error('old context refresh failed'));
      await Promise.all([first, obsoleteQueued]);
      assert.equal(h.requests.length, 2, 'retired queued old request never starts');
      assert.equal(h.name(), 'New context saved'); assert.deepEqual(h.reverts, []); assert.deepEqual(h.errors, []);
      const failed = h.rename('New context failure'); await tick(); h.requests[2].resolve({ ok: false, status: 503 }); await failed;
      assert.deepEqual(h.reverts, ['New context saved'], 'late old success cannot replace the new context rollback baseline');
    }
  }
});
test('an unannounced different canonical name still suppresses the stale request rollback', async () => {
  const h = harness(), pending = h.rename('Old'); await tick(); h.rawName('Remote'); h.requests[0].reject(new Error('late')); await pending;
  assert.equal(h.name(), 'Remote'); assert.deepEqual(h.errors, []); assert.deepEqual(h.reverts, []);
});
test('later independent failures roll back to the latest successfully saved or reverted name', async () => {
  const h = harness(), first = h.rename('Accepted'); await tick(); h.requests[0].resolve({ ok: true }); await first;
  const second = h.rename('Failed'); await tick(); h.requests[1].resolve({ ok: false, status: 500 }); await second;
  const third = h.rename('Failed again'); await tick(); h.requests[2].reject(new Error('offline')); await third;
  assert.deepEqual(h.reverts, ['Accepted', 'Accepted']);
});
test('dispose aborts pending transport and suppresses later work', async () => {
  const h = harness(), pending = h.rename('Pending'); await tick(); h.owner.dispose(); assert.equal(h.requests[0].options.signal.aborted, true);
  h.requests[0].resolve({ ok: false, status: 500 }); await pending; await h.rename('After dispose'); assert.equal(h.requests.length, 1); assert.deepEqual(h.errors, []);
});
