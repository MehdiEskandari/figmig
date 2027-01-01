import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectorResizeController } from './inspector-resize-controller.js';

function harness() {
  const events = [], callbacks = new Map(); let frameId = 0, generation = 0, enabled = true, afterApply, afterPersist, beforeGeometry;
  const state = { inspectorWidth: 280, sidebarWidth: 300, viewport: { panX: 60, panY: 40, scale: 1.25 }, document: { node: { x: 12, y: 23, width: 80, height: 40 } } };
  const style = { width: 280 }, bounds = { min: 241, max: 500 }, stage = () => ({ left: 20 + (style.width - 280) / 2, top: 10 + (style.width - 280) / 4 }), insets = () => ({ left: style.width / 10, top: style.width / 20 });
  const anchor = () => ({ x: stage().left + insets().left + state.viewport.panX + 112 * state.viewport.scale, y: stage().top + insets().top + state.viewport.panY + 84 * state.viewport.scale });
  const controller = createInspectorResizeController({ state, el: { appRoot: {}, sceneStage: { getBoundingClientRect: () => { beforeGeometry?.(); return stage(); } } },
    normalizedInspectorWidth(value, sidebarWidth) { events.push(['normalize', value, sidebarWidth]); return Math.round(Math.max(bounds.min, Math.min(bounds.max, value))); },
    applyAsideLayout(options) { events.push(['apply', options.clampState]); if (options.clampState) state.inspectorWidth = Math.round(Math.max(bounds.min, Math.min(bounds.max, state.inspectorWidth))); style.width = state.inspectorWidth; afterApply?.(); },
    canvasChromeInsets: insets,
    preserveViewportScreenPosition(before, after, previousInsets, nextInsets) { events.push(['preserve']); state.viewport.panX += before.left + previousInsets.left - after.left - nextInsets.left; state.viewport.panY += before.top + previousInsets.top - after.top - nextInsets.top; },
    persistSidebarUiPrefs() { events.push(['persist', state.inspectorWidth]); afterPersist?.(); }, renderCanvas(value) { events.push(['render', value]); }, canResize: () => enabled,
    requestFrame(callback) { events.push(['request']); callbacks.set(++frameId, callback); return frameId; }, cancelFrame(id) { events.push(['cancel-frame', id]); callbacks.delete(id); },
  });
  return { state, style, bounds, events, callbacks, controller, anchor, context: () => { const owner = generation; return { isCurrent: () => owner === generation }; }, retire: () => generation++, disable: () => { enabled = false; },
    onApply: value => { afterApply = value; }, onPersist: value => { afterPersist = value; }, onGeometry: value => { beforeGeometry = value; }, flush: () => { const pending = [...callbacks.values()]; callbacks.clear(); for (const callback of pending) callback(); } };
}
const calls = (h, name) => h.events.filter(event => event[0] === name);
const near = (value, expected) => { for (const key of ['x', 'y']) assert.ok(Math.abs(value[key] - expected[key]) < 1e-9, `${key} remains at the same client point`); };

test('numeric Inspector preview keeps native geometry and screen anchor while coalescing actual render work', () => {
  const h = harness(), anchor = h.anchor(), document = structuredClone(h.state.document), context = h.context();
  assert.equal(h.controller.resize(364.4, 'preview', context), true); assert.equal(h.state.inspectorWidth, 364); near(h.anchor(), anchor);
  assert.equal(h.controller.resize(400, 'preview', context), true); near(h.anchor(), anchor); assert.equal(h.state.viewport.scale, 1.25); assert.deepEqual(h.state.document, document);
  assert.equal(calls(h, 'request').length, 1); assert.equal(calls(h, 'render').length, 0); assert.equal(calls(h, 'persist').length, 0); assert.deepEqual(calls(h, 'apply'), [['apply', false], ['apply', false]]);
  h.flush(); assert.deepEqual(calls(h, 'render'), [['render', false]]);
});

test('commit cancels pending preview paint, preserves camera, persists once and renders the terminal layout', () => {
  const h = harness(), context = h.context(), anchor = h.anchor(); h.controller.resize(380, 'preview', context);
  assert.equal(h.controller.resize(380, 'commit', context), true); near(h.anchor(), anchor); assert.equal(h.callbacks.size, 0);
  assert.deepEqual(calls(h, 'persist'), [['persist', 380]]); assert.deepEqual(calls(h, 'render'), [['render', false]]); assert.deepEqual(calls(h, 'apply'), [['apply', false], ['apply', true]]);
  h.flush(); assert.equal(calls(h, 'render').length, 1, 'A canceled preview RAF cannot render after terminal work');
});

test('cancel restores the captured width and camera even after resizing capability is withdrawn', () => {
  const h = harness(), context = h.context(), anchor = h.anchor(); h.controller.resize(370, 'preview', context); h.disable();
  assert.equal(h.controller.resize(400, 'preview', context), false); assert.equal(h.controller.resize(400, 'commit', context), false);
  assert.equal(h.controller.resize(280, 'cancel', context), true); assert.equal(h.state.inspectorWidth, 280); near(h.anchor(), anchor);
  assert.deepEqual(calls(h, 'persist'), [['persist', 280]]); assert.equal(h.callbacks.size, 0); assert.equal(calls(h, 'render').length, 1);
});

test('all phases use current native numeric bounds and preserve other document/width ownership', () => {
  const h = harness(), context = h.context(); h.controller.resize(1000, 'preview', context); assert.equal(h.state.inspectorWidth, 500);
  h.bounds.min = 320; assert.equal(h.controller.resize(280, 'cancel', context), true); assert.equal(h.state.inspectorWidth, 320); assert.equal(h.state.sidebarWidth, 300);
  assert.ok(!Object.hasOwn(h.state, 'asideResize')); assert.ok(!Object.hasOwn(h.state, 'inspectorTab'));
});

test('invalid intents, absent current capability and retired scope are rejected before reads or mutation', () => {
  const h = harness(), context = h.context();
  for (const value of [NaN, Infinity, -Infinity, '340', undefined]) assert.equal(h.controller.resize(value, 'preview', context), false);
  assert.equal(h.controller.resize(340, 'invented', context), false); assert.equal(h.controller.resize(340, 'preview', null), false);
  h.retire(); for (const phase of ['preview', 'commit', 'cancel']) assert.equal(h.controller.resize(340, phase, context), false);
  assert.deepEqual(h.events, []); assert.equal(h.state.inspectorWidth, 280);
});

test('retired preview render cannot paint a replacement context and a current subsequent preview owns the one RAF', () => {
  const h = harness(); h.controller.resize(320, 'preview', h.context()); h.retire(); h.flush(); assert.equal(calls(h, 'render').length, 0);
  h.controller.resize(340, 'preview', h.context()); h.retire(); h.controller.resize(360, 'preview', h.context()); h.flush(); assert.deepEqual(calls(h, 'render'), [['render', false]]);
});

test('reentrant scope change at geometry/read/layout boundary fences later mutation, compensation and publication', () => {
  const before = harness(); before.onGeometry(() => before.retire()); assert.equal(before.controller.resize(330, 'preview', before.context()), false); assert.equal(before.state.inspectorWidth, 280); assert.equal(calls(before, 'apply').length, 0);
  const during = harness(); during.onApply(() => during.retire()); assert.equal(during.controller.resize(330, 'commit', during.context()), false);
  assert.equal(calls(during, 'preserve').length, 0); assert.equal(calls(during, 'persist').length, 0); assert.equal(calls(during, 'render').length, 0);
  const persisted = harness(); persisted.onPersist(() => persisted.retire()); persisted.controller.resize(330, 'commit', persisted.context()); assert.equal(calls(persisted, 'persist').length, 1); assert.equal(calls(persisted, 'render').length, 0);
});

test('dispose cancels the only pending frame and permanently rejects stale terminal events', () => {
  const h = harness(), context = h.context(); h.controller.resize(330, 'preview', context); h.controller.dispose(); assert.equal(h.callbacks.size, 0);
  for (const phase of ['preview', 'commit', 'cancel']) assert.equal(h.controller.resize(280, phase, context), false);
  h.flush(); assert.equal(calls(h, 'render').length, 0); assert.equal(calls(h, 'persist').length, 0);
});
