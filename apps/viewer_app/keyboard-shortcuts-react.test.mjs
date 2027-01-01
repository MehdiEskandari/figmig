import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
async function load(relative) {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL(relative, import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}
const [{ createKeyboardShortcutsStore }, data, policy] = await Promise.all([load('./src/features/keyboard-shortcuts/store.ts'), load('./src/features/keyboard-shortcuts/data.ts'), load('./src/features/keyboard-shortcuts/policy.ts')]);
const { createKeyboardShortcutsReactAdapter } = await import('./viewer-app/keyboard-shortcuts-react-adapter.js');
function clock() {
  let time = 1000, sequence = 0; const jobs = new Map();
  return { now: () => time, setTimeout(callback, delay) { const id = ++sequence; jobs.set(id, { time: time + delay, callback }); return id; }, clearTimeout: id => jobs.delete(id), pending: () => jobs.size,
    tick(duration) { const until = time + duration; let count = 0; while (true) { const next = [...jobs].filter(([, job]) => job.time <= until).sort((a, b) => a[1].time - b[1].time || a[0] - b[0])[0]; if (!next) break; assert.ok(++count < 1000); jobs.delete(next[0]); time = next[1].time; next[1].callback(); } time = until; } };
}
const key = (code, options = {}) => ({ key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code, code, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, target: null, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.propagationStopped = true; }, ...options });
function harness(options = {}) {
  const timer = clock(), writes = [], calls = [], marks = new WeakMap();
  const storage = { getItem: () => options.saved || null, setItem: (name, value) => { if (options.storageFails) throw Error('unavailable'); writes.push([name, value]); } };
  const store = createKeyboardShortcutsStore({ ...timer, storage });
  const engine = { closeOtherMenus: () => calls.push('close-peers'), restoreHelpFocus: () => calls.push('help-focus'), isEditableTarget: () => !!options.editable, shortcutCommand: () => options.command || 'fixture.command', markFeedbackEvent: (event, commandId) => marks.set(event, { commandId }) };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), timer, writes, calls, marks, engine };
}
test('typed drawer catalog preserves thirteen tabs,126 rows,eight categories and eighteen measured layouts', () => {
  assert.deepEqual(data.KEYBOARD_SHORTCUT_TABS.map(tab => tab.id), ['essential', 'tools', 'view', 'zoom', 'text', 'shape', 'selection', 'cursor', 'edit', 'transform', 'arrange', 'components', 'layout']);
  const rows = data.KEYBOARD_SHORTCUT_TABS.flatMap(policy.keyboardShortcutRowsForTab);
  assert.equal(rows.length, 126); assert.equal(new Set(rows.map(row => row.rowId)).size, 126);
  assert.equal(data.KEYBOARD_SHORTCUT_TABS.flatMap(tab => tab.columns || []).flat().filter(item => item.type === 'category').length, 8);
  assert.equal(data.KEYBOARD_SHORTCUT_LAYOUT_CHOICES.length, 18);
  assert.equal(data.KEYBOARD_SHORTCUT_LAYOUTS.every(layout => layout.rows.length === 5 && layout.rows.flat().every(key => Number.isFinite(key.width))), true);
});
test('closed/unready drawers issue no commands or feedback and disposal cancels the session', () => {
  const timer = clock(), store = createKeyboardShortcutsStore({ ...timer, storage: null });
  store.getState().openPanel(); store.getState().captureKeydown(key('KeyV')); assert.equal(store.getState().open, false);
  assert.equal(store.getState().feedbackForLabel('tools', 'Move tool'), false);
  const h = harness(); h.state().openPanel({ tabId: 'tools' }); h.state().captureKeydown(key('KeyV')); h.state().disconnect(); h.timer.tick(9999);
  assert.equal(h.state().ready, false); assert.equal(h.state().learned.size, 0); assert.equal(h.timer.pending(), 0);
});
test('open focuses the requested target; tabs retain progress while close resets the practice session', () => {
  const h = harness(); h.state().openPanel({ tabId: 'tools', focus: 'tab' });
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().focus.id, 'tools');
  h.state().feedbackForLabel('tools', 'Move tool'); const learned = h.state().learned;
  h.state().selectTab('layout', { focusTab: true }); h.state().selectTab('tools'); assert.equal(h.state().learned, learned);
  h.state().close({ focusTrigger: true }); assert.equal(h.state().tab, 'essential'); assert.equal(h.state().learned.size, 0); assert.equal(h.calls.at(-1), 'help-focus');
  h.state().openPanel({ tabId: 'layout', focus: 'picker' }); assert.equal(h.state().focus.target, 'picker'); assert.equal(h.state().feedback, null);
});
test('tab navigation wraps and layout option navigation never changes the selected layout until a command', () => {
  const h = harness(); h.state().openPanel(); h.state().navigateTab('ArrowLeft'); assert.equal(h.state().tab, 'layout');
  h.state().navigateTab('ArrowRight'); assert.equal(h.state().tab, 'essential'); h.state().navigateTab('End');
  h.state().toggleLayout(true); const original = h.state().layoutId;
  h.state().navigateLayout('End'); assert.equal(h.state().layoutFocused, 'UNKNOWN'); assert.equal(h.state().layoutId, original);
  h.state().navigateLayout('ArrowDown'); assert.equal(h.state().layoutFocused, data.KEYBOARD_SHORTCUT_LAYOUT_CHOICES[0].id);
  h.state().selectLayout('missing'); assert.equal(h.state().layoutOpen, true);
  h.state().selectLayout('UNKNOWN'); assert.equal(h.state().layoutOpen, false); assert.equal(h.state().focus.target, 'picker'); assert.equal(h.writes[0][1], 'UNKNOWN');
});
test('layout persistence validates saved identifiers and tolerates blocked storage', () => {
  assert.equal(harness({ saved: 'not-a-layout' }).state().layoutId, 'US_QWERTY');
  assert.equal(harness({ saved: 'UNKNOWN' }).state().layoutId, 'UNKNOWN');
  const h = harness({ storageFails: true }); h.state().openPanel({ tabId: 'layout' }); h.state().selectLayout('UNKNOWN');
  assert.equal(h.state().layoutId, 'UNKNOWN'); assert.deepEqual(h.writes, []);
});
test('reserved prototype names cannot enter persisted layout or tab state', () => {
  for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    const h = harness({ saved: name }); assert.equal(h.state().layoutId, 'US_QWERTY');
    h.state().openPanel({ tabId: 'layout' }); h.state().toggleLayout(true); h.state().selectLayout(name); h.state().focusLayout(name);
    assert.equal(h.state().layoutId, 'US_QWERTY'); assert.equal(h.state().layoutFocused, 'US_QWERTY'); assert.equal(h.state().layoutOpen, true); assert.deepEqual(h.writes, []);
    h.state().selectTab(name); assert.equal(h.state().tab, 'essential');
    h.state().openPanel({ tabId: name }); assert.equal(h.state().tab, 'essential');
  }
  assert.equal(Object.getPrototypeOf(data.KEYBOARD_SHORTCUT_LAYOUT_LOOKUP), null);
  assert.equal(Object.getPrototypeOf(data.KEYBOARD_SHORTCUT_TAB_LOOKUP), null);
});
test('drawer Escape consumes the canvas command before dismissal while editable or already-owned events remain untouched', () => {
  const h = harness(); h.state().openPanel(); const event = key('Escape');
  assert.equal(h.state().closeForEscape(event), true); assert.equal(event.defaultPrevented, true); assert.equal(event.propagationStopped, true);
  assert.equal(h.state().open, false); assert.equal(h.calls.at(-1), 'help-focus');
  for (const event of [key('Escape', { defaultPrevented: true }), key('KeyV')]) {
    h.state().openPanel(); assert.equal(h.state().closeForEscape(event), false); assert.equal(h.state().open, true);
  }
  const editable = harness({ editable: true }); editable.state().openPanel(); const inline = key('Escape');
  assert.equal(editable.state().closeForEscape(inline), false); assert.equal(editable.state().open, true); assert.equal(inline.defaultPrevented, false);
});
test('Escape priority ignores hidden surfaces and yields to visible peers outside the drawer', async () => {
  const { hasVisibleShortcutEscapePeer } = await load('./src/features/keyboard-shortcuts/escape-policy.ts');
  const element = (options = {}) => ({ getClientRects: () => options.collapsed ? [] : [{}], closest: () => options.hidden ? {} : null, ...options });
  const ownPicker = element(), hidden = element({ hidden: true }), collapsed = element({ collapsed: true }), invisible = element({ visibility: 'hidden' }), peer = element();
  const panel = { contains: candidate => candidate === ownPicker };
  const documentRef = nodes => ({ querySelectorAll: () => nodes, defaultView: { getComputedStyle: element => ({ visibility: element.visibility || 'visible' }) } });
  assert.equal(hasVisibleShortcutEscapePeer(panel, documentRef([ownPicker, hidden, collapsed, invisible])), false);
  assert.equal(hasVisibleShortcutEscapePeer(panel, documentRef([ownPicker, peer])), true);
});
test('real shortcut events get one engine command annotation without executing the command in UI state', () => {
  const h = harness(); h.state().openPanel({ tabId: 'tools' }); const event = key('KeyV'); h.state().captureKeydown(event);
  assert.deepEqual(h.marks.get(event), { commandId: 'fixture.command' }); assert.equal(event.defaultPrevented, true); assert.equal(h.state().feedback, null);
  h.timer.tick(0); assert.equal(h.state().feedback.mode, 'first'); assert.equal(h.state().learned.size, 1); assert.deepEqual(h.calls, ['close-peers']);
});
test('paste keeps the browser default for clipboard ingress while editable fields do not receive practice feedback', () => {
  const h = harness({ command: 'clipboard.paste' }); h.state().openPanel({ tabId: 'edit' }); const paste = key('KeyV', { metaKey: true });
  h.state().captureKeydown(paste); assert.equal(paste.defaultPrevented, false); assert.deepEqual(h.marks.get(paste), { commandId: 'clipboard.paste' });
  h.timer.tick(0); assert.equal(h.state().learned.size, 1);
  const editable = harness({ editable: true }); editable.state().openPanel({ tabId: 'edit' }); const other = key('KeyV', { metaKey: true });
  editable.state().captureKeydown(other); editable.timer.tick(0); assert.equal(other.defaultPrevented, false); assert.equal(editable.marks.has(other), false); assert.equal(editable.state().learned.size, 0);
});
test('queued event feedback is fenced after close/reopen,tab changes and engine replacement', () => {
  for (const retire of [h => { h.state().close(); h.state().openPanel({ tabId: 'tools' }); }, h => h.state().selectTab('view'), h => { h.state().selectTab('view'); h.state().selectTab('tools'); }, h => { h.state().connect(h.engine); h.state().openPanel({ tabId: 'tools' }); }]) {
    const h = harness(); h.state().openPanel({ tabId: 'tools' }); h.state().captureKeydown(key('KeyV')); retire(h); h.timer.tick(5000); assert.equal(h.state().learned.size, 0); assert.equal(h.state().feedback, null);
  }
});
test('tab transitions retire pending feedback and completion waves while preserving learned progress', () => {
  for (const changeTab of [h => h.state().selectTab('tools'), h => h.state().openPanel({ tabId: 'tools' })]) {
    const h = harness(); h.state().openPanel();
    for (const row of policy.keyboardShortcutRowsForTab(data.KEYBOARD_SHORTCUT_TAB_LOOKUP.essential)) h.state().feedbackForLabel('essential', row.item.label);
    assert.ok(h.timer.pending() > 0); const learned = h.state().learned;
    changeTab(h); assert.equal(h.state().feedback, null); assert.equal(h.timer.pending(), 0); assert.equal(h.state().learned, learned);
    h.state().selectTab('essential'); h.timer.tick(9999);
    assert.equal(h.state().feedback, null); assert.equal(h.state().completed.size, 0); assert.equal(h.state().learned.size, 3);
  }
});
test('first/repeat feedback timings preserve learned style and monotonically restart key animations', () => {
  const h = harness(); h.state().openPanel({ tabId: 'tools' }); const event = key('KeyV');
  h.state().captureKeydown(event); h.timer.tick(0); const first = h.state().feedback;
  assert.equal(policy.keyboardShortcutRowPresentation(first.rowId, h.state().learned, first).learned, false);
  h.timer.tick(1124); assert.equal(h.state().feedback, null); assert.equal(h.state().learned.size, 1);
  h.state().captureKeydown(key('KeyV')); h.timer.tick(0); const repeat = h.state().feedback;
  assert.equal(repeat.mode, 'repeat'); assert.ok(repeat.nonce > first.nonce);
  assert.equal(policy.keyboardShortcutRowPresentation(repeat.rowId, h.state().learned, repeat).learned, true);
  h.timer.tick(324); assert.equal(h.state().feedback, null); assert.equal(h.timer.pending(), 0);
});
test('learning every row completes a tab once with measured wave delays and session-only progress', () => {
  const h = harness(); h.state().openPanel();
  for (const row of policy.keyboardShortcutRowsForTab(data.KEYBOARD_SHORTCUT_TAB_LOOKUP.essential)) assert.equal(h.state().feedbackForLabel('essential', row.item.label), true);
  h.timer.tick(1132); const complete = h.state().feedback;
  assert.equal(complete.type, 'tab-complete'); assert.equal(h.state().completed.has('essential'), true);
  assert.deepEqual(complete.rows.map(row => row.rowDelay), [0, 90, 180]);
  assert.equal(policy.keyboardShortcutRowPresentation(complete.rows[1].rowId, h.state().learned, complete).baseKeyDelay, 90);
  h.timer.tick(828); assert.equal(h.state().feedback, null);
  h.state().close(); h.state().openPanel(); h.timer.tick(5000); assert.equal(h.state().completed.size, 0); assert.equal(h.state().learned.size, 0);
});
test('modifier-only practice is recorded by actual gesture owners instead of modifier keydown', () => {
  const h = harness(); h.state().openPanel({ tabId: 'cursor' }); h.state().captureKeydown(key('AltLeft', { key: 'Alt', altKey: true })); h.timer.tick(0);
  assert.equal(h.state().learned.size, 0); assert.equal(h.state().feedbackForLabel('cursor', 'Measure to selection'), true);
  const first = h.state().feedback; assert.equal(h.state().feedbackForLabel('cursor', 'Measure to selection'), true); assert.equal(h.state().feedback, first);
  assert.equal(h.state().feedbackForLabel('tools', 'Move tool'), false); assert.equal(h.state().feedbackForLabel('cursor', 'unknown'), false);
});
test('binding policy preserves inherited modifiers,600ms sequences,pan/page aliases and contextual exclusions', () => {
  const b = label => ({ type: 'key', label, variant: 'single' });
  const matches = policy.keyboardShortcutEventMatchesBinding;
  assert.equal(matches(key('KeyI', { metaKey: true }), [b('⌘'), b('B'), { type: 'text', text: 'and' }, b('I')]), true);
  const sequential = [b('G'), b('F')];
  assert.equal(matches(key('KeyF'), sequential, { previousSignature: '|keyg', previousAt: 1000, now: 1600 }), true);
  assert.equal(matches(key('KeyF'), sequential, { previousSignature: '|keyg', previousAt: 1000, now: 1601 }), false);
  assert.equal(matches(key('Space', { key: ' ' }), [b('Space'), b('drag')]), true);
  assert.equal(matches(key('ArrowUp', { key: 'ArrowUp', metaKey: true }), [b('🌐'), b('↑')]), true);
  assert.equal(matches(key('Equal', { ctrlKey: true, shiftKey: true }), [b('⌘'), b('+')]), true);
  assert.equal(matches(key('AltLeft', { key: 'Alt', altKey: true }), [b('⌥')]), false);
});
test('adapter preserves engine command ownership and weak per-event metadata without legacy UI state', () => {
  let connected; const calls = [];
  const adapter = createKeyboardShortcutsReactAdapter({
    closeContextMenu: () => calls.push('context'), closeZoomMenu: options => calls.push(options), closePrototypeViewMenu() {}, closeProfileMenu() {}, closeSidebarMainMenu() {}, closeSidebarProjectMenu() {}, restoreHelpFocus: () => calls.push('focus'), viewerShortcutEditableTarget: () => false, shortcutCommandForKeydown: () => 'clipboard.paste',
    editorUi: { connectKeyboardShortcuts: engine => { connected = engine; }, openKeyboardShortcuts: options => calls.push(['open', options]), closeKeyboardShortcuts: options => calls.push(['close', options]), feedbackKeyboardShortcutForLabel: () => true },
  });
  assert.deepEqual(calls, []); connected.closeOtherMenus(); assert.deepEqual(calls, ['context', { restoreInput: true }]);
  const event = {}; connected.markFeedbackEvent(event, connected.shortcutCommand(event)); assert.deepEqual(adapter.readKeyboardShortcutFeedbackEvent(event), { commandId: 'clipboard.paste' }); assert.equal(adapter.readKeyboardShortcutFeedbackEvent({}), undefined);
  adapter.openKeyboardShortcutsPanel({ tabId: 'layout', focus: 'picker' }); assert.equal(adapter.triggerKeyboardShortcutFeedbackForLabel('cursor', 'Measure to selection'), true);
  assert.equal('renderKeyboardShortcutsPanel' in adapter, false);
});
