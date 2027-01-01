import assert from 'node:assert/strict';
import test from 'node:test';
import { createInspectorReactIslandController } from './inspector-react-island-controller.js';

// A structural DOM double, deliberately without HTML parsing or serialization.
// Browser focus/pointer-capture behavior remains a mounted integration gate.
class Element {
  constructor(attributes = {}, classes = []) {
    this.values = new Map(Object.entries(attributes));
    this.children = [];
    this.parentElement = null;
    this.moves = 0;
    this.classList = { contains: name => classes.includes(name) };
  }
  get childNodes() { return this.children; }
  get attributes() { return [...this.values].map(([name, value]) => ({ name, value })); }
  getAttribute(name) { return this.values.get(name) ?? null; }
  hasAttribute(name) { return this.values.has(name); }
  setAttribute(name, value) { this.values.set(name, String(value)); }
  removeAttribute(name) { this.values.delete(name); }
  contains(node) { return !!node && (node === this || this.children.some(child => child.contains(node))); }
  appendChild(node) {
    node.remove(); this.children.push(node); node.parentElement = this; node.moves++;
    return node;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter(child => child !== this);
    this.parentElement = null;
  }
  get outerHTML() { throw Error('React child serialization is forbidden'); }
  set innerHTML(value) { throw Error(`React child writing is forbidden: ${value}`); }
}
const slot = (extra = {}) => new Element({ 'data-inspector-react-slot': 'position', style: 'display:contents', ...extra });
function harness() {
  const frame = new Element(), body = frame.appendChild(new Element()), parking = frame.appendChild(new Element({ hidden: '', inert: '' }));
  const host = parking.appendChild(new Element({ id: 'editor-inspector-position-root' }));
  const section = host.appendChild(new Element({ 'data-design-section': 'position' }));
  const input = section.appendChild(new Element()); input.value = '12 +'; input.composing = true; input.pointerCapture = 7;
  const panel = body.appendChild(new Element({}, ['design-panel']));
  const position = panel.appendChild(slot());
  const calls = []; let cancel = () => {};
  const controller = createInspectorReactIslandController({ body, parking, sections: [{ key: 'position', host,
    cancel() { calls.push(['cancel', host.parentElement]); return cancel(); },
    publish(visible) { calls.push(['publish', visible]); },
  }] });
  return { frame, body, parking, host, section, input, panel, position, calls, controller, onCancel(fn) { cancel = fn; } };
}

test('one persistent host attaches without touching React content and repeat publication makes no DOM move', () => {
  const h = harness(); assert.equal(h.controller.sync(), true);
  assert.equal(h.host.parentElement, h.position); assert.equal(h.controller.isAttached('position'), true);
  const moves = h.host.moves;
  for (let i = 0; i < 20; i++) h.controller.sync();
  assert.equal(h.host.moves, moves); assert.equal(h.input.value, '12 +');
  assert.equal(h.input.composing, true); assert.equal(h.input.pointerCapture, 7);
  assert.deepEqual(h.calls.filter(call => call[0] === 'cancel'), []);
});

test('Page panels retain the same opaque direct-child slot contract as selected-layer panels', () => {
  const h = harness();h.panel.classList = { contains: name => name === 'design-page-panel' };
  assert.equal(h.controller.sync(), true);const moves = h.host.moves;
  assert.equal(h.controller.sync(), true);assert.equal(h.host.moves, moves);
  assert.equal(h.input.value, '12 +');assert.equal(h.controller.isAttached('position'), true);
  assert.equal(h.controller.beforeRemove(h.panel), true);assert.equal(h.host.parentElement, h.parking);
});

test('keyed Position reconciliation compares native attributes only and keeps the same actual section/input', () => {
  const h = harness(); h.controller.sync();
  h.position.setAttribute('data-old', 'remove');
  const incoming = slot({ 'data-new': 'keep' });
  assert.equal(h.controller.sectionKey(h.position), 'position');
  assert.equal(h.controller.retainSlot(h.position, incoming), h.position);
  assert.equal(h.position.getAttribute('data-old'), null);
  assert.equal(h.position.getAttribute('data-new'), 'keep');
  assert.equal(h.host.children[0], h.section); assert.equal(h.section.children[0], h.input);
  assert.equal(h.host.parentElement, h.position);
  assert.equal(h.controller.retainSlot(new Element({ 'data-design-section': 'fill' }), new Element()), null);
});

test('a neighboring section replacement cannot cancel, park, replace or serialize Position', () => {
  const h = harness(); h.controller.sync(); const moves = h.host.moves;
  const fill = h.panel.appendChild(new Element({ 'data-design-section': 'fill' }));
  assert.equal(h.controller.beforeRemove(fill), true); fill.remove();
  h.panel.appendChild(new Element({ 'data-design-section': 'fill' })); h.controller.sync();
  assert.equal(h.host.moves, moves); assert.equal(h.calls.some(call => call[0] === 'cancel'), false);
});

test('destructive route change cancels with old connected owner, parks before removal and reuses host on return', () => {
  const h = harness(); h.controller.sync(); let oldOwner = 'selection-a';
  h.onCancel(() => { assert.equal(oldOwner, 'selection-a'); assert.equal(h.body.contains(h.input), true); });
  assert.equal(h.controller.beforeRemove(h.body), true);
  assert.equal(h.host.parentElement, h.parking); assert.equal(h.body.contains(h.input), false);
  oldOwner = 'page'; h.panel.remove(); h.body.appendChild(new Element({}, ['design-page-panel'])); h.controller.sync();
  assert.equal(h.controller.isAttached('position'), false); assert.deepEqual(h.calls.at(-1), ['publish', false]);
  h.body.children[0].remove(); const newPanel = h.body.appendChild(new Element({}, ['design-panel']));
  const newSlot = newPanel.appendChild(slot()); h.controller.sync();
  assert.equal(h.host.parentElement, newSlot); assert.equal(h.section.children[0], h.input);
  assert.equal(h.calls.filter(call => call[0] === 'cancel').length, 1);
});

test('ordinary Page sections keep native keys and a nested fake slot cannot expose Position', () => {
  const h = harness(); h.panel.remove(); const page = h.body.appendChild(new Element({}, ['design-page-panel']));
  const pageSection = page.appendChild(new Element({ 'data-design-page-section': 'background' })); pageSection.appendChild(slot());
  assert.equal(h.controller.sectionKey(pageSection, 'data-design-page-section'), 'background');
  h.controller.sync(); assert.equal(h.host.parentElement, h.parking); assert.deepEqual(h.calls.at(-1), ['publish', false]);
  assert.equal(h.controller.sectionKey(new Element({ 'data-inspector-react-slot': 'unregistered' })), '');
});

test('duplicate declared slots fail closed and do not create a second React section', () => {
  const h = harness(); h.controller.sync(); h.panel.appendChild(slot());
  assert.throws(() => h.controller.sync(), /unique direct children/);
  assert.equal(h.host.parentElement, h.parking); assert.equal(h.controller.isAttached('position'), false);
  assert.equal(h.host.children.length, 1); assert.deepEqual(h.calls.at(-1), ['publish', false]);
});

test('incoming slot content or duplicate semantic Position identity is rejected before replacement', () => {
  const h = harness(); h.controller.sync();
  const invalid = slot(); invalid.appendChild(new Element());
  assert.throws(() => h.controller.retainSlot(h.position, invalid), /empty native declarations/);
  assert.throws(() => h.controller.retainSlot(h.position, slot({ 'data-design-section': 'position' })), /empty native declarations/);
  assert.equal(h.host.parentElement, h.position);
});

test('synchronous cancellation publication cannot reenter destructive removal or reattach a retiring host', () => {
  const h = harness(); h.controller.sync();
  h.onCancel(() => { assert.equal(h.controller.beforeRemove(h.body), false); assert.equal(h.controller.sync(), false); });
  assert.equal(h.controller.beforeRemove(h.body), true);
  assert.equal(h.host.parentElement, h.parking); assert.equal(h.calls.filter(call => call[0] === 'cancel').length, 1);
});

test('first attachment rejects native content smuggled inside a declared empty slot', () => {
  const h = harness(); h.position.appendChild(new Element());
  assert.throws(() => h.controller.sync(), /unique direct children/);
  assert.equal(h.host.parentElement, h.parking); assert.deepEqual(h.calls.at(-1), ['publish', false]);
});

test('failed cancellation aborts native removal while keeping the owned editor connected', () => {
  const h = harness(); h.controller.sync(); h.onCancel(() => { throw Error('rollback failed'); });
  assert.throws(() => h.controller.beforeRemove(h.body), /rollback failed/);
  assert.equal(h.host.parentElement, h.position);
  h.onCancel(() => {}); assert.equal(h.controller.beforeRemove(h.body), true);
});

test('delegates identify actual island descendants, including outgoing disconnected ancestors, without matching native lookalikes', () => {
  const h = harness(); h.controller.sync();
  assert.equal(h.controller.ownsTarget(h.input), true); assert.equal(h.controller.ownsTarget(h.host), true);
  assert.equal(h.controller.ownsTarget(new Element({ 'data-design-section': 'position' })), false);
  h.panel.remove(); assert.equal(h.controller.ownsTarget(h.input), true);
  assert.equal(h.controller.dispose(), true); assert.equal(h.host.parentElement, h.parking);
  assert.equal(h.controller.dispose(), false); assert.equal(h.controller.sync(), false);
});

test('registration rejects parking inside the native writer and duplicate host identity', () => {
  const h = harness();
  assert.throws(() => createInspectorReactIslandController({ body: h.frame, parking: h.parking, sections: [] }), /outside/);
  const owner = { key: 'position', host: h.host, cancel() {}, publish() {} };
  assert.throws(() => createInspectorReactIslandController({ body: h.body, parking: h.parking, sections: [owner, { ...owner, key: 'other' }] }), /unique/);
});


test('a publishing writer cancellation veto keeps the connected host and prevents unavailable publication', () => {
 const h = harness();h.controller.sync();h.calls.length=0;const moves=h.host.moves;
 h.onCancel(()=>false);
 assert.equal(h.controller.beforeRemove(h.body),false);assert.equal(h.host.parentElement,h.position);
 h.position.remove();
 assert.equal(h.controller.sync(),false);assert.equal(h.host.parentElement,h.position);assert.equal(h.host.moves,moves);
 assert.equal(h.controller.dispose(),false);assert.equal(h.host.parentElement,h.position);
 assert.equal(h.calls.some(call=>call[0]==='publish'),false);
 h.onCancel(()=>true);assert.equal(h.controller.sync(),true);assert.equal(h.host.parentElement,h.parking);
 assert.equal(h.controller.dispose(),true);
});
