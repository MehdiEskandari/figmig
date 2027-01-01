import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectorPrototypeNativeSource } from './inspector-prototype-native-source.js';

const clone = value => structuredClone(value);
const fp = value => JSON.stringify(value);
const node = (id, parentId, type, name = id, extra = {}) => ({ id, pageId: 'page', parentId, type, name,
  prototypeInteractions: [], unknownDecoded: { retained: [null, false, id] }, ...extra });
function fixture(withCatalog = true) {
  const rows = [node('fa', 'page', 'FRAME'), node('source', 'fa', 'FRAME', 'Button'),
    node('leaf', 'source', 'TEXT'), node('fb', 'page', 'FRAME'), node('peer', 'fb', 'FRAME', 'Button'),
    node('section', 'page', 'SECTION'), node('scroll', 'section', 'TEXT'),
    node('navigation-symbol', 'page', 'SYMBOL'), node('navigation-component', 'page', 'COMPONENT'),
    node('variants', 'page', 'COMPONENT_SET'), node('variant-a', 'variants', 'SYMBOL'), node('variant-b', 'variants', 'SYMBOL'),
    node('video', 'fb', 'RECTANGLE', 'Video', { fills: [{ type: 'VIDEO', videoId: 'asset' }] }),
    node('motion', 'section', 'FRAME'), node('animation-ref', 'section', 'GROUP'),
    node('master', 'library-page', 'SYMBOL', 'Master', { pageId: 'library-page' })];
  const state = { page: { id: 'page', type: 'PAGE', topLevelIds: ['fa', 'fb', 'section', 'navigation-symbol', 'navigation-component', 'variants'] },
    pageVersion: '0', nodes: new Map(rows.map(record => [record.id, record])),
    versions: new Map(rows.map((record, index) => [record.id, `${index}:0:0`])),
    pageIds: rows.filter(record => record.pageId === 'page').map(record => record.id),
    children: new Map([['page', ['fa', 'fb', 'section', 'navigation-symbol', 'navigation-component', 'variants']],
      ['fa', ['source']], ['source', ['leaf']], ['fb', ['peer', 'video']], ['section', ['scroll', 'motion', 'animation-ref']],
      ['variants', ['variant-a', 'variant-b']]]),
    selected: ['source'], primary: 'source', display: null, local: null, editor: null,
    authority: 'opening-1', scope: 'actor-1/bootstrap-1', initial: new Map([['master', clone(rows.at(-1))]]),
    motionKeyframes: { motion: { x: [{ time: 0, value: 1 }] }, 'animation-ref': { x: [] } },
    catalogCalls: 0, catalogHook: null, assertionFailure: null };
  state.nodes.get('source').prototypeInteractions = [{ id: 'i-source', actions: [{ navigationType: 'CONDITIONAL',
    conditionalBlocks: [{ actions: [{ animationTimelineDefId: 'animation-ref' }] }] }] }];
  state.nodes.get('peer').prototypeInteractions = [{ id: 'i-peer', actions: [{ destinationId: 'scroll' }] }];
  const selection = () => {
    const entries = state.local ? [{ owner: 'local', sourceId: state.local.id, record: state.local, inspectorNode: state.display }]
      : state.selected.map(id => ({ owner: 'document', sourceId: id, record: state.nodes.get(id),
        inspectorNode: state.display || state.nodes.get(id), treeId: id, layerVirtual: false }));
    return { entries, primary: entries.find(entry => entry.sourceId === state.primary) || entries[0] || null, isMulti: entries.length > 1 };
  };
  const catalog = readers => {
    state.catalogCalls++;
    try { state.catalogHook?.(readers, state.catalogCalls); }
    catch (error) { if (error?.code === 'ERR_ASSERTION') state.assertionFailure = error;throw error; }
    // Exercise actual read tracing, including candidates rejected semantically
    // and absent node/master reads. Native integration owns option eligibility.
    for (const id of state.pageIds) readers.getNodeById(id);
    readers.getNodeById('master');readers.getInitialNodeById('master');
    readers.getChildrenById('variants');readers.getNodeById('missing-candidate');
    return { authorityKey: state.authority,
      navigationIds: ['fa', 'fb', 'section', 'navigation-symbol', 'navigation-component'],
      variantIds: ['variant-a', 'variant-b'], scrollIds: ['scroll'], videoIds: ['video'],
      animationIds: ['motion', 'animation-ref'], negativeIds: ['missing-candidate'],
      animationRevision: fp({ keyframes: state.motionKeyframes,
        labels: Object.keys(state.motionKeyframes).map(id => [id, readers.getNodeById(id)?.name || '']) }) };
  };
  const native = { currentPage: () => state.page, paintAuxiliaryRecordVersion: () => state.pageVersion,
    selectedInspectorSelectionModel: selection, getNodeById: id => state.nodes.get(id), getPageNodeIds: () => state.pageIds,
    getChildrenById: id => state.children.get(id) || [],
    readInspectorPositionTarget: (owner, id) => ({ record: state.nodes.get(id), version: state.versions.get(id) }),
    getInitialNodeById: id => state.initial.get(id), getInteractionEditor: () => state.editor, getScopeKey: () => state.scope,
    ...(withCatalog ? { readInteractionCatalog: catalog } : {}) };
  const read = createInspectorPrototypeNativeSource(native);
  const readSource = () => { const result = read();if (state.assertionFailure) throw state.assertionFailure;return result; };
  const open = (extra = {}) => { state.editor = { nodeId: 'source', interactionId: 'i-source', ...extra }; };
  return { state, native, selection, catalog, readSource, open };
}
const ids = source => source.records.map(record => record.id);
const topology = source => JSON.parse(source.topology);

test('optional port is validated and closed/default collection remains compatible without catalog reads', () => {
  const a = fixture(), b = fixture(false), ca = a.readSource(), cb = b.readSource();
  assert.ok(ca);assert.ok(cb);assert.equal(ca.topology, cb.topology);assert.deepEqual(ids(ca), ids(cb));
  assert.equal(a.state.catalogCalls, 0);assert.equal('interactionCatalog' in ca, false);
  assert.throws(() => createInspectorPrototypeNativeSource({ ...a.native, readInteractionCatalog: {} }), /readInteractionCatalog/);
  const closed = b.readSource();b.open();assert.equal(b.readSource().topology, closed.topology);
});

test('open canonical editor captures complete ordered navigation, variant, nested scroll, media, motion and matching dependencies', () => {
  const f = fixture();f.open();const before = clone([...f.state.nodes]), source = f.readSource();assert.ok(source);
  assert.deepEqual(source.interactionCatalog.navigationIds, ['fa', 'fb', 'section', 'navigation-symbol', 'navigation-component']);
  for (const id of ['source', 'peer', 'leaf', 'section', 'scroll', 'variants', 'variant-a', 'variant-b', 'video', 'motion', 'animation-ref', 'master'])
    assert.ok(ids(source).includes(id), id);
  assert.deepEqual(topology(source).cohorts, [['source', ['source', 'peer']]]);
  assert.ok(topology(source).missing.includes('missing-candidate'));
  assert.equal(source.interactionCatalog.authorityKey, 'opening-1');assert.equal(f.state.catalogCalls, 3);
  assert.equal(Object.isFrozen(source.interactionCatalog), true);assert.equal(Object.isFrozen(source.interactionCatalog.navigationIds), true);
  for (const receipt of source.records) {
    assert.equal(receipt.record, receipt.owner === 'page' ? f.state.page : f.state.nodes.get(receipt.id));
    assert.equal(receipt.version, receipt.owner === 'page' ? f.state.pageVersion : f.state.versions.get(receipt.id));
    assert.equal(receipt.fingerprint, fp(receipt.record));
  }
  assert.deepEqual([...f.state.nodes], before);
});

test('a source command introducing any already eligible target retains fixed record/topology scope', () => {
  const f = fixture();f.open();const before = f.readSource(), original = f.state.nodes.get('source');
  f.state.nodes.set('source', { ...original, prototypeInteractions: [{ id: 'i-source', actions: [{ destinationId: 'variant-b',
    conditionalBlocks: [{ actions: [{ targetNodeId: 'video', animationTimelineDefId: 'motion' }] }] }] }] });
  f.state.versions.set('source', 'own-successor');
  const after = f.readSource();assert.ok(after);assert.equal(after.topology, before.topology);assert.deepEqual(ids(after), ids(before));
  assert.notEqual(after.records.find(receipt => receipt.id === 'source').fingerprint, before.records.find(receipt => receipt.id === 'source').fingerprint);
});

test('same-ID close/reopen authority changes retire the open scope while menus/drafts/active index remain transient', () => {
  const f = fixture();f.open();const before = f.readSource();
  f.state.editor.actionIndex = 1;f.state.editor.menuKind = 'easing';f.state.editor.playheadDraft = '42';f.state.editor.stateExpanded = true;
  assert.equal(f.readSource().topology, before.topology);
  f.state.editor = null;const closed = f.readSource();assert.ok(closed);assert.equal('interactionCatalog' in closed, false);
  f.state.authority = 'opening-2';f.open();const after = f.readSource();assert.ok(after);assert.notEqual(after.topology, before.topology);
});

test('full motion catalog and labels invalidate catalog scope even when unrelated to active animation target', () => {
  const f = fixture();f.open();const before = f.readSource();
  f.state.motionKeyframes['animation-ref'].x = [{ time: 0, value: 17 }];const after = f.readSource();assert.ok(after);
  assert.notEqual(after.interactionCatalog.animationRevision, before.interactionCatalog.animationRevision);assert.notEqual(after.topology, before.topology);
  f.state.nodes.get('motion').name = 'Renamed motion';
  const renamed = f.readSource();assert.ok(renamed);assert.notEqual(renamed.interactionCatalog.animationRevision, after.interactionCatalog.animationRevision);
});

test('canvas placement alone cannot authorize an unselected/foreign/synthetic/local source', () => {
  const a = fixture();a.open({ nodeId: 'peer', interactionId: 'i-peer', canvasAnchor: { x: 100, y: 200 } });assert.equal(a.readSource(), null);
  const b = fixture();b.open({ nodeId: 'motion', interactionId: 'i-motion', canvasAnchor: { x: 100, y: 200 } });assert.equal(b.readSource(), null);
  const c = fixture();c.state.display = clone(c.state.nodes.get('source'));c.open({ canvasAnchor: { x: 100, y: 200 } });assert.equal(c.readSource(), null);
  const d = fixture();d.state.local = { id: 'local', pageId: 'page' };d.state.display = { id: 'local', pageId: 'page', type: 'RECTANGLE' };d.open();assert.equal(d.readSource(), null);
  const e = fixture();e.open({ canvasAnchor: { x: Infinity, y: 20 } });assert.equal(e.readSource(), null);
});

test('explicit native matching targets may authorize a canonical peer rooted in actual selection', () => {
  const f = fixture();f.open({ nodeId: 'peer', interactionId: 'i-peer', canvasAnchor: { x: 120, y: 90 },
    matchingTargets: [{ nodeId: 'source', interactionId: 'i-source' }, { nodeId: 'peer', interactionId: 'i-peer' }] });
  const source = f.readSource();assert.ok(source);assert.equal(topology(source).interactionEditor.anchor, 'canvas');
  assert.equal(topology(source).interactionEditor.nodeId, 'peer');assert.equal(source.node, f.state.nodes.get('source'));
  f.state.editor.matchingTargets.push({ nodeId: 'motion', interactionId: 'i-motion' });assert.equal(f.readSource(), null);
});

test('full ordered navigation cannot silently collapse to FRAME-only or omit disabled/semantic candidates', () => {
  const f = fixture();f.open();const base = f.native.readInteractionCatalog;
  f.native.readInteractionCatalog = readers => ({ ...base(readers), navigationIds: ['fa', 'fb'] });assert.equal(f.readSource(), null);
  f.native.readInteractionCatalog = readers => ({ ...base(readers), navigationIds: ['fb', 'fa', 'section', 'navigation-symbol', 'navigation-component'] });assert.equal(f.readSource(), null);
  f.native.readInteractionCatalog = readers => ({ ...base(readers), animationRevision: '' });assert.equal(f.readSource(), null);
});

test('negative reads cannot become canonical candidates during collection or be mislabeled as absent', () => {
  const f = fixture();f.open();f.state.catalogHook = (readers, count) => {
    if (count === 2) {
      f.state.nodes.set('missing-candidate', node('missing-candidate', 'section', 'TEXT'));
      f.state.versions.set('missing-candidate', '0');
    }
  };
  assert.equal(f.readSource(), null);
  const g = fixture();g.open();const base = g.native.readInteractionCatalog;
  g.native.readInteractionCatalog = readers => ({ ...base(readers), negativeIds: ['motion'] });assert.equal(g.readSource(), null);
});

test('semantic rejected candidate records and matching peers retain exact version/ref fingerprints', () => {
  const f = fixture();f.state.nodes.get('peer').name = 'Semantic miss';f.open();const before = f.readSource();assert.ok(before);
  assert.deepEqual(topology(before).cohorts, [['source', ['source']]]);assert.ok(ids(before).includes('peer'));
  f.state.nodes.get('peer').name = 'Button';const after = f.readSource();assert.ok(after);assert.notEqual(after.topology, before.topology);
  f.state.versions.delete('video');assert.equal(f.readSource(), null);
});

test('reentrant authority, motion, canonical source, immutable baseline and child changes deny a torn catalog receipt', () => {
  for (const change of ['authority', 'motion', 'record', 'initial-pointer', 'children', 'close']) {
    const f = fixture();f.open();f.state.catalogHook = (readers, count) => {
      if (count !== 3) return;
      if (change === 'authority') f.state.authority = 'opening-2';
      if (change === 'motion') f.state.motionKeyframes.motion.x.push({ time: 1, value: 9 });
      if (change === 'record') { f.state.nodes.set('source', clone(f.state.nodes.get('source')));f.state.versions.set('source', 'remote'); }
      if (change === 'initial-pointer') f.state.initial.set('master', clone(f.state.initial.get('master')));
      if (change === 'children') f.state.children.set('variants', ['variant-b', 'variant-a']);
      if (change === 'close') f.state.editor = null;
    };
    assert.equal(f.readSource(), null, change);
  }
});

test('a final port cannot enlarge an already-computed receipt through newly introduced reads', () => {
  const f = fixture();f.open();f.state.catalogHook = (readers, count) => {
    if (count === 3) readers.getNodeById('unread-missing');
  };
  assert.equal(f.readSource(), null);
});
