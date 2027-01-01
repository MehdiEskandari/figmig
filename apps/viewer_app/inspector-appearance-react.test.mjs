import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createInspectorAppearancePresentation } from './viewer-app/inspector-appearance-presentation.js';
import { textVariablePickerMarkup } from './viewer-app/text-variable-picker.js';
import { figmaIconMarkup } from './viewer-app/figma-icon-markup.js';
import { createInspectorAppearanceTransaction } from './viewer-app/inspector-appearance-transaction.js';
import { createNumericScrubController as createHistoricalNumericScrubController } from './inspector/testfixtures/appearance-numeric-scrub-native.fixture.mjs';
import { numericScrubSpeedMultiplier, numericScrubValueFromDelta } from './viewer-app/numeric-scrub-utils.js';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/inspector-appearance/store';export * from './src/features/inspector-appearance/policy';export * from './src/features/inspector-appearance/interactions';export * from './src/features/inspector-appearance/menu-position';export * from './src/features/inspector-appearance/dom-lifecycle';export * from './src/components/atoms/InspectorAppearanceScrubChrome';export * from './src/components/organisms/InspectorAppearanceSection';export * from './src/components/atoms/InspectorAppearanceIcon';export * from './src/components/atoms/InspectorAppearanceField';export * from './src/components/molecules/InspectorAppearanceBody';export * from './src/components/molecules/InspectorAppearanceMenus';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const api = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const anchor = { left: 1000, right: 1024, top: 420, bottom: 444 };
const clone = value => structuredClone(value);
function harness(extra = {}, store = api.createInspectorAppearanceStore({ report: error => { throw error; } })) {
  let node = { id: 'shape', type: 'RECTANGLE', width: 110, height: 75, opacity: 1, cornerRadius: 4, visible: true, ...extra };
  const context = { scopeKey: 'doc:actor', pageId: 'page-a', pageRevision: 0, selectionKey: 'shape:1', available: true, editable: true };
  const theme = { id: 'theme', name: 'Theme', defaultModeId: 'light', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] };
  const variables = new Map([['shown', { id: 'shown', name: 'Visibility/Shown', collectionId: 'theme' }]]), calls = [], tokens = new Map(), history = [];
  const deps = { nodeById: new Map([[node.id, node]]), childrenById: new Map(), variableById: variables, variableCollectionById: new Map([['theme', theme]]),
    formatMetric: String, formatPercent: value => `${Math.round(value * 100)}%`, variableDisplayName: variable => variable.name,
    selectionHasVariantOwner: () => false, variableBindingRevision: () => 1,
    activeVariableModesForNode: record => new Map((record.variableModeBySet || []).map(row => [row.setId, row.modeId])), inheritedVariableModesForNode: () => new Map() };
  const projector = createInspectorAppearancePresentation(deps);let id = 0;
  const env = { origin: null, body: null };
  const engine = {
    context: () => context,
    read: ui => { calls.push(['read']);return projector.read({ active: true, route: 'node', node, editable: context.editable, visibilityVariableAvailable: true }, ui); },
    menu: menu => { calls.push(['menu', menu]);return projector.menu({ active: true, route: 'node', node, editable: context.editable }, menu); },
    visibilityVariables(query, sourceId) { calls.push(['catalog', query, sourceId]);return { detachable: !!node.variableBindings,
      sources: [{ id: 'ALL_LIBRARIES', name: 'All libraries' }, { id: '', name: '', divider: true }, { id: 'LOCAL_FILE', name: 'Created in this file' }],
      collections: [{ id: 'theme', name: 'Theme' }], rows: [
        { id: 'shown', name: 'Visibility/Shown', leaf: 'Shown', folder: 'Visibility', collectionId: 'theme', collectionName: 'Theme', value: 'True', selected: false },
        { id: 'deleted', name: 'Visibility/Deleted', leaf: 'Deleted', folder: 'Visibility', collectionId: 'theme', collectionName: 'Theme', value: 'False', selected: true, disabled: true },
      ].filter(row => row.name.toLowerCase().includes(query.toLowerCase())) }; },
    parse: value => { const text = String(value).trim().replace(/%$/, '');return text && Number.isFinite(Number(text)) ? Number(text) : null; },
    format: (target, value) => ['opacity', 'starRatio', 'smoothing'].includes(target) ? `${value}%` : String(value),
    begin(target, kind, operation) { calls.push(['begin', target, kind, operation.isCurrent()]);const token = String(++id);tokens.set(token, { before: clone(node), target, operation });engine.afterBegin?.();return token; },
    preview(token, value, operation) {
      calls.push(['preview', token, value, operation.isCurrent()]);if (!operation.isCurrent()) return false;
      if (engine.rejectPreview) return false;
      const active = tokens.get(token);
      if (active.target === 'opacity') node.opacity = Math.max(0, Math.min(1, value.value / 100));
      else if (active.target === 'smoothing') node.cornerSmoothing = value.value / 100;
      else if (active.target === 'cornerRadius' && value.kind === 'delta') node.cornerRadii = Object.fromEntries(Object.entries(active.before.cornerRadii).map(([key, original]) => [key, Math.max(0, original + value.value)]));
      else if (['topLeft', 'topRight', 'bottomLeft', 'bottomRight'].includes(active.target)) node.cornerRadii = { ...node.cornerRadii, [active.target]: value.value };
      else node[active.target] = value.value;
      engine.afterPreview?.();return true;
    },
    finish(token, phase, operation) {
      calls.push(['finish', token, phase, operation.isCurrent()]);const active = tokens.get(token);tokens.delete(token);
      if (operation.isCurrent() && active) { if (phase === 'cancel') node = active.before;else history.push(active.before); }
      engine.afterFinish?.();return !engine.rejectFinish;
    },
    completion: () => null,
    beginBlend(operation) { const token = `blend:${++id}`;calls.push(['begin-blend', operation.isCurrent()]);tokens.set(token, { before: clone(node) });return token; },
    chooseBlend(token, mode, operation) { calls.push(['choose-blend', mode, operation.isCurrent()]);if (!operation.isCurrent()) return false;node.blendMode = mode;node.blendModeApplied = true;history.push(tokens.get(token).before);tokens.delete(token);return true; },
    cancelBlend(token, operation) { calls.push(['cancel-blend', operation.isCurrent()]);tokens.delete(token);return true; },
    execute(command, operation) { calls.push(['command', command, operation.isCurrent()]);engine.afterExecute?.();return operation.isCurrent(); },
    uiChanged: (ui, operation) => calls.push(['ui', ui, operation.isCurrent()]),
  };
  store.getState().connect(engine);
  return { store, get: store.getState, context, engine, calls, tokens, history, variables, env, node: () => node, replace: value => { node = value; } };
}
function render(Component, props, state = {}) {
  const store = api.inspectorAppearanceStore, before = store.getState(), initial = store.getInitialState;
  store.setState({ ...initial(), scope: { scopeKey: 'test', pageId: 'page', pageRevision: 0, selectionKey: 'shape', available: true, editable: true }, ...state });store.getInitialState = store.getState;
  try { return api.renderToStaticMarkup(api.createElement(Component, props)); } finally { store.setState(before, true);store.getInitialState = initial; }
}
const kinds = (h, name) => h.calls.filter(call => call[0] === name);
test('unavailable editor and player routes remain cold before any presentation/catalog read', () => {
  const h = harness();h.context.available = false;h.calls.length = 0;h.get().publish();
  assert.equal(h.get().snapshot, null);assert.equal(h.get().beginEdit('opacity'), false);
  assert.equal(h.get().openMenu({ kind: 'blend', source: 'header' }, anchor), false);
  h.get().setQuery('hidden');assert.equal(h.calls.length, 0);assert.deepEqual(h.get().readUi(), { individualCornersOpen: false, menu: null });
});
test('canonical corners preference and readUi are cheap, idempotent and do not mutate records', () => {
  const h = harness(), before = clone(h.node());h.calls.length = 0;
  assert.equal(h.get().changeUi({ individualCornersOpen: true }), true);
  const count = kinds(h, 'read').length;assert.equal(h.get().changeUi({ individualCornersOpen: true }), true);
  const ui = h.get().readUi();assert.equal(h.get().readUi(), ui);assert.equal(kinds(h, 'read').length, count);assert.equal(kinds(h, 'ui').length, 1);
  assert.equal(h.get().snapshot.fields.filter(field => field.row === 'corners').length, 4);assert.deepEqual(h.node(), before);
});
test('manual input keeps draft/IME local and commits one native terminal after exact previews', () => {
  const h = harness();assert.equal(h.get().beginEdit('opacity'), true);h.get().setComposing(true);h.get().setDraft('33.5%');
  assert.equal(kinds(h, 'preview').length, 0);assert.equal(h.node().opacity, 1);
  h.get().setDraft('33.5%', false);assert.equal(h.node().opacity, 0.335);assert.equal(h.get().edit.draft, '33.5%');
  h.get().publish();assert.equal(h.get().edit.draft, '33.5%');assert.equal(h.get().finishEdit(), true);
  assert.equal(kinds(h, 'begin').length, 1);assert.equal(kinds(h, 'finish').length, 1);assert.equal(h.history.length, 1);
});
test('invalid draft after a preview rolls the captured token back on blur', () => {
  const h = harness();h.get().beginEdit('cornerRadius');h.get().setDraft('13.375');h.get().setDraft('broken');
  assert.equal(h.node().cornerRadius, 13.375);assert.equal(h.get().edit.valid, false);h.get().finishEdit();
  assert.equal(h.node().cornerRadius, 4);assert.equal(h.history.length, 0);assert.equal(kinds(h, 'finish')[0][2], 'cancel');
});
test('page A→B→A revision and permission retirement fence pending blur without touching replacement records', () => {
  for (const change of ['page-ABA', 'selection', 'actor', 'permission']) {
    const h = harness();h.get().beginEdit('opacity');h.get().setDraft('20%');const replacement = { ...h.node(), opacity: 0.7 };
    h.replace(replacement);
    if (change === 'page-ABA') h.context.pageRevision += 2;
    if (change === 'selection') h.context.selectionKey = 'other';
    if (change === 'actor') h.context.scopeKey = 'doc:actor-b';
    if (change === 'permission') h.context.editable = false;
    h.get().publish();h.get().finishEdit();assert.equal(h.node(), replacement);assert.equal(h.node().opacity, 0.7);assert.equal(h.history.length, 0);
    assert.equal(kinds(h, 'finish').length, 1);assert.equal(kinds(h, 'finish')[0][3], false);
  }
});
test('terminal publication rejects reentrant edits while still releasing the old token exactly once', () => {
  const h = harness();h.get().beginEdit('opacity');h.get().setDraft('25%');
  h.engine.afterFinish = () => { assert.equal(h.get().edit, null);assert.equal(h.get().beginEdit('cornerRadius'), false); };
  assert.equal(h.get().finishEdit(), true);assert.equal(h.tokens.size, 0);assert.equal(kinds(h, 'begin').length, 1);assert.equal(kinds(h, 'finish').length, 1);
});
test('reentrant cancellation during native begin releases its returned orphan without installing a draft', () => {
  const h = harness();h.engine.afterBegin = () => h.get().cancelInteractions();
  assert.equal(h.get().beginEdit('opacity'), false);assert.equal(h.get().edit, null);assert.equal(h.tokens.size, 0);assert.equal(kinds(h, 'finish')[0][3], false);
});
test('preview rejection cleans the session and a false native terminal is not reported as a UI success', () => {
  const h = harness();h.get().beginEdit('opacity');h.engine.rejectPreview = true;assert.equal(h.get().setDraft('5%'), false);
  assert.equal(h.get().edit, null);assert.equal(h.node().opacity, 1);
  h.engine.rejectPreview = false;h.get().beginEdit('opacity');h.engine.rejectFinish = true;assert.equal(h.get().finishEdit(), false);
});
test('mixed corner scrub transports native weighted deltas and modifiers without copying radii into Zustand', () => {
  const h = harness({ cornerRadii: { topLeft: 10.25, topRight: 20.5, bottomLeft: 30.75, bottomRight: 40.125 } });
  assert.equal(h.get().beginScrub('cornerRadius', 7, 100, 200), true);assert.equal(h.get().moveScrub(7, 96, 200), true);
  assert.equal(h.get().moveScrub(7, 95, 200, { shiftKey: true }), true);assert.equal(h.get().moveScrub(7, 96, 200, { altKey: true }), true);
  assert.deepEqual(kinds(h, 'preview').map(call => call[2]), [{ kind: 'delta', value: -8 }, { kind: 'delta', value: -85 }, { kind: 'delta', value: -0.8 }]);
  assert.equal(JSON.stringify(h.get()).includes('cornerRadii'), false);h.get().finishScrub(7, true);assert.equal(h.node().cornerRadii.topLeft, 10.25);assert.equal(h.history.length, 0);
});
test('small scrub movement focuses the editor with no native geometry transaction', () => {
  const h = harness();h.get().beginScrub('opacity', 1, 100, 100);assert.equal(h.get().moveScrub(1, 101, 100), false);
  assert.equal(h.get().finishScrub(1), true);assert.equal(kinds(h, 'begin').length, 0);assert.equal(h.get().focus.key, 'field:opacity');
});
test('smoothing text and range use the same target with separate single-terminal lifecycles', () => {
  const h = harness();h.get().changeUi({ individualCornersOpen: true });assert.equal(h.get().openMenu({ kind: 'smoothing' }, anchor, true), true);
  h.get().beginRange();h.get().setRange(60);h.get().setRange(61);assert.equal(h.node().cornerSmoothing, 0.61);h.get().finishRange();
  assert.equal(h.history.length, 1);assert.equal(h.get().menus.length, 1);
  h.get().beginEdit('smoothing');h.get().setDraft('25%');h.get().closeMenu(true, true);assert.equal(h.node().cornerSmoothing, 0.61);
  assert.equal(h.history.length, 1);assert.equal(h.get().menus.length, 0);
});
test('header and applied Blend keep distinct roles and choices commit only once through native token', () => {
  const h = harness();assert.equal(h.get().openMenu({ kind: 'blend', source: 'header' }, anchor, true), true);
  assert.equal(h.get().menus[0].snapshot.role, 'menu');const index = api.appearanceMenuRows(h.get().menus[0].snapshot).findIndex(row => row.id === 'SCREEN');
  assert.equal(h.get().chooseMenu(index), true);assert.equal(h.get().chooseMenu(index), false);assert.equal(h.node().blendMode, 'SCREEN');assert.equal(h.history.length, 1);
  assert.equal(h.get().openMenu({ kind: 'blend', source: 'row' }, anchor), true);assert.equal(h.get().menus[0].snapshot.role, 'listbox');h.get().closeMenu();
  assert.equal(kinds(h, 'choose-blend').length, 1);assert.equal(kinds(h, 'cancel-blend').length, 1);assert.equal(h.node().blendMode, 'SCREEN');
});
test('mode keyboard preserves pointer-opened parent focus and nested Left/Escape ownership', () => {
  const h = harness({ variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] });
  h.get().openMenu({ kind: 'variable-mode-main' }, anchor, true);const focus = h.get().focus;
  assert.equal(h.get().openCollection(0), true);assert.equal(h.get().focus, focus);
  assert.equal(h.get().menuKey('Escape', 0), true);assert.equal(h.get().menus.length, 2);
  assert.equal(h.get().menuKey('ArrowLeft', 1), true);assert.equal(h.get().menus.length, 1);
  assert.equal(h.get().menuKey('ArrowRight', 0), true);assert.equal(h.get().focus.key.startsWith('option:1:'), true);
  h.get().menuKey('Home', 1);assert.equal(h.get().menuKey('Enter', 1), true);
  assert.deepEqual(kinds(h, 'command').at(-1)[1], { kind: 'variable-mode', collectionId: 'theme', modeId: 'INHERIT' });
});
test('visibility picker queries actual source IDs, retains disabled bound entries and fences their commands', () => {
  const h = harness();h.get().openMenu({ kind: 'visibility-variables' }, anchor);
  assert.equal(kinds(h, 'catalog')[0][2], 'ALL_LIBRARIES');assert.equal(h.get().execute({ kind: 'bind-visibility', variableId: 'deleted' }), false);
  h.get().setQuery('Shown');assert.equal(h.get().catalog.rows.length, 1);assert.equal(h.get().pickerIndex, 0);const calls = kinds(h, 'catalog').length;
  h.get().setQuery('Shown');h.get().requestFocus('visibility-search');assert.equal(kinds(h, 'catalog').length, calls);
  h.get().toggleSources();h.get().pickerKey('End', 'source-option');h.get().pickerKey('Enter', 'source-option');assert.equal(h.get().sourceId, 'LOCAL_FILE');
  h.get().pickerKey('ArrowDown');h.get().pickerKey('Enter');assert.equal(kinds(h, 'command').at(-1)[1].variableId, 'shown');
});
test('focus leases never overwrite an independently focused control or survive actor retirement', () => {
  const origin = {}, body = {}, env = { activeElement: origin, body };
  const store = api.createInspectorAppearanceStore({ focusEnvironment: () => env }), h = harness({}, store);
  h.get().requestFocus('field:opacity');const ticket = h.get().focus.sequence;assert.equal(h.get().canApplyFocus(ticket), true);
  env.activeElement = {};assert.equal(h.get().canApplyFocus(ticket), false);env.activeElement = body;assert.equal(h.get().canApplyFocus(ticket), true);
  h.context.scopeKey = 'other';assert.equal(h.get().canApplyFocus(ticket), false);
});
test('input keys preserve composition and clipboard defaults but own history, arrows and one terminal', () => {
  const calls = [], state = { edit: null, completeEdit: value => { calls.push(['finish', value]);return { accepted: true, canContinue: true }; }, requestFocus: value => calls.push(['focus', value]), step: (...args) => { calls.push(['step', ...args]);return true; }, execute: value => { calls.push(['command', value]);return true; } };
  const key = (value, extra = {}) => ({ key: value, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, nativeEvent: {}, preventDefault() { calls.push(['prevent']); }, stopPropagation() { calls.push(['stop']); }, ...extra });
  api.handleAppearanceFieldKey(key('ArrowUp', { altKey: true }), 'opacity', state);assert.deepEqual(calls.at(-1), ['step', 'opacity', 'ArrowUp', false, true]);
  calls.length = 0;api.handleAppearanceFieldKey(key('Enter', { nativeEvent: { isComposing: true } }), 'opacity', state);assert.deepEqual(calls, [['stop']]);
  calls.length = 0;api.handleAppearanceFieldKey(key('Enter'), 'smoothing', state);assert.deepEqual(calls, [['stop'], ['prevent'], ['finish', false], ['focus', 'smoothing-dialog']]);
});
test('Atomic SSR preserves native field roles, fractional editors, disabled radii and complete corner/count slots', () => {
  const h = harness({ type: 'STAR', nativeToolKind: 'star', count: 5, starRatio: 0.5 });let html = render(api.InspectorAppearanceBody, { snapshot: h.get().snapshot }, { snapshot: h.get().snapshot });
  assert.match(html, /aria-label="Count"/);assert.match(html, /aria-label="Ratio"/);assert.match(html, /design-appearance-field--corner-radius/);
  h.get().changeUi({ individualCornersOpen: true });html = render(api.InspectorAppearanceBody, { snapshot: h.get().snapshot }, { snapshot: h.get().snapshot, ui: h.get().ui });
  assert.equal((html.match(/aria-label="(?:Top|Bottom) (?:left|right) corner radius"/g) || []).length, 4);assert.doesNotMatch(html, /aria-label="Count"/);assert.match(html, /aria-label="Corner smoothing"/);
  const text = harness({ type: 'TEXT' });html = render(api.InspectorAppearanceBody, { snapshot: text.get().snapshot }, { snapshot: text.get().snapshot });
  assert.match(html, /<input[^>]*aria-label="Corner radius"[^>]*disabled=""/);assert.doesNotMatch(html, /aria-label="Individual corners"/);
});
test('smoothing and applied Blend carry explicit pointer ownership, bounded scroll geometry and native labels', () => {
  const h = harness();h.get().changeUi({ individualCornersOpen: true });h.get().openMenu({ kind: 'smoothing' }, anchor);
  let html = render(api.InspectorAppearanceMenu, { menu: h.get().menus[0], depth: 0, viewport: { width: 1100, height: 600, inspectorLeft: 900 } }, h.get());
  assert.match(html, /role="dialog" aria-label="Corner smoothing"/);assert.match(html, /pointer-events:auto/);assert.match(html, /aria-label="Close"/);assert.match(html, /min="0" max="100" step="1"/);
  h.get().closeMenu();h.replace({ ...h.node(), blendMode: 'MULTIPLY', blendModeApplied: true });h.get().publish();h.get().openMenu({ kind: 'blend', source: 'row' }, anchor);
  const position = api.appearancePopoverPosition(h.get().menus[0], { width: 700, height: 240, inspectorLeft: 440 });
  assert.ok(position.top >= 8);assert.ok(position.top + position.height <= 232);
  html = render(api.InspectorAppearanceMenu, { menu: h.get().menus[0], depth: 0, viewport: { width: 700, height: 240, inspectorLeft: 440 } }, h.get());
  assert.match(html, /overflow-y:auto/);assert.match(html, /role="option" aria-label="Multiply" aria-selected="true"/);
});
test('Appearance static glyph geometry matches native paths without HTML-string rendering', () => {
  for (const name of ['appearanceOpacity', 'appearanceCornerRadius', 'appearanceCornerTopLeft', 'appearanceCornerTopRight', 'appearanceCornerBottomLeft', 'appearanceCornerBottomRight', 'appearanceCount', 'appearanceStarCount', 'appearanceStarRatio', 'appearanceCornerSmoothing', 'appearanceBlendMode', 'appearanceBlendModeRemove', 'appearanceVariableMode', 'paintEye', 'paintEyeDisabled', 'search', 'componentPropBoolean', 'variableLibrary']) {
    const html = api.renderToStaticMarkup(api.createElement(api.InspectorAppearanceIcon, { name }));
    assert.deepEqual([...html.matchAll(/\bd="([^"]+)"/g)].map(match => match[1]), [...figmaIconMarkup(name).matchAll(/\bd="([^"]+)"/g)].map(match => match[1]), name);
  }
});

class EventSurface {
  listeners = new Map();
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set());this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  emit(type, values = {}) {
    const event = { type, pointerId: 7, clientX: 110, clientY: 100, movementX: 0, shiftKey: false, altKey: false, prevented: false, stopped: false,
      preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, composedPath: () => [], ...values };
    for (const fn of [...(this.listeners.get(type) || [])]) fn(event);
    return event;
  }
  count() { return [...this.listeners.values()].reduce((count, rows) => count + rows.size, 0); }
}
function domHarness(h) {
  const window = new EventSurface(), document = new EventSurface(), calls = [];
  let captured = true;
  const target = { hasPointerCapture: id => captured && id === 7, releasePointerCapture(id) { captured = false;calls.push(['release', id]); } };
  document.pointerLockElement = null;document.exitPointerLock = () => { calls.push(['unlock']);document.pointerLockElement = null;document.emit('pointerlockchange'); };
  const root = { querySelector: () => target }, portal = {};
  return { window, document, root, portal, target, calls, store: h.store };
}
test('scrub browser resources capture one pointer and cancel/rollback before a later pointerup', () => {
  for (const terminal of ['pointercancel', 'Escape', 'blur']) {
    const h = harness();h.get().beginScrub('opacity', 7, 100, 100);const dom = domHarness(h), dispose = api.installAppearanceScrub(dom);
    dom.window.emit('pointermove', { pointerId: 8, clientX: 80 });assert.equal(kinds(h, 'begin').length, 0);
    dom.window.emit('pointermove', { clientX: 80 });assert.equal(h.node().opacity, 0);assert.equal(dom.window.count(), 6);
    const event = terminal === 'Escape' ? dom.window.emit('keydown', { key: 'Escape' }) : dom.window.emit(terminal);
    if (terminal === 'Escape') { assert.equal(event.prevented, true);assert.equal(event.stopped, true); }
    assert.equal(h.node().opacity, 1);assert.equal(h.history.length, 0);assert.equal(h.get().scrub, null);
    assert.equal(dom.window.count(), 0);assert.deepEqual(dom.calls, [['release', 7]]);
    dom.window.emit('pointerup');dispose();assert.equal(kinds(h, 'finish').length, 1);
  }
});
test('a delayed pointer lock acquisition is released after scope retirement without restoring newer data', async () => {
  const h = harness();h.get().beginScrub('opacity', 7, 100, 100);const dom = domHarness(h);let resolve;
  dom.target.requestPointerLock = () => new Promise(done => { resolve = done; });
  api.installAppearanceScrub(dom);dom.window.emit('pointermove', { clientX: 80 });
  const replacement = { ...h.node(), opacity: 0.55 };h.replace(replacement);h.context.selectionKey = 'replacement';h.get().publish();
  assert.equal(dom.window.count(), 0);assert.equal(h.node(), replacement);assert.equal(h.history.length, 0);
  dom.document.pointerLockElement = dom.target;resolve();await Promise.resolve();await Promise.resolve();
  assert.equal(dom.document.pointerLockElement, null);assert.equal(dom.document.count(), 0);assert.deepEqual(dom.calls, [['release', 7], ['unlock']]);
  assert.equal(h.node().opacity, 0.55);assert.equal(kinds(h, 'finish').length, 1);
});
test('locked scrub cursor follows cumulative movement and native speed feedback without corrupting scalar rebasing', () => {
  const h = harness();h.get().beginScrub('cornerRadius', 7, 100, 200);h.get().moveScrub(7, 105, 200);
  h.get().moveScrub(7, 105, 200, { pointerLocked: true, movementX: 20, altKey: true });
  assert.equal(h.get().scrub.cursorX, 125);assert.equal(h.get().scrub.speedMultiplier, 16);assert.equal(h.node().cornerRadius, 21);
  const point = api.appearanceScrubCursorPosition(900, -20, 800, 600);assert.deepEqual(point, { x: 116, y: 0 });
  const html = render(api.InspectorAppearanceScrubChrome, { scrub: h.get().scrub, width: 800, height: 600 });
  assert.match(html, /viewBox="0 0 46 15"/);assert.match(html, /Scrubbing at 16x/);assert.match(html, /translate3d\(125px, 192px, 0\)/);
  h.get().finishScrub(7);assert.equal(h.history.length, 1);
});
test('menu resource dismissal distinguishes nested portal scroll and retires external/resize/blur owners', () => {
  for (const kind of ['outside', 'scroll', 'resize', 'blur']) {
    const h = harness();h.get().changeUi({ individualCornersOpen: true });h.get().openMenu({ kind: 'smoothing' }, anchor);
    h.get().beginRange();h.get().setRange(66);const dom = domHarness(h), dispose = api.installAppearanceMenuDismissal(dom);
    dom.document.emit('pointerdown', { composedPath: () => [dom.root] });dom.document.emit('scroll', { composedPath: () => [dom.portal] });
    assert.equal(h.get().menus.length, 1);assert.equal(h.node().cornerSmoothing, 0.66);
    if (kind === 'outside') dom.document.emit('pointerdown');else if (kind === 'scroll') dom.document.emit('scroll');else dom.window.emit(kind);
    assert.equal(h.get().menus.length, 0);assert.equal(h.node().cornerSmoothing, undefined);assert.equal(h.history.length, 0);
    dispose();assert.equal(dom.document.count() + dom.window.count(), 0);
  }
});
test('focus waits for its measured portal target, then consumes once; external focus wins before late mounting', () => {
  const previous = globalThis.CSS;globalThis.CSS = { escape: value => value };
  try {
    const origin = {}, body = {}, environment = { activeElement: origin, body }, h = harness({}, api.createInspectorAppearanceStore({ focusEnvironment: () => environment }));
    const root = { querySelector: () => null }, portal = { querySelector: () => null }, document = { getElementById: () => null };
    h.get().requestFocus('option:0:2');const ticket = h.get().focus;
    assert.equal(api.applyAppearanceFocus(h.store, root, portal, document), false);assert.equal(h.get().focus, ticket);
    const calls = [], target = { focus: options => calls.push(['focus', options]), scrollIntoView: options => calls.push(['scroll', options]) };portal.querySelector = () => target;
    assert.equal(api.applyAppearanceFocus(h.store, root, portal, document), true);assert.equal(h.get().focus, null);assert.equal(calls.length, 2);
    h.get().requestFocus('option:0:3');environment.activeElement = {};assert.equal(api.applyAppearanceFocus(h.store, root, portal, document), false);assert.equal(h.get().focus, null);assert.equal(calls.length, 2);
  } finally { globalThis.CSS = previous; }
});
test('numeric completion restores the native canvas application focus, not the inert viewport carrier', () => {
  const previous = globalThis.CSS;globalThis.CSS = { escape: value => value };
  try {
    const input = {}, body = {}, environment = { activeElement: input, body };
    const h = harness({}, api.createInspectorAppearanceStore({ focusEnvironment: () => environment }));
    let applicationFocus = 0;
    const application = { tagName: 'INPUT', focus(options) {
      assert.deepEqual(options, { preventScroll: true });applicationFocus++;environment.activeElement = application;
    } };
    const viewport = { focus() {} };
    const document = {
      getElementById: id => id === 'viewport' ? viewport : null,
      querySelector: selector => selector === '.viewer-canvas-focus-target[role="application"]' ? application : null,
    };
    const root = { querySelector: () => null }, portal = { querySelector: () => null };
    h.get().requestFocus('canvas');
    assert.equal(api.applyAppearanceFocus(h.store, root, portal, document), true);
    assert.equal(environment.activeElement, application);
    assert.equal(applicationFocus, 1);assert.equal(h.get().focus, null);
    assert.equal(api.applyAppearanceFocus(h.store, root, portal, document), false);
    assert.equal(applicationFocus, 1);
  } finally { globalThis.CSS = previous; }
});
test('Blend scope retirement during UI close cancels its captured token and never applies to the new selection', () => {
  const h = harness();h.get().openMenu({ kind: 'blend', source: 'header' }, anchor);
  const replacement = { ...h.node(), id: 'new-owner', blendMode: 'NORMAL' };
  h.engine.uiChanged = ui => { if (!ui.menu) { h.context.selectionKey = 'new-owner';h.replace(replacement); } };
  const index = api.appearanceMenuRows(h.get().menus[0].snapshot).findIndex(row => row.id === 'MULTIPLY');
  assert.equal(h.get().chooseMenu(index), false);assert.equal(h.node(), replacement);assert.equal(kinds(h, 'choose-blend').length, 0);
  assert.equal(kinds(h, 'cancel-blend').length, 1);assert.equal(kinds(h, 'cancel-blend')[0][1], false);assert.equal(h.history.length, 0);
});
test('blur itself observes changed selection even if no publication happened between the selection and DOM event', () => {
  const h = harness();h.get().beginEdit('opacity');h.get().setDraft('12');const replacement = { ...h.node(), opacity: 0.9 };
  h.replace(replacement);h.context.selectionKey = 'new';h.get().finishEdit();
  assert.equal(h.node(), replacement);assert.equal(h.history.length, 0);assert.equal(kinds(h, 'finish').at(-1)[2], 'cancel');assert.equal(kinds(h, 'finish').at(-1)[3], false);
});
test('the permanent section renders no shell or portal when its host is unavailable', () => {
  const h = harness();const html = render(api.InspectorAppearanceSection, { portalHost: null }, { snapshot: h.get().snapshot });assert.equal(html, '');
});

test('visibility picker geometry matches its actual native grouped renderer, including search and empty catalog', () => {
  const h = harness();h.get().openMenu({ kind: 'visibility-variables' }, anchor);
  const variables = [{ id: 'shown', name: 'Visibility/Shown', collectionId: 'theme', resolvedType: 'BOOLEAN', values: [{ value: true }] },
    { id: 'deleted', name: 'Visibility/Deleted', collectionId: 'theme', resolvedType: 'BOOLEAN', values: [{ value: false }], isSoftDeleted: true }];
  for (const query of ['', 'Shown', 'missing']) {
    h.get().setQuery(query);const catalog = h.get().catalog, viewport = { width: 1400, height: 800, inspectorLeft: 1160 };
    const actual = api.appearancePopoverPosition(h.get().menus[0], viewport, catalog, query);
    const native = textVariablePickerMarkup({ anchorRect: anchor, variables, collections: [{ id: 'theme', name: 'Theme' }], query,
      activeVariableId: 'deleted', bindingTarget: 'visibility', viewportWidth: viewport.width, viewportHeight: viewport.height,
      showCreateAction: false, positionOverride: { left: viewport.width - 216, top: anchor.bottom + 4, edgeInset: 0 } });
    const match = native.match(/style="left:([\d.]+)px;top:([\d.]+)px;width:([\d.]+)px;height:([\d.]+)px;/);
    assert.ok(match);assert.deepEqual([actual.left, actual.top, actual.width, actual.height], match.slice(1).map(Number), query);
  }
});
test('visibility search arrows clamp the highlight while preserving search focus and native Escape ownership', () => {
  const h = harness();h.get().openMenu({ kind: 'visibility-variables' }, anchor);const focus = h.get().focus;
  h.get().pickerKey('ArrowUp', 'search');h.get().pickerKey('ArrowDown', 'search');h.get().pickerKey('End', 'search');
  assert.equal(h.get().pickerIndex, 0);assert.equal(h.get().focus, focus);
  assert.equal(h.get().pickerKey('Escape', 'list'), true);assert.equal(h.get().menus.length, 1);
  assert.equal(h.get().pickerKey(' ', 'search'), false);assert.equal(h.get().pickerKey('Enter', 'search'), true);
  assert.equal(kinds(h, 'command').at(-1)[1].variableId, 'shown');
});
test('visibility Tab uses native search/source/list/close order and a real successor when the absent New action cannot receive focus', () => {
  const h = harness();h.get().openMenu({ kind: 'visibility-variables' }, anchor);
  const controls = new Map(['visibility-search', 'visibility-source', 'visibility-list', 'visibility-close'].map(key => [key, { dataset: { inspectorAppearanceFocus: key } }]));
  const root = { ownerDocument: { activeElement: controls.get('visibility-source') }, querySelector: selector => controls.get(selector.match(/="([^"]+)"/)[1]) };
  const event = { key: 'Tab', shiftKey: false, preventDefault() {} };
  api.trapAppearancePickerTab(event, root, h.get());assert.equal(h.get().focus.key, 'visibility-list');
  h.get().setQuery('Shown');api.trapAppearancePickerTab(event, root, h.get());assert.equal(h.get().focus.key, 'visibility-close');
  h.get().toggleSources();root.ownerDocument.activeElement = { dataset: { inspectorAppearanceFocus: 'source:0' } };
  api.trapAppearancePickerTab(event, root, h.get());assert.equal(h.get().sourceMenuOpen, false);assert.equal(h.get().focus.key, 'visibility-close');
});


// Compose the real typed UI with the real native transaction owner. Only the
// document sink is private; record identity/version and write acknowledgement
// follow the installed protocol rather than the optimistic UI-only fake above.
function nativeCompletionHarness() {
  const errors = [], h = harness({}, api.createInspectorAppearanceStore({ report: error => errors.push(error.message) }));
  const history = [], captures = [], terminals = [];let version = 0, failure = '', afterTerminal = () => {};
  const install = value => { h.replace(value);version++; };
  const owner = createInspectorAppearanceTransaction({
    getContext: h.engine.context,
    readTarget: () => ({ record: h.node(), version }), canEdit: () => h.context.editable,
    acceptsCommand: command => command.kind === 'toggle-visibility', acceptsBlend: () => true,
    capture(target) { captures.push(target);return { target, original: h.node(), targets: [{ owner: 'document', id: 'shape', record: h.node(), version }] }; },
    prepare: () => true,
    apply(captured, change, metadata) {
      const before = h.node();let next;
      if (captured.target?.kind === 'command') next = { ...before, visible: !before.visible };
      else if (captured.target?.kind === 'blend') next = { ...before, blendMode: change.value, blendModeApplied: true };
      else if (captured.target === 'opacity') next = { ...before, opacity: Math.max(0, Math.min(1, change.value / 100)) };
      else if (captured.target === 'smoothing') next = { ...before, cornerSmoothing: Math.max(0, Math.min(1, change.value / 100)) };
      else next = { ...before, cornerRadius: change.value };
      if (JSON.stringify(next) === JSON.stringify(before)) return true;
      const changes = [{ owner: 'document', id: 'shape', previousRecord: before, record: next }];
      assert.equal(metadata.willWrite(changes), true);install(next);assert.equal(metadata.acknowledge(changes), true);return true;
    },
    terminal(captured, metadata) {
      terminals.push(metadata.phase);afterTerminal(metadata);
      if (metadata.phase === 'commit' && failure) { if (failure === 'throw') throw Error('native terminal rejected');return false; }
      if (metadata.phase === 'cancel' && metadata.rollback && metadata.hasWrites) {
        const changes = [{ owner: 'document', id: 'shape', previousRecord: h.node(), record: captured.original }];
        assert.equal(metadata.willWrite(changes), true);install(captured.original);assert.equal(metadata.acknowledge(changes), true);
      }
      if (metadata.phase === 'commit' && metadata.isCurrent()) history.push({ before: captured.original, after: h.node() });
      return true;
    }, report: error => errors.push(error.message),
  });
  Object.assign(h.engine, { begin: owner.begin, preview: owner.preview, finish: owner.finish,
    beginBlend: owner.beginBlend, chooseBlend: owner.chooseBlend, cancelBlend: owner.cancelBlend, execute: owner.execute,
    completion(token) { const result = owner.result(token);return result && Object.freeze({ status: result.status, acknowledged: result.acknowledged, wrote: result.wrote }); } });
  return { ...h, owner, history, captures, terminals, errors, install,
    fail: value => { failure = value; }, afterTerminal: value => { afterTerminal = value; } };
}
const completionActions = {
  field: h => h.get().beginEdit('cornerRadius'),
  menu: h => h.get().openMenu({ kind: 'blend', source: 'header' }, anchor),
  command: h => h.get().execute({ kind: 'toggle-visibility' }),
  corners: h => h.get().changeUi({ individualCornersOpen: true }),
  scrub: h => h.get().beginScrub('cornerRadius', 7, 100, 100),
};
test('actual native unchanged completion permits the next typed action without inventing an edit or history', () => {
  for (const [name, action] of Object.entries(completionActions)) {
    const h = nativeCompletionHarness();assert.equal(h.get().beginEdit('opacity'), true);
    assert.equal(action(h), true, name);
    assert.equal(h.history.length, name === 'command' ? 1 : 0, name);
    assert.equal(h.node().opacity, 1);assert.equal(h.get().focus, null);
  }
  const h = nativeCompletionHarness();h.get().beginEdit('opacity');
  assert.equal(h.get().finishEdit(), false, 'UI continuation must not turn unchanged into an acknowledged commit');
});
test('actual normalized no-write input can enter a range and closes smoothing without a fabricated commit', () => {
  const h = nativeCompletionHarness();h.get().changeUi({ individualCornersOpen: true });h.get().openMenu({ kind: 'smoothing' }, anchor);
  h.get().beginEdit('opacity');h.get().setDraft('200');assert.equal(h.node().opacity, 1);
  assert.equal(h.get().beginRange(), true);assert.equal(h.get().setRange(55), true);assert.equal(h.get().finishRange(), true);
  assert.equal(h.history.length, 1);assert.equal(h.node().cornerSmoothing, 0.55);
  h.get().openMenu({ kind: 'smoothing' }, anchor);h.get().beginEdit('smoothing');h.get().closeMenu(true, false);
  assert.equal(h.get().menus.length, 0);assert.equal(h.history.length, 1);assert.equal(h.get().focus.key, 'menu:smoothing');
});
test('failed or throwing real native commit vetoes subsequent field/menu/command/UI actions', () => {
  for (const failure of ['false', 'throw']) for (const [name, action] of Object.entries(completionActions)) {
    const h = nativeCompletionHarness();h.get().beginEdit('opacity');h.get().setDraft('50');h.fail(failure);
    assert.equal(action(h), false, `${failure}:${name}`);assert.equal(h.captures.length, 1);
    assert.equal(h.node().opacity, 1);assert.equal(h.history.length, 0);assert.equal(h.get().focus, null);
    assert.deepEqual(h.terminals, ['commit', 'cancel']);
    assert.deepEqual(h.errors, failure === 'throw' ? ['native terminal rejected'] : []);
  }
});
test('native source replacement and retirement during completion cannot start or focus a successor', () => {
  for (const normalized of [false, true]) {
    const h = nativeCompletionHarness();h.get().beginEdit('opacity');if (normalized) h.get().setDraft('100');
    const replacement = { ...h.node(), opacity: 0.75 };h.install(replacement);
    assert.equal(h.get().openMenu({ kind: 'blend', source: 'header' }, anchor, true), false);
    assert.equal(h.node(), replacement);assert.equal(h.captures.length, 1);assert.equal(h.get().focus, null);
  }
  const h = nativeCompletionHarness();h.get().beginEdit('opacity');h.get().setDraft('50');
  h.afterTerminal(() => { h.context.pageRevision += 2; });
  assert.equal(h.get().beginEdit('cornerRadius', true), false);assert.equal(h.captures.length, 1);assert.equal(h.get().focus, null);
});
test('one accepted native commit releases into a successor and cannot be replayed by a later blur', () => {
  const h = nativeCompletionHarness();h.get().beginEdit('opacity');h.get().setDraft('50');
  assert.equal(h.get().beginEdit('cornerRadius'), true);assert.equal(h.history.length, 1);
  assert.equal(h.get().finishEdit(), false);assert.equal(h.get().finishEdit(), true);
  assert.equal(h.history.length, 1);assert.equal(h.node().opacity, 0.5);assert.deepEqual(h.terminals, ['commit']);
});

test('actual unchanged Enter/Escape focus is a safe UI release, while rejected and replaced terminals never focus', () => {
  const key = (value, extra = {}) => ({ key: value, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false,
    nativeEvent: {}, preventDefault() {}, stopPropagation() {}, ...extra });
  for (const keyValue of ['Enter', 'Escape']) {
    const h = nativeCompletionHarness();h.get().beginEdit('opacity');
    assert.equal(api.handleAppearanceFieldKey(key(keyValue), 'opacity', h.get()), true);
    assert.equal(h.get().focus.key, 'canvas');assert.equal(h.history.length, 0);
  }
  for (const failure of ['false', 'throw', 'replace']) {
    const h = nativeCompletionHarness();h.get().beginEdit('opacity');h.get().setDraft('50');
    if (failure === 'replace') h.install({ ...h.node(), opacity: 0.75 });else h.fail(failure);
    api.handleAppearanceFieldKey(key('Enter'), 'opacity', h.get());
    assert.equal(h.get().focus, null);assert.equal(h.history.length, 0);
  }
  const h = nativeCompletionHarness();h.get().beginEdit('opacity');h.get().setDraft('50');h.fail('false');
  let historyCommands = 0;const execute = h.engine.execute;
  h.engine.execute = (command, context) => { if (command.kind === 'history') { historyCommands++;return true; }return execute(command, context); };
  api.handleAppearanceFieldKey(key('z', { metaKey: true }), 'opacity', h.get());
  assert.equal(historyCommands, 0, 'Undo must not bypass a failed current numeric commit');assert.equal(h.history.length, 0);
});
test('smoothing Close releases unchanged drafts but never restores focus after rejected or replacement completion', () => {
  for (const outcome of ['unchanged', 'false', 'throw', 'replace']) {
    const h = nativeCompletionHarness();h.get().changeUi({ individualCornersOpen: true });h.get().openMenu({ kind: 'smoothing' }, anchor);
    h.get().beginEdit('smoothing');if (outcome !== 'unchanged') h.get().setDraft('55');
    if (outcome === 'replace') h.install({ ...h.node(), cornerSmoothing: 0.75 });else if (outcome !== 'unchanged') h.fail(outcome);
    h.get().closeMenu(true, false);
    assert.equal(h.get().menus.length, 0);assert.equal(h.history.length, 0);
    assert.equal(h.get().focus?.key ?? null, outcome === 'unchanged' ? 'menu:smoothing' : null, outcome);
    if (outcome === 'replace') assert.equal(h.node().cornerSmoothing, 0.75);
  }
});
test('small scrub release and new scrub preparation cannot focus or adopt a replaced UI scope', () => {
  const h = nativeCompletionHarness();h.get().beginScrub('opacity', 7, 100, 100);
  h.context.pageRevision += 2;h.get().finishScrub(7);
  assert.equal(h.get().focus, null);assert.equal(h.captures.length, 0);
  const other = nativeCompletionHarness();other.get().openMenu({ kind: 'blend', source: 'header' }, anchor);
  other.engine.uiChanged = ui => { if (!ui.menu) other.context.pageRevision += 2; };
  assert.equal(other.get().beginScrub('cornerRadius', 8, 100, 100), false);assert.equal(other.get().scrub, null);
});


function historicalNativeAppearanceScrub(field, original) {
  const values = [], state = { numericScrub: null }, noop = () => {};
  const target = { dataset: { designCurrentValue: String(field.scrubValue), designStep: String(field.step || 1),
    designProperty: ['cornerRadius', 'topLeft', 'topRight', 'bottomRight', 'bottomLeft'].includes(field.target) ? field.target : '',
    designAction: ({ opacity: 'appearance-opacity', count: 'appearance-count', starRatio: 'appearance-star-ratio' })[field.target] || '' },
    classList: { contains: value => value === 'is-scrubbable', add: noop, remove: noop }, querySelector: () => null, closest() { return this; } };
  if (field.scrubKind === 'delta') target.dataset.designMixedCornerRadii = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].map(key => original.cornerRadii[key]).join(',');
  const documentRef = { pointerLockElement: null, body: { appendChild: noop }, createElement: () => ({ style: {}, dataset: {}, setAttribute: noop, remove: noop }) };
  const windowRef = { innerWidth: 1400, innerHeight: 800, setTimeout: noop, requestAnimationFrame: () => { throw Error('Appearance live callback must not be deferred'); }, cancelAnimationFrame: noop };
  const controller = createHistoricalNumericScrubController({ state, el: {}, documentRef, windowRef, clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    numericScrubSpeedMultiplier, numericScrubValueFromDelta, setPointerCaptureSafe: noop, releasePointerCaptureSafe: noop,
    numericScrubUsesFixedSpeed: () => false, designInlineFieldLiveCommitsMutation: () => true,
    commitNumericScrubValue: (_target, value) => values.push(value), prepareAppearanceOpacityPreview: noop,
    clearPaintMutationRefresh: noop, schedulePaintMutationRefresh: noop, scheduleLiveInlineMutationRefresh: noop,
    scheduleInspectorMutationRefresh: noop, scheduleInspectorMutationPreviewRelease: noop, refreshLocalInspectorAfterLiveMutation: noop });
  const event = point => ({ pointerId: 7, clientX: 100, clientY: 200, shiftKey: false, altKey: false, preventDefault: noop, ...point });
  controller.beginNumericScrub(target, event({}));
  return { values, state, move(point) { documentRef.pointerLockElement = point.pointerLocked ? target : null;controller.updateNumericScrub(event(point)); } };
}
test('Appearance store matches frozen pre-retirement native scrub callbacks for step, tiers, modifiers and pointer-lock rebasing', () => {
  for (const [target, extra] of [['opacity', { opacity: 0.5 }], ['cornerRadius', {}],
    ['count', { type: 'STAR', pointCount: 5, innerRatio: 0.5 }], ['starRatio', { type: 'STAR', pointCount: 5, innerRatio: 0.5 }]]) {
    const h = harness(extra), field = api.appearanceField(h.get().snapshot, target), native = historicalNativeAppearanceScrub(field, h.node());
    h.get().beginScrub(target, 7, 100, 200);
    for (const point of [{ clientX: 101 }, { clientX: 102 }, { clientX: 104 }, { clientX: 108 }, { clientX: 116 },
      { clientX: 132 }, { clientX: 133, shiftKey: true }, { clientX: 132, altKey: true }, { clientX: 131 },
      { clientX: 131, movementX: -4, pointerLocked: true }, { clientX: 131, movementX: 8, pointerLocked: true, shiftKey: true },
      { clientX: 135, altKey: true }]) {
      native.move(point);h.get().moveScrub(7, point.clientX, 200, point);
      assert.deepEqual(kinds(h, 'preview').map(call => call[2].value), native.values, `${target}:${JSON.stringify(point)}`);
      assert.equal(h.get().scrub.active, native.state.numericScrub.active);
      if (native.state.numericScrub.active) assert.equal(h.get().scrub.speedMultiplier, native.state.numericScrub.speedMultiplier);
    }
    h.get().finishScrub(7);assert.equal(h.history.length, 1);
  }
});
test('unequal-corner scrub matches historical signed deltas from its captured baseline even after live radii change', () => {
  const h = harness({ cornerRadii: { topLeft: 2.125, topRight: 8.5, bottomRight: 12.25, bottomLeft: 6 } });
  const field = api.appearanceField(h.get().snapshot, 'cornerRadius'), native = historicalNativeAppearanceScrub(field, h.node());
  h.get().beginScrub('cornerRadius', 7, 100, 200);
  for (const point of [{ clientX: 96 }, { clientX: 95, shiftKey: true }, { clientX: 99, altKey: true }, { clientX: 110 }, { clientX: 101 }]) {
    native.move(point);h.get().moveScrub(7, point.clientX, 200, point);
    assert.deepEqual(kinds(h, 'preview').map(call => call[2]), native.values.map(value => ({ kind: 'delta', value })));
    assert.equal(JSON.stringify(h.get()).includes('cornerRadii'), false, 'the native tuple never enters the typed UI owner');
  }
  h.get().finishScrub(7, true);assert.equal(h.history.length, 0);assert.equal(h.node().cornerRadii.topLeft, 2.125);
});
test('historical native activation threshold remains horizontal and subthreshold samples retain their speed-weighted movement', () => {
  const h = harness(), field = api.appearanceField(h.get().snapshot, 'cornerRadius'), native = historicalNativeAppearanceScrub(field, h.node());
  h.get().beginScrub('cornerRadius', 7, 100, 200);
  for (const point of [{ clientX: 100, clientY: 220 }, { clientX: 102, clientY: 220 }, { clientX: 103, clientY: 220 }]) {
    native.move(point);h.get().moveScrub(7, point.clientX, point.clientY);
    assert.deepEqual(kinds(h, 'preview').map(call => call[2].value), native.values);
    assert.equal(h.get().scrub.active, native.state.numericScrub.active);
  }
  assert.deepEqual(native.values, [6.5]);h.get().finishScrub(7, true);assert.equal(h.history.length, 0);
});

test('opacity uses the last unlocked segment exactly once, with no pointer lock request on release', () => {
  const h = harness();
  h.get().beginScrub('opacity', 7, 100, 100);
  const dom = domHarness(h);
  let requests = 0;
  dom.target.requestPointerLock = () => requests++;
  api.installAppearanceScrub(dom);
  dom.window.emit('pointerup', { clientX: 96 });
  assert.equal(h.node().opacity, 0.92);
  assert.equal(requests, 0);
  assert.equal(h.history.length, 1);
  assert.equal(dom.window.count(), 0);
});
