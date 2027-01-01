import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createInspectorPaintDefinitionPlan, createInspectorPaintProviderDefinitionCommand } from './inspector-paint-definition-plan.js';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { createInspectorPaintTargets, createInspectorPaintStyleSources } from './inspector-paint-targets.js';
import { mergeProviderFillStyleCatalogs } from './provider-fill-style-catalogs.js';
import { createRecordPaintEditorEngine } from './paint-editor-record-gesture.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { createPaintEditorRecordInstaller } from './paint-editor-record-install.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { createVariableResolver, createVariableIdentityMap } from '../data/variable-resolver.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import * as utils from '../core/utils.js';

const code = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const actual = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(code, name)});}`)(env);
const copy = value => JSON.parse(JSON.stringify(value));
const key = value => `${value.owner}:${value.id}`;
const paint = color => ({ type: 'SOLID', color, opacity: .37, visible: false, blendMode: 'SCREEN',
  boundVariables: { opacity: { id: 'alpha' } }, custom: { keep: true } });

function harness({ paintCollection = 'fills' } = {}) {
  const page = { id: 'page', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] };
  const collection = { id: 'theme', defaultModeId: 'light', modes: [{ id: 'light' }, { id: 'dark' }] };
  const variable = { id: 'color', identityAliases: ['legacy-color'], collectionId: 'theme', resolvedType: 'COLOR',
    values: [{ modeId: 'light', value: { color: '#112233' } }, { modeId: 'dark', value: { color: '#DDEEFF' } }] };
  const style = { id: 'style', styleType: 'FILL', name: 'Brand', fills: [paint('#AB1234'), paint('#1256CD')] };
  const doc = { id: 'same', type: 'RECTANGLE', pageId: 'page', parentId: 'page', x: 1.12345, y: 2.23456, width: 44, height: 33,
    fills: [paint('#8899AA'), paint('#CCDDEE')], strokes: [paint('#012345')], custom: { node: true },
    variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] };
  const local = { ...copy(doc), kind: 'rectangle', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] };delete local.type;
  if (paintCollection === 'effects') {
    for (const record of [doc, local]) record.effects = [{ type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL', radius: 6.25, spread: -1.5,
      offset: { x: 2.125, y: 7.25 }, color: 'rgba(16, 32, 64, 0.4)', showShadowBehindNode: false, privateEffect: { retained: true } }];
  }
  if (paintCollection === 'layoutGrids') {
    for (const record of [doc, local]) Object.assign(record, { gridStyleRef: 'guide-style', gridStyleName: 'Guide Style',
      layoutGrids: [{ type: 'COLUMNS', pattern: 'COLUMNS', alignment: 'MAX', size: 24, sectionSize: 24,
        count: 7, sectionCount: 7, gutter: 8, gutterSize: 8, margin: 11, offset: 11, visible: true,
        color: 'rgba(16, 32, 64, 0.4)', variableBindings: { sectionSize: { id: 'size-alias' } }, privateGuide: { retained: true } },
      { pattern: 'GRID', gridSize: 3.125, color: '#FE1243', privateSibling: true }] });
  }
  const records = new Map([['document:same', doc], ['local:same', local], ['style:style', style], ['variable:color', variable], ['page:page', page]]);
  const versions = new Map();let current = true;
  const env = { utils, state: {}, nodeById: new Map([['same', doc]]), localObjectForId: id => records.get(`local:${id}`),
    contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0, inspectorPositionRecordVersions: versions,
    applyTypographyDraftToLocalTextRecord, paintWithoutColorVariableBinding, nodeWithDetachedPaintStyle, documentRecordsEquivalent };
  for (const name of ['rgbaParts', 'rgbaFromParts', 'roundMetric', 'clonePaint', 'clonePaintList', 'styleRefForNode', 'paintStylePatch',
    'paintDisplayColor', 'paintWithPickerColor', 'variableResolvedType', 'contextMenuIdentity', 'readInspectorPositionTarget',
    'effectTypeValue', 'effectDefaultColorForType', 'effectSupportsColor', 'normalizeEffectRecord', 'normalizeLayoutGuide', 'selectionColorStyleReplacementPaint']) env[name] = actual(name, env);
  const localUtils = createLocalObjectRecordUtils({ state: {}, pageById: new Map([['page', page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: value => value, worldRectForItem: value => value, currentPageBackgroundColor: () => '#fff', rgbaParts: env.rgbaParts });
  env.normalizeLocalObjectRecord = localUtils.normalizeLocalObjectRecord;env.localObjectFromInspectorDraft = actual('localObjectFromInspectorDraft', env);
  if (paintCollection === 'layoutGrids') env.localObjectFromInspectorDraft = (record, draft) =>
    actual('localObjectFromInspectorPaintDraft', env)(record, draft, record, ['layoutGrids', 'gridStyleRef', 'gridStyleName']);
  const context = { available: true, editable: true, pageId: 'page', scopeKey: 'doc', selectionKey: 'selected', actorKey: 'actor' };
  const readers = createInspectorPaintTargets({ getState: () => ({}), selectedInspectorSelectionModel: () => { throw Error('late selection'); },
    readTarget: (owner, id) => { if (owner === 'document') env.nodeById.set(id, records.get(`document:${id}`));return env.readInspectorPositionTarget(owner, id); },
    readPage: () => page, readStyle: id => records.get(`style:${id}`), readVariable: id => records.get(`variable:${id}`),
    readAuxiliaryVersion: (owner, id) => versions.get(`${owner}:${id}`) || 0, normalizedDrawToolName: () => 'pen',
    selectionColorEntry: () => null, selectionColorScopeForEntry: () => null, selectionColorScopeIsCurrent: () => false,
    dependencies: () => ({ sources: [] }), allowMissingSlot: () => false, pencilToolId: 'pencil' });
  const native = { ...env, ...readers, projectLocal: localUtils.inspectorNodeForLocalObject, clamp: utils.clamp,
    canApply: (_snapshot, source) => !source.record.locked,
    resolveVariableColor(snapshot, source, variable) {
      const variables = snapshot.sources.filter(value => value.owner === 'variable').map(value => value.record);
      const pageById = new Map(snapshot.sources.filter(value => value.owner === 'page').map(value => [value.id, value.record]));
      const nodeById = new Map(snapshot.sources.filter(value => value.owner === 'document').map(value => [value.id, value.record]));
      nodeById.set(source.id, source.record);
      return createVariableResolver({ variables, variableCollections: [collection] }).resolveColor(variable.id,
        resolveActiveVariableModes(source.record, { nodeById, pageById }));
    },
    paintWithColor: (paint, color, capturedUi) => actual('paintWithPickerColor', { ...env,
      state: { colorPickerActiveGradientStop: capturedUi.activeGradientStop } })(paint, color),
  };
  native.planRecords = createInspectorPaintRecordPlan(native);
  const plan = createInspectorPaintDefinitionPlan(native);
  function snapshot() {
    const sources = [...records.keys()].map(id => { const [owner, key] = id.split(':');return readers.readSource(owner, key, context); });
    return { context, request: { collection: paintCollection, index: 0 }, sources,
      slots: sources.filter(value => ['document', 'local'].includes(value.owner)).map(value => readers.readSlot(value, { ...value, collection: paintCollection, index: 0 })),
      originals: sources.map(value => ({ ...value, record: copy(value.record) })) };
  }
  const options = { isCurrent: () => current, targets: [{ owner: 'document', id: 'same' }, { owner: 'local', id: 'same' }] };
  return { env, native, records, versions, plan, snapshot, options, doc, local, variable, style, collection, localUtils,
    retire: () => { current = false; } };
}

test('Effects COLOR definitions bind canonical aliases in each captured mode without changing Fill, Stroke or geometry', () => {
  const h = harness({ paintCollection: 'effects' }), before = copy([h.doc, h.local]);
  const result = h.plan(h.snapshot(), { kind: 'library-selection', entryType: 'variable', id: 'legacy-color' }, h.options);
  assert.ok(result);assert.equal(result.changes.length, 2);
  for (const [owner, source, color] of [['document', h.doc, 'rgba(221, 238, 255, 0.4)'], ['local', h.local, 'rgba(17, 34, 51, 0.4)']]) {
    const expected = copy(source);expected.effects[0].color = color;expected.effects[0].colorVariableId = 'color';
    assert.deepEqual((owner === 'local' ? result.localRecords : result.documentRecords).get(source.id), expected);
  }
  assert.deepEqual([h.doc, h.local], before);
});

test('Guide COLOR definitions own only the captured slot, retain authored alpha and numeric aliases in each consumer mode', () => {
  const h = harness({ paintCollection: 'layoutGrids' }), before = copy([h.doc, h.local]);
  const result = h.plan(h.snapshot(), { kind: 'library-selection', entryType: 'variable', id: 'legacy-color' }, h.options);
  assert.ok(result);assert.equal(result.changes.length, 2);
  for (const [owner, source, color] of [['document', h.doc, 'rgba(221, 238, 255, 0.4)'], ['local', h.local, 'rgba(17, 34, 51, 0.4)']]) {
    const expected = copy(source);expected.layoutGrids[0].color = color;expected.layoutGrids[0].colorVariableId = 'color';
    expected.gridStyleRef = null;expected.gridStyleName = '';
    assert.deepEqual((owner === 'local' ? result.localRecords : result.documentRecords).get(source.id), expected);
    assert.equal((owner === 'local' ? result.localRecords : result.documentRecords).get(source.id).layoutGrids[1], source.layoutGrids[1]);
  }
  assert.deepEqual([h.doc, h.local], before);
});

test('Guide Style samples one Solid color including its opacity without replacing Fill, geometry or sibling Guides', () => {
  const h = harness({ paintCollection: 'layoutGrids' });
  const result = h.plan(h.snapshot(), { kind: 'library-selection', entryType: 'style', id: 'style' }, h.options);
  assert.ok(result);assert.equal(result.changes.length, 2);
  for (const [owner, source] of [['document', h.doc], ['local', h.local]]) {
    const expected = copy(source);expected.layoutGrids[0].color = 'rgba(171, 18, 52, 0.37)';
    expected.gridStyleRef = null;expected.gridStyleName = '';
    assert.deepEqual((owner === 'local' ? result.localRecords : result.documentRecords).get(source.id), expected);
  }
  h.records.set('style:style', { ...h.style, fills: [{ ...h.style.fills[0], colorVariableId: 'legacy-color' }] });
  const bound = h.plan(h.snapshot(), { kind: 'library-selection', entryType: 'style', id: 'style' }, h.options);
  assert.equal(bound.documentRecords.get('same').layoutGrids[0].color, 'rgba(221, 238, 255, 0.37)');
  assert.equal(bound.localRecords.get('same').layoutGrids[0].color, 'rgba(17, 34, 51, 0.37)');
  h.records.set('style:style', { ...h.style, fills: [{ ...h.style.fills[0], colorVariableId: 'missing' }] });
  assert.equal(h.plan(h.snapshot(), { kind: 'library-selection', entryType: 'style', id: 'style' }, h.options), null);
});

test('Guide variable reapply is unchanged and detach materializes captured modes while preserving numeric bindings', () => {
  const h = harness({ paintCollection: 'layoutGrids' });
  for (const [record, color] of [[h.doc, 'rgba(221, 238, 255, 0.4)'], [h.local, 'rgba(17, 34, 51, 0.4)']]) {
    record.layoutGrids[0].colorVariableId = 'color';record.layoutGrids[0].color = color;
  }
  const noop = h.plan(h.snapshot(), { kind: 'library-selection', entryType: 'variable', id: 'color' }, h.options);
  assert.ok(noop);assert.equal(noop.changed, false);assert.equal(noop.changes.length, 0);
  const detached = h.plan(h.snapshot(), { kind: 'detach-variable' }, h.options);assert.ok(detached);
  for (const [owner, source] of [['document', h.doc], ['local', h.local]]) {
    const expected = copy(source);delete expected.layoutGrids[0].colorVariableId;expected.gridStyleRef = null;expected.gridStyleName = '';
    assert.deepEqual((owner === 'local' ? detached.localRecords : detached.documentRecords).get(source.id), expected);
  }
});

test('Guide Color resolves and detaches array COLOR aliases without destroying the decoded numeric binding carrier', () => {
  const h = harness({ paintCollection: 'layoutGrids' });
  const numeric = { field: 'GRID_SIZE', value: { id: 'size-alias' }, privateBinding: true };
  for (const record of [h.doc, h.local]) record.layoutGrids[0].variableBindings = [copy(numeric), { field: 'COLOR', value: { id: 'legacy-color' } }];
  const detached = h.plan(h.snapshot(), { kind: 'detach-variable' }, h.options);assert.ok(detached);
  for (const [owner, source, color] of [['document', h.doc, 'rgba(221, 238, 255, 0.4)'], ['local', h.local, 'rgba(17, 34, 51, 0.4)']]) {
    const expected = copy(source);expected.layoutGrids[0].variableBindings = [numeric];expected.layoutGrids[0].color = color;
    expected.gridStyleRef = null;expected.gridStyleName = '';
    assert.deepEqual((owner === 'local' ? detached.localRecords : detached.documentRecords).get(source.id), expected);
  }
});

test('the installed Effects definition planner samples a Solid Fill style into effect RGBA without replacing paint stacks', () => {
  const h = harness({ paintCollection: 'effects' });
  const env = { ...h.env, createInspectorPaintDefinitionPlan, variableResolvedType: h.native.variableResolvedType, paintStylePatch: h.native.paintStylePatch };
  const plan = actual('createNativeRecordPaintDefinitionPlanner', env)({ ports: { ...h.native, canEdit: source => !source.record.locked },
    collection: 'effects', planRecords: h.native.planRecords, project: () => null });
  const result = plan(h.snapshot(), { kind: 'library-selection', entryType: 'style', id: 'style' }, h.options);assert.ok(result);
  for (const [owner, source] of [['document', h.doc], ['local', h.local]]) {
    const expected = copy(source);expected.effects[0].color = 'rgba(171, 18, 52, 0.37)';
    assert.deepEqual((owner === 'local' ? result.localRecords : result.documentRecords).get(source.id), expected);
  }
  const gradient = { ...h.style, fills: [{ type: 'GRADIENT_LINEAR', gradientStops: [{ position: 0, color: '#112233' }] }] };
  h.records.set('style:style', gradient);
  assert.equal(plan(h.snapshot(), { kind: 'library-selection', entryType: 'style', id: 'style' }, h.options), null);
  assert.equal(h.doc.effects[0].color, 'rgba(16, 32, 64, 0.4)');assert.equal(h.local.effects[0].color, 'rgba(16, 32, 64, 0.4)');
});

test('variable apply uses captured canonical aliases and each document/local mode, preserving complete records', () => {
  const h = harness(), snapshot = h.snapshot();
  const result = h.plan(snapshot, { kind: 'library-selection', entryType: 'variable', id: 'legacy-color' }, h.options);
  assert.ok(result);assert.equal(result.changes.length, 2);
  for (const [owner, before] of [['document', h.doc], ['local', h.local]]) {
    const next = (owner === 'local' ? result.localRecords : result.documentRecords).get('same');
    assert.equal(next.fills[0].colorVariableId, 'color');assert.equal(next.fills[0].opacity, .37);
    assert.equal(next.fills[0].color, owner === 'document' ? '#DDEEFF' : '#112233');
    assert.equal(next.fills[1], before.fills[1]);assert.equal(next.strokes, before.strokes);assert.equal(next.custom, before.custom);
    assert.equal(next.x, before.x);assert.equal(next.variableModeBySet, before.variableModeBySet);
  }
  assert.equal(Object.hasOwn(result.localRecords.get('same'), 'type'), false);
  assert.equal(result.documentRecords.has('style'), false);assert.equal(h.doc.fills[0].colorVariableId, undefined);
});

test('section bind target sourceIndex is honored instead of its fills[0] capture sentinel', () => {
  const h = harness(), result = h.plan(h.snapshot(), { kind: 'bind-variable', variableId: 'color',
    target: { collection: 'fills', sourceIndex: 1 } }, h.options);
  assert.ok(result);assert.equal(result.documentRecords.get('same').fills[0], h.doc.fills[0]);
  assert.equal(result.documentRecords.get('same').fills[1].colorVariableId, 'color');
  assert.equal(result.touchedSlots.every(slot => slot.index === 1), true);
});

test('binding matches the actual native callback for a single resolved mode; mixed targets deliberately avoid primary-mode color reuse', () => {
  const h = harness(), snapshot = h.snapshot(), expected = new Map();
  const resolver = createVariableResolver({ variables: [h.variable], variableCollections: [h.collection] });
  const start = code.indexOf("      const colorVariableOption = event.target.closest('[data-color-picker-variable-id]');");
  const end = code.indexOf('      const swatch =', start);assert.ok(start > 0 && end > start);
  const env = { ...h.env, variableById: createVariableIdentityMap([h.variable]), variableResolver: resolver,
    variableCollectionById: new Map([['theme', h.collection]]), selectedLocalInspectorTarget: () => null, selectedNode: () => h.doc,
    activeVariableModesForNode: node => resolveActiveVariableModes(node),
    readPaintCollection: (node, collection) => node[collection].map(h.env.clonePaint),
    commitSelectedNodeMutation: fn => { expected.set('document', fn(h.doc));expected.set('local', fn(h.local)); } };
  env.colorPickerCollectionIsSupported = actual('colorPickerCollectionIsSupported', env);
  const button = { dataset: { colorPickerVariableId: 'legacy-color', designCollection: 'fills', designIndex: '0' }, closest: () => null };
  Function('env', 'event', `with(env){${code.slice(start, end)}}`)(env, { target: { closest: () => button } });
  const result = h.plan(snapshot, { kind: 'library-selection', entryType: 'variable', id: 'legacy-color' }, h.options);
  assert.deepEqual(result.documentRecords.get('same'), expected.get('document'));
  assert.equal(expected.get('local').fills[0].color, expected.get('document').fills[0].color, 'old callback resolves once from primary');
  assert.notEqual(result.localRecords.get('same').fills[0].color, expected.get('local').fills[0].color, 'captured local light mode is authoritative');
});

test('detach resolves each captured alias mode or retains its unresolved authored color and other bindings', () => {
  const h = harness();for (const record of [h.doc, h.local]) {
    record.fills[0].colorVariableId = 'legacy-color';record.fills[0].boundVariables.color = { id: 'legacy-color' };
  }
  const result = h.plan(h.snapshot(), { kind: 'detach-variable' }, h.options);assert.ok(result);
  assert.equal(result.documentRecords.get('same').fills[0].colorVariableId, undefined);
  assert.equal(result.localRecords.get('same').fills[0].color, '#112233');
  assert.deepEqual(result.localRecords.get('same').fills[0].boundVariables, { opacity: { id: 'alpha' } });
  h.local.fills[0].colorVariableId = 'missing';h.local.fills[0].boundVariables.color = { id: 'missing' };
  const unresolved = h.plan(h.snapshot(), { kind: 'detach-variable' }, h.options);assert.ok(unresolved);
  assert.equal(unresolved.localRecords.get('same').fills[0].color, h.local.fills[0].color);
});

test('gradient variable color follows the explicit captured stop through the actual native helper', () => {
  const h = harness();for (const record of [h.doc, h.local]) record.fills[0] = { ...paint('#111111'), type: 'GRADIENT_LINEAR',
    gradientStops: [{ position: 0, color: '#111111' }, { position: 1, color: '#222222' }] };
  const result = h.plan(h.snapshot(), { kind: 'bind-variable', variableId: 'color', target: { collection: 'fills', sourceIndex: 0 } },
    { ...h.options, activeGradientStop: 1 });
  const next = result.documentRecords.get('same').fills[0];
  assert.deepEqual(next.gradientStops[0], h.doc.fills[0].gradientStops[0]);assert.equal(next.gradientStops[1].color, '#DDEEFF');
  assert.equal(next.opacity, .37);assert.equal(next.type, 'GRADIENT_LINEAR');
});

test('document style replaces the entire stack using real paintStylePatch and refuses local FILL atomically', () => {
  const h = harness(), command = { kind: 'library-selection', entryType: 'style', id: 'style' };
  assert.equal(h.plan(h.snapshot(), command, h.options), null, 'native local FILL style is unsupported, never a document-only partial result');
  const result = h.plan(h.snapshot(), command, { ...h.options, targets: [h.options.targets[0]] });assert.ok(result);
  const expected = { ...h.doc, ...h.env.paintStylePatch(h.style, 'fills') };
  assert.deepEqual(result.documentRecords.get('same'), expected);assert.equal(result.localRecords.size, 0);
  assert.equal(result.documentRecords.get('same').strokes, h.doc.strokes);
  h.style.fills = [];
  assert.deepEqual(h.plan(h.snapshot(), command, { ...h.options, targets: [h.options.targets[0]] }).documentRecords.get('same').fills, []);
});

test('provider readiness, exact definition ref/version and complete target capability fence the entire plan', () => {
  const h = harness(), command = { kind: 'library-selection', entryType: 'style', id: 'style' }, options = { ...h.options, targets: [h.options.targets[0]] };
  h.style.catalogOnly = true;h.style.applicationStatus = 'unavailable';assert.equal(h.plan(h.snapshot(), command, options), null);
  h.style.applicationStatus = 'ready';const snapshot = h.snapshot();assert.ok(h.plan(snapshot, command, options));
  h.versions.set('style:style', 1);assert.equal(h.plan(snapshot, command, options), null);
  const next = h.snapshot();h.records.set('style:style', copy(h.style));assert.equal(h.plan(next, command, options), null);
  const current = h.snapshot();assert.equal(h.plan({ ...current, sources: current.sources.filter(source => source.owner !== 'style') }, command, options), null);
  h.local.locked = true;assert.equal(h.plan(h.snapshot(), { kind: 'bind-variable', variableId: 'color', target: { collection: 'fills', sourceIndex: 0 } }, h.options), null);
});

test('unknown/non-color definitions, ambiguous aliases, unsupported Stroke and unapproved missing rows reject', () => {
  const h = harness(), command = { kind: 'bind-variable', variableId: 'color', target: { collection: 'fills', sourceIndex: 0 } };
  assert.equal(h.plan(h.snapshot(), { ...command, variableId: 'unknown' }, h.options), null);
  h.variable.resolvedType = 'FLOAT';assert.equal(h.plan(h.snapshot(), command, h.options), null);h.variable.resolvedType = 'COLOR';
  h.records.set('variable:other', { ...copy(h.variable), id: 'other' });
  assert.equal(h.plan(h.snapshot(), { ...command, variableId: 'legacy-color' }, h.options), null);
  assert.equal(h.plan(h.snapshot(), { ...command, target: { collection: 'strokes', sourceIndex: 0 } }, h.options), null);
  h.local.fills = [];assert.equal(h.plan(h.snapshot(), command, h.options), null);
});

test('late resolver retirement/reentry cannot publish or return a partial plan', () => {
  const h = harness(), snapshot = h.snapshot(), command = { kind: 'bind-variable', variableId: 'color', target: { collection: 'fills', sourceIndex: 0 } };
  const resolve = h.native.resolveVariableColor;let reentry;
  h.native.resolveVariableColor = (...args) => { reentry = h.plan(snapshot, command, h.options);return resolve(...args); };
  assert.ok(h.plan(snapshot, command, h.options));assert.equal(reentry, null);
  h.native.resolveVariableColor = (...args) => { const color = resolve(...args);h.retire();return color; };
  assert.equal(h.plan(snapshot, command, h.options), null);assert.equal(h.doc.fills[0].colorVariableId, undefined);
});

test('definition maps feed the existing silent record installer with one whole-batch acknowledgment before publication queue', () => {
  const h = harness(), snapshot = h.snapshot();
  const result = h.plan(snapshot, { kind: 'library-selection', entryType: 'variable', id: 'color' }, h.options), events = [];
  const install = createPaintEditorRecordInstaller({ ...h.native,
    prepare(documents, locals, options) {
      const plan = planInspectorRecords(documents, locals, { currentLocalRecords: [h.local], readDocument: id => h.records.get(`document:${id}`),
        normalizeLocal: value => value, equivalent: documentRecordsEquivalent });
      return plan && options.isCurrent() && options.willWrite(plan.changes) ? plan : null;
    },
    nextVersion: () => '1:0:0',
    install(plan, options) {
      events.push('silent-install');assert.equal(options.deferPublication, true);
      for (const change of plan.changes) { h.records.set(key(change), change.record);h.versions.set(key(change), 1); }
      return options.acknowledge();
    }, installed() { events.push('queue-publication'); },
  });
  assert.equal(install(snapshot, result, { isCurrent: () => true,
    willWrite(next) { events.push('preflight');assert.equal(next.sources.filter(value => value.version === '1:0:0').length, 2);return true; },
    acknowledge() { events.push('acknowledge');return true; }, acceptUnchanged() { throw Error('not unchanged'); } }, { kind: 'command' }), true);
  assert.deepEqual(events, ['preflight', 'silent-install', 'acknowledge', 'queue-publication']);
});

function providerHarness(options = {}) {
  const catalog = mergeProviderFillStyleCatalogs({}).providerFillStyles;
  const providers = [catalog.find(style => style.applicationStatus === 'ready' && style.fills.length === 2),
    catalog.find(style => style.definitionStatus === 'missing-image-resource')];
  let stylePorts, commands, reader, captured;
  const h = createRecordPaintTestHarness({ ...options, engineFactory({ native, engine, environment }) {
    const env = environment.env;
    env.styleNodeByRef = new Map(providers.map(style => [style.id, style]));
    for (const name of ['styleRefLookupKey', 'resolveStyleNode', 'clonePaintList', 'styleRefForNode', 'paintStylePatch']) env[name] = actual(name, env);
    stylePorts = createInspectorPaintStyleSources({ localStyleNodes: () => [], readProviderStyles: () => providers,
      resolveStyleNode: env.resolveStyleNode, readDocumentVersion: () => 0, identity: env.contextMenuIdentity });
    const readSource = (owner, id, context) => {
      if (owner !== 'style') return native.readSource(owner, id, context);
      const record = stylePorts.readStyle(id), version = record && stylePorts.readStyleVersion(id, record);
      return record && version ? { owner, id, record, version } : null;
    };
    reader = { readSource, readSlot: native.readSlot };
    return createRecordPaintEditorEngine({ native: { ...native, readSource }, engine: { ...engine,
      capture: { ...engine.capture, readSource,
        resolveTarget(request, context) {
          const target = engine.capture.resolveTarget(request, context), styles = stylePorts.readCatalogStyles();
          return target && styles && { ...target, sources: [...target.sources, ...styles.map(style => readSource('style', style.id, context))] };
        },
      },
      createCommands({ planRecords, install }) {
        const plan = createInspectorPaintDefinitionPlan({ ...native, ...reader, planRecords,
          variableResolvedType: () => 'COLOR', paintWithColor: () => assert.fail('style command is not a scalar color command'),
          resolveVariableColor: () => assert.fail('style command is not a variable command'),
          canApply: (_snapshot, source) => source.record.locked !== true, paintStylePatch: env.paintStylePatch });
        commands = { 'open-definition': createInspectorPaintProviderDefinitionCommand(reader),
          'library-selection'(snapshot, _target, command, protocol) {
            captured = snapshot;
            const targets = snapshot.slots.map(({ owner, id }) => ({ owner, id }));
            const result = plan(snapshot, command, { isCurrent: protocol.isCurrent, targets });
            return result && (result.changed ? install(snapshot, result, protocol, { kind: 'command' }) : protocol.acceptUnchanged());
          } };
        return commands;
      },
    } });
  } });
  return { ...h, providers, stylePorts, reader, commands, captured: () => captured };
}

test('actual ready provider whole stack installs through captured record gestures with one complete native Undo/Redo', () => {
  const h = providerHarness(), before = h.records(), provider = h.providers[0], originalDefinition = copy(provider);
  h.open();assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id: provider.id }), true);
  const after = h.records();assert.equal(h.count(), 1);assert.equal(h.engine.interaction(), null);
  assert.deepEqual(after.documents[0], { ...before.documents[0], ...h.env.paintStylePatch(provider, 'fills') });
  assert.deepEqual(after.locals, before.locals);assert.deepEqual(provider, originalDefinition);
  assert.equal(h.captured().sources.find(value => value.id === provider.id).record, provider);
  assert.equal(h.calls.persist.length, 1);
  for (let cycle = 0; cycle < 2; cycle++) {
    assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  }
  assert.deepEqual(h.calls.reports, []);
});

test('provider apply refuses preview-only, missing, replaced and revised definitions without partial history or records', () => {
  for (const mutate of [h => h.providers.splice(0, 1), h => {
    h.providers[0] = copy(h.providers[0]);h.env.styleNodeByRef.set(h.providers[0].id, h.providers[0]);
  }, h => { h.providers[0].version = 'catalog:new-revision'; }]) {
    const h = providerHarness(), before = h.records(), id = h.providers[0].id;
    h.open();mutate(h);
    assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id }), false);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.persist.length, 0);
  }
  for (const options of [{}, { local: true }, { mixed: true }]) {
    const h = providerHarness(options), before = h.records();h.open();
    const id = options.local || options.mixed ? h.providers[0].id : h.providers[1].id;
    assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id }), false);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  }
});

test('captured provider details accept an unchanged read-only command without paint/history or ready-apply permission', () => {
  const h = providerHarness(), before = h.records(), id = h.providers[1].id;
  h.open();assert.equal(h.ui().execute({ kind: 'open-definition', entryType: 'style', id }), true);
  assert.equal(h.ui().ui.providerStyleViewerId, id);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.persist.length, 0);
  assert.equal(h.ui().execute({ kind: 'library-selection', entryType: 'style', id }), false);
  assert.equal(h.ui().execute({ kind: 'edit-definition', entryType: 'style', id }), false);
  assert.equal(h.ui().execute({ kind: 'open-definition', entryType: 'variable', id }), false);
});

test('provider detail command rejects stale closure, false acknowledgement and reentry; readonly inspection remains allowed', () => {
  const h = harness();h.style.catalogOnly = true;h.style.applicationStatus = 'preview-only';
  const snapshot = h.snapshot();snapshot.context = { ...snapshot.context, editable: false };
  const command = { kind: 'open-definition', entryType: 'style', id: h.style.id };
  const open = createInspectorPaintProviderDefinitionCommand(h.native);
  let acknowledgements = 0;
  const protocol = { isCurrent: () => true, acceptUnchanged: () => { acknowledgements++;return true; } };
  assert.deepEqual(open(snapshot, snapshot.request, command, protocol), { accepted: true, ui: { providerStyleViewerId: h.style.id } });
  assert.equal(open(snapshot, snapshot.request, command, { ...protocol, acceptUnchanged: () => false }), false);
  assert.equal(open(snapshot, snapshot.request, command, { ...protocol, acceptUnchanged() {
    assert.equal(open(snapshot, snapshot.request, command, protocol), false);h.versions.set('style:style', 1);return true;
  } }), false);
  assert.equal(open(snapshot, snapshot.request, command, protocol), false);
  assert.equal(acknowledgements, 1);
});
