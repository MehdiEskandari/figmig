import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { parseTypographyMetricInput, stepTypographyMetricInput } from './viewer-app/inspector-typography-values.js';
import { createInspectorTypographyReactAdapter } from './viewer-app/inspector-typography-react-adapter.js';
import { createInspectorRecordTransaction } from './viewer-app/inspector-record-transaction.js';
import { parseTypographySettingsInput, stepTypographySettingsInput, typographySettingsChoiceAllowed, nodeWithTypographySettingsChoice } from './viewer-app/inspector-typography-settings.js';
import { nodeWithTypographyNumberVariable, typographyNumberVariableChoiceAllowed, nodeWithTypographyFontStyleVariable, readTypographyFontStyleVariables, typographyVariableChoiceAllowed, TYPOGRAPHY_PICKER_VARIABLE_PROPERTIES } from './viewer-app/inspector-typography-variables.js';
import { applyTypographyDraftToLocalTextRecord } from './viewer-app/typography-mutation-utils.js';
import { figmaIconMarkup } from './viewer-app/figma-icon-markup.js';
import { readTypographyStyleCatalog } from './viewer-app/inspector-typography-styles.js';

const { outputFiles } = await build({ stdin: { contents: `
export * from './src/features/inspector-typography/store';
export * from './src/features/inspector-typography/pointer-gesture';
export * from './src/components/atoms/InspectorTypographyField';
export * from './src/components/organisms/InspectorTypographySection';
export * from './src/components/atoms/InspectorTypographySettingField';
export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';`,
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const ui = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const fields = () => Object.fromEntries(['fontSize', 'lineHeight', 'letterSpacing'].map(property => [property,
  { property, editorValue: property === 'fontSize' ? '16' : property === 'lineHeight' ? '24px' : '0%',
    display: property === 'fontSize' ? '16' : property === 'lineHeight' ? '24' : '0%', value: 16, binding: null }]));
const snapshot = () => ({ presentation: { variant: 'single', family: 'Arial <safe>', missingFont: false, fontStyle: 'Regular', fontStyleBindingId: '',
  style: null, fields: fields(), horizontal: 'LEFT', vertical: 'TOP', textOnPath: false, pathFlipped: false }, menuId: '' });
function harness({ store = ui.createInspectorTypographyStore(), editable = true } = {}) {
  const scope = { scopeKey: 'source:actor', pageId: 'page', selectionKey: 'text:a', available: true, editable }, calls = [];
  let view = snapshot(), sequence = 0;
  const engine = { context: () => ({ ...scope }), read: () => view,
    parse: parseTypographyMetricInput, step: stepTypographyMetricInput,
    begin: (property, kind, operation) => { calls.push(['begin', property, kind, operation]); return `token:${++sequence}`; },
    preview: (token, value, operation) => { calls.push(['preview', token, value, operation]); return true; },
    finish: (token, phase, operation) => { calls.push(['finish', token, phase, operation]); return true; },
    execute: (command, operation) => { calls.push(['execute', command, operation]); return true; } };
  store.getState().connect(engine);
  return { store, scope, engine, calls, setView(value) { view = value; }, state: () => store.getState(), dispose: () => store.getState().disconnect() };
}
const fontAnchor = { left: 1100, right: 1200, top: 200, bottom: 224, inspectorLeft: 1000 };
function stylesHarness({ editable = true } = {}) {
  const h = harness({ editable }); let current = true, next = 0;
  const catalog = readTypographyStyleCatalog({ styles: [{ id: 'style', name: 'Type/Primary', fontSize: 20, lineHeight: 30 },
    { id: 'unavailable', name: 'Unavailable', catalogOnly: true }] });
  h.engine.styles = {
    open(op) { h.calls.push(['style-open', op]); return `style:${++next}`; }, current: (token, op) => current && op.isCurrent(),
    read: (token, query) => ({ ...catalog, rows: catalog.rows.filter(row => row.fullName.toLowerCase().includes(query.toLowerCase())) }),
    choose(token, id, kind, op) { assert.equal(h.state().styles, null); h.calls.push(['style-choose', token, id, kind]); return op.isCurrent(); },
    create(token, metadata, op) { assert.equal(h.state().styles, null); h.calls.push(['style-create', metadata]); return op.isCurrent(); },
    edit(token, id, placement, op) { assert.equal(h.state().styles, null); h.calls.push(['style-edit', id, placement]); return op.isCurrent(); },
    library: () => true, close(token) { h.calls.push(['style-close', token]); },
  };
  return { ...h, retire() { current = false; } };
}
test('Text style inspection and create cancellation are UI-only; accepted choices use only offered identities', () => {
  const h = stylesHarness();
  try {
    assert.equal(h.state().openStyles('typography-apply-styles', fontAnchor), true); const sequence = h.state().styles.sequence;
    h.state().searchStyles('primary', sequence); assert.equal(h.state().styles.catalog.rows.length, 1);
    h.state().styleForm(true, sequence); h.state().styleDraft('name', 'Draft', sequence);
    assert.equal(h.state().chooseStyle('style', 'style', sequence), false); h.state().styleForm(false, sequence);
    assert.equal(h.state().chooseStyle('foreign', 'style', sequence), false);
    assert.equal(h.calls.some(row => ['begin', 'preview', 'style-choose', 'style-create'].includes(row[0])), false);
    assert.equal(h.state().chooseStyle('style', 'style', sequence), true); assert.equal(h.state().styles, null);
    assert.equal(h.calls.filter(row => row[0] === 'style-choose').length, 1);
  } finally { h.dispose(); }
});
test('Style readonly, unavailable, stale selection and resource leases reject every mutation', () => {
  for (const kind of ['readonly', 'unavailable', 'selection', 'resource']) {
    const h = stylesHarness({ editable: kind !== 'readonly' });
    try {
      h.state().openStyles('typography-style-pill', fontAnchor); const sequence = h.state().styles.sequence;
      if (kind === 'selection') { h.scope.selectionKey = 'text:b'; h.state().publish(); }
      if (kind === 'resource') { h.retire(); h.state().publish(); }
      assert.equal(h.state().chooseStyle(kind === 'unavailable' ? 'unavailable' : 'style', 'style', sequence), false);
      assert.equal(h.state().editStyle(kind === 'unavailable' ? 'unavailable' : 'style', { left: 400, bottom: 500 }, sequence), false);
      assert.equal(h.state().createStyle(sequence), false);
      assert.equal(h.calls.some(row => ['style-choose', 'style-create', 'style-edit', 'begin', 'preview'].includes(row[0])), false);
    } finally { h.dispose(); }
  }
});
test('a reentrant native Style read cannot publish its old catalog or close the successor lease', () => {
  const h = stylesHarness(); let first = true;
  const read = h.engine.styles.read;
  h.engine.styles.read = (token, query, op) => {
    if (first) { first = false; h.scope.selectionKey = 'text:successor'; h.state().publish(); h.state().openStyles('typography-style-pill', fontAnchor); }
    return read(token, query, op);
  };
  try {
    assert.equal(h.state().openStyles('typography-apply-styles', fontAnchor), false);
    assert.equal(h.state().styles.trigger, 'typography-style-pill'); assert.equal(h.state().stylesCurrent(h.state().styles.sequence), true);
    assert.equal(h.calls.some(row => row[0] === 'style-close' && row[1] === 'style:2'), false);
  } finally { h.dispose(); }
});
test('Style creation and Edit handoff use detached metadata and primitive placement with one lease retirement', () => {
  const h = stylesHarness();
  try {
    h.state().openStyles('typography-apply-styles', fontAnchor); let sequence = h.state().styles.sequence;
    h.state().styleForm(true, sequence); assert.equal(h.state().createStyle(sequence), false);
    h.state().styleDraft('name', ' Type / Body ', sequence); h.state().styleDraft('description', ' Description ', sequence);
    assert.equal(h.state().createStyle(sequence), true); assert.deepEqual(h.calls.find(row => row[0] === 'style-create')[1], { name: 'Type / Body', description: 'Description' });
    h.state().openStyles('typography-style-pill', fontAnchor); sequence = h.state().styles.sequence;
    assert.equal(h.state().editStyle('style', { left: NaN, bottom: 700 }, sequence), false);
    assert.equal(h.state().editStyle('style', { left: 400, bottom: 700 }, sequence), true);
    assert.equal(h.calls.filter(row => row[0] === 'style-close').length, 2);
  } finally { h.dispose(); }
});
function nativeTypographyPortSource(source, name) {
  const matches = [], pending = [parseAst(source)];
  while (pending.length) {
    const node = pending.pop(); if (!node || typeof node !== 'object') continue;
    if (node.type === 'CallExpression' && node.callee?.name === 'createInspectorTypographyReactAdapter') {
      const property = node.arguments[0]?.properties?.find(entry => entry.key?.name === name);
      if (property?.value?.type === 'ObjectExpression') matches.push(source.slice(property.value.start, property.value.end));
    }
    for (const value of Object.values(node)) { if (Array.isArray(value)) pending.push(...value); else if (value && typeof value === 'object') pending.push(value); }
  }
  assert.equal(matches.length, 1, `Expected one installed Typography ${name} port`); return matches[0];
}
test('the installed Text styles port fences captured targets and offered definition identity/signature before native commands', async () => {
  const source = await readFile(new URL('./viewer-app.js', import.meta.url), 'utf8');
  let editable = true, current = true, record = { id: 'text' }, version = 0;
  const style = { id: 'primary', styleType: 'TEXT', name: 'Type/Primary', fontSize: 20, lineHeight: 30 };
  const definitions = [style], nodes = new Map([[style.id, style]]), calls = [];
  const operation = { isCurrent: () => current }, selection = { entries: [{ owner: 'document', sourceId: 'text' }] };
  const context = vm.createContext({ inspectorTypographyStyleMenu: null, inspectorTypographyStyleSequence: 0, inspectorTypographyStyleEditorOperation: null,
    state: {}, nodeById: nodes, TEXT_STYLE_PRESETS: [],
    localStyleNodes: () => definitions.filter(row => !row.isSoftDeleted), getInspectorTypographyContext: () => ({ editable }),
    renderDesignFlyouts() {}, readInspectorTypographySelection: () => ({ selection, node: record }),
    currentPage: () => ({}), currentPageMixedHierarchy: () => ({}), autoLayoutInfo: () => null,
    readInspectorPositionTarget: () => ({ record, version }), captureInspectorLayoutTargets: () => [{ owner: 'document', id: record.id, record, version }],
    getTypographySectionRenderer: () => ({ readTypographyStyles: (node, options) => readTypographyStyleCatalog({ styles: definitions, ...options }) }),
    inspectorTypographyTransactions: { begin(property) { calls.push(['begin', JSON.parse(JSON.stringify(property))]); return 'transaction'; },
      preview(token, value) { calls.push(['preview', value]); return true; }, finish(token, phase) { calls.push(['finish', phase]); } },
    createDocumentStyleFromSelection(kind, collection, options) { calls.push(['create', kind, options.name, options.description, options.isCurrent()]); return 'new-style'; },
    openTextStyleEditor(style, trigger, options) { assert.equal(trigger, null); calls.push(['edit', style.id, JSON.parse(JSON.stringify(options))]); return true; },
    closeTextStyleEditor() {}, flashToolHint() {} });
  for (const name of ['inspectorTypographyStyleMenuCurrent', 'inspectorTypographyStyleResourceCurrent']) vm.runInContext(viewerFunctionSource(source, name), context);
  vm.runInContext(`globalThis.styles = (${nativeTypographyPortSource(source, 'styles')})`, context);
  const token = context.styles.open(operation); assert.ok(token); context.styles.read(token, '', operation);
  style.fontSize = 99; assert.equal(context.styles.choose(token, style.id, 'style', operation), false); style.fontSize = 20;
  nodes.set(style.id, { ...style }); assert.equal(context.styles.choose(token, style.id, 'style', operation), false); nodes.set(style.id, style);
  style.isSoftDeleted = true; assert.equal(context.styles.choose(token, style.id, 'style', operation), false); delete style.isSoftDeleted;
  editable = false; assert.equal(context.styles.choose(token, style.id, 'style', operation), false);
  assert.equal(context.styles.create(token, { name: 'Body', description: '' }, operation), false); editable = true;
  assert.equal(context.styles.choose(token, 'foreign', 'style', operation), false); assert.equal(calls.length, 0);
  assert.equal(context.styles.choose(token, style.id, 'style', operation), true);
  assert.deepEqual(calls, [['begin', { action: 'apply-typography-style', id: style.id, kind: 'style' }], ['preview', 1], ['finish', 'commit']]); calls.length = 0;
  assert.equal(context.styles.create(token, { name: 'Body', description: 'Native metadata' }, operation), true);
  assert.equal(context.styles.edit(token, style.id, { left: 400, bottom: 700 }, operation), true);
  assert.deepEqual(calls, [['create', 'TEXT', 'Body', 'Native metadata', true], ['edit', style.id, { source: 'typography-react-picker', anchorRect: { left: 400, bottom: 700 } }]]);
  version++; assert.equal(context.styles.current(token, operation), false); assert.equal(context.styles.choose(token, style.id, 'style', operation), false);
  current = false; assert.equal(context.styles.open(operation), null);
});
test('native ordinary Style menu entry points route to Atomic UI while range, unavailable and unrelated consumers retain their native owner', async () => {
  const source = await readFile(new URL('./viewer-app.js', import.meta.url), 'utf8'), calls = [];
  let available = true, canMount = true;
  const trigger = { dataset: { designMenuTrigger: 'typography-style-pill' }, getBoundingClientRect: () => ({ left: 1200, right: 1400, top: 300, bottom: 324 }) };
  const context = vm.createContext({ window: { FigmigEditorUI: { openInspectorTypographyStyles: (id, anchor) => { calls.push([id, JSON.parse(JSON.stringify(anchor))]); return true; } } },
    el: { inspectorBody: { querySelector: () => trigger, getBoundingClientRect: () => ({ left: 1199 }) } },
    isTextDesignSelection: node => node.type === 'TEXT', inspectorTypographyCanMount: () => canMount, getInspectorTypographyContext: () => ({ available }) });
  vm.runInContext(viewerFunctionSource(source, 'openAtomicTypographyStylePicker'), context);
  assert.equal(context.openAtomicTypographyStylePicker('typography-apply-styles', { type: 'TEXT' }), true);
  assert.deepEqual(calls, [['typography-style-pill', { left: 1200, right: 1400, top: 300, bottom: 324, inspectorLeft: 1199 }]]); calls.length = 0;
  canMount = false; assert.equal(context.openAtomicTypographyStylePicker('typography-apply-styles', { type: 'TEXT' }), null); canMount = true;
  available = false; assert.equal(context.openAtomicTypographyStylePicker('typography-style-pill', { type: 'TEXT' }), null); available = true;
  for (const [id, node] of [['other', { type: 'TEXT' }], ['typography-style-pill', { type: 'FRAME' }], ['typography-style-pill', null]])
    assert.equal(context.openAtomicTypographyStylePicker(id, node), null);
  assert.equal(calls.length, 0);
});
test('the installed font catalog open/close never starts a native edit; only an owned accepted choice creates the transaction', async () => {
  const source = await readFile(new URL('./viewer-app.js', import.meta.url), 'utf8');
  let editable = true, current = true, record = { id: 'a', fontFamily: 'Arial' }, version = 0;
  const calls = [], operation = { isCurrent: () => current }, selection = { entries: [{ owner: 'document', sourceId: 'a' }] };
  const context = vm.createContext({ inspectorTypographyFontMenu: null, inspectorTypographyFontSequence: 0, state: {},
    renderDesignFlyouts: () => calls.push('render'), readInspectorTypographySelection: () => ({ selection, node: record }),
    getInspectorTypographyContext: () => ({ editable }), currentPage: () => ({}), currentPageMixedHierarchy: () => ({}), autoLayoutInfo: () => null,
    readInspectorPositionTarget: () => ({ record, version }), captureInspectorLayoutTargets: () => [{ owner: 'document', id: 'a', record, version }],
    getTypographySectionRenderer: () => ({ readTypographyFontFamilies: () => ['Arial', 'Inter'], readTypographyFontStyles: () => [{ value: 'Regular' }, { value: 'Bold' }] }),
    inspectorTypographyTransactions: { begin: property => { calls.push(['begin', property]); return 'real-transaction'; },
      preview: (token, value) => { calls.push(['preview', token, value]); return true; }, finish: (token, phase) => calls.push(['finish', token, phase]) } });
  vm.runInContext(`globalThis.fonts = (${nativeTypographyPortSource(source, 'fonts')})`, context);
  let token = context.fonts.open('family', operation); assert.ok(token); assert.equal(context.fonts.current(token, operation), true);
  context.fonts.close(token, operation); assert.equal(calls.some(call => Array.isArray(call)), false);
  token = context.fonts.open('family', operation); assert.equal(context.fonts.choose(token, 'unknown', operation), false);
  assert.equal(context.fonts.choose(token, 'Inter', operation), true);
  assert.deepEqual(calls.filter(Array.isArray), [['begin', 'fontFamily'], ['preview', 'real-transaction', 'Inter'], ['finish', 'real-transaction', 'commit']]);
  calls.length = 0; editable = false; token = context.fonts.open('style', operation); assert.ok(token);
  assert.equal(context.fonts.choose(token, 'Bold', operation), false); assert.equal(calls.some(Array.isArray), false);
  record = { ...record }; version++; assert.equal(context.fonts.current(token, operation), false); current = false;
  assert.equal(context.fonts.open('family', operation), null);
});
function variableHarness(options) {
  const h = harness(options); let current = true, serial = 0;
  h.engine.variables = {
    open(property, op) { h.calls.push(['variable-open', property, op]); return `variables:${++serial}`; }, current: () => current,
    read(token, query) { return { activeId: '', sets: [{ id: 'ALL_LIBRARIES', label: 'All libraries' }, { id: 'CREATED_IN_FILE', label: 'Created in this file' }, { id: 'LIBRARY_IOS_27', label: 'iOS and iPadOS 27' }],
      rows: query.set.startsWith('LIBRARY_') ? [] : [{ id: 'size', name: 'Type / Size', leaf: 'Size', collection: 'Type', value: '24', selected: false },
        { id: 'size-large', name: 'Type / Size large', leaf: 'Size large', collection: 'Type', value: '32', selected: false }].filter(row => row.name.toLowerCase().includes(query.query.toLowerCase())) }; },
    choose(token, id, op) { h.calls.push(['variable-choose', token, id, op]); assert.equal(h.state().variables, null); h.state().publish(); return true; },
    create(token, op) { h.calls.push(['variable-create', token, op]); assert.equal(h.state().variables, null); return true; },
    close(token, op) { h.calls.push(['variable-close', token, op]); },
  };
  return { ...h, retireRecords() { current = false; } };
}
test('font variable catalog preserves native folders, sort, scope and unavailable bound rows without exposing definitions', () => {
  const collections = [{ id: 'type', name: 'Tokens / Typography', sourceLibraryName: 'Design' }];
  const variables = [
    { id: 'bold', name: 'Type / Bold', resolvedType: 'STRING', collectionId: 'type', sortPosition: '1', values: [{ value: { stringValue: 'Bold' } }], privateRecord: { secret: true } },
    { id: 'unpublished', name: 'Type / Unpublished', resolvedType: 'STRING', collectionId: 'type', isPublishable: false, values: [{ value: 'Italic' }] },
    { id: 'scoped', name: 'Type / Scoped', resolvedType: 'STRING', collectionId: 'type', scopes: ['FONT_FAMILY'], values: [{ value: 'Arial' }] },
    { id: 'number', name: 'Type / Number', resolvedType: 'FLOAT', collectionId: 'type', values: [{ value: 700 }] },
    { id: 'deleted', name: 'Type / Deleted', resolvedType: 'STRING', collectionId: 'type', isSoftDeleted: true, values: [{ value: 'Italic' }] },
  ];
  const catalog = readTypographyFontStyleVariables({ fontStyleVariableId: 'unpublished' }, variables, collections);
  assert.deepEqual(catalog.rows.map(row => row.id), ['unpublished', 'bold']);
  assert.equal(catalog.rows[0].selected && catalog.rows[0].unavailable, true);
  assert.equal(catalog.rows[1].folder, 'Type '); assert.equal(catalog.rows[1].collection, 'Design / Tokens / Typography');
  assert.equal(catalog.rows[1].value, 'Bold'); assert.equal('variable' in catalog.rows[1] || 'privateRecord' in catalog.rows[1], false);
  variables[0].name = 'Foreign replacement'; assert.equal(catalog.rows[1].name, 'Type / Bold'); assert.equal(Object.isFrozen(catalog.rows[1]), true);
  assert.equal(readTypographyFontStyleVariables({}, variables, collections, { set: 'IOS_27' }).rows.length, 0);
});
test('font alias mutation and local ingress preserve complete unrelated bindings; a direct style change detaches only Font style', () => {
  const unrelated = { field: 'FUTURE', value: { aliasId: 'other' }, privateBinding: 9 };
  const record = { id: 'local', kind: 'text', text: 'A', fontStyle: 'Regular', fontWeight: 400, privateData: { retained: true },
    variableBindings: [unrelated], x: 50, y: 80, width: 90, height: 20 };
  const bound = nodeWithTypographyFontStyleVariable({ ...record, sourceLocalObjectId: record.id }, { id: 'bold', value: 'Bold' });
  assert.equal(bound.fontStyle, 'Bold'); assert.equal(bound.fontWeight, 700); assert.equal(record.fontWeight, 400);
  assert.equal(bound.fontStyleVariableId, 'bold'); assert.equal(bound.boundFontStyleVariableId, 'bold');
  assert.deepEqual(bound.variableBindings[0], unrelated);
  const local = applyTypographyDraftToLocalTextRecord(record, bound);
  assert.equal(local.fontStyleVariableId, 'bold'); assert.equal(local.variableBindings[1].value.aliasId, 'bold');
  assert.equal(local.privateData, record.privateData); assert.equal(local.x, record.x); assert.equal('sourceLocalObjectId' in local, false);
  const partialMetric = applyTypographyDraftToLocalTextRecord(local, { fontSize: 24 });
  assert.equal(partialMetric.fontStyleVariableId, 'bold'); assert.deepEqual(partialMetric.variableBindings, local.variableBindings);
  const detached = applyTypographyDraftToLocalTextRecord(local, nodeWithTypographyFontStyleVariable(bound, { value: 'Italic' }));
  assert.equal(detached.fontStyle, 'Italic'); assert.equal(detached.fontWeight, 400); assert.equal('fontStyleVariableId' in detached, false);
  assert.deepEqual(detached.variableBindings, [unrelated]); assert.equal(typographyVariableChoiceAllowed({ action: 'bind-typography-font-style-variable', property: 'fontSize', id: 'bold' }), false);
});
test('the shared typed font-variable menu retains search and blocks unavailable, readonly and retired resource choices', () => {
  const h = variableHarness();
  h.engine.variables.read = (_, query) => ({ activeId: 'missing', sets: [{ id: 'ALL_LIBRARIES', label: 'All libraries' }, { id: 'LOCAL_FILE', label: 'Created in this file' }],
    rows: [{ id: 'missing', leaf: 'Unavailable', name: 'Type / Unavailable', folder: 'Type', collection: 'Tokens', value: 'Bold', selected: true, unavailable: true },
      { id: 'bold', leaf: 'Bold', name: 'Type / Bold', folder: 'Type', collection: 'Tokens', value: 'Bold', selected: false }].filter(row => row.name.toLowerCase().includes(query.query.toLowerCase())) });
  try {
    assert.equal(h.state().openVariables('fontStyle', fontAnchor, { width: 1440, height: 1000 }), true);
    const sequence = h.state().variables.sequence;
    assert.equal(h.state().chooseVariable('missing', sequence), false); assert.equal(h.state().variables.property, 'fontStyle');
    h.state().searchVariables('bold', sequence); assert.equal(h.state().variables.query, 'bold');
    const searched = h.state().variables;
    assert.equal(searched.top + ui.typographyPickerHeight(searched.property, searched.catalog, searched.query, 1000), 984);
    h.state().moveVariables(20, 30, sequence); assert.equal(h.state().variables.top, searched.top);
    assert.equal(h.state().chooseVariable('bold', sequence), true); assert.equal(h.state().variables, null);
    assert.equal(h.calls.filter(call => call[0] === 'variable-choose').length, 1);
    h.state().openVariables('fontStyle', fontAnchor, { width: 1440, height: 1000 }); const obsolete = h.state().variables.sequence;
    h.scope.selectionKey = 'foreign'; h.state().publish(); assert.equal(h.state().variables, null); assert.equal(h.state().chooseVariable('bold', obsolete), false);
    h.scope.editable = false; h.state().publish(); h.state().openVariables('fontStyle', fontAnchor, { width: 1440, height: 1000 });
    assert.equal(h.state().chooseVariable('bold', h.state().variables.sequence), false);
  } finally { h.dispose(); }
});
test('the installed shared port offers the native String catalog and accepts owned alias choices without an opening record preview', async () => {
  const source = await readFile(new URL('./viewer-app.js', import.meta.url), 'utf8');
  let record = { id: 'text', type: 'TEXT', fontStyle: 'Regular' }, version = 0, editable = true, resolved = 'Bold';
  const variable = { id: 'bold', collectionId: 'type', resolvedType: 'STRING' }, collection = { id: 'type' }, calls = [];
  const operation = { isCurrent: () => true }, selection = { isMulti: false, entries: [{ owner: 'document', sourceId: 'text' }] };
  const context = vm.createContext({ state: {}, inspectorTypographyVariableMenu: null, inspectorTypographyVariableSequence: 0,
    TYPOGRAPHY_PICKER_VARIABLE_PROPERTIES, renderDesignFlyouts: () => {}, isTextDesignSelection: () => true,
    readInspectorTypographySelection: () => ({ selection, node: record }), getInspectorTypographyContext: () => ({ editable }),
    currentPage: () => ({}), currentPageMixedHierarchy: () => ({}), autoLayoutInfo: () => null,
    readInspectorPositionTarget: () => ({ record, version }), captureInspectorLayoutTargets: () => [{ owner: 'document', id: 'text', record, version }],
    variableById: new Map([['bold', variable]]), variableCollectionById: new Map([['type', collection]]),
    variableResolvedType: value => value.resolvedType, variableDefinitionAvailableForBinding: () => true,
    activeVariableModesForNode: () => ({}), resolvedVariableBindingScalar: () => resolved,
    typographyVariableBindingForProperty: () => null, fontStyleVariableBindingId: node => node.fontStyleVariableId || '',
    getTypographySectionRenderer: () => ({ readTypographyFontStyleVariables: () => ({ activeId: '', sets: [], rows: [{ id: 'bold', unavailable: false }] }) }),
    inspectorTypographyTransactions: { begin: command => { calls.push(['begin', { ...command }]); return 'transaction'; },
      preview: (token, value) => { calls.push(['preview', token, value]); return true; }, finish: (token, phase) => calls.push(['finish', token, phase]) } });
  vm.runInContext(`${viewerFunctionSource(source, 'inspectorTypographyVariableMenuCurrent')}\n${viewerFunctionSource(source, 'inspectorTypographyVariableResourceCurrent')}\nglobalThis.variables = (${nativeTypographyPortSource(source, 'variables')})`, context);
  let token = context.variables.open('fontStyle', operation); assert.ok(token); assert.equal(calls.length, 0);
  context.variables.read(token, { property: 'fontStyle', query: '', set: 'ALL_LIBRARIES' }, operation);
  resolved = 'Italic'; assert.equal(context.variables.choose(token, 'bold', operation), false); assert.equal(calls.length, 0); resolved = 'Bold';
  assert.equal(context.variables.choose(token, 'bold', operation), true);
  assert.deepEqual(calls, [['begin', { action: 'bind-typography-font-style-variable', property: 'fontStyle', id: 'bold' }], ['preview', 'transaction', 1], ['finish', 'transaction', 'commit']]);
  calls.length = 0; record = { ...record, fontStyleVariableId: 'bold' }; version++;
  token = context.variables.open('fontStyle', operation); context.variables.read(token, { property: 'fontStyle' }, operation);
  assert.equal(context.variables.choose(token, 'bold', operation), true); assert.equal(calls.length, 0);
  editable = false; token = context.variables.open('fontStyle', operation); assert.ok(token);
  context.variables.read(token, { property: 'fontStyle' }, operation); assert.equal(context.variables.choose(token, 'bold', operation), false);
});
test('the shared native and Atomic String glyph retains the exact previous SVG geometry and markup', () => {
  const previous = "<svg width=\"24\" height=\"24\" fill=\"none\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"var(--fpl-icon-color, var(--color-icon, currentColor))\" fill-rule=\"evenodd\" d=\"M8 7h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1M6 8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zm3.5 1a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 1 0V10h1.5v4H11a.5.5 0 0 0 0 1h2a.5.5 0 0 0 0-1h-.5v-4H14v.5a.5.5 0 0 0 1 0v-1a.5.5 0 0 0-.5-.5z\" clip-rule=\"evenodd\"></path></svg>";
  assert.equal(figmaIconMarkup('variableString'), previous);
});
test('number binding changes only its authored fields and preserves other bindings, geometry and private data', () => {
  const node = { id: 'a', type: 'TEXT', fontSize: 16, text: 'A', lineHeight: 125, lineHeightUnit: 'PERCENT', lineHeightPercent: 125,
    localTransform: { m02: 30 }, privateData: { retained: true }, variableBindings: [{ field: 'FONT_SIZE', value: { aliasId: 'old-size' } },
      { field: 'FUTURE_FIELD', value: { aliasId: 'future' }, privateBinding: 7 }] };
  const next = nodeWithTypographyNumberVariable(node, 'fontSize', { id: 'size', resolvedType: 'FLOAT', value: 24 });
  assert.equal(next.fontSize, 24); assert.equal(node.fontSize, 16); assert.equal(next.localTransform, node.localTransform); assert.equal(next.privateData, node.privateData);
  assert.deepEqual(next.variableBindings, [node.variableBindings[1], { field: 'FONT_SIZE', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'size' } }]);
  const height = nodeWithTypographyNumberVariable(next, 'lineHeight', { id: 'height', value: 150 });
  assert.equal(height.lineHeightUnit, 'PIXELS'); assert.equal(height.lineHeight, 150);
  assert.equal(nodeWithTypographyNumberVariable(height, 'fontSize', { value: 24 }).variableBindings.some(row => row.field === 'FONT_SIZE'), false);
  assert.equal(typographyNumberVariableChoiceAllowed({ action: 'bind-typography-number-variable', property: 'text', id: 'size' }), false);
  const local = { ...node, sourceLocalObjectId: 'local' }; assert.equal(nodeWithTypographyNumberVariable(local, 'fontSize', { id: 'size', value: 24 }), local);
});
test('numeric variable search/filter retains one private lease, and selecting retires UI before native publication', () => {
  const h = variableHarness();
  try {
    assert.equal(h.state().openVariables('fontSize', fontAnchor, { width: 1440, height: 1000 }), true); const sequence = h.state().variables.sequence;
    h.state().searchVariables('size large', sequence); assert.equal(h.state().variables.catalog.rows.length, 1);
    h.state().chooseVariableSet('LIBRARY_IOS_27', sequence); assert.equal(h.state().variables.catalog.rows.length, 0);
    assert.equal(h.state().chooseVariable('size', sequence), false);
    h.state().chooseVariableSet('CREATED_IN_FILE', sequence); assert.equal(h.state().variables.query, 'size large');
    assert.equal(h.state().chooseVariable('size-large', sequence), true); assert.equal(h.state().variables, null);
    assert.equal(h.calls.filter(call => call[0] === 'variable-open').length, 1); assert.equal(h.calls.filter(call => call[0] === 'variable-choose').length, 1);
    assert.equal(h.calls.some(call => ['begin', 'preview', 'execute'].includes(call[0])), false);
  } finally { h.dispose(); }
});
test('numeric picker source/record retirement and an ABA return cannot route a stale choice to the successor menu', () => {
  const h = variableHarness();
  try {
    h.state().openVariables('lineHeight', fontAnchor, { width: 1440, height: 1000 }); const first = h.state().variables.sequence;
    h.scope.selectionKey = 'text:b'; h.state().publish(); assert.equal(h.state().variables, null);
    h.scope.selectionKey = 'text:a'; h.state().publish(); h.state().openVariables('lineHeight', fontAnchor, { width: 1440, height: 1000 });
    const current = h.state().variables.sequence; h.state().searchVariables('obsolete', first); h.state().closeVariables(first);
    assert.equal(h.state().variables.sequence, current); assert.equal(h.state().variables.query, ''); assert.equal(h.state().chooseVariable('size', first), false);
    h.retireRecords(); h.state().publish(); assert.equal(h.state().variables, null); assert.equal(h.state().chooseVariable('size', current), false);
    assert.equal(h.calls.filter(call => call[0] === 'variable-choose').length, 0);
  } finally { h.dispose(); }
});
test('readonly number-variable inspection can search and filter but cannot apply or create a definition', () => {
  const h = variableHarness({ editable: false });
  try {
    assert.equal(h.state().openVariables('fontSize', fontAnchor, { width: 1440, height: 1000 }), true); const sequence = h.state().variables.sequence;
    h.state().searchVariables('size', sequence); h.state().toggleVariableSet(sequence); h.state().highlightVariableSet(1, sequence);
    assert.equal(h.state().variables.catalog.rows.length, 2); assert.equal(h.state().chooseVariable('size', sequence), false); assert.equal(h.state().createVariable(sequence), false);
    assert.equal(h.calls.some(call => ['variable-choose', 'variable-create', 'begin', 'preview'].includes(call[0])), false);
  } finally { h.dispose(); }
});
test('installed number-variable guards reject record, definition, mode-value and source replacements', async () => {
  const source = await readFile(new URL('./viewer-app.js', import.meta.url), 'utf8');
  let record = { id: 'a', fontSize: 16 }, version = 0, current = true, resolved = 24;
  const operation = { isCurrent: () => current }, menu = { token: 'variables:real', operation, targets: [{ owner: 'document', id: 'a', record, version }] };
  const variable = { id: 'size', collectionId: 'type', resolvedType: 'FLOAT' }, collection = { id: 'type', modes: [{ id: 'default' }] };
  const variableById = new Map([['size', variable]]), variableCollectionById = new Map([['type', collection]]);
  const context = vm.createContext({ inspectorTypographyVariableMenu: menu, readInspectorPositionTarget: () => ({ record, version }), variableById, variableCollectionById,
    variableDefinitionAvailableForBinding: value => !!value && !value.isSoftDeleted, activeVariableModesForNode: () => ({}), resolvedVariableBindingScalar: () => resolved });
  vm.runInContext(`${viewerFunctionSource(source, 'inspectorTypographyVariableMenuCurrent')}\n${viewerFunctionSource(source, 'inspectorTypographyVariableResourceCurrent')}`, context);
  const resource = { id: 'size', record: variable, signature: JSON.stringify(variable), collection, collectionSignature: JSON.stringify(collection), modeNode: record, valueSignature: JSON.stringify(24) };
  assert.equal(context.inspectorTypographyVariableMenuCurrent(menu, operation), true); assert.equal(context.inspectorTypographyVariableResourceCurrent(resource), true);
  resolved = 32; assert.equal(context.inspectorTypographyVariableResourceCurrent(resource), false); resolved = 24;
  variable.name = 'changed'; assert.equal(context.inspectorTypographyVariableResourceCurrent(resource), false); delete variable.name;
  variableById.set('size', { ...variable }); assert.equal(context.inspectorTypographyVariableResourceCurrent(resource), false); variableById.set('size', variable);
  collection.modes.push({ id: 'foreign' }); assert.equal(context.inspectorTypographyVariableResourceCurrent(resource), false); collection.modes.pop();
  record = { ...record }; assert.equal(context.inspectorTypographyVariableMenuCurrent(menu, operation), false); menu.targets[0].record = record;
  version++; assert.equal(context.inspectorTypographyVariableMenuCurrent(menu, operation), false); menu.targets[0].version = version;
  current = false; assert.equal(context.inspectorTypographyVariableMenuCurrent(menu, operation), false);
});
function fontHarness(options) {
  const h = harness(options); let capturedCurrent = true, sequence = 0;
  const families = ['Arial <safe>', 'Inter', 'Times New Roman'];
  h.engine.fonts = {
    open(kind, op) { h.calls.push(['font-open', kind, op]); return h.scope.editable ? `font:${++sequence}` : null; },
    current: () => capturedCurrent,
    read(query) {
      const values = query.kind === 'style' ? ['Regular', 'Bold', 'Italic']
        : query.fontSet === 'INSTALLED' ? ['Arial <safe>', 'Times New Roman'] : families;
      return values.filter(value => !query.dirty || value.toLowerCase().includes(query.query.toLowerCase()))
        .map(value => Object.freeze({ value, label: value, fontFamilyCss: value }));
    },
    choose(token, value, op) { h.calls.push(['font-choose', token, value, op]); assert.equal(h.state().fonts, null); h.state().publish(); return true; },
    close(token, op) { h.calls.push(['font-close', token, op]); },
  };
  return { ...h, retireRecords() { capturedCurrent = false; } };
}
function settingsHarness(options) {
  const h = harness(options); let current = true, sequence = 0;
  const settings = { linked: false, fields: { fontWeight: { property: 'fontWeight', value: 400, editorValue: '400', disabled: false },
    fontSlant: { property: 'fontSlant', value: 0, editorValue: '0', disabled: false }, paragraphSpacing: { property: 'paragraphSpacing', value: 0, editorValue: '0', disabled: false } } };
  h.setView({ ...snapshot(), settings }); h.engine.parse = parseTypographySettingsInput; h.engine.step = stepTypographySettingsInput;
  h.engine.settings = {
    open(op) { h.calls.push(['settings-open', op]); return `settings:${++sequence}`; }, current: () => current,
    choose(token, choice, op) { h.calls.push(['settings-choose', token, choice, op]); h.state().publish(); return typographySettingsChoiceAllowed(choice); },
    close(token, op) { h.calls.push(['settings-close', token, op]); },
  };
  h.state().publish(); return { ...h, settings, retireRecords() { current = false; } };
}
test('advanced Typography consumes the entire expression, preserves signed indent and fences unsupported units', () => {
  for (const [property, raw, value] of [['fontWeight', '600+88', 688], ['fontWeight', '2000', 900], ['fontSlant', '-4.5', -4.5], ['fontSlant', '5', 0],
    ['paragraphSpacing', '25+5px', 30], ['paragraphIndent', '-4px', -4], ['textDecorationThickness', 'Auto', 'Auto'], ['textDecorationOffset', '', 'Auto']])
    assert.equal(parseTypographySettingsInput(property, raw), value);
  for (const raw of ['600garbage', '600%', '5/0', '12°', '1;alert(1)']) assert.equal(parseTypographySettingsInput('fontWeight', raw), null);
  assert.equal(stepTypographySettingsInput('fontSlant', '-4.5', 0.1), -4.4); assert.equal(stepTypographySettingsInput('textDecorationOffset', 'Auto', 1), null);
});
test('settings commands validate their exact action/value/property before producing a native record', () => {
  const node = { id: 'private:a', text: 'Authored text', fontFeatures: { liga: true }, localTransform: { m02: 45 }, textStyleRef: 'linked' };
  assert.equal(typographySettingsChoiceAllowed({ action: 'set-text-feature', property: 'kern', value: 'DISABLED' }), true);
  for (const choice of [{ action: 'delete-layer', value: 'NONE' }, { action: 'set-text-case', property: 'id', value: 'UPPER' },
    { action: 'set-text-feature', property: '__proto__', value: 'ENABLED' }, { action: 'set-text-decoration-color', value: 'url(private)' }])
    assert.equal(nodeWithTypographySettingsChoice(node, choice), node);
  const next = nodeWithTypographySettingsChoice(node, { action: 'set-text-feature', property: 'kern', value: 'DISABLED' });
  assert.deepEqual(next.textFeatures, { liga: true, kern: false }); assert.equal(next.text, node.text); assert.equal(next.textStyleRef, node.textStyleRef);
  assert.equal(next.localTransform, node.localTransform); assert.equal(node.textFeatures, undefined);
});
test('Type settings tabs and underline path retain one source lease while valid drafts share one native gesture', () => {
  const h = settingsHarness();
  try {
    assert.equal(h.state().openSettings(fontAnchor), true); h.state().settingsTab('variable');
    const menu = h.state().settings; h.state().beginEdit('fontWeight'); h.state().setDraft('600+88'); h.state().publish(); h.state().setDraft('720');
    assert.equal(h.state().settings.sequence, menu.sequence); assert.equal(h.state().edit.draft, '720');
    h.state().settingsPath('underline'); assert.equal(h.state().edit, null); assert.equal(h.calls.filter(call => call[0] === 'begin').length, 1);
    assert.deepEqual(h.calls.filter(call => call[0] === 'preview').map(call => call[2]), [688, 720]);
    assert.equal(h.calls.find(call => call[0] === 'finish')[2], 'commit'); assert.equal(h.state().settings.path, 'underline');
    assert.equal(h.state().chooseSetting({ action: 'set-text-decoration', value: 'UNDERLINE' }), true);
    assert.equal(h.calls.filter(call => call[0] === 'settings-open').length, 1);
  } finally { h.dispose(); }
});
test('outside blur defers the native terminal until a source transition can cancel; explicit Close commits', () => {
  for (const transition of [false, true]) {
    const h = settingsHarness();
    try {
      h.state().openSettings(fontAnchor, 'variable'); h.state().beginEdit('fontWeight'); h.state().setDraft('720'); h.state().deferSettingsBlur();
      assert.equal(h.state().settingsBlurDeferred, true); assert.equal(h.calls.filter(call => call[0] === 'finish').length, 0);
      if (transition) { h.scope.selectionKey = 'text:b'; h.state().publish(); } else h.state().closeSettings();
      assert.equal(h.state().settingsBlurDeferred, false); assert.equal(h.state().settings, null);
      assert.equal(h.calls.find(call => call[0] === 'finish')[2], transition ? 'cancel' : 'commit');
    } finally { h.dispose(); }
  }
});
test('a foreign record retires advanced previews and descriptive leases without accepting stale choices', () => {
  const h = settingsHarness();
  try {
    h.state().openSettings(fontAnchor); const sequence = h.state().settings.sequence;
    h.state().beginEdit('paragraphSpacing'); h.state().setDraft('30px'); h.retireRecords(); h.state().publish();
    assert.equal(h.state().settings, null); assert.equal(h.state().edit, null); assert.equal(h.state().settingsCurrent(sequence), false);
    assert.equal(h.calls.find(call => call[0] === 'finish')[2], 'cancel');
    assert.equal(h.state().chooseSetting({ action: 'set-text-case', value: 'UPPER' }), false);
    assert.equal(h.calls.filter(call => call[0] === 'settings-choose').length, 0);
  } finally { h.dispose(); }
});
test('readonly settings retain tabs and drill-in inspection without advanced fields or mutation commands', () => {
  const h = settingsHarness({ editable: false });
  try {
    assert.equal(h.state().openSettings(fontAnchor), true); h.state().settingsTab('details'); h.state().settingsPath('underline');
    assert.equal(h.state().settings.path, 'underline'); assert.equal(h.state().beginEdit('fontWeight'), false);
    assert.equal(h.state().chooseSetting({ action: 'set-text-decoration', value: 'UNDERLINE' }), false);
    assert.equal(h.calls.some(call => ['begin', 'preview', 'settings-choose'].includes(call[0])), false);
  } finally { h.dispose(); }
});
test('advanced Escape cancels a held native gesture without retiring the descriptive settings lease', () => {
  const h = settingsHarness();
  try {
    h.state().openSettings(fontAnchor, 'variable'); const sequence = h.state().settings.sequence;
    h.state().beginEdit('fontWeight'); h.state().setDraft('720'); assert.equal(h.state().cancelEdit(), true);
    assert.equal(h.state().settings.sequence, sequence); assert.equal(h.state().edit, null); assert.equal(h.calls.find(call => call[0] === 'finish')[2], 'cancel');
    h.state().closeSettings(); h.state().openSettings(fontAnchor); assert.equal(h.state().chooseSetting({ action: 'set-text-case', value: 'UPPER' }, sequence), false);
    assert.equal(h.calls.filter(call => call[0] === 'settings-choose').length, 0);
  } finally { h.dispose(); }
});
test('the installed settings lease adopts a complete native acknowledgment before publication, never a rejected or foreign successor', async () => {
  const source = await readFile(new URL('./viewer-app.js', import.meta.url), 'utf8');
  let record = { id: 'a', fontWeight: 400 }, version = 0, current = true;
  const operation = { isCurrent: () => current }, menu = { token: 'settings:real', targets: [{ owner: 'document', id: 'a', record, version }], operation };
  const context = vm.createContext({ inspectorTypographySettingsMenu: menu, readInspectorPositionTarget: () => ({ record, version }) });
  vm.runInContext(`${viewerFunctionSource(source, 'inspectorTypographySettingsMenuCurrent')}\n${viewerFunctionSource(source, 'acknowledgeInspectorTypographySettings')}`, context);
  const captured = { settingsToken: menu.token }, before = record;
  record = { ...record, fontWeight: 688 }; version++;
  const changes = [{ owner: 'document', id: 'a', previousRecord: before, record }];
  assert.equal(context.inspectorTypographySettingsMenuCurrent(menu, operation), false);
  assert.equal(context.acknowledgeInspectorTypographySettings(captured, () => false, changes), false);
  assert.equal(menu.targets[0].record, before);
  assert.equal(context.acknowledgeInspectorTypographySettings(captured, () => true, changes), true);
  assert.equal(menu.targets[0].record, record); assert.equal(context.inspectorTypographySettingsMenuCurrent(menu, operation), true);
  const accepted = record; record = { ...record, fontWeight: 720 }; version++;
  assert.equal(context.inspectorTypographySettingsMenuCurrent(menu, operation), false); current = false;
  context.acknowledgeInspectorTypographySettings(captured, () => true, [{ ...changes[0], record }]);
  assert.equal(menu.targets[0].record, accepted); assert.equal(context.inspectorTypographySettingsMenuCurrent(menu, operation), false);
});
test('font search keeps a captured native lease and seeded query without scalar or hover writes', () => {
  const h = fontHarness();
  try {
    assert.equal(h.state().openFonts('family', fontAnchor), true);
    assert.equal(h.state().fonts.query, 'Arial <safe>'); assert.equal(h.state().fonts.dirty, false);
    assert.equal(h.state().fonts.rows.length, 3); h.state().highlightFont(2); h.state().publish();
    assert.equal(h.calls.filter(call => ['begin', 'preview', 'font-choose'].includes(call[0])).length, 0);
    h.state().searchFonts('times'); assert.equal(h.state().fonts.rows.length, 1); assert.equal(h.state().fonts.index, 0);
    assert.equal(h.state().chooseFont(0), true);
    assert.deepEqual(h.calls.filter(call => call[0] === 'font-choose').map(call => call.slice(1, 3)), [['font:1', 'Times New Roman']]);
    assert.equal(h.calls.filter(call => call[0] === 'font-open').length, 1);
    assert.equal(h.calls.filter(call => call[0] === 'font-close').length, 1);
  } finally { h.dispose(); }
});
test('font filters own nested keyboard state and persist only in the same file scope', () => {
  const h = fontHarness();
  try {
    h.state().openFonts('family', fontAnchor); h.state().toggleFontSet(); h.state().fontKey('End');
    assert.equal(h.state().fonts.fontSetIndex, 5); h.state().fontKey('Enter');
    assert.equal(h.state().fonts.fontSet, 'INSTALLED'); assert.equal(h.state().fonts.rows.length, 2);
    h.state().closeFonts(); h.scope.selectionKey = 'text:b'; h.state().publish(); h.state().openFonts('family', fontAnchor);
    assert.equal(h.state().fonts.fontSet, 'INSTALLED'); h.state().toggleFontSet(); h.state().fontKey('Escape');
    assert.equal(h.state().fonts.fontSetOpen, false); assert.notEqual(h.state().fonts, null); h.state().fontKey('Escape');
    assert.equal(h.state().fonts, null); h.scope.scopeKey = 'other:file'; h.state().publish(); h.state().openFonts('family', fontAnchor);
    assert.equal(h.state().fonts.fontSet, 'ALL'); assert.equal(h.calls.filter(call => call[0] === 'font-choose').length, 0);
  } finally { h.dispose(); }
});
test('font style keyboard includes both descriptive destinations and commits an actual style once', () => {
  const h = fontHarness();
  try {
    h.state().openFonts('style', fontAnchor); h.state().fontKey('End'); h.state().fontKey('ArrowUp');
    assert.equal(h.state().fonts.index, 3); h.state().fontKey('Enter'); assert.equal(h.calls.at(-1)[1].kind, 'font-axes');
    h.state().openFonts('style', fontAnchor); h.state().fontKey('End'); h.state().fontKey('Enter');
    assert.equal(h.calls.at(-1)[1].id, 'typography-font-style-variable');
    h.state().openFonts('style', fontAnchor); h.state().highlightFont(1); h.state().fontKey('Enter');
    assert.equal(h.calls.filter(call => call[0] === 'font-choose').length, 1); assert.equal(h.state().fonts, null);
  } finally { h.dispose(); }
});
test('readonly font inspection never chooses a record while descriptive menu commands stay available', () => {
  const h = fontHarness({ editable: false });
  try {
    assert.equal(h.state().openFonts('family', fontAnchor), true); h.state().searchFonts('times');
    assert.equal(h.state().chooseFont(0), false); assert.notEqual(h.state().fonts, null);
    assert.equal(h.state().execute({ kind: 'font-variables' }), true);
    assert.equal(h.calls.some(call => ['font-choose', 'font-close', 'begin', 'preview'].includes(call[0])), false);
  } finally { h.dispose(); }
});
test('record replacement, selection ABA and host retirement close font leases and fence stale choices', () => {
  for (const retire of [h => h.retireRecords(), h => { h.scope.selectionKey = 'text:b'; }, h => { h.scope.editable = false; }, h => h.state().disconnect()]) {
    const h = fontHarness();
    try {
      h.state().openFonts('family', fontAnchor); const sequence = h.state().fonts.sequence;
      retire(h); h.state().publish(); assert.equal(h.state().fonts, null); assert.equal(h.state().fontsCurrent(sequence), false);
      h.scope.selectionKey = 'text:a'; h.state().publish(); assert.equal(h.state().chooseFont(2), false);
      assert.equal(h.calls.filter(call => call[0] === 'font-choose').length, 0);
      assert.equal(h.calls.filter(call => call[0] === 'font-close').length, 1);
    } finally { h.dispose(); }
  }
});
test('a replacement inside the native font reader cannot resurrect the obsolete menu', () => {
  const h = fontHarness();
  try {
    const reader = h.engine.fonts.read;
    h.engine.fonts.read = query => { h.state().disconnect(); return reader(query); };
    assert.equal(h.state().openFonts('family', fontAnchor), false); assert.equal(h.state().fonts, null);
    assert.equal(h.calls.filter(call => call[0] === 'font-close').length, 1);
  } finally { h.dispose(); }
});
test('full numeric grammar accepts authored units and expressions and rejects unsupported text', () => {
  for (const [property, raw, expected] of [['fontSize', '20 + 4px', 24], ['fontSize', '-5', 1], ['lineHeight', '(100+25)%', '125%'],
    ['lineHeight', 'AUTO', 'Auto'], ['lineHeight', '-2px', '0px'], ['letterSpacing', '-1.5px', '-1.5px'], ['letterSpacing', '1e1%', '10%']])
    assert.equal(parseTypographyMetricInput(property, raw), expected);
  for (const raw of ['20garbage', '20/0', '1e', '2px+4%', 'http://20', '1;alert(1)', '12°', '']) assert.equal(parseTypographyMetricInput('lineHeight', raw), null);
  assert.equal(parseTypographyMetricInput('fontSize', '120%'), null); assert.equal(parseTypographyMetricInput('paragraphIndent', '12'), null);
});
test('unit stepping uses authored percent and pixel scalars; Auto requires its native seed', () => {
  assert.equal(stepTypographyMetricInput('lineHeight', '125%', 10), '135%');
  assert.equal(stepTypographyMetricInput('letterSpacing', '-2px', 0.1), '-1.9px');
  assert.equal(stepTypographyMetricInput('fontSize', '1', -10), 1);
  assert.equal(stepTypographyMetricInput('lineHeight', 'Auto', 1), null);
});
test('continuous valid drafts share a native token and retain the draft through publication', () => {
  const h = harness();
  try {
    assert.equal(h.state().beginEdit('fontSize'), true); h.state().setDraft('20 + 4');
    const token = h.calls.find(call => call[0] === 'begin'); assert.ok(token);
    h.setView({ ...snapshot(), menuId: 'typography-font-family' }); h.state().publish();
    assert.equal(h.state().edit.draft, '20 + 4'); assert.equal(h.state().beginEdit('fontSize'), true); h.state().setDraft('26');
    assert.equal(h.calls.filter(call => call[0] === 'begin').length, 1); h.state().finishEdit();
    assert.deepEqual(h.calls.filter(call => call[0] === 'preview').map(call => call[2]), [24, 26]);
    assert.equal(h.calls.filter(call => call[0] === 'finish').length, 1); assert.equal(h.calls.at(-1)[2], 'commit');
  } finally { h.dispose(); }
});
test('invalid and composing drafts do not preview; Enter commits the last accepted native value', () => {
  const h = harness();
  try {
    h.state().beginEdit('lineHeight'); h.state().setDraft('125%'); h.state().setDraft('130%', true);
    assert.equal(h.state().edit.composing, true); h.state().setDraft('130%', false); h.state().setDraft('130oops');
    assert.equal(h.state().edit.invalid, true); h.state().finishEdit();
    assert.deepEqual(h.calls.filter(call => call[0] === 'preview').map(call => call[2]), ['125%', '130%']);
    assert.equal(h.calls.at(-1)[2], 'commit');
  } finally { h.dispose(); }
});
test('selection, capability and host retirement cancel held drafts and fence their old operation', () => {
  for (const change of [scope => { scope.selectionKey = 'text:b'; }, scope => { scope.editable = false; }, scope => { scope.available = false; }]) {
    const h = harness();
    try {
      h.state().beginEdit('fontSize'); h.state().setDraft('22'); const operation = h.calls[0][3];
      change(h.scope); h.state().publish(); assert.equal(h.state().edit, null);
      assert.equal(h.calls.at(-1)[2], 'cancel'); assert.equal(h.state().setDraft('44'), false);
      if (h.scope.available && h.scope.editable) assert.equal(operation.isCurrent(), false);
    } finally { h.dispose(); }
  }
});
test('readonly controls never begin, preview, step, scrub or execute mutations', () => {
  const h = harness({ editable: false });
  try {
    assert.equal(h.state().beginEdit('fontSize'), false); assert.equal(h.state().beginScrub('fontSize', 1, 10), false);
    assert.equal(h.state().step('fontSize', 'ArrowUp'), false); assert.equal(h.state().execute({ kind: 'align', property: 'textAlignHorizontal', value: 'RIGHT' }), false);
    assert.deepEqual(h.calls, []);
  } finally { h.dispose(); }
});
test('scrubs keep units, ignore foreign pointers and cancel on loss', () => {
  const h = harness();
  try {
    h.state().beginScrub('letterSpacing', 4, 20); assert.equal(h.state().moveScrub(5, 50), false);
    assert.equal(h.state().moveScrub(4, 25), true); assert.equal(h.calls.at(-1)[2], '5%');
    assert.equal(h.state().finishScrub(5), false); h.state().finishScrub(4, true); assert.equal(h.calls.at(-1)[2], 'cancel');
  } finally { h.dispose(); }
});
test('a synchronous engine replacement cannot continue an old preview or begin another old token', () => {
  const h = harness(), replacement = { ...h.engine, begin: () => { throw Error('obsolete begin'); } };
  try {
    h.state().beginEdit('fontSize'); h.engine.preview = () => { h.state().disconnect(); h.state().connect(replacement); return true; };
    assert.equal(h.state().setDraft('24'), false); assert.equal(h.state().edit, null);
    assert.equal(h.calls.at(-1)[2], 'cancel');
  } finally { h.dispose(); }
});
test('the adapter connects typed values and explicit commands without native markup transport', () => {
  const h = harness(), calls = [];
  const adapter = createInspectorTypographyReactAdapter({ editorUi: {
    connectInspectorTypography: engine => h.state().connect(engine), publishInspectorTypography: () => calls.push('publish'),
    cancelInspectorTypographyInteractions: () => calls.push('cancel'), disconnectInspectorTypography: () => h.dispose(),
  }, getContext: h.engine.context, read: h.engine.read, begin: h.engine.begin, preview: h.engine.preview, finish: h.engine.finish, execute: h.engine.execute });
  try { h.state().beginEdit('lineHeight'); h.state().setDraft('125%'); assert.equal(h.calls.at(-1)[2], '125%'); adapter.publish(); adapter.cancelInteractions(); assert.deepEqual(calls, ['publish', 'cancel']); }
  finally { adapter.dispose(); }
});
test('Atomic SSR uses real inputs, exact native icons and escaped single, mixed and styled presentation', () => {
  const h = harness({ store: ui.inspectorTypographyStore });
  const render = () => { h.store.getInitialState = h.store.getState; return ui.renderToStaticMarkup(ui.createElement(ui.InspectorTypographySection)); };
  try {
    let html = render(); assert.match(html, /data-inspector-typography-field="fontSize"/); assert.match(html, /Arial &lt;safe&gt;/);
    assert.doesNotMatch(html, /data-design-property|data-design-action|dangerouslySetInnerHTML/);
    h.setView({ ...snapshot(), presentation: { ...snapshot().presentation, variant: 'mixed', fields: { lineHeight: fields().lineHeight, letterSpacing: fields().letterSpacing } } }); h.state().publish();
    html = render(); assert.doesNotMatch(html, /data-inspector-typography-field="fontSize"/); assert.match(html, /Click \+ to replace mixed content/);
    h.setView({ ...snapshot(), presentation: { ...snapshot().presentation, style: { name: '<Style>', metric: '16/24', range: '' } } }); h.state().publish();
    html = render(); assert.match(html, /&lt;Style&gt;/); assert.match(html, /Detach style/); assert.doesNotMatch(html, /data-inspector-typography-field=/);
  } finally { h.dispose(); }
});
test('Atomic range presentation exposes mixed input values without a numeric zero or invalid slider value', () => {
  const h = harness({ store: ui.inspectorTypographyStore });
  try {
    const view = snapshot();view.presentation.family = 'Mixed';view.presentation.fontStyle = 'Mixed';
    view.presentation.fields.fontSize = { ...view.presentation.fields.fontSize, display: 'Mixed', editorValue: '', value: null };
    h.setView(view);h.state().publish();
    const html = ui.renderToStaticMarkup(ui.createElement(ui.InspectorTypographySection));
    assert.match(html, /aria-label="Font size"[^>]*placeholder="Mixed"[^>]*value=""/);
    const field = { property: 'fontWeight', editorValue: '', value: null, mixed: true, disabled: false };
    const slider = ui.renderToStaticMarkup(ui.createElement(ui.InspectorTypographySettingRange, { field, label: 'Weight', min: 100, max: 900, step: 1, className: 'weight' }));
    assert.match(slider, /aria-valuetext="Mixed"/);assert.match(slider, /value="100"/);assert.doesNotMatch(slider, /NaN|Infinity/);
  } finally { h.dispose(); }
});
test('metric record ownership is acknowledged before a synchronous native publication and excludes a foreign successor', () => {
  const scope = { scopeKey: 'doc', pageId: 'p', selectionKey: 'a', available: true, editable: true };
  let record = { id: 'a', lineHeight: 24 }, version = 0, transaction, terminals = [], publishing = 0;
  const operation = { ...scope, isCurrent: () => true };
  transaction = createInspectorRecordTransaction({ getContext: () => scope,
    capture: property => ({ property, value: '24px', targets: [{ owner: 'document', id: 'a', record, version }] }),
    readTarget: () => ({ record, version }), canEdit: () => true, prepare: () => true,
    acceptsTarget: property => property === 'lineHeight', acceptsValue: value => parseTypographyMetricInput('lineHeight', String(value)) !== null,
    tokenPrefix: 'typography', apply(captured, value, metadata) {
      const next = { ...record, lineHeight: value }, change = { owner: 'document', id: 'a', previousRecord: record, record: next };
      if (!metadata.willWrite([change])) return false; record = next; version++;
      if (!metadata.acknowledge([change])) return false; publishing++; assert.equal(transaction.reconcile(), true); return true;
    }, terminal: (_, metadata) => { terminals.push(metadata); return true; } });
  const token = transaction.begin('lineHeight', 'input', operation);
  assert.equal(transaction.preview(token, 'Auto', operation), true); assert.equal(publishing, 1);
  record = { id: 'a', lineHeight: 40 }; version++; assert.equal(transaction.preview(token, '125%', operation), false);
  assert.equal(record.lineHeight, 40); assert.equal(terminals.length, 1); assert.equal(terminals[0].rollback, false); transaction.dispose();
});

test('returning a tracking scrub to its origin resets the value, including units, without repeating a preview', () => {
  const h = harness();
  try {
    h.state().beginScrub('letterSpacing', 4, 20);
    for (const x of [22, 27, 21, 20, 20]) h.state().moveScrub(4, x);
    h.state().finishScrub(4);
    assert.deepEqual(h.calls.filter(c => c[0] === 'preview').map(c => c[2]), ['7%', '1%', '0%']);
  } finally { h.dispose(); }
});

test('typography release belongs to the originating store, retires the listener and never mutates its sibling', () => {
  const dialog = harness(), panel = harness(), view = new EventTarget();
  const emit = (type, x, id = 4) => view.dispatchEvent(Object.assign(new Event(type), { pointerId: id, clientX: x }));
  try {
    panel.state().beginEdit('fontSize');
    dialog.state().beginScrub('lineHeight', 4, 20);
    ui.installTypographyScrub(dialog.store, view);
    emit('pointermove', 28);
    emit('pointerup', 32, 99);
    emit('pointerup', 30);
    assert.deepEqual(dialog.calls.filter(c => c[0] === 'preview').map(c => c[2]), ['32px', '34px']);
    assert.equal(dialog.calls.at(-1)[2], 'commit');
    assert.deepEqual(panel.calls.map(c => c[0]), ['begin']);
    dialog.state().beginScrub('letterSpacing', 4, 20);
    emit('pointerup', 38);
    assert.ok(dialog.state().scrub, 'a stale listener must not finish another gesture');
    ui.installTypographyScrub(dialog.store, view);
    emit('pointermove', 24);
    view.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    emit('pointerup', 41);
    assert.deepEqual(dialog.calls.filter(c => c[0] === 'finish').map(c => c[2]), ['commit', 'cancel']);
  } finally { panel.dispose(); dialog.dispose(); }
});

test('font metric Escape cancels before blur, Enter commits and late events leave the next field untouched', () => {
  const h = harness({ store: ui.inspectorTypographyStore });
  const initial = h.store.getInitialState;
  h.store.getInitialState = h.store.getState;
  const input = property => {
    let props;
    function Capture() {
      const field = ui.InspectorTypographyField({ field: fields()[property] });
      props = field.props.children.find(child => child.type === 'div').props.children.find(child => child?.type === 'input').props;
      return null;
    }
    ui.renderToStaticMarkup(ui.createElement(Capture));
    return props;
  };
  try {
    const size = input('fontSize'), spacing = input('letterSpacing');
    const actions = [];
    const key = name => ({ key: name, nativeEvent: {}, stopPropagation() {}, preventDefault() {},
      currentTarget: { blur() { actions.push('blur'); size.onBlur(); }, select() { actions.push('select'); } } });
    size.onFocus();
    size.onChange({ currentTarget: { value: '22' } });
    size.onKeyDown(key('Escape'));
    size.onFocus();
    size.onChange({ currentTarget: { value: '28' } });
    size.onKeyDown(key('Enter'));
    assert.deepEqual(actions, ['blur', 'select']);
    assert.deepEqual(h.calls.filter(c => c[0] === 'finish').map(c => c[2]), ['cancel', 'commit']);
    spacing.onFocus();
    size.onCompositionEnd({ currentTarget: { value: '40' } });
    size.onBlur();
    assert.equal(h.state().edit?.draft, '0%');
    const calls = h.calls.length;
    h.scope.selectionKey = 'another';
    h.state().publish();
    h.state().beginEdit('fontSize');
    size.onCompositionEnd({ currentTarget: { value: '80' } });
    size.onBlur();
    assert.equal(h.state().edit?.draft, '16');
    assert.equal(h.calls.length, calls + 2);
  } finally { h.store.getInitialState = initial; h.dispose(); }
});
