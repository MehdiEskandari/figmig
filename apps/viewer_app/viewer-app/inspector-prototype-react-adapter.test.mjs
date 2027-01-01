import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectorPrototypeReactAdapter } from './inspector-prototype-react-adapter.js';

const clone = value => structuredClone(value);
const fp = value => JSON.stringify(value);
const pageRecord = () => ({ id: 'page-1', type: 'PAGE', name: 'Page 1',
  prototypeDevice: { type: 'CUSTOM', width: 390, height: 844 }, background: { r: 1, g: 1, b: 1 },
  children: ['frame-1', 'frame-2'], unrelated: { preserve: ['page', 7] } });
const frameRecord = () => ({ id: 'frame-1', type: 'FRAME', parentId: 'page-1', name: 'Start',
  width: 390, height: 844, fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }],
  prototypeStartingPoint: { name: 'Flow 1', description: 'Before', descriptionHtml: '<p>Before</p>' },
  prototypeInteractions: [{ id: 'own', event: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: 'frame-2' }] }],
  unrelated: { preserve: ['frame', false] } });
const otherRecord = () => ({ id: 'frame-2', type: 'FRAME', parentId: 'page-1', name: 'Destination',
  width: 200, height: 300, prototypeInteractions: [], unrelated: { preserve: ['other', null] } });
function fixture(overrides = {}) {
  const state = {
    context: { available: true, editable: true, pageId: 'page-1', selectionId: 'frame-1', editorMode: 'PROTOTYPE' },
    records: [pageRecord(), frameRecord(), otherRecord()], versions: ['0', '7', '12'],
    topology: 'page-1|frame-1>page-1|frame-2>page-1', nodeOverride: undefined,
    mode: 'CUSTOM', active: false, nodeEditable: true, overflowEnabled: true,
    rows: [{ id: 'own', inherited: false }, { id: 'inherited', inherited: true }],
    executeCalls: [], closeCalls: [], layoutCalls: [], metadata: null, assertionFailure: null,
  };
  const source = () => ({ page: state.records[0], node: state.nodeOverride === undefined ? state.records[1] : state.nodeOverride,
    records: state.records.map((record, index) => ({ owner: index ? 'document' : 'page', id: record.id,
      record, version: state.versions[index], fingerprint: fp(record) })), topology: state.topology });
  const project = () => ({ visible: true, editable: state.context.editable,
    settings: { mode: state.mode, value: 'CUSTOM', orientation: 'PORTRAIT', width: '390', height: '844', model: 'Black',
      models: [{ value: 'Black', label: 'Black' }, { value: 'Disabled', label: 'Disabled', disabled: true }],
      deviceGroups: [[{ value: 'NONE' }, { value: 'CUSTOM' }]], backgroundHex: 'FFFFFF' },
    flows: [{ nodeId: 'frame-1', name: 'Flow 1' }, { nodeId: 'frame-2', name: 'Flow 2' }],
    startingPoint: { nodeId: 'frame-1', name: 'Flow 1', editable: state.nodeEditable && state.context.editable,
      destinations: [{ value: 'frame-2', label: 'Destination' }, { value: 'blocked', label: 'Blocked', disabled: true }] },
    node: { id: 'frame-1', editable: state.nodeEditable && state.context.editable, makeVisible: true,
      interactionsVisible: true, interactions: state.rows.map(row => ({ ...row, active: state.active })),
      positionVisible: true, positionOptions: [{ value: 'SCROLLS' }, { value: 'FIXED', disabled: true }],
      overflowVisible: true, overflowEnabled: state.overflowEnabled,
      overflowOptions: [{ value: 'NONE' }, { value: 'VERTICAL' }], video: { autoplay: false, loop: true, sound: false } },
    help: [], interactionOpen: state.active });
  // Adapter intentionally contains native failures. Keep test assertions
  // observable outside that containment, so expected-false tests cannot pass
  // merely because an assertion threw inside a supplied native port.
  const native = new Proxy({ getContext: () => state.context, readSource: source, project,
    executeNative(captured, command, metadata, operation) {
      state.executeCalls.push({ captured, command, operation });state.metadata = metadata;return true;
    },
    closeTransient(captured, metadata, operation) { state.closeCalls.push({ captured, operation });state.metadata = metadata;return true; },
    layout: captured => state.layoutCalls.push(captured), withWrite: callback => callback(), ...overrides }, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return (...args) => {
        try { return value(...args); }
        catch (error) { if (error?.code === 'ERR_ASSERTION') state.assertionFailure = error;throw error; }
      };
    },
  });
  const adapter = createInspectorPrototypeReactAdapter(native);
  const operation = (token, current = () => adapter.isCurrent(token), controller = new AbortController()) => ({
    sectionToken: token, signal: controller.signal, isCurrent: current,
  });
  const plan = (index, after, afterVersion = index ? String(Number(state.versions[index]) + 1) : '0') => ({
    owner: index ? 'document' : 'page', id: state.records[index].id, before: state.records[index], after, afterVersion,
  });
  const install = plans => {
    for (const item of plans) {
      const index = state.records.findIndex(record => record.id === item.id);
      state.records[index] = item.after;state.versions[index] = item.afterVersion;
    }
  };
  return { state, source, native, adapter, operation, plan, install };
}
const background = { kind: 'background', value: '112233' };
function followUpFixture() {
  const f = fixture();f.state.active = true;
  Object.assign(f.state.context, { editorEpoch: 1, actorId: 'actor', permissionKey: 'edit', ingressEpoch: 2 });
  f.native.readSource = () => {
    const value = f.source();
    return { ...value, records: f.state.active ? value.records : value.records.slice(0, 2),
      topology: f.state.active ? 'opened-catalog' : 'closed-main' };
  };
  f.native.readDeferredSourceRecord = (owner, id) => {
    const index = f.state.records.findIndex(record => record.id === id);
    return index >= 0 && owner === (index ? 'document' : 'page')
      ? { record: f.state.records[index], version: f.state.versions[index] } : null;
  };
  const matchingContext = (before, after, keys) => Object.keys(before).length === Object.keys(after).length
    && Object.keys(before).every(key => Object.hasOwn(after, key) && (keys.includes(key) || Object.is(before[key], after[key])));
  f.native.deferredUiContextCurrent = (before, after) => matchingContext(before, after, ['editorEpoch', 'selectionId']);
  f.native.mainPanelFollowUpContextCurrent = (before, after) => !f.state.active && matchingContext(before, after, ['editorEpoch']);
  f.closeUi = () => { f.state.active = false;f.state.context.editorEpoch++;return true; };
  f.native.closeTransient = (_source, metadata) => metadata.deferUi(f.closeUi);
  f.followUpOperation = token => ({ ...f.operation(token), acknowledgeOwnUiTransition() { f.state.ownCloseAcks = (f.state.ownCloseAcks || 0) + 1;return true; } });
  return f;
}
const rename = { kind: 'flow-rename', value: 'Renamed' };
function execute(f, command = background, token = f.adapter.capture(), operation = f.operation(token)) {
  const accepted = f.adapter.execute(token, command, operation);
  if (f.state.assertionFailure) throw f.state.assertionFailure;
  return accepted;
}

test('requires every actual synchronous native port', () => {
  const f = fixture();
  for (const key of ['getContext', 'readSource', 'project', 'executeNative', 'closeTransient', 'layout', 'withWrite']) {
    assert.throws(() => createInspectorPrototypeReactAdapter({ ...f.native, [key]: null }), new RegExp(key));
  }
});

test('main-panel close returns the exact pinned closed successor and never revives its predecessor', () => {
  const f = followUpFixture(), before = clone(f.state.records), token = f.adapter.capture();
  const next = f.adapter.closeTransientForFollowUp(token, f.followUpOperation(token));
  assert.ok(next);assert.notEqual(next, token);assert.equal(f.adapter.isCurrent(token), false);
  assert.equal(f.adapter.isCurrent(next), true);assert.equal(f.adapter.read(next).interactionOpen, false);
  assert.equal(f.state.ownCloseAcks, 1);assert.deepEqual(f.state.records, before);
  assert.equal(f.adapter.closeTransientForFollowUp(token, f.followUpOperation(token)), null);
  assert.equal(f.adapter.execute(token, background, f.operation(token)), false);
  assert.equal(f.adapter.execute(next, background, f.operation(next)), true);
});

test('main-panel successor adopts only the exact ACKed complete provisional rollback record', () => {
  const f = followUpFixture(), before = clone(f.state.records), token = f.adapter.capture();
  f.native.closeTransient = (source, metadata) => {
    const node = { ...source.node, prototypeInteractions: [] }, plans = [f.plan(1, node)];
    assert.equal(metadata.prepareInstall(plans), true);f.install(plans);
    assert.equal(metadata.acknowledgeInstall(plans), true);return metadata.deferUi(f.closeUi);
  };
  const next = f.adapter.closeTransientForFollowUp(token, f.followUpOperation(token));
  if (f.state.assertionFailure) throw f.state.assertionFailure;
  assert.ok(next);before[1].prototypeInteractions = [];assert.deepEqual(f.state.records, before);
  assert.equal(f.state.versions[1], '8');assert.equal(f.adapter.isCurrent(next), true);
});

for (const field of ['selectionId', 'actorId', 'permissionKey', 'ingressEpoch', 'pageId', 'editable']) {
  test(`main-panel close rejects a foreign ${field} successor`, () => {
    const f = followUpFixture(), token = f.adapter.capture(), before = clone(f.state.records);
    f.native.closeTransient = (_source, metadata) => metadata.deferUi(() => {
      f.closeUi();f.state.context[field] = field === 'editable' ? false : 'foreign';return true;
    });
    assert.equal(f.adapter.closeTransientForFollowUp(token, f.followUpOperation(token)), null);
    assert.deepEqual(f.state.records, before);assert.equal(f.adapter.isCurrent(token), false);
  });
}

for (const mode of ['omitted-ref', 'omitted-version', 'added-record', 'retained-editor', 'retained-catalog', 'context-key-set', 'unprepared-record']) {
  test(`main-panel close denies ${mode} without a successor receipt`, () => {
    const f = followUpFixture(), token = f.adapter.capture();
    const originalSource = f.native.readSource;
    f.native.closeTransient = (_source, metadata) => {
      if (mode === 'unprepared-record') f.state.records[1] = clone(f.state.records[1]);
      return metadata.deferUi(() => {
        f.closeUi();
        if (mode === 'omitted-ref') f.state.records[2] = clone(f.state.records[2]);
        if (mode === 'omitted-version') f.state.versions[2] = '13';
        if (mode === 'added-record') {
          const extra = { id: 'foreign', unknown: { keep: 1 } };
          f.native.readSource = () => ({ ...originalSource(), records: [...originalSource().records,
            { owner: 'document', id: extra.id, record: extra, version: '1', fingerprint: fp(extra) }] });
        }
        if (mode === 'retained-editor') f.state.active = true;
        if (mode === 'retained-catalog') f.native.readSource = () => ({ ...originalSource(), interactionCatalog: Object.freeze({
          authorityKey: 'opening', animationRevision: 'motion', ...Object.fromEntries(['navigationIds', 'variantIds', 'scrollIds', 'videoIds', 'animationIds', 'negativeIds'].map(key => [key, Object.freeze([])])) }) });
        if (mode === 'context-key-set') f.state.context.foreignKey = 1;
        return true;
      });
    };
    assert.equal(f.adapter.closeTransientForFollowUp(token, f.followUpOperation(token)), null);
  });
}

test('main-panel pin rechecks canonical receipts after its reentrant native fence', () => {
  const f = followUpFixture(), token = f.adapter.capture();
  f.native.mainPanelFollowUpContextCurrent = () => {
    assert.equal(f.adapter.execute(token, background, f.operation(token)), false);
    f.state.records[2] = clone(f.state.records[2]);return true;
  };
  assert.equal(f.adapter.closeTransientForFollowUp(token, f.followUpOperation(token)), null);
  if (f.state.assertionFailure) throw f.state.assertionFailure;
  assert.deepEqual(f.state.executeCalls, []);
});

test('optional main-panel fence compatibility remains exact and a supplied marker cannot abort its successor', () => {
  const closed = fixture(), token = closed.adapter.capture();
  assert.equal(closed.adapter.closeTransientForFollowUp(token, closed.operation(token)), token);
  const changed = followUpFixture(), before = changed.adapter.capture();delete changed.native.mainPanelFollowUpContextCurrent;
  assert.equal(changed.adapter.closeTransientForFollowUp(before, changed.followUpOperation(before)), null);
  const aborted = followUpFixture(), held = aborted.adapter.capture(), abort = new AbortController();
  const operation = { ...aborted.operation(held, () => aborted.adapter.isCurrent(held), abort),
    acknowledgeOwnUiTransition() { abort.abort();return true; } };
  assert.equal(aborted.adapter.closeTransientForFollowUp(held, operation), null);
});

test('capture/read/layout are read-only and do not close the native Interaction editor', () => {
  const f = fixture();f.state.active = true;
  const original = clone(f.state.records), token = f.adapter.capture(), snapshot = f.adapter.read(token);
  assert.equal(snapshot.interactionOpen, true);assert.equal(snapshot.node.interactions[0].active, true);
  f.adapter.layout(token);
  assert.deepEqual(f.state.records, original);assert.equal(f.state.closeCalls.length, 0);
  assert.equal(f.state.layoutCalls.length, 1);assert.equal('records' in snapshot, false);
  assert.equal('page' in snapshot, false);assert.equal(f.adapter.isCurrent(token), true);
});

test('section and interaction tokens are unique across adapter instances', () => {
  const a = fixture(), b = fixture(), ta = a.adapter.capture(), tb = b.adapter.capture();
  assert.notEqual(ta, tb);assert.equal(b.adapter.isCurrent(ta), false);
  assert.equal(execute(a, background, ta), true);assert.equal(execute(b, background, tb), true);
  assert.notEqual(a.state.metadata.interactionId, b.state.metadata.interactionId);
});

test('exact context key-set changes retire a receipt permanently, including ABA', () => {
  const f = fixture(), token = f.adapter.capture();
  f.state.context.extra = 'actor';assert.equal(f.adapter.isCurrent(token), false);
  delete f.state.context.extra;assert.equal(f.adapter.isCurrent(token), false);
  assert.equal(execute(f, background, token), false);assert.equal(f.state.executeCalls.length, 0);
});

test('same-ID object replacement retires the old receipt, even after restoring its old ref', () => {
  const f = fixture(), token = f.adapter.capture(), original = f.state.records[1];
  f.state.records[1] = clone(original);assert.equal(f.adapter.isCurrent(token), false);
  f.state.records[1] = original;assert.equal(f.adapter.isCurrent(token), false);
});

test('full fingerprints detect unrelated in-place changes, not only Prototype fields', () => {
  const f = fixture(), token = f.adapter.capture();f.state.records[2].unrelated.preserve.push('remote');
  assert.equal(f.adapter.isCurrent(token), false);assert.equal(f.adapter.read(token), null);
});

test('version-only changes retire a receipt', () => {
  const f = fixture(), token = f.adapter.capture();f.state.versions[2] = '13';
  assert.equal(f.adapter.isCurrent(token), false);
});

test('topology and deterministic record ordering are authority, not just record IDs', () => {
  const a = fixture(), ta = a.adapter.capture();a.state.topology += '|master-1';assert.equal(a.adapter.isCurrent(ta), false);
  const b = fixture(), tb = b.adapter.capture();
  [b.state.records[1], b.state.records[2]] = [b.state.records[2], b.state.records[1]];
  [b.state.versions[1], b.state.versions[2]] = [b.state.versions[2], b.state.versions[1]];
  assert.equal(b.adapter.isCurrent(tb), false);
});

test('synthetic selection raw refs cannot silently acquire canonical authority', () => {
  const f = fixture();f.state.nodeOverride = clone(f.state.records[1]);f.state.nodeEditable = false;
  const token = f.adapter.capture();assert.equal(execute(f, rename, token), false);
  f.state.nodeOverride = f.state.records[1];assert.equal(f.adapter.isCurrent(token), false);
});

test('capture rejects stale supplied fingerprints and malformed raw source records', () => {
  const f = fixture();f.native.readSource = () => { const source = f.source();source.records[1].fingerprint = '{}';return source; };
  assert.equal(f.adapter.capture(), null);
});

test('exact Page replacement accepts expected new-object version 0 and preserves complete records', () => {
  const f = fixture(), expected = clone(f.state.records);
  expected[0] = { ...expected[0], background: { r: 0.1, g: 0.2, b: 0.3 } };
  let id;
  f.native.executeNative = (source, command, metadata) => {
    id = f.adapter.interaction();assert.equal(id, metadata.interactionId);
    const plans = [f.plan(0, clone(expected[0]), '0')];
    assert.equal(metadata.prepareInstall(plans), true);assert.equal(metadata.isInstallingCurrent(), true);
    f.install(plans);assert.equal(metadata.isInstallingCurrent(), true);
    assert.equal(metadata.acknowledgeInstall(plans), true);assert.equal(metadata.isCurrent(), true);
    return true;
  };
  const token = f.adapter.capture();assert.equal(execute(f, background, token), true);
  assert.deepEqual(f.state.records, expected);assert.equal(f.adapter.isCurrent(token), true);
  assert.ok(id);assert.equal(f.adapter.interaction(), null);
});

test('mixed Page/document exact batches guard partial native installation and adopt all exact successors', () => {
  const f = fixture(), expected = clone(f.state.records);
  expected[0] = { ...expected[0], prototypeDevice: { type: 'CUSTOM', width: 400, height: 844 } };
  expected[1] = { ...expected[1], prototypeStartingPoint: { ...expected[1].prototypeStartingPoint, name: 'Renamed' } };
  expected[2] = { ...expected[2], name: 'Destination renamed' };
  f.native.executeNative = (source, command, metadata) => {
    const plans = expected.map((record, index) => f.plan(index, clone(record)));
    assert.equal(metadata.prepareInstall(plans), true);
    f.install([plans[0]]);assert.equal(metadata.isInstallingCurrent(), true);
    f.install([plans[2]]);assert.equal(metadata.isInstallingCurrent(), true);
    f.install([plans[1]]);assert.equal(metadata.acknowledgeInstall(plans.map(item => ({ ...item }))), true);
    return true;
  };
  const token = f.adapter.capture();assert.equal(execute(f, rename, token), true);
  assert.deepEqual(f.state.records, expected);assert.deepEqual(f.state.versions, ['0', '8', '13']);
  assert.equal(f.adapter.isCurrent(token), true);
});

test('ACK rejects an unprepared successor even when it has the expected ID and values', () => {
  const f = fixture();let after;
  f.native.executeNative = (source, command, metadata) => {
    after = { ...source.node, name: 'Renamed' };const plans = [f.plan(1, after)];
    assert.equal(metadata.prepareInstall(plans), true);
    f.install([{ ...plans[0], after: clone(after) }]);assert.equal(metadata.acknowledgeInstall(plans), false);return true;
  };
  const token = f.adapter.capture();assert.equal(execute(f, rename, token), false);
  assert.notEqual(f.state.records[1], after);assert.equal(f.adapter.isCurrent(token), false);
});

test('ACK rejects arbitrary extra version advancement on the exact planned after object', () => {
  const f = fixture();
  f.native.executeNative = (source, command, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' }, '8')];
    assert.equal(metadata.prepareInstall(plans), true);f.install(plans);f.state.versions[1] = '9';
    assert.equal(metadata.acknowledgeInstall(plans), false);return true;
  };
  const token = f.adapter.capture();assert.equal(execute(f, rename, token), false);assert.equal(f.adapter.isCurrent(token), false);
});

test('prepared after fingerprints are frozen before installation and detect later after-object mutation', () => {
  const f = fixture();
  f.native.executeNative = (source, command, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];
    assert.equal(metadata.prepareInstall(plans), true);plans[0].after.unrelated = { unexpected: true };
    f.install(plans);assert.equal(metadata.acknowledgeInstall(plans), false);return true;
  };
  assert.equal(execute(f, rename), false);
});

test('prepare rejects unknown IDs, wrong before refs, duplicate IDs and omitted afterVersion', () => {
  const f = fixture();
  f.native.executeNative = (source, command, metadata) => {
    const plan = f.plan(1, { ...source.node, name: 'Renamed' });
    assert.equal(metadata.prepareInstall([{ ...plan, id: 'foreign' }]), false);
    assert.equal(metadata.prepareInstall([{ ...plan, before: clone(plan.before) }]), false);
    assert.equal(metadata.prepareInstall([{ ...plan, after: { ...plan.after, id: 'other-id' } }]), false);
    assert.equal(metadata.prepareInstall([plan, plan]), false);
    const { afterVersion, ...withoutVersion } = plan;assert.equal(metadata.prepareInstall([withoutVersion]), false);
    assert.equal(metadata.prepareInstall([{ ...plan, after: plan.before }]), false);
    assert.equal(metadata.isCurrent(), true);return false;
  };
  const expected = clone(f.state.records);assert.equal(execute(f, rename), false);assert.deepEqual(f.state.records, expected);
});

test('ACK requires all prepared after records; a partial batch is never accepted', () => {
  const f = fixture();
  f.native.executeNative = (source, command, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' }), f.plan(2, { ...source.records[2].record, name: 'Other' })];
    assert.equal(metadata.prepareInstall(plans), true);f.install([plans[0]]);
    assert.equal(metadata.isInstallingCurrent(), true);assert.equal(metadata.acknowledgeInstall(plans), false);return true;
  };
  const token = f.adapter.capture();assert.equal(execute(f, rename, token), false);assert.equal(f.adapter.isCurrent(token), false);
});

test('unplanned source changes invalidate partial install and ACK; foreign successors remain untouched', () => {
  const f = fixture();let foreign;
  f.native.executeNative = (source, command, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];assert.equal(metadata.prepareInstall(plans), true);
    f.install(plans);foreign = { ...f.state.records[2], name: 'Remote' };f.state.records[2] = foreign;f.state.versions[2] = '13';
    assert.equal(metadata.isInstallingCurrent(), false);assert.equal(metadata.acknowledgeInstall(plans), false);return true;
  };
  assert.equal(execute(f, rename), false);assert.equal(f.state.records[2], foreign);
});

test('context permission and topology changes invalidate a partially installed own batch', () => {
  for (const change of [f => { f.state.context.editable = false; }, f => { f.state.topology += '|foreign'; }]) {
    const f = fixture();
    f.native.executeNative = (source, command, metadata) => {
      const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];assert.equal(metadata.prepareInstall(plans), true);
      f.install(plans);change(f);assert.equal(metadata.isInstallingCurrent(), false);
      assert.equal(metadata.acknowledgeInstall(plans), false);return true;
    };
    assert.equal(execute(f, rename), false);
  }
});

test('source order changes cannot be hidden inside an exact install batch', () => {
  const f = fixture();
  f.native.executeNative = (source, command, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];assert.equal(metadata.prepareInstall(plans), true);
    f.install(plans);
    [f.state.records[1], f.state.records[2]] = [f.state.records[2], f.state.records[1]];
    [f.state.versions[1], f.state.versions[2]] = [f.state.versions[2], f.state.versions[1]];
    assert.equal(metadata.acknowledgeInstall(plans), false);return true;
  };
  assert.equal(execute(f, rename), false);
});

test('pending plans cannot be replaced and each prepared install ACK is single terminal', () => {
  const f = fixture();
  f.native.executeNative = (source, command, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];assert.equal(metadata.acknowledgeInstall(plans), false);
    assert.equal(metadata.prepareInstall(plans), true);assert.equal(metadata.prepareInstall(plans), false);
    f.install(plans);assert.equal(metadata.acknowledgeInstall(plans), true);
    assert.equal(metadata.acknowledgeInstall(plans), false);assert.equal(metadata.isInstallingCurrent(), false);return true;
  };
  assert.equal(execute(f, rename), true);
});

test('native return without an ACK retires the receipt and does not pretend installation succeeded', () => {
  const f = fixture();
  f.native.executeNative = (source, command, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];assert.equal(metadata.prepareInstall(plans), true);
    f.install(plans);return true;
  };
  const token = f.adapter.capture();assert.equal(execute(f, rename, token), false);assert.equal(f.adapter.isCurrent(token), false);
});

test('publication/current check before ACK invalidates the unacknowledged changed source', () => {
  const f = fixture();let token;
  f.native.executeNative = (source, command, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];assert.equal(metadata.prepareInstall(plans), true);
    f.install(plans);assert.equal(f.adapter.read(token), null);assert.equal(metadata.acknowledgeInstall(plans), false);return true;
  };
  token = f.adapter.capture();assert.equal(execute(f, rename, token), false);
});

test('successive exact rollback/install batches adopt their own captured predecessor', () => {
  const f = fixture(), original = clone(f.state.records);let firstAfter;
  f.native.executeNative = (source, command, metadata) => {
    const first = [f.plan(1, { ...source.node, name: 'Provisional' })];firstAfter = first[0].after;
    assert.equal(metadata.prepareInstall(first), true);f.install(first);assert.equal(metadata.acknowledgeInstall(first), true);
    const second = [f.plan(1, clone(original[1]), '9')];assert.equal(second[0].before, firstAfter);
    assert.equal(metadata.prepareInstall(second), true);f.install(second);assert.equal(metadata.acknowledgeInstall(second), true);return true;
  };
  assert.equal(execute(f, rename), true);assert.deepEqual(f.state.records, original);assert.equal(f.state.versions[1], '9');
});

test('explicit closeTransient can perform guarded native provisional rollback with exact complete records', () => {
  const f = fixture(), expected = clone(f.state.records);expected[1].prototypeInteractions = [];
  f.native.closeTransient = (source, metadata) => {
    const plans = [f.plan(1, clone(expected[1]))];assert.equal(metadata.prepareInstall(plans), true);
    f.install(plans);assert.equal(metadata.acknowledgeInstall(plans), true);return true;
  };
  const token = f.adapter.capture();assert.equal(f.adapter.closeTransient(token, f.operation(token)), true);
  assert.deepEqual(f.state.records, expected);assert.equal(f.adapter.isCurrent(token), true);
});

test('readonly inspection/navigation/Make are allowed but every write and prepared rollback rejects', () => {
  const f = fixture();f.state.context.editable = false;const token = f.adapter.capture(), expected = clone(f.state.records);
  const writes = [background, { kind: 'device', value: 'CUSTOM' }, rename, { kind: 'flow-add' }, { kind: 'flow-remove' },
    { kind: 'flow-description', text: 'x', html: '<p>x</p>' }, { kind: 'flow-move', destinationId: 'frame-2' },
    { kind: 'scroll', field: 'position', value: 'SCROLLS' }, { kind: 'video', field: 'loop', value: false },
    { kind: 'interaction-add' }, { kind: 'interaction-remove', interactionId: 'inherited' }];
  for (const command of writes) assert.equal(execute(f, command, token), false, command.kind);
  f.native.executeNative = (source, command, metadata) => {
    assert.equal(metadata.prepareInstall([f.plan(1, { ...source.node, name: 'Illegal' })]), false);return true;
  };
  for (const command of [{ kind: 'make' }, { kind: 'flow-select', nodeId: 'frame-1' },
    { kind: 'flow-preview', nodeId: 'frame-2' }, { kind: 'flow-copy', nodeId: 'frame-1' },
    { kind: 'interaction-open', interactionId: 'inherited' }]) assert.equal(execute(f, command, token), true, command.kind);
  assert.deepEqual(f.state.records, expected);
});

test('projected capabilities reject unknown IDs, disabled controls, invalid fields and locked canonical nodes', () => {
  const f = fixture(), token = f.adapter.capture();
  for (const command of [{ kind: 'device', value: 'unknown' }, { kind: 'preset', field: 'model', value: 'Black' },
    { kind: 'custom', field: 'orientation', value: 'other' }, { kind: 'flow-move', destinationId: 'blocked' },
    { kind: 'flow-select', nodeId: 'unknown' }, { kind: 'interaction-open', interactionId: 'unknown' },
    { kind: 'interaction-remove', interactionId: 'unknown' }, { kind: 'scroll', field: 'position', value: 'FIXED' },
    { kind: 'video', field: 'muted', value: true }, { kind: 'video', field: 'sound', value: 'true' }, { kind: 'unknown' }])
    assert.equal(execute(f, command, token), false, JSON.stringify(command));
  f.state.nodeEditable = false;assert.equal(execute(f, { kind: 'interaction-add' }, token), false);
  assert.equal(execute(f, rename, token), false);f.state.overflowEnabled = false;
  assert.equal(execute(f, { kind: 'scroll', field: 'overflow', value: 'VERTICAL' }, token), false);
  assert.equal(f.state.executeCalls.length, 0);
});

test('current own and inherited rows both retain native Remove authority', () => {
  const f = fixture(), token = f.adapter.capture();
  assert.equal(execute(f, { kind: 'interaction-remove', interactionId: 'own' }, token), true);
  assert.equal(execute(f, { kind: 'interaction-remove', interactionId: 'inherited' }, token), true);
  assert.deepEqual(f.state.executeCalls.map(call => call.command), [
    { kind: 'interaction-remove', interactionId: 'own' }, { kind: 'interaction-remove', interactionId: 'inherited' }]);
});

test('capabilities are re-read inside withWrite, not trusted from an earlier presentation', () => {
  const f = fixture();f.native.withWrite = callback => { f.state.nodeEditable = false;return callback(); };
  assert.equal(execute(f, rename), false);assert.equal(f.state.executeCalls.length, 0);
});

test('active UI row changes preserve canonical receipt without inventing record ACK', () => {
  const f = fixture(), original = clone(f.state.records), token = f.adapter.capture();
  f.native.executeNative = () => { f.state.active = true;return true; };
  assert.equal(execute(f, { kind: 'interaction-open', interactionId: 'own' }, token), true);
  assert.equal(f.adapter.read(token).node.interactions[0].active, true);assert.deepEqual(f.state.records, original);
  assert.equal(f.adapter.isCurrent(token), true);
});

test('valid navigation may execute and retire the old scope afterward; fresh capture sees authority', () => {
  const f = fixture(), token = f.adapter.capture();let count = 0;
  f.native.executeNative = () => { count++;f.state.context.selectionId = 'frame-2';f.state.nodeOverride = f.state.records[2];return true; };
  assert.equal(execute(f, { kind: 'flow-select', nodeId: 'frame-2' }, token), false);
  assert.equal(count, 1);assert.equal(f.adapter.isCurrent(token), false);
  const fresh = f.adapter.capture();assert.ok(fresh);assert.notEqual(fresh, token);assert.equal(f.adapter.isCurrent(fresh), true);
});

test('saved terminal metadata, nested commands and duplicate scheduler callbacks have no authority', () => {
  const f = fixture(), token = f.adapter.capture();let metadata;
  f.native.executeNative = (source, command, captured) => {
    metadata = captured;assert.equal(execute(f, background, token), false);
    assert.equal(f.adapter.closeTransient(token, f.operation(token)), false);return true;
  };
  assert.equal(execute(f, background, token), true);assert.equal(metadata.isCurrent(), false);
  assert.equal(metadata.isInstallingCurrent(), false);assert.equal(metadata.prepareInstall([f.plan(1, clone(f.state.records[1]))]), false);
  assert.equal(metadata.acknowledgeInstall([]), false);assert.equal(f.adapter.interaction(), null);
  f.native.withWrite = callback => { assert.equal(callback(), true);assert.equal(callback(), false);return true; };
  assert.equal(execute(f, background, token), false);assert.equal(f.adapter.isCurrent(token), false);
});

test('aborted/wrong/native-stale operation receipts do not invoke native writers', () => {
  const f = fixture(), token = f.adapter.capture(), controller = new AbortController();controller.abort();
  assert.equal(execute(f, background, token, f.operation(token, () => true, controller)), false);
  assert.equal(execute(f, background, token, f.operation('wrong')), false);
  assert.equal(execute(f, background, token, f.operation(token, () => false)), false);
  assert.equal(f.state.executeCalls.length, 0);
});

test('abort/release/dispose during a prepared install reject ACK and always clear the interaction handle', () => {
  for (const terminal of ['abort', 'release', 'dispose']) {
    const f = fixture(), token = f.adapter.capture(), controller = new AbortController();let metadata;
    f.native.executeNative = (source, command, captured) => {
      metadata = captured;const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];
      assert.equal(metadata.prepareInstall(plans), true);f.install(plans);
      if (terminal === 'abort') controller.abort();else if (terminal === 'release') f.adapter.release(token);else f.adapter.dispose();
      assert.equal(metadata.isInstallingCurrent(), false);assert.equal(metadata.acknowledgeInstall(plans), false);return true;
    };
    assert.equal(execute(f, rename, token, f.operation(token, () => f.adapter.isCurrent(token), controller)), false);
    assert.equal(f.adapter.interaction(), null);assert.equal(metadata.isCurrent(), false);
    if (terminal === 'dispose') assert.equal(f.adapter.capture(), null);
  }
});

test('native/scheduler exceptions and unknown in-place failures retire without foreign rollback', () => {
  for (const fail of ['native', 'scheduler', 'unplanned']) {
    const f = fixture(), token = f.adapter.capture();let foreign;
    if (fail === 'scheduler') f.native.withWrite = () => { throw new Error('scheduler failed'); };
    else f.native.executeNative = () => {
      if (fail === 'unplanned') { foreign = { ...f.state.records[2], name: 'Remote successor' };f.state.records[2] = foreign; }
      throw new Error('native failed');
    };
    assert.equal(execute(f, background, token), false);assert.equal(f.adapter.isCurrent(token), false);
    assert.equal(f.adapter.interaction(), null);if (foreign) assert.equal(f.state.records[2], foreign);
  }
});

test('native false and harmless no-op retain current authority while returning their real result', () => {
  const f = fixture(), token = f.adapter.capture(), original = clone(f.state.records);
  f.native.executeNative = () => false;assert.equal(execute(f, background, token), false);
  assert.equal(f.adapter.isCurrent(token), true);f.native.executeNative = () => true;
  assert.equal(execute(f, background, token), true);assert.deepEqual(f.state.records, original);
});

test('non-boolean asynchronous scheduler/native outcomes cannot become accepted receipts', () => {
  const a = fixture(), ta = a.adapter.capture();a.native.executeNative = () => Promise.resolve(true);assert.equal(execute(a, background, ta), false);
  const b = fixture(), tb = b.adapter.capture();b.native.withWrite = callback => { callback();return Promise.resolve(true); };assert.equal(execute(b, background, tb), false);
  assert.equal(a.adapter.interaction(), null);assert.equal(b.adapter.interaction(), null);
  assert.equal(a.adapter.isCurrent(ta), false);assert.equal(b.adapter.isCurrent(tb), false);
});
