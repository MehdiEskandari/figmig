import assert from 'node:assert/strict';
import test from 'node:test';
import { capturePrototypeInteractionCommand, prototypeInteractionCommandWrites } from './prototype-interaction-command-contract.js';

// Deliberately scalar UI fixtures: these tests cover intent capture only. Full
// native record authoring and installed prepare/ACK are separate owners/tests.
const root = actionIndex => ({ scope: 'root', actionIndex, branchIndex: null, branchActionIndex: null });
const child = (branchIndex, branchActionIndex) => ({ scope: 'branch', actionIndex: 2, branchIndex, branchActionIndex });
const control = () => ({ visible: true, enabled: true });
const options = (...values) => values.map(value => ({ kind: 'option', value, visible: true, disabled: false }));
const context = { available: true, editable: true };
function action(address, draft = false) {
  return { address, draft, canSelect: address.scope === 'root', canRemove: !draft,
    canMoveUp: !draft, canMoveDown: !draft, canDrag: !draft && address.scope === 'root',
    actionControl: control(), actionOptions: options('URL', 'NAVIGATE', ''),
    link: { ...control(), newTabControl: control() },
    variable: { ...control(), options: options('variable'), value: { ...control(), resolvedType: 'FLOAT' } },
    variableMode: { collection: control(), collectionOptions: options('collection'), mode: control(), modeOptions: options('mode') },
    animation: { target: control(), targets: options('animation'), behaviorControl: control(), behaviors: options('PLAY'), playhead: control() },
    media: { target: control(), targets: options('video'), behaviorControl: control(), behaviors: options('PLAY'),
      directionControl: control(), directions: options('SKIP_BACKWARD'), timestamp: control(), offset: control() },
    destination: { ...control(), options: options('destination') },
    overlay: { positionControl: control(), positions: options('CENTER'), closeOutsideControl: control(),
      backgroundControl: control(), color: control(), opacity: control() },
    transition: { control: control(), options: options('DISSOLVE'), directionControl: control(), directions: options('LEFT'),
      easingControl: control(), easings: options('CUSTOM_CUBIC'), duration: control(), bezierInput: control(),
      matchingControl: control(), flipControl: control() },
    resetState: { visible: true, canUpdate: true, scrollControl: control(), videoControl: control() }, condition: null };
}
function fixture() {
  const actions = [action(root(0)), action(root(1)), action(root(2))];
  const condition = { visible: true, variable: control(), variableOptions: options('', 'variable'),
    operatorControl: control(), operatorOptions: options('EQUALS'), value: { ...control(), resolvedType: 'STRING' },
    branches: [0, 1].map(branchIndex => ({ branchIndex, canAdd: true,
      actions: [action(child(branchIndex, 0))], appendAction: action(child(branchIndex, 1), true) })) };
  actions[2].condition = condition;
  return { authorityKey: 'opaque-opening', editable: true, canAdd: true,
    activeAddress: root(1), rootActions: actions, appendAction: action(root(3), true),
    matching: { canSelect: true }, trigger: { menu: { entries: options('ON_CLICK', 'ON_KEY_DOWN') },
      keyboard: control(), delay: control(), mediaHit: control() } };
}
const command = (kind, values = {}) => ({ kind, authorityKey: 'opaque-opening', ...values });
const capture = (value, snapshot = fixture(), scope = context) => capturePrototypeInteractionCommand(value, snapshot, scope);

test('capture strips unknown records/callbacks and freezes copied authority/address/keyboard scalars', () => {
  const address = child(1, 0), value = command('action-field', { address, field: 'link', value: 'https://example.test',
    document: { private: true }, callback() {}, activeActionIndex: 0 });
  const result = capture(value);assert.deepEqual(result, { kind: value.kind, authorityKey: value.authorityKey,
    address, field: 'link', value: value.value });assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.address), true);assert.notEqual(result.address, address);
  address.branchIndex = 0;assert.equal(result.address.branchIndex, 1);
  const keyCodes = [17, 13], keyboard = capture(command('interaction-keyboard', { keyCodes, triggerDevice: 'KEYBOARD' }));
  keyCodes[0] = 91;assert.deepEqual(keyboard.keyCodes, [17, 13]);assert.equal(Object.isFrozen(keyboard.keyCodes), true);
});

test('stale authority, unavailable context, readonly writes and disabled/hidden controls cannot dispatch', () => {
  const value = command('action-field', { address: root(0), field: 'link', value: 'x' });
  assert.equal(capture({ ...value, authorityKey: 'closed-opening' }), null);
  assert.equal(capture(value, fixture(), { ...context, available: false }), null);
  assert.equal(capture(value, fixture(), { ...context, editable: false }), null);
  const snapshot = fixture();snapshot.editable = false;assert.equal(capture(value, snapshot), null);
  snapshot.editable = true;snapshot.rootActions[0].link.enabled = false;assert.equal(capture(value, snapshot), null);
  snapshot.rootActions[0].link.enabled = true;snapshot.rootActions[0].link.visible = false;assert.equal(capture(value, snapshot), null);
  assert.equal(capture(command('unknown-native-function', { address: root(0) })), null);
});

test('conditional addresses are exact and never default to the active root or another branch', () => {
  const valid = command('action-field', { address: child(1, 0), field: 'link', value: 'Else URL' });
  assert.equal(capture(valid).address.branchIndex, 1);
  for (const address of [null, {}, { ...root(0), branchIndex: undefined }, { ...child(0, 0), branchIndex: 2 },
    { ...child(0, 0), actionIndex: 0 }, child(0, 9), { ...root(0), actionIndex: -1 }, { ...root(0), actionIndex: 0.5 }])
    assert.equal(capture({ ...valid, address }), null);
  const snapshot = fixture();snapshot.rootActions[2].condition.visible = false;assert.equal(capture(valid, snapshot), null);
});

test('append, selection, move/remove/reorder have distinct DTO capabilities and valid destinations', () => {
  assert.ok(capture(command('action-add', { address: root(3) })));
  assert.ok(capture(command('action-add', { address: child(1, 1) })));
  assert.equal(capture(command('action-add', { address: root(0) })), null);
  assert.equal(capture(command('action-remove', { address: root(3) })), null);
  assert.equal(capture(command('action-select', { address: child(0, 0) })), null);
  assert.ok(capture(command('action-reorder', { address: root(0), targetIndex: 1 })));
  for (const targetIndex of [-1, 0, 3, 20, 0.5]) assert.equal(capture(command('action-reorder', { address: root(0), targetIndex })), null);
  assert.equal(capture(command('action-reorder', { address: child(0, 0), targetIndex: 1 })), null);
  assert.equal(capture(command('action-move', { address: root(0), direction: 0 })), null);
  const snapshot = fixture();snapshot.rootActions[0].canMoveUp = false;
  assert.equal(capture(command('action-move', { address: root(0), direction: -1 }), snapshot), null);
});

const catalogFields = { 'variable-target': 'variable', 'variable-collection': 'collection', 'variable-mode': 'mode',
  'animation-target': 'animation', 'animation-behavior': 'PLAY', 'media-target': 'video', 'media-behavior': 'SKIP_BACKWARD',
  destination: 'destination', transition: 'DISSOLVE', 'transition-direction': 'LEFT', easing: 'CUSTOM_CUBIC', 'overlay-position': 'CENTER' };
for (const [field, value] of Object.entries(catalogFields)) {
  test(`${field} captures an eligible exact option and rejects a forged catalog value`, () => {
    assert.ok(capture(command('action-field', { address: root(0), field, value })));
    assert.equal(capture(command('action-field', { address: root(0), field, value: 'other' })), null);
  });
}

test('disabled/invisible options do not become writable through the command contract', () => {
  for (const property of ['disabled', 'visible']) {
    const snapshot = fixture();snapshot.rootActions[0].destination.options[0][property] = property === 'disabled';
    assert.equal(capture(command('action-field', { address: root(0), field: 'destination', value: 'destination' }), snapshot), null);
  }
});

test('draft numeric/color grammar remains native while non-scalar and unknown fields are rejected', () => {
  for (const field of ['link', 'playhead-time', 'media-time', 'media-skip-amount', 'duration', 'easing-function', 'overlay-background-color', 'overlay-background-opacity'])
    assert.equal(capture(command('action-field', { address: root(0), field, value: 'native draft grammar' })).value, 'native draft grammar');
  assert.equal(capture(command('action-field', { address: root(0), field: 'node-record', value: 'x' })), null);
  for (const value of [{ expression: 'private' }, [], null, Infinity, NaN])
    assert.equal(capture(command('action-value', { address: root(0), field: 'variable-value', value })), null);
  const snapshot = fixture();snapshot.rootActions[0].variable.value.resolvedType = 'BOOLEAN';
  assert.ok(capture(command('action-value', { address: root(0), field: 'variable-value', value: true }), snapshot));
  assert.equal(capture(command('action-value', { address: root(0), field: 'variable-value', value: 'true' }), snapshot), null);
});

test('condition/State/Bezier commands retain root authority and cannot target a child card', () => {
  for (const kind of ['condition-field', 'condition-value', 'easing-flip', 'state-update']) {
    const value = command(kind, { address: root(2), ...(kind === 'condition-field' ? { field: 'operator', value: 'EQUALS' }
      : kind === 'condition-value' ? { value: 'expected string' } : {}) });
    assert.ok(capture(value));assert.equal(capture({ ...value, address: child(0, 0) }), null);
  }
  assert.equal(capture(command('condition-field', { address: root(2), field: 'operator', value: 'FORGED' })), null);
});

test('boolean controls reject coercion and independent locked destination capabilities', () => {
  for (const field of ['open-in-new-tab', 'transition-smart-animate', 'overlay-close-outside', 'overlay-background-enabled', 'reset-scroll-position', 'reset-video-state']) {
    assert.ok(capture(command('action-boolean', { address: root(0), field, value: false })));
    assert.equal(capture(command('action-boolean', { address: root(0), field, value: 'false' })), null);
  }
  const snapshot = fixture();snapshot.rootActions[0].overlay.backgroundControl.enabled = false;
  assert.equal(capture(command('action-boolean', { address: root(0), field: 'overlay-background-enabled', value: true }), snapshot), null);
});

test('keyboard/trigger capabilities and close reasons capture only declared values', () => {
  assert.ok(capture(command('interaction-trigger', { value: 'ON_CLICK' })));
  assert.equal(capture(command('interaction-trigger', { value: 'FORGED' })), null);
  for (const keyCodes of [[], [0], [-1], [1.5], ['13'], Array(17).fill(13)])
    assert.equal(capture(command('interaction-keyboard', { keyCodes, triggerDevice: 'KEYBOARD' })), null);
  assert.equal(capture(command('interaction-close', { reason: 'save-as' })), null);
  for (const kind of ['action-select', 'matching-select', 'interaction-close', 'interaction-shift']) {
    const value = command(kind, { address: root(0), reason: 'outside', hidden: true });
    assert.ok(capture(value, fixture(), { ...context, editable: false }));
    assert.equal(prototypeInteractionCommandWrites(value), false);
  }
  assert.equal(prototypeInteractionCommandWrites(command('action-type')), true);
});
