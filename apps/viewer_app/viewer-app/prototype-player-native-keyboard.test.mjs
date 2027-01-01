import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { prototypeInlinePreviewNonceFromHref, PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM } from './prototype-inline-preview-protocol.js';
const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const functions = ['prototypePlayerParentOwnsEscape', 'handlePrototypePlayerKeydown']
  .map(name => viewerFunctionSource(source, name)).join('\n');
const origin = 'https://private.test';
function harness(options = {}) {
  const url = new URL(origin + '/design/?prototype-flow-session=frame&prototype-flow-session-mode=preview&prototype-flow-preview-nonce=preview-current');
  options.url?.(url);
  let nativeCalls = 0, uiCalls = 0;
  const window = { location: { href: url.href, origin }, parent: { location: { origin } },
    FigmigEditorUI: { handlePrototypePlayerKeyboard() { uiCalls++;return false; } } };
  if (options.parentOrigin) window.parent.location.origin = options.parentOrigin;
  if (options.crossOrigin) Object.defineProperty(window.parent, 'location', { get() { throw Error('Cross-origin parent'); } });
  if (options.topLevel) window.parent = window;
  const startup = { mode: 'preview', nodeId: 'frame', nonce: 'preview-current', ...options.startup };
  const native = event => { nativeCalls++;event.preventDefault();event.stopImmediatePropagation(); };
  const handler = new Function('window', 'state', 'prototypeFlowStartup', 'prototypePlayerDisposed', 'prototypePlayerReactReady',
    'prototypeInlinePreviewNonceFromHref', 'PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM', 'handlePrototypePlaybackNativeKeydown',
    functions + '\nreturn handlePrototypePlayerKeydown;')(window, { prototypePlaybackActive: options.active !== false }, startup,
    options.disposed === true, options.react === true, prototypeInlinePreviewNonceFromHref, PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM, native);
  const key = name => ({ key: name, prevented: 0, stopped: 0,
    preventDefault() { this.prevented++; }, stopImmediatePropagation() { this.stopped++; } });
  return { handler, key, counts: () => ({ nativeCalls, uiCalls }) };
}
for (const key of ['Escape', 'Tab']) test('actual child Window yields parent-owned ' + key + ' without consuming it', () => {
  const h = harness({ react: true }), event = h.key(key);h.handler(event);
  assert.equal(event.prevented, 0);assert.equal(event.stopped, 0);
  assert.deepEqual(h.counts(), { nativeCalls: 0, uiCalls: 0 });
});
for (const [name, options] of [
  ['top-level', { topLevel: true }], ['Present', { startup: { mode: 'present' } }],
  ['nonce-less', { startup: { nonce: '' } }], ['foreign nonce', { startup: { nonce: 'foreign' } }],
  ['foreign node', { url: url => url.searchParams.set('prototype-flow-session', 'other') }],
  ['foreign mode', { url: url => url.searchParams.set('prototype-flow-session-mode', 'present') }],
  ['duplicate nonce', { url: url => url.searchParams.append(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM, 'preview-current') }],
  ['duplicate node', { url: url => url.searchParams.append('prototype-flow-session', 'frame') }],
  ['duplicate mode', { url: url => url.searchParams.append('prototype-flow-session-mode', 'preview') }],
  ['foreign origin', { parentOrigin: 'https://other.test' }], ['unreadable parent', { crossOrigin: true }],
]) test('actual ' + name + ' Window keeps its own Escape ingress', () => {
  const h = harness(options), event = h.key('Escape');h.handler(event);
  assert.equal(event.prevented, 1);assert.equal(event.stopped, 1);
  assert.deepEqual(h.counts(), { nativeCalls: 1, uiCalls: 0 });
});
for (const key of ['r', 'f', 'ArrowLeft', 'ArrowRight', 'k']) test('embedded child keeps native ' + key + ' ingress once', () => {
  const h = harness(), event = h.key(key);h.handler(event);
  assert.equal(h.counts().nativeCalls, 1);
});
test('mounted Player delegates to its React keyboard owner once', () => {
  const h = harness({ react: true, topLevel: true });h.handler(h.key('Escape'));
  assert.deepEqual(h.counts(), { nativeCalls: 0, uiCalls: 1 });
});
for (const options of [{ disposed: true }, { active: false }]) test('retired/inactive native Window cannot consume keys', () => {
  const h = harness(options), event = h.key('Escape');h.handler(event);
  assert.deepEqual(h.counts(), { nativeCalls: 0, uiCalls: 0 });assert.equal(event.prevented, 0);
});
