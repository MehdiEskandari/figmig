import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Compile the actual controller and its scalar context helpers in memory when
// this test is run. No DOM or alternative controller implementation is used.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./interaction-controller.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createPrototypeInteractionController, closedPrototypeInteractionUi } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const root = actionIndex => ({ scope: 'root', actionIndex, branchIndex: null, branchActionIndex: null });
const child = (branchIndex, branchActionIndex = 2, actionIndex = 1) =>
  ({ scope: 'branch', actionIndex, branchIndex, branchActionIndex });
const authorityKey = 'opening-1';
const control = (visible = true, enabled = true) => ({ visible, enabled, label: '', selector: '', inputMode: 'text' });
const option = (id, selected = false, disabled = false, visible = true) =>
  ({ kind: 'option', id, value: id, label: id, menuLabel: id, icon: '', selected, disabled, visible });
const menu = kind => ({ kind, label: kind, value: 'none', id: `${kind}-menu`, focusModel: 'roving',
  activeOptionId: 'none', entries: [{ kind: 'divider' }, option('hidden', true, false, false),
    option('disabled', true, true), option('none', true), option('url')], groups: [], scrollArrows: false, selector: '' });
function action(address, draft = false) {
  const c = control(false);
  return { address, type: draft ? 'NONE' : 'URL', label: '', summary: '', icon: '', draft, active: false,
    canSelect: address.scope === 'root', canRemove: !draft, canMoveUp: !draft, canMoveDown: !draft, canDrag: !draft,
    actionControl: control(), actionOptions: [option('NONE', draft), option('URL', !draft)],
    menus: { action: menu('action') }, link: { ...control(), value: 'before', newTabControl: c },
    destination: c, transition: { control: c, easingControl: c, duration: { ...c, value: '300ms' }, bezierInput: { ...c, value: '' } },
    overlay: { positionControl: c, color: c, opacity: c, backgroundHex: '#000000', backgroundOpacity: '25' },
    variable: { ...c, value: { ...c, text: '', resolvedType: 'STRING' } },
    variableMode: { collection: c, mode: c }, animation: { target: c, behaviorControl: c, playhead: { ...c, value: '0' } },
    media: { target: c, behaviorControl: c, directionControl: c, timestamp: { ...c, value: '0' }, offset: { ...c, value: '0' } },
    resetState: { visible: false, canExpand: false }, condition: null };
}
function model() {
  const first = action(root(0)), conditional = action(root(1));first.active = true;
  conditional.type = 'CONDITIONAL';
  conditional.condition = { visible: true, address: root(1), branches: [0, 1].map(branchIndex => ({
    branchIndex, canAdd: true, appendAddress: child(branchIndex), appendAction: action(child(branchIndex), true),
    actions: [action(child(branchIndex, 0)), action(child(branchIndex, 1))],
  })) };
  return { authorityKey, sourceId: 'source', interactionId: 'interaction', editable: true, canAdd: true,
    activeAddress: root(0), rootActions: [first, conditional], appendAction: action(root(2), true),
    activeAction: first, trigger: { menu: menu('trigger'), keyboard: control(false),
      delay: { ...control(), value: '0.8' }, mediaHit: { ...control(false), value: '0' } } };
}
function activate(snapshot, address) {
  snapshot.rootActions.forEach(entry => {
    entry.active = address.scope === 'branch' && entry.address.actionIndex === address.actionIndex;
    entry.condition?.branches.forEach(branch => { branch.appendAction.active = false; });
  });
  snapshot.appendAction.active = false;
  snapshot.activeAddress = structuredClone(address);
  if (address.scope === 'root') {
    const entry = snapshot.rootActions[address.actionIndex] || snapshot.appendAction;
    entry.active = true;snapshot.activeAction = entry;
  } else {
    const entry = snapshot.rootActions[address.actionIndex];
    entry.condition.branches[address.branchIndex].appendAction.active = true;
    snapshot.activeAction = entry;
  }
}
function fixture() {
  const lease = Object.freeze({ id: 'lease-1' });
  const state = { lease, current: true, snapshot: model(), ui: closedPrototypeInteractionUi(), calls: [], reads: 0,
    uiWrites: [], hidden: [], accepted: true, executeHook: null, readHook: null, currentHook: null, uiHook: null };
  let controller;
  const ports = {
    current(candidate) { state.currentHook?.();return state.current && candidate === state.lease; },
    read(candidate) { assert.equal(candidate, lease);state.reads++;state.readHook?.();return state.snapshot; },
    execute(candidate, command) {
      assert.equal(candidate, lease);state.calls.push(command);
      if (state.executeHook) return state.executeHook(command);
      if (!state.accepted) return false;
      const next = structuredClone(state.snapshot);
      if (command.kind === 'action-add' || command.kind === 'action-select') activate(next, command.address);
      if (command.kind === 'action-field' && command.field === 'link') next.rootActions[command.address.actionIndex].link.value = command.value;
      state.snapshot = next;return true;
    },
    keyboardChord: () => null,
    ui: () => state.ui,
    setUi(next) { state.ui = next;state.uiWrites.push(next);state.uiHook?.(); },
    hidden(value) { state.hidden.push(value); },
  };
  controller = createPrototypeInteractionController(ports);controller.adopt(lease, state.snapshot);
  state.uiWrites.length = 0;
  const command = (kind, extra = {}) => controller.command(lease, { kind, authorityKey, ...extra });
  const field = (phase, value) => controller.fieldIntent(lease, { authorityKey, address: root(0), field: 'link', baseline: 'before', phase, value });
  return { lease, state, ports, controller, command, field };
}

test('main-panel settlement flushes a leased Interaction field once before close handoff', () => {
  const f = fixture();f.field('begin', 'before');f.field('draft', 'after');
  assert.equal(f.controller.settleForMainPanel(f.lease), true);
  assert.deepEqual(f.state.calls.map(command => command.kind), ['action-field']);
  assert.equal(f.state.calls[0].value, 'after');assert.deepEqual(f.state.ui.drafts, {});
  assert.equal(f.controller.settleForMainPanel(f.lease), true);assert.equal(f.state.calls.length, 1);
});

test('main-panel settlement cannot close through an active composition or replay an unowned UI intent', () => {
  const f = fixture();f.field('begin', 'before');f.field('composition-start', 'after');
  assert.equal(f.controller.settleForMainPanel(f.lease), false);assert.deepEqual(f.state.calls, []);
  assert.equal(f.field('composition-end', 'after'), true);
  assert.deepEqual(f.state.calls.map(command => command.kind), ['action-field']);
  assert.equal(f.controller.settleForMainPanel(f.lease), true);assert.equal(f.state.calls.length, 1);
});

test('rejected or stale field settlement denies the main-panel close', () => {
  for (const mode of ['rejected', 'stale', 'publication']) {
    const f = fixture();f.field('begin', 'before');f.field('draft', 'after');
    if (mode === 'rejected') f.state.accepted = false;
    if (mode === 'stale') f.state.current = false;
    if (mode === 'publication') f.state.readHook = () => f.controller.reset();
    assert.equal(f.controller.settleForMainPanel(f.lease), false, mode);
    assert.equal(f.state.calls.length, mode === 'stale' ? 0 : 1);
  }
});

test('an already queued Interaction command retains its owner instead of becoming a main-panel follow-up', () => {
  const f = fixture();f.field('begin', 'before');f.field('composition-start', 'after');
  assert.equal(f.command('action-add', { address: root(2) }), true);
  assert.equal(f.controller.settleForMainPanel(f.lease), false);assert.deepEqual(f.state.calls, []);
  assert.equal(f.field('composition-end', 'after'), true);
  assert.deepEqual(f.state.calls.map(command => command.kind), ['action-field', 'action-add']);
});

for (const [label, address] of [['root', root(2)], ['Then', child(0)], ['Else', child(1)]])
  test(`accepted ${label} append opens only its exact refreshed action menu`, () => {
    const f = fixture();
    assert.equal(f.command('action-add', { address }), true);
    assert.deepEqual(f.state.ui.menu, { kind: 'action', address });
    assert.equal(f.state.ui.menuActiveOptionId, 'none');
    assert.equal(f.state.reads, 1);assert.equal(f.state.calls.length, 1);
    assert.equal(Object.isFrozen(f.state.ui.menu), true);assert.equal(Object.isFrozen(f.state.ui.menu.address), true);
    assert.equal(f.controller.uiIntent(f.lease, { kind: 'menu-active-option', authorityKey, id: 'url' }), true);
    assert.equal(f.state.ui.menuActiveOptionId, 'url');
    assert.equal(f.controller.uiIntent(f.lease, { kind: 'menu-close', authorityKey, restoreFocus: false }), true);
    assert.equal(f.state.ui.menu, null);
  });

test('append menu chooses an enabled visible selected option or the first available fallback', () => {
  const f = fixture();f.state.snapshot.appendAction.menus.action.entries = [option('hidden', true, false, false),
    option('blocked', true, true), { kind: 'divider' }, option('first'), option('last')];
  f.controller.adopt(f.lease, f.state.snapshot);
  assert.equal(f.command('action-add', { address: root(2) }), true);
  assert.equal(f.state.ui.menuActiveOptionId, 'first');
});

test('rejected append preserves the previous menu and never performs a success refresh', () => {
  const f = fixture();f.state.ui = { ...f.state.ui, menu: { kind: 'trigger', address: null }, menuActiveOptionId: 'none' };
  const before = f.state.ui;f.state.accepted = false;
  assert.equal(f.command('action-add', { address: root(2) }), false);
  assert.equal(f.state.ui, before);assert.equal(f.state.reads, 0);
});

const declinedRefresh = [
  ['missing snapshot', f => { f.state.snapshot = null; }],
  ['retired held lease', f => { f.state.current = false; }],
  ['replacement held lease', f => { f.state.lease = { id: 'new-lease' }; }],
  ['same-ID replacement opening', f => { f.state.snapshot.authorityKey = 'opening-2'; }],
  ['foreign source under a forged unchanged key', f => { f.state.snapshot.sourceId = 'foreign-source'; }],
  ['foreign interaction under a forged unchanged key', f => { f.state.snapshot.interactionId = 'foreign-interaction'; }],
  ['unrelated active root address', f => { activate(f.state.snapshot, root(0)); }],
  ['readonly refreshed snapshot', f => { f.state.snapshot.editable = false; }],
  ['disabled append capability', f => { f.state.snapshot.canAdd = false; }],
  ['disabled action control', f => { f.state.snapshot.appendAction.actionControl.enabled = false; }],
  ['hidden action control', f => { f.state.snapshot.appendAction.actionControl.visible = false; }],
  ['append no longer a draft', f => { f.state.snapshot.appendAction.draft = false; }],
  ['append no longer active', f => { f.state.snapshot.appendAction.active = false; }],
];
for (const [label, arrange] of declinedRefresh) test(`accepted append does not auto-open after ${label}`, () => {
  const f = fixture();f.state.executeHook = () => {
    f.state.snapshot = structuredClone(f.state.snapshot);activate(f.state.snapshot, root(2));arrange(f);return true;
  };
  // An accepted native terminal can intentionally retire its token. Reporting
  // that terminal as accepted never grants this controller new UI authority.
  assert.equal(f.command('action-add', { address: root(2) }), true);
  assert.equal(f.state.ui.menu, null);
});

test('Then/Else append never opens the sibling or a stale child draft', () => {
  for (const arrange of [
    snapshot => { activate(snapshot, child(0)); },
    snapshot => { snapshot.rootActions[1].condition.branches[1].canAdd = false; },
    snapshot => { snapshot.rootActions[1].condition.branches[1].appendAction.address = child(1, 3); },
    snapshot => { snapshot.rootActions[1].condition.visible = false; },
  ]) {
    const f = fixture();f.state.executeHook = () => {
      f.state.snapshot = structuredClone(f.state.snapshot);activate(f.state.snapshot, child(1));arrange(f.state.snapshot);return true;
    };
    assert.equal(f.command('action-add', { address: child(1) }), true);assert.equal(f.state.ui.menu, null);
  }
});

test('unrelated accepted commands never automatically open an append action menu', () => {
  const f = fixture();
  assert.equal(f.command('action-select', { address: root(2) }), true);
  assert.equal(f.state.snapshot.appendAction.active, true);assert.equal(f.state.ui.menu, null);
  assert.equal(f.command('action-field', { address: root(0), field: 'link', value: 'after' }), true);
  assert.equal(f.state.ui.menu, null);
});

test('field terminal completes once before owned append menu acquisition', () => {
  const f = fixture();assert.equal(f.field('begin', 'before'), true);assert.equal(f.field('draft', 'after'), true);
  assert.equal(f.command('action-add', { address: child(1) }), true);
  assert.deepEqual(f.state.calls.map(command => command.kind), ['action-field', 'action-add']);
  assert.deepEqual(f.state.ui.menu, { kind: 'action', address: child(1) });
  assert.deepEqual(f.state.ui.drafts, {});assert.equal(f.field('commit', 'late blur'), false);
  assert.equal(f.state.calls.length, 2);
});

test('IME append waits for the leased field terminal, then opens exactly once', () => {
  const f = fixture();f.field('begin', 'before');f.field('composition-start', 'draft');
  assert.equal(f.command('action-add', { address: root(2) }), true);
  assert.equal(f.state.ui.menu, null);assert.equal(f.state.calls.length, 0);
  assert.equal(f.field('composition-end', 'composed'), true);
  assert.deepEqual(f.state.calls.map(command => command.kind), ['action-field', 'action-add']);
  assert.deepEqual(f.state.ui.menu, { kind: 'action', address: root(2) });
  assert.equal(f.field('commit', 'late blur'), false);assert.equal(f.state.calls.length, 2);
});

test('rejected field terminal prevents the queued append and menu acquisition', () => {
  const f = fixture();f.field('begin', 'before');f.field('draft', 'after');f.state.accepted = false;
  assert.equal(f.command('action-add', { address: root(2) }), false);
  assert.deepEqual(f.state.calls.map(command => command.kind), ['action-field']);assert.equal(f.state.ui.menu, null);
});

test('reentrant publication during own read invalidates append UI even with identical IDs/key/lease', () => {
  const f = fixture();f.state.readHook = () => {
    f.state.readHook = null;const foreign = structuredClone(f.state.snapshot);foreign.rootActions[0].summary = 'foreign publication';
    f.controller.adopt(f.lease, foreign);
  };
  assert.equal(f.command('action-add', { address: root(2) }), true);
  assert.equal(f.state.ui.menu, null);
});

test('reentrant opening retirement during serialization or current checks cannot acquire an append menu', () => {
  for (const via of ['serialize', 'current']) {
    const f = fixture();
    f.state.executeHook = () => {
      f.state.snapshot = structuredClone(f.state.snapshot);activate(f.state.snapshot, root(2));
      if (via === 'serialize') f.state.snapshot.toJSON = () => { f.controller.reset();return {}; };
      else f.state.currentHook = () => { f.state.currentHook = null;f.controller.reset(); };
      return true;
    };
    assert.equal(f.command('action-add', { address: root(2) }), true);assert.equal(f.state.ui.menu, null);
  }
});

test('accepted append captures its address before native callback reentry can mutate command input', () => {
  const f = fixture(), address = root(2);
  f.state.executeHook = cmd => {
    f.state.snapshot = structuredClone(f.state.snapshot);activate(f.state.snapshot, root(2));
    cmd.address.actionIndex = 0;return true;
  };
  assert.equal(f.command('action-add', { address }), true);
  assert.deepEqual(f.state.ui.menu, { kind: 'action', address: root(2) });assert.notEqual(f.state.ui.menu.address, address);
});

test('branch menu support remains bounded to draft action choices and retires on ordinary publication', () => {
  const f = fixture();
  assert.equal(f.controller.uiIntent(f.lease, { kind: 'menu-toggle', authorityKey, menu: 'action', address: child(0, 0), preference: 'first' }), false);
  assert.equal(f.controller.uiIntent(f.lease, { kind: 'menu-toggle', authorityKey, menu: 'action', address: child(1), preference: 'first' }), false,
    'an inactive append address does not itself grant menu authority');
  assert.equal(f.command('action-add', { address: child(1) }), true);
  assert.equal(f.controller.uiIntent(f.lease, { kind: 'menu-toggle', authorityKey, menu: 'destination', address: child(1), preference: 'first' }), false);
  const fresh = structuredClone(f.state.snapshot);
  fresh.rootActions[1].condition.branches[1].appendAction.actionControl.enabled = false;
  f.controller.adopt(f.lease, fresh);assert.equal(f.state.ui.menu, null);
  assert.equal(f.controller.uiIntent(f.lease, { kind: 'menu-active-option', authorityKey, id: 'url' }), false);
});

test('late callbacks from the prior opening cannot auto-open or close a newer append menu', () => {
  const f = fixture();assert.equal(f.command('action-add', { address: child(1) }), true);
  const newLease = Object.freeze({ id: 'lease-2' });f.state.lease = newLease;
  const fresh = structuredClone(f.state.snapshot);fresh.authorityKey = 'opening-2';f.state.snapshot = fresh;
  f.controller.adopt(newLease, fresh);
  assert.equal(f.controller.command(f.lease, { kind: 'action-add', authorityKey, address: root(2) }), false);
  assert.equal(f.controller.uiIntent(f.lease, { kind: 'menu-close', authorityKey, restoreFocus: false }), false);
  assert.equal(f.state.ui.menu, null);assert.equal(f.state.calls.length, 1);
});

function stateUpgradeFixture() {
  const f = fixture();
  f.state.snapshot.rootActions[0].resetState = { visible: true, canExpand: true, legacy: true, canUpdate: true };
  f.controller.adopt(f.lease, f.state.snapshot);f.state.uiWrites.length = 0;
  f.upgrade = () => {
    const next = structuredClone(f.state.snapshot);
    next.rootActions[0].resetState = { visible: true, canExpand: true, legacy: false, canUpdate: false };
    // The real scalar copier projects activeAction independently of rootActions.
    next.activeAction = structuredClone(next.rootActions[0]);f.state.snapshot = next;
  };
  f.state.executeHook = command => { if (command.kind === 'state-update') f.upgrade();return true; };
  return f;
}

test('accepted State upgrade expands only after an exact owned ACK and refreshed modern State projection', () => {
  const f = stateUpgradeFixture();
  assert.equal(f.state.ui.stateExpanded, false);
  assert.equal(f.command('state-update', { address: root(0) }), true);
  assert.equal(f.state.reads, 1);assert.equal(f.state.ui.stateExpanded, true);
  assert.deepEqual(f.state.calls.map(command => command.kind), ['state-update']);
  assert.equal('stateManagementExpanded' in f.state.snapshot, false);
});

test('rejected State upgrade has no fresh-read or local expansion side effect', () => {
  const f = stateUpgradeFixture();f.state.executeHook = () => false;
  assert.equal(f.command('state-update', { address: root(0) }), false);
  assert.equal(f.state.reads, 0);assert.equal(f.state.ui.stateExpanded, false);assert.deepEqual(f.state.uiWrites, []);
});

for (const [name, arrange] of [
  ['readonly predecessor', f => { f.state.snapshot.editable = false; }],
  ['hidden predecessor State', f => { f.state.snapshot.rootActions[0].resetState.visible = false; }],
  ['already-modern predecessor', f => { f.state.snapshot.rootActions[0].resetState.legacy = false; }],
  ['disabled predecessor update', f => { f.state.snapshot.rootActions[0].resetState.canUpdate = false; }],
]) {
  test(`State upgrade expansion rejects ${name} even if a native test port reports acceptance`, () => {
    const f = stateUpgradeFixture();arrange(f);f.controller.adopt(f.lease, f.state.snapshot);
    assert.equal(f.command('state-update', { address: root(0) }), true);assert.equal(f.state.ui.stateExpanded, false);
  });
}

for (const [name, arrange] of [
  ['readonly refreshed State', s => { s.editable = false; }],
  ['foreign source', s => { s.sourceId = 'foreign'; }],
  ['foreign interaction', s => { s.interactionId = 'foreign'; }],
  ['foreign opening', s => { s.authorityKey = 'opening-2'; }],
  ['different active root', s => { s.activeAddress = root(1); }],
  ['different active action', s => { s.activeAction.address = root(1); }],
  ['inactive refreshed action', s => { s.rootActions[0].active = false; }],
  ['refreshed draft', s => { s.rootActions[0].draft = true; }],
  ['still-legacy State', s => { s.rootActions[0].resetState.legacy = true; }],
  ['still-updatable State', s => { s.rootActions[0].resetState.canUpdate = true; }],
  ['hidden refreshed State', s => { s.rootActions[0].resetState.visible = false; }],
  ['non-expandable State', s => { s.rootActions[0].resetState.canExpand = false; }],
  ['stale active State projection', s => { s.activeAction.resetState.legacy = true; }],
]) {
  test(`accepted State upgrade cannot expand through ${name}`, () => {
    const f = stateUpgradeFixture();f.state.executeHook = () => { f.upgrade();arrange(f.state.snapshot);return true; };
    assert.equal(f.command('state-update', { address: root(0) }), true);assert.equal(f.state.ui.stateExpanded, false);
  });
}

for (const address of [root(1), root(2), child(0, 0)]) {
  test(`State upgrade never expands an unaddressed active root through ${JSON.stringify(address)}`, () => {
    const f = stateUpgradeFixture();
    assert.equal(f.command('state-update', { address }), true);assert.equal(f.state.ui.stateExpanded, false);
  });
}

for (const mode of ['retired-lease', 'read-reset', 'read-publication', 'serialize-reset', 'current-reset']) {
  test(`State upgrade expansion rejects ${mode} during accepted refresh`, () => {
    const f = stateUpgradeFixture();f.state.executeHook = () => {
      f.upgrade();
      if (mode === 'retired-lease') f.state.current = false;
      if (mode === 'read-reset') f.state.readHook = () => f.controller.reset();
      if (mode === 'read-publication') f.state.readHook = () => { f.state.readHook = null;f.controller.adopt(f.lease, structuredClone(f.state.snapshot)); };
      if (mode === 'serialize-reset') f.state.snapshot.toJSON = () => { f.controller.reset();return {}; };
      if (mode === 'current-reset') f.state.currentHook = () => { f.state.currentHook = null;f.controller.reset(); };
      return true;
    };
    assert.equal(f.command('state-update', { address: root(0) }), true);assert.equal(f.state.ui.stateExpanded, false);
  });
}

test('State upgrade pins address and source scalars before a native callback can mutate command or old DTO', () => {
  const f = stateUpgradeFixture(), previous = f.state.snapshot, address = root(0);
  f.state.executeHook = command => { f.upgrade();command.address.actionIndex = 1;command.authorityKey = 'foreign';previous.sourceId = 'foreign';return true; };
  assert.equal(f.command('state-update', { address }), true);assert.equal(f.state.ui.stateExpanded, true);
});

test('unrelated State edits cannot claim the upgrade expansion lifecycle', () => {
  const f = stateUpgradeFixture();f.state.executeHook = () => { f.upgrade();return true; };
  assert.equal(f.command('action-boolean', { address: root(0), field: 'reset-scroll-position', value: true }), true);
  assert.equal(f.state.ui.stateExpanded, false);
});

test('fresh opening and reset discard expanded State and held Shift without a native write', () => {
  const f = stateUpgradeFixture();f.command('state-update', { address: root(0) });
  f.command('interaction-shift', { hidden: true });assert.equal(f.state.ui.stateExpanded, true);
  const newLease = Object.freeze({ id: 'lease-2' });f.state.lease = newLease;
  const fresh = structuredClone(f.state.snapshot);fresh.authorityKey = 'opening-2';f.controller.adopt(newLease, fresh);
  assert.equal(f.state.ui.stateExpanded, false);assert.equal(f.state.hidden.at(-1), false);
  f.controller.reset();assert.equal(f.state.ui.stateExpanded, false);assert.equal(f.state.calls.length, 2);
});

test('accepted Shift cannot rehide a controller reset during native callback', () => {
  const f = fixture();f.state.executeHook = () => { f.controller.reset();return true; };
  assert.equal(f.command('interaction-shift', { hidden: true }), true);assert.equal(f.state.hidden.at(-1), false);
  assert.equal(f.state.hidden.includes(true), false);
});
