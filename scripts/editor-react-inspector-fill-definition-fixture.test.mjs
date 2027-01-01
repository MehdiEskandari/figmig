import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createInspectorFillFixture, materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';
import { materializeFillDefinitionState, assertFillDefinitionFootprint, assertFillStyleEditFootprint, assertFillAliasCollectionFootprint, assertFillDefinitionGradientStop, installFillDefinitionEventObserver,
  assertFillDefinitionComposition, assertFillDefinitionFixture, clickFillDefinitionControl, observeFillDefinitionAction, profileFillDefinitionAction, checkInspectorFillDefinitions, DEFINITION_SELECTORS, INSPECTOR_FILL_DEFINITION_LIMITS } from './editor-react-inspector-fill-definition-capture.mjs';
import { createVariableCollectionDefinition, createVariableDefinition, variableDefinitionPersistenceState, variableDefinitionStateSignature } from '../apps/viewer_app/data/variable-lifecycle.js';
import { createNativeVariablesManager } from '../apps/viewer_app/viewer-app/native-variables-manager.js';
import { createVariableResolver } from '../apps/viewer_app/data/variable-resolver.js';
import { createPaintDefinitionCreatePlan } from '../apps/viewer_app/viewer-app/paint-definition-create-plan.js';
import { colorStyleNodeWithEditorField, colorStylePaintsAfterAction } from '../apps/viewer_app/viewer-app/color-style-editor.js';
import { documentStyleNodeWithDescription } from '../apps/viewer_app/viewer-app/document-style-metadata.js';
import { viewerFunctionSource } from '../apps/viewer_app/viewer-app/viewer-function-test-support.mjs';

const copy = value => structuredClone(value);
const fixture = createInspectorFillFixture();
const imported = { collections: [], variables: [] };
const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-fill-fixture.json&audit=1';
const nativeSource = readFileSync(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8');
function native(name, _next, deps = {}) {
  return Function(...Object.keys(deps), `${viewerFunctionSource(nativeSource,name)};return ${name};`)(...Object.values(deps));
}
const localConvert = native('localObjectFromInspectorPaintDraft', 'localObjectFromInspectorDraft');
const createStyle = native('createLocalStyleNode', 'applyDocumentStyleToSelection', { cloneStylePaintsForNode: node => copy(node.fills), nextDocumentStyleName: () => 'Style' });
const styleRefForNode = native('styleRefForNode', 'styleRefMatchesNode');
const paintStylePatch = native('paintStylePatch', 'effectStylePatch', { styleRefForNode, clonePaintList: copy });

function planFixture(scope = 'mixed') {
  const before = materializeFillDefinitionState(fixture, null, materializeInspectorFillRecords(fixture, null));
  const targets = [];
  if (scope !== 'local') targets.push({ owner: 'document', id: 'fill-solid', usages: [{ collection: 'fills', index: 0 }] });
  if (scope !== 'document') targets.push({ owner: 'local', id: 'fill-local', usages: [{ collection: 'fills', index: 0 }] });
  const sources = targets.map(target => ({ ...target, version: '1', record: target.owner === 'document'
    ? before.documents.get(target.id) : before.locals.find(row => row.id === target.id) }));
  const snapshot = { context: {}, targets, sources, primary: { ...targets[0], collection: 'fills', index: 0 } };
  const plan = createPaintDefinitionCreatePlan({
    readSource: (owner, id) => sources.find(source => source.owner === owner && source.id === id), canEdit: () => true,
    projectSource: source => source.record, readPaintCollection: (node, collection) => node[collection] || [],
    localObjectFromInspectorPaintDraft: localConvert, variableState: () => before.definitions,
    collectionWritable: () => true, activeModes: () => ({}), createStyle, paintStylePatch,
    defaultPaintForType: () => assert.fail('Solid fixture should preserve its native paint'), parseColor: value => value,
    nextCollectionId: () => 'local-variable-collection-definition-test', nextModeId: () => 'definition-mode',
    nextVariableId: () => 'local-variable-definition-test', nextCollectionName: () => 'Definition collection', now: () => 1,
  });
  return { before, targets: targets.map(value => `${value.owner}:${value.id}`), create(kind) {
    const name = `Acceptance ${scope} ${kind}`, paints = copy(sources[0].record.fills);
    const result = plan.create(snapshot, { tab: kind, name, description: 'Description', stylePaints: paints,
      collectionId: '', detached: true, sourceColor: 'rgba(104, 160, 200, 1)' }, { isCurrent: () => true });
    assert.ok(result);
    const after = copy(before);
    for (const [id, record] of result.documentRecords) after.documents.set(id, record);
    for (const [id, record] of result.localRecords) after.locals[after.locals.findIndex(row => row.id === id)] = record;
    if (result.definition.kind === 'style') after.documents.set(result.definition.record.id, result.definition.record);
    else after.definitions = result.definition.state;
    return { after, name, paints, result };
  } };
}

for (const scope of ['document', 'local', 'mixed']) for (const kind of ['style', 'variable']) {
  test(`complete browser oracle accepts actual ${scope} ${kind} native plan and rejects unrelated writes`, () => {
    const h = planFixture(scope), { after, name, paints } = h.create(kind);
    assertFillDefinitionFootprint(h.before, after, { targets: h.targets, kind, name, ...(kind === 'style' ? { expectedPaints: paints } : {}) });
    const bad = copy(after);bad.documents.get('fill-other').width++;
    assert.throws(() => assertFillDefinitionFootprint(h.before, bad, { targets: h.targets, kind, name }), /unselected complete record/);
    const selected = copy(after), target = h.targets[0];
    (target.startsWith('document:') ? selected.documents.get(target.slice(9)) : selected.locals[0]).x++;
    assert.throws(() => assertFillDefinitionFootprint(h.before, selected, { targets: h.targets, kind, name }), /unrelated selected-record field/);
    const lost = copy(after);lost.documents.delete('fill-frame');
    assert.throws(() => assertFillDefinitionFootprint(h.before, lost, { targets: h.targets, kind, name }));
    assert.deepEqual(h.before, materializeFillDefinitionState(fixture, null, materializeInspectorFillRecords(fixture, null)), 'Planning and evidence must not mutate fixture baseline');
  });
}

for (const [field, value] of [['name', 'Acceptance renamed local style'], ['description', 'Edited native description'], ['color', 'A14EC8'], ['opacity', '57']]) {
  test(`native Style Edit ${field} oracle executes actual linked document/local propagation and rejects incomplete writes`, () => {
    const h = planFixture('mixed'), { after: before, result } = h.create('style'), styleId = result.definition.record.id;
    const nodes = copy([...before.documents.values()]), state = { localObjects: copy(before.locals) }, events = [];
    const syncNodeRecord = (id, record) => { nodes[nodes.findIndex(node => node.id === id)] = record; };
    const styleRefLookupKey = native('styleRefLookupKey', 'resolveStyleNode');
    const styleRefMatchesNode = native('styleRefMatchesNode', 'nextDocumentStyleName', { styleRefLookupKey });
    const updateLinkedNodesForStyle = native('updateLinkedNodesForStyle', 'updateLinkedNodesForTextStyleChanges', {
      nodes, state, styleRefMatchesNode, paintStylePatch,
      documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b), syncNodeRecord,
      replaceLocalObjectsState: (records, options) => { assert.deepEqual(options, { persist: false });state.localObjects = records; },
    });
    const commit = native('commitColorStyleEditorStyleNode', 'commitColorStyleEditorField', {
      activeColorStyleEditorNode: () => nodes.find(node => node.id === styleId),
      documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b), documentStyleNodeWithDescription,
      pushLocalHistorySnapshot: label => events.push(['history', label]), withLocalHistorySuppressed: callback => callback(),
      syncStyleNodeRecord: node => syncNodeRecord(node.id, node), updateLinkedNodesForStyle,
      nativeColorStyleEditor: { reconcile() {} }, refreshAfterNodeMutation: () => events.push(['refresh']),
      persistLocalScene: () => events.push(['persist']), renderInspector: () => {}, renderDesignFlyouts: () => {}, flashToolHint: () => {},
    });
    const original = nodes.find(node => node.id === styleId);
    const next = ['name', 'description'].includes(field) ? colorStyleNodeWithEditorField(original, field, value)
      : { ...original, fills: colorStylePaintsAfterAction(original.fills, field, 0, value) };
    assert.equal(commit(next, `edit ${field}`), true);
    const after = { documents: new Map(nodes.map(node => [node.id, node])), locals: state.localObjects, definitions: copy(before.definitions) };
    assertFillStyleEditFootprint(before, after, { styleId, targets: h.targets, field, value });
    assert.equal(events.filter(event => event[0] === 'history').length, 1, 'Actual native commit requests one history entry');
    assert.equal(events.filter(event => event[0] === 'persist').length, 1);
    const bad = copy(after);bad.documents.get('fill-other').x++;
    assert.throws(() => assertFillStyleEditFootprint(before, bad, { styleId, targets: h.targets, field, value }), /without unrelated writes/);
    if (field !== 'description') {
      const staleLocal = copy(after);staleLocal.locals = copy(before.locals);
      assert.throws(() => assertFillStyleEditFootprint(before, staleLocal, { styleId, targets: h.targets, field, value }), /every linked consumer/);
    } else {
      assert.deepEqual(after.locals, before.locals, 'Description edits do not rewrite consumer records');
    }
    const noOpEvents = events.length;assert.equal(commit(next), false);assert.equal(events.length, noOpEvents);
  });
}

test('persisted definitions use real native persistence/merge and retain alias records across JSON reload', () => {
  const collection = createVariableCollectionDefinition(imported, { id: 'local-variable-collection-proof', modeId: 'proof-mode', name: 'Proof', modeName: 'Mode 1' });
  const variable = createVariableDefinition(collection.state, collection.collection.id, { id: 'local-variable-proof', name: 'Seed', resolvedType: 'COLOR', values: [{ modeId: 'proof-mode', value: { color: 'rgba(18, 171, 205, 1)' } }] });
  const alias = createVariableDefinition(variable.state, collection.collection.id, { id: 'local-variable-alias-proof', name: 'Alias', resolvedType: 'COLOR', values: [{ modeId: 'proof-mode', value: { type: 'VARIABLE_ALIAS', id: variable.variable.id } }] });
  const persisted = variableDefinitionPersistenceState(imported, alias.state);
  const materialized = materializeFillDefinitionState(fixture, JSON.parse(JSON.stringify({ variableState: persisted })), materializeInspectorFillRecords(fixture, null));
  assert.deepEqual(materialized.definitions, alias.state);
  assert.equal(createVariableResolver({ variableCollections: materialized.definitions.collections, variables: materialized.definitions.variables }).resolveColor(alias.variable.id), 'rgba(18, 171, 205, 1)');
  const bad = copy(persisted);bad.localState.collections = [];
  assert.throws(() => materializeFillDefinitionState(fixture, { variableState: bad }, materializeInspectorFillRecords(fixture, null)), /real collection/);
});

test('cross-collection alias setup pins the actual native manager collection footprint and its separate history request', () => {
  const h = planFixture('document'), { after: before } = h.create('variable');let definitions = copy(before.definitions);
  const events = [];
  const commit = native('commitVariablesManagerRecords', null, {
    viewerSessionAllowsMutation: () => true, variableDefinitionStateSignature, variableDefinitionStateForStorage: () => definitions,
    pushLocalHistorySnapshot: (...args) => { events.push(['history', ...args]);return {}; },
    replaceVariableDefinitionState: value => { definitions = value; },
    persistLocalScene: () => events.push(['persist']), refreshAfterVariableDefinitionMutation: () => {},
  });
  const owner = createNativeVariablesManager({
    context: () => ({ scopeKey:'fixture:actor',pageId:'fixture-page',generation:1,managerEpoch:1,available:true,editable:true }),
    collections: () => definitions.collections, variables: () => definitions.variables, definitions: () => copy(definitions),
    version: () => variableDefinitionStateSignature(definitions), readCollection: id => definitions.collections.find(record => record.id === id),
    readVariable: id => definitions.variables.find(record => record.id === id), fileName: () => 'Fill definitions',
    valueText: () => '', valueLabel: () => '', childId: () => '',
    nextCollectionId: () => 'local-variable-collection-destination', nextModeId: () => 'destination-mode',
    prepare: () => true, commit, historyHead: () => events.findLast(row => row[0] === 'history'), historySize: () => `${events.filter(row => row[0] === 'history').length}:0`,
    connect: engine => engine.read(), disconnect() {}, publish() {}, hint: () => assert.fail('Valid collection should be accepted'),
  });
  assert.equal(owner.open(), true);
  const receipt = owner.engine.command({kind:'create-collection'}, {isCurrent:() => true});
  assert.equal(receipt.ok, true);const after = { ...copy(before), definitions };
  const destination = assertFillAliasCollectionFootprint(before, after);
  assert.notEqual(destination.id, before.definitions.variables[0].collectionId);
  assert.deepEqual(events[0].slice(0,2), ['history', 'create variable collection']);
  assert.equal(events[0][2].historyDomain, 'variables');assert.equal(typeof events[0][2].isCurrent, 'function');
  assert.equal(events.filter(row => row[0] === 'history').length, 1);
  assert.deepEqual(receipt.rename, {kind:'collection',id:destination.id,value:'Collection'});
  const stale = copy(after);stale.definitions.variables[0].name = 'Unrelated mutation';
  assert.throws(() => assertFillAliasCollectionFootprint(before, stale));
  owner.dispose();
});

test('Custom gradient oracle requires the exact native gradient aliases and rejects all unrelated paint or stop changes', () => {
  const original = copy(fixture.nodes.find(node => node.id === 'fill-gradient').fills[0]);
  const gradientStopsForPaint = native('gradientStopsForPaint', 'paintWithGradientStops', {
    utils: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) },
    paintDisplayColor: () => assert.fail('This authored fixture has both exact stop colors'),
  });
  const paintWithGradientStops = native('paintWithGradientStops', 'updatePaintGradientStop', { gradientStopsForPaint,
    paintDisplayColor: () => assert.fail('The first authored stop owns fallback color'),
  });
  const next = paintWithGradientStops(original, original.stops.map((stop, index) => index === 1 ? { ...stop, color: 'rgba(171, 205, 239, 1)' } : stop));
  assertFillDefinitionGradientStop(original, next, 1, 'rgba(171, 205, 239, 1)');
  assert.deepEqual(next.stops, next.gradientStops);assert.equal(next.color, original.stops[0].color);
  for (const corrupt of [paint => { delete paint.gradientStops; }, paint => { paint.opacity = 1; },
    paint => { paint.transform.m02 = .1; }, paint => { paint.stops[0].color = '#FFFFFF'; },
    paint => { paint.stops[1].position = .5; }, paint => { paint.color = '#ABCDEF'; },
    paint => { paint.extra = true; }]) {
    const wrong = copy(next);corrupt(wrong);
    assert.throws(() => assertFillDefinitionGradientStop(original, wrong, 1, 'rgba(171, 205, 239, 1)'), /exact native gradient aliases/);
  }
});

test('definition acceptance is cold without its own opt-in or under archived legacy mode', async () => {
  const keys = ['FIGMIG_EDITOR_INSPECTOR_FILL_DEFINITIONS', 'FIGMIG_EDITOR_INSPECTOR_FILL_LEGACY_BASELINE'];
  const old = keys.map(key => process.env[key]);let reads = 0;
  const options = { get page() { reads++;throw Error('must remain cold'); } };
  try {
    delete process.env[keys[0]];await assert.rejects(checkInspectorFillDefinitions(options), /explicitly/);assert.equal(reads, 0);
    process.env[keys[0]] = '1';process.env[keys[1]] = '1';await assert.rejects(checkInspectorFillDefinitions(options), /mounted React/);assert.equal(reads, 0);
  } finally { keys.forEach((key, index) => old[index] === undefined ? delete process.env[key] : process.env[key] = old[index]); }
});

test('additive fixture guard accepts only real private selection hashes without rewriting URL or weakening manifest guard', async () => {
  const old = process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE;process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE = '1';
  let requests = 0;
  const page = hash => ({ url: () => `${href}${hash}`, request: { get: async () => { requests++;return { ok: () => true, json: async () => fixture }; } } });
  try {
    for (const hash of ['', '#page=page-1&selection=fill-gradient', '#page=page-1&selection=fill-solid,layer-local%3Afill-local']) await assertFillDefinitionFixture(page(hash));
    assert.equal(requests, 3);
    for (const hash of ['#page=foreign', '#page=page-1&selection=foreign', '#page=page-1&selection=', '#page=page-1&selection=fill-solid,fill-solid',
      '#page=page-1&selection=fill-solid&selection=fill-other', '#page=page-1&private=1']) await assert.rejects(assertFillDefinitionFixture(page(hash)));
    assert.equal(requests, 3, 'Foreign hashes are rejected before manifest or storage read');
  } finally { if (old === undefined) delete process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE;else process.env.FIGMIG_EDITOR_INSPECTOR_FILL_CAPTURE = old; }
});

function observer(url = href, marker = '1') {
  const listeners = new Map();const document = {
    addEventListener(type, callback, capture) { assert.equal(capture, true);listeners.set(type, callback); },
    removeEventListener(type, callback, capture) { assert.equal(capture, true);assert.equal(listeners.get(type), callback);listeners.delete(type); },
  };
  const context = vm.createContext({ document, URL, location: new URL(url), sessionStorage: { getItem: () => marker }, performance: { now: () => 7 } });
  const api = vm.runInContext(`(${installFillDefinitionEventObserver.toString()})()`, context);
  return { api, listeners };
}
const proof = () => ({ dropped: 0, events: [
  { type: 'compositionstart', trusted: true }, { type: 'compositionupdate', trusted: true },
  { type: 'input', trusted: true, composing: true }, { type: 'keydown', key: 'Enter', trusted: true, composing: true },
  { type: 'compositionend', trusted: false, composing: false, data: '' },
].map(event => ({ ...event, field: 'definition-value:color' })) });

test('composition evidence qualifies protocol end without accepting missing end or untrusted input', () => {
  assert.deepEqual(assertFillDefinitionComposition(proof(), 'definition-value:color').compositionEndTrusted, [false]);
  for (const mutate of [p => p.events.pop(), p => { p.events.at(-1).data = 'not canceled'; }, p => { p.events.at(-1).composing = true; },
    p => { p.events[2].trusted = false; }, p => { p.events[3].trusted = false; }, p => { p.events[3].composing = false; }, p => { p.dropped = 1; }]) {
    const invalid = proof();mutate(invalid);assert.throws(() => assertFillDefinitionComposition(invalid, 'definition-value:color'));
  }
  assert.ok(INSPECTOR_FILL_DEFINITION_LIMITS.some(value => value.includes('operating-system')));
});

test('observer is a bounded read-only native listener and removes every listener', () => {
  const h = observer();assert.equal(h.listeners.size, 5);
  const target = { value: '12', getAttribute: () => 'definition-value:color', closest: selector => selector === '[data-paint-nested-field]' ? target : {} };
  for (let index = 0; index < 163; index++) h.listeners.get('input')({ type: 'input', target, isTrusted: true, isComposing: true,
    preventDefault: () => assert.fail('observer must not prevent'), stopPropagation: () => assert.fail('observer must not stop') });
  assert.equal(h.api.read().events.length, 160);assert.equal(h.api.read().dropped, 3);
  const detached = h.api.read();detached.events.pop();assert.equal(h.api.read().events.length, 160);
  h.api.clear();assert.equal(h.api.read().events.length, 0);h.api.dispose();assert.equal(h.listeners.size, 0);
});

test('observer refuses foreign URL, ambiguous manifest, live document and absent fixture marker', () => {
  for (const url of [href.replace('127.0.0.1', 'example.com'), href.replace('/design/', '/files/'), `${href}&doc=private`,
    `${href}&audit=1`, `${href}&manifest=/fixture.json`, href.replace('/inspector-fill-fixture.json', '/other.json')]) assert.throws(() => observer(url));
  assert.throws(() => observer(href, 'wrong'));
});

test('definition selectors qualify independent parent, Custom and stop owners', () => {
  assert.match(DEFINITION_SELECTORS.parent, / > \[data-paint-host-surface="main"\] > /);
  assert.match(DEFINITION_SELECTORS.custom, /^\[data-paint-definition-custom-host/);
  assert.match(DEFINITION_SELECTORS.stop, /data-paint-host-surface="stop"/);
});

test('structural pointer helper uses only a real enabled unobstructed hit target and normal mouse input', async () => {
  const clicks = [], page = { mouse: { click: (...point) => clicks.push(point) } };
  const hit = { x: 42, y: 64, width: 24, height: 24, visible: true, ownsPoint: true };
  const control = values => ({ waitFor: async options => assert.deepEqual(options, { state: 'visible' }),
    scrollIntoViewIfNeeded: async () => {}, isEnabled: async () => true, evaluate: async () => values });
  await clickFillDefinitionControl(page, control(hit));assert.deepEqual(clicks, [[42, 64]]);
  for (const changes of [{ ownsPoint: false }, { visible: false }, { width: 0 }, { height: 0 }]) {
    await assert.rejects(clickFillDefinitionControl(page, control({ ...hit, ...changes })), /visible pointer target/);
  }
  await assert.rejects(clickFillDefinitionControl(page, { ...control(hit), isEnabled: async () => false }), /enabled/);
  assert.equal(clicks.length, 1, 'No forced click or synthetic fallback may bypass a failed hit test');
});

test('action timing observes delayed native handlers and parent retirement without declaring RAF to be paint', () => {
  const listeners = new Map(), frames = new Map();let now = 0, serial = 0, parent = 1;
  const element = { isConnected: true, contains: value => value === element };
  const context = vm.createContext({ performance: { now: () => now },
    requestAnimationFrame: callback => { const id = ++serial;frames.set(id, callback);return id; },
    cancelAnimationFrame: id => frames.delete(id), document: {
      activeElement: { getAttribute: () => 'definition-paint:1:color' },
      querySelectorAll: selector => Array(selector === DEFINITION_SELECTORS.parent ? parent : selector === DEFINITION_SELECTORS.form ? 1 : 0),
      addEventListener: (type, listener, capture) => { assert.equal(capture, true);listeners.set(type, listener); },
      removeEventListener: (type, listener) => { assert.equal(listeners.get(type), listener);listeners.delete(type); },
    }, element, selectors: DEFINITION_SELECTORS });
  const api = vm.runInContext(`(${observeFillDefinitionAction.toString()})(element,selectors)`, context);
  for (const type of ['pointerdown', 'pointerup', 'click']) { now += 20;listeners.get(type)({ type, target: element, isTrusted: true }); }
  // A native synchronous handler takes time, then retires only the parent.
  now += 3800;parent = 0;
  const flush = () => { const pending = [...frames];frames.clear();pending.forEach(([, callback]) => callback()); };
  flush();now += 16;flush();api.sample('after-settle');
  const result = JSON.parse(JSON.stringify(api.read()));
  assert.deepEqual(result.events.map(event => [event.type, event.trusted]), [['pointerdown', true], ['pointerup', true], ['click', true]]);
  assert.equal(result.samples[1].ms - result.events[2].ms, 3800);
  assert.equal(result.samples[1].form, 1);assert.equal(result.samples[1].parent, 0);assert.equal(result.samples[1].controlConnected, true);
  assert.match(result.limit, /not presentation/);assert.equal(result.dropped, 0);
  listeners.get('click')({ type: 'click', target: element, isTrusted: true });assert.equal(frames.size, 1);
  api.dispose();assert.equal(frames.size, 0);assert.equal(listeners.size, 0);api.dispose();
});

test('optional first-action CPU profile stays cold when disabled and always stops and detaches on action failure', async () => {
  assert.equal(await profileFillDefinitionAction({ enabled: false, action: () => 42,
    get page() { assert.fail('Disabled profiling must not read the browser'); } }), 42);
  for (const throws of [false, true]) {
    const events = [], profile = { nodes: [{ id: 1, callFrame: { functionName: '(root)' } }], startTime: 1, endTime: 2 };
    const page = { context: () => ({ newCDPSession: async target => { assert.equal(target, page);return {
      send: async command => { events.push(command);return command === 'Profiler.stop' ? { profile } : {}; },
      detach: async () => events.push('detach'),
    }; } }) };
    const action = async () => { events.push('action');if (throws) throw Error('real assertion failure');return 'accepted'; };
    const execute = () => profileFillDefinitionAction({ enabled: true, page, action,
      emitArtifact: async (name, value) => { assert.equal(name, 'fill-definition-structural-add.cpuprofile');assert.equal(value, profile);events.push('artifact'); } });
    if (throws) await assert.rejects(execute(), /real assertion failure/);else assert.equal(await execute(), 'accepted');
    assert.deepEqual(events, ['Profiler.enable', 'Profiler.start', 'action', 'Profiler.stop', 'artifact', 'Profiler.disable', 'detach']);
  }
  let detached = false;
  await assert.rejects(profileFillDefinitionAction({ enabled: true,
    page: { context: () => ({ newCDPSession: async () => ({
      send: async command => { if (command === 'Profiler.stop') throw Error('protocol unavailable');return {}; },
      detach: async () => { detached = true; },
    }) }) }, action: () => {}, emitArtifact: () => assert.fail('No fake profile fallback'),
  }), /CPU profile action or cleanup failed/);
  assert.equal(detached, true);
});
