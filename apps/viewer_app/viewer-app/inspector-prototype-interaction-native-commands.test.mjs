import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorPrototypeInteractionNativeCommands } from './inspector-prototype-interaction-native-commands.js';

const authorityKey = 'native-opening-17';
const rootAddress = actionIndex => ({ scope: 'root', actionIndex, branchIndex: null, branchActionIndex: null });
const branchAddress = (actionIndex = 1, branchIndex = 1, branchActionIndex = 1) =>
  ({ scope: 'branch', actionIndex, branchIndex, branchActionIndex });
const root = rootAddress(1), branch = branchAddress();
const command = (kind, extra = {}) => ({ kind, authorityKey, ...extra });

// Each table entry names the installed native declaration and the complete
// forwarded positional contract. Deliberately different active/root/child
// indices catch accidental fallback to whichever row is currently selected.
const rootText = [
  ['link', 'setPrototypeInteractionLink'],
  ['variable-target', 'setPrototypeInteractionVariableTarget'],
  ['variable-collection', 'setPrototypeInteractionVariableCollection'],
  ['variable-mode', 'setPrototypeInteractionVariableMode'],
  ['animation-target', 'setPrototypeInteractionAnimationTarget'],
  ['animation-behavior', 'setPrototypeInteractionAnimationBehavior'],
  ['playhead-time', 'setPrototypeInteractionPlayheadTime'],
  ['media-target', 'setPrototypeInteractionMediaTarget'],
  ['media-behavior', 'setPrototypeInteractionMediaBehavior'],
  ['media-time', 'setPrototypeInteractionMediaTime'],
  ['media-skip-amount', 'setPrototypeInteractionMediaSkipAmount'],
  ['transition', 'setPrototypeInteractionTransition'],
  ['transition-direction', 'setPrototypeInteractionTransitionDirection'],
  ['easing', 'setPrototypeInteractionEasing'],
  ['duration', 'setPrototypeInteractionDuration'],
  ['easing-function', 'setPrototypeInteractionEasingFunction'],
];
const branchText = [
  ['link', 'setPrototypeConditionalBranchLink'],
  ['variable-target', 'setPrototypeConditionalBranchVariable'],
  ['variable-collection', 'setPrototypeConditionalBranchCollection'],
  ['variable-mode', 'setPrototypeConditionalBranchMode'],
  ['animation-target', 'setPrototypeConditionalBranchAnimationTarget'],
  ['animation-behavior', 'setPrototypeConditionalBranchAnimationBehavior'],
  ['playhead-time', 'setPrototypeConditionalBranchPlayheadTime'],
  ['media-target', 'setPrototypeConditionalBranchMediaTarget'],
  ['media-behavior', 'setPrototypeConditionalBranchMediaBehavior'],
  ['media-time', 'setPrototypeConditionalBranchMediaTime'],
  ['media-skip-amount', 'setPrototypeConditionalBranchMediaSkipAmount'],
];
const rootBoolean = [
  ['open-in-new-tab', 'setPrototypeInteractionOpenInNewTab'],
  ['transition-smart-animate', 'setPrototypeInteractionSmartAnimate'],
  ['reset-scroll-position', 'setPrototypeInteractionResetScrollPosition'],
  ['reset-video-state', 'setPrototypeInteractionResetVideoState'],
];
const cases = [
  ...rootText.map(([field, name]) => ({ name, cmd: command('action-field', { address: root, field, value: 'native-parser-input' }),
    args: ['source', 'interaction', 'native-parser-input', 1, '$metadata'] })),
  ...branchText.map(([field, name]) => ({ name, conditional: true,
    cmd: command('action-field', { address: branch, field, value: 'native-parser-input' }),
    args: ['source', 'interaction', 1, 1, 'native-parser-input', '$metadata', 1] })),
  ...rootBoolean.map(([field, name]) => ({ name, cmd: command('action-boolean', { address: root, field, value: false }),
    args: ['source', 'interaction', false, 1, '$metadata'] })),
  { name: 'setPrototypeInteractionTrigger', cmd: command('interaction-trigger', { value: 'AFTER_TIMEOUT' }),
    args: ['source', 'interaction', 'AFTER_TIMEOUT', '$metadata'] },
  { name: 'setPrototypeInteractionAfterDelay', cmd: command('interaction-delay', { value: '1.23' }),
    args: ['source', 'interaction', '1.23', '$metadata'] },
  { name: 'setPrototypeInteractionMediaHitTime', cmd: command('interaction-media-hit', { value: '0:01.23' }),
    args: ['source', 'interaction', '0:01.23', '$metadata'] },
  { name: 'setPrototypeInteractionKeyboardTrigger', cmd: command('interaction-keyboard', { keyCodes: [91, 13], triggerDevice: 'KEYBOARD' }),
    args: ['source', 'interaction', [91, 13], 'KEYBOARD', '$metadata'] },
  { name: 'setPrototypeInteractionAction', cmd: command('action-type', { address: root, value: 'URL' }),
    args: ['source', 'interaction', 'URL', 1, '$metadata'] },
  { name: 'setPrototypeInteractionAction', label: 'explicit root append',
    cmd: command('action-type', { address: rootAddress(3), value: 'URL' }), args: ['source', 'interaction', 'URL', 3, '$metadata'] },
  { name: 'setPrototypeConditionalBranchAction', conditional: true,
    cmd: command('action-type', { address: branch, value: 'URL' }), args: ['source', 'interaction', 1, 1, 'URL', '$metadata', 1] },
  { name: 'setPrototypeConditionalBranchAction', label: 'explicit branch append', conditional: true,
    cmd: command('action-type', { address: branchAddress(1, 0, 2), value: 'URL' }), args: ['source', 'interaction', 0, 2, 'URL', '$metadata', 1] },
  { name: 'selectPrototypeInteractionAction', cmd: command('action-select', { address: root }), args: ['source', 'interaction', 1, '$metadata'] },
  { name: 'beginPrototypeInteractionAction', cmd: command('action-add', { address: rootAddress(3) }), args: ['source', 'interaction', '$metadata'] },
  { name: 'beginPrototypeConditionalBranchAction', conditional: true,
    cmd: command('action-add', { address: branchAddress(1, 0, 2) }), args: ['source', 'interaction', 0, 1, '$metadata'] },
  { name: 'removePrototypeInteractionAction', cmd: command('action-remove', { address: root }), args: ['source', 'interaction', 1, '$metadata'] },
  { name: 'removePrototypeConditionalBranchAction', conditional: true,
    cmd: command('action-remove', { address: branch }), args: ['source', 'interaction', 1, 1, '$metadata', 1] },
  { name: 'movePrototypeInteractionAction', cmd: command('action-move', { address: root, direction: 1 }), args: ['source', 'interaction', 1, 1, '$metadata'] },
  { name: 'movePrototypeConditionalBranchAction', conditional: true,
    cmd: command('action-move', { address: branch, direction: -1 }), args: ['source', 'interaction', 1, 1, -1, '$metadata', 1] },
  { name: 'reorderPrototypeInteractionAction', cmd: command('action-reorder', { address: root, targetIndex: 2 }), args: ['source', 'interaction', 1, 2, '$metadata'] },
  { name: 'setPrototypeInteractionVariableValue', cmd: command('action-value', { address: root, field: 'variable-value', value: false }),
    args: ['source', 'interaction', false, 1, '$metadata'] },
  { name: 'setPrototypeConditionalBranchVariableValue', conditional: true,
    cmd: command('action-value', { address: branch, field: 'variable-value', value: 0 }), args: ['source', 'interaction', 1, 1, 0, '$metadata', 1] },
  { name: 'setPrototypeConditionalVariable', conditional: true,
    cmd: command('condition-field', { address: root, field: 'variable', value: 'variable-id' }), args: ['source', 'interaction', 'variable-id', 1, '$metadata'] },
  { name: 'setPrototypeConditionalOperator', conditional: true,
    cmd: command('condition-field', { address: root, field: 'operator', value: 'EQUALS' }), args: ['source', 'interaction', 'EQUALS', 1, '$metadata'] },
  { name: 'setPrototypeConditionalValue', conditional: true,
    cmd: command('condition-value', { address: root, value: false }), args: ['source', 'interaction', false, 1, '$metadata'] },
  { name: 'flipPrototypeInteractionEasingFunction', cmd: command('easing-flip', { address: root }), args: ['source', 'interaction', 1, '$metadata'] },
  { name: 'updatePrototypeInteractionStateManagement', cmd: command('state-update', { address: root }), args: ['source', 'interaction', '$metadata'] },
  { name: 'selectPrototypeMatchingInteractions', cmd: command('matching-select'), args: ['$metadata'] },
  { name: 'closePrototypeInteractionEditorFromControl', cmd: command('interaction-close', { reason: 'escape' }), args: ['$metadata'] },
  { name: 'shiftInteractionUi', cmd: command('interaction-shift', { hidden: true }), args: [true, '$metadata'] },
  { name: 'setPrototypeOverlayPositionType', cmd: command('action-field', { address: root, field: 'overlay-position', value: 'TOP_LEFT' }),
    args: ['destination-a', 'TOP_LEFT', '$metadata'] },
  { name: 'setPrototypeOverlayCloseOnOutside', cmd: command('action-boolean', { address: root, field: 'overlay-close-outside', value: false }),
    args: ['destination-a', false, '$metadata'] },
  { name: 'setPrototypeOverlayBackgroundEnabled', cmd: command('action-boolean', { address: root, field: 'overlay-background-enabled', value: true }),
    args: ['destination-a', true, '$metadata'] },
  { name: 'setPrototypeOverlayBackgroundColor', label: 'color preserves native opacity',
    cmd: command('action-field', { address: root, field: 'overlay-background-color', value: '#123456' }),
    args: ['destination-a', '#123456', null, '$metadata'] },
  { name: 'setPrototypeOverlayBackgroundColor', label: 'opacity preserves addressed native color',
    cmd: command('action-field', { address: root, field: 'overlay-background-opacity', value: '12.5' }),
    args: ['destination-a', 'rgba(9, 8, 7, .25)', '12.5', '$metadata'] },
];
const portNames = [...new Set(cases.map(row => row.name)), 'setCapturedDestination',
  'setPrototypeInteractionDestination', 'setPrototypeConditionalBranchDestination'];

function fixture(conditional = false) {
  const children = () => [{ connectionType: 'URL', url: 'first' }, { connectionType: 'URL', url: 'second' }];
  const interaction = { id: 'interaction', actions: [
    { connectionType: 'URL', url: 'active-before' },
    conditional ? { connectionType: 'CONDITIONAL', conditionalBlocks: [{ actions: children() }, { actions: children() }] }
      : { connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY', destinationId: 'destination-a' },
    { connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY', destinationId: 'destination-b' },
  ] };
  const node = { id: 'source', pageId: 'page', prototypeInteractions: [interaction], unknown: { keep: [false, null] } };
  const targetA = { id: 'destination-a', pageId: 'page', overlayBackgroundAppearance: { backgroundColor: 'rgba(9, 8, 7, .25)' } };
  const targetB = { id: 'destination-b', pageId: 'page', overlayBackgroundAppearance: { backgroundColor: 'rgba(1, 2, 3, .5)' } };
  const nodes = new Map([node, targetA, targetB].map(record => [record.id, record]));
  const state = { editor: { nodeId: 'source', interactionId: 'interaction', actionIndex: 0 },
    authorityKey, current: true, editable: true, locked: new Set(), calls: [], result: true,
    hook: null, getNodeHook: null, authorityHook: null, overlayHook: null };
  const source = { page: { id: 'page' }, node: targetB,
    interactionCatalog: { authorityKey }, records: [...nodes.values()].map(record => ({
      owner: 'document', id: record.id, record, version: 'captured-version', fingerprint: JSON.stringify(record),
    })) };
  const metadata = { isCurrent: () => state.current };
  const native = {
    getInteractionEditor: () => state.editor,
    currentAuthority(key, editor) { state.authorityHook?.();return key === state.authorityKey && editor === state.editor; },
    getNodeById(id) { state.getNodeHook?.(id);return nodes.get(id); },
    prototypeInteractionById(record, id) { return record.prototypeInteractions?.find(entry => entry.id === id) || null; },
    prototypeInteractionActionType({ actions }) { const action = actions[0];return action?.conditionalBlocks || action?.connectionType === 'CONDITIONAL'
      ? 'CONDITIONAL' : action?.navigationType || action?.connectionType || 'NONE'; },
    nodeEffectivelyLocked: record => state.locked.has(record.id),
    viewerSessionAllowsMutation() { state.hook?.();return state.editable; },
    prototypeOverlaySettings(record) { state.overlayHook?.();return { backgroundColor: record.overlayBackgroundAppearance.backgroundColor }; },
  };
  for (const name of portNames) native[name] = (...args) => {
    state.calls.push({ name, args });return typeof state.result === 'function' ? state.result(name, args) : state.result;
  };
  const router = createInspectorPrototypeInteractionNativeCommands(native);
  return { router, native, state, source, metadata, node, nodes, interaction, targetA, targetB };
}

for (const row of cases) test(`native route ${row.name}: ${row.label || row.cmd.kind + ':' + (row.cmd.field || row.cmd.address?.scope || '')}`, () => {
  const f = fixture(row.conditional);
  const before = structuredClone(f.source);
  assert.equal(f.router.execute(f.source, row.cmd, f.metadata), true);
  assert.equal(f.state.calls.length, 1);
  const expected = row.args.map(value => value === '$metadata' ? f.metadata : value);
  assert.deepEqual(f.state.calls[0], { name: row.name, args: expected });
  assert.equal(f.state.calls[0].args[row.args.indexOf('$metadata')], f.metadata);
  assert.deepEqual(f.source, before, 'the router must not transform or install native records');
});

test('route argument metadata/address slots match exact installed native AST declarations', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  for (const row of cases.filter(row => row.name !== 'shiftInteractionUi')) {
    const fn = parseAst(viewerFunctionSource(source, row.name)).body[0];
    const names = fn.params.map(param => param.type === 'AssignmentPattern' ? param.left.name : param.name);
    assert.equal(names[row.args.indexOf('$metadata')], 'mutationMetadata', row.name);
    assert.equal(names.length, row.args.length + (row.name === 'closePrototypeInteractionEditorFromControl' ? 1 : 0), row.name);
    const rootIndex = row.name.startsWith('setPrototypeConditionalBranch')
      || ['removePrototypeConditionalBranchAction', 'movePrototypeConditionalBranchAction'].includes(row.name);
    if (rootIndex) assert.equal(names.at(-1), 'rootActionIndex', row.name);
    if (row.name === 'beginPrototypeConditionalBranchAction') assert.deepEqual(names.slice(2), ['branchIndex', 'rootActionIndex', 'mutationMetadata']);
    if (row.name.startsWith('setPrototypeConditional') && !row.name.includes('Branch'))
      assert.equal(names[3], 'rootActionIndex', row.name);
    if (row.name.startsWith('setPrototypeInteraction') && row.args.length === 5 && row.name !== 'setPrototypeInteractionKeyboardTrigger')
      assert.equal(names[3], 'actionIndex', row.name);
  }
});

test('destination writes use only the captured batch port for root and both conditional branches', () => {
  for (const address of [root, branchAddress(1, 0, 0), branchAddress(1, 1, 1)]) {
    const f = fixture(address.scope === 'branch');
    assert.equal(f.router.execute(f.source, command('action-field', { address, field: 'destination', value: 'destination-b' }), f.metadata), true);
    assert.deepEqual(f.state.calls, [{ name: 'setCapturedDestination', args: [f.source,
      { nodeId: 'source', interactionId: 'interaction', address, destinationId: 'destination-b' }, f.metadata] }]);
    assert.equal(Object.isFrozen(f.state.calls[0].args[1]), true);
    assert.equal(Object.isFrozen(f.state.calls[0].args[1].address), true);
  }
  const f = fixture();delete f.native.setCapturedDestination;
  assert.equal(f.router.execute(f.source, command('action-field', { address: root, field: 'destination', value: 'destination-b' }), f.metadata), false);
  assert.equal(f.state.calls.length, 0, 'legacy uncaptured destination setters are never a fallback');
});

test('captured destination planner alone decides required incidental locks, with no premature source write', () => {
  const f = fixture();f.state.locked.add('destination-b');
  f.native.setCapturedDestination = (source, intent, metadata) => {
    assert.equal(source, f.source);assert.equal(intent.address.actionIndex, 1);assert.equal(metadata, f.metadata);
    return false; // Actual planner may need overlay initialization/first flow.
  };
  assert.equal(f.router.execute(f.source, command('action-field', { address: root, field: 'destination', value: 'destination-b' }), f.metadata), false);
  assert.equal(f.state.calls.length, 0);
});

const deniedScopes = [
  ['absent native metadata', f => { f.metadata = null; }],
  ['retired metadata', f => { f.state.current = false; }],
  ['closed editor', f => { f.state.editor = null; }],
  ['same-ID reopen authority', f => { f.state.authorityKey = 'new-opening'; }],
  ['foreign catalog authority', f => { f.source.interactionCatalog.authorityKey = 'foreign'; }],
  ['closed/default source without full catalog', f => { delete f.source.interactionCatalog; }],
  ['missing source receipt', f => { f.source.records.shift(); }],
  ['duplicate source receipt', f => { f.source.records.push(f.source.records[0]); }],
  ['synthetic canonical source', f => { f.source.records[0].record = structuredClone(f.node); }],
  ['foreign page source', f => { f.source.page.id = 'other-page'; }],
  ['missing interaction', f => { f.node.prototypeInteractions = []; }],
  ['unversioned source', f => { f.source.records[0].version = ''; }],
  ['missing fingerprint', f => { f.source.records[0].fingerprint = ''; }],
  ['readonly session', f => { f.state.editable = false; }],
  ['effective source lock', f => { f.state.locked.add('source'); }],
];
for (const [label, arrange] of deniedScopes) test(`native authority denial: ${label}`, () => {
  const f = fixture();arrange(f);
  assert.equal(f.router.execute(f.source, command('interaction-trigger', { value: 'ON_CLICK' }), f.metadata), false);
  assert.equal(f.state.calls.length, 0);
});

test('inherited interaction resolution uses the actual native reader rather than inspecting owned IDs', () => {
  const f = fixture();f.node.prototypeInteractions = [];
  f.native.prototypeInteractionById = (node, id) => node === f.node && id === 'interaction' ? structuredClone(f.interaction) : null;
  assert.equal(f.router.execute(f.source, command('action-field', { address: root, field: 'link', value: 'https://example.test' }), f.metadata), true);
  assert.equal(f.state.calls[0].name, 'setPrototypeInteractionLink');
});

test('readonly view intents remain possible while append UI and durable writes stay denied', () => {
  for (const cmd of [command('action-select', { address: root }), command('matching-select'),
    command('interaction-close', { reason: 'close-button' }), command('interaction-shift', { hidden: false })]) {
    const f = fixture();f.state.editable = false;f.state.locked.add('source');
    assert.equal(f.router.execute(f.source, cmd, f.metadata), true);assert.equal(f.state.calls.length, 1);
  }
  for (const address of [rootAddress(3), branchAddress(1, 0, 2)]) {
    const f = fixture(true);f.state.editable = false;
    assert.equal(f.router.execute(f.source, command('action-add', { address }), f.metadata), false);
    assert.equal(f.state.calls.length, 0);
  }
});

test('malformed, out-of-range and non-append addresses never use native active-action defaults', () => {
  const f = fixture(true);
  const invalid = [undefined, { actionIndex: 1 }, { ...root, actionIndex: -1 }, { ...root, actionIndex: 1.5 },
    { ...root, branchIndex: 0 }, { ...root, actionIndex: 4 }, { ...branch, branchIndex: 2 },
    { ...branch, branchActionIndex: 3 }, { ...branch, actionIndex: 0 }, { ...branch, branchActionIndex: null }];
  for (const address of invalid) assert.equal(f.router.execute(f.source, command('action-type', { address, value: 'URL' }), f.metadata), false);
  for (const address of [root, branch]) assert.equal(f.router.execute(f.source, command('action-add', { address }), f.metadata), false);
  assert.equal(f.state.calls.length, 0);
});

test('root-only controls and branch selection/drag reject nested addresses without invented ports', () => {
  const f = fixture(true);
  const commands = [command('action-select', { address: branch }), command('action-reorder', { address: branch, targetIndex: 0 }),
    command('condition-field', { address: branch, field: 'variable', value: 'v' }), command('condition-value', { address: branch, value: false }),
    command('state-update', { address: branch }), command('easing-flip', { address: branch }),
    ...['transition', 'transition-direction', 'easing', 'duration', 'easing-function', 'overlay-position', 'overlay-background-color', 'overlay-background-opacity']
      .map(field => command('action-field', { address: branch, field, value: 'native-value' })),
    ...[...rootBoolean.map(([field]) => field), 'overlay-close-outside', 'overlay-background-enabled']
      .map(field => command('action-boolean', { address: branch, field, value: true }))];
  for (const cmd of commands) assert.equal(f.router.execute(f.source, cmd, f.metadata), false, cmd.kind + ':' + cmd.field);
  assert.equal(f.state.calls.length, 0);
});

test('only declared scalar fields reach native parsers, including false/zero and frozen keyboard arrays', () => {
  const f = fixture(true);
  const denied = [command('unknown-command'), command('interaction-trigger', { value: {} }),
    command('interaction-keyboard', { keyCodes: [0], triggerDevice: 'KEYBOARD' }),
    command('interaction-keyboard', { keyCodes: [13], triggerDevice: 'UNKNOWN' }),
    command('interaction-keyboard', { keyCodes: Array(17).fill(13), triggerDevice: 'KEYBOARD' }),
    command('action-move', { address: root, direction: 2 }), command('action-reorder', { address: root, targetIndex: 1 }),
    command('action-reorder', { address: root, targetIndex: 3 }),
    command('action-field', { address: root, field: 'constructor', value: 'v' }),
    command('action-field', { address: root, field: 'variable-value', value: 'v' }),
    command('action-boolean', { address: root, field: 'open-in-new-tab', value: 'false' }),
    command('action-value', { address: branch, field: 'variable-value', value: { type: 'expression' } }),
    command('action-value', { address: branch, field: 'variable-value', value: NaN }),
    command('interaction-close', { reason: 'foreign' }), command('interaction-shift', { hidden: 1 })];
  for (const cmd of denied) assert.equal(f.router.execute(f.source, cmd, f.metadata), false);
  assert.equal(f.state.calls.length, 0);
  const codes = [91, 13];
  assert.equal(f.router.execute(f.source, command('interaction-keyboard', { keyCodes: codes, triggerDevice: 'KEYBOARD' }), f.metadata), true);
  assert.notEqual(f.state.calls[0].args[2], codes);assert.equal(Object.isFrozen(f.state.calls[0].args[2]), true);
});

test('overlay edits preflight the addressed captured destination, including effective locks and foreign references', () => {
  const cmd = command('action-field', { address: root, field: 'overlay-background-opacity', value: '50' });
  for (const arrange of [f => f.state.locked.add('destination-a'), f => f.source.records.splice(1, 1),
    f => f.nodes.set('destination-a', structuredClone(f.targetA)), f => { f.targetA.pageId = 'other-page'; },
    f => { f.interaction.actions[1].navigationType = 'SWAP'; }]) {
    const f = fixture();arrange(f);assert.equal(f.router.execute(f.source, cmd, f.metadata), false);assert.equal(f.state.calls.length, 0);
  }
  const f = fixture();
  assert.equal(f.router.execute(f.source, { ...cmd, address: rootAddress(2) }, f.metadata), true);
  assert.equal(f.state.calls[0].args[0], 'destination-b');assert.equal(f.state.calls[0].args[1], 'rgba(1, 2, 3, .5)');
});

test('reentrant readers/permission/overlay changes invalidate before any native command', () => {
  for (const arrange of [
    f => { f.state.hook = () => { f.state.editor = { ...f.state.editor }; }; },
    f => { f.state.getNodeHook = () => { f.state.current = false; }; },
    f => { f.state.authorityHook = () => { f.state.authorityKey = 'foreign'; }; },
    f => { f.native.nodeEffectivelyLocked = () => { f.state.current = false;return false; }; },
  ]) {
    const f = fixture();arrange(f);
    assert.equal(f.router.execute(f.source, command('action-field', { address: root, field: 'link', value: 'v' }), f.metadata), false);
    assert.equal(f.state.calls.length, 0);
  }
  const f = fixture();f.state.overlayHook = () => { f.nodes.set('destination-a', structuredClone(f.targetA)); };
  assert.equal(f.router.execute(f.source, command('action-field', { address: root, field: 'overlay-background-opacity', value: '50' }), f.metadata), false);
  assert.equal(f.state.calls.length, 0);
});

test('native port reentry is denied; own terminal retirement is left to adapter validation', () => {
  const f = fixture();const cmd = command('interaction-shift', { hidden: true });
  f.state.result = () => { assert.equal(f.router.execute(f.source, cmd, f.metadata), false);f.state.editor = null;return true; };
  assert.equal(f.router.execute(f.source, cmd, f.metadata), true);
  assert.equal(f.state.calls.length, 1);
  assert.equal(f.router.execute(f.source, cmd, f.metadata), false);
});

test('missing native setter and false/non-boolean/async/thrown outcomes fail closed', () => {
  const cmd = command('action-field', { address: root, field: 'link', value: 'https://example.test' });
  const missing = fixture();delete missing.native.setPrototypeInteractionLink;
  assert.equal(missing.router.execute(missing.source, cmd, missing.metadata), false);
  assert.equal(missing.state.calls.length, 0);
  for (const result of [false, undefined, 1, Promise.resolve(true), () => { throw new Error('native rejection'); }]) {
    const f = fixture();f.state.result = result;assert.equal(f.router.execute(f.source, cmd, f.metadata), false);assert.equal(f.state.calls.length, 1);
  }
});

test('native construction requires every authority/permission reader', () => {
  for (const name of ['getInteractionEditor', 'currentAuthority', 'getNodeById', 'prototypeInteractionById',
    'prototypeInteractionActionType', 'nodeEffectivelyLocked', 'viewerSessionAllowsMutation']) {
    const f = fixture();const native = { ...f.native };delete native[name];
    assert.throws(() => createInspectorPrototypeInteractionNativeCommands(native), new RegExp(name));
  }
});
