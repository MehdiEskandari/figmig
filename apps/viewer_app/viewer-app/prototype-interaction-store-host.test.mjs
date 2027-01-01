import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Compile the real store/controller/copier/host and Atomic owners in memory.
// Only the standalone field's refs/layout effects are isolated for calling its
// actual returned event handlers and native listener. This is lifecycle coverage, not a mounted-browser
// claim; the organism renders with actual React SSR and the host geometry is
// exercised independently from DOM measurement.
const { outputFiles } = await build({
  stdin: { contents: `export * from './src/features/inspector-prototype/store';
    export * from './src/features/inspector-prototype/interaction-presentation-copy';
    export * from './src/features/inspector-prototype/InteractionHost';
    export * from './src/features/inspector-prototype/host';
    export * from './src/components/atoms/PrototypeInteractionField';
    export * from './src/components/molecules/PrototypeInteractionContext';
    export * from './src/components/organisms/PrototypeInteractionEditor';
    export * from 'prototype-field-test-hooks';
    export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
  plugins: [{ name: 'isolated-field-ref-cells', setup(builder) {
    builder.onResolve({ filter: /^prototype-field-test-hooks$/ }, () => ({ path: 'field-ref-cells', namespace: 'field-event-test' }));
    builder.onResolve({ filter: /^react$/ }, args => args.importer.endsWith('/PrototypeInteractionField.tsx')
      ? { path: 'field-ref-cells', namespace: 'field-event-test' } : null);
    builder.onLoad({ filter: /.*/, namespace: 'field-event-test' }, () => ({ contents: `
      let effects = [];
      export function useRef(value) { return { current: value }; }
      export function useLayoutEffect(effect) { effects.push(effect); }
      export function beginFieldHooks() { effects = []; }
      export function runFieldLayoutEffects() {
        const pending = effects; effects = [];
        const cleanups = pending.map(effect => effect()).filter(value => typeof value === 'function');
        return () => cleanups.forEach(cleanup => cleanup());
      }`, loader: 'js' }));
  } }],
});
const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const clone = value => structuredClone(value);
const root = actionIndex => ({ scope: 'root', actionIndex, branchIndex: null, branchActionIndex: null });
const child = (branchIndex, branchActionIndex, actionIndex = 0) => ({ scope: 'branch', actionIndex, branchIndex, branchActionIndex });
const kinds = ['trigger', 'action', 'destination', 'transition', 'easing', 'overlay-position', 'variable', 'variable-collection', 'variable-mode', 'animation-target', 'animation-behavior', 'media-target', 'media-playback-behavior', 'media-audio-behavior', 'media-jump-direction'];

function mainAnchorFixture() {
  const selector = '[data-prototype-flow-description-open]', carrier = { isConnected: true };
  const element = { isConnected: true, matches: value => value === selector };
  const beforeRoot = { isConnected: true, closest: () => carrier, contains: value => value === element };
  const successor = { isConnected: true };
  const afterRoot = { isConnected: true, closest: () => carrier, querySelectorAll: value => value === selector ? [successor] : [] };
  const pin = () => ui.pinPrototypeMainPanelAnchor('before', 'after', element, beforeRoot, selector);
  const remount = () => { beforeRoot.isConnected = false;element.isConnected = false; };
  return { selector, carrier, element, beforeRoot, successor, afterRoot, pin, remount };
}

test('main-panel anchor handoff consumes the exact receipt and known Atomic remount once', () => {
  const f = mainAnchorFixture(), receipt = f.pin();assert.ok(receipt);f.remount();
  assert.equal(ui.resolvePrototypeMainPanelAnchor(receipt, 'after', f.afterRoot), f.successor);
  assert.equal(ui.resolvePrototypeMainPanelAnchor(receipt, 'after', f.afterRoot), null);
});

for (const mode of ['foreign-receipt', 'same-root', 'reinserted-root', 'reinserted-trigger', 'foreign-carrier', 'ambiguous-control', 'removed-successor']) {
  test(`main-panel anchor handoff rejects ${mode} and cannot retry after an ABA restoration`, () => {
    const f = mainAnchorFixture(), receipt = f.pin();f.remount();
    if (mode === 'reinserted-root') f.beforeRoot.isConnected = true;
    if (mode === 'reinserted-trigger') f.element.isConnected = true;
    if (mode === 'foreign-carrier') f.afterRoot.closest = () => ({ isConnected: true });
    if (mode === 'ambiguous-control') f.afterRoot.querySelectorAll = () => [f.successor, { isConnected: true }];
    if (mode === 'removed-successor') f.successor.isConnected = false;
    assert.equal(ui.resolvePrototypeMainPanelAnchor(receipt, mode === 'foreign-receipt' ? 'foreign' : 'after',
      mode === 'same-root' ? f.beforeRoot : f.afterRoot), null);
    f.remount();f.successor.isConnected = true;f.afterRoot.closest = () => f.carrier;f.afterRoot.querySelectorAll = () => [f.successor];
    assert.equal(ui.resolvePrototypeMainPanelAnchor(receipt, 'after', f.afterRoot), null);
  });
}

test('an unchanged receipt and a foreign initiating control cannot create an anchor handoff', () => {
  const f = mainAnchorFixture();
  assert.equal(ui.pinPrototypeMainPanelAnchor('before', 'before', f.element, f.beforeRoot, f.selector), null);
  assert.equal(ui.pinPrototypeMainPanelAnchor('before', 'after', f.element, f.beforeRoot, '[data-foreign]'), null);
  f.element.isConnected = false;assert.equal(f.pin(), null);
});

function closeFocusFixture() {
  const state = { token: 'accepted-close-receipt', snapshot: { interaction: null } }, frames = [], focus = [];
  let nativeCurrent = true;
  state.isInteractionCloseReceiptCurrent = receipt => nativeCurrent && state.token === receipt && state.snapshot?.interaction == null;
  const previous = {}, body = {}, doc = { activeElement: previous, body,
    defaultView: { requestAnimationFrame(callback) { frames.push(callback);return frames.length; } } };
  const target = { isConnected: true, focus(options) { focus.push(options);doc.activeElement = target; } };
  const store = { getState: () => state };
  const schedule = () => ui.schedulePrototypeInteractionCloseFocus(store, doc, target);
  const deliver = () => { const pending = frames.splice(0);pending.forEach(callback => callback()); };
  return { state, frames, focus, previous, body, doc, target, schedule, deliver,
    invalidateNative() { nativeCurrent = false; } };
}

test('accepted Interaction Close restores focus only while its exact closed receipt still owns delayed delivery', () => {
  const f = closeFocusFixture();f.schedule();assert.equal(f.frames.length, 1);
  f.doc.activeElement = f.body;f.deliver();
  assert.deepEqual(f.focus, [{ preventScroll: true }]);assert.equal(f.doc.activeElement, f.target);
  f.deliver();assert.equal(f.focus.length, 1);
});

for (const mode of ['foreign-selection-receipt', 'actor-replacement-receipt', 'engine-replacement-receipt',
  'disconnect', 'reopened-interaction', 'foreign-focus', 'disconnected-target']) {
  test(`late Interaction Close focus restoration rejects ${mode} before touching fallback focus`, () => {
    const f = closeFocusFixture();f.schedule();assert.equal(f.frames.length, 1);
    if (mode.endsWith('-receipt')) f.state.token = mode;
    else if (mode === 'disconnect') f.state.token = null;
    else if (mode === 'reopened-interaction') f.state.snapshot.interaction = { authorityKey: 'new-opening' };
    else if (mode === 'foreign-focus') f.doc.activeElement = {};
    else f.target.isConnected = false;
    f.deliver();assert.deepEqual(f.focus, []);
    if (mode !== 'disconnected-target') assert.equal(f.target.isConnected, true);
  });
}

test('a Close with no accepted post-close displayed receipt cannot schedule fallback focus', () => {
  const f = closeFocusFixture();f.state.token = null;f.schedule();f.state.token = 'later-receipt';
  assert.equal(f.frames.length, 0);f.deliver();assert.deepEqual(f.focus, []);
});

test('native authority retirement denies delayed Close focus even when the closed displayed receipt is unchanged', () => {
  const f = closeFocusFixture();f.schedule();f.invalidateNative();f.deliver();assert.deepEqual(f.focus, []);
  assert.equal(f.state.token, 'accepted-close-receipt');
});

function interactionAnchorFixture() {
  const f = closeFocusFixture(), carrier = { isConnected: true };
  f.state.token = 'before';f.state.snapshot = { node: { id: 'source' }, interaction: { sourceId: 'source', interactionId: 'interaction', authorityKey: 'opening-1' } };
  let issued = false;
  f.state.takeInteractionCloseReceipt = (before, authorityKey) => {
    if (!issued || before !== 'before' || authorityKey !== 'opening-1' || f.state.token !== 'after') return null;
    issued = false;return 'after';
  };
  const button = (id = 'interaction') => ({ isConnected: true, disabled: false,
    getAttribute: name => name === 'data-prototype-interaction-edit' ? id : null,
    focus(options) { f.focus.push(options);f.doc.activeElement = this; } });
  const row = (control, sourceId = 'source', interactionId = 'interaction') => ({
    getAttribute: name => name === 'data-prototype-interaction-row' ? interactionId : name === 'data-prototype-node-id' ? sourceId : null,
    querySelectorAll: () => [control] });
  const oldButton = button(), nextButton = button(), add = button('');
  function panel(rows, adds = [add]) {
    return { isConnected: true, ownerDocument: f.doc, rows, adds,
      closest: () => carrier,
      contains(element) { return this.rows.some(entry => entry.querySelectorAll().includes(element)) || this.adds.includes(element); },
      querySelectorAll(selector) { return selector === '[data-prototype-interaction-row]' ? this.rows : this.adds; } };
  }
  const oldRoot = panel([row(oldButton)]), nextRoot = panel([row(nextButton)]);
  let currentRoot = oldRoot;
  const store = { getState: () => f.state };
  const capture = () => ui.capturePrototypeInteractionCloseAnchor('before', oldRoot, f.state.snapshot.interaction);
  const close = (remount = true) => {
    f.state.token = 'after';f.state.snapshot.interaction = null;issued = true;
    if (remount) { oldRoot.isConnected = false;oldButton.isConnected = false;currentRoot = nextRoot; }
  };
  const schedule = anchor => ui.schedulePrototypeInteractionCloseFocus(store, f.doc, f.target, anchor, () => currentRoot);
  const controller = ui.createPrototypeInteractionCloseFocusController(store, () => currentRoot, () => f.target);
  return { ...f, carrier, oldButton, nextButton, add, oldRoot, nextRoot, store, capture, close, schedule, controller,
    root: () => currentRoot, row, button };
}

test('Interaction Close captures the exact summary edit button while the placement row stays separate', () => {
  const f = interactionAnchorFixture(), snapshot = f.state.snapshot.interaction;
  assert.equal(ui.prototypeInteractionRowFocusTarget(f.oldRoot, snapshot), f.oldButton);
  const captured = f.capture();assert.ok(captured);assert.equal(captured.element, f.oldButton);
  assert.equal(captured.root, f.oldRoot);assert.equal(captured.carrier, f.carrier);
});

for (const mode of ['same-root', 'accepted-remount', 'provisional-row-removed']) {
  test(`accepted Close focuses a real button through ${mode} under its exact post-close receipt`, () => {
    const f = interactionAnchorFixture(), captured = f.capture();f.close(mode !== 'same-root');
    if (mode === 'provisional-row-removed') f.nextRoot.rows = [];
    f.schedule(captured);f.doc.activeElement = f.body;f.deliver();
    assert.equal(f.doc.activeElement, mode === 'same-root' ? f.oldButton : mode === 'provisional-row-removed' ? f.add : f.nextButton);
    assert.deepEqual(f.focus, [{ preventScroll: true }]);
    f.schedule(captured);assert.equal(f.frames.length, 0);
  });
}

for (const mode of ['foreign-receipt', 'foreign-source', 'foreign-carrier', 'reinserted-root', 'reinserted-button',
  'ambiguous-row', 'ambiguous-summary', 'disabled-summary', 'disabled-add', 'foreign-focus', 'reentrant-ref']) {
  test(`pinned Close summary focus rejects ${mode} after remount without falling through to canvas focus`, () => {
    const f = interactionAnchorFixture(), captured = f.capture();f.close();
    f.schedule(captured);
    if (mode === 'foreign-receipt') f.state.token = 'foreign';
    if (mode === 'foreign-source') f.state.snapshot.node.id = 'foreign';
    if (mode === 'foreign-carrier') f.nextRoot.closest = () => ({ isConnected: true });
    if (mode === 'reinserted-root') f.oldRoot.isConnected = true;
    if (mode === 'reinserted-button') f.oldButton.isConnected = true;
    if (mode === 'ambiguous-row') f.nextRoot.rows.push(f.row(f.button()));
    if (mode === 'ambiguous-summary') f.nextRoot.rows[0].querySelectorAll = () => [f.nextButton, f.button()];
    if (mode === 'disabled-summary') f.nextButton.disabled = true;
    if (mode === 'disabled-add') { f.nextRoot.rows = [];f.add.disabled = true; }
    if (mode === 'foreign-focus') f.doc.activeElement = {};
    if (mode === 'reentrant-ref') f.nextRoot.closest = () => { f.state.token = 'foreign';return f.carrier; };
    f.deliver();assert.deepEqual(f.focus, []);assert.notEqual(f.doc.activeElement, f.target);
  });
}

test('queued composing Close holds its original anchor until the accepted composition terminal actually closes', () => {
  const f = interactionAnchorFixture(), attempt = f.controller.begin('before', f.state.snapshot.interaction);
  f.controller.finishCommand(attempt, true);assert.equal(f.frames.length, 0);
  const event = { authorityKey: 'opening-1', phase: 'composition-end' };
  assert.equal(f.controller.runField('before', event, () => { f.close();return true; }), true);
  assert.equal(f.frames.length, 1);f.deliver();assert.equal(f.doc.activeElement, f.nextButton);
});

for (const mode of ['rejected-close', 'rejected-terminal', 'cancelled-field', 'foreign-opening', 'foreign-receipt', 'new-command', 'clear-during-terminal']) {
  test(`queued Close cannot restore focus after ${mode}`, () => {
    const f = interactionAnchorFixture(), attempt = f.controller.begin('before', f.state.snapshot.interaction);
    f.controller.finishCommand(attempt, mode !== 'rejected-close');
    if (mode === 'foreign-opening') f.state.snapshot.interaction.authorityKey = 'opening-2';
    if (mode === 'foreign-receipt') f.state.token = 'foreign';
    if (mode === 'new-command') f.controller.clear();
    const accepted = f.controller.runField('before', { authorityKey: 'opening-1', phase: mode === 'cancelled-field' ? 'cancel' : 'composition-end' }, () => {
      if (mode === 'clear-during-terminal') f.controller.clear();
      f.close();return mode !== 'rejected-terminal';
    });
    if (mode === 'foreign-opening' || mode === 'foreign-receipt') assert.equal(accepted, false);
    assert.equal(f.frames.length, 0);f.deliver();assert.deepEqual(f.focus, []);
  });
}

test('Close focus cannot pin a synchronous foreign receipt that arrives before scheduling', () => {
  const f = interactionAnchorFixture(), attempt = f.controller.begin('before', f.state.snapshot.interaction);
  f.state.takeInteractionCloseReceipt = () => { f.state.token = 'foreign-actor-receipt';return 'after'; };
  f.close();f.controller.finishCommand(attempt, true);
  assert.equal(f.frames.length, 0);f.deliver();assert.deepEqual(f.focus, []);
});

const control = (label = '', selector = '', visible = false, enabled = true) => ({ visible, enabled, label, selector, inputMode: 'text' });
const option = (value, selected = false, disabled = false) => ({ kind: 'option', value, label: value, menuLabel: value, icon: 'none', disabled, selected, visible: true, id: `option-${value}` });
const valueControl = (text = '', type = 'STRING') => ({ ...control('Value', 'data-prototype-variable-value', true), resolvedType: type,
  value: text, text, expressionLabel: '', checked: false, hex: '#112233', booleanLabel: 'False' });
const timed = (label, unit = 'seconds', visible = false) => ({ ...control(label, '', visible), value: '0', [unit]: 0 });
function menus() {
  return Object.fromEntries(kinds.map(kind => [kind, { kind, label: kind, value: 'first', focusModel: kind.startsWith('media-') ? 'active-descendant' : 'roving',
    id: `menu-${kind}`, activeOptionId: 'option-first', entries: [option('first', true), { kind: 'divider' }, option('blocked', false, true), option('last')],
    groups: [{ index: 0, options: [option('first', true)] }, { index: 1, options: [option('blocked', false, true), option('last')] }], scrollArrows: kind === 'action', selector: 'data-prototype-interaction-option' }]));
}
function action(address = root(0), overrides = {}) {
  return { address, type: 'URL', label: 'Open link', summary: 'Open link', icon: 'none', draft: false, active: address.actionIndex === 0,
    count: 2, canSelect: true, canRemove: true, canMoveUp: true, canMoveDown: true, canDrag: true,
    actionControl: control('Action', 'data-prototype-interaction-menu', true), actionOptions: [option('URL', true), option('NONE')],
    selectors: { card: 'data-prototype-interaction-action-index', select: 'data-prototype-interaction-action-select', drag: 'data-prototype-interaction-action-drag',
      drop: 'data-prototype-interaction-action-drop-index', move: 'data-prototype-interaction-action-move', remove: 'data-prototype-interaction-action-remove', actionIndex: 'data-prototype-conditional-branch-action-index' },
    menus: menus(), link: { ...control('Link', 'data-prototype-link', true), value: 'https://before.example', placeholder: 'URL', openInNewTab: false, newTabControl: control('Open in new tab', '', true) },
    variable: { ...control('Variable', 'data-prototype-variable-target'), id: 'variable', name: 'Variable', options: [option('variable')], value: { ...valueControl(), visible: false } },
    variableMode: { visible: false, collectionId: '', collectionLabel: '', collection: control(), collectionOptions: [], modeId: '', modeLabel: '', mode: control(), modeOptions: [] },
    animation: { visible: false, targetId: '', targetLabel: '', target: control(), targets: [], behavior: '', behaviorLabel: '', behaviorControl: control(), behaviors: [], playhead: timed('Playhead') },
    media: { visible: false, targetId: '', targetLabel: '', targetIsSource: false, target: control(), targets: [], behavior: '', behaviorLabel: '', behaviorMenu: 'media-playback-behavior',
      behaviorControl: control(), behaviors: [], timestamp: timed('Timestamp'), direction: '', directionLabel: '', directionControl: control(), directions: [], offset: { ...timed('Offset'), unit: 's' } },
    destination: { ...control(), id: '', name: '', valueLabel: '', rowLabel: 'Destination', exists: false, variantProperty: '', variantValue: '', options: [] },
    overlay: { visible: false, position: '', positionLabel: '', positionControl: control(), positions: [], closeOutside: false, closeOutsideControl: control(), backgroundEnabled: false,
      backgroundControl: control(), backgroundHex: '#112233', color: control('Background color', 'data-prototype-overlay-color'), backgroundOpacity: '100', opacity: control('Background opacity') },
    transition: { visible: false, type: '', menuValue: '', label: '', control: control(), options: [], direction: '', directionControl: control(), directions: [], matchingLayers: false,
      matchingControl: control(), animated: false, overlayAnimated: false, scrollAnimated: false, easing: '', easingLabel: '', easingControl: control(), spring: null, easings: [],
      duration: timed('Duration', 'milliseconds'), customBezier: false, bezier: [0, 0, 1, 1], bezierInput: { ...control(), value: '0, 0, 1, 1' }, flipControl: control(),
      graph: { viewBox: '0 0 1 1', start: [0, 0], end: [1, 1], control1: [0, 0], control2: [1, 1] }, previewVisible: false, previewType: '' },
    resetState: { visible: true, canExpand: true, legacy: false, resetScroll: false, scrollControl: control('Reset scroll', '', true), resetVideo: false, videoControl: control('Reset video', '', true),
      canUpdate: false, updateSelector: 'data-prototype-state-update', toggleSelector: 'data-prototype-state-toggle', legacyMessage: '', helpUrl: '' },
    condition: null, detailHeight: 36, ...overrides };
}
function interaction(overrides = {}) {
  const rootActions = [action(), action(root(1))], appendAction = action(root(2), { type: 'NONE', label: 'None', summary: 'None', draft: true, active: false });
  return { authorityKey: 'opening-1', sourceId: 'source', interactionId: 'interaction', editable: true, provisional: false, activeAddress: root(0),
    trigger: { value: 'ON_CLICK', label: 'On click', icon: 'none', menu: menus().trigger,
      keyboard: { ...control('Key', 'data-prototype-keyboard-capture', true), value: 'A', triggerDevice: 'KEYBOARD', keyCodes: [65], title: 'Key' },
      delay: { ...timed('Delay', 'seconds', true), value: '0.8', seconds: 0.8 }, mediaHit: timed('Time') },
    rootActions, appendAction, activeAction: rootActions[0], menus: menus(), catalogs: { triggers: [option('ON_CLICK', true), option('ON_KEY_DOWN')], actions: [option('URL'), option('NONE')] },
    matching: { count: 1, selected: false, canSelect: true, label: 'Select matching interactions', selector: 'data-prototype-matching' }, canAdd: true,
    layout: { anchorKind: 'inspector', canvasX: null, canvasY: null, width: 242, estimatedHeight: 250, maxHeight: 552, scrollable: false, legacyState: false },
    selectors: { dialog: 'data-prototype-interaction-editor', canvasAnchor: 'data-prototype-interaction-editor-canvas-anchor', close: 'data-prototype-interaction-close', add: 'data-prototype-interaction-add-action', actionStack: 'data-prototype-interaction-action-stack' }, ...overrides };
}
function conditionFixture() {
  const model = interaction(), base = model.rootActions[0];
  base.type = 'CONDITIONAL';base.link.visible = false;
  base.condition = { visible: true, address: root(0), variableId: 'var', variableLabel: 'Color', variable: control('Condition variable', '', true), variableOptions: [option('var')],
    operator: '==', operatorControl: control('Operator', '', true), operatorOptions: [option('==')], value: valueControl('#112233', 'COLOR'),
    branches: [0, 1].map(index => ({ branchIndex: index, label: index === 0 ? 'Then' : 'Else', rootAddress: root(0), appendAddress: child(index, 2),
      actions: [action(child(index, 0)), action(child(index, 1))], appendAction: action(child(index, 2), { draft: true, active: false }),
      canAdd: true, emptyLabel: 'No action', selector: 'data-prototype-conditional-branch', addSelector: 'data-prototype-conditional-branch-add' })) };
  return model;
}
function panel(model) {
  return { visible: true, editable: true,
    settings: { mode: 'CUSTOM', value: 'CUSTOM', orientation: 'PORTRAIT', width: '390', height: '844', model: '', models: [], deviceGroups: [[{ value: 'NONE', meta: '' }]], backgroundHex: 'FFFFFF', thumbnailUrl: '', thumbnailLabel: '' },
    flows: [{ nodeId: 'source', name: 'Flow' }], startingPoint: { nodeId: 'source', nodeName: 'Source', name: 'Flow', description: '', descriptionHtml: '', destinations: [], editable: true },
    node: { id: 'source', editable: true, makeVisible: false, interactionsVisible: true, ownInteractionCount: 1,
      interactions: [{ id: 'interaction', eventLabel: 'On click', actionLabel: 'Open link', changeTo: false, active: true, inherited: false }], positionVisible: false, positionValue: '', positionOptions: [], overflowVisible: false, overflowEnabled: false, overflowValue: '', overflowOptions: [], video: null },
    help: [], interactionOpen: !!model, ...(model === undefined ? {} : { interaction: model }) };
}
function fixture(model, executeOverride) {
  if (!arguments.length) model = interaction();
  let epoch = 0, sequence = 0, snapshot = panel(model);
  const captures = new Map(), commands = [], released = [], errors = [], inputs = [], closes = [];
  const store = ui.createInspectorPrototypeStore(error => errors.push(error));
  const engine = {
    capture() { const token = `native-${++sequence}`;captures.set(token, epoch);return token; },
    isCurrent: token => captures.get(token) === epoch,
    read: () => snapshot,
    release(token) { released.push(token);captures.delete(token); },
    layout() {}, closeTransient(token, operation) { closes.push(token);return operation.isCurrent(); },
    keyboardChord(_token, input) { inputs.push(input);return { keyCodes: [65], triggerDevice: 'KEYBOARD' }; },
    execute(token, command, operation) {
      assert.equal(operation.sectionToken, token);assert.equal(operation.isCurrent(), true);
      commands.push(command);
      if (executeOverride) return executeOverride({ token, command, operation, store, engine, replace, retire });
      const next = clone(snapshot);
      if (command.kind === 'action-field' && command.field === 'link') {
        const current = command.address.scope === 'root' ? next.interaction.rootActions[command.address.actionIndex]
          : next.interaction.rootActions[command.address.actionIndex].condition.branches[command.address.branchIndex].actions[command.address.branchActionIndex];
        current.link.value = command.value;
        if (command.address.scope === 'root' && command.address.actionIndex === next.interaction.activeAddress.actionIndex) next.interaction.activeAction = current;
      }
      if (command.kind === 'action-field' && command.field === 'overlay-background-color') {
        next.interaction.rootActions[command.address.actionIndex].overlay.backgroundHex = command.value;
        next.interaction.activeAction = next.interaction.rootActions[command.address.actionIndex];
      }
      if (command.kind === 'interaction-delay') next.interaction.trigger.delay.value = command.value;
      if (command.kind === 'action-select') { next.interaction.activeAddress = command.address;next.interaction.activeAction = next.interaction.rootActions[command.address.actionIndex]; }
      if (command.kind === 'action-reorder') {
        const [entry] = next.interaction.rootActions.splice(command.address.actionIndex, 1);next.interaction.rootActions.splice(command.targetIndex, 0, entry);
        next.interaction.rootActions.forEach((entry, index) => { entry.address = root(index); });
        next.interaction.activeAddress = root(command.targetIndex);next.interaction.activeAction = next.interaction.rootActions[command.targetIndex];
      }
      replace(next);return true;
    },
  };
  function replace(next) { snapshot = next; }
  function retire(next = snapshot) { snapshot = next;epoch++; }
  store.getState().connect(engine);
  return { store, engine, commands, released, captures, errors, inputs, closes, replace, retire,
    get snapshot() { return snapshot; }, get token() { return store.getState().token; },
    field(phase, value, { address = root(0), field = 'link', baseline = 'https://before.example', ...rest } = {}) {
      return store.getState().interactionField(store.getState().token, { authorityKey: store.getState().snapshot.interaction.authorityKey, address, field, baseline, phase, value, ...rest });
    }, intent(intent) { return store.getState().interactionIntent(store.getState().token, { authorityKey: store.getState().snapshot.interaction.authorityKey, ...intent }); },
    command(command) { return store.getState().interactionCommand(store.getState().token, { authorityKey: store.getState().snapshot.interaction.authorityKey, ...command }); },
    done() { assert.deepEqual(errors, []);store.getState().disconnect(); },
  };
}
function exactCloseFixture() {
  const f = fixture();
  f.engine.closeTransientForFollowUp = (token, operation) => {
    assert.equal(operation.sectionToken, token);assert.equal(operation.isCurrent(), true);
    assert.equal(operation.acknowledgeOwnUiTransition(), true);
    f.retire(panel(null));return f.engine.capture();
  };
  return f;
}

test('store exposes only the explicit native-pinned Interaction Close successor once', () => {
  const f = exactCloseFixture(), before = f.token;
  assert.equal(f.command({ kind: 'interaction-close', reason: 'close-button' }), true);
  const after = f.token;assert.notEqual(after, before);assert.equal(f.store.getState().snapshot.interaction, null);
  assert.equal(f.store.getState().takeInteractionCloseReceipt(before, 'foreign-opening'), null);
  assert.equal(f.store.getState().takeInteractionCloseReceipt('foreign-receipt', 'opening-1'), null);
  assert.equal(f.store.getState().takeInteractionCloseReceipt(before, 'opening-1'), after);
  assert.equal(f.store.getState().takeInteractionCloseReceipt(before, 'opening-1'), null);f.done();
});

test('actual cancel-only native invalidation between accepted Close and RAF cannot restore stale summary focus', () => {
  const f = exactCloseFixture(), dom = interactionAnchorFixture(), before = f.token;
  const focus = ui.createPrototypeInteractionCloseFocusController(f.store, dom.root, () => dom.target);
  const attempt = focus.begin(before, f.store.getState().snapshot.interaction);
  const accepted = f.command({ kind: 'interaction-close', reason: 'close-button' });
  dom.close();focus.finishCommand(attempt, accepted);assert.equal(dom.frames.length, 1);
  const displayed = f.token, captures = f.captures.size, released = f.released.length;
  assert.equal(f.store.getState().isInteractionCloseReceiptCurrent(displayed), true);
  f.retire(panel(null));f.store.getState().cancelInteractions();
  assert.equal(f.token, displayed, 'cancel-only does not need a publication to invalidate the native lease');
  assert.equal(f.captures.size, captures);assert.equal(f.released.length, released);
  assert.equal(f.store.getState().isInteractionCloseReceiptCurrent(displayed), false);
  dom.deliver();assert.deepEqual(dom.focus, []);assert.equal(f.commands.length, 0);f.done();
});

test('Close native-current focus check is read-only and an idle cancel preserves valid delayed restoration', () => {
  const f = exactCloseFixture(), dom = interactionAnchorFixture(), before = f.token;
  const focus = ui.createPrototypeInteractionCloseFocusController(f.store, dom.root, () => dom.target);
  const attempt = focus.begin(before, f.store.getState().snapshot.interaction);
  const accepted = f.command({ kind: 'interaction-close', reason: 'close-button' });dom.close();focus.finishCommand(attempt, accepted);
  const state = f.store.getState(), captures = f.captures.size;let notifications = 0;
  const unsubscribe = f.store.subscribe(() => notifications++);
  assert.equal(state.isInteractionCloseReceiptCurrent('foreign-receipt'), false);
  assert.equal(state.isInteractionCloseReceiptCurrent(f.token), true);
  state.cancelInteractions();assert.equal(notifications, 0);assert.equal(f.captures.size, captures);
  dom.deliver();assert.equal(dom.doc.activeElement, dom.nextButton);assert.equal(notifications, 0);
  unsubscribe();f.done();
});

test('queued IME field terminal issues the exact Close successor after its field ACK, never at queue time', () => {
  const f = exactCloseFixture(), before = f.token;
  f.field('begin', 'https://before.example');f.field('composition-start', 'https://composed.example');
  assert.equal(f.command({ kind: 'interaction-close', reason: 'close-button' }), true);
  assert.equal(f.store.getState().takeInteractionCloseReceipt(before, 'opening-1'), null);
  assert.equal(f.store.getState().snapshot.interaction.authorityKey, 'opening-1');
  assert.equal(f.field('composition-end', 'https://composed.example'), true);
  assert.deepEqual(f.commands.map(command => command.kind), ['action-field']);
  assert.equal(f.store.getState().takeInteractionCloseReceipt(before, 'opening-1'), f.token);
  assert.equal(f.store.getState().snapshot.interaction, null);f.done();
});

for (const mode of ['foreign-engine', 'foreign-native-revision', 'disconnect']) {
  test(`native-pinned Close focus receipt rejects ${mode} even with the same source and closed UI`, () => {
    const f = exactCloseFixture(), before = f.token;
    assert.equal(f.command({ kind: 'interaction-close', reason: 'escape' }), true);
    if (mode === 'disconnect') f.store.getState().disconnect();
    else if (mode === 'foreign-native-revision') { f.retire(panel(null));f.store.getState().publish(); }
    else {
      const foreign = { capture: () => 'foreign-native', isCurrent: token => token === 'foreign-native', read: () => panel(null),
        release() {}, layout() {}, execute: () => false, closeTransient: () => false };
      f.store.getState().connect(foreign);
    }
    assert.equal(f.store.getState().takeInteractionCloseReceipt(before, 'opening-1'), null);f.done();
  });
}

test('ordinary accepted Close without the optional native successor port remains focus-unleased', () => {
  const f = fixture(interaction(), ({ operation, retire }) => {
    assert.equal(operation.acknowledgeOwnUiTransition(), true);retire(panel(null));return true;
  }), before = f.token;
  assert.equal(f.command({ kind: 'interaction-close', reason: 'outside' }), true);
  assert.equal(f.store.getState().takeInteractionCloseReceipt(before, 'opening-1'), null);f.done();
});

test('reentrant same-ID foreign engine before host pins queued Close cannot steal focus', () => {
  const f = exactCloseFixture(), dom = interactionAnchorFixture(), before = f.token;
  const focus = ui.createPrototypeInteractionCloseFocusController(f.store, dom.root, () => dom.target);
  const attempt = focus.begin(before, f.store.getState().snapshot.interaction);
  f.field('begin', 'https://before.example');f.field('composition-start', 'https://composed.example');
  focus.finishCommand(attempt, f.command({ kind: 'interaction-close', reason: 'close-button' }));
  assert.equal(focus.runField(before, { authorityKey: 'opening-1', phase: 'composition-end' }, () => {
    const accepted = f.field('composition-end', 'https://composed.example');
    const foreign = { capture: () => 'foreign-native', isCurrent: token => token === 'foreign-native', read: () => panel(null),
      release() {}, layout() {}, execute: () => false, closeTransient: () => false };
    f.store.getState().connect(foreign);return accepted;
  }), true);
  assert.equal(dom.frames.length, 0);dom.deliver();assert.deepEqual(dom.focus, []);f.done();
});

function atom(f, field = 'link', baseline = 'https://before.example', type = 'text', address = root(0)) {
  ui.beginFieldHooks();
  const events = ui.PrototypeInteractionField({ type, value: baseline, lifecycle: event => f.field(event.phase, event.value, { address, field, baseline, ...event }) }).props;
  const element = new EventTarget(); element.value = baseline; events.ref.current = element;
  return { ...events, nativeElement: element, dispose: ui.runFieldLayoutEffects() };
}
const fieldEvent = (value, type = 'input') => ({ currentTarget: { value }, nativeEvent: { type, isComposing: false }, preventDefault() {}, stopPropagation() {} });

test('complete DTO copy strips native extras at every family/menu/branch depth and freezes scalars', () => {
  const raw = conditionFixture();raw.nativeRecord = { private: true };raw.callback = () => {};
  raw.rootActions[0].condition.branches[1].actions[1].link.nativeRecord = { private: true };
  raw.menus.action.entries[1].record = { private: true };raw.trigger.menu.groups[0].options[0].callback = () => {};
  raw.rootActions[0].transition.spring = { label: 'Gentle', parameters: { mass: 1, stiffness: 100, damping: 20, initialVelocity: 0, nativeRecord: {} } };
  const result = ui.copyPrototypeInteractionPresentation(raw);
  assert.equal('nativeRecord' in result, false);assert.equal('callback' in result, false);
  assert.equal('nativeRecord' in result.rootActions[0].condition.branches[1].actions[1].link, false);
  assert.deepEqual(result.menus.action.entries[1], { kind: 'divider' });
  assert.equal('callback' in result.trigger.menu.groups[0].options[0], false);
  assert.deepEqual(result.rootActions[0].transition.spring.parameters, { mass: 1, stiffness: 100, damping: 20, initialVelocity: 0 });
  function frozen(value) { if (value && typeof value === 'object') { assert.equal(Object.isFrozen(value), true);for (const entry of Object.values(value)) frozen(entry); } }
  frozen(result);raw.rootActions[0].link.value = 'foreign';assert.equal(result.rootActions[0].link.value, 'https://before.example');
  raw.trigger.keyboard.keyCodes = [NaN];assert.throws(() => ui.copyPrototypeInteractionPresentation(raw), /presentation scalar/);
});

test('old panel snapshots with no Interaction property remain compatible with the same store', () => {
  const f = fixture(undefined);assert.equal('interaction' in f.store.getState().snapshot, false);
  assert.equal(f.store.getState().beginTitle(f.token), true);assert.equal(f.store.getState().updateTitle(f.token, 'Draft'), true);
  assert.equal(f.store.getState().finishTitle(f.token, false), true);assert.deepEqual(f.commands, []);f.done();
});

test('input drafts stay outside native state; Enter consumes before a later blur', () => {
  const f = fixture(), events = atom(f), before = clone(f.snapshot);
  events.onFocus(fieldEvent('https://before.example'));events.onChange(fieldEvent('https://after.example'));
  assert.deepEqual(f.commands, []);assert.deepEqual(f.snapshot, before);
  assert.deepEqual(f.store.getState().interactionUi.drafts, { 'root:0:-:-:link': 'https://after.example' });
  events.onKeyDown({ ...fieldEvent('https://after.example'), key: 'Enter', keyCode: 13 });
  events.onBlur(fieldEvent('https://after.example'));
  assert.equal(f.commands.length, 1);assert.equal(f.commands[0].value, 'https://after.example');
  assert.deepEqual(f.store.getState().interactionUi.drafts, {});f.done();
});

test('repeated color input events produce drafts and one native change/blur terminal', () => {
  const model = interaction();model.rootActions[0].overlay.color.visible = true;model.activeAction = model.rootActions[0];
  const f = fixture(model), events = atom(f, 'overlay-background-color', '#112233', 'color');
  events.onFocus(fieldEvent('#112233'));
  for (const color of ['#223344', '#334455', '#445566']) events.onChange(fieldEvent(color, 'input'));
  assert.equal(f.commands.length, 0);assert.equal(f.snapshot.interaction.activeAction.overlay.backgroundHex, '#112233');
  // The same-value final native Change must commit even if React suppresses
  // its synthetic onChange after the drafts. A later Blur cannot commit twice.
  events.nativeElement.value = '#445566';events.nativeElement.dispatchEvent(new Event('change'));
  assert.equal(f.commands.length, 1, 'native color terminal commits before Blur');
  events.onChange(fieldEvent('#445566', 'change'));events.onBlur(fieldEvent('#445566'));
  assert.equal(f.commands.length, 1);assert.equal(f.commands[0].field, 'overlay-background-color');assert.equal(f.commands[0].value, '#445566');
  assert.equal(f.snapshot.interaction.activeAction.overlay.backgroundHex, '#445566');
  events.dispose();f.done();
});

test('Escape cancels before blur, and late draft/terminal events never reacquire a field lease', () => {
  const f = fixture(), events = atom(f);
  events.onFocus(fieldEvent('https://before.example'));events.onChange(fieldEvent('https://cancelled.example'));
  events.onKeyDown({ ...fieldEvent('https://cancelled.example'), key: 'Escape', keyCode: 27 });events.onBlur(fieldEvent('https://cancelled.example'));
  assert.equal(f.field('draft', 'late'), false);assert.equal(f.field('commit', 'late', { reason: 'blur' }), false);
  assert.equal(f.commands.length, 0);assert.deepEqual(f.store.getState().interactionUi.drafts, {});f.done();
});

test('IME/229 never commits early; queued blur commits once after composition ends', () => {
  const f = fixture(), events = atom(f);
  events.onFocus(fieldEvent('https://before.example'));events.onCompositionStart(fieldEvent('https://before.example'));
  events.onChange(fieldEvent('composition', 'change'));events.onKeyDown({ ...fieldEvent('composition'), key: 'Enter', keyCode: 229 });
  events.onBlur(fieldEvent('composition'));assert.equal(f.commands.length, 0);
  events.onCompositionEnd(fieldEvent('completed'));events.onBlur(fieldEvent('completed'));
  assert.equal(f.commands.length, 1);assert.equal(f.commands[0].value, 'completed');f.done();
});

test('own action selection flushes one current field before selection using exact addresses', () => {
  const f = fixture();assert.equal(f.field('begin', 'https://before.example'), true);f.field('draft', 'new URL');
  assert.equal(f.command({ kind: 'action-select', address: root(1) }), true);
  assert.deepEqual(f.commands.map(command => command.kind), ['action-field', 'action-select']);
  assert.deepEqual(f.commands.map(command => command.address), [root(0), root(1)]);
  assert.equal(f.field('commit', 'late', { reason: 'blur' }), false);assert.equal(f.commands.length, 2);f.done();
});

test('own selection requested during IME is queued and consumed after its field terminal', () => {
  const f = fixture();f.field('begin', 'https://before.example');f.field('composition-start', 'draft');
  assert.equal(f.command({ kind: 'action-select', address: root(1) }), true);assert.deepEqual(f.commands, []);
  assert.equal(f.field('composition-end', 'composed'), true);
  assert.deepEqual(f.commands.map(command => command.kind), ['action-field', 'action-select']);
  assert.equal(f.field('commit', 'late', { reason: 'blur' }), false);f.done();
});

test('Then/Else field commands retain the complete explicit child address', () => {
  const f = fixture(conditionFixture()), address = child(1, 1);
  assert.equal(f.field('begin', 'https://before.example', { address }), true);
  assert.equal(f.field('commit', 'else child URL', { address, reason: 'blur' }), true);
  assert.deepEqual(f.commands[0].address, address);assert.equal(f.snapshot.interaction.rootActions[0].condition.branches[1].actions[1].link.value, 'else child URL');
  assert.equal(f.snapshot.interaction.rootActions[0].condition.branches[0].actions[1].link.value, 'https://before.example');
  assert.equal(f.field('begin', 'x', { address: child(1, 90) }), false);f.done();
});

test('conditional color value uses the same hex baseline rendered by its typed Atomic field', () => {
  const f = fixture(conditionFixture());f.snapshot.interaction.activeAction.condition.value.text = 'rgb(17, 34, 51)';f.store.getState().publish();
  assert.equal(f.field('begin', '#112233', { field: 'condition-value', baseline: '#112233' }), true);
  assert.equal(f.field('commit', '#445566', { field: 'condition-value', baseline: '#112233', reason: 'change' }), true);
  assert.deepEqual(f.commands[0], { kind: 'condition-value', authorityKey: 'opening-1', address: root(0), value: '#445566' });f.done();
});

test('same-ID foreign opening retirement drops drafts/drag and rejects old receipt callbacks', () => {
  const f = fixture(), previous = f.token;f.field('begin', 'https://before.example');f.field('draft', 'foreign draft');
  f.retire(panel(interaction({ authorityKey: 'opening-2' })));f.store.getState().publish();
  assert.notEqual(f.token, previous);assert.deepEqual(f.store.getState().interactionUi.drafts, {});
  assert.equal(f.store.getState().interactionField(previous, { authorityKey: 'opening-1', address: root(0), field: 'link', baseline: 'https://before.example', phase: 'commit', value: 'foreign draft', reason: 'blur' }), false);
  assert.equal(f.store.getState().cancelInteractionEditor(previous, 'opening-1'), false);assert.deepEqual(f.commands, []);f.done();
});

test('foreign publication within the opening drops field and ordered drag captures without rollback', () => {
  const f = fixture();f.field('begin', 'https://before.example');f.field('draft', 'discard');
  const foreign = clone(f.snapshot);foreign.interaction.rootActions[1].summary = 'Remote action';f.replace(foreign);f.store.getState().publish();
  assert.deepEqual(f.store.getState().interactionUi.drafts, {});assert.equal(f.field('commit', 'discard', { reason: 'blur' }), false);
  assert.equal(f.intent({ kind: 'drag-start', address: root(0) }), true);assert.equal(f.intent({ kind: 'drag-over', index: 1, placement: 'after' }), true);
  const reordered = clone(f.snapshot);reordered.interaction.rootActions[0].summary = 'Foreign ordering';f.replace(reordered);f.store.getState().publish();
  assert.equal(f.store.getState().interactionUi.drag, null);assert.equal(f.command({ kind: 'action-reorder', address: root(0), targetIndex: 1 }), false);
  assert.equal(f.commands.length, 0);f.done();
});

test('own field ACK refreshes the ordered drag baseline, which is consumed before a reorder', () => {
  const f = fixture();f.field('begin', 'https://before.example');f.field('draft', 'before drag');
  assert.equal(f.intent({ kind: 'drag-start', address: root(0) }), true);
  assert.deepEqual(f.commands.map(command => command.kind), ['action-field']);
  assert.equal(f.intent({ kind: 'drag-over', index: 1, placement: 'after' }), true);
  assert.equal(f.command({ kind: 'action-reorder', address: root(0), targetIndex: 1 }), true);
  assert.equal(f.store.getState().interactionUi.drag, null);
  assert.equal(f.command({ kind: 'action-reorder', address: root(0), targetIndex: 1 }), false);assert.equal(f.commands.length, 2);f.done();
});

test('menus validate explicit root addresses and disabled catalog options; State expands without a native write', () => {
  const f = fixture();assert.equal(f.intent({ kind: 'menu-toggle', menu: 'action', address: root(0), preference: 'last' }), true);
  assert.equal(f.store.getState().interactionUi.menuActiveOptionId, 'option-last');
  assert.equal(f.intent({ kind: 'menu-active-option', id: 'option-blocked' }), false);
  assert.equal(f.intent({ kind: 'menu-active-option', id: 'option-first' }), true);
  assert.equal(f.intent({ kind: 'menu-close', restoreFocus: true }), true);
  assert.equal(f.intent({ kind: 'menu-toggle', menu: 'action', address: child(0, 0), preference: 'first' }), false);
  assert.equal(f.intent({ kind: 'state-toggle', address: root(0) }), true);assert.equal(f.store.getState().interactionUi.stateExpanded, true);
  assert.equal(f.commands.length, 0);f.done();
});

function legacyStateModel() {
  const model = interaction();model.rootActions[0].resetState.legacy = true;model.rootActions[0].resetState.canUpdate = true;
  model.layout.legacyState = true;return model;
}
function modernStatePanel(store) {
  const next = clone(store.getState().snapshot);
  next.interaction.rootActions[0].resetState.legacy = false;next.interaction.rootActions[0].resetState.canUpdate = false;
  next.interaction.activeAction = clone(next.interaction.rootActions[0]);next.interaction.layout.legacyState = false;
  return next;
}

test('store owns accepted State upgrade expansion after its exact refreshed modern reset-state DTO', () => {
  const f = fixture(legacyStateModel(), ({ command, store, replace, operation }) => {
    assert.equal(command.kind, 'state-update');assert.equal(operation.isCurrent(), true);
    assert.equal(store.getState().interactionUi.stateExpanded, false);replace(modernStatePanel(store));return true;
  });
  const token = f.token;assert.equal(f.command({ kind: 'state-update', address: root(0) }), true);
  assert.equal(f.token, token);assert.equal(f.store.getState().interactionUi.stateExpanded, true);
  assert.equal(f.store.getState().snapshot.interaction.activeAction.resetState.legacy, false);
  assert.equal(f.commands.length, 1);f.done();
});

for (const mode of ['rejected', 'readonly', 'foreign-source', 'still-legacy', 'retired-opening']) {
  test(`State upgrade ${mode} cannot manufacture React expansion from acceptance or matching IDs`, () => {
    const model = legacyStateModel();if (mode === 'readonly') { model.editable = false;model.rootActions[0].resetState.canUpdate = false; }
    const f = fixture(model, ({ store, replace, retire, operation }) => {
      if (mode === 'rejected' || !store.getState().snapshot.interaction.editable) return false;
      const next = modernStatePanel(store);
      if (mode === 'foreign-source') next.interaction.sourceId = 'foreign';
      if (mode === 'still-legacy') next.interaction.rootActions[0].resetState.legacy = true;
      if (mode === 'retired-opening') {
        assert.equal(operation.acknowledgeOwnUiTransition(), true);next.interaction.authorityKey = 'opening-2';retire(next);
      } else replace(next);
      return true;
    });
    assert.equal(f.command({ kind: 'state-update', address: root(0) }), !['rejected', 'readonly'].includes(mode));
    assert.equal(f.store.getState().interactionUi.stateExpanded, false);f.done();
  });
}

test('readonly Shift remains presentation-only and retirement rejects the old release without resurrecting State', () => {
  const model = interaction({ editable: false }), f = fixture(model), before = clone(f.snapshot), token = f.token;
  assert.equal(f.command({ kind: 'interaction-shift', hidden: true }), true);
  assert.equal(f.store.getState().interactionHidden, true);assert.deepEqual(f.snapshot, before);
  f.retire(panel(interaction({ editable: false, authorityKey: 'opening-2' })));f.store.getState().publish();
  assert.equal(f.store.getState().interactionHidden, false);assert.equal(f.store.getState().interactionUi.stateExpanded, false);
  assert.equal(f.store.getState().interactionCommand(token, { kind: 'interaction-shift', authorityKey: 'opening-1', hidden: false }), false);
  assert.equal(f.commands.length, 1);f.done();
});

test('native optional keyboard parser receives scalar event input and no IME/repeat terminal', () => {
  const f = fixture(), input = { key: 'a', code: 'KeyA', keyCode: 65, repeat: false, isComposing: false, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };
  assert.equal(f.intent({ kind: 'keyboard-input', input: { ...input, isComposing: true } }), false);
  assert.equal(f.intent({ kind: 'keyboard-input', input: { ...input, repeat: true } }), false);
  assert.equal(f.intent({ kind: 'keyboard-input', input: { ...input, target: { nodeType: 1 }, callback() {} } }), true);assert.deepEqual(f.inputs, [input]);
  assert.equal(Object.isFrozen(f.inputs[0]), true);assert.equal(f.intent({ kind: 'keyboard-input', input: { ...input, keyCode: NaN } }), false);
  assert.deepEqual(f.commands[0], { kind: 'interaction-keyboard', authorityKey: 'opening-1', keyCodes: [65], triggerDevice: 'KEYBOARD' });
  delete f.engine.keyboardChord;assert.equal(f.intent({ kind: 'keyboard-input', input }), false);assert.equal(f.commands.length, 1);f.done();
});

test('Shift hides only presentation; cancellation clears private field/drag and rejects stale unmount', () => {
  const f = fixture();f.field('begin', 'https://before.example');f.field('draft', 'retained while Shift');
  assert.equal(f.command({ kind: 'interaction-shift', hidden: true }), true);assert.equal(f.store.getState().interactionHidden, true);
  assert.equal(f.store.getState().interactionUi.drafts['root:0:-:-:link'], 'retained while Shift');
  assert.equal(f.command({ kind: 'interaction-shift', hidden: false }), true);
  assert.equal(f.store.getState().cancelInteractionEditor(f.token, 'foreign-opening'), false);
  assert.equal(f.store.getState().cancelInteractionEditor(f.token, 'opening-1'), true);
  assert.equal(f.field('commit', 'late', { reason: 'blur' }), false);assert.deepEqual(f.store.getState().interactionUi.drafts, {});
  assert.equal(f.commands.length, 2);f.done();
});

test('idle cancellation with or without a dialog emits no state sets; active cancellation consumes private field and drag leases', () => {
  for (const model of [undefined, interaction()]) {
    const f = fixture(model), nativeBefore = clone(f.snapshot);let notifications = 0;const unsubscribe = f.store.subscribe(() => notifications++);
    f.store.getState().cancelInteractions();f.store.getState().cancelInteractions();
    assert.equal(notifications, 0);assert.equal(f.commands.length, 0);
    if (model) {
      f.field('begin', 'https://before.example');f.field('draft', 'Cancelled draft');
      f.intent({ kind: 'menu-toggle', menu: 'action', address: root(0), preference: 'first' });
      f.store.getState().cancelInteractions();
      assert.equal(f.field('commit', 'Cancelled draft', { reason: 'blur' }), false);
      assert.deepEqual(f.store.getState().interactionUi.drafts, {});assert.equal(f.store.getState().interactionUi.menu, null);
      assert.equal(f.intent({ kind: 'drag-start', address: root(0) }), true);
      f.store.getState().cancelInteractions();assert.equal(f.store.getState().interactionUi.drag, null);
      assert.equal(f.command({ kind: 'action-reorder', address: root(0), targetIndex: 1 }), false);
      notifications = 0;f.store.getState().cancelInteractions();assert.equal(notifications, 0);
      assert.equal(f.commands.length, 0, 'cancellation does not preview or roll back a document record');
    }
    assert.deepEqual(f.closes, [], 'React cancellation does not invoke a native dialog terminal');
    assert.deepEqual(f.snapshot, nativeBefore, 'the canonical fixture presentation remains owned by its native port');
    unsubscribe();f.done();
  }
});

test('ordinary publication with no dialog DTO preserves closed UI identity and emits no additional reset set', () => {
  const f = fixture(undefined), originalUi = f.store.getState().interactionUi;let notifications = 0, interactionNotifications = 0;
  const unsubscribe = f.store.subscribe((next, previous) => { notifications++;if (next.interactionUi !== previous.interactionUi) interactionNotifications++; });
  f.store.getState().publish();
  assert.equal(notifications, 1, 'one new main-panel presentation is published');
  assert.equal(interactionNotifications, 0, 'a missing dialog cannot republish identical closed UI');
  assert.equal(f.store.getState().interactionUi, originalUi);
  f.store.getState().cancelInteractions();assert.equal(notifications, 1);assert.deepEqual(f.closes, []);assert.deepEqual(f.commands, []);
  unsubscribe();f.done();
});

test('an explicit synchronous native UI terminal is accepted once, retires the old lease, and captures fresh authority', () => {
  let saved, acknowledgements;
  const f = fixture(interaction(), ({ operation, retire }) => {
    saved = operation.acknowledgeOwnUiTransition;retire(panel(null));
    acknowledgements = [saved(), saved()];return true;
  }), previous = f.token;
  assert.equal(f.command({ kind: 'interaction-close', reason: 'close-button' }), true);
  assert.deepEqual(acknowledgements, [true, false]);assert.equal(saved(), false, 'late callback cannot acknowledge a later execution');
  assert.notEqual(f.token, previous);assert.equal(f.store.getState().snapshot.interaction, null);assert.equal(f.released.length, 1);
  assert.equal(f.store.getState().interactionCommand(previous, { kind: 'interaction-close', reason: 'escape', authorityKey: 'opening-1' }), false);f.done();
});

test('ordinary unmarked stale success and rejected native terminals never receive own-transition acceptance', () => {
  const unmarked = fixture(interaction(), ({ retire }) => { retire(panel(null));return true; });
  assert.equal(unmarked.command({ kind: 'interaction-close', reason: 'close-button' }), false);assert.equal(unmarked.released.length, 1);unmarked.done();
  let late;
  const rejected = fixture(interaction(), ({ operation, retire }) => { late = operation.acknowledgeOwnUiTransition;retire(panel(null));assert.equal(late(), true);return false; });
  assert.equal(rejected.command({ kind: 'interaction-close', reason: 'close-button' }), false);assert.equal(late(), false);rejected.done();
});

test('foreign engine connection or reentrant retirement after acknowledgement rejects the captured execution', () => {
  let acknowledgement;
  const f = fixture(interaction(), ({ operation, store, engine }) => {
    const foreign = { ...engine, capture: () => 'foreign-token', isCurrent: () => true, read: () => panel(interaction({ authorityKey: 'foreign-opening' })), execute: () => false, release() {} };
    store.getState().connect(foreign);acknowledgement = operation.acknowledgeOwnUiTransition();return true;
  });
  assert.equal(f.command({ kind: 'action-select', address: root(1) }), false);assert.equal(acknowledgement, false);
  assert.equal(f.store.getState().snapshot.interaction.authorityKey, 'foreign-opening');f.done();
  const after = fixture(interaction(), ({ operation, store }) => { assert.equal(operation.acknowledgeOwnUiTransition(), true);store.getState().disconnect();return true; });
  assert.equal(after.command({ kind: 'interaction-close', reason: 'outside' }), false);assert.equal(after.store.getState().token, null);after.done();
});

test('accepted old-scope retirement never authorizes a second selection write after a field terminal', () => {
  const f = fixture(interaction(), ({ operation, retire }) => { retire(panel(interaction({ authorityKey: 'new-opening' })));assert.equal(operation.acknowledgeOwnUiTransition(), true);return true; });
  f.field('begin', 'https://before.example');f.field('draft', 'terminal');
  assert.equal(f.command({ kind: 'action-select', address: root(1) }), false);
  assert.deepEqual(f.commands.map(command => command.kind), ['action-field']);assert.equal(f.store.getState().snapshot.interaction.authorityKey, 'new-opening');f.done();
});

test('placement preserves inspector/canvas geometry, viewport bounds and local State expansion', () => {
  const model = interaction(), closed = fixture(model);const state = closed.store.getState().interactionUi;
  const inspector = ui.prototypeInteractionPlacement(model, state, { width: 1000, height: 700, anchor: { left: 900, top: 680 }, inspectorLeft: 750 });
  assert.equal(inspector.dialog.left, 511);assert.equal(inspector.dialog.top, 438);assert.equal(inspector.scrollable, false);
  const expanded = ui.prototypeInteractionPlacement(model, { ...state, stateExpanded: true }, { width: 300, height: 260, anchor: { left: 200, top: 200 }, inspectorLeft: 200 });
  assert.equal(expanded.dialog.left, 12);assert.equal(expanded.dialog.top, 12);assert.equal(expanded.dialog.maxHeight, 236);assert.equal(expanded.scrollable, true);
  const canvas = ui.prototypeInteractionPlacement({ ...model, layout: { ...model.layout, anchorKind: 'canvas', canvasX: 990, canvasY: 680 } }, state,
    { width: 1000, height: 700, anchor: { left: 0, top: 0 }, inspectorLeft: 0 });
  assert.equal(canvas.dialog.left, 746);assert.equal(canvas.dialog.top, 710);assert.deepEqual(canvas.canvasAnchor, { left: 990, top: 702 });closed.done();
});

test('actual complete organism renders readonly inspection/conditional cards and hidden mounted presentation', () => {
  const f = fixture(conditionFixture()), model = { ...f.store.getState().snapshot.interaction, editable: false };
  const html = ui.renderToStaticMarkup(ui.createElement(ui.PrototypeInteractionEditor, { snapshot: model, ui: f.store.getState().interactionUi, hidden: true,
    placement: { left: 12, top: 14 }, onCommand() {}, onField() {}, onUi() {} }));
  assert.match(html, /role="dialog" aria-label="Interaction" aria-hidden="true"/);assert.match(html, /visibility:hidden;pointer-events:none/);
  assert.match(html, /data-prototype-conditional-branch="0"/);assert.match(html, /data-prototype-conditional-branch="1"/);
  assert.equal((html.match(/class="prototype-conditional-branch-action"/g) || []).length, 4);
  assert.match(html, /data-prototype-interaction-action-select="1"/);assert.doesNotMatch(html, /private-native|innerHTML/);
  const inspect = html.match(/<button\b[^>]*data-prototype-interaction-action-select="1"[^>]*>/)?.[0];
  assert.ok(inspect);assert.doesNotMatch(inspect, /\sdisabled(?:=|\s|>)/);
  f.done();
});
