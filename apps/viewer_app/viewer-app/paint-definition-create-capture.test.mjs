import test from 'node:test';
import assert from 'node:assert/strict';
import { createPaintDefinitionCreateCapture } from './paint-definition-create-capture.js';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { createInspectorFillFixture } from '../../../scripts/editor-react-inspector-fill-capture.mjs';
import { mergeProviderFillStyleCatalogs } from './provider-fill-style-catalogs.js';
import { mergeVariableLibraryCatalogs } from './variable-library-catalogs.js';

const key = row => JSON.stringify([row.owner ?? row.kind, row.id]);
const slotKey = row => JSON.stringify([row.owner, row.id, row.collection, row.index]);
function fixture() {
  const context = { scopeKey: 'file', documentId: 'doc', actorKey: 'actor', pageId: 'page', selectionKey: 'pair',
    routeKey: 'design', generation: 1, permissionEpoch: 1, editorEpoch: 1, available: true, editable: true };
  const shape = owner => ({ id: 'same', pageId: 'page', parentId: 'parent', fills: [{ type: 'SOLID', color: owner === 'document' ? '#123456' : '#abcdef' }] });
  const sources = [ { owner: 'document', id: 'same', record: shape('document'), version: 1 },
    { owner: 'local', id: 'same', record: shape('local'), version: 1 },
    { owner: 'document', id: 'parent', record: { id: 'parent', pageId: 'page' }, version: 1 },
    { owner: 'page', id: 'page', record: { id: 'page' }, version: 1 },
    { owner: 'variable', id: 'old', record: { id: 'old', collectionId: 'colors' }, version: 1 } ];
  const dependencies = [{ kind: 'collection', id: 'colors', record: { id: 'colors', modes: [{ id: 'mode' }] }, version: 1 },
    { kind: 'document', id: 'master', record: { id: 'master', pageId: 'library' }, version: 1 },
    { kind: 'page', id: 'library', record: { id: 'library' }, version: 1 }];
  const slots = sources.filter(row => row.id === 'same').map(row => ({ owner: row.owner, id: row.id, collection: 'fills', index: 0,
    exists: true, item: row.record.fills[0], version: row.version }));
  const liveSources = new Map(sources.map(row => [key(row), row])), liveDeps = new Map(dependencies.map(row => [key(row), row])),
    liveSlots = new Map(slots.map(row => [slotKey(row), row]));
  let catalog = { styles: [], variables: [sources[4].record], collections: [dependencies[0].record] }, onRead = null;
  const native = { contextCurrent: value => JSON.stringify(value) === JSON.stringify(context) && context.available && context.editable,
    readSource(owner, id) { onRead?.(owner, id);return liveSources.get(key({ owner, id })) || null; },
    readSlot: slot => liveSlots.get(slotKey(slot)) || null,
    readDependency: (kind, id) => liveDeps.get(key({ kind, id })) || null,
    readCatalog: () => catalog, canEdit: source => !source.record.locked };
  const service = createPaintDefinitionCreateCapture(native);
  const transfer = { targets: sources.filter(row => row.id === 'same').map(row => ({ owner: row.owner, id: row.id, usages: [{ collection: 'fills', index: 0 }] })),
    primary: { owner: 'local', id: 'same', collection: 'fills', index: 0 }, dependencies,
    parents: new Map([[key({ owner: 'local', id: 'same' }), { owner: 'document', id: 'parent' }]]),
    catalog: { styles: [], variables: [sources[4]], collections: [dependencies[0]] } };
  const paint = { request: { collection: 'fills', index: 0 }, context: { ...context }, sources, slots, originals: sources.map(row => ({ ...row, record: structuredClone(row.record) })) };
  function open() { const token = service.capture(paint, transfer, { isCurrent: () => true });assert.ok(token);return service.consumeEntrance(token); }
  function plan(snapshot, { remove = false, style = false, variable = false } = {}) {
    const nextSources = snapshot.sources.map(row => row.id === 'same' ? { ...row, version: row.version + 1,
      record: { ...row.record, fills: remove ? [] : [{ ...row.record.fills[0], opacity: .25 }] } } : row);
    const nextDeps = snapshot.dependencies.slice(), nextCatalog = { ...snapshot.catalog };
    if (style) {
      const row = { owner: 'style', id: 'created', record: { id: 'created', fills: [] }, version: 'new:identity' };
      nextSources.push(row);nextCatalog.styles = [...nextCatalog.styles, row];
    }
    if (variable) {
      const previous = nextSources.find(row => row.owner === 'variable');
      const normalized = { ...previous, record: { ...previous.record }, version: 2 };
      nextSources[nextSources.indexOf(previous)] = normalized;
      const added = { owner: 'variable', id: 'created', record: { id: 'created', collectionId: 'colors' }, version: 2 };
      nextSources.push(added);nextCatalog.variables = [normalized, added];
      const collection = { ...nextDeps[0], record: { ...nextDeps[0].record }, version: 2 };
      nextDeps[0] = collection;nextCatalog.collections = [collection];
    }
    return { sources: nextSources, dependencies: nextDeps, catalog: nextCatalog,
      slots: snapshot.slots.map(row => { const source = nextSources.find(value => key(value) === key(row));return { ...row,
        exists: !remove, item: remove ? null : source.record.fills[0], version: source.version }; }) };
  }
  function install(value) {
    liveSources.clear();for (const row of value.sources) liveSources.set(key(row), row);
    liveDeps.clear();for (const row of value.dependencies) liveDeps.set(key(row), row);
    liveSlots.clear();for (const row of value.slots) liveSlots.set(slotKey(row), row);
    catalog = Object.fromEntries(Object.entries(value.catalog).map(([name, rows]) => [name, rows.map(row => row.record)]));
  }
  return { context, sources, dependencies, slots, service, transfer, paint, open, plan, install, native, liveSources, liveDeps, liveSlots,
    setCatalog: value => { catalog = value; }, getCatalog: () => catalog, onRead: value => { onRead = value; } };
}

test('one-use original entrance preserves same-ID owners, all usages, primary and exact dependency identity', () => {
  const f = fixture(), ticket = f.service.capture(f.paint, f.transfer, { isCurrent: () => true });
  const snapshot = f.service.consumeEntrance(ticket);
  assert.ok(snapshot);assert.equal(f.service.consumeEntrance(ticket), null);
  assert.equal(snapshot.primary.owner, 'local');assert.equal(snapshot.sources[0].record, f.sources[0].record);
  assert.equal(snapshot.dependencies[1].record, f.dependencies[1].record);
  assert.equal(snapshot.catalog.variables[0].record, f.sources[4].record);
  assert.notEqual(snapshot.parents, f.transfer.parents);assert.deepEqual(snapshot.targets, f.transfer.targets);
  assert.equal(f.service.current(snapshot), true);
});

test('malformed or stale original source/usage/primary/catalog transfer never creates entrance', () => {
  for (const mutate of [ f => { f.transfer.targets.push(f.transfer.targets[0]); },
    f => { f.transfer.primary.owner = 'page'; }, f => { f.transfer.catalog.variables = []; },
    f => { f.paint.slots[0] = { ...f.paint.slots[0], index: 2 }; },
    f => { f.paint.sources[0] = { ...f.paint.sources[0], record: { ...f.paint.sources[0].record } }; } ]) {
    const f = fixture();mutate(f);assert.equal(f.service.capture(f.paint, f.transfer, { isCurrent: () => true }), null);
  }
});

test('complete acknowledged successors survive parent retirement and own final-slot tombstone', () => {
  const f = fixture(), original = f.open(), next = f.plan(original, { remove: true, variable: true });
  const token = f.service.prepare(original, next);assert.ok(token);
  f.liveSources.set(key(next.sources[0]), next.sources[0]);
  assert.equal(f.service.current(original), false);
  assert.equal(f.service.preparedCurrent(token, 'installing'), true);
  assert.equal(f.service.successor(token), null, 'partial consumer/definition batch cannot ACK');
  f.install(next);const successor = f.service.successor(token);
  assert.ok(successor);assert.equal(f.service.validateSuccessor(token, successor), true);
  assert.equal(f.service.current(successor), true);assert.equal(f.service.current(original), false);
  assert.equal(successor.targets, original.targets);assert.equal(successor.primary, original.primary);
  assert.equal(successor.slots[0].exists, false);assert.equal(successor.slots[0].item, null);
  const add = f.plan(successor);const addToken = f.service.prepare(successor, add);f.install(add);
  assert.ok(f.service.successor(addToken));
});

test('ancestor/page/catalog/permission/actor/selection observed ABA permanently retires', () => {
  for (const mutate of [ f => { const original = f.liveSources.get('["document","parent"]');f.liveSources.set(key(original), { ...original, version: 2 });return () => f.liveSources.set(key(original), original); },
    f => { const original = f.liveDeps.get('["document","master"]');f.liveDeps.set(key(original), { ...original, record: { ...original.record } });return () => f.liveDeps.set(key(original), original); },
    f => { const original = f.getCatalog();f.setCatalog({ ...original, styles: [{ id: 'foreign' }] });return () => f.setCatalog(original); },
    f => { f.context.actorKey = 'other';return () => { f.context.actorKey = 'actor'; }; },
    f => { f.context.permissionEpoch++;return () => { f.context.permissionEpoch--; }; },
    f => { f.context.selectionKey = 'other';return () => { f.context.selectionKey = 'pair'; }; } ]) {
    const f = fixture(), snapshot = f.open(), restore = mutate(f);
    assert.equal(f.service.current(snapshot), false);restore();assert.equal(f.service.current(snapshot), false);
  }
});

test('foreign partial-batch member cannot be adopted even if restored to declared successor later', () => {
  const f = fixture(), before = f.open(), next = f.plan(before), token = f.service.prepare(before, next);
  f.liveSources.set(key(next.sources[1]), { ...next.sources[1], record: { ...next.sources[1].record } });
  assert.equal(f.service.preparedCurrent(token, 'installing'), false);f.install(next);
  assert.equal(f.service.successor(token), null);
});

test('preparation cannot change guarded ancestor or silently remove captured definition', () => {
  const f = fixture(), before = f.open(), next = f.plan(before);
  next.sources[2] = { ...next.sources[2], record: { ...next.sources[2].record }, version: 2 };
  assert.equal(f.service.prepare(before, next), null);assert.equal(f.service.current(before), true);
  const invalid = f.plan(before);invalid.sources = invalid.sources.filter(row => row.owner !== 'variable');invalid.catalog.variables = [];
  assert.equal(f.service.prepare(before, invalid), null);
});

test('rollback declares complete original content with advancing epochs after partial install', () => {
  const f = fixture(), before = f.open(), next = f.plan(before, { style: true }), token = f.service.prepare(before, next);
  f.liveSources.set(key(next.sources[0]), next.sources[0]);f.liveSlots.set(slotKey(next.slots[0]), next.slots[0]);
  const restore = { sources: before.sources.map(row => row.id === 'same' ? { ...row, version: 3 } : row),
    dependencies: before.dependencies, catalog: before.catalog, slots: before.slots.map(row => ({ ...row, version: 3 })) };
  assert.equal(f.service.prepareRollback(token, { ...restore, sources: before.sources }), null, 'never rewind record epochs');
  const rollback = f.service.prepareRollback(token, restore);assert.ok(rollback);
  assert.equal(f.service.rollbackCurrent(rollback, 'before'), true);
  f.install(restore);const receipt = f.service.rollbackSuccessor(rollback);
  assert.ok(receipt);assert.equal(f.service.validateRollback(token, receipt), true);
  assert.equal(f.service.current(receipt), true);assert.equal(receipt.sources[0].record, before.sources[0].record);
  assert.equal(receipt.sources[0].version, 3);
});

test('post-ACK foreign replacement releases without allowing rollback over the foreign record', () => {
  const f = fixture(), before = f.open(), next = f.plan(before, { variable: true }), token = f.service.prepare(before, next);
  f.install(next);const after = f.service.successor(token);assert.ok(after);
  f.liveSources.set(key(next.sources[0]), { ...next.sources[0], version: 20 });
  assert.equal(f.service.current(after), false);assert.equal(f.service.prepareRollback(token, before), null);
});

test('read reentry and stale entrances cannot displace the newer active definition lease', () => {
  const f = fixture(), first = f.open();let entered = false, replacement;
  f.onRead(() => { if (entered) return;entered = true;const ticket = f.service.capture(f.paint, f.transfer, { isCurrent: () => true });replacement = f.service.consumeEntrance(ticket); });
  assert.equal(f.service.current(first), false);assert.ok(replacement);assert.equal(f.service.current(replacement), true);
});

test('actual Paint capture snapshot transfers without retaining the parent editor lease after independent own ACK', () => {
  const f = fixture();let seen;
  const capture = createInspectorPaintCapture({ getContext: () => f.context,
    resolveTarget: () => ({ sources: f.sources, slots: f.slots }), readSource: f.native.readSource,
    readSlot: (_source, slot) => f.native.readSlot(slot), canUse: () => true,
    cloneRecord: (_owner, record) => structuredClone(record),
    consume(snapshot, _intent, protocol) { seen = f.service.capture(snapshot, f.transfer, { isCurrent: protocol.isCurrent });return protocol.acceptUnchanged(); } });
  const editor = capture.capture({ collection: 'fills', index: 0 });assert.ok(editor);
  assert.equal(capture.consume(editor, { kind: 'create-definition' }), true);
  const before = f.service.consumeEntrance(seen);assert.ok(before);capture.release(editor);
  assert.equal(f.service.current(before), true);
  const next = f.plan(before, { variable: true }), token = f.service.prepare(before, next);f.install(next);
  assert.ok(f.service.successor(token));
});

test('actual native local version may stay constant across owned replacement and exact-ref rollback', async () => {
  const { createRecordPaintTestHarness } = await import('./paint-editor-record-test-support.mjs');
  const h = createRecordPaintTestHarness({ mixed: true });
  const local = h.state.localObjects[0], beforeRead = h.env.readInspectorPositionTarget('local', local.id);
  h.state.localObjects = [{ ...local, fills: [{ type: 'SOLID', color: '#123456' }] }];
  const afterRead = h.env.readInspectorPositionTarget('local', local.id);
  assert.equal(afterRead.version, beforeRead.version);assert.notEqual(afterRead.record, beforeRead.record);
  const f = fixture();
  const originalLocal = f.sources[1];originalLocal.version = beforeRead.version;f.slots[1].version = beforeRead.version;
  const before = f.open(), next = f.plan(before);
  next.sources[1] = { ...next.sources[1], version: beforeRead.version };next.slots[1] = { ...next.slots[1], version: beforeRead.version };
  const token = f.service.prepare(before, next);f.install(next);assert.ok(f.service.successor(token));
  const restore = { sources: before.sources.map(row => row.owner === 'document' && row.id === 'same' ? { ...row, version: 3 } : row),
    slots: before.slots.map(row => row.owner === 'document' ? { ...row, version: 3 } : row), dependencies: before.dependencies, catalog: before.catalog };
  const rollback = f.service.prepareRollback(token, restore);assert.ok(rollback);
  f.install(restore);const receipt = f.service.rollbackSuccessor(rollback);
  assert.ok(receipt);assert.equal(f.service.validateRollback(token, receipt), true);
  assert.equal(receipt.sources[1].record, before.sources[1].record);assert.equal(receipt.sources[1].version, beforeRead.version);
});

function defaultCatalogFixture() {
  const manifest = createInspectorFillFixture(), catalogs = { ...mergeProviderFillStyleCatalogs(manifest), ...mergeVariableLibraryCatalogs(manifest) };
  const node = manifest.nodes.find(record => record.id === 'fill-solid');
  const descriptor = (owner, record) => ({ owner, id: record.id, record, version: 1 });
  const sources = [descriptor('document', node), ...catalogs.providerFillStyles.map(record => descriptor('style', record)),
    ...catalogs.variableLibraryCatalogVariables.map(record => descriptor('variable', record))];
  const dependencies = catalogs.variableLibraryCatalogCollections.map(record => ({ kind: 'collection', id: record.id, record, version: 1 }));
  const slots = [{ owner: 'document', id: node.id, collection: 'fills', index: 0, exists: true, item: node.fills[0], version: 1 }];
  const bySource = new Map(sources.map(row => [`${row.owner}:${row.id}`, row]));
  const byDependency = new Map(dependencies.map(row => [`${row.kind}:${row.id}`, row]));
  const catalog = { styles: catalogs.providerFillStyles, variables: catalogs.variableLibraryCatalogVariables, collections: catalogs.variableLibraryCatalogCollections };
  const counts = { sources: 0, dependencies: 0, slots: 0, catalog: 0, keys: 0 };
  const service = createPaintDefinitionCreateCapture({ contextCurrent: () => true,
    readSource(owner, id) { counts.sources++;return bySource.get(`${owner}:${id}`); },
    readSlot() { counts.slots++;return slots[0]; },
    readDependency(kind, id) { counts.dependencies++;return byDependency.get(`${kind}:${id}`); },
    readCatalog() { counts.catalog++;return catalog; }, canEdit: () => true });
  const transfer = { targets: [{ owner: 'document', id: node.id, usages: [{ collection: 'fills', index: 0 }] }], primary: slots[0], dependencies,
    catalog: { styles: sources.filter(row => row.owner === 'style'), variables: sources.filter(row => row.owner === 'variable'), collections: dependencies } };
  const ticket = service.capture({ context: {}, sources, slots }, transfer, { isCurrent: () => true });
  const snapshot = service.consumeEntrance(ticket);assert.ok(snapshot);
  return { service, snapshot, sources, slots, dependencies, catalog, counts, bySource, byDependency };
}

test('actual default catalog validates linearly without dropping a single source/version/catalog check', () => {
  const { service, snapshot, sources, dependencies, catalog, counts, bySource } = defaultCatalogFixture();
  for (const name of Object.keys(counts)) counts[name] = 0;
  const stringify = JSON.stringify;
  try {
    // Deterministic work budget, not a wall-clock threshold: catches rescanning
    // all ~1000 built-in definitions for every key on each input validation.
    JSON.stringify = (value, ...args) => {
      if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string') counts.keys++;
      return stringify(value, ...args);
    };
    assert.equal(service.current(snapshot), true);
  } finally { JSON.stringify = stringify; }
  assert.equal(catalog.styles.length, 776);assert.equal(catalog.variables.length, 200);
  assert.equal(counts.sources, sources.length * 2 + 1);
  assert.equal(counts.dependencies, dependencies.length * 2);assert.equal(counts.catalog, 2);assert.equal(counts.slots, 1);
  assert.equal(counts.keys, 0, 'a retained immutable descriptor closure must not rebuild qualified keys on each input');
  const last = sources.at(-1);
  bySource.set(`${last.owner}:${last.id}`, { ...last, record: { ...last.record } });
  assert.equal(service.current(snapshot), false, 'final catalog member replacement must still retire');
  bySource.set(`${last.owner}:${last.id}`, last);assert.equal(service.current(snapshot), false, 'observed ABA stays retired');
});

test('full default catalog structural preparation and successor acceptance use bounded descriptor work', t => {
  const f = defaultCatalogFixture(), previous = f.sources[0];
  const next = { ...previous, version: 2, record: { ...previous.record,
    fills: [...previous.record.fills, { type: 'SOLID', color: '#000000', opacity: .2 }] } };
  const sources = [next, ...f.sources.slice(1)], slots = [{ ...f.slots[0], version: 2 }];
  let serializations = 0;
  const stringify = JSON.stringify;
  try {
    JSON.stringify = (value, ...args) => {
      if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string') serializations++;
      return stringify(value, ...args);
    };
    const receipt = f.service.prepare(f.snapshot, { sources, slots });assert.ok(receipt);
    assert.equal(f.service.preparedCurrent(receipt, 'before'), true);
    assert.equal(f.service.preparedCurrent(receipt, 'installing'), true);
    f.bySource.set(`${next.owner}:${next.id}`, next);f.slots[0] = slots[0];
    assert.equal(f.service.preparedCurrent(receipt, 'after'), true);
    const successor = f.service.successor(receipt);assert.ok(successor);
    assert.equal(f.service.validateSuccessor(receipt, successor), true);
    assert.equal(successor.sources[0].record, next.record);assert.equal(f.catalog.styles.length, 776);
  } finally { JSON.stringify = stringify; }
  assert.ok(serializations < (f.sources.length + f.dependencies.length) * 100,
    `${serializations} descriptor serializations for one captured structural transaction`);
  t.diagnostic(`${serializations} descriptor serializations across full preparation, guarded install and successor acceptance`);
});

test('planned source ordering may change while partial install and exact rollback remain guarded', () => {
  const f = fixture(), before = f.open(), next = f.plan(before, { variable: true });next.sources.reverse();
  const receipt = f.service.prepare(before, next);assert.ok(receipt);
  const changed = next.sources.find(row => row.owner === 'document' && row.id === 'same');
  f.liveSources.set(key(changed), changed);
  assert.equal(f.service.preparedCurrent(receipt, 'installing'), true);
  assert.equal(f.service.preparedCurrent(receipt, 'after'), false);
  f.install(next);const successor = f.service.successor(receipt);
  assert.ok(successor);assert.equal(f.service.current(successor), true);
  const duplicate = { ...next, sources: [...next.sources, next.sources[0]] };
  assert.equal(f.service.prepare(successor, duplicate), null, 'indexed validation does not admit duplicate owners');
});
