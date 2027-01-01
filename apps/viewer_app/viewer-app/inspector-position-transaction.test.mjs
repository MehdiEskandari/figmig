import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorPositionTransaction } from './inspector-position-transaction.js';
import { createInspectorPositionCommandExecutor, createInspectorPositionScalarWriter } from './inspector-position-native-commands.js';
import { rotateAffineRecord, flipAffineRecord, flipOrthogonalRecord } from './multi-selection-transform-utils.js';
import { isFigmaNativeLineNode, rotateNativeLineRecord, flipNativeLineRecord } from './native-line-geometry-utils.js';
import { normalizeFigmaConstraint, figmaConstraintStorageValue, positionConstraintUiValue } from './constraint-resize-utils.js';

function transactionHarness() {
  let scope = { scopeKey: 'actor:document', pageId: 'page-a', selectionKey: 'document:a,local:b', available: true, editable: true };
  const records = new Map([['document:a', { id: 'a', x: 10 }], ['local:b', { id: 'b', x: 20 }]]);
  const calls = [], history = [], persisted = [];
  let afterPublish = () => {}, canEdit = true, failure = '', controller;
  const targets = () => [...records].map(([key, record]) => ({ owner: key.split(':')[0], id: record.id, record, version: undefined }));
  controller = createInspectorPositionTransaction({
    getContext: () => scope,
    capture: property => ({ property, targets: targets(), originals: new Map(records), cursor: history.length, value: null }),
    readTarget: (owner, id) => ({ record: records.get(`${owner}:${id}`), version: undefined }),
    canEdit: () => canEdit,
    prepare(captured, metadata) { calls.push(['prepare', metadata.interactionId]);history.push(new Map(captured.originals)); },
    apply(captured, value, metadata) {
      const changes = targets().map(target => ({ ...target, previousRecord: target.record, record: { ...target.record, [captured.property]: value } }));
      assert.equal(metadata.willWrite(changes), true);
      for (const change of changes) records.set(`${change.owner}:${change.id}`, change.record);
      assert.equal(metadata.acknowledge(changes), true);
      calls.push(['publish', metadata.interactionId, metadata.phase, [...records.values()].map(record => record.x)]);
      afterPublish(metadata);
      return true;
    },
    terminal(captured, metadata) {
      calls.push(['terminal', metadata.phase, metadata.rollback]);
      if (metadata.phase === 'commit' && failure) {
        if (failure === 'throw') throw Error('native terminal failed');
        return false;
      }
      if (metadata.phase === 'cancel' && metadata.rollback) {
        const changes = [...captured.originals].map(([key, record]) => ({ owner: key.split(':')[0], id: record.id, previousRecord: records.get(key), record }));
        assert.equal(metadata.willWrite(changes), true);
        records.clear();for (const [key, record] of captured.originals) records.set(key, record);
        assert.equal(metadata.acknowledge(changes), true);
        assert.equal(metadata.isCurrent(), true, 'Rollback acknowledgement must retain ownership through history persistence');
        history.length = captured.cursor;
      }
      if (metadata.rollback) persisted.push(structuredClone([...records]));
      return true;
    },
    report: error => calls.push(['error', error.message]),
  });
  const operation = () => { const original = { ...scope };return { ...original, isCurrent: () => scope.available && original.scopeKey === scope.scopeKey && original.pageId === scope.pageId && original.selectionKey === scope.selectionKey }; };
  return { controller, records, calls, history, persisted, operation, getContext: () => scope, setScope: patch => { scope = { ...scope, ...patch }; },
    onPublish: callback => { afterPublish = callback; }, setEditable: value => { canEdit = value; }, failTerminal: value => { failure = value; } };
}

test('native input and scrub sessions share one history boundary and acknowledge every accepted record before publication', () => {
  for (const kind of ['input', 'scrub']) {
    const h = transactionHarness(), op = h.operation(), token = h.controller.begin('x', kind, op);
    assert.ok(token);assert.equal(h.history.length, 0);
    assert.equal(h.controller.preview(token, 32, op), true);
    assert.equal(h.controller.preview(token, 35, op), true);
    assert.deepEqual([...h.records.values()].map(record => record.x), [35, 35]);
    assert.equal(h.history.length, 1);
    assert.deepEqual(h.calls.filter(call => call[0] === 'publish').map(call => call[2]), ['begin', 'update']);
    assert.equal(h.controller.finish(token, 'commit', op), true);
    assert.equal(h.controller.finish(token, 'commit', op), false);
    assert.equal(h.persisted.length, 1);assert.equal(h.history.length, 1);
  }
});

test('native cancellation restores document/local records and history together before persistence', () => {
  const h = transactionHarness(), original = [...h.records], op = h.operation(), token = h.controller.begin('x', 'scrub', op);
  h.controller.preview(token, 95, op);h.controller.finish(token, 'cancel', op);
  assert.deepEqual([...h.records], original);assert.equal(h.history.length, 0);
  assert.deepEqual(h.persisted, [original]);
  assert.deepEqual(h.calls.at(-1), ['terminal', 'cancel', true]);
});

test('readonly/capability loss rolls back an owned preview while source replacement is release-only', () => {
  for (const retirement of ['readonly', 'capability', 'page', 'actor', 'selection', 'record']) {
    const h = transactionHarness(), op = h.operation(), token = h.controller.begin('x', 'input', op);
    h.controller.preview(token, 80, op);
    if (retirement === 'readonly') h.setScope({ editable: false });
    if (retirement === 'capability') h.setEditable(false);
    if (retirement === 'page') h.setScope({ pageId: 'page-b' });
    if (retirement === 'actor') h.setScope({ scopeKey: 'other:document' });
    if (retirement === 'selection') h.setScope({ selectionKey: 'document:replacement' });
    if (retirement === 'record') h.records.set('document:a', { id: 'a', x: 900, peer: true });
    assert.equal(h.controller.preview(token, 100, op), false);
    const rollback = ['readonly', 'capability'].includes(retirement);
    assert.deepEqual(h.calls.at(-1), ['terminal', 'cancel', rollback]);
    assert.equal(h.records.get('document:a').x, rollback ? 10 : retirement === 'record' ? 900 : 80);
  }
});

test('synchronous publication cancellation waits for acknowledged writes and cannot strand a preview', () => {
  const h = transactionHarness(), op = h.operation(), token = h.controller.begin('x', 'input', op);
  h.onPublish(() => {
    assert.equal(h.controller.begin('y', 'input', op), null);
    assert.equal(h.controller.finish(token, 'cancel', op), true);
  });
  assert.equal(h.controller.preview(token, 90, op), false);
  assert.deepEqual([...h.records.values()].map(record => record.x), [10, 20]);
  assert.equal(h.history.length, 0);assert.equal(h.controller.finish(token, 'commit', op), false);
});

test('failed and throwing terminal commits roll back only still-owned previews', () => {
  for (const failure of ['false', 'throw']) {
    const h = transactionHarness(), op = h.operation(), token = h.controller.begin('x', 'input', op);
    h.controller.preview(token, 80, op);h.failTerminal(failure);
    assert.equal(h.controller.finish(token, 'commit', op), true);
    assert.deepEqual([...h.records.values()].map(record => record.x), [10, 20]);
    assert.equal(h.history.length, 0);
    assert.deepEqual(h.calls.filter(call => call[0] === 'terminal'), [['terminal', 'commit', true], ['terminal', 'cancel', true]]);
  }
});

test('disposed and unchanged sessions create no phantom native history', () => {
  const h = transactionHarness(), op = h.operation(), token = h.controller.begin('x', 'input', op);
  assert.equal(h.controller.preview(token, NaN, op), false);
  assert.equal(h.controller.finish(token, 'cancel', op), true);assert.deepEqual(h.calls, []);
  h.controller.dispose();assert.equal(h.controller.begin('x', 'input', op), null);
});

test('native normalized no-op acceptance preserves the draft and closes without committing phantom history', () => {
  const scope = { scopeKey: 'd', pageId: 'p', selectionKey: 'n', available: true, editable: true }, node = { id: 'n', x: 10 }, calls = [];
  const owner = createInspectorPositionTransaction({
    getContext: () => scope, capture: property => ({ property, value: 10, targets: [{ owner: 'document', id: 'n', record: node }] }),
    readTarget: () => ({ record: node }), canEdit: () => true, prepare: () => calls.push('prepare'), apply: () => true,
    terminal: (captured, metadata) => { calls.push(metadata.phase);return true; },
  });
  const op = { ...scope, isCurrent: () => true }, token = owner.begin('x', 'input', op);
  assert.equal(owner.preview(token, 10, op), true);assert.deepEqual(calls, []);
  assert.equal(owner.preview(token, 10.0001, op), true);
  assert.equal(owner.finish(token, 'commit', op), true);assert.deepEqual(calls, ['prepare', 'cancel']);
});

test('disposal during prepare cannot proceed into a write and releases the prepared native owner once', () => {
  const scope = { scopeKey: 'd', pageId: 'p', selectionKey: 'n', available: true, editable: true }, node = { id: 'n', x: 10 }, calls = [];
  let owner;
  owner = createInspectorPositionTransaction({
    getContext: () => scope, capture: property => ({ property, targets: [{ owner: 'document', id: 'n', record: node }] }),
    readTarget: () => ({ record: node }), canEdit: () => true, prepare: () => owner.dispose(), apply: () => { assert.fail('disposed preparation wrote records'); },
    terminal: (captured, metadata) => { calls.push(metadata.phase);return true; },
  });
  const op = { ...scope, isCurrent: () => true }, token = owner.begin('x', 'input', op);
  assert.equal(owner.preview(token, 50, op), false);assert.deepEqual(calls, ['cancel']);
  assert.equal(owner.begin('x', 'input', op), null);
});

test('a publication-time document replacement releases resources without rolling back into its records', () => {
  const h = transactionHarness(), op = h.operation(), token = h.controller.begin('x', 'input', op);
  h.onPublish(() => { h.setScope({ scopeKey: 'other-document' });h.records.set('document:a', { id: 'a', x: 777 }); });
  assert.equal(h.controller.preview(token, 90, op), false);
  assert.equal(h.records.get('document:a').x, 777);
  assert.deepEqual(h.calls.at(-1), ['terminal', 'cancel', false]);assert.deepEqual(h.persisted, []);
});

const { outputFiles } = await build({ stdin: { contents: "export {createInspectorPositionStore} from './src/features/inspector-position/store';", resolveDir: fileURLToPath(new URL('..', import.meta.url)) }, bundle: true, write: false, format: 'esm', platform: 'node' });
const { createInspectorPositionStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
test('real Position store plus native token ignores an old field blur after selection replacement', () => {
  const h = transactionHarness(), store = createInspectorPositionStore();
  store.getState().connect({
    context: h.getContext, parse: Number, format: (property, value) => String(value),
    read: () => ({ visible: true, fields: [{ property: 'x', value: h.records.get('document:a').x, display: String(h.records.get('document:a').x), editorValue: String(h.records.get('document:a').x), mixed: false, editable: true, scrubbable: true }], kicker: '', note: '', multi: false, more: 'none', constraints: null }),
    begin: h.controller.begin, preview: h.controller.preview, finish: h.controller.finish, execute: () => false,
  });
  assert.equal(store.getState().beginEdit('x'), true);assert.equal(store.getState().setDraft('80'), true);
  h.setScope({ selectionKey: 'document:other-source' });
  const replacement = { id: 'a', x: 460, localTransform: { m02: 20 }, incoming: true };
  h.records.set('document:a', replacement);
  const publications = h.calls.filter(call => call[0] === 'publish').length;
  assert.equal(store.getState().finishEdit(), false, 'Blur must retire the old edit rather than commit against current selection');
  assert.equal(h.records.get('document:a'), replacement);assert.equal(h.records.get('document:a').localTransform.m02, 20);
  assert.equal(h.calls.filter(call => call[0] === 'publish').length, publications);
  assert.deepEqual(h.calls.at(-1), ['terminal', 'cancel', false]);assert.equal(store.getState().edit, null);
});

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8'), functions = new Map();
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
  for (const value of Object.values(node)) { if (Array.isArray(value)) value.forEach(visit);else if (value && typeof value === 'object') visit(value); }
}
visit(parseAst(source));
function native(name, env) { assert.ok(functions.has(name), name);return Function('env', `with(env){return (${functions.get(name)});}`)(env); }
const roundMetric = (value, decimals = 2) => Math.round(Number(value) * 10 ** decimals) / 10 ** decimals;

function nativeBranchTranslationHarness(omitKey = '') {
  const scope = { scopeKey: 'actor:document', pageId: 'page', selectionKey: 'mixed-roots', available: true, editable: true };
  const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
  const nodeById = new Map([
    ['group', { id: 'group', type: 'GROUP', parentId: 'page', x: 20, y: 30, width: 80, height: 60 }],
    ['root', { id: 'root', type: 'FRAME', parentId: 'group', x: 20, y: 30, width: 80, height: 60, localTransform: transform(0, 0) }],
    ['child', { id: 'child', type: 'RECTANGLE', parentId: 'root', x: 25, y: 37, width: 10, height: 12, localTransform: transform(5, 7) }],
  ]);
  const localById = new Map([
    ['local-root', { id: 'local-root', kind: 'frame', x: 200, y: 100, width: 100, height: 100 }],
    ['local-child', { id: 'local-child', kind: 'rectangle', parentId: 'local-root', x: 210, y: 120, width: 10, height: 20 }],
  ]);
  const originals = { document: new Map(nodeById), local: new Map(localById) }, history = [], publications = [];
  const targets = () => [...nodeById].map(([id, record]) => ({ owner: 'document', id, record }))
    .concat([...localById].map(([id, record]) => ({ owner: 'local', id, record })));
  const roots = [{ key: 'document:root', owner: 'document', sourceId: 'root', movable: true },
    { key: 'local:local-root', owner: 'local', sourceId: 'local-root', movable: true }];
  const selection = { rootEntries: roots, entries: roots, primary: roots[0] };
  const childKeys = new Map([['document:root', ['document:child']], ['local:local-root', ['local:local-child']]]);
  const hierarchy = { entry: key => { const [owner, id] = key.split(':');return { owner, id }; }, childKeys: key => childKeys.get(key) || [] };
  const state = {}, calls = { writes: 0, planned: [], fits: [] };
  let lifecycle;
  const currentRecord = (owner, id) => (owner === 'document' ? nodeById : localById).get(id);
  const env = {
    nodeById, state, roundMetric, currentPage: () => ({ id: 'page' }), buildLayerTreeForPage: () => ({ sceneHierarchy: hierarchy }),
    localObjectForId: id => localById.get(id), cloneNodeRecord: structuredClone, cloneLocalObject: structuredClone,
    isFigmaConnectorNode: () => false, normalizedNativeToolGeometryNode: node => node, canvasMathHost: () => null,
    documentRecordsEquivalent: (left, right) => JSON.stringify(left) === JSON.stringify(right),
    // The actual ancestor walker consumes the real overridden branch. This
    // focused fitter port describes the one-child group fixture only.
    resizeNodeToFitChildren: (group, overrides) => {
      calls.fits.push(group.id);const root = overrides.get('root');
      return { ...group, x: root.x, y: root.y, width: root.width, height: root.height };
    },
    pageBounds: () => ({ x: 0, y: 0, width: 400, height: 400 }),
    immediateLocalPresentation: { guardInteraction: () => true },
    beginInspectorMutationPreview: () => { state.inspectorMutationPreview ||= { historyCaptured: false }; },
    beginInspectorMultiSelectionMutationPreview: () => {},
    pushLocalHistorySnapshot: (label, options) => history.push({ label, options }),
    // This is the proposed native silent-write boundary. Current production
    // does not yet forward lifecycle callbacks here; no integration is implied.
    syncInspectorSelectionRecordsFast(documentRecords, localRecords) {
      const changes = [...documentRecords].map(([id, record]) => ({ owner: 'document', id, previousRecord: nodeById.get(id), record }))
        .concat([...localRecords].map(([id, record]) => ({ owner: 'local', id, previousRecord: localById.get(id), record })));
      calls.planned.push(changes.map(change => `${change.owner}:${change.id}`));
      if (!lifecycle.willWrite(changes)) return false;
      for (const change of changes) {
        calls.writes += 1;(change.owner === 'document' ? nodeById : localById).set(change.id, change.record);
      }
      assert.equal(lifecycle.acknowledge(changes), true);
      assert.equal(lifecycle.isCurrent(), true, 'All affected owners must be acknowledged before publication');
      publications.push(targets());return true;
    },
  };
  for (const name of ['transformWithTranslatedOrigin', 'translateWorldRect', 'moveNodeRecord', 'moveLocalObject', 'groupAncestorFitEntriesForDraft', 'commitInspectorSelectionTranslations']) env[name] = native(name, env);
  const owner = createInspectorPositionTransaction({
    getContext: () => scope,
    capture: property => ({ property, cursor: history.length, targets: targets().filter(target => `${target.owner}:${target.id}` !== omitKey) }),
    readTarget: (kind, id) => ({ record: currentRecord(kind, id) }), canEdit: () => true, prepare: () => {},
    apply(captured, value, metadata) {
      lifecycle = metadata;
      return env.commitInspectorSelectionTranslations(selection, new Map(roots.map(root => [root.key, { dx: value, dy: 2 }])), metadata);
    },
    terminal(captured, metadata) {
      if (metadata.phase === 'cancel' && metadata.rollback) {
        const changes = captured.targets.filter(target => target.record !== currentRecord(target.owner, target.id))
          .map(target => ({ ...target, previousRecord: currentRecord(target.owner, target.id) }));
        if (changes.length) {
          assert.equal(metadata.willWrite(changes), true);
          for (const change of changes) (change.owner === 'document' ? nodeById : localById).set(change.id, change.record);
          assert.equal(metadata.acknowledge(changes), true);
        }
        history.length = captured.cursor;
      }
      return true;
    },
  });
  return { owner, operation: { ...scope, isCurrent: () => true }, nodeById, localById, originals, calls, history, publications };
}

test('actual native mixed branch translation plans and acknowledges descendants plus fitted group ancestors as one batch', () => {
  const h = nativeBranchTranslationHarness(), token = h.owner.begin('x', 'input', h.operation);
  assert.equal(h.owner.preview(token, 12, h.operation), true);
  assert.deepEqual(h.calls.planned[0], ['document:root', 'document:child', 'document:group', 'local:local-root', 'local:local-child']);
  assert.deepEqual(h.calls.fits, ['group']);assert.equal(h.calls.writes, 5);assert.equal(h.publications.length, 1);
  assert.equal(h.nodeById.get('root').x, 32);assert.equal(h.nodeById.get('root').localTransform.m02, 12);
  assert.equal(h.nodeById.get('child').x, 37);assert.equal(h.nodeById.get('child').localTransform.m02, 5, 'Descendant local transform stays relative to its translated parent');
  assert.equal(h.nodeById.get('group').x, 32);assert.equal(h.localById.get('local-child').x, 222);
  assert.equal(h.history.length, 1);assert.equal(h.history[0].options.historyDomain, 'inspector-position');
  assert.equal(h.owner.finish(token, 'cancel', h.operation), true);
  assert.deepEqual(h.nodeById, h.originals.document);assert.deepEqual(h.localById, h.originals.local);assert.equal(h.history.length, 0);
});

test('incomplete native footprint rejects the entire mixed branch batch before any geometry write', () => {
  for (const missing of ['document:child', 'document:group', 'local:local-root', 'local:local-child']) {
    const h = nativeBranchTranslationHarness(missing), token = h.owner.begin('x', 'scrub', h.operation);
    assert.ok(token);assert.equal(h.owner.preview(token, 12, h.operation), false, missing);
    assert.equal(h.calls.planned[0].length, 5);assert.equal(h.calls.writes, 0, missing);
    assert.deepEqual(h.publications, []);assert.deepEqual(h.nodeById, h.originals.document);assert.deepEqual(h.localById, h.originals.local);
    assert.equal(h.history.length, 0, 'Rejected preflight also releases the captured native history cursor');
  }
});

function scalarHarness({ multi = false, line = false } = {}) {
  const nodeById = new Map([
    ['parent', { id: 'parent', type: 'FRAME', x: 100, y: 200, width: 400, height: 400 }],
    ['group', { id: 'group', type: 'GROUP', parentId: 'parent', x: 110, y: 210 }],
    ['a', { id: 'a', type: line ? 'LINE' : 'RECTANGLE', parentId: 'group', pageId: 'page-a', x: 120, y: 230, width: 30, height: line ? 0 : 40, rotation: 0 }],
    ['b', { id: 'b', type: 'RECTANGLE', parentId: 'parent', pageId: 'page-a', x: 160, y: 260, width: 20, height: 20, rotation: 0 }],
  ]), calls = [];
  const env = { nodeById, roundMetric, isFigmaNativeLineNode, rotateNativeLineRecord, rotateAffineRecord, flipNativeLineRecord, flipAffineRecord, flipOrthogonalRecord,
    CONST: { DOCUMENT_RESIZE_MIN_SIZE: .01 }, normalizedNativeToolGeometryNode: node => node, nativeLineMetricsFromBox: () => ({}),
    resolveAutoLayoutChildContext: () => ({ isAutoLayoutChild: false }), designInspectorDisplayRectForPosition: node => node };
  for (const name of ['normalizeRotationDegrees', 'designInspectorRotationValue', 'rotatedNodeRecord', 'flippedNode', 'designInspectorPositionParent', 'designInspectorPositionValues']) env[name] = native(name, env);
  const selection = () => {
    const entries = (multi ? ['a', 'b'] : ['a']).map(id => ({ key: `document:${id}`, owner: 'document', sourceId: id, record: nodeById.get(id), inspectorNode: nodeById.get(id), movable: true, locked: false }));
    return { entries, rootEntries: entries, isMulti: multi };
  };
  const mutate = (mutator, target, options) => { assert.equal(target, null);calls.push(options);for (const entry of selection().entries) nodeById.set(entry.sourceId, mutator(entry.record));return nodeById.get('a'); };
  const write = createInspectorPositionScalarWriter({
    readSelection: () => ({ node: nodeById.get('a'), selection: selection(), relative: true }),
    positionValues: env.designInspectorPositionValues, positionParent: env.designInspectorPositionParent,
    roundMetric, normalizeRotation: env.normalizeRotationDegrees, isNativeLine: isFigmaNativeLineNode,
    commitBranchPosition: (property, value, target, options) => { assert.equal(target, null);calls.push(options);nodeById.set('a', { ...nodeById.get('a'), [property]: value });return true; },
    commitTranslations: (current, translations, options) => { calls.push(options);for (const entry of current.rootEntries) { const delta = translations.get(entry.key);nodeById.set(entry.sourceId, { ...entry.record, x: entry.record.x + delta.dx, y: entry.record.y + delta.dy }); }return true; },
    updateSingle: mutate, commitSelection: mutate, beginRotationSelectionPreview: () => calls.push('begin-rotation'),
    rotateRecord: env.rotatedNodeRecord, formatMetric: String, formatDegrees: value => `${value}°`,
  });
  return { write, nodeById, calls, env, lifecycle: { interactionId: 'native-position', isCurrent: () => true, phase: 'begin', willWrite() {}, acknowledge() {} } };
}

test('typed single X/Y uses actual native parent/group coordinate readers without fabricated fields', () => {
  const h = scalarHarness();
  assert.equal(h.write({ property: 'x' }, 7.5, h.lifecycle), true);
  assert.equal(h.nodeById.get('a').x, 107.5);
  assert.equal(h.write({ property: 'y' }, 9.25, h.lifecycle), true);
  assert.equal(h.nodeById.get('a').y, 209.25);
  assert.equal(h.calls[0].interactionId, 'native-position');assert.equal(h.calls[0].interactive, true);
  assert.equal(h.calls[0].acknowledge, h.lifecycle.acknowledge);
});

test('multi scalar previews re-read native geometry each sample and assign the same parent-relative scalar', () => {
  const h = scalarHarness({ multi: true });
  h.write({ property: 'x' }, 10, h.lifecycle);h.write({ property: 'x' }, 12, h.lifecycle);
  assert.deepEqual(['a', 'b'].map(id => h.nodeById.get(id).x), [112, 112]);
  assert.equal(h.calls.length, 2);assert.equal(h.calls[0].historyLabel, 'inspector multi-position');
});

test('typed rotation consumes actual native normalizer/affine/line owners and round-trips displayed angle', () => {
  for (const options of [{}, { line: true }, { multi: true }]) {
    const h = scalarHarness(options);
    assert.equal(h.write({ property: 'rotation' }, -35, h.lifecycle), true);
    assert.equal(h.env.designInspectorRotationValue(h.nodeById.get('a')), -35);
    if (options.multi) {
      assert.equal(h.env.designInspectorRotationValue(h.nodeById.get('b')), -35);
      assert.equal(h.calls[0], 'begin-rotation');assert.equal(h.calls[1].persist, false);
    }
  }
});

test('all literal Position commands route to the existing native choice/history vocabulary and recheck capabilities', () => {
  const scope = { scopeKey: 'a:d', pageId: 'p', selectionKey: 'n', available: true, editable: true };
  const view = { visible: true, alignmentEnabled: true, rotateEnabled: true, flipEnabled: true, constraints: {}, autoLayoutChild: true, more: 'selection' }, calls = [];
  const execute = createInspectorPositionCommandExecutor({ getContext: () => scope, read: () => view, setNodeChoice: (...args) => calls.push(args), history: direction => { calls.push(['history', direction]);return true; } });
  const op = { ...scope, isCurrent: () => true };
  for (const alignment of ['left', 'center-x', 'right', 'top', 'center-y', 'bottom']) assert.equal(execute({ kind: 'align', alignment }, op), true);
  for (const axis of ['horizontal', 'vertical']) assert.equal(execute({ kind: 'flip', axis }, op), true);
  assert.equal(execute({ kind: 'rotate' }, op), true);
  assert.equal(execute({ kind: 'constraint', axis: 'horizontal', value: 'LEFT_RIGHT' }, op), true);
  assert.equal(execute({ kind: 'layout-positioning', value: 'ABSOLUTE' }, op), true);
  assert.equal(execute({ kind: 'more', action: 'distribute-vertical-spacing' }, op), true);
  assert.equal(execute({ kind: 'history', direction: 'undo' }, op), true);
  assert.deepEqual(calls, [
    ['align-node', 'horizontal', 'Align Left'], ['align-node', 'horizontal', 'Align H Center'], ['align-node', 'horizontal', 'Align Right'],
    ['align-node', 'vertical', 'Align Top'], ['align-node', 'vertical', 'Align V Center'], ['align-node', 'vertical', 'Align Bottom'],
    ['flip-node', 'horizontal', ''], ['flip-node', 'vertical', ''], ['rotate-node', '', '90'],
    ['set-constraint', 'horizontal', 'LEFT_RIGHT'], ['set-layout-positioning', '', 'ABSOLUTE'],
    ['position-more-action', '', 'distribute-vertical-spacing'], ['history', 'undo'],
  ]);
  view.more = 'variant';view.rotateEnabled = false;
  assert.equal(execute({ kind: 'more', action: 'tidy-up' }, op), false);
  assert.equal(execute({ kind: 'rotate' }, op), false);
  assert.equal(execute({ kind: 'constraint', axis: 'horizontal', value: 'BOTTOM' }, op), false);
  scope.editable = false;assert.equal(execute({ kind: 'align', alignment: 'left' }, op), false);
  assert.equal(calls.length, 13);
});

test('native command read reentry cannot dispatch Undo after permission or selection changed', () => {
  for (const replacement of [{ editable: false }, { selectionKey: 'other' }]) {
    let scope = { scopeKey: 'd', pageId: 'p', selectionKey: 'n', available: true, editable: true };
    const op = { ...scope, isCurrent: () => true };
    const execute = createInspectorPositionCommandExecutor({ getContext: () => scope,
      read: () => { scope = { ...scope, ...replacement };return { visible: true }; },
      setNodeChoice: () => assert.fail('stale command'), history: () => assert.fail('stale history'),
    });
    assert.equal(execute({ kind: 'history', direction: 'undo' }, op), false);
  }
});

test('constraint routing executes actual native storage/history/persistence owner with UI-to-storage normalization', () => {
  let node = { id: 'n', type: 'RECTANGLE', constraints: { horizontal: 'MIN', vertical: 'MIN' } };
  const calls = [], history = [];
  const env = { normalizeFigmaConstraint, figmaConstraintStorageValue, positionConstraintUiValue, selectedNode: () => node, documentNodeSelectableForMove: () => true,
    nextImmediatePointerInteractionId: () => 'constraint-native', publishImmediateDocumentPresentation: value => calls.push(value.phase),
    captureLocalHistoryCursor: () => history.length, pushDocumentNodeChangesHistorySnapshot: (label, changes) => history.push({ label, changes }),
    syncNodeBranchRecordsFast: entries => { node = entries[0].node;return true; }, persistLocalScene: () => calls.push('persist'), nodeById: { get: () => node }, state: {} };
  env.normalizeConstraintChoice = native('normalizeConstraintChoice', env);
  env.setSelectedNodeConstraint = native('setSelectedNodeConstraint', env);
  const scope = { scopeKey: 'd', pageId: 'p', selectionKey: 'n', available: true, editable: true }, op = { ...scope, isCurrent: () => true };
  const execute = createInspectorPositionCommandExecutor({ getContext: () => scope, read: () => ({ visible: true, constraints: {} }), setNodeChoice: (action, axis, value) => { assert.equal(action, 'set-constraint');env.setSelectedNodeConstraint(axis, value); }, history: () => false });
  assert.equal(execute({ kind: 'constraint', axis: 'horizontal', value: 'LEFT_RIGHT' }, op), true);
  assert.equal(node.constraints.horizontal, 'STRETCH');assert.equal(node.horizontalConstraint, 'STRETCH');
  assert.equal(history.length, 1);assert.equal(history[0].label, 'set constraint');assert.deepEqual(calls, ['start', 'persist']);
  assert.equal(execute({ kind: 'constraint', axis: 'horizontal', value: 'LEFT_RIGHT' }, op), true);
  assert.equal(history.length, 1);assert.deepEqual(calls.slice(-2), ['start', 'cancel']);
});
