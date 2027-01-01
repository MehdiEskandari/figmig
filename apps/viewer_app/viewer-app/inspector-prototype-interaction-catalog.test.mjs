import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInspectorPrototypeInteractionCatalog } from './inspector-prototype-interaction-catalog.js';
import { createInspectorPrototypeNativeSource } from './inspector-prototype-native-source.js';
import { createNodeTypeUtils } from './node-type-utils.js';
import { prototypeScrollDestinationNodes, } from './prototype-scroll-destinations.js';
import { prototypePresentationFrameForNode, prototypeTopVisibleVideoPaint } from './prototype-playback-utils.js';
import { prototypeVariantPropertyParts } from './prototype-interaction-labels.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nativeFunctions = ['prototypePlaybackParentNode', 'prototypeTopLevelFrameId',
  'prototypeNavigateDestinationOptions', 'prototypeChangeDestinationContext', 'prototypeChangeDestinationOptions',
  'prototypeScrollDestinationOptions', 'prototypePlaybackFrameForNode', 'prototypeVideoTargetOptions',
  'prototypeAnimationTargetOptions'];
const declarations = nativeFunctions.map(name => viewerFunctionSource(source, name)).join('\n');
const row = (id, parentId, type, name = id, extra = {}) => ({ id, parentId, type, name, pageId: 'page',
  prototypeInteractions: [], ...extra });
const video = [{ type: 'VIDEO', visible: true, videoHash: 'fixture' }];

function fixture() {
  const page = { id: 'page', type: 'PAGE', topLevelIds: ['frame-a', 'section', 'symbol-root',
    'component-root', 'variants', 'text-root', 'missing-top'] };
  const records = [
    row('frame-a', 'page', 'FRAME', 'Frame A', { scrollDirection: 'VERTICAL' }),
    row('source', 'frame-a', 'INSTANCE', 'Z source', { symbolId: 'variant-a', fills: video }),
    row('scroller', 'frame-a', 'FRAME', 'Nested scroll', { scrollDirection: 'HORIZONTAL' }),
    row('child-z', 'frame-a', 'RECTANGLE', 'Child Z'),
    row('scroll-b', 'scroller', 'TEXT', 'Scroll B'), row('scroll-a', 'scroller', 'TEXT', 'Scroll A'),
    row('section', 'page', 'SECTION'), row('outside-video', 'section', 'RECTANGLE', 'A outside', { fills: video }),
    row('symbol-root', 'page', 'SYMBOL'), row('component-root', 'page', 'COMPONENT'),
    row('variants', 'page', 'FRAME', 'Variants', { kind: 'COMPONENT_SET' }),
    row('variant-b', 'variants', 'SYMBOL', 'State = B'), row('variant-a', 'variants', 'SYMBOL', 'State = A'),
    row('non-symbol', 'variants', 'RECTANGLE', 'Semantic variant miss'),
    row('text-root', 'page', 'TEXT'), row('same-video', 'frame-a', 'RECTANGLE', 'B same', { fills: video }),
    row('hidden-video', 'frame-a', 'RECTANGLE', 'Invisible fill', { fills: [{ ...video[0], visible: false }] }),
    row('motion-b', 'section', 'FRAME', 'B motion'), row('motion-a', 'section', 'GROUP', 'A motion'),
    row('inactive-motion', 'section', 'GROUP', 'C retained'),
    row('foreign', 'foreign-page', 'RECTANGLE', 'Foreign video', { pageId: 'foreign-page', fills: video }),
    row('fallback', 'missing-parent', 'RECTANGLE', 'Fallback reference', { originInstanceId: 'source' }),
  ];
  records.find(record => record.id === 'source').prototypeInteractions = [{ id: 'interaction', actions: [
    { animationTimelineDefId: 'inactive-motion', conditionalBlocks: [{ actions: [
      { destinationId: 'outside-video' }, { targetNodeId: 'missing-action-target' },
    ] }] },
  ] }];
  records.find(record => record.id === 'variant-a').prototypeInteractions = [{ id: 'inherited', actions: [
    { destinationId: 'fallback', animationTimelineDefId: 'motion-a', conditionalBlocks: [{ actions: [
      { destinationId: 'missing-inherited-destination' },
    ] }] },
  ] }];
  const state = { page, nodes: new Map(records.map(record => [record.id, record])), records,
    children: new Map([['page', [...page.topLevelIds]], ['frame-a', ['source', 'scroller', 'child-z', 'same-video', 'hidden-video']],
      ['scroller', ['scroll-b', 'scroll-a']], ['section', ['outside-video', 'motion-b', 'motion-a', 'inactive-motion']],
      ['variants', ['variant-b', 'non-symbol', 'variant-a', 'missing-variant']]]),
    initial: new Map(), authorityKey: 'native-opening-1',
    motion: { 'motion-b': { x: [{ time: 0, value: 1 }] }, 'motion-a': { x: [{ time: 0, value: 2 }] },
      'inactive-motion': { x: [] }, 'missing-motion': { x: [{ time: 0, value: 9 }] } },
    // This set models the main-owned opening receipt. The catalog reader does
    // not retain or mutate it; real main integration must supply this scope.
    openingAnimationIds: Object.freeze(['inactive-motion']),
    openingReferenceIds: Object.freeze(['inactive-motion', 'outside-video', 'missing-action-target',
      'fallback', 'motion-a', 'missing-inherited-destination']),
    reads: new Set(), initialReads: new Set(), childReads: new Map() };
  state.nodes.set(page.id, { id: page.id, type: 'CANVAS', pageId: page.id });
  state.initial.set('variant-a', structuredClone(state.nodes.get('variant-a')));
  const editor = { nodeId: 'source', interactionId: 'interaction', actionIndex: 0 };
  const get = id => { state.reads.add(id);return state.nodes.get(id) || null; };
  const children = id => { const entries = state.children.get(id) || [];state.childReads.set(id, [...entries]);return [...entries]; };
  const initial = id => { state.initialReads.add(id);return state.initial.get(id) || null; };
  const selection = () => {
    const sourceNode = state.nodes.get('source');
    const entry = { owner: 'document', sourceId: sourceNode.id, treeId: sourceNode.id,
      record: sourceNode, inspectorNode: sourceNode, layerVirtual: false };
    return { entries: [entry], primary: entry, isMulti: false };
  };
  function actualNative(readNode = get, readChildren = children) {
    const nodeById = { get: readNode, has: id => !!readNode(id) };
    const nodeTypes = createNodeTypeUtils({ nodeById, childrenById: { get: readChildren }, state: {}, hasVectorData: () => false });
    const ports = { nodeById, childrenById: { get: readChildren }, pageById: new Map([[page.id, page]]), nodes: records,
      currentPage: () => page, state: { pageId: page.id, motionKeyframes: state.motion },
      prototypeScrollDestinationNodes, prototypePresentationFrameForNode, prototypeVariantPropertyParts,
      prototypeVideoPaint: record => prototypeTopVisibleVideoPaint(record?.fills),
      normalizedPrototypeScrollDirection: record => ['HORIZONTAL', 'VERTICAL', 'BOTH'].includes(record?.scrollDirection) ? record.scrollDirection : 'NONE',
      nodeEffectivelyVisible: record => record?.visible !== false,
      ...nodeTypes };
    return Function(...Object.keys(ports), `"use strict"; ${declarations}; return { ${nativeFunctions.join(',')} };`)(...Object.values(ports));
  }
  const native = {
    getAuthorityKey: () => state.authorityKey,
    getNodeIds: () => state.records.map(record => record.id),
    getOpeningReferenceIds: () => state.openingReferenceIds,
    normalizedPrototypeScrollDirection: record => ['HORIZONTAL', 'VERTICAL', 'BOTH'].includes(record?.scrollDirection) ? record.scrollDirection : 'NONE',
    readAnimationCatalog({ getNodeById, sourceNode }) {
      const motionKeys = Object.keys(state.motion);
      const labels = motionKeys.map(id => [id, getNodeById(id)?.name || '']);
      const options = actualNative(getNodeById).prototypeAnimationTargetOptions(sourceNode);
      return { animationRevision: JSON.stringify({ keyframes: state.motion, labels }),
        candidateIds: [...new Set([...options.map(option => option.value), ...state.openingAnimationIds])] };
    },
  };
  const { readInteractionCatalog } = createInspectorPrototypeInteractionCatalog(native);
  const readers = () => ({ editor, page, sourceNode: state.nodes.get('source'), selection: selection(),
    getNodeById: get, getChildrenById: children, getInitialNodeById: initial });
  const read = () => readInteractionCatalog(readers());
  return { state, native, editor, actualNative, read, readers, readInteractionCatalog, selection };
}

test('native catalogs preserve top-level, variant and BFS scroll order, with full ordered page-video scope', () => {
  const f = fixture(), catalog = f.read(), actual = f.actualNative();assert.ok(catalog);
  const sourceNode = f.state.nodes.get('source');
  assert.deepEqual(catalog.navigationIds, actual.prototypeNavigateDestinationOptions(sourceNode).map(option => option.value));
  assert.deepEqual(catalog.navigationIds, ['frame-a', 'section', 'symbol-root', 'component-root', 'variants']);
  assert.deepEqual(catalog.variantIds, actual.prototypeChangeDestinationOptions(sourceNode).map(option => option.value));
  assert.deepEqual(catalog.variantIds, ['variant-b', 'variant-a']);
  assert.deepEqual(catalog.scrollIds, actual.prototypeScrollDestinationOptions(sourceNode).map(option => option.value));
  assert.deepEqual(catalog.videoIds, ['source', 'outside-video', 'same-video']);
  const enabledFrameVideos = actual.prototypeVideoTargetOptions(sourceNode).map(option => option.value);
  assert.deepEqual(catalog.videoIds.filter(id => enabledFrameVideos.includes(id)), enabledFrameVideos,
    'full fixed scope preserves native source-frame option order');
  assert.deepEqual(actual.prototypeVideoTargetOptions(sourceNode, 'outside-video').map(option => option.value), catalog.videoIds);
  assert.deepEqual(catalog.animationIds, ['motion-a', 'motion-b', 'inactive-motion']);
});

test('semantic misses, canonical ancestry, inherited masters, immutable baselines and negative targets are traced', () => {
  const f = fixture(), before = JSON.stringify(f.state.records), catalog = f.read();assert.ok(catalog);
  for (const id of ['source', 'frame-a', 'variants', 'variant-a', 'variant-b', 'non-symbol',
    'text-root', 'foreign', 'fallback', 'outside-video', 'inactive-motion', 'motion-a']) assert.ok(f.state.reads.has(id), id);
  assert.ok(f.state.initialReads.has('variant-a'));
  assert.ok(f.state.initialReads.has('source'), 'origin-instance baseline is tracked');
  assert.deepEqual(f.state.childReads.get('variants'), ['variant-b', 'non-symbol', 'variant-a', 'missing-variant']);
  for (const id of ['missing-top', 'missing-variant', 'missing-parent', 'missing-action-target',
    'missing-inherited-destination', 'missing-motion', 'foreign-page']) assert.ok(catalog.negativeIds.includes(id), id);
  assert.equal(JSON.stringify(f.state.records), before);
});

test('matching editor and document selection owners contribute their actual inherited and raw read dependencies', () => {
  const f = fixture();
  const matching = row('matching', 'frame-a', 'INSTANCE', 'Matching source', { symbolId: 'variant-a',
    prototypeInteractions: [{ id: 'matching-interaction', actions: [{ targetNodeId: 'missing-matching-target' }] }] });
  const selected = row('selected-peer', 'frame-a', 'RECTANGLE', 'Selected peer', {
    prototypeInteractions: [{ id: 'selected-interaction', actions: [{ destinationId: 'missing-selected-target' }] }] });
  for (const record of [matching, selected]) { f.state.records.push(record);f.state.nodes.set(record.id, record); }
  f.editor.matchingTargets = [{ nodeId: 'source', interactionId: 'interaction' },
    { nodeId: 'matching', interactionId: 'matching-interaction' }];
  const selection = f.selection(), entry = { owner: 'document', sourceId: selected.id, treeId: selected.id,
    record: selected, inspectorNode: selected, layerVirtual: false };
  selection.entries.push(entry);selection.isMulti = true;
  const catalog = f.readInteractionCatalog({ ...f.readers(), selection });assert.ok(catalog);
  assert.ok(catalog.negativeIds.includes('missing-matching-target'));
  assert.ok(catalog.negativeIds.includes('missing-selected-target'));
  assert.ok(f.state.initialReads.has('variant-a'));
  assert.equal(catalog.authorityKey, f.state.authorityKey);
  assert.equal(matching.prototypeInteractions[0].actions[0].targetNodeId, 'missing-matching-target');
  assert.equal(selected.prototypeInteractions[0].actions[0].destinationId, 'missing-selected-target');
});

test('output is frozen scalar metadata and active index/menu/drafts cannot change native opening authority', () => {
  const f = fixture(), before = f.read();assert.ok(before);
  for (const value of Object.values(before)) {
    if (Array.isArray(value)) { assert.equal(Object.isFrozen(value), true);assert.ok(value.every(id => typeof id === 'string')); }
    else assert.equal(typeof value, 'string');
  }
  assert.equal(Object.isFrozen(before), true);
  f.editor.actionIndex = 12;f.editor.menuKind = 'easing';f.editor.playheadDraft = { value: 'private-draft' };
  assert.deepEqual(f.read(), before);
  f.state.nodes.get('source').prototypeInteractions[0].actions[0].conditionalBlocks[0].actions.reverse();
  assert.deepEqual(f.read(), before, 'equivalent action reorder cannot reorder negative read metadata');
  assert.deepEqual(before.negativeIds, [...before.negativeIds].sort());
  f.state.authorityKey = 'native-opening-2';assert.notEqual(f.read().authorityKey, before.authorityKey);
});

test('an absent CANVAS companion does not convert the already-captured Page into a negative document read', () => {
  const f = fixture(), before = f.read();assert.ok(before);
  f.state.nodes.delete(f.state.page.id);
  const after = f.read();assert.ok(after);
  assert.deepEqual(after, before);
  assert.equal(after.negativeIds.includes(f.state.page.id), false);
});

test('full motion values, inactive candidates and labels feed the native-owned revision through traced reads', () => {
  const f = fixture(), before = f.read();assert.ok(before);
  f.state.motion['inactive-motion'].x = [{ time: 1, value: 42 }];
  const added = f.read();assert.notEqual(added.animationRevision, before.animationRevision);
  f.state.nodes.get('motion-a').name = 'Renamed A';
  assert.notEqual(f.read().animationRevision, added.animationRevision);
  f.state.nodes.set('missing-motion', row('missing-motion', 'section', 'GROUP', 'Newly available motion'));
  const appeared = f.read();assert.ok(appeared.animationIds.includes('missing-motion'));
  assert.equal(appeared.negativeIds.includes('missing-motion'), false);
});

test('main-owned inactive animation scope and complete page-video scope survive own reference removal', () => {
  const f = fixture(), before = f.read();assert.ok(before);
  f.state.nodes.get('source').prototypeInteractions = [];
  const after = f.read();
  assert.deepEqual(after.videoIds, before.videoIds);
  assert.deepEqual(after.animationIds, before.animationIds);
  assert.deepEqual(after.negativeIds, before.negativeIds);
  assert.deepEqual(after, before, 'main-owned positive and negative opening references keep exact scalar scope');
  assert.ok(after.animationIds.includes('inactive-motion'));
  assert.ok(after.videoIds.includes('outside-video'));
  assert.deepEqual(f.state.openingAnimationIds, ['inactive-motion'], 'collector does not mutate opening metadata');
  assert.deepEqual(f.state.openingReferenceIds, ['inactive-motion', 'outside-video', 'missing-action-target',
    'fallback', 'motion-a', 'missing-inherited-destination']);
});

test('reader rejects invalid metadata, duplicate catalogs, synthetic source and reentrant opening authority', () => {
  const f = fixture();
  assert.throws(() => createInspectorPrototypeInteractionCatalog({ ...f.native, getNodeIds: null }), /getNodeIds/);
  assert.throws(() => createInspectorPrototypeInteractionCatalog({ ...f.native, getOpeningReferenceIds: [] }), /getOpeningReferenceIds/);
  assert.equal(f.readInteractionCatalog({ ...f.readers(), sourceNode: { ...f.state.nodes.get('source') } }), null);
  f.native.getNodeIds = () => ['source', 'source'];assert.throws(() => f.read(), /node IDs/);
  const g = fixture();g.native.readAnimationCatalog = () => ({ animationRevision: '', candidateIds: [] });assert.equal(g.read(), null);
  const h = fixture();let calls = 0;h.native.getAuthorityKey = () => ++calls === 1 ? 'opening-1' : 'opening-2';assert.equal(h.read(), null);
  const i = fixture();i.native.getOpeningReferenceIds = () => ['source', 'source'];assert.throws(() => i.read(), /opening reference IDs/);
  const j = fixture();j.state.nodes.get('frame-a').parentId = 'source';assert.equal(j.read(), null, 'malformed native ancestry cannot loop');
});

test('actual Prototype source can consume the reader and fences canonical/negative/motion dependencies', () => {
  const f = fixture();
  const nativeSource = {
    currentPage: () => f.state.page, selectedInspectorSelectionModel: f.selection,
    getNodeById: id => f.state.nodes.get(id), getChildrenById: id => f.state.children.get(id) || [],
    getPageNodeIds: () => f.state.records.filter(record => record.pageId === 'page').map(record => record.id),
    readInspectorPositionTarget: (owner, id) => ({ record: f.state.nodes.get(id), version: `fixture:${id}:0` }),
    paintAuxiliaryRecordVersion: () => 'fixture:page:0', getInitialNodeById: id => f.state.initial.get(id),
    getInteractionEditor: () => f.editor, getScopeKey: () => 'actor/bootstrap',
    readInteractionCatalog: f.readInteractionCatalog,
  };
  const read = createInspectorPrototypeNativeSource(nativeSource);
  const before = read();assert.ok(before);
  assert.deepEqual(before.interactionCatalog.navigationIds, ['frame-a', 'section', 'symbol-root', 'component-root', 'variants']);
  assert.ok(before.records.some(receipt => receipt.id === 'outside-video'));
  assert.ok(before.records.some(receipt => receipt.id === 'foreign'), 'actual native video semantic miss retains record receipt');
  f.state.nodes.get('source').prototypeInteractions = [];
  const after = read();assert.ok(after);assert.equal(after.topology, before.topology);
  f.state.motion['motion-b'].x.push({ time: 2, value: 7 });
  const motion = read();assert.ok(motion);assert.notEqual(motion.topology, after.topology);
  const priorCatalog = nativeSource.readInteractionCatalog;
  let calls = 0;
  nativeSource.readInteractionCatalog = readers => {
    const result = priorCatalog(readers);
    if (++calls === 2) f.state.nodes.set('missing-action-target', row('missing-action-target', 'frame-a', 'RECTANGLE'));
    return result;
  };
  assert.equal(read(), null, 'negative read cannot appear while the actual receipt is being collected');
});
