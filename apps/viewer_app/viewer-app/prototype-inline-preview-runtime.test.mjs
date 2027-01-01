import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrototypeInlinePreviewRuntime } from './prototype-inline-preview-runtime.js';

// Native APIs/records below are explicit service fixtures. The real runtime and
// private adapter execute; invocation evidence does not claim browser paint,
// navigation, OS focus or mounted React acceptance.
function fixture() {
  const origin = 'https://private.test', calls = [], actor = {};
  const session = nonce => Object.freeze({ nodeId: 'frame-1', pageId: 'page-1', name: 'Flow', nonce,
    previewHref: `${origin}/design/?prototype-flow-session=frame-1&prototype-flow-session-mode=preview&prototype-flow-preview-nonce=${nonce}`,
    presentHref: `${origin}/proto/?prototype-flow-session=frame-1&prototype-flow-session-mode=present` });
  const state = { epoch: 0, actor, session: session('load-1'), load: Object.freeze({ phase: 'ready', message: '' }),
    navigation: Object.freeze({ frameId: 'frame-1', previousEnabled: true, nextEnabled: true }), frameWindow: null };
  const windowRef = { open(...args) { calls.push(['open', this, ...args]);return null; } };
  state.frameWindow = { postMessage(...args) { calls.push(['post', this, ...args]); } };
  const scopeCurrent = source => source.epoch === state.epoch && source.actor === state.actor;
  const current = source => scopeCurrent(source) && source.session === state.session && source.load === state.load
    && source.navigation === state.navigation && source.frameWindow === state.frameWindow;
  const capture = () => ({ epoch: state.epoch, actor: state.actor, session: state.session, load: state.load,
    navigation: state.navigation, frameWindow: state.frameWindow, postMessage: state.frameWindow.postMessage,
    origin, windowRef, windowOpen: windowRef.open,
    presentation: { version: 0, scopeKey: 'private-document', openingKey: state.session?.nonce || '', childKey: state.session?.nonce || '',
      available: true, session: state.session, load: state.load, navigation: state.navigation, geometry: null,
      capabilities: { restart: true, retry: true, present: true, close: true } } });
  let next = 1;
  const ports = { getContext: () => ({ scopeKey: 'private-document', available: true, epoch: state.epoch }),
    capture, current, commandCurrent: current, scopeCurrent, sameScope: (a, b) => a.epoch === b.epoch && a.actor === b.actor,
    retry() { state.session = session(`load-${++next}`);state.load = Object.freeze({ phase: 'loading', message: 'Loading prototype…' });
      state.navigation = Object.freeze({ frameId: '', previousEnabled: false, nextEnabled: false });return true; },
    close() { state.session = null;state.load = Object.freeze({ phase: 'idle', message: '' });return true; },
    report(error) { calls.push(['error', error]); } };
  const engine = createPrototypeInlinePreviewRuntime(ports);
  const operate = kind => {
    const read = engine.read();assert.ok(read);const command = { kind }, token = engine.capture(read.view, command);assert.ok(token);
    const controller = new AbortController(), result = engine.execute(token, command, { signal: controller.signal, isCurrent: () => !controller.signal.aborted });
    engine.release(token);return { read, token, result };
  };
  return { state, calls, ports, engine, operate, session, windowRef };
}

for (const kind of ['previous', 'next', 'restart']) test(`actual ${kind} dispatch has a private exact receipt and successor`, () => {
  const h = fixture(), { result } = h.operate(kind);
  assert.equal(result.status, 'accepted');assert.equal(result.effect, 'dispatched');assert.equal(h.engine.current(result.successor), true);
  assert.equal(h.calls.length, 1);assert.equal(h.calls[0][0], 'post');assert.equal(h.calls[0][1], h.state.frameWindow);
  assert.deepEqual(h.calls[0][2], { type: 'figmig:prototype-flow-preview-command', nodeId: 'frame-1', nonce: 'load-1', command: kind });
  assert.equal(h.calls[0][3], 'https://private.test');
});
test('present invokes actual captured browser API synchronously; null does not fabricate an opened window', () => {
  const h = fixture(), { result } = h.operate('present');
  assert.equal(result.status, 'accepted');assert.equal(result.effect, 'dispatched');
  assert.deepEqual(h.calls, [['open', h.windowRef, h.state.session.presentHref, '_blank', 'noopener']]);
});
test('retry accepts only actual new nonce/loading state and retires the old view', () => {
  const h = fixture();h.state.load = Object.freeze({ phase: 'error', message: 'Actual failed transport' });
  const { read, result } = h.operate('retry');
  assert.equal(result.status, 'accepted');assert.equal(result.effect, 'dispatched');assert.equal(h.engine.current(read.view), false);
  assert.equal(h.engine.current(result.successor), true);assert.equal(h.state.session.nonce, 'load-2');assert.equal(h.calls.length, 0);
});
test('close completion requires actual closed native state and owns its exact successor', () => {
  const h = fixture(), { read, result } = h.operate('close');
  assert.equal(result.status, 'accepted');assert.equal(result.effect, 'completed');assert.equal(h.engine.current(read.view), false);
  assert.equal(h.engine.current(result.successor), true);assert.equal(h.engine.read().snapshot.open, false);
});
test('a true retry return without native transition cannot acknowledge an effect', () => {
  const h = fixture();h.state.load = Object.freeze({ phase: 'error', message: 'error' });h.ports.retry = () => true;
  assert.equal(h.operate('retry').result.status, 'rejected');assert.equal(h.calls.length, 0);
});
test('a true close return without native transition cannot acknowledge an effect', () => {
  const h = fixture();h.ports.close = () => true;assert.equal(h.operate('close').result.status, 'rejected');
});
test('retry cannot acknowledge the previous nonce even if native returns true', () => {
  const h = fixture();h.state.load = Object.freeze({ phase: 'loading', message: '' });
  h.ports.retry = () => { h.state.session = { ...h.state.session };return true; };
  assert.equal(h.operate('retry').result.status, 'rejected');
});
for (const corrupt of ['origin', 'node', 'mode', 'duplicate']) test(`retry cannot acknowledge a foreign ${corrupt} URL owner`, () => {
  const h = fixture();h.state.load = Object.freeze({ phase: 'error', message: '' });const retry = h.ports.retry;
  h.ports.retry = () => {
    retry();const target = new URL(h.state.session.previewHref);
    if (corrupt === 'origin') target.hostname = 'foreign.test';
    if (corrupt === 'node') target.searchParams.set('prototype-flow-session', 'foreign');
    if (corrupt === 'mode') target.searchParams.set('prototype-flow-session-mode', 'present');
    if (corrupt === 'duplicate') target.searchParams.append('prototype-flow-preview-nonce', h.state.session.nonce);
    h.state.session = Object.freeze({ ...h.state.session, previewHref: target.href });return true;
  };
  assert.equal(h.operate('retry').result.status, 'rejected');
});
test('ready Document mutation eligibility remains separate from current parent UI observations', () => {
  const h = fixture(), read = h.engine.read();let documentCurrent = true;
  h.ports.commandCurrent = (source, command) => h.ports.current(source)
    && (!['previous', 'next', 'restart'].includes(command.kind) || documentCurrent);
  documentCurrent = false;
  assert.equal(h.engine.current(read.view), true, 'same parent session can observe the actual next iframe load');
  for (const kind of ['previous', 'next', 'restart']) assert.equal(h.engine.capture(read.view, { kind }), null);
  assert.ok(h.engine.capture(read.view, { kind: 'close' }), 'current parent can close while child navigation is pending');
  assert.equal(h.calls.length, 0);
});
test('missing native command eligibility port fails closed', () => {
  const h = fixture();delete h.ports.commandCurrent;const read = h.engine.read();
  assert.equal(h.engine.capture(read.view, { kind: 'next' }), null);assert.equal(h.calls.length, 0);
});
for (const change of ['epoch', 'actor', 'session', 'window']) test(`held command loses native authority after ${change} replacement`, () => {
  const h = fixture(), read = h.engine.read(), command = { kind: 'next' }, token = h.engine.capture(read.view, command);
  if (change === 'epoch') h.state.epoch++;
  if (change === 'actor') h.state.actor = {};
  if (change === 'session') h.state.session = h.session('load-1');
  if (change === 'window') h.state.frameWindow = { postMessage: h.state.frameWindow.postMessage };
  assert.equal(h.engine.current(read.view), false);assert.equal(h.engine.tokenCurrent(token), false);
  assert.equal(h.engine.execute(token, command, { signal: new AbortController().signal, isCurrent: () => true }).status, 'rejected');
  assert.equal(h.calls.length, 0);h.engine.release(token);
});
test('native context epoch prevents an equal-ID actor round trip from renewing a token', () => {
  const h = fixture(), read = h.engine.read(), command = { kind: 'close' }, token = h.engine.capture(read.view, command), actor = h.state.actor;
  h.state.actor = {};h.state.epoch++;h.state.actor = actor;h.state.epoch++;
  assert.equal(h.engine.tokenCurrent(token), false);assert.equal(h.calls.length, 0);
});
test('post dispatch followed by reentrant foreign scope cannot adopt a successor', () => {
  const h = fixture();h.state.frameWindow.postMessage = () => { h.calls.push(['actual-post']);h.state.epoch++; };
  const { result } = h.operate('next');assert.equal(result.status, 'rejected');assert.deepEqual(h.calls, [['actual-post']]);
});
test('browser open followed by reentrant foreign scope records dispatch but cannot adopt a completion', () => {
  const h = fixture();h.windowRef.open = () => { h.calls.push(['actual-open']);h.state.actor = {};return null; };
  const { result } = h.operate('present');assert.equal(result.status, 'rejected');assert.deepEqual(h.calls, [['actual-open']]);
});
test('throwing native dispatch is rejected and later valid dispatch can proceed after release', () => {
  const h = fixture(), send = h.state.frameWindow.postMessage;h.state.frameWindow.postMessage = () => { throw Error('Browser rejected dispatch'); };
  assert.equal(h.operate('next').result.status, 'rejected');assert.equal(h.calls[0][0], 'error');
  h.state.frameWindow.postMessage = send;assert.equal(h.operate('next').result.status, 'accepted');
});
test('foreign navigation observation during a synchronous injected send cannot become an own successor', () => {
  const h = fixture();h.state.frameWindow.postMessage = () => { h.calls.push(['actual-post']);h.state.navigation = Object.freeze({ frameId: 'foreign', nextEnabled: true, previousEnabled: true }); };
  assert.equal(h.operate('next').result.status, 'rejected');assert.deepEqual(h.calls, [['actual-post']]);
});
test('malformed command, consumed token and disposed runtime cannot invoke native APIs', () => {
  const h = fixture(), read = h.engine.read();assert.equal(h.engine.capture(read.view, { kind: 'next', forged: true }), null);
  const c = { kind: 'next' }, token = h.engine.capture(read.view, c), operation = { signal: new AbortController().signal, isCurrent: () => true };
  assert.equal(h.engine.execute(token, c, operation).status, 'accepted');assert.equal(h.engine.execute(token, c, operation).status, 'rejected');
  h.engine.release(token);h.engine.dispose();assert.equal(h.engine.read(), null);assert.equal(h.calls.length, 1);
});
