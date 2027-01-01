import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { cloneNodeRecord, clonePageRecord } from '../core/document-records.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { selectionColorDirectUsages, applySelectionColorPaintMutation } from './selection-color-edit-utils.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const solid = color => ({ type: 'SOLID', color, opacity: 1 });
const sourceKey = value => JSON.stringify([value.owner, value.id]);
const slotKey = value => JSON.stringify([value.owner, value.id, value.collection, value.index]);
// The production boundary deliberately catches native port exceptions. Do not
// let an assertion inside a rejected test port look like an expected rejection.
const callbackAssertionFailures = [];
test.afterEach(() => assert.deepEqual(callbackAssertionFailures.splice(0), []));

function harness() {
  const page = { id: 'page', type: 'PAGE', backgroundColor: 'rgba(10,20,30,0.5)', backgroundVisible: true };
  const docs = new Map(['same', 'second', 'outside'].map(id => [id, { id, pageId: page.id, type: 'RECTANGLE',
    fills: [solid('#ffffff'), solid('#112233')], strokes: [solid('#445566')],
    effects: [{ type: 'DROP_SHADOW', color: 'rgba(0,0,0,0.2)' }], layoutGrids: [{ pattern: 'GRID', color: 'rgba(255,0,0,0.1)' }],
    custom: { retain: [id] } }]));
  const state = { pageId: page.id, selectedId: 'same', activeLocalObjectId: null, selectedLayerTreeIds: ['same'],
    localObjects: [], drawToolPaints: { pen: solid('#112233') }, designPencilStrokePaints: [solid('#123456')],
    styleVariableCreateDialog: { id: 'draft', tab: 'style', stylePaints: [solid('#778899')] } };
  const records = createLocalObjectRecordUtils({ state, pageById: new Map([[page.id, page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: value => value || page.id, worldRectForItem: value => value,
    currentPageBackgroundColor: () => '#fff', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  state.localObjects = [records.normalizeLocalObjectRecord({ id: 'same', pageId: page.id, kind: 'rectangle',
    x: 10, y: 20, width: 40, height: 50, fills: [solid('#ffffff'), solid('#112233')], strokes: [solid('#445566')] })];
  const versions = new Map(), extra = new Map([['page', page], ['style', { id: 'style', name: 'Shared Fill', fills: [solid('#ffffff')] }]]);
  const env = { state, nodeById: docs, inspectorPositionRecordVersions: versions, utils,
    contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0,
    localObjectForId: id => state.localObjects.find(record => record.id === id),
    paintColorVariableId, selectionColorDirectUsages, nodeEffectivelyLocked: record => record.locked === true,
    localObjectEffectivelyLocked: record => record.locked === true,
    inspectorNodeForDocumentNode: record => record, inspectorNodeForLocalObject: records.inspectorNodeForLocalObject,
    sceneNodeKey: (owner, id) => `${owner}:${id}`, layerTreeLocalId: id => `local:${id}`,
    getSelectionColorsSectionRenderer: () => ({ selectionColorPaintSignature: paint => JSON.stringify(paint) }),
    selectionColorStyleForEntry: () => null, styleRefMatchesNode: () => false,
    selectedInspectorSelectionModel: () => selection(), viewerSessionAllowsMutation: () => context.editable,
  };
  for (const name of ['contextMenuIdentity', 'readInspectorPositionTarget', 'cloneLocalObject',
    'selectionColorSelectionKey', 'selectionColorScopeForEntry', 'selectionColorScopeIsCurrent', 'styleVariableCreateScope']) env[name] = native(name, env);
  function selection() {
    const entries = selected.map(([owner, id]) => {
      const record = readSource(owner, id).record;
      return { owner, sourceId: id, key: `${owner}:${id}`, pageId: record.pageId, record,
        inspectorNode: owner === 'local' ? records.inspectorNodeForLocalObject(record) : record, locked: record.locked === true };
    });
    return { entries, rootEntries: entries, primary: entries[0], isMulti: entries.length > 1 };
  }
  let selected = [['document', 'same']];
  const context = { scopeKey: 'manifest:private', documentId: '', actorKey: 'private-actor', pageId: page.id,
    selectionKey: env.selectionColorSelectionKey(), routeKey: 'design', generation: 0, permissionEpoch: 0, editorEpoch: 0,
    available: true, editable: true };
  function readSource(owner, id) {
    if (['document', 'local'].includes(owner)) return { owner, id, ...env.readInspectorPositionTarget(owner, id) };
    const record = owner === 'page' || owner === 'style' ? extra.get(id)
      : owner === 'tool' ? id === 'pen' ? state.drawToolPaints.pen : state.designPencilStrokePaints
        : owner === 'draft' ? state.styleVariableCreateDialog : null;
    return { owner, id, record, version: versions.get(`${owner}:${id}`) || 0 };
  }
  function readSlot(target, slot) {
    const record = target.record;
    const item = slot.collection === 'pageBackground' ? record.backgroundColor
      : slot.collection === 'drawColor' ? record
        : slot.collection === 'designPencilStrokes' ? record[slot.index]
          : slot.collection === 'styleVariableDraft' ? record.tab === 'style' ? record.stylePaints[slot.index] : record.draftPaint
            : record[slot.collection]?.[slot.index];
    return { exists: item != null, item: item ?? null, version: target.version };
  }
  const calls = { resolves: 0, reads: [], slots: [], commands: [], captures: [], errors: [] };
  let resolveOverride = null, command = null;
  const ports = {
    getContext: () => context,
    resolveTarget(request) {
      calls.resolves++;
      let targets, usages;
      if (request.collection === 'selectionColors') {
        const entry = { key: request.key, paintSignature: JSON.stringify(solid('#ffffff')),
          usages: selected.map(([owner, id]) => ({ owner, nodeId: id, collection: 'fills', paintIndex: request.index })) };
        const scope = env.selectionColorScopeForEntry(entry);
        if (!scope || !env.selectionColorScopeIsCurrent(scope)) return null;
        targets = scope.selection.entries.map(entry => readSource(entry.owner, entry.sourceId));
        usages = scope.usages.map(usage => ({ owner: usage.owner, id: usage.nodeId, collection: usage.collection, index: usage.paintIndex }));
      } else {
        const special = { pageBackground: ['page', 'page'], drawColor: ['tool', 'pen'], designPencilStrokes: ['tool', 'pencil'], styleVariableDraft: ['draft', 'draft'] }[request.collection];
        targets = (special ? [special] : selected).map(([owner, id]) => readSource(owner, id));
        usages = targets.map(target => ({ owner: target.owner, id: target.id, collection: request.collection, index: request.index }));
      }
      const result = { sources: targets, slots: usages.map(slot => ({ ...slot,
        ...readSlot(targets.find(target => sourceKey(target) === sourceKey(slot)), slot) })) };
      return resolveOverride ? resolveOverride(result, request) : result;
    },
    readSource(owner, id) { calls.reads.push(`${owner}:${id}`);return readSource(owner, id); },
    readSlot(target, slot) { calls.slots.push(slotKey(slot));return readSlot(target, slot); },
    cloneRecord: (owner, record) => owner === 'local' ? env.cloneLocalObject(record) : owner === 'page' ? clonePageRecord(record) : cloneNodeRecord(record),
    canUse(capture, intent) { return intent === 'inspect' || !capture.sources.some(source => source.record.locked)
      && (intent.kind === 'create-missing' || capture.slots.every(slot => slot.exists)); },
    consume(capture, intent, protocol) {
      calls.captures.push(capture);calls.commands.push(intent);
      return command ? command(capture, intent, protocol) : protocol.acceptUnchanged();
    },
    report: error => {
      calls.errors.push(error.message);
      if (error.code === 'ERR_ASSERTION') callbackAssertionFailures.push(error.stack);
    },
  };
  const owner = createInspectorPaintCapture(ports);
  function install(target) {
    versions.set(`${target.owner}:${target.id}`, target.version);
    // Actual document/local reader returns a string including its source epoch.
    if (['document', 'local'].includes(target.owner)) versions.set(`${target.owner}:${target.id}`, Number(String(target.version).split(':')[0]));
    if (target.owner === 'document') docs.set(target.id, target.record);
    else if (target.owner === 'local') state.localObjects = state.localObjects.map(record => record.id === target.id ? target.record : record);
    else if (target.owner === 'page' || target.owner === 'style') extra.set(target.id, target.record);
    else if (target.owner === 'draft') state.styleVariableCreateDialog = target.record;
    else if (target.id === 'pen') state.drawToolPaints.pen = target.record;
    else state.designPencilStrokePaints = target.record;
  }
  function nextPlan(capture, color = '#aabbcc') {
    const sources = capture.sources.map(target => {
      const usages = capture.slots.filter(slot => sourceKey(slot) === sourceKey(target)).map(slot => ({ owner: slot.owner,
        nodeId: slot.id, collection: slot.collection, paintIndex: slot.index }));
      const record = applySelectionColorPaintMutation(target.record, target.owner, target.id, usages, paint => ({ ...paint, color }));
      const next = Number(String(target.version).split(':')[0]) + 1;
      return { ...target, record, version: `${next}:0:0` };
    });
    const slots = capture.slots.map(slot => ({ ...slot,
      ...readSlot(sources.find(target => sourceKey(target) === sourceKey(slot)), slot) }));
    return { sources, slots };
  }
  return { owner, ports, context, env, docs, state, extra, records, calls, readSource, readSlot, install, nextPlan,
    select(value) { selected = value;state.selectedLayerTreeIds = value.map(([owner, id]) => `${owner}:${id}`);context.selectionKey = env.selectionColorSelectionKey();context.generation++; },
    resolve(value) { resolveOverride = value; }, command(value) { command = value; } };
}
const request = (collection = 'fills', index = 0) => ({ collection, index, ...(collection === 'selectionColors' ? { key: 'solid-white' } : {}) });

for (const collection of ['fills', 'strokes', 'selectionColors', 'pageBackground', 'drawColor', 'designPencilStrokes', 'effects', 'layoutGrids', 'styleVariableDraft']) {
  test(`${collection} captures only exact backing sources and exposes an opaque token with scalar descriptor`, () => {
    const h = harness(), token = h.owner.capture(request(collection));
    assert.equal(typeof token, 'string');assert.equal(h.owner.isCurrent(token), true);
    const descriptor = h.owner.describe(token);
    assert.equal(descriptor.collection, collection);assert.equal(descriptor.sourceCount, 1);assert.equal(descriptor.slotCount, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(descriptor)), descriptor);
    assert.ok(Object.isFrozen(descriptor));assert.ok(Object.isFrozen(descriptor.scope));
    for (const key of ['record', 'sources', 'slots', 'originals', 'signal', 'guard']) assert.equal(Object.hasOwn(descriptor, key), false);
    assert.equal(h.owner.consume(token, { kind: 'unchanged' }), true);
    const captured = h.calls.captures[0];
    assert.strictEqual(captured.sources[0].record, h.readSource(captured.sources[0].owner, captured.sources[0].id).record);
    assert.notStrictEqual(captured.originals[0].record, captured.sources[0].record);
    assert.deepEqual(captured.originals[0].record, JSON.parse(JSON.stringify(captured.sources[0].record)));
    assert.equal(h.calls.resolves, 1, 'Completion never invokes current selection resolution again');
    assert.equal(h.owner.isCurrent(JSON.stringify(descriptor)), false);
  });
}

test('actual SelectionColors scope captures document/local same ID separately and validates every usage', () => {
  const h = harness();h.select([['document', 'same'], ['local', 'same'], ['document', 'second']]);
  const token = h.owner.capture(request('selectionColors'));
  assert.ok(token);assert.equal(h.owner.describe(token).sourceCount, 3);
  assert.equal(h.owner.consume(token, { kind: 'unchanged' }), true);
  assert.deepEqual(h.calls.captures[0].sources.map(source => [source.owner, source.id]), [['document', 'same'], ['local', 'same'], ['document', 'second']]);
  h.docs.set('second', { ...h.docs.get('second'), fills: [solid('#000000')] });
  assert.equal(h.owner.isCurrent(token), false);assert.equal(h.owner.capture(request('selectionColors')), null,
    'Actual native color signature refuses a partial usage closure');
});

test('actual create-style source scope and draft backing identity retain consumers as dependencies', () => {
  const h = harness();h.select([['document', 'same'], ['local', 'same']]);
  const scope = h.env.styleVariableCreateScope('fills', 0);assert.ok(scope);
  h.resolve(result => ({ ...result, sources: [...result.sources, ...scope.selection.entries.map(entry => h.readSource(entry.owner, entry.sourceId))] }));
  const token = h.owner.capture(request('styleVariableDraft'));assert.ok(token);
  assert.equal(h.owner.describe(token).sourceCount, 3);
  h.docs.set('same', { ...h.docs.get('same'), custom: { changed: true } });
  assert.equal(h.owner.isCurrent(token), false, 'A changed consumer retires the pending definition draft');
  assert.equal(h.owner.consume(token, { kind: 'commit-draft' }), false);assert.deepEqual(h.calls.commands, []);
});

test('newly allocated page/tool/Pencil paint projections cannot masquerade as captured native owners', () => {
  for (const collection of ['pageBackground', 'drawColor', 'designPencilStrokes']) {
    const h = harness();
    h.resolve(result => ({ ...result, sources: result.sources.map(target => ({ ...target, record: structuredClone(target.record) })) }));
    assert.equal(h.owner.capture(request(collection)), null);
  }
  const h = harness();
  const pagePaint = native('pageBackgroundSyntheticPaint', { utils,
    currentPageStoredBackgroundColor: page => page.backgroundColor,
    rgbaParts: () => ({ r: 10, g: 20, b: 30, a: 0.5 }), rgbaFromParts: parts => `rgba(${parts.r},${parts.g},${parts.b},${parts.a})` });
  const first = pagePaint(h.extra.get('page')), second = pagePaint(h.extra.get('page'));
  assert.notStrictEqual(first, second);assert.deepEqual(first, second);
  h.resolve(result => ({ ...result, slots: result.slots.map(slot => ({ ...slot, item: first })) }));
  assert.equal(h.owner.capture(request('pageBackground')), null);
});

test('missing and duplicate targets/slots, foreign pages/owners and nonfinite versions reject the full capture', () => {
  const modifications = [
    result => ({ ...result, sources: [...result.sources, result.sources[0]] }),
    result => ({ ...result, slots: [...result.slots, result.slots[0]] }),
    result => ({ ...result, sources: [] }), result => ({ ...result, slots: [] }),
    result => ({ ...result, sources: result.sources.map(target => ({ ...target, version: NaN })) }),
    result => ({ ...result, slots: result.slots.map(slot => ({ ...slot, version: Infinity })) }),
    result => ({ ...result, sources: result.sources.map(target => ({ ...target, id: 'missing' })) }),
    result => ({ ...result, slots: result.slots.map(slot => ({ ...slot, owner: 'local' })) }),
    result => ({ ...result, sources: result.sources.map(target => ({ ...target, record: { ...target.record, pageId: 'foreign' } })) }),
  ];
  for (const modify of modifications) {
    const h = harness();h.resolve(modify);assert.equal(h.owner.capture(request()), null);assert.deepEqual(h.calls.commands, []);
  }
  const h = harness();h.ports.readSource = (owner, id) => ({ ...h.readSource(owner, id), owner: 'local' });
  assert.equal(h.owner.capture(request()), null, 'An injected reader cannot silently change owner under the same ID');
});

test('missing library slot is explicit and native capability must authorize its materialization', () => {
  const h = harness();h.docs.get('same').fills = [];
  const token = h.owner.capture(request());assert.ok(token);
  assert.equal(h.owner.consume(token, { kind: 'hex' }), false);assert.deepEqual(h.calls.commands, []);
  const accepted = h.owner.capture(request());assert.equal(h.owner.consume(accepted, { kind: 'create-missing' }), true);
});

for (const field of ['scopeKey', 'documentId', 'actorKey', 'pageId', 'selectionKey', 'routeKey', 'generation', 'permissionEpoch', 'editorEpoch', 'available', 'editable']) {
  test(`${field} retirement aborts a pending completion without rediscovering selection`, () => {
    const h = harness(), token = h.owner.capture(request()), ticket = h.owner.checkpoint(token), signal = h.owner.signal(ticket);
    const value = h.context[field];h.context[field] = typeof value === 'boolean' ? !value : typeof value === 'number' ? value + 1 : `${value}:other`;
    assert.equal(h.owner.reconcile(), false);assert.equal(signal.aborted, true);
    assert.equal(h.owner.consume(ticket, { kind: 'upload-complete' }), false);
    assert.deepEqual(h.calls.commands, []);assert.equal(h.calls.resolves, 1);
  });
}

test('actor/page/selection ABA with monotonic retirement epoch cannot revive old handles; menu draft publication is harmless', () => {
  const h = harness(), token = h.owner.capture(request()), signal = h.owner.signal(token);
  h.context.menu = 'libraries';h.context.query = 'white';assert.equal(h.owner.isCurrent(token), true);
  const previous = h.context.actorKey;h.context.actorKey = 'another';h.context.generation++;h.context.actorKey = previous;h.context.generation++;
  assert.equal(h.owner.isCurrent(token), false);assert.equal(signal.aborted, true);
  const next = h.owner.capture(request());assert.notEqual(next, token);assert.equal(h.owner.isCurrent(next), true);
});

test('same ID record replacement, in-place slot replacement/reorder and in-place source revision invalidate exact ownership', () => {
  const mutations = [
    h => h.docs.set('same', structuredClone(h.docs.get('same'))),
    h => { h.docs.get('same').fills[0] = structuredClone(h.docs.get('same').fills[0]); },
    h => { h.docs.get('same').fills.reverse(); },
    h => { h.env.inspectorPositionRecordVersions.set('document:same', 1); },
  ];
  for (const mutate of mutations) {
    const h = harness(), token = h.owner.capture(request());mutate(h);
    assert.equal(h.owner.consume(token, { kind: 'hex' }), false);assert.deepEqual(h.calls.commands, []);
  }
});

test('acknowledged owned mixed edit continues on exact new records and retires earlier asynchronous checkpoints', () => {
  const h = harness();h.select([['document', 'same'], ['local', 'same']]);
  const token = h.owner.capture(request('selectionColors')), pending = h.owner.checkpoint(token), signal = h.owner.signal(pending);
  let count = 0;
  h.command((capture, _intent, protocol) => {
    const plan = h.nextPlan(capture, ++count === 1 ? '#aabbcc' : '#ddeeff');
    assert.equal(protocol.willWrite(plan), true);plan.sources.forEach(h.install);
    assert.equal(protocol.acknowledge(), true);assert.equal(protocol.isCurrent(), true);return true;
  });
  assert.equal(h.owner.consume(token, { kind: 'hex', value: '#aabbcc' }), true);
  assert.equal(signal.aborted, true);assert.equal(h.owner.isCurrent(pending), false);
  assert.equal(h.owner.consume(token, { kind: 'hex', value: '#ddeeff' }), true);
  assert.equal(h.owner.isCurrent(token), true);assert.equal(h.calls.resolves, 1);
  for (const capture of h.calls.captures) assert.equal(capture.originals[0].record.fills[0].color, '#ffffff');
  assert.equal(h.docs.get('same').fills[0].color, '#ddeeff');assert.equal(h.state.localObjects[0].fills[0].color, '#ddeeff');
  assert.equal(h.docs.get('outside').fills[0].color, '#ffffff');
});

test('an async checkpoint completes only its pinned revision and is one-shot after its own acknowledged write', async () => {
  const h = harness(), token = h.owner.capture(request()), ticket = h.owner.checkpoint(token), signal = h.owner.signal(ticket);
  let resolve;const resource = new Promise(done => { resolve = done; });
  h.command((capture, _intent, protocol) => { const plan = h.nextPlan(capture);
    assert.equal(protocol.willWrite(plan), true);plan.sources.forEach(h.install);return protocol.acknowledge(); });
  const completion = resource.then(() => h.owner.consume(ticket, { kind: 'resource-complete' }));
  resolve();assert.equal(await completion, true);assert.equal(signal.aborted, true);
  assert.equal(h.owner.isCurrent(ticket), false);assert.equal(h.owner.isCurrent(token), true);
  assert.equal(h.owner.consume(ticket, { kind: 'late-repeat' }), false);
});

test('late rejected resource cannot run native command after replacement capture and cannot cancel the new target', async () => {
  const h = harness(), first = h.owner.capture(request()), pending = h.owner.checkpoint(first), signal = h.owner.signal(pending);
  let reject;const resource = new Promise((_resolve, fail) => { reject = fail; });
  const completion = resource.catch(() => h.owner.consume(pending, { kind: 'error-hint' }));
  const next = h.owner.capture(request('strokes'));
  reject(Error('fixture late upload'));assert.equal(await completion, false);
  assert.equal(signal.aborted, true);assert.equal(h.owner.isCurrent(next), true);assert.equal(h.calls.commands.length, 0);
});

test('partial batch, wrong next version and unplanned dependency writes cannot be acknowledged or adopted', () => {
  for (const kind of ['partial', 'wrong-version', 'foreign-dependency']) {
    const h = harness();h.select([['document', 'same'], ['document', 'second']]);
    h.resolve(result => ({ ...result, sources: [...result.sources, h.readSource('style', 'style')] }));
    const token = h.owner.capture(request());let secondAck;
    h.command((capture, _intent, protocol) => {
      const selected = { ...capture, sources: capture.sources.filter(source => source.owner === 'document') };
      const plan = h.nextPlan(selected);
      assert.equal(protocol.willWrite(plan), true);
      if (kind === 'partial') h.install(plan.sources[0]);else plan.sources.forEach(h.install);
      if (kind === 'wrong-version') h.env.inspectorPositionRecordVersions.set('document:second', 99);
      if (kind === 'foreign-dependency') h.extra.set('style', { ...h.extra.get('style'), name: 'Foreign' });
      assert.equal(protocol.acknowledge(), false);
      plan.sources.forEach(h.install);secondAck = protocol.acknowledge();return true;
    });
    assert.equal(h.owner.consume(token, { kind: 'hex' }), false);assert.equal(secondAck, false);
    assert.equal(h.owner.isCurrent(token), false);
  }
});

test('preflight rejects duplicate/foreign plan keys without performing any writes', () => {
  for (const kind of ['duplicate-source', 'duplicate-slot', 'foreign']) {
    const h = harness(), token = h.owner.capture(request()), before = structuredClone([...h.docs]);
    h.command((capture, _intent, protocol) => {
      const plan = h.nextPlan(capture);
      if (kind === 'duplicate-source') plan.sources.push(plan.sources[0]);
      if (kind === 'duplicate-slot') plan.slots.push(plan.slots[0]);
      if (kind === 'foreign') plan.sources[0] = { ...plan.sources[0], id: 'outside', record: h.docs.get('outside') };
      assert.equal(protocol.willWrite(plan), false);return false;
    });
    assert.equal(h.owner.consume(token, { kind: 'hex' }), false);assert.deepEqual([...h.docs], before);
  }
});

test('consume rejects recursion, deferred native writes and false success while explicit unchanged stays usable', () => {
  const h = harness(), token = h.owner.capture(request());
  h.command((_capture, _intent, protocol) => {
    assert.equal(h.owner.capture(request('strokes')), null);
    assert.equal(h.owner.consume(token, { kind: 'recursive' }), false);
    return protocol.acceptUnchanged();
  });
  assert.equal(h.owner.consume(token, { kind: 'noop' }), true);assert.equal(h.owner.isCurrent(token), true);
  for (const result of [true, false, Promise.resolve(true)]) {
    const next = h.owner.capture(request());h.command(() => result);
    assert.equal(h.owner.consume(next, { kind: 'not-acknowledged' }), false);assert.equal(h.owner.isCurrent(next), false);
  }
});

test('permission loss or source replacement during acknowledgement publication blocks later completion', () => {
  const h = harness(), token = h.owner.capture(request());
  h.command((capture, _intent, protocol) => {
    const plan = h.nextPlan(capture);assert.equal(protocol.willWrite(plan), true);
    plan.sources.forEach(h.install);assert.equal(protocol.acknowledge(), true);
    h.context.editable = false;h.context.permissionEpoch++;
    assert.equal(protocol.isCurrent(), false);return true;
  });
  assert.equal(h.owner.consume(token, { kind: 'hex' }), false);assert.equal(h.owner.isCurrent(token), false);
});

test('release/dispose abort only owned resources and remain cold afterward', () => {
  const h = harness(), token = h.owner.capture(request()), ticket = h.owner.checkpoint(token);
  const signal = h.owner.signal(ticket), parentSignal = h.owner.signal(token);
  assert.equal(h.owner.release(ticket), true);assert.equal(signal.aborted, true);assert.equal(parentSignal.aborted, false);
  assert.equal(h.owner.isCurrent(token), true);h.owner.dispose();assert.equal(parentSignal.aborted, true);
  h.ports.resolveTarget = () => assert.fail('disposed target resolution');h.ports.getContext = () => assert.fail('disposed context read');
  assert.equal(h.owner.capture(request()), null);assert.equal(h.owner.isCurrent(token), false);assert.equal(h.owner.reconcile(), true);
});

test('capture rejects source replacement during native cloning and a native private scope guard retires without mutation', () => {
  const h = harness();h.select([['document', 'same'], ['document', 'second']]);
  const clone = h.ports.cloneRecord;
  h.ports.cloneRecord = (owner, record) => {
    if (record.id === 'second') h.docs.set('same', structuredClone(h.docs.get('same')));
    return clone(owner, record);
  };
  assert.equal(h.owner.capture(request()), null);assert.deepEqual(h.calls.commands, []);
  const guarded = harness();let eligible = true;
  guarded.resolve(result => ({ ...result, guard: () => eligible }));
  const token = guarded.owner.capture(request()), signal = guarded.owner.signal(token);
  eligible = false;assert.equal(guarded.owner.consume(token, { kind: 'hex' }), false);
  assert.equal(signal.aborted, true);assert.deepEqual(guarded.calls.commands, []);
});

test('wrong identity declared by slot reader and undeclared changed slots reject without adopting versions', () => {
  const badReader = harness(), originalRead = badReader.ports.readSlot;
  badReader.ports.readSlot = (source, slot) => ({ ...originalRead(source, slot), owner: 'local' });
  assert.equal(badReader.owner.capture(request()), null);
  const h = harness(), token = h.owner.capture(request());
  h.command((capture, _intent, protocol) => {
    const plan = h.nextPlan(capture);
    assert.equal(protocol.willWrite({ sources: plan.sources, slots: [] }), true);
    plan.sources.forEach(h.install);
    assert.equal(protocol.acknowledge(), false);return true;
  });
  assert.equal(h.owner.consume(token, { kind: 'hex' }), false);assert.equal(h.owner.isCurrent(token), false);
});

test('a native port throwing after acknowledgement is not a successful completion and an async rejection is observed', async () => {
  const h = harness(), token = h.owner.capture(request());
  h.command((capture, _intent, protocol) => {
    const plan = h.nextPlan(capture);assert.equal(protocol.willWrite(plan), true);
    plan.sources.forEach(h.install);assert.equal(protocol.acknowledge(), true);
    throw Error('published endpoint failed');
  });
  assert.equal(h.owner.consume(token, { kind: 'hex' }), false);assert.equal(h.owner.isCurrent(token), false);
  assert.equal(h.docs.get('same').fills[0].color, '#aabbcc', 'Capture does not invent rollback after native installation');
  const next = h.owner.capture(request());h.command(() => Promise.reject(Error('async port rejected')));
  assert.equal(h.owner.consume(next, { kind: 'must-be-synchronous' }), false);
  await Promise.resolve();await Promise.resolve();
  assert.deepEqual(h.calls.errors, ['published endpoint failed', 'async port rejected']);
});

test('retirement from an abort listener cannot reenter consume or revive a partially acknowledged capture', () => {
  const h = harness(), token = h.owner.capture(request()), oldTicket = h.owner.checkpoint(token);
  let reentered;
  h.owner.signal(oldTicket).addEventListener('abort', () => {
    reentered = h.owner.consume(token, { kind: 'reenter' });h.owner.release(token);
  });
  h.command((capture, _intent, protocol) => {
    const plan = h.nextPlan(capture);assert.equal(protocol.willWrite(plan), true);
    plan.sources.forEach(h.install);assert.equal(protocol.acknowledge(), false);return true;
  });
  assert.equal(h.owner.consume(token, { kind: 'hex' }), false);assert.equal(reentered, false);
  assert.equal(h.owner.isCurrent(token), false);assert.equal(h.calls.commands.length, 1);
});

test('native per-record install guard accepts only captured or exact planned successors before whole-batch acknowledgement', () => {
  for (const foreign of [false, true]) {
    const h = harness();h.select([['document', 'same'], ['local', 'same']]);
    const token = h.owner.capture(request());
    h.command((capture, _intent, protocol) => {
      const plan = h.nextPlan(capture);assert.equal(protocol.willWrite(plan), true);
      h.install(plan.sources[0]);assert.equal(protocol.isCurrent(), true, 'An owned silent partial install may continue');
      if (foreign) {
        h.docs.set('same', { ...h.docs.get('same'), custom: { foreign: true } });
        assert.equal(protocol.isCurrent(), false);return false;
      }
      h.install(plan.sources[1]);assert.equal(protocol.isCurrent(), true);
      return protocol.acknowledge();
    });
    assert.equal(h.owner.consume(token, { kind: 'hex' }), !foreign);
    assert.equal(h.owner.isCurrent(token), !foreign);
  }
});

test('a detected foreign record during installation permanently retires that lease even if exact planned records later return', () => {
  const h = harness();h.select([['document', 'same'], ['local', 'same']]);
  const token = h.owner.capture(request()), signal = h.owner.signal(token);
  h.command((capture, _intent, protocol) => {
    const plan = h.nextPlan(capture);assert.equal(protocol.willWrite(plan), true);
    h.install(plan.sources[0]);
    h.docs.set('same', { ...plan.sources[0].record, foreign: true });
    assert.equal(protocol.isCurrent(), false);
    // A caller cannot erase an observed ownership loss by completing its old
    // batch afterward. Recovery/rollback belongs to the captured native writer.
    plan.sources.forEach(h.install);
    assert.equal(protocol.acknowledge(), false);
    assert.equal(protocol.isCurrent(), false);return true;
  });
  assert.equal(h.owner.consume(token, { kind: 'hex' }), false);
  assert.equal(signal.aborted, true);assert.equal(h.owner.isCurrent(token), false);
});

const inspectionIntent = { kind: 'execute', command: 'select-tab', tab: 'libraries' };
function enableInspection(h, callback = (_snapshot, _intent, protocol) => protocol.acceptUnchanged()) {
  h.ports.canInspect = () => true;
  h.ports.inspect = callback;
}
test('read-only inspection has an expiring null-prototype no-write protocol and preserves pending checkpoints', () => {
  const h = harness();h.context.editable = false;
  let saved, visits = 0;
  enableInspection(h, (snapshot, intent, protocol) => {
    visits++;saved = protocol;
    assert.equal(snapshot.context.editable, false);assert.deepEqual(intent, inspectionIntent);
    assert.equal(Object.getPrototypeOf(protocol), null);assert.equal(Object.isFrozen(protocol), true);
    assert.deepEqual(Object.keys(protocol).sort(), ['acceptUnchanged', 'isCurrent']);
    for (const name of ['willWrite', 'acknowledge', 'install', 'consume', 'signal', 'publicationCurrent']) assert.equal(protocol[name], undefined);
    assert.equal(protocol.isCurrent(), true);
    assert.equal(protocol.acceptUnchanged(), true);assert.equal(protocol.acceptUnchanged(), false);
    return true;
  });
  const token = h.owner.capture(request()), checkpoint = h.owner.checkpoint(token), before = structuredClone([...h.docs]);
  const poisoned = ['willWrite', 'acknowledge', 'install'];
  try {
    for (const name of poisoned) Object.defineProperty(Object.prototype, name, { configurable: true, get() { assert.fail(`Inherited ${name} was accessed`); } });
    assert.equal(h.owner.inspect(token, inspectionIntent), true);
  } finally { for (const name of poisoned) delete Object.prototype[name]; }
  assert.equal(visits, 1);assert.equal(saved.isCurrent(), false);assert.equal(saved.acceptUnchanged(), false);
  assert.equal(h.owner.isCurrent(token), true);assert.equal(h.owner.isCurrent(checkpoint), true);
  assert.deepEqual([...h.docs], before);assert.equal(h.calls.commands.length, 0);
});
test('readonly Guide inspection cannot expose a write protocol or consume mutations, and retires after a foreign record', () => {
  const h = harness();h.context.editable = false;let visits = 0, saved;
  enableInspection(h, (snapshot, intent, protocol) => {
    visits++;saved = protocol;assert.equal(snapshot.request.collection, 'layoutGrids');
    assert.deepEqual(intent, inspectionIntent);assert.deepEqual(Object.keys(protocol).sort(), ['acceptUnchanged', 'isCurrent']);
    assert.equal(protocol.willWrite, undefined);assert.equal(protocol.acknowledge, undefined);
    return protocol.acceptUnchanged();
  });
  const before = structuredClone([...h.docs]), token = h.owner.capture(request('layoutGrids'));assert.ok(token);
  assert.equal(h.owner.inspect(token, inspectionIntent), true);assert.equal(visits, 1);
  assert.deepEqual([...h.docs], before);assert.equal(h.calls.commands.length, 0);
  assert.equal(saved.acceptUnchanged(), false);assert.equal(saved.isCurrent(), false);
  assert.equal(h.owner.consume(token, { kind: 'unchanged', readonly: true }), false);
  assert.equal(h.owner.inspect(token, { kind: 'execute', command: 'library-selection', entryType: 'style', id: 'style', readonly: true }), false);
  const record = h.docs.get('same');h.docs.set('same', { ...record, name: 'foreign' });
  assert.equal(h.owner.inspect(token, inspectionIntent), false);assert.equal(visits, 1);assert.equal(h.owner.isCurrent(token), false);
});

test('inspection requires a native capability and a bounded no-write command; flags cannot grant write access', () => {
  for (const mode of ['missing', 'denied', 'draw', 'selectionColors', 'mutation', 'variable', 'nested']) {
    const h = harness();h.context.editable = false;
    let calls = 0;enableInspection(h, () => { calls++;return true; });
    if (mode === 'missing') delete h.ports.canInspect;
    if (mode === 'denied') h.ports.canInspect = () => false;
    const collection = mode === 'draw' ? 'drawColor' : mode === 'selectionColors' ? mode : 'fills';
    const token = h.owner.capture(request(collection));assert.ok(token);
    const intent = mode === 'mutation' ? { kind: 'execute', command: 'paint-type', value: 'SOLID', readonly: true }
      : mode === 'variable' ? { kind: 'execute', command: 'open-definition', entryType: 'variable', id: 'v' }
        : mode === 'nested' ? { ...inspectionIntent, gradientStopIndex: 0 } : inspectionIntent;
    assert.equal(h.owner.inspect(token, intent), false, mode);assert.equal(calls, 0, mode);
    assert.equal(h.owner.consume(token, { kind: 'unchanged', readonly: true }), false, mode);
    assert.equal(h.calls.commands.length, 0);
  }
});
for (const transition of ['source', 'slot', 'actor-aba', 'selection-aba', 'permission-aba', 'page', 'route', 'guard']) {
  test(`inspection rejects ${transition} retirement before accepting without native writes`, () => {
    const h = harness();h.context.editable = false;let guard = true;
    h.resolve(result => ({ ...result, guard: () => guard }));
    enableInspection(h, (_snapshot, _intent, protocol) => {
      if (transition === 'source') h.docs.set('same', structuredClone(h.docs.get('same')));
      else if (transition === 'slot') h.docs.get('same').fills[0] = { ...h.docs.get('same').fills[0] };
      else if (transition === 'actor-aba') { h.context.actorKey = 'other';h.context.actorKey = 'private-actor';h.context.generation += 2; }
      else if (transition === 'selection-aba') { h.select([['document', 'second']]);h.select([['document', 'same']]); }
      else if (transition === 'permission-aba') h.context.permissionEpoch += 2;
      else if (transition === 'page') h.context.pageId = 'other';
      else if (transition === 'route') h.context.routeKey = 'prototype';
      else guard = false;
      assert.equal(protocol.isCurrent(), false);return protocol.acceptUnchanged();
    });
    const token = h.owner.capture(request()), signal = h.owner.signal(token);
    assert.equal(h.owner.inspect(token, inspectionIntent), false);assert.equal(signal.aborted, true);
    assert.equal(h.owner.isCurrent(token), false);assert.equal(h.calls.commands.length, 0);
  });
}
test('inspection fences reentrant operations and rechecks capability callbacks before exposing the private snapshot', () => {
  const h = harness();h.context.editable = false;let token, called = 0;
  enableInspection(h, (_snapshot, _intent, protocol) => {
    called++;assert.equal(h.owner.inspect(token, inspectionIntent), false);
    assert.equal(h.owner.consume(token, { kind: 'unchanged' }), false);
    assert.equal(h.owner.capture(request()), null);assert.equal(h.owner.checkpoint(token), null);
    return protocol.acceptUnchanged();
  });
  token = h.owner.capture(request());assert.equal(h.owner.inspect(token, inspectionIntent), true);assert.equal(called, 1);
  h.ports.canInspect = () => { h.context.generation += 2;return true; };
  assert.equal(h.owner.inspect(token, inspectionIntent), false);assert.equal(called, 1);
});
test('inspection refuses false, thrown, async and unacknowledged outcomes and post-accept replacement', async () => {
  for (const outcome of ['false', 'throw', 'promise', 'no-ack', 'replacement']) {
    const h = harness();h.context.editable = false;let protocol;
    enableInspection(h, (_snapshot, _intent, value) => {
      protocol = value;
      if (outcome !== 'no-ack') assert.equal(value.acceptUnchanged(), true);
      if (outcome === 'throw') throw new Error('inspection failed');
      if (outcome === 'replacement') h.docs.set('same', structuredClone(h.docs.get('same')));
      return outcome === 'promise' ? Promise.resolve(true) : outcome !== 'false';
    });
    const token = h.owner.capture(request());assert.equal(h.owner.inspect(token, inspectionIntent), false, outcome);
    assert.equal(h.owner.isCurrent(token), false);assert.equal(protocol.isCurrent(), false);
    assert.equal(protocol.acceptUnchanged(), false);assert.equal(h.calls.commands.length, 0);
  }
});
