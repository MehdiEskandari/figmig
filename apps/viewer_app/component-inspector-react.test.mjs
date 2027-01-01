/** Exercises the actual React store/rows, private successor protocol and native
 * property services + captured installer. Scene paint, transport and DOM layout
 * are explicit ports; passing here does not establish browser/launch parity. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { createComponentInspectorReactAdapter } from './viewer-app/component-inspector-react-adapter.js';
import { createComponentPropertyDraft, normalizeComponentPropertyDraft } from './viewer-app/component-property-authoring.js';
import { componentVariantName } from './viewer-app/component-variant-structure-utils.js';

const source = await readFile(new URL('./viewer-app.js', import.meta.url), 'utf8');
const compiled = await build({ stdin: { contents: `
export * from './src/features/component-inspector/store';
export * from './src/features/component-inspector/host';
export * from './src/features/component-inspector/components/ComponentPropertyRow';
export {createElement} from 'react'; export {renderToStaticMarkup} from 'react-dom/server';`, resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const ui = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].contents).toString('base64')}`);
const emptyView = () => ({ editable: true, kind: 'component-set', title: 'Set <safe>', layerName: 'Set', multiEdit: false, description: '', conflict: false,
  properties: [], groups: [], configurations: [], documentation: null, swap: { familyName: '', candidates: [] }, exposures: [], pages: [{ id: 'page', name: 'Library', symbols: [{ id: 'variant', name: 'Default' }] }] });
function harness() {
  const definition = { id: 'property', name: 'State', type: 'VARIANT', defaultValue: { type: 'STRING', text: 'Default' } };
  const set = { id: 'set', pageId: 'page', type: 'COMPONENT_SET', name: 'Set', componentPropDefs: [definition], privateField: 'keep' };
  const variant = { id: 'variant', pageId: 'page', parentId: 'set', type: 'SYMBOL', name: 'State=Default', variantProps: [{ defId: 'property', value: 'Default' }], privateField: 'keep' };
  const records = new Map([[set.id, set], [variant.id, variant]]), versions = new Map([['document:set', 1], ['document:variant', 1]]), events = [];
  const context = { scopeKey: 'file:actor:0', pageId: 'page', selectionKey: 'set:0', available: true, editable: true };
  let resources = 'resources:0', nextBeforeWrite = null, nextAfterWrite = null, view = emptyView();
  const env = { nodeById: records, inspectorPositionRecordVersions: versions, persistedDocumentChangedNodeIds: new Set(), inspectorPositionRollbackDepth: 0, inspectorRecordBatchDepth: 0,
    state: { selectedId: 'set' }, localHistory: { undo: [], redo: ['keep'] }, CONST: { LOCAL_HISTORY_LIMIT: 50 }, agentsPresentationReady: false,
    cloneNodeRecord: structuredClone, canonicalComponentPropId: value => value,
    selectedNode: () => records.get(env.state.selectedId), isComponentSetNode: node => node?.type === 'COMPONENT_SET',
    symbolChildIds: id => [...records.values()].filter(node => node.parentId === id).map(node => node.id), componentVariantName,
    componentPropDefById: new Map([[definition.id, definition]]), componentPropCanonicalCache: new Map(), symbolDefaultComponentPropsCache: new Map(), symbolVariantTextCache: new Map(),
    normalizeComponentPropertyDraft, prepareInspectorSessionMutation: metadata => metadata?.isCurrent?.() !== false,
    viewerSessionAllowsMutation: () => context.editable,
    readInspectorPositionTarget: (_owner, id) => ({ record: records.get(id), version: String(versions.get(`document:${id}`) || 0) }),
    nextPaintNodeRecordVersion: (_owner, id) => String((versions.get(`document:${id}`) || 0) + 1),
    createLocalHistorySnapshot: label => ({ label, before: structuredClone([...records]), privateRedo: [...env.localHistory.redo] }),
    pushLocalHistorySnapshot: label => { env.localHistory.undo.push(env.createLocalHistorySnapshot(label)); env.localHistory.redo = []; },
    withRealtimeNodeMirrorSuppressed: callback => callback(), withLocalHistorySuppressed: callback => callback(),
    syncNodeRecord(id, record) {
      nextBeforeWrite?.(id); nextBeforeWrite = null;
      records.set(id, record); versions.set(`document:${id}`, (versions.get(`document:${id}`) || 0) + 1);
      nextAfterWrite?.(id); nextAfterWrite = null; return true;
    },
    mirrorNodeMutationBatchToRealtime(entries) { events.push(['realtime', entries.map(entry => entry.nodeId), env.localHistory.undo.length]); },
    publishContextMenu() { events.push(['publish', env.localHistory.undo.length]); },
    persistLocalScene() { events.push(['persist']); }, buildComponentBrowserEntries() {}, renderSidebarPanel() {}, renderInspector() {}, renderQuickToolbar() {}, renderDesignFlyouts() {}, flashToolHint() {},
    window: { requestAnimationFrame() {} }, el: {},
  };
  for (const name of ['commitInspectorCapturedHistory', 'applyInspectorCapturedDocumentEntries', 'commitComponentInspectorRecords', 'renameComponentPropertyDefinition', 'createComponentPropertyOnSelection', 'deleteComponentPropertyOnSelection']) {
    env[name] = Function('env', `with(env) { ${viewerFunctionSource(source, name)};return ${name}; }`)(env);
  }
  const adapter = createComponentInspectorReactAdapter({
    getContext: () => ({ ...context }),
    readSource: () => ({ node: env.selectedNode(), topology: [...records.keys()].join(':'), resourcesKey: resources,
      records: [...records].map(([id, record]) => ({ id, owner: 'document', record, version: String(versions.get(`document:${id}`)) })) }),
    project: () => structuredClone(view), beforeMutation: metadata => metadata.isCurrent(),
    command(captured, intent, metadata) {
      events.push(['command', intent]);
      if (intent.kind === 'rename') return env.renameComponentPropertyDefinition(captured.node, intent.id, intent.value, metadata);
      if (intent.kind === 'create') return !!env.createComponentPropertyOnSelection(intent.draft, metadata);
      if (intent.kind === 'delete') return env.deleteComponentPropertyOnSelection(intent.id, metadata);
      if (intent.kind === 'action') { context.selectionKey += ':navigate'; return true; }
      return env.commitComponentInspectorRecords([{ nodeId: captured.node.id, node: { ...captured.node, name: intent.value } }], 'title', metadata);
    },
    draft: type => ({ ...createComponentPropertyDraft(type), minimumLayers: '', maximumLayers: '' }),
    validate: (captured, draft) => normalizeComponentPropertyDraft(draft, captured.node.componentPropDefs).invalidReason,
  });
  const operation = token => ({ sectionToken: token, signal: new AbortController().signal, isCurrent: () => adapter.isCurrent(token) });
  return { env, context, records, versions, events, adapter, operation,
    setResources(value) { resources = value; }, setView(value) { view = value; }, beforeWrite(callback) { nextBeforeWrite = callback; }, afterWrite(callback) { nextAfterWrite = callback; } };
}

test('native rename adopts its exact set/variant batch before one history and realtime publication', () => {
  const h = harness(), token = h.adapter.capture(), before = [...h.records.values()];
  assert.ok(token); assert.equal(h.adapter.execute(token, { kind: 'rename', id: 'property', value: 'Status' }, h.operation(token)), true);
  assert.equal(h.records.get('set').componentPropDefs[0].name, 'Status');
  assert.equal(h.records.get('variant').name, 'Status=Default');
  assert.equal(h.records.get('set').privateField, 'keep'); assert.equal(h.records.get('variant').privateField, 'keep');
  assert.equal(h.env.localHistory.undo.length, 1); assert.deepEqual(h.env.localHistory.undo[0].before, before.map(node => [node.id, node]));
  assert.deepEqual(h.events.filter(row => row[0] === 'realtime'), [['realtime', ['set', 'variant'], 1]]);
  assert.equal(h.adapter.isCurrent(token), true);
});
test('native create and delete preserve default values, child variant cleanup and the same captured entrance', () => {
  const h = harness(), token = h.adapter.capture(), draft = { ...createComponentPropertyDraft('VARIANT'), name: 'Size', value: 'Large' };
  assert.equal(h.adapter.execute(token, { kind: 'create', draft }, h.operation(token)), true);
  const property = h.records.get('set').componentPropDefs.find(row => row.name === 'Size'); assert.ok(property);
  assert.equal(property.defaultValue.text, 'Large'); assert.ok(h.records.get('variant').variantProps.some(row => row.defId === property.id && row.value === 'Large'));
  assert.equal(h.adapter.execute(token, { kind: 'delete', id: property.id }, h.operation(token)), true);
  assert.equal(h.records.get('set').componentPropDefs.length, 1); assert.equal(h.records.get('variant').variantProps.length, 1);
  assert.equal(h.env.localHistory.undo.length, 2); assert.equal(h.adapter.isCurrent(token), true);
});
for (const mutate of [
  h => { h.context.scopeKey += ':new-actor'; }, h => { h.context.pageId = 'other'; }, h => { h.context.selectionKey += ':reselection'; },
  h => { h.context.editable = false; }, h => { h.context.available = false; },
  h => { h.records.set('set', { ...h.records.get('set') }); }, h => { h.records.get('variant').name = 'foreign in-place'; },
  h => { h.versions.set('document:variant', 2); }, h => { h.setResources('foreign-variable-catalog'); },
]) test(`captured delayed command retires on ${mutate.toString()}`, () => {
  const h = harness(), token = h.adapter.capture(); mutate(h);
  assert.equal(h.adapter.execute(token, { kind: 'title', value: 'stale' }, h.operation(token)), false);
  assert.equal(h.env.localHistory.undo.length, 0); assert.equal(h.events.length, 0);
});
test('an observed permission ABA cannot revive an old command', () => {
  const h = harness(), token = h.adapter.capture(); h.context.editable = false; assert.equal(h.adapter.isCurrent(token), false); h.context.editable = true;
  assert.equal(h.adapter.execute(token, { kind: 'title', value: 'stale' }, h.operation(token)), false);
});
test('a foreign partial installation rolls back only its exact own successor without recording history', () => {
  const h = harness(), token = h.adapter.capture(), originalSet = h.records.get('set');
  const foreignVariant = { ...h.records.get('variant'), name: 'foreign' };
  h.afterWrite(() => { h.records.set('variant', foreignVariant); h.versions.set('document:variant', 99); });
  assert.equal(h.adapter.execute(token, { kind: 'rename', id: 'property', value: 'Status' }, h.operation(token)), false);
  assert.equal(h.records.get('set'), originalSet); assert.equal(h.records.get('variant'), foreignVariant);
  assert.equal(h.env.localHistory.undo.length, 0); assert.deepEqual(h.env.localHistory.redo, ['keep']);
  assert.equal(h.events.some(row => row[0] === 'realtime'), false);
});
test('native navigation ends the old entrance instead of adopting a new selection', () => {
  const h = harness(), token = h.adapter.capture(); assert.equal(h.adapter.execute(token, { kind: 'action', action: 'main' }, h.operation(token)), true);
  assert.equal(h.adapter.isCurrent(token), false); assert.equal(h.env.localHistory.undo.length, 0);
});
test('Zustand keeps raw property drafts and uses native validation/normalization only on submit', () => {
  const h = harness(), store = ui.createComponentInspectorStore(error => { throw error; }); store.getState().connect(h.adapter); const token = store.getState().token;
  assert.equal(store.getState().create(token, 'TEXT'), true);
  assert.equal(store.getState().change(token, { name: '  Caption  ', value: '  keep\nraw  ' }), true);
  assert.equal(store.getState().draft.name, '  Caption  '); assert.equal(store.getState().draft.value, '  keep\nraw  '); assert.equal(h.env.localHistory.undo.length, 0);
  assert.equal(store.getState().submit(token), true); const definition = h.records.get('set').componentPropDefs.find(row => row.name === 'Caption');
  assert.equal(definition.defaultValue.text, '  keep\nraw  '); assert.equal(store.getState().draft, null); store.getState().disconnect();
});
test('duplicate names disable submission without trimming or losing the draft', () => {
  const h = harness(), store = ui.createComponentInspectorStore(); store.getState().connect(h.adapter); const token = store.getState().token;
  store.getState().create(token, 'TEXT'); store.getState().change(token, { name: '  State ' });
  assert.equal(store.getState().draft.name, '  State '); assert.equal(store.getState().error, 'Property names must be unique'); assert.equal(store.getState().submit(token), false);
  assert.equal(h.env.localHistory.undo.length, 0); store.getState().disconnect();
});
test('permission/reselection drops property/picker drafts and stale store events cannot mutate a replacement', () => {
  const h = harness(), store = ui.createComponentInspectorStore(); store.getState().connect(h.adapter); const token = store.getState().token;
  store.getState().create(token, 'SLOT'); store.getState().change(token, { name: 'Never create', minimumLayers: '005' }); store.getState().pick(token, 'preferred');
  h.context.selectionKey += ':2'; store.getState().publish(); assert.equal(store.getState().draft, null); assert.equal(store.getState().picker, null);
  assert.notEqual(store.getState().token, token); assert.equal(store.getState().submit(token), false); assert.equal(h.env.localHistory.undo.length, 0); store.getState().disconnect();
});
test('preferred choices are UI state until create and reject unoffered symbols', () => {
  const h = harness(), store = ui.createComponentInspectorStore(); store.getState().connect(h.adapter); const token = store.getState().token;
  store.getState().create(token, 'SLOT'); store.getState().pick(token, 'preferred'); store.getState().choose(token, 'foreign');
  assert.deepEqual(store.getState().draft.preferredSymbolIds, []); store.getState().choose(token, 'variant'); assert.deepEqual(store.getState().draft.preferredSymbolIds, ['variant']);
  assert.equal(h.env.localHistory.undo.length, 0); store.getState().choose(token, 'variant'); assert.deepEqual(store.getState().draft.preferredSymbolIds, []); store.getState().disconnect();
});
const row = overrides => ({ id: 'property', name: 'Caption <safe>', type: 'TEXT', value: '<raw>\n value ', label: 'Text', checked: false, author: false, summary: false, editableDefinition: false, options: [], booleanValues: null, variantValues: [], path: '', variable: '', canBind: false, variables: [], ...overrides });
const renderRow = property => ui.renderToStaticMarkup(ui.createElement(ui.ComponentPropertyRow, { property, editable: true, variant: false, instance: true, rename() {}, value() {}, open() {}, remove() {} }));
test('actual property rows escape raw text and keep Boolean casing with native variant choices', () => {
  assert.match(renderRow(row()), /&lt;raw&gt;/); assert.match(renderRow(row()), /Caption &lt;safe&gt;/);
  const toggle = renderRow(row({ type: 'VARIANT', value: 'TRUE', checked: true, booleanValues: { trueValue: 'TRUE', falseValue: 'false' }, options: [{ id: 'TRUE', name: 'TRUE' }, { id: 'false', name: 'false' }] }));
  assert.match(toggle, /type="checkbox"/); assert.match(toggle, /checked=""/); assert.doesNotMatch(toggle, /Enabled/);
  assert.match(renderRow(row({ type: 'SYMBOL_ID', value: 'exact-symbol', options: [{ id: 'exact-symbol', name: 'Display name' }] })), /value="exact-symbol" selected=""/);
});
test('mounted React family owns component-set, variant, instance and nested controls without native delegates', () => {
  for (const kind of ['component-set', 'component', 'variant', 'instance']) {
    const h = harness(), view = { ...emptyView(), kind, properties: [row({ summary: kind === 'component-set' || kind === 'component', author: kind === 'variant' })],
      groups: kind === 'instance' ? [{ path: 'nested:exact', source: 'nested', name: 'Nested', collapsed: false, properties: [row({ path: 'nested:exact' })] }] : [] };
    h.setView(view); const store = ui.createComponentInspectorStore(); store.getState().connect(h.adapter); store.getInitialState = store.getState;
    const html = ui.renderToStaticMarkup(ui.createElement(ui.ComponentInspectorHost, { store }));
    assert.match(html, /data-component-inspector-host="react"/); assert.match(html, /Set &lt;safe&gt;/);
    assert.doesNotMatch(html, /data-design-component-prop=|data-design-action=|data-design-menu-trigger=/);
    if (kind === 'instance') assert.match(html, /nested:exact/); store.getState().disconnect();
  }
});
test('active family and scale routes contain exactly one canonical host prefix', () => {
  const scale = viewerFunctionSource(source, 'designScaleModePanelMarkup'), panel = viewerFunctionSource(source, 'renderDesignPanel');
  assert.equal((scale.match(/componentInspectorSlotMarkup\(\)/g) || []).length, 3);
  assert.equal((panel.match(/componentInspectorSlotMarkup\(\)/g) || []).length, 3);
  assert.doesNotMatch(scale + panel, /designComponent(?:Set)?(?:Properties)?SectionMarkup\(|designInstance(?:Properties)?SectionMarkup\(/);
});
