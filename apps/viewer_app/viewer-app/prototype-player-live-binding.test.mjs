import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrototypePlayerLiveBinding } from './prototype-player-live-binding.js';

function fixture() {
  let owner = {}, revision = 0, scale = 'fit', calls = 0, reads = 0, verify = () => true, deferred = null;
  const context = () => ({ scopeKey: 'document', sessionKey: 'opening', available: true, actorKey: 'actor', mode: 'present' });
  const scopeCurrent = source => source.owner === owner;
  const binding = createPrototypePlayerLiveBinding({
    context, scopeCurrent,
    current: source => scopeCurrent(source) && source.revision === revision,
    commandCurrent: () => true, navigationCurrent: () => true,
    read() { reads++;return { owner, revision, input: { context: { ...context(), surface: 'design', embedded: false },
      available: true, version: 0, state: { prototypePlaybackActive: true, prototypePlaybackScaleMode: scale },
      frame: { id: 'frame', name: 'Frame' }, frames: [{ id: 'frame' }], filesHref: '/files/',
      capabilities: { restart: true }, navigation: {} } }; },
    run(_source, command, operation) {
      calls++;assert.equal(operation.isCurrent(), true);
      const effect = () => { scale = command.mode;revision++;return { effect: 'completed', verify }; };
      if (deferred) return deferred.then(effect);
      return effect();
    },
  });
  const execute = (command = { kind: 'set-scale', mode: 'fill', showStatus: false }) => {
    const read = binding.engine.read();assert.ok(read);
    const token = binding.engine.capture(read.view, command);assert.ok(token);
    return { read, token, result: binding.engine.execute(token, command, { signal: new AbortController().signal, isCurrent: () => true }) };
  };
  return { binding, execute, context,
    changeScope() { owner = {}; }, changeFrame() { revision++; },
    setVerify(value) { verify = value; }, hold(value) { deferred = value; },
    counts: () => ({ calls, reads }), scale: () => scale };
}

test('live binding accepts a verified native effect and issues its current detached successor', () => {
  const h = fixture(), { result } = h.execute();
  assert.equal(result.status, 'accepted');assert.equal(result.effect, 'completed');
  assert.equal(h.binding.engine.current(result.successor), true);
  assert.equal(h.binding.engine.read().snapshot.options.scaleMode, 'fill');
  assert.deepEqual(h.counts(), { calls: 1, reads: 3 });
});
test('a native false postcondition cannot acknowledge an effect', () => {
  const h = fixture();h.setVerify(() => false);
  assert.equal(h.execute().result.status, 'rejected');assert.deepEqual(h.counts(), { calls: 1, reads: 1 });
});
test('a consumed command cannot run the native effect twice', () => {
  const h = fixture(), { token } = h.execute();
  const retry = h.binding.engine.execute(token, { kind: 'set-scale', mode: 'fill', showStatus: false },
    { signal: new AbortController().signal, isCurrent: () => true });
  assert.equal(retry.status, 'rejected');assert.equal(h.counts().calls, 1);
});
for (const retirement of ['scope', 'frame', 'cancel', 'dispose']) test('live capture denies stale ' + retirement + ' owner', () => {
  const h = fixture(), read = h.binding.engine.read();
  if (retirement === 'scope') h.changeScope();
  if (retirement === 'frame') h.changeFrame();
  if (retirement === 'cancel') h.binding.cancel();
  if (retirement === 'dispose') h.binding.dispose();
  assert.equal(h.binding.engine.capture(read.view, { kind: 'restart' }), null);
  assert.equal(h.counts().calls, 0);
});
for (const retirement of ['scope', 'cancel', 'dispose']) test('pending native completion cannot adopt a ' + retirement + ' successor', async () => {
  const h = fixture();let resolve;h.hold(new Promise(done => { resolve = done; }));
  const { result } = h.execute();
  if (retirement === 'scope') h.changeScope();
  if (retirement === 'cancel') h.binding.cancel();
  if (retirement === 'dispose') h.binding.dispose();
  resolve();assert.equal((await result).status, 'rejected');
  assert.equal(h.counts().reads, 1, 'foreign current data was not captured after retirement');
});
for (const retirement of ['scope', 'cancel']) test('reentrant postcondition ' + retirement + ' denies before successor read', () => {
  const h = fixture();h.setVerify(() => { if (retirement === 'scope') h.changeScope();else h.binding.cancel();return true; });
  assert.equal(h.execute().result.status, 'rejected');assert.equal(h.counts().reads, 1);
});
test('ordinary href proof cannot renew a command after native frame change', () => {
  const h = fixture(), read = h.binding.engine.read();h.changeFrame();
  assert.equal(h.binding.engine.navigationCurrent(read.view, { kind: 'files', href: '/files/' }), true);
  assert.equal(h.binding.engine.current(read.view), false);
  assert.equal(h.binding.engine.capture(read.view, { kind: 'restart' }), null);
});
