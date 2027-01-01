import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectorPrototypeNativeSource } from './inspector-prototype-native-source.js';
import { createInspectorPrototypeReactAdapter } from './inspector-prototype-react-adapter.js';

const clone = value => structuredClone(value);
const fp = value => JSON.stringify(value);
const node = (id, parentId, type, name, extra = {}) => ({ id, parentId, type, name, pageId: 'page',
  width: 100, height: 80, prototypeInteractions: [], unrelated: { exact: [id, null, false] }, ...extra });
function fixture() {
  const records = [node('fa', 'page', 'FRAME', 'Screen A'), node('a', 'fa', 'FRAME', 'Button'),
    node('a-child', 'a', 'GROUP', 'Inner'), node('a-grandchild', 'a-child', 'TEXT', 'Label'),
    node('fb', 'page', 'FRAME', 'Screen B', { prototypeStartingPoint: { name: 'Flow B' } }),
    node('b', 'fb', 'FRAME', 'Button'), node('b-child', 'b', 'GROUP', 'Inner'),
    node('b-destination', 'b-child', 'TEXT', 'Destination'), node('no-flow', 'page', 'FRAME', 'No flow'),
    node('other-section', 'page', 'SECTION', 'Section'), node('unrelated-deep', 'other-section', 'TEXT', 'Unrelated')];
  const state = { page: { id: 'page', name: 'Page', prototypeDevice: { type: 'CUSTOM', width: 390, height: 844 },
      unrelated: { exact: ['page', 17] } },
    nodes: new Map(records.map(record => [record.id, record])),
    versions: new Map(records.map((record, index) => [record.id, `${index}:0:0`])),
    pageVersion: '0', pageIds: records.map(record => record.id), selected: ['a'], primary: 'a',
    children: new Map([['page', ['fa', 'fb', 'no-flow', 'other-section']], ['fa', ['a']], ['a', ['a-child']],
      ['a-child', ['a-grandchild']], ['fb', ['b']], ['b', ['b-child']], ['b-child', ['b-destination']],
      ['other-section', ['unrelated-deep']]]),
    display: null, local: null, editor: null, scope: 'actor-1/bootstrap-1', initial: new Map(), reads: [], assertionFailure: null };
  const selection = () => {
    const entries = state.local ? [{ owner: 'local', sourceId: state.local.id, record: state.local,
      inspectorNode: state.display, treeId: `local:${state.local.id}`, layerVirtual: false }]
      : state.selected.map(id => ({ owner: 'document', sourceId: id, record: state.nodes.get(id),
        inspectorNode: id === state.primary && state.display ? state.display : state.nodes.get(id), treeId: id, layerVirtual: false }));
    return { entries, primary: entries.find(entry => entry.sourceId === state.primary) || entries[0] || null, isMulti: entries.length > 1 };
  };
  const native = { currentPage: () => state.page, selectedInspectorSelectionModel: selection,
    getNodeById(id) { state.reads.push(id);return state.nodes.get(id); },
    getPageNodeIds: () => state.pageIds, getChildrenById: id => state.children.get(id) || [],
    readInspectorPositionTarget: (owner, id) => ({ record: state.nodes.get(id), version: state.versions.get(id) }),
    paintAuxiliaryRecordVersion: () => state.pageVersion, getInteractionEditor: () => state.editor,
    getScopeKey: () => state.scope, getInitialNodeById: id => state.initial.get(id) };
  const readSource = createInspectorPrototypeNativeSource(native);
  const replace = (id, after) => {
    state.nodes.set(id, after);state.versions.set(id, `${Number(state.versions.get(id).split(':')[0]) + 1}:0:0`);
  };
  return { state, native, selection, readSource, replace };
}
const ids = source => source.records.map(record => record.id);
const topology = source => JSON.parse(source.topology);
const getReceipt = (source, id) => source.records.find(record => record.id === id);

test('requires actual native ports and validates optional scope/baseline ports', () => {
  const f = fixture();
  for (const name of ['currentPage', 'selectedInspectorSelectionModel', 'getNodeById', 'getPageNodeIds',
    'getChildrenById', 'readInspectorPositionTarget', 'paintAuxiliaryRecordVersion', 'getInteractionEditor'])
    assert.throws(() => createInspectorPrototypeNativeSource({ ...f.native, [name]: undefined }), new RegExp(name));
  assert.throws(() => createInspectorPrototypeNativeSource({ ...f.native, getScopeKey: true }), /getScopeKey/);
  assert.throws(() => createInspectorPrototypeNativeSource({ ...f.native, getInitialNodeById: {} }), /getInitialNodeById/);
});

test('captures Page first/all top-level FRAMEs and exact native pointers, versions and full fingerprints', () => {
  const f = fixture(), originalPage = clone(f.state.page), originalNodes = clone([...f.state.nodes.values()]), source = f.readSource();
  assert.ok(source);assert.equal(source.page, f.state.page);assert.equal(source.node, f.state.nodes.get('a'));
  assert.deepEqual(ids(source), ['page', 'a', 'a-child', 'a-grandchild', 'b', 'fa', 'fb', 'no-flow', 'other-section']);
  assert.deepEqual(topology(source).catalog, ['fa', 'fb', 'no-flow']);
  for (const receipt of source.records) {
    assert.equal(receipt.record, receipt.owner === 'page' ? f.state.page : f.state.nodes.get(receipt.id));
    assert.equal(receipt.version, receipt.owner === 'page' ? '0' : f.state.versions.get(receipt.id));
    assert.equal(receipt.fingerprint, fp(receipt.record));
  }
  assert.deepEqual(f.state.page, originalPage);assert.deepEqual([...f.state.nodes.values()], originalNodes);
  assert.equal(Object.isFrozen(source), true);assert.equal(Object.isFrozen(source.records), true);
});

test('current starting-point/interaction content changes affect exact fingerprints without changing structural topology', () => {
  const f = fixture(), before = f.readSource();
  f.replace('no-flow', { ...f.state.nodes.get('no-flow'), prototypeStartingPoint: { name: 'New flow' } });
  f.replace('a', { ...f.state.nodes.get('a'), prototypeInteractions: [{ id: 'i', actions: [{ navigationType: 'NONE' }] }] });
  const after = f.readSource();assert.ok(after);
  assert.equal(after.topology, before.topology);assert.deepEqual(ids(after), ids(before));
  assert.notEqual(getReceipt(after, 'a').fingerprint, getReceipt(before, 'a').fingerprint);
  assert.notEqual(getReceipt(after, 'no-flow').fingerprint, getReceipt(before, 'no-flow').fingerprint);
  assert.equal(after.node, f.state.nodes.get('a'));
});

test('actual native numeric-zero Page version is stringified at ingress without inventing a revision', () => {
  const f = fixture();f.native.paintAuxiliaryRecordVersion = () => 0;
  assert.equal(f.readSource(), null);
  const actualNativeVersion = f.native.paintAuxiliaryRecordVersion;
  f.native.paintAuxiliaryRecordVersion = record => String(actualNativeVersion(record));
  const source = f.readSource();assert.ok(source);assert.equal(source.records[0].version, '0');
});

test('catalog and child ordering remain native authority while receipt order is deterministic', () => {
  const f = fixture(), before = f.readSource();f.state.pageIds.reverse();const after = f.readSource();
  assert.ok(after);assert.deepEqual(ids(after), ids(before));assert.notEqual(after.topology, before.topology);
  assert.deepEqual(topology(after).catalog, ['no-flow', 'fb', 'fa']);
  f.state.children.set('page', ['fb', 'fa', 'no-flow', 'other-section']);
  const childrenChanged = f.readSource();assert.notEqual(childrenChanged.topology, after.topology);
});

test('new frames without an existing Flow immediately enter the catalog and retire structural equality', () => {
  const f = fixture(), before = f.readSource(), fresh = node('fresh', 'page', 'FRAME', 'New frame');
  f.state.nodes.set(fresh.id, fresh);f.state.versions.set(fresh.id, '0:0:0');f.state.pageIds.push(fresh.id);
  const after = f.readSource();assert.ok(after);assert.ok(ids(after).includes('fresh'));
  assert.notEqual(after.topology, before.topology);assert.equal(getReceipt(after, 'fresh').record, fresh);
});

test('selected complete descendants and effective-visibility ancestors are captured without all unrelated Page subtrees', () => {
  const f = fixture(), source = f.readSource();
  assert.ok(ids(source).includes('a-grandchild'));assert.ok(ids(source).includes('fa'));
  assert.equal(ids(source).includes('unrelated-deep'), false);assert.equal(ids(source).includes('b-destination'), false);
  const before = getReceipt(source, 'a-grandchild');
  f.replace('a-grandchild', { ...before.record, visible: false });
  assert.notEqual(getReceipt(f.readSource(), 'a-grandchild').fingerprint, before.fingerprint);
});

test('actual matching paths capture semantic misses and ordered candidate child membership', () => {
  const f = fixture();f.replace('b', { ...f.state.nodes.get('b'), name: 'Different' });
  const before = f.readSource();assert.deepEqual(topology(before).cohorts, [['a', ['a']]]);
  assert.ok(ids(before).includes('b'));assert.equal(topology(before).children.find(([id]) => id === 'fb')[1][0], 'b');
  f.replace('b', { ...f.state.nodes.get('b'), name: 'Button' });
  const after = f.readSource();assert.deepEqual(topology(after).cohorts, [['a', ['a', 'b']]]);
  assert.notEqual(after.topology, before.topology);
});

test('missing candidate node reads are fenced and a later canonical successor changes topology', () => {
  const f = fixture();f.state.children.set('fb', ['missing']);const before = f.readSource();
  assert.ok(before);assert.ok(topology(before).missing.includes('missing'));
  const successor = node('missing', 'fb', 'FRAME', 'Button');f.state.nodes.set('missing', successor);f.state.versions.set('missing', '0:0:0');
  const after = f.readSource();assert.ok(after);assert.notEqual(after.topology, before.topology);
  assert.equal(getReceipt(after, 'missing').record, successor);
});

test('source/origin/master dependencies and immutable initial master content are exact independent guards', () => {
  const f = fixture();
  for (const [id, extra] of [['master', {}], ['source', { symbolId: 'master' }], ['origin', { sourceNodeId: 'source' }]]) {
    const record = node(id, 'library-page', 'SYMBOL', id, { pageId: 'library-page', ...extra });
    f.state.nodes.set(id, record);f.state.versions.set(id, '5:0:0');
  }
  f.replace('a', { ...f.state.nodes.get('a'), type: 'INSTANCE', symbolId: 'master', sourceNodeId: 'source', originInstanceId: 'origin' });
  f.state.initial.set('master', clone(f.state.nodes.get('master')));
  const before = f.readSource();assert.ok(before);
  for (const id of ['master', 'source', 'origin']) assert.equal(getReceipt(before, id).record, f.state.nodes.get(id));
  assert.equal(topology(before).initial.find(([id]) => id === 'master')[1], fp(f.state.initial.get('master')));
  f.state.initial.get('master').prototypeInteractions.push({ id: 'initial-only', actions: [] });
  assert.notEqual(f.readSource().topology, before.topology);
  assert.equal(new Set(ids(before)).size, ids(before).length);
});

test('synthetic/document preview and local selection retain their exact display-only ref', () => {
  const f = fixture();f.state.display = { ...f.state.nodes.get('a'), x: 30 };
  let source = f.readSource();assert.ok(source);assert.equal(source.node, f.state.display);
  assert.notEqual(source.node, getReceipt(source, 'a').record);
  f.state.local = { id: 'local-1', pageId: 'page', parentId: 'fa', kind: 'rect' };
  f.state.display = { id: 'local-inspector:local-1', sourceLocalObjectId: 'local-1', parentId: 'fa', pageId: 'page', type: 'RECTANGLE' };
  source = f.readSource();assert.ok(source);assert.equal(source.node, f.state.display);
  assert.equal(source.records.some(receipt => receipt.owner === 'local' || receipt.id === 'local-1'), false);
  assert.ok(ids(source).includes('fa'));
});

test('recreated synthetic refs fail synchronous collection until ingress provides a stable scoped display ref', () => {
  const f = fixture();f.native.selectedInspectorSelectionModel = () => {
    const selection = f.selection();selection.primary.inspectorNode = clone(selection.primary.record);return selection;
  };
  assert.equal(f.readSource(), null);
});

test('editor open/close and matching-row activation do not change structural source topology', () => {
  const f = fixture(), before = f.readSource();
  f.state.editor = { nodeId: 'a', interactionId: 'i', matchingTargets: [{ nodeId: 'a', interactionId: 'i' }, { nodeId: 'b', interactionId: 'other' }] };
  const open = f.readSource();assert.ok(open);assert.equal(open.topology, before.topology);assert.deepEqual(ids(open), ids(before));
  f.state.editor.interactionId = 'provisional-new-id';f.state.editor.matchingTargets = [];
  assert.equal(f.readSource().topology, before.topology);
  f.state.editor = null;assert.equal(f.readSource().topology, before.topology);
});

test('editor targets outside structural matching closure fail closed and cannot expand native authority', () => {
  const f = fixture();f.state.editor = { nodeId: 'a', matchingTargets: [{ nodeId: 'b-destination' }] };
  assert.equal(f.readSource(), null);f.state.editor = { nodeId: 'fb', matchingTargets: [] };assert.equal(f.readSource(), null);
  f.state.editor = { nodeId: 'a', matchingTargets: 'invalid' };assert.equal(f.readSource(), null);
});

test('sticky direct/nested destination dependencies never shrink on own interaction Remove', () => {
  const f = fixture();f.replace('a', { ...f.state.nodes.get('a'), prototypeInteractions: [{ id: 'i', actions: [
    { navigationType: 'SCROLL_TO', destinationId: 'b-destination', variableId: 'not-a-node' },
    { conditionalBlocks: [{ actions: [{ transitionNodeId: 'missing-destination' }] }] },
  ] }] });
  const before = f.readSource();assert.ok(before);assert.ok(ids(before).includes('b-destination'));
  assert.deepEqual(topology(before).destinations, ['b-destination', 'missing-destination']);
  assert.equal(topology(before).missing.includes('not-a-node'), false);
  f.replace('a', { ...f.state.nodes.get('a'), prototypeInteractions: [] });
  const after = f.readSource();assert.ok(after);assert.deepEqual(ids(after), ids(before));assert.equal(after.topology, before.topology);
  f.replace('b-destination', { ...f.state.nodes.get('b-destination'), name: 'External renamed destination' });
  assert.notEqual(getReceipt(f.readSource(), 'b-destination').fingerprint, getReceipt(after, 'b-destination').fingerprint);
});

test('new label dependencies retire old scope normally; actor/selection scope reset removes old sticky dependencies', () => {
  const f = fixture(), before = f.readSource();f.replace('a', { ...f.state.nodes.get('a'),
    prototypeInteractions: [{ id: 'i', actions: [{ destinationId: 'b-destination' }] }] });
  const added = f.readSource();assert.notEqual(added.topology, before.topology);assert.ok(ids(added).includes('b-destination'));
  f.replace('a', { ...f.state.nodes.get('a'), prototypeInteractions: [] });f.state.scope = 'actor-2/bootstrap-1';
  const reset = f.readSource();assert.equal(ids(reset).includes('b-destination'), false);assert.deepEqual(topology(reset).destinations, []);
  f.state.selected = ['no-flow'];f.state.primary = 'no-flow';assert.deepEqual(topology(f.readSource()).selection.entries[0].slice(0, 2), ['document', 'no-flow']);
});

test('no selection still captures Page/full FRAME catalog without descendant overcapture', () => {
  const f = fixture();f.state.selected = [];f.state.primary = '';
  const source = f.readSource();assert.ok(source);assert.equal(source.node, null);
  assert.deepEqual(ids(source), ['page', 'fa', 'fb', 'no-flow']);
});

test('all selected document entries participate in dependency/cohort scope, independent of primary', () => {
  const f = fixture();f.state.selected = ['a', 'no-flow'];const source = f.readSource();assert.ok(source);
  assert.equal(topology(source).selection.multi, true);assert.equal(source.node, f.state.nodes.get('a'));
  assert.deepEqual(topology(source).cohorts, [['a', ['a', 'b']], ['no-flow', ['no-flow']]]);
});

test('missing versions, noncanonical ingress, bad child catalogs and selected parent cycles fail closed', () => {
  const a = fixture();a.state.versions.delete('a-grandchild');assert.equal(a.readSource(), null);
  const b = fixture();b.native.readInspectorPositionTarget = (owner, id) => ({ record: clone(b.state.nodes.get(id)), version: '1' });assert.equal(b.readSource(), null);
  const c = fixture();c.state.children.set('fa', [null]);assert.equal(c.readSource(), null);
  const d = fixture();d.replace('fa', { ...d.state.nodes.get('fa'), parentId: 'a' });assert.equal(d.readSource(), null);
  const e = fixture();e.state.pageVersion = null;assert.equal(e.readSource(), null);
});

test('reentrant record, Page, scope, selection and child-membership changes cannot produce a torn source', () => {
  for (const kind of ['record', 'page', 'scope', 'selection', 'children']) {
    const f = fixture(), base = f.native.paintAuxiliaryRecordVersion;let reads = 0;
    f.native.paintAuxiliaryRecordVersion = page => {
      reads++;
      if (reads === 2) {
        if (kind === 'record') f.replace('a-grandchild', { ...f.state.nodes.get('a-grandchild'), name: 'Remote' });
        if (kind === 'page') f.state.page = clone(f.state.page);
        if (kind === 'scope') f.state.scope = 'actor-2/bootstrap-1';
        if (kind === 'selection') { f.state.selected = ['fb'];f.state.primary = 'fb'; }
        if (kind === 'children') f.state.children.set('a', []);
      }
      return base(page);
    };
    assert.equal(f.readSource(), null, kind);
  }
});

function adapterFor(f, executeNative) {
  const native = { getContext: () => ({ available: true, editable: true, pageId: f.state.page.id, selection: f.state.primary, scope: f.state.scope }),
    readSource: f.readSource, project: source => ({ visible: true, editable: true, settings: { deviceGroups: [] }, flows: [],
      node: { id: source.node.id, editable: true, interactionsVisible: true,
        interactions: (source.node.prototypeInteractions || []).map(interaction => ({ id: interaction.id })) } }),
    executeNative(...args) {
      try { return executeNative(...args); }
      catch (error) { if (error?.code === 'ERR_ASSERTION') f.state.assertionFailure = error;throw error; }
    }, closeTransient: () => true, layout: () => {}, withWrite: callback => callback() };
  const adapter = createInspectorPrototypeReactAdapter(native), token = adapter.capture();assert.ok(token);
  const operation = { sectionToken: token, signal: new AbortController().signal, isCurrent: () => adapter.isCurrent(token) };
  return { adapter, token, run(command) {
    const result = adapter.execute(token, command, operation);if (f.state.assertionFailure) throw f.state.assertionFailure;return result;
  } };
}

test('real adapter + source collector ACK a complete canonical Remove without losing sticky destination dependencies', () => {
  const f = fixture();f.replace('a', { ...f.state.nodes.get('a'), prototypeInteractions: [{ id: 'i', actions: [{ destinationId: 'b-destination' }] }] });
  const before = f.readSource(), expected = before.records.map(receipt => clone(receipt.record));
  const index = before.records.findIndex(receipt => receipt.id === 'a');expected[index].prototypeInteractions = [];
  const owner = adapterFor(f, (source, command, metadata) => {
    const after = clone(expected[index]), afterVersion = `${Number(f.state.versions.get('a').split(':')[0]) + 1}:0:0`;
    const plans = [{ owner: 'document', id: 'a', before: source.node, after, afterVersion }];
    assert.equal(metadata.prepareInstall(plans), true);f.replace('a', after);
    assert.equal(metadata.isInstallingCurrent(), true);assert.equal(metadata.acknowledgeInstall(plans), true);return true;
  });
  assert.equal(owner.run({ kind: 'interaction-remove', interactionId: 'i' }), true);
  const after = f.readSource();assert.deepEqual(after.records.map(receipt => receipt.record), expected);
  assert.equal(after.topology, before.topology);assert.equal(owner.adapter.isCurrent(owner.token), true);
});

test('real adapter + source collector follow exact Page replacement without resetting sticky scope', () => {
  const f = fixture();f.replace('a', { ...f.state.nodes.get('a'), prototypeInteractions: [{ id: 'i', actions: [{ destinationId: 'b-destination' }] }] });
  const before = f.readSource(), expected = before.records.map(receipt => clone(receipt.record));
  expected[0].prototypeDevice.width = 400;
  const owner = adapterFor(f, (source, command, metadata) => {
    const after = clone(expected[0]), plans = [{ owner: 'page', id: 'page', before: source.page, after, afterVersion: '0' }];
    assert.equal(metadata.prepareInstall(plans), true);f.state.page = after;
    assert.equal(metadata.isInstallingCurrent(), true);assert.equal(metadata.acknowledgeInstall(plans), true);return true;
  });
  assert.equal(owner.run({ kind: 'background', value: '112233' }), true);
  const after = f.readSource();assert.equal(after.page, f.state.page);assert.equal(after.topology, before.topology);
  assert.deepEqual(after.records.map(receipt => receipt.record), expected);assert.equal(owner.adapter.isCurrent(owner.token), true);
});
