import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { figmaWheelZoomFactor, wheelGestureRequestsZoom } from './viewer-app/wheel-zoom-utils.js';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const viewer = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');

function guardHarness() {
  const script = html.match(/<script id="viewer-pinch-zoom-guard">([\s\S]*?)<\/script>/);
  assert.ok(script, 'the editor shell must own pinch before the document and canvas finish loading');
  const listeners = [];
  vm.runInNewContext(script[1], {
    document: { addEventListener: (type, handler, options) => listeners.push({ type, handler, options }) },
  });
  assert.equal(listeners.length, 1);
  const listener = listeners[0];
  assert.equal(listener.type, 'wheel');
  assert.equal(listener.options.capture, true, 'claim pinch before nested controls can stop propagation');
  assert.equal(listener.options.passive, false, 'Chrome must honor preventDefault at the document root');
  return listener.handler;
}

function wheel(options = {}) {
  return {
    cancelable: true, ctrlKey: false, metaKey: false, deltaY: 0,
    defaultPrevented: false, propagationStopped: false, preventCalls: 0,
    preventDefault() { this.defaultPrevented = true; this.preventCalls++; },
    stopPropagation() { this.propagationStopped = true; },
    ...options,
  };
}

test('pinch on sidebar, inspector, and portal content cannot fall through to native page zoom', () => {
  const guard = guardHarness();
  for (const target of ['sidebar', 'inspector', 'portal']) {
    for (const deltaY of [0, -35, 35]) {
      const event = wheel({ target, ctrlKey: true, deltaY });
      guard(event);
      assert.equal(event.defaultPrevented, true, `${target}: first and subsequent pinch packets must be claimed`);
      assert.equal(event.propagationStopped, false, 'the canvas must still receive its own zoom input');
    }
  }
});

test('plain two-finger panel scrolling is left to its own scroll container', () => {
  const guard = guardHarness();
  for (const deltaY of [-35, 0, 35]) {
    const event = wheel({ deltaX: 12, deltaY });
    guard(event);
    assert.equal(event.defaultPrevented, false);
    assert.equal(event.propagationStopped, false);
  }
});

test('explicit command zoom is claimed without trying to cancel noncancelable packets', () => {
  const guard = guardHarness();
  const command = wheel({ metaKey: true, deltaY: -10 });
  guard(command);
  assert.equal(command.defaultPrevented, true);
  const noncancelable = wheel({ ctrlKey: true, cancelable: false });
  guard(noncancelable);
  assert.equal(noncancelable.preventCalls, 0);
});

test('the real canvas wheel owner still applies exactly one anchored zoom after capture', () => {
  const guard = guardHarness();
  const from = viewer.indexOf("el.viewport.addEventListener('wheel'");
  const to = viewer.indexOf('\n    const touchViewportGestureController', from);
  assert.ok(from >= 0 && to > from);
  let listener;
  const zooms = [];
  vm.runInNewContext(viewer.slice(from, to), {
    el: { viewport: { clientHeight: 852, addEventListener: (_type, fn) => { listener = fn; } } },
    state: { prototypePlaybackActive: false },
    viewportZoomModifierActive: false,
    wheelGestureRequestsZoom,
    figmaWheelZoomFactor,
    queueViewportWheelZoom: (...args) => zooms.push(args),
  });
  const event = wheel({ ctrlKey: true, deltaY: -35, clientX: 700, clientY: 400 });
  guard(event);
  listener(event);
  assert.deepEqual(zooms.map(args => args.slice(0, 3)), [[700, 400, figmaWheelZoomFactor(-35)]]);
  assert.equal(zooms[0][3].keyboardZoom, false, 'browser-synthesized Ctrl pinch must retain its microtask camera path');
  assert.equal(event.propagationStopped, false);
});

test('the pinch guard is active before authentication and asynchronous editor bootstrap', () => {
  guardHarness();
  const guardPosition = html.indexOf('id="viewer-pinch-zoom-guard"');
  assert.ok(guardPosition < html.indexOf('src="./auth-gate.js"'));
  assert.ok(guardPosition < html.indexOf('src="./viewer-app.js'));
});
