import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/menus/carrier-store';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createMenuCarrierStore, floatingMenuPosition, menuPoint } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
class Target {
  listeners = new Map();
  addEventListener(kind, fn, capture = false) { const key = `${kind}:${!!capture}`; if (!this.listeners.has(key)) this.listeners.set(key, new Set()); this.listeners.get(key).add(fn); }
  removeEventListener(kind, fn, capture = false) { this.listeners.get(`${kind}:${!!capture}`)?.delete(fn); }
  emit(kind, event, capture = false) { for (const fn of this.listeners.get(`${kind}:${!!capture}`) || []) fn(event); }
  count() { return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0); }
}
class ElementNode extends Target {
  constructor(name = '') { super(); this.name = name; this.hidden = true; this.isConnected = true; this.attrs = new Map(); this.parent = null; this.rect = { left: 80, right: 110, top: 100, bottom: 130, width: 30 }; this.offsetWidth = 220; this.offsetHeight = 180; this.focused = 0;
    const classes = new Set(); this.classList = { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value) };
    this.style = { setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } };
  }
  setAttribute(name, value) { this.attrs.set(name, value); }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  removeAttribute(name) { this.attrs.delete(name); }
  getBoundingClientRect() { return this.rect; }
  contains(target) { for (let node = target; node; node = node.parent) if (node === this) return true; return false; }
  closest(selector) { for (let node = this; node; node = node.parent) if (selector.split(',').some(part => { const item = part.trim(); return item.startsWith('.') ? node.classList.contains(item.slice(1)) : item.startsWith('#') ? node.name === item.slice(1) : item.startsWith('[') ? node.attrs.has(item.slice(1, -1)) : false; })) return node; return null; }
  querySelector() { return this.item || null; }
  focus() { this.focused++; }
}
const originalNode = globalThis.Node, originalElement = globalThis.Element;
globalThis.Node = ElementNode; globalThis.Element = ElementNode;
process.on('exit', () => { globalThis.Node = originalNode; globalThis.Element = originalElement; });
function harness(t) {
  const document = new Target(), window = Object.assign(new Target(), { innerWidth: 1000, innerHeight: 800 });
  const context = new ElementNode('context'), floating = new ElementNode('floating'), trigger = new ElementNode('trigger'), card = new ElementNode('card'), input = new ElementNode('input');
  card.classList.add('file-card'); card.setAttribute('data-card-id', 'document-a'); trigger.setAttribute('data-filter-menu', 'sort');
  context.item = new ElementNode('context-item'); context.item.parent = context; floating.item = new ElementNode('floating-item'); floating.item.parent = floating;
  document.querySelectorAll = () => [card]; document.querySelector = () => input; document.activeElement = null;
  const calls = []; let modal = false;
  const host = { document, window, contextMenu: context, floatingMenu: floating, pageTitle: null,
    renderContext: (_node, model) => calls.push(['render-context', model]), releaseContext: () => calls.push('release-context'), renderFloating: kind => calls.push(['render-floating', kind]), releaseFloating: () => calls.push('release-floating'),
    changed: kind => calls.push(['changed', kind]), notificationsOpened: () => calls.push('notification-read'), modalOpen: () => modal };
  const store = createMenuCarrierStore(host); t.after(() => store.getState().dispose());
  return { state: () => store.getState(), document, window, context, floating, trigger, card, input, calls, modal(value) { modal = value; } };
}
const contextModel = { owner: 'document', id: 'document-a', title: 'A', items: [] };
test('opening a second menu retires the first owner, its DOM state and card highlight', t => {
  const h = harness(t); h.state().openContext(contextModel, { x: 990, y: 790 }, h.trigger);
  assert.equal(h.state().context.id, 'document-a'); assert.equal(h.context.hidden, false); assert.equal(h.context.style.left, '772px'); assert.equal(h.context.style.top, '612px'); assert.equal(h.card.classList.contains('is-menu-open'), true);
  h.state().openFloating('sort', h.trigger); assert.equal(h.state().context, null); assert.equal(h.context.hidden, true); assert.equal(h.card.classList.contains('is-menu-open'), false); assert.equal(h.state().floating.kind, 'sort'); assert.equal(h.floating.item.focused, 1);
  h.state().openContext({ ...contextModel, owner: 'project' }, { x: 20, y: 30 }, h.trigger); assert.equal(h.state().floating, null); assert.equal(h.floating.hidden, true); assert.equal(h.state().context.owner, 'project');
});
test('toggle, explicit dismiss and removed-trigger focus preserve one carrier lifetime', t => {
  const h = harness(t); h.state().openFloating('profile', h.trigger); assert.equal(h.trigger.getAttribute('aria-expanded'), 'true'); h.state().openFloating('profile', h.trigger);
  assert.equal(h.state().floating, null); assert.equal(h.trigger.getAttribute('aria-expanded'), 'false'); assert.equal(h.trigger.focused, 0);
  h.state().openFloating('profile', h.trigger); h.state().closeFloating(true); assert.equal(h.trigger.focused, 1);
  h.state().openContext(contextModel, { x: 10, y: 10 }, h.trigger); h.trigger.isConnected = false; h.state().closeContext(true); assert.equal(h.trigger.focused, 1);
});
test('notification available height and open refresh happen once per explicit open, then clear', t => {
  const h = harness(t); h.state().openFloating('notifications', h.trigger);
  assert.equal(h.floating.style['--notifications-available-height'], '660px'); assert.equal(h.calls.filter(value => value === 'notification-read').length, 1);
  h.state().openFloating('notifications', h.trigger); assert.equal(h.calls.filter(value => value === 'notification-read').length, 1); assert.equal(h.floating.style['--notifications-available-height'], undefined);
});
test('outside click dismisses; a trigger click or scrolling within the popup retains its anchor', t => {
  const h = harness(t); h.state().openFloating('sort', h.trigger);
  h.document.emit('click', { target: h.trigger }); assert.ok(h.state().floating);
  h.window.emit('scroll', { target: h.floating.item }, true); assert.ok(h.state().floating);
  h.window.emit('scroll', { target: new ElementNode('page') }, true); assert.equal(h.state().floating, null);
  h.state().openContext(contextModel, { x: 30, y: 40 }); h.document.emit('click', { target: h.context.item }); assert.ok(h.state().context); h.document.emit('click', { target: new ElementNode('outside') }); assert.equal(h.state().context, null);
});
test('typed search shortcut is modal-aware and Escape restores the current opener only', t => {
  const h = harness(t); h.state().openFloating('help', h.trigger); let prevented = 0;
  h.document.emit('keydown', { key: '/', ctrlKey: true, preventDefault() { prevented++; } }); assert.equal(prevented, 1); assert.equal(h.input.focused, 1); assert.equal(h.state().floating, null);
  h.modal(true); h.document.emit('keydown', { key: '/', ctrlKey: true, preventDefault() { prevented++; } }); assert.equal(prevented, 1);
  h.modal(false); h.state().openFloating('sort', h.trigger); h.document.emit('keydown', { key: 'Escape' }); assert.equal(h.state().floating, null); assert.equal(h.trigger.focused, 1);
});
test('disposal removes every native listener and prevents a remount from responding twice', t => {
  const h = harness(t); assert.equal(h.document.count(), 2); assert.equal(h.window.count(), 2); h.state().openFloating('sort', h.trigger); h.state().dispose();
  assert.equal(h.document.count(), 0); assert.equal(h.window.count(), 0); assert.equal(h.floating.hidden, true); assert.equal(h.state().floating, null);
  const count = h.calls.length; h.state().openFloating('sort', h.trigger); h.document.emit('click', { target: h.trigger }); h.window.emit('resize', {}); assert.equal(h.calls.length, count);
});
test('carrier placement preserves per-menu anchors and clamps overflowing viewport edges', () => {
  const rect = { left: 500, right: 540, top: 400, bottom: 440, width: 40 }, view = { width: 1000, height: 800 };
  assert.deepEqual(floatingMenuPosition('project-menu', rect, 200, 100, view), { left: 420, top: 452 });
  assert.deepEqual(floatingMenuPosition('team-title-menu', rect, 200, 100, view, 300), { left: 310, top: 444 });
  assert.deepEqual(floatingMenuPosition('tag-filter', rect, 200, 100, view), { left: 340, top: 446 });
  assert.deepEqual(floatingMenuPosition('help', rect, 200, 100, view), { left: 342, top: 290 });
  assert.deepEqual(menuPoint(-50, -20, 1200, 900, view), { left: 8, top: 8 });
});

test('React Help carrier owns its aria/class state while dismissal still returns focus', t => {
  const h = harness(t), helpRoot = new ElementNode('files-help-root'); h.trigger.parent = helpRoot;
  h.trigger.setAttribute('aria-expanded', 'react-owned'); h.state().openFloating('help', h.trigger);
  assert.equal(h.trigger.getAttribute('aria-expanded'), 'react-owned'); assert.equal(h.trigger.classList.contains('is-open'), false);
  h.state().closeFloating(true); assert.equal(h.trigger.getAttribute('aria-expanded'), 'react-owned'); assert.equal(h.trigger.focused, 1);
});
