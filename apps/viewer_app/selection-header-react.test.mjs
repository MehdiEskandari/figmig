import assert from 'node:assert/strict';
import test from 'node:test';
import { headerHarness } from './viewer-app/react-chrome-test-support.mjs';

const trigger = () => ({
  isConnected: true, closest: () => null,
  getBoundingClientRect: () => ({ left: 20, right: 80, top: 100, bottom: 128 }),
});
const menuPorts = {
  closeNativeMenus() {},
  menuLayout: (_kind, rect) => ({ left: rect.left, top: rect.bottom, width: 220 }),
};

test('generic selection routes the More menu through the current connected trigger', async t => {
  const calls = [], node = { name: '<custom>' }, anchor = trigger();
  const h = headerHarness({
    node, ports: { route: () => 'generic', kindLabel: () => 'Layer', kindIcon: () => 'move',
      menuOpen: () => false, readySupported: () => false },
    commands: { action: (name, selected, target) => calls.push({ name, selected, target }) },
  });
  t.after(h.disconnect);
  assert.match(h.markup(), /&lt;custom&gt;/);
  assert.match(h.markup(), /aria-label="More actions"[^>]+data-design-action="open-selection-actions"/);
  assert.doesNotMatch(h.markup(), /Copy to .* Slides|aria-label="Code view"|aria-label="Selection tools"/);
  const command = { kind: 'action', action: 'open-selection-actions' };
  assert.equal(await h.state().run(command, h.state().version, { isConnected: false }), false);
  assert.equal(await h.state().run(command, h.state().version, anchor), true);
  assert.deepEqual(calls, [{ name: command.action, selected: node, target: anchor }]);
});

test('selection changes retire a pending flatten and reject commands captured for the old selection', async t => {
  let operation, release;
  const h = headerHarness({ commands: {
    flatten(_node, value) { operation = value; return new Promise(resolve => { release = resolve; }); },
    action: () => assert.fail('obsolete selection reached the native command'),
  } });
  t.after(h.disconnect);
  const version = h.state().version;
  const pending = h.state().run({ kind: 'flatten' }, version);
  assert.equal(h.state().pending, true);
  assert.equal(operation.isCurrent(), true);
  h.context.selectionKey = 'other';
  h.state().publish();
  assert.equal(operation.signal.aborted, true);
  assert.equal(operation.isCurrent(), false);
  assert.equal(h.state().pending, false);
  release(false);
  assert.equal(await pending, false);
  assert.equal(await h.state().run({ kind: 'action', action: 'create-component' }, version), false);
});

test('mask listbox starts at the active option and retires when permission changes', async t => {
  const writes = [];
  const h = headerHarness({
    node: { mask: true }, scope: { maskActive: true },
    ports: { maskValue: () => 'VECTOR', maskLabel: () => 'Vector',
      maskOptions: () => [{value: 'ALPHA', label: 'Alpha'}, {value: 'VECTOR', label: 'Vector'}] },
    commands: { ...menuPorts, maskType: value => writes.push(value) },
  });
  t.after(h.disconnect);
  assert.equal(h.state().openMenu('mask-type', trigger(), h.state().version), true);
  assert.equal(h.state().menu.index, 1);
  assert.match(h.markup(), /role="combobox"[^>]*aria-expanded="true"[^>]*aria-controls="design-select-menu-mask-type"/);
  const previous = h.state().menu.sequence;
  h.context.editable = false;
  h.state().publish();
  assert.equal(h.state().menuCurrent(previous), false);
  assert.equal(h.state().menu, null);
  assert.equal(await h.state().run({ kind: 'mask-type', value: 'ALPHA' }, h.state().version), false);
  assert.deepEqual(writes, []);
});
