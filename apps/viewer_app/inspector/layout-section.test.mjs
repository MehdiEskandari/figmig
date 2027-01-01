import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { parseAst } from 'rolldown/parseAst';
import { transformSync } from 'esbuild';
import { createLayoutTestPresentation, layoutReactApi as api, renderLayoutSnapshot, renderLayoutComponent, loadNativeLayoutReference } from './inspector-layout-react-test-support.mjs';
import { gridTrackLabel, gridTrackValue, normalizeGridTracksForNode, createDefaultGridTracks, updateGridTrack, addGridTrack, removeGridTrack, moveGridTrack } from '../viewer-app/grid-track-utils.js';
import { VARIABLE_LIBRARY_KEYS, mergeVariableLibraryCatalogs } from '../viewer-app/variable-library-catalogs.js';
import { createVariableIdentityMap } from '../data/variable-resolver.js';
import { createInspectorLayoutRecordCommand } from '../viewer-app/inspector-layout-record-command.js';
import { createInspectorLayoutCommandExecutor } from '../viewer-app/inspector-layout-command-executor.js';
import { createInspectorLayoutScalarWriter } from '../viewer-app/inspector-layout-native-commands.js';
import { nativeLayoutVariableMutators, previewNativeLayoutScalar } from '../viewer-app/inspector-layout-native-test-support.mjs';
import { explicitAutoLayoutMode, effectiveAutoLayoutChildSizingMode, setAutoLayoutChildSizingMode } from '../viewer-app/auto-layout-child-utils.js';
import { inferLegacyAutoLayoutAlignment } from '../viewer-app/auto-layout-alignment-utils.js';
import { nativeTextInspectorMutationResult } from '../viewer-app/native-text-tool-utils.js';
import { variableBindingScalar } from '../data/variable-consumption.js';
import { layoutVariableFieldsForProperty, layoutVariableBindingForProperty } from './layout-variable-binding-utils.js';
const { createLayoutSectionRenderer } = await loadNativeLayoutReference();
const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const rawCss = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
// Resolve explicit dark fallbacks, preserving the exact declarations/geometry
// asserted below. Theme variables remain the product's owner.
const viewerCss = rawCss.replace(/var\(--[\w-]+,\s*([^()]+|rgba?\([^)]*\))\)/g, '$1');
const functions = new Map();
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, viewerSource.slice(node.start, node.end));
  for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
}
visit(parseAst(viewerSource));
const native = (name, env) => { assert.ok(functions.has(name), name);return Function('env', `with(env){return (${functions.get(name)});}`)(env); };
const window = { innerWidth: 1600, innerHeight: 900 };

// The archived renderer is an explicit comparison oracle only. Product cases
// below render the actual Atomic components and exercise the typed UI store.
function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function nativeReferenceRenderer(overrides = {}) {
  const variables = [
    { id: 'size-small', name: 'Button-Small', collectionId: 'mapped', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], value: 40 },
    { id: 'size-large', name: 'Button-Large', collectionId: 'mapped', resolvedType: 'NUMBER', scopes: ['WIDTH_HEIGHT'], value: 56 },
    { id: 'color-brand', name: 'Brand', collectionId: 'primitive', resolvedType: 'COLOR', value: '#f00' },
    { id: 'label-copy', name: 'Label', collectionId: 'primitive', resolvedType: 'STRING', value: 'Hello' },
  ];
  const context = {
    state: { designVariableSearch: '' },
    variableLibraries: [
      { key: 'ios-key', name: 'iOS and iPadOS 27' },
      { key: 'material-key', name: 'Material 3 Design Kit' },
      { key: 'simple-key', name: 'Simple Design System' },
    ],
    el: {},
    nodeById: new Map(),
    childrenById: new Map(),
    utils: {
      clamp: (value, min, max) => Math.min(Math.max(value, min), max),
      formatMetric: (value) => String(value),
    },
    escapeHtml,
    figmaIconMarkup: (name) => `<svg data-icon="${name}"></svg>`,
    designControlDataAttrs: ({ action, property, step, min, max } = {}) => [
      action ? `data-design-action="${action}"` : '',
      property ? `data-design-property="${property}"` : '',
      Number.isFinite(step) ? `data-design-step="${step}"` : '',
      Number.isFinite(min) ? `data-design-min="${min}"` : '',
      Number.isFinite(max) ? `data-design-max="${max}"` : '',
    ].filter(Boolean).join(' '),
    designMenuIsOpen: () => false,
    autoLayoutInfo: () => null,
    effectiveLayoutSizingModeForAxis: () => 'FIXED',
    normalizedLayoutSizingMode: (value) => value,
    normalizeAutoLayoutAlign: (value, fallback) => value || fallback,
    isAspectRatioLocked: () => false,
    textAutoResizeLabel: () => 'Fixed',
    designSelectMenuPopoverMarkup: () => '',
    designFlyoutPosition: () => ({ left: 100, top: 200 }),
    LAYOUT_DISTRIBUTION_OPTIONS: [],
    LAYOUT_STROKES_OPTIONS: [],
    LAYOUT_CANVAS_STACKING_OPTIONS: [],
    LAYOUT_TEXT_BASELINE_OPTIONS: [],
    variables,
    variableById: new Map(variables.map((variable) => [variable.id, variable])),
    variableResolvedType: (variable) => variable.resolvedType,
    designVariableDisplayName: (variable) => variable.name,
    designVariableLeafName: (variable) => variable.name,
    designVariableCollectionName: (variable) => variable.collectionId === 'mapped' ? 'Mapped' : 'Primitive',
    designVariableValueLabel: (variable) => String(variable.value),
    designDimensionVariableValueLabel: (variable) => String(variable.value),
    normalizeGridTracksForNode,
    gridTrackLabel,
    gridTrackValue,
    variablePickerPopoverPosition: () => ({ left: 100, top: 200 }),
    ...overrides,
  };
  return createLayoutSectionRenderer(context);
}


test('retained Layout CSS geometry and explicit dark fallbacks preserve the captured contract', () => {
  assert.match(viewerCss, /\.design-layout-segmented button\s*\{[^}]*color:\s*rgba\(255, 255, 255, 0\.698\);/s);
  assert.match(viewerCss, /\.design-layout-icon-button\.is-active\s*\{[^}]*background:\s*#394360;[^}]*color:\s*#7cc4f8;/s);
  assert.match(viewerCss, /\.design-layout-settings-menu \.design-select-menu-option\.is-active\s*\{[^}]*background:\s*transparent;/s);
  assert.match(viewerCss, /\.design-layout-settings-menu \.design-select-menu-option:hover::before,[\s\S]*?\.design-layout-settings-menu \.design-select-menu-option:focus::before\s*\{[^}]*background:\s*#0c8ce9;/s);
  assert.match(viewerCss, /\.design-layout-settings-select:focus:not\(\.is-open\)\s*\{[^}]*background:\s*#2c2c2c;/s);
  assert.match(viewerCss, /\.design-layout-settings-select > span\s*\{[^}]*translateY\(-0\.5px\)/s);
  assert.match(viewerCss, /\.design-layout-settings-select-caret\s*\{[^}]*color:\s*#ffffff;/s);
  assert.match(viewerCss, /\.design-layout-sizing-menu,\s*\.design-layout-constraint-menu\s*\{[^}]*min-width:\s*0;[^}]*width:\s*auto;[^}]*height:\s*auto;[^}]*overflow:\s*hidden;/s);
  assert.match(viewerCss, /\.design-layout-sizing-menu \.design-select-menu-list,\s*\.design-layout-constraint-menu \.design-select-menu-list\s*\{[^}]*max-height:\s*calc\(100vh - 40px\);[^}]*overflow-y:\s*auto;/s);
  assert.match(viewerCss, /\.design-layout-sizing-menu \.design-select-menu-divider,\s*\.design-layout-constraint-menu \.design-select-menu-divider\s*\{[^}]*height:\s*17px;[^}]*margin:\s*0;[^}]*#383838/s);
  assert.match(viewerCss, /\.design-layout-spacing-menu\s*\{[^}]*min-width:\s*156px;[^}]*padding:\s*0 8px;[^}]*border-radius:\s*13px;/s);
  assert.match(viewerCss, /\.design-layout-spacing-menu \.design-select-menu-list\s*\{[^}]*padding:\s*8px 0;/s);
  assert.match(viewerCss, /\.design-layout-spacing-menu \.design-select-menu-option\s*\{[^}]*color:\s*#ffffff;[^}]*line-height:\s*24px;/s);
  assert.match(viewerCss, /\.design-layout-spacing-menu \.design-select-menu-divider\s*\{[^}]*height:\s*17px;[^}]*#383838/s);
  assert.match(viewerCss, /\.design-variable-set-menu\s*\{[^}]*width:\s*205\.546875px;[^}]*height:\s*166px;[^}]*background:\s*#1e1e1e;/s);
  assert.match(viewerCss, /\.design-variable-set-menu-option::before\s*\{[^}]*inset:\s*0 8px;[^}]*border-radius:\s*5px;/s);
  assert.match(viewerCss, /\.design-layout-persistent-menu-trigger\s*\{[^}]*top:\s*-1px;[^}]*right:\s*-1px;[^}]*opacity:\s*0;/s);
  assert.doesNotMatch(viewerCss, /\.design-layout-sizing-menu\s*\{[^}]*transform:/s);
  assert.match(viewerCss, /\.design-layout-settings-menu\.is-keyboard-navigating \.design-select-menu-option:hover:not\(:focus\)::before\s*\{[^}]*background:\s*transparent;/s);
  assert.match(viewerCss, /\.design-layout-settings-menu \.design-select-menu-option-label\s*\{[^}]*font-weight:\s*450;[^}]*letter-spacing:\s*0\.055px;/s);
  assert.match(viewerCss, /\.design-layout-sizing-menu \.design-select-menu-option\.is-menu-focused,[\s\S]*?\.design-layout-constraint-menu \.design-select-menu-option\.is-menu-focused\s*\{[^}]*background:\s*#0c8ce9;/s);
  assert.match(viewerCss, /\.design-layout-constraint-field\s*\{[^}]*padding:\s*0 0 0 22px;[^}]*background:\s*transparent;/s);
  assert.match(viewerCss, /\.design-layout-constraint-input\s*\{[^}]*width:\s*64px;[^}]*border:\s*1px solid transparent;[^}]*border-radius:\s*2px;/s);
  assert.match(viewerCss, /\.design-layout-constraint-input::placeholder\s*\{[^}]*color:\s*rgba\(255, 255, 255, 0\.4\);/s);
  assert.doesNotMatch(viewerCss, /\.design-layout-field--dimension:focus-within \.design-layout-dimension-variable-button/);
  assert.match(viewerCss, /\.design-layout-checkbox-control\s*\{[^}]*width:\s*16px;[^}]*height:\s*16px;[^}]*border:\s*1px solid rgba\(255, 255, 255, 0\.2\);[^}]*border-radius:\s*2px;[^}]*display:\s*grid;/s);
  assert.match(viewerCss, /\.design-layout-checkbox:focus-within \.design-layout-checkbox-control\s*\{[^}]*background:\s*#444444;/s);
  assert.match(viewerCss, /\.design-layout-checkbox-control\.is-checked \.design-layout-checkbox-check\s*\{[^}]*display:\s*block;/s);
  assert.match(viewerCss, /\.design-layout-checkbox-check svg\s*\{[^}]*width:\s*16px;[^}]*height:\s*16px;/s);
  assert.match(viewerCss, /\.design-layout-checkbox-check--shadow path\s*\{[^}]*stroke-width:\s*4;/s);
  assert.match(viewerCss, /\.design-layout-row--padding \.design-layout-field--persistent-editor \.design-layout-field-icon,\s*\.design-layout-row--grid \.design-layout-field--persistent-editor \.design-layout-field-icon\s*\{[^}]*margin-left:\s*-1px;/s);
  assert.match(viewerCss, /\.design-layout-icon-button\[data-inspector-layout-focus="padding-toggle"\]\.is-active:hover\s*\{[^}]*background:\s*#32394d;/s);
  assert.match(viewerCss, /\.design-layout-guide-variable-set-label\s*\{[^}]*position:\s*absolute;[^}]*width:\s*1px;[^}]*height:\s*1px;[^}]*clip:\s*rect\(0, 0, 0, 0\);/s);
  assert.match(viewerCss, /\.design-layout-guide-variable-set-trigger\s*\{[^}]*background:\s*#2c2c2c;[^}]*letter-spacing:\s*0\.04844px;/s);
  assert.match(viewerCss, /\.design-variable-set-menu-option:focus::before\s*\{[^}]*background:\s*#0c8ce9;/s);
  assert.doesNotMatch(viewerCss, /\.design-variable-set-menu-option\.is-selected::before\s*\{/);
  assert.match(viewerCss, /\.design-layout-guide-variable-list\.has-empty\s*\{[^}]*height:\s*80px[^}]*flex:\s*0 0 80px/s);
  assert.match(viewerCss, /\.design-layout-guide-variable-row\.is-keyboard-highlighted:not\(\.is-active\)\s*\{[^}]*background:\s*#383838/s);
  assert.match(viewerCss, /\.design-layout-guide-variable-empty\s*\{[^}]*height:\s*80px[^}]*display:\s*flex[^}]*justify-content:\s*center[^}]*padding:\s*0 16px[^}]*color:\s*#ffffff/s);
  assert.match(viewerCss, /\.design-auto-layout-fields--quad\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[^}]*grid-template-rows:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[^}]*grid-auto-flow:\s*column;/s);
  assert.match(viewerCss, /\.design-layout-field--gap\.design-layout-field--persistent-editor\.is-inline-editing \.design-input\s*\{[^}]*border-color:\s*rgb\(12, 140, 233\);[^}]*outline:\s*0;/s);
  assert.match(viewerCss, /\.design-layout-guide-variable-row\.is-active\s*\{[^}]*background:\s*#394360;/s);
  assert.match(viewerCss, /\.design-layout-constraint-variable-value\s*\{[^}]*height:\s*20px;[^}]*padding:\s*0 4px;[^}]*border:\s*1px solid #444444;[^}]*border-radius:\s*5px;[^}]*background:\s*#2c2c2c;/s);
  assert.match(viewerCss, /\.design-layout-constraint-field\.is-bound \.design-layout-constraint-input\s*\{[^}]*padding-right:\s*24px;[^}]*letter-spacing:\s*0\.055px;/s);
  assert.match(viewerCss, /\.design-layout-constraint-menu\.is-bound\s*\{[^}]*height:\s*81px;/s);
  assert.match(viewerCss, /\.design-layout-settings-popover\s*\{[\s\S]*?z-index:\s*50;/);
  assert.match(viewerCss, /\.design-layout-settings-menu\s*\{[\s\S]*?z-index:\s*51;/);
  assert.match(viewerCss, /\.design-layout-settings-baseline-toggle button:hover\s*\{[^}]*background:\s*transparent;/s);
  assert.match(viewerCss, /\.design-layout-settings-baseline-toggle button\.is-active\s*\{[^}]*background:\s*#2c2c2c;[^}]*box-shadow:\s*inset 0 0 0 1px #444444;/s);
  assert.match(viewerCss, /design-layout-settings-preview--strokes\.is-active \.design-layout-settings-strokes-left\s*\{[^}]*translateX\(-6px\)/s);
  assert.match(viewerCss, /design-layout-settings-preview--baseline\.is-active \.design-layout-settings-baseline-empty\s*\{[^}]*translateY\(-9\.5px\)/s);
  assert.match(viewerCss, /data-layout-settings-preview="strokes"\]:hover[\s\S]*design-layout-settings-preview--strokes/);
  assert.match(viewerCss, /data-layout-settings-preview="baseline"\]:focus-within[\s\S]*design-layout-settings-preview--baseline/);
  assert.match(viewerCss, /\.design-layout-constraint-menu-owner\s*\{[^}]*width:\s*88px[^}]*height:\s*32px[^}]*align-items:\s*center/s);
  assert.match(viewerCss, /\.design-layout-constraint-menu\s*\{[^}]*width:\s*178px[^}]*height:\s*105px/s);
  assert.match(viewerCss, /\.design-layout-row--text-resize\s*\{[^}]*min-height:\s*44px[^}]*grid-template-columns:\s*184px[^}]*grid-template-rows:\s*16px 24px[^}]*gap:\s*4px[^}]*margin-bottom:\s*4px/s);
  assert.match(viewerCss, /\.design-grid-track-menu > button,[\s\S]*font-family:\s*Inter, sans-serif;[\s\S]*font-weight:\s*400;[\s\S]*letter-spacing:\s*normal;/);
  assert.match(viewerCss, /\.design-grid-track-sizing-menu > button:focus \.design-grid-track-sizing-option-inner\s*\{[^}]*background:\s*#0c8ce9;[^}]*color:\s*#ffffff;/s);
  assert.match(viewerCss, /\.design-grid-track-sizing-option-inner\s*\{[^}]*width:\s*100%;[^}]*border-radius:\s*5px;/s);
  assert.match(viewerCss, /\.design-grid-track-fill-option-inner\.is-active\s*\{[^}]*background:\s*#0c8ce9;[^}]*color:\s*#ffffff;/s);
});

const anchor = Object.freeze({ left: 1310, right: 1398, top: 448, bottom: 480 });
const baseFrame = (extra = {}) => ({ id: 'frame', type: 'FRAME', width: 355, height: 152, ...extra });
const defaultVariables = [
  { id: 'size-small', name: 'Button-Small', collectionId: 'mapped', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], value: 40 },
  { id: 'size-large', name: 'Button-Large', collectionId: 'mapped', resolvedType: 'NUMBER', scopes: ['WIDTH_HEIGHT'], value: 56 },
  { id: 'color-brand', name: 'Brand', collectionId: 'primitive', resolvedType: 'COLOR', value: '#f00' },
  { id: 'label-copy', name: 'Label', collectionId: 'primitive', resolvedType: 'STRING', value: 'Hello' },
];
function model(node = baseFrame(), { deps = {}, ui = {}, selection, route } = {}) {
  const variables = deps.variables || defaultVariables;
  const nodeById = deps.nodeById || new Map([[node.id, node]]);
  const options = {
    nodeById, variableById: new Map(variables.map(variable => [variable.id, variable])),
    getVariables: () => variables,
    getVariableLibraries: () => [{ key: 'ios-key', name: 'iOS and iPadOS 27' }, { key: 'material-key', name: 'Material 3 Design Kit' }],
    variableCollectionName: variable => variable.collectionId === 'mapped' ? 'Mapped' : 'Primitive',
    ...deps,
  };
  const projector = createLayoutTestPresentation(options), source = { node, selection, route };
  const snapshot = projector.read(source, ui);
  return { projector, source, snapshot, markup: renderLayoutSnapshot(snapshot, ui),
    field: property => snapshot.fields.find(field => field.id === property),
    variables: (property, query = '', filter = 'ALL_LIBRARIES') => projector.variables(property, query, filter, source),
    menu: descriptor => projector.menu(descriptor, source),
  };
}
function storeHarness(node = baseFrame({ layoutMode: 'HORIZONTAL' }), options = {}) {
  const h = model(node, options), store = api.createInspectorLayoutStore(), calls = [];
  const context = { scopeKey: 'doc:actor', pageId: 'page', selectionKey: 'selected', available: true, editable: true };
  const engine = {
    context: () => context, read: ui => h.projector.read(h.source, ui),
    menu: descriptor => h.projector.menu(descriptor, h.source),
    variables: (property, query, filter) => h.projector.variables(property, query, filter, h.source),
    parse: value => value.trim() && Number.isFinite(Number(value.replace(/fr$/, ''))) ? Number(value.replace(/fr$/, '')) : null,
    format: (_, value) => String(value),
    begin: (target, kind, operation) => { calls.push(['begin', target, kind, operation]);return 'captured:1'; },
    preview: (token, value, operation) => { calls.push(['preview', token, value, operation]);return operation.isCurrent(); },
    finish: (token, phase, operation) => { calls.push(['finish', token, phase, operation]);return true; },
    execute: (command, operation) => { calls.push(['execute', command, operation]);return operation.isCurrent(); },
    uiChanged: (ui, operation) => calls.push(['ui', ui, operation]), hover: () => {},
  };
  store.getState().connect(engine);
  return { ...h, store, get: store.getState, calls, context, engine, node };
}
const attrs = markup => [...markup.matchAll(/<(input|button)\b([^>]*)>/g)].map(match => ({
  tag: match[1], source: match[0], ...Object.fromEntries([...match[2].matchAll(/([\w:-]+)="([^"]*)"/g)].map(value => [value[1], value[2]])),
}));
const control = (markup, label) => {
  const found = attrs(markup).find(value => value['aria-label'] === label);
  assert.ok(found, `Actual React control ${label}`);return found;
};
const fieldMarkup = field => renderLayoutComponent(api.InspectorLayoutField, { field });
const menuState = (descriptor, rows = [], index = 0) => ({ sequence: 1, descriptor, rows, index, anchor });
function renderVariables(h, property, query = '', filter = 'ALL_LIBRARIES', librariesOpen = false) {
  const catalog = h.variables(property, query, filter);
  return renderLayoutComponent(api.InspectorLayoutVariables, { menu: menuState({ kind: 'variables', property }), style: {} }, {
    snapshot: h.snapshot, variableCatalog: catalog, variableQuery: query, variableFilter: filter, variableLibrariesOpen: librariesOpen,
  });
}
function selectedEntries(rects, type = 'RECTANGLE') {
  return rects.map(([x, y, width, height], index) => ({ key: `document:${index}`, sourceId: String(index), owner: 'document', movable: true,
    inspectorNode: { id: String(index), type, width, height }, worldRect: { x, y, width, height } }));
}
function multiple(entries, deps = {}) { return model(entries[0].inspectorNode, { selection: { entries, rootEntries: entries, isMulti: true }, route: 'multi', deps }); }

test('the immutable native comparator remains byte-exact and is absent from the active renderer', () => {
  const original = fs.readFileSync(new URL('./testfixtures/layout-section.native-before-react.txt', import.meta.url));
  assert.equal(createHash('sha256').update(original).digest('hex'), '1c9ed47427d9d3b013f6d75ccb574e0d2be00b2026b733f073331eb54d03b476');
  assert.doesNotMatch(viewerSource, /createLayoutSectionRenderer|from ['"]\.\/inspector\/layout-section\.js/);
});

for (const local of [false, true]) test(`${local ? 'local' : 'imported'} scalar dimensions expose only supported variable bindings`, () => {
  const h = model(baseFrame(local ? { sourceLocalObjectId: 'local' } : {}), { route: 'primitive-local' });
  for (const axis of ['width', 'height']) {
    assert.equal(h.field(axis).variable, local ? null : axis);
    assert.equal(fieldMarkup(h.field(axis)).includes(`aria-label="Apply variable to ${axis}"`), !local);
  }
});
for (const [route, type, aspect] of [['primitive-local', 'RECTANGLE', true], ['vector', 'VECTOR', true], ['line', 'CONNECTOR', true]]) {
  test(`${type} Layout renders only dimensions with its supported aspect control`, () => {
    const h = model(baseFrame({ type, width: 209.35, height: 13.47 }), { route });
    assert.equal(h.snapshot.variant, route);assert.equal(h.snapshot.dimensionLabel, 'Dimensions');
    assert.deepEqual(h.snapshot.fields.map(field => field.id), ['width', 'height']);
    assert.equal(!!h.snapshot.aspect, aspect);
    assert.doesNotMatch(h.markup, /Resize to fit|Toggle auto layout|>Flow<|Clip content/);
    assert.ok(control(h.markup, 'Width'));assert.ok(control(h.markup, 'Height'));
  });
}
test('zero-height Line is noneditable but endpoint-converted and Connector heights are editable', () => {
  for (const [extra, editable] of [[{}, false], [{ nativeToolKind: 'arrow', strokeEndCap: 'ARROW_LINES' }, true], [{ strokeEndCap: 'ROUND' }, true], [{ type: 'CONNECTOR', height: 64, strokeStartCap: 'ROUND', strokeEndCap: 'ARROW_LINES' }, true]]) {
    const h = model(baseFrame({ type: 'LINE', nativeToolKind: 'line', width: 1180, height: 0, ...extra }), { route: 'line' });
    assert.equal(h.field('height').editable, editable);assert.equal(h.field('height').scrubbable, editable);
    assert.equal(control(h.markup, 'Height').source.includes('disabled='), !editable);
    assert.equal(h.field('height').min, extra.type === 'CONNECTOR' ? 1 : 0);
  }
});
test('mixed Text and text-on-path route to their actual specialized Atomic bodies', () => {
  const parent = baseFrame({ id: 'parent', layoutMode: 'HORIZONTAL' });
  const entries = [40, 52].map((width, index) => ({ inspectorNode: { id: String(index), type: 'TEXT', parentId: parent.id, width, height: 20, textAutoResize: 'WIDTH_AND_HEIGHT' } }));
  const h = model(entries[0].inspectorNode, { route: 'text-multi', selection: { entries, isMulti: true }, deps: { nodeById: new Map([['parent', parent]]), sizingForAxis: () => 'HUG' } });
  assert.equal(h.snapshot.textResize.find(row => row.selected).label, 'Auto width');assert.equal(h.field('width').display, 'Mixed');
  assert.equal(h.field('width').compactMode, 'Hug');assert.equal(h.snapshot.flow.length, 0);
  assert.match(h.markup, /role="radiogroup" aria-label="Resizing"/);assert.doesNotMatch(h.markup, /Clip content/);
  const path = model(baseFrame({ type: 'TEXT', shapeType: 'TEXT_ON_PATH', textOnPath: true, textAutoResize: 'NONE' }), { route: 'text' });
  assert.equal(path.snapshot.textResize.length, 0);assert.equal(path.snapshot.dimensionLabel, 'Dimensions');
  assert.match(path.markup, /role="group" aria-label="Dimensions"/);assert.doesNotMatch(path.markup, /design-text-resize-segment/);
});

test('numeric variable catalog filters types and marks width and height bindings', () => {
  const h = model(baseFrame({ variableBindings: [{ field: 'WIDTH', value: { aliasId: 'size-small' } }, { field: 'HEIGHT', value: { aliasId: 'size-large' } }] }));
  for (const [property, id] of [['width', 'size-small'], ['height', 'size-large']]) {
    const rows = h.variables(property).rows;
    assert.deepEqual(rows.map(row => row.id).sort(), ['size-large', 'size-small']);assert.equal(rows.find(row => row.selected).id, id);
    const markup = renderVariables(h, property);
    assert.match(markup, /role="dialog"/);assert.ok(control(markup, 'Search'));assert.ok(control(markup, 'Variable set'));
    assert.doesNotMatch(markup, /Brand|Hello|Detach variable/);
  }
});
test('Variable set filter lists only the selected local or subscribed library and retains nested state', () => {
  const variables = [
    { id: 'local', name: 'Local Size', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], value: 20 },
    { id: 'ios', name: 'Sheet Top Radius', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], remote: true, sourceLibraryKey: 'ios-key', value: 34 },
    { id: 'material', name: 'Material Radius', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], remote: true, sourceLibraryKey: 'material-key', value: 28 },
  ];
  const h = model(baseFrame(), { deps: { variables } });
  assert.deepEqual(h.variables('width', '', 'CREATED_IN_FILE').rows.map(row => row.id), ['local']);
  assert.deepEqual(h.variables('width', '', 'LIBRARY:ios-key').rows.map(row => row.id), ['ios']);
  assert.equal(h.variables('width').rows.length, 3);
  const markup = renderVariables(h, 'width', '', 'LIBRARY:ios-key', true);
  assert.match(markup, /role="listbox" aria-label="Variable set options"/);assert.match(markup, /Sheet Top Radius/);
  assert.doesNotMatch(markup, /Local Size|Material Radius/);
});
for (const [library, count] of [['ios27', 39], ['material3', 0], ['simple', 7]]) test(`actual ${library} catalog preserves native numeric inventory`, () => {
  const hydrated = mergeVariableLibraryCatalogs({}), collections = new Map(hydrated.variableLibraryCatalogCollections.map(value => [value.id, value]));
  const deps = { variables: hydrated.variableLibraryCatalogVariables, getVariableLibraries: () => hydrated.variableLibraries,
    variableCollectionName: variable => collections.get(variable.collectionId)?.name || 'Variables',
    variableValueLabel: variable => String(variable.values?.[0]?.value?.numberValue ?? ''),
    dimensionVariableValueLabel: variable => String(variable.values?.[0]?.value?.numberValue ?? '') };
  const h = model(baseFrame(), { deps }), catalog = h.variables('maxWidth', '', `LIBRARY:${VARIABLE_LIBRARY_KEYS[library]}`);
  assert.equal(catalog.rows.length, count);
  const markup = renderVariables(h, 'maxWidth', '', `LIBRARY:${VARIABLE_LIBRARY_KEYS[library]}`);
  if (library === 'ios27') { assert.match(markup, /Dimensions/);assert.match(markup, /Liquid Glass/); }
  if (library === 'simple') { assert.match(markup, /Responsive/);assert.match(markup, /Icon/); }
  if (!count) assert.match(markup, /No variables available/);
});
test('published identity replacement retains an already-bound stable legacy alias', () => {
  const stable = 'catalog:simple:responsive:device-width';
  const variable = { id: 'published', identityAliases: [stable], name: 'Device Width', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], remote: true, sourceLibraryKey: VARIABLE_LIBRARY_KEYS.simple, value: 1200 };
  const h = model(baseFrame({ variableBindings: [{ field: 'MAX_WIDTH', value: { aliasId: stable } }] }), { deps: { variables: [variable], variableById: createVariableIdentityMap([variable]) } });
  const rows = h.variables('maxWidth', '', 'CREATED_IN_FILE').rows;
  assert.equal(rows.length, 1);assert.equal(rows[0].id, 'published');assert.equal(rows[0].selected, true);assert.equal(rows[0].value, '1200');
});
test('dimension catalog retains scoped unpublished and bound aliases while excluding unscoped unpublished rows', () => {
  const variables = [
    { id: 'scoped', name: 'Scoped', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], isPublishable: false },
    { id: 'published', name: 'Published', resolvedType: 'FLOAT', isPublishable: true },
    { id: 'hidden', name: 'Hidden', resolvedType: 'FLOAT', isPublishable: false },
  ];
  assert.deepEqual(model(baseFrame(), { deps: { variables } }).variables('maxWidth').rows.map(row => row.id).sort(), ['published', 'scoped']);
  const bound = model(baseFrame({ variableBindings: [{ field: 'MAX_WIDTH', value: { aliasId: 'hidden' } }] }), { deps: { variables } });
  assert.equal(bound.variables('maxWidth').rows.find(row => row.id === 'hidden').selected, true);
});
test('gap catalog filters field scope and soft-deleted collections while retaining unpublished local gaps', () => {
  const variables = [
    { id: 'width', name: 'Width', resolvedType: 'FLOAT', scopes: ['WIDTH_HEIGHT'], isPublishable: true },
    { id: 'two', name: 'Spacing/Two', resolvedType: 'FLOAT', scopes: ['GAP'], sortPosition: 'C' },
    { id: 'one', name: 'Spacing/One', resolvedType: 'FLOAT', scopes: ['GAP'], sortPosition: 'B' },
    { id: 'unpublished', name: 'Unpublished', resolvedType: 'FLOAT', isPublishable: false },
    { id: 'deleted', name: 'Deleted', resolvedType: 'FLOAT', isSoftDeleted: true },
    { id: 'collection-deleted', collectionId: 'deleted', name: 'Collection deleted', resolvedType: 'FLOAT', scopes: ['GAP'] },
  ];
  const h = model(baseFrame(), { deps: { variables, variableCollectionById: new Map([['deleted', { isSoftDeleted: true }]]) } });
  assert.deepEqual(h.variables('itemSpacing').rows.map(row => row.id), ['one', 'two', 'unpublished']);
});
test('variable search owns empty state, keyboard selection and focus without native menu state', () => {
  const h = storeHarness();h.get().openMenu({ kind: 'variables', property: 'width' }, anchor);
  h.get().setVariableSearch('not-a-variable');assert.equal(h.get().variableCatalog.rows.length, 0);
  assert.match(renderVariables(h, 'width', 'not-a-variable'), /No matches found for this search/);
  h.get().setVariableSearch('Button-Small');assert.equal(h.get().variableCatalog.rows.length, 1);
  assert.equal(h.get().chooseVariable('size-small'), true);
  assert.deepEqual(h.calls.find(call => call[0] === 'execute')[1], { kind: 'variable', property: 'width', id: 'size-small' });
  assert.equal(h.get().focus.key, 'canvas');assert.equal(h.get().menus.length, 0);
});

for (const direction of ['HORIZONTAL', 'VERTICAL']) test(`${direction} Auto Layout preserves authored fields, alignment and control ordering`, () => {
  const h = model(baseFrame({ layoutMode: direction, primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'CENTER', itemSpacing: 12,
    paddingLeft: 28, paddingRight: 28, paddingTop: 16, paddingBottom: 16, clipsContent: true }), { deps: { sizingForAxis: () => 'HUG' } });
  assert.equal(h.snapshot.title, 'Auto layout');assert.equal(h.snapshot.toggle.checked, true);
  assert.equal(h.snapshot.flow.find(row => row.selected).value, direction);
  assert.equal(h.field('width').compactMode, 'Hug');assert.equal(h.field('height').compactMode, 'Hug');
  assert.equal(h.field('itemSpacing').value, 12);assert.equal(h.field('horizontal').value, 28);assert.equal(h.field('vertical').value, 16);
  assert.equal(h.snapshot.clip.checked, true);assert.equal(h.snapshot.wrap, direction === 'HORIZONTAL' ? false : null);
  assert.equal(h.snapshot.alignment.find(row => row.selected).label, direction === 'HORIZONTAL' ? 'Align left' : 'Align top center');
  assert.match(h.markup, /design-layout-checkbox-check--shadow/);
  const order = ['>Flow<', '>Resizing<', '>Alignment<', '>Padding<', '>Clip content<'].map(value => h.markup.indexOf(value));
  assert.ok(order.every(index => index >= 0));assert.deepEqual(order, order.slice().sort((a,b) => a-b));
});
for (const type of ['SYMBOL', 'INSTANCE', 'FRAME']) test(`${type} keeps its exact available Flow choices and placeholder slots`, () => {
  const h = model(baseFrame({ type, layoutMode: 'HORIZONTAL', itemSpacing: 10, paddingLeft: 15, paddingRight: 15, paddingTop: 9, paddingBottom: 9 }));
  assert.equal(h.snapshot.flow.length, 4);
  assert.deepEqual(h.snapshot.flow.filter(row => !row.placeholder).map(row => row.label), type === 'FRAME' ? ['Freeform', 'Vertical', 'Horizontal', 'Grid'] : ['Vertical', 'Horizontal']);
  assert.equal((h.markup.match(/design-layout-segmented-empty-slot/g) || []).length, type === 'FRAME' ? 0 : 2);
  assert.equal(h.field('horizontal').value, 15);assert.equal(h.field('vertical').value, 9);
});
test('Wrap keeps unspecified row gap automatic and switches only an authored counter gap', () => {
  const base = baseFrame({ layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', itemSpacing: 64, counterAxisSpacing: null });
  const unset = model(base), numeric = model({ ...base, counterAxisSpacing: 10 }), auto = model({ ...base, counterAxisSpacing: 10, counterAxisAlignContent: 'SPACE_BETWEEN' });
  assert.equal(unset.field('counterAxisSpacing').editorValue, '');
  assert.equal(numeric.field('counterAxisSpacing').editorValue, '10');
  assert.equal(auto.field('counterAxisSpacing').editorValue, 'Auto');
  for (const h of [unset, numeric, auto]) {
    assert.equal(h.field('counterAxisSpacing').label, 'Vertical gap between rows');
    assert.deepEqual(h.field('counterAxisSpacing').menu, { kind: 'spacing', property: 'counterAxisSpacing' });
    assert.equal(h.field('counterAxisSpacing').persistent, true);
  }
});
test('SPACE_EVENLY normalizes to the native Auto spacing presentation without a second mode control', () => {
  const node = baseFrame({ layoutMode: 'HORIZONTAL', primaryAxisAlignItems: 'SPACE_EVENLY', counterAxisAlignItems: 'CENTER', itemSpacing: 10 });
  const h = model(node, { deps: { autoLayoutInfo: node => ({ ...node, primaryAxisAlign: 'SPACE_BETWEEN', counterAxisAlign: 'CENTER', padding: {} }) } });
  assert.equal(h.field('itemSpacing').editorValue, 'Auto');assert.equal(h.field('itemSpacing').editable, true);
  assert.equal(h.snapshot.spaceBetween, true);assert.equal(h.snapshot.alignment.find(row => row.selected).label, 'Align center');
  assert.doesNotMatch(h.markup, /Spacing mode/);
});
test('asymmetric and explicitly independent padding preserve column order and selected-all focus', () => {
  const h = model(baseFrame({ layoutMode: 'HORIZONTAL', paddingLeft: 0, paddingRight: 13, paddingTop: 0, paddingBottom: 7 }));
  assert.equal(h.snapshot.padding.independent, true);
  assert.deepEqual(h.snapshot.fields.filter(field => field.row === 'padding-side').map(field => [field.label, field.value]), [
    ['Left padding', 0], ['Right padding', 13], ['Top padding', 0], ['Bottom padding', 7],
  ]);
  const state = storeHarness();state.get().togglePadding();
  assert.equal(state.get().ui.paddingIndependent, true);assert.equal(state.get().focus.key, 'field:paddingLeft');assert.equal(state.get().focus.select, true);
});
test('bound dimensions, padding pairs and STACK_SPACING expose truthful chips and native field mappings', () => {
  const node = baseFrame({ layoutMode: 'HORIZONTAL', itemSpacing: 8, paddingLeft: 16, paddingRight: 16, paddingTop: 56, paddingBottom: 56,
    variableBindings: ['HEIGHT', 'STACK_SPACING', 'STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT', 'STACK_PADDING_TOP', 'STACK_PADDING_BOTTOM'].map(field => ({ field, value: { aliasId: 'size-large' } })) });
  const h = model(node);
  for (const property of ['height', 'itemSpacing', 'horizontal', 'vertical']) {
    assert.equal(h.field(property).binding.id, 'size-large');assert.equal(h.field(property).scrubbable, false);
    const markup = fieldMarkup(h.field(property));assert.match(markup, /Bound to Button-Large/);assert.ok(control(markup, 'Detach variable'));
  }
  assert.deepEqual(layoutVariableFieldsForProperty('horizontal'), ['STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT']);
  assert.deepEqual(layoutVariableFieldsForProperty('vertical'), ['STACK_PADDING_TOP', 'STACK_PADDING_BOTTOM']);
});
for (const property of ['minWidth', 'maxHeight']) test(`pending ${property} remains empty, ordered before alignment and becomes the captured edit target`, () => {
  const h = storeHarness();assert.equal(h.get().constraintDraft(property), true);
  const snapshot = h.get().snapshot, field = snapshot.fields.find(field => field.id === property);
  assert.equal(field.editorValue, '');assert.equal(field.value, null);
  assert.equal(h.get().edit.field.id, property);assert.equal(h.get().focus.key, `field:${property}`);assert.equal(h.get().focus.select, true);
  const markup = renderLayoutSnapshot(snapshot, h.get().ui);
  assert.ok(markup.indexOf(`aria-label="${field.label}"`) < markup.indexOf('>Alignment<'));
});
test('bound min/max controls retain numeric replacement and nested constraint actions', () => {
  const h = model(baseFrame({ layoutMode: 'HORIZONTAL', minWidth: 40, maxWidth: 56, variableBindings: [{ field: 'MIN_WIDTH', value: { aliasId: 'size-small' } }] }));
  assert.equal(h.field('minWidth').binding.id, 'size-small');assert.equal(h.field('maxWidth').value, 56);
  const rows = h.menu({ kind: 'constraint', property: 'minWidth' }).filter(row => !row.divider);
  assert.ok(rows.some(row => row.intent?.kind === 'command' && row.intent.command.kind === 'remove-constraint'));
  assert.ok(rows.some(row => row.intent?.kind === 'variables' && row.intent.property === 'minWidth' && row.intent.filter === 'CREATED_IN_FILE'));
  assert.equal(rows.some(row => row.id === 'current'), false, 'A bound constraint cannot also claim an unbound current-size action');
});

test('mixed frame selection retains shared clip and measured horizontal spacing', () => {
  const entries = selectedEntries([[752, -618, 210, 96], [998, -618, 355, 152]], 'FRAME');
  entries.forEach(entry => entry.inspectorNode.clipsContent = true);
  const h = multiple(entries);
  assert.equal(h.field('width').display, 'Mixed');assert.equal(h.field('height').display, 'Mixed');
  assert.equal(h.snapshot.clip.checked, true);
  const spacing = h.snapshot.fields.find(field => field.target.kind === 'list-spacing');
  assert.equal(spacing.target.axis, 'x');assert.equal(spacing.value, 36);assert.equal(spacing.scrubbable, true);
});
test('fractional loose spacing uses the displayed native precision and locks the full selection', () => {
  const entries = selectedEntries([[-225,-355,300,52], [-369,-203.04,300,220]]);
  let h = multiple(entries), spacing = h.snapshot.fields.find(field => field.target.kind === 'list-spacing');
  assert.equal(spacing.editorValue, '99.96');assert.equal(spacing.editable, true);
  assert.equal(spacing.value, 99.96000000000001);assert.equal(spacing.scrubValue, 99.96000000000001);
  entries[1].locked = true;h = multiple(entries);spacing = h.snapshot.fields.find(field => field.target.kind === 'list-spacing');
  assert.equal(spacing.editable, false);assert.equal(spacing.scrubbable, false);
});
for (const axis of ['x', 'y']) test(`unequal ${axis} list gaps remain editable Mixed without a fabricated scrub origin`, () => {
  const entries = selectedEntries([-455,-355,-216].map(start => axis === 'x' ? [start,0,52,300] : [0,start,300,52]));
  for (const restriction of [null, { locked: true }, { layerVirtual: true }, { movable: false }]) {
    const h = multiple(entries.map((entry,index) => index === 1 && restriction ? { ...entry, ...restriction } : entry));
    const field = h.snapshot.fields.find(field => field.target.kind === 'list-spacing' && field.target.axis === axis);
    assert.equal(field.editorValue, 'Mixed');assert.equal(field.value, null);assert.equal(field.editable, !restriction);assert.equal(field.scrubbable, false);
  }
});
test('aligned multi-row signed spacing preserves both axes and movement restrictions', () => {
  const entries = selectedEntries([[-297,-355,300,52],[-247,-355,300,52],[-297,-323,300,220]]);
  for (const restriction of [null, { locked:true }, { layerVirtual:true }, { movable:false }]) {
    const h = multiple(entries.map((entry,index) => index === 1 && restriction ? { ...entry, ...restriction } : entry));
    assert.deepEqual(h.snapshot.fields.filter(field => field.target.kind === 'list-spacing').map(field => [field.target.axis,field.value,field.editable]), [['x',-250,!restriction],['y',-20,!restriction]]);
    assert.equal((h.markup.match(/design-layout-row--spacing/g)||[]).length,1);
  }
});
test('irregular lists expose two Mixed editable dimensions without single scrub baselines', () => {
  const h = multiple(selectedEntries([[0,0,80,50],[180,20,100,70],[30,160,120,90],[210,190,60,40]], 'VECTOR'));
  const fields = h.snapshot.fields.filter(field => field.target.kind === 'list-spacing');
  assert.equal(fields.length,2);assert.ok(fields.every(field => field.mixed && field.editable && !field.scrubbable));
});
test('ordinary multi dimensions remain editable and aspect-aware without frame-only controls', () => {
  const entries = selectedEntries([[0,0,961,324],[0,400,156,52]]);
  const h = multiple(entries,{isAspectRatioLocked:()=>true});
  for (const axis of ['width','height']) { assert.equal(h.field(axis).editorValue,'Mixed');assert.equal(h.field(axis).editable,true); }
  assert.equal(h.snapshot.aspect.checked,true);assert.equal(h.snapshot.flow.length,0);assert.equal(h.snapshot.clip,null);
  assert.equal(multiple(entries.map(entry=>({...entry,locked:true}))).field('width').editable,false);
});
for (const grid of [false,true]) test(`freeform component-set ${grid?'grid':'column'} exposes authored child spacing only`, () => {
  const node=baseFrame({kind:'COMPONENT_SET'});
  const children=(grid?[[361,-969,170,56],[551,-969,170,56],[361,-893,170,56],[551,-893,170,56]]:[[1192,-861,40,40],[1192,-801,48,48]])
    .map(([x,y,width,height],index)=>({id:String(index),x,y,width,height}));
  const h=model(node,{deps:{nodeById:new Map(children.map(child=>[child.id,child])),childrenById:new Map([[node.id,children.map(child=>child.id)]])}});
  assert.equal(h.snapshot.variant,'inactive');assert.equal(h.snapshot.dimensionLabel,'Resizing');
  const fields=h.snapshot.fields.filter(field=>field.target.kind==='list-spacing');
  assert.deepEqual(fields.map(field=>[field.target.owner,field.target.axis,field.value]),grid?[['component-set','x',20],['component-set','y',20]]:[['component-set','y',20]]);
});

test('freeform Frame and Text sizing menus preserve their distinct captured inventories', () => {
  const parent=baseFrame({id:'parent',layoutMode:'VERTICAL'});
  for(const type of ['FRAME','TEXT']) {
    const h=model(baseFrame({type,parentId:parent.id,width:2776,height:144}),{route:type==='TEXT'?'text':'auto',deps:{nodeById:new Map([[parent.id,parent]])}});
    const labels=h.menu({kind:'sizing',axis:'width'}).filter(row=>!row.divider).map(row=>row.label);
    assert.deepEqual(labels,type==='TEXT'?['Fixed width (2776)','Hug contents','Fill container','Add min width…','Add max width…']:['Fixed width (2776)','Fill container','Add min width…','Add max width…']);
    assert.equal(labels.includes('Apply variable…'),false);
    assert.equal(h.snapshot.dimensionLabel,'Resizing');
  }
});
for(const type of ['RECTANGLE','INSTANCE','SYMBOL','TEXT']) test(`Auto Layout ${type} child keeps child sizing without inheriting parent container controls`,()=>{
  const parent=baseFrame({id:'parent',layoutMode:'VERTICAL'}),node=baseFrame({type,parentId:parent.id,textAutoResize:'WIDTH_AND_HEIGHT'});
  const h=model(node,{route:type==='TEXT'?'text':'auto',deps:{nodeById:new Map([[parent.id,parent]])}});
  assert.equal(h.field('width').menu.kind,'sizing');assert.equal(h.field('height').menu.kind,'sizing');
  if(type==='INSTANCE')assert.ok(h.snapshot.clip);
  if(type==='TEXT'){assert.equal(h.snapshot.textResize.length,3);assert.equal(h.snapshot.flow.length,0);}
  if(type==='RECTANGLE')assert.equal(h.snapshot.flow.length,0);
});

test('settings dialog preserves baseline roles, one radio tab stop and vertical disabling',()=>{
  for(const direction of ['HORIZONTAL','VERTICAL']) {
    const h=model(baseFrame({layoutMode:direction})),menu=menuState({kind:'settings'});
    const markup=renderLayoutComponent(api.InspectorLayoutSettings,{menu,style:{left:1048,top:383}},{snapshot:h.snapshot,menus:[menu]});
    assert.match(markup,/left:1048px;top:383px/);assert.match(markup,/role="dialog" aria-label="Auto layout settings"/);
    for(const label of ['Strokes','Canvas stacking'])assert.equal(control(markup,label).role,'combobox');
    const disabled=control(markup,'Disabled'),enabled=control(markup,'Enabled');
    assert.equal(disabled['aria-checked'],'true');assert.equal(enabled['aria-checked'],'false');
    assert.equal(disabled.tabindex,direction==='HORIZONTAL'?'0':'-1');assert.equal(enabled.tabindex,'-1');
    assert.equal(enabled.source.includes('disabled=""'),direction==='VERTICAL');
  }
});
test('settings Tab follows authored stops, with nested menus excluding baseline and Close',()=>{
  const keys=['menu:settings-choice:strokes','menu:settings-choice:stacking','settings-baseline','settings-close'];
  const focused=[];const controls=keys.map(key=>({focus:()=>focused.push(key)}));
  const dialog={querySelector:selector=>controls[keys.findIndex(key=>selector.includes(`"${key}"`))]};
  for(const nested of [false,true])for(const shiftKey of [false,true])for(let current=0;current<(nested?2:4);current++){
    let prevented=false;
    assert.equal(api.handleLayoutSettingsTab({key:'Tab',shiftKey,currentTarget:dialog,preventDefault:()=>{prevented=true;}},nested,controls[current]),true);
    const size=nested?2:4;assert.equal(focused.at(-1),keys[(current+(shiftKey?-1:1)+size)%size]);assert.equal(prevented,true);
  }
});
test('nested settings Tab/Escape return through the typed parent and preserve selection scope',()=>{
  for(const property of ['strokes','stacking'])for(const shiftKey of [false,true]){
    const h=storeHarness();h.get().openMenu({kind:'settings'},anchor);h.get().openMenu({kind:'settings-choice',property},anchor,true,true);
    const scope=h.get().scope;let stopped=false,prevented=false;
    assert.equal(api.handleLayoutSettingsSubmenuTab({key:'Tab',shiftKey,target:{closest:()=>null},preventDefault:()=>{prevented=true;},stopPropagation:()=>{stopped=true;}},h.get()),true);
    assert.equal(stopped,true);assert.equal(prevented,true);assert.equal(h.get().scope,scope);
    assert.equal(h.get().focus.key,shiftKey?`menu:settings-choice:${property}`:property==='strokes'?'menu:settings-choice:stacking':'settings-baseline');
  }
  const h=storeHarness();h.get().openMenu({kind:'settings'},anchor);h.get().openMenu({kind:'settings-choice',property:'strokes'},anchor,true,true);
  assert.equal(h.get().menuKey('Escape'),true);assert.equal(h.get().menus.length,1);assert.equal(h.get().menus[0].descriptor.kind,'settings');
  assert.equal(h.get().focus.key,'menu:settings-choice:strokes');
  h.get().closeMenu(true,true);assert.equal(h.get().focus.key,'menu:settings');
});

test('Escape on the restored Settings trigger returns to canvas without a selection command', () => {
  // Execute the actual component callback; no browser/DOM implementation is
  // substituted. The React event and native selection endpoint are observers.
  const source = fs.readFileSync(new URL('../src/components/atoms/InspectorLayoutButton.tsx', import.meta.url), 'utf8');
  const compiled = transformSync(source, { loader: 'tsx', jsx: 'automatic', format: 'esm' }).code;
  let owner, callback;
  function find(node, predicate) {
    if (!node || typeof node !== 'object') return;
    if (predicate(node)) return node;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) { const found = find(child, predicate);if (found) return found; }
      } else if (value && typeof value === 'object') { const found = find(value, predicate);if (found) return found; }
    }
  }
  owner = find(parseAst(compiled), node => node.type === 'FunctionDeclaration' && node.id?.name === 'InspectorLayoutMenuTrigger');
  callback = find(owner, node => node.type === 'Property' && node.key?.name === 'onKeyDown')?.value;
  assert.ok(callback, 'Actual Settings trigger key handler exists');
  for (const lifetime of ['current', 'selection', 'page', 'actor', 'readonly', 'newer-menu']) {
    const h = storeHarness();
    h.get().openMenu({ kind: 'settings' }, anchor, true);
    h.get().menuKey('Escape');
    assert.equal(h.get().focus.key, 'menu:settings');
    const scope = h.get().scope, commands = h.calls.filter(call => call[0] === 'execute').length;
    const handler = Function('env', `with(env){return (${compiled.slice(callback.start, callback.end)});}`)({
      inspectorLayoutStore: h.store, key: 'settings', menu: { kind: 'settings' }, open: false, nested: false,
      scope, sameLayoutScope: api.sameLayoutScope,
    });
    if (lifetime === 'selection') h.context.selectionKey = 'replacement';
    if (lifetime === 'page') h.context.pageId = 'replacement';
    if (lifetime === 'actor') h.context.scopeKey = 'doc:replacement';
    if (lifetime === 'readonly') h.context.editable = false;
    if (lifetime === 'newer-menu') h.get().openMenu({ kind: 'variables', property: 'width' }, anchor, true);
    const focusBefore = h.get().focus;
    let prevented = false, stopped = false;
    handler({ key: 'Escape', metaKey: false, ctrlKey: false, preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
    assert.equal(prevented, true);assert.equal(stopped, true);
    if (lifetime === 'current') {
      assert.equal(h.get().focus.key, 'canvas');assert.equal(h.get().scope, scope);
    } else if (lifetime === 'newer-menu') {
      assert.equal(h.get().focus, focusBefore);assert.equal(h.get().menus.at(-1).descriptor.kind, 'variables');
    } else assert.notEqual(h.get().focus?.key, 'canvas', `${lifetime} cannot focus a replacement scene`);
    assert.equal(h.calls.filter(call => call[0] === 'execute').length, commands);
  }
});
test('baseline arrows dispatch one allowed native command and preserve the radio focus',()=>{
  for(const key of ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']){
    const h=storeHarness();let stopped=false;
    assert.equal(api.handleLayoutBaselineKey({key,metaKey:false,ctrlKey:false,nativeEvent:{},preventDefault(){},stopPropagation(){stopped=true;}},false,true,h.get()),true);
    assert.deepEqual(h.calls.find(call=>call[0]==='execute')[1],{kind:'baseline',value:'ENABLED'});assert.equal(h.get().focus.key,'settings-baseline');assert.equal(stopped,true);
  }
});
test('settings preview SVG paths match the immutable native renderer for every preview family',()=>{
  globalThis.window ||= window;
  const node=baseFrame({layoutMode:'HORIZONTAL'});
  for(const [kind,menuId] of [['strokes','layout-settings-strokes'],['stacking','layout-settings-stacking'],['baseline','layout-settings']]){
    const reference=nativeReferenceRenderer({state:{activeDesignMenu:{menuId}},autoLayoutInfo:()=>({layoutMode:'HORIZONTAL'})}).designLayoutSettingsPopoverMarkup(node,{top:383});
    const h=model(node),markup=renderLayoutComponent(api.InspectorLayoutSettingsPreview,{settings:h.snapshot.settings,active:kind});
    const paths=source=>[...source.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(match=>match[1]);
    const referencePreview=reference;
    for(const path of paths(markup))assert.ok(paths(referencePreview).includes(path),`${kind} current preview path remains exact`);
    assert.ok(paths(markup).length>0);
  }
  const active=renderLayoutComponent(api.InspectorLayoutSettingsPreview,{active:'strokes',settings:{strokes:'INCLUDED',stacking:'FIRST_ON_TOP',baseline:true,baselineEnabled:true}});
  assert.match(active,/design-layout-settings-preview--strokes is-active/);
});

const gridNode=()=>baseFrame({layoutMode:'GRID',gridColumnCount:2,gridRowCount:1,
  gridColumnTracks:[{id:'c1',mode:'FILL',value:1,resolvedSize:207},{id:'c2',mode:'FILL',value:1,resolvedSize:207}],
  gridRowTracks:[{id:'r1',mode:'HUG',value:109.62,resolvedSize:109.62}],gridColumnGap:8,gridRowGap:12});
test('Grid swaps alignment for exact dimensions, gaps and automatic positioning',()=>{
  const h=model(gridNode());assert.equal(h.snapshot.alignment.length,0);assert.equal(h.snapshot.grid.columns,2);assert.equal(h.snapshot.grid.rows,1);
  assert.equal(h.snapshot.gridAutoPosition,true);assert.equal(h.field('gridColumnGap').value,8);assert.equal(h.field('gridRowGap').value,12);
  assert.ok(control(h.markup,'Toggle automatic positioning'));assert.match(h.markup,/Current grid dimensions: 2 columns and 1 rows/);
});
test('only direct Grid children expose clamped column and retained row-span controls',()=>{
  for(const mode of ['GRID','HORIZONTAL']){
    const parent={...gridNode(),id:'parent',layoutMode:mode};
    const h=model(baseFrame({type:'RECTANGLE',parentId:parent.id,gridColumnSpan:5.8,gridRowSpan:4.7}),{deps:{nodeById:new Map([[parent.id,parent]])}});
    if(mode==='GRID'){
      assert.equal(h.field('gridColumnSpan').value,2);assert.equal(h.field('gridRowSpan').value,4);assert.equal(h.field('gridRowSpan').max,1);
      assert.equal(control(h.markup,'Column span').role,'spinbutton');assert.equal(control(h.markup,'Row span').role,'spinbutton');
    }else assert.equal(h.snapshot.fields.some(field=>field.row==='span'),false);
  }
});
test('Grid dimensions picker uses actual 12 by 8 controls and scoped typed draft commit',()=>{
  const h=storeHarness(gridNode());assert.equal(h.get().openMenu({kind:'grid-dimensions'},anchor),true);
  const menu=h.get().menus.at(-1),markup=renderLayoutComponent(api.InspectorLayoutGridPicker,{menu,style:{}},h.get());
  assert.match(markup,/role="dialog"/);assert.equal((markup.match(/role="radio"/g)||[]).length,96);
  assert.ok(control(markup,'Number of columns'));assert.ok(control(markup,'Number of rows'));
  h.get().setGridDraft('columns','3');h.get().setGridDraft('rows','2');assert.equal(h.get().commitGrid(),true);
  assert.deepEqual(h.calls.find(call=>call[0]==='execute')[1],{kind:'grid-dimensions',columns:3,rows:2});
});
test('advanced Grid tracks preserve roles, stable IDs, authored metrics and captured native SVGs',()=>{
  const h=model(gridNode()),state={snapshot:h.snapshot,trackSelection:{axis:'column',id:'c1'}};
  const markup=renderLayoutComponent(api.InspectorLayoutTracks,{},state);
  assert.match(markup,/<h1>Grid<\/h1>/);assert.equal((markup.match(/role="grid"/g)||[]).length,2);
  assert.ok(control(markup,'Add column'));assert.ok(control(markup,'Add row'));
  assert.ok(control(markup,'Remove column 1 of 2'));assert.ok(control(markup,'Remove row 1 of 1'));
  assert.match(markup,/Grid column 1 of 2, selected/);assert.match(markup,/value="1fr"/);assert.match(markup,/value="109\.62"/);
  assert.match(markup,/M11\.5 6a\.5\.5 0 0 1 \.5\.5V11/);assert.match(markup,/M6 11\.5a\.5\.5 0 0 1 \.5-.5h11/);
  assert.equal(h.snapshot.grid.tracks[0].id,'c1');assert.equal(h.snapshot.grid.tracks[2].id,'r1');
});
test('advanced Grid sizing and fractions preserve exact choices with current option selection',()=>{
  const h=model(gridNode());
  const column=h.menu({kind:'track-sizing',axis:'column',id:'c1'}),row=h.menu({kind:'track-sizing',axis:'row',id:'r1'});
  assert.deepEqual(column.map(option=>option.label),['Fixed width (207)','Hug contents','Fill container (1fr)']);
  assert.equal(row[0].label,'Fixed height (109.62)');
  const fractions=h.menu({kind:'track-fill',axis:'column',id:'c1'});
  assert.deepEqual(fractions.map(option=>option.label),['0.25fr','0.5fr','0.75fr','1fr','2fr','3fr','4fr','5fr']);
  assert.equal(fractions.find(option=>option.selected).label,'1fr');
  const markup=renderLayoutComponent(api.InspectorLayoutOptionMenu,{menu:menuState({kind:'track-fill',axis:'column',id:'c1'},fractions,5),style:{}},{snapshot:h.snapshot});
  assert.equal((markup.match(/role="option"/g)||[]).length,8);assert.match(markup,/data-activedescendant="true"/);
});
test('Grid keyboard Enter commits once and returns to canvas; fraction arrows stay within options',()=>{
  const h=storeHarness(gridNode()),track=h.get().snapshot.grid.tracks[0];
  const event=key=>({key,shiftKey:false,metaKey:false,ctrlKey:false,nativeEvent:{},currentTarget:{getBoundingClientRect:()=>anchor},preventDefault(){},stopPropagation(){}});
  api.handleLayoutTrackInputKey(event('ArrowDown'),track,h.get());assert.equal(h.get().menus.at(-1).descriptor.kind,'track-fill');
  api.handleLayoutTrackInputKey(event('Escape'),track,h.get());assert.equal(h.get().menus.length,0);
  const fixed={...track,mode:'FIXED'};
  api.handleLayoutTrackInputKey(event('Enter'),fixed,h.get());assert.equal(h.get().focus.key,'canvas');
});

test('Settings sizing popovers and variable empty states retain measured placement',()=>{
  const scope={width:1600,height:900,inspectorLeft:1288};
  const position=api.layoutPopoverPosition({kind:'settings'},anchor,[],scope);
  assert.ok(Number.isFinite(position.left)&&Number.isFinite(position.top));
  for(const kind of ['sizing','constraint']){
    const descriptor=kind==='sizing'?{kind,axis:'width'}:{kind,property:'minWidth'};
    const value=api.layoutPopoverPosition(descriptor,anchor,[],scope);
    assert.equal(value.width,kind==='sizing'?164.71875:178);
  }
});

// Current native record owners replace the retired delegated-event assertions.
// These tests exercise record calculation and scoped dispatch. The separate
// inspector-layout-native-integration suite owns real history/realtime/reflow.
function nativeRecordHarness() {
  const variables = new Map([
    ['number', { id: 'number', resolvedType: 'FLOAT', value: 48 }],
    ['color', { id: 'color', resolvedType: 'COLOR', value: '#fff' }],
  ]);
  const env = {
    explicitAutoLayoutMode, effectiveAutoLayoutChildSizingMode, setAutoLayoutChildSizingMode,
    inferLegacyAutoLayoutAlignment, normalizeGridTracksForNode, createDefaultGridTracks,
    layoutVariableFieldsForProperty, nativeTextInspectorMutationResult, variableBindingScalar,
    nodeById: new Map(), childrenById: new Map(), initialNodeById: new Map(),
    nodeEffectivelyVisible: () => true, importedInstancePrimaryAxisMatchesHugSize: () => false,
    roundMetric: value => Math.round(value * 1000) / 1000,
    gridTrackSourceMetric: value => Math.max(Number(value) || 1, 1),
    lineHeightCss: node => `${node.lineHeightPx || 20}px`,
    textContentForNode: node => node.text || '',
    // Deterministic measurement port: this checks the native constraint/rewrap
    // sequence, not browser font metrics or canvas ink.
    nativeDocumentTextResizeMetrics(node, text, mode) {
      env.measurements.push({ node, text, mode });
      const width = mode === 'HEIGHT' || mode === 'NONE' ? node.width : 120;
      return { mode, width, height: mode === 'HEIGHT' ? Math.ceil(120 / width) * 20 : 20, lineHeightPx: 20 };
    },
    measurements: [],
    prototypePlaybackVariableRecord: id => ({ numberValue: variables.get(id)?.value }),
    resolvedVariableBindingExpression: () => undefined,
  };
  for (const name of [
    'autoLayoutInfo', 'autoLayoutVisibleChildren', 'inspectorAutoLayoutParentNode',
    'isHugSizingToken', 'isFillSizingToken', 'effectiveLayoutSizingModeForAxis',
    'importedAutoLayoutAxisMatchesHugSize', 'normalizedLayoutSizingMode', 'setNodeLayoutSizing',
    'nodeWithFixedAutoLayoutDistributionAxis', 'isAspectRatioLocked', 'setAspectRatioLocked',
    'enableAutoLayoutNode', 'disableAutoLayoutNode', 'selectedGridTracks', 'nodeWithGridTracks',
    'textNodeWithTypographyAutoSize', 'textNodeWithInspectorMutationAutoSize',
    'nodeWithDiscreteTextChoice', 'resolvedVariableBindingScalar', 'variableResolvedType',
    'autoLayoutNumericPropertyRequiresReflow', 'autoLayoutNumericPropertyUsesDirectReflow', 'isAutoLayoutPaddingProperty',
  ]) env[name] = native(name, env);
  const mutators = nativeLayoutVariableMutators();
  const command = createInspectorLayoutRecordCommand({
    ...mutators, layout: env.autoLayoutInfo, enable: env.enableAutoLayoutNode,
    isAspectLocked: env.isAspectRatioLocked, aspect: env.setAspectRatioLocked,
    sizing: env.setNodeLayoutSizing, fixedDistribution: env.nodeWithFixedAutoLayoutDistributionAxis,
    textChoice: env.nodeWithDiscreteTextChoice, autoSizeText: env.textNodeWithInspectorMutationAutoSize,
    tracks: env.selectedGridTracks, withTracks: env.nodeWithGridTracks,
    updateTrack: updateGridTrack, addTrack: addGridTrack, removeTrack: removeGridTrack, reorderTrack: moveGridTrack,
    variableFields: layoutVariableFieldsForProperty, variableBinding: layoutVariableBindingForProperty,
    readVariable: id => variables.get(id), variableType: env.variableResolvedType,
    resolveVariable: env.resolvedVariableBindingScalar, variableModes: () => ({}),
  });
  return { command, env, variables, mutators };
}

test('actual variable command binds both padding aliases and detaches using the resolved native scalar', () => {
  const h = nativeRecordHarness();
  const source = baseFrame({ layoutMode: 'HORIZONTAL', paddingLeft: 3, paddingRight: 9,
    variableBindings: [{ field: 'HEIGHT', value: { aliasId: 'unrelated' } }] });
  const before = structuredClone(source);
  const operation = h.command({ kind: 'variable', property: 'horizontal', id: 'number' });
  const bound = operation.mutate(source);
  assert.deepEqual([bound.paddingLeft, bound.paddingRight], [48, 48]);
  assert.deepEqual(bound.variableBindings.map(binding => [binding.field, binding.value.aliasId]), [
    ['HEIGHT', 'unrelated'], ['STACK_PADDING_LEFT', 'number'], ['STACK_PADDING_RIGHT', 'number'],
  ]);
  assert.deepEqual(source, before);
  h.variables.get('number').value = 52;
  const detached = h.command({ kind: 'variable', property: 'horizontal', id: null }).mutate(bound);
  assert.deepEqual([detached.paddingLeft, detached.paddingRight], [52, 52]);
  assert.deepEqual(detached.variableBindings, source.variableBindings);
  assert.equal(operation.options.directAutoLayoutReflow, true);
  assert.equal(operation.options.reflowAutoLayoutAncestors, false);
  for (const key of ['preserveSceneDocumentRaster', 'preservePendingSceneDocumentRaster', 'preserveCurrentCanvasOnPendingRaster']) assert.equal(operation.options[key], true);
  for (const id of ['missing', 'color']) assert.equal(h.command({ kind: 'variable', property: 'horizontal', id }), null);
});

test('actual numeric gap and padding dispatch removes only its aliases and updates native compatibility fields before the sink', () => {
  const cases = [
    ['itemSpacing', ['itemSpacing', 'primaryAxisSpacing', 'stackSpacing']],
    ['gridColumnGap', ['gridColumnGap', 'itemSpacing', 'primaryAxisSpacing', 'stackSpacing']],
    ['counterAxisSpacing', ['counterAxisSpacing']],
    ['gridRowGap', ['gridRowGap', 'counterAxisSpacing', 'stackCounterSpacing']],
    ['horizontal', ['paddingLeft', 'paddingRight']], ['vertical', ['paddingTop', 'paddingBottom']],
    ['minWidth', ['minWidth']], ['maxHeight', ['maxHeight']],
  ];
  for (const [property, fields] of cases) {
    const node = baseFrame({ layoutMode: 'HORIZONTAL', primaryAxisAlignItems: 'SPACE_BETWEEN', counterAxisAlignContent: 'SPACE_BETWEEN',
      variableBindings: [...layoutVariableFieldsForProperty(property).map(field => ({ field, value: { aliasId: 'bound' } })),
        { field: 'TEXT_DATA', value: { aliasId: 'retained' } }] });
    const before = structuredClone(node), { record, options } = previewNativeLayoutScalar(node, property, 17);
    for (const field of fields) assert.equal(record[field], 17, `${property} native ${field}`);
    assert.deepEqual(Array.from(record.variableBindings, binding => binding.field), ['TEXT_DATA']);
    assert.deepEqual(node, before);assert.equal(options.history, false);assert.equal(options.persist, false);
    assert.equal(options.interactive, true);assert.equal(options.isCurrent(), true);
    if (property === 'itemSpacing') assert.equal(record.primaryAxisAlignItems, 'MIN');
    if (['counterAxisSpacing', 'gridRowGap'].includes(property)) assert.equal(record.counterAxisAlignContent, 'AUTO');
  }
});

for (const direction of ['HORIZONTAL', 'VERTICAL']) test(`${direction} Auto distribution fixes only the owning intrinsic axis through native sizing`, () => {
  const h = nativeRecordHarness();
  const node = baseFrame({ layoutMode: direction, layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
    primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO',
    variableBindings: [{ field: 'STACK_SPACING', value: { aliasId: 'number' } }, { field: 'STACK_COUNTER_SPACING', value: { aliasId: 'number' } }] });
  for (const [property, owningAxis, alignmentField] of [
    ['itemSpacing', direction === 'HORIZONTAL' ? 'width' : 'height', 'primaryAxisAlignItems'],
    ['counterAxisSpacing', direction === 'HORIZONTAL' ? 'height' : 'width', 'counterAxisAlignContent'],
  ]) {
    const result = h.command({ kind: 'spacing', property, value: 'AUTO' }).mutate(node);
    assert.equal(result[owningAxis === 'width' ? 'layoutSizingHorizontal' : 'layoutSizingVertical'], 'FIXED');
    assert.equal(result[owningAxis === 'width' ? 'layoutSizingVertical' : 'layoutSizingHorizontal'], 'HUG');
    assert.equal(result[alignmentField], 'SPACE_BETWEEN');
    assert.equal(layoutVariableBindingForProperty(result, property), null);
    assert.deepEqual([result.width, result.height], [node.width, node.height]);
  }
  assert.deepEqual([node.layoutSizingHorizontal, node.layoutSizingVertical], ['HUG', 'HUG']);
});

test('Text constraint numeric, variable, detach and remove commands call native rewrap after record changes', () => {
  const h = nativeRecordHarness(), node = baseFrame({ type: 'TEXT', text: 'Measured text', textAutoResize: 'WIDTH_AND_HEIGHT', width: 120, height: 20, lineHeightPx: 20 });
  let numeric;
  const writer = createInspectorLayoutScalarWriter({
    ...h.mutators, readSelection: () => ({ node, selection: { isMulti: false, entries: [{ inspectorNode: node }] } }),
    autoSizeText: h.env.textNodeWithInspectorMutationAutoSize, format: String,
    requiresReflow: h.env.autoLayoutNumericPropertyRequiresReflow, directReflow: h.env.autoLayoutNumericPropertyUsesDirectReflow,
    isPadding: h.env.isAutoLayoutPaddingProperty,
    commitSingle(mutator) { numeric = mutator(node);return numeric; },
  });
  assert.equal(writer({ target: { kind: 'property', property: 'maxWidth' } }, 40, { isCurrent: () => true }), true);
  assert.deepEqual([numeric.width, numeric.height, numeric.maxWidth], [40, 60, 40]);
  assert.deepEqual(h.env.measurements.map(call => call.mode), ['WIDTH_AND_HEIGHT', 'HEIGHT']);
  h.env.measurements.length = 0;
  const bound = h.command({ kind: 'variable', property: 'maxWidth', id: 'number' }).mutate(node);
  assert.deepEqual([bound.width, bound.height, bound.maxWidth], [48, 60, 48]);
  assert.equal(layoutVariableBindingForProperty(bound, 'maxWidth').aliasId, 'number');
  h.variables.get('number').value = 60;
  const detached = h.command({ kind: 'variable', property: 'maxWidth', id: null }).mutate(bound);
  assert.deepEqual([detached.width, detached.height, detached.maxWidth], [60, 40, 60]);
  assert.equal(layoutVariableBindingForProperty(detached, 'maxWidth'), null);
  const removed = h.command({ kind: 'remove-constraint', property: 'maxWidth' }).mutate(bound);
  assert.deepEqual([removed.width, removed.height, removed.maxWidth], [120, 20, undefined]);
  assert.equal(bound.maxWidth, 48);assert.equal(node.maxWidth, undefined);
  assert.ok(h.env.measurements.some(call => call.mode === 'HEIGHT' && call.node.width === 48));
});

test('current Text resize choices update the canonical auto-resize field through the actual native command', () => {
  const h = nativeRecordHarness(), node = baseFrame({ type: 'TEXT', text: 'Existing text', textAutoResize: 'NONE' });
  for (const [value, mode] of [['Auto width', 'WIDTH_AND_HEIGHT'], ['Auto height', 'HEIGHT'], ['Fixed size', 'NONE']]) {
    const operation = h.command({ kind: 'text-resize', value }), result = operation.mutate(node);
    assert.equal(result.textAutoResize, mode);assert.equal(result.text, node.text);
    assert.equal(operation.options.kind, 'text');assert.equal(operation.options.directAutoLayoutReflow, true);
  }
  assert.equal(node.textAutoResize, 'NONE');
});

test('native Grid entry consumes inferred uneven track metrics only on entry and retains later decoded tracks', () => {
  const h = nativeRecordHarness();
  h.env.inferredGridDimensions = () => ({ columns: 2, columnSizes: [80, 110], rowSizes: [40, 65] });
  h.env.autoLayoutVisibleChildren = () => [{}, {}, {}, {}];
  const node = baseFrame({ width: 210, height: 130, itemSpacing: 10 });
  const entered = h.env.enableAutoLayoutNode(node, 'GRID');
  assert.deepEqual(entered.gridColumnTracks.map(track => track.resolvedSize), [80, 110]);
  assert.deepEqual(entered.gridRowTracks.map(track => track.resolvedSize), [40, 65]);
  assert.deepEqual(entered.gridColumnTracks.map(track => track.mode), ['FILL', 'FILL']);
  const authored = { ...entered, gridColumnTracks: [{ id: 'decoded-a', mode: 'HUG', value: 83.375, resolvedSize: 83.375 }, { id: 'decoded-b', mode: 'FIXED', value: 121.125, resolvedSize: 121.125 }] };
  assert.deepEqual(h.env.enableAutoLayoutNode(authored, 'GRID').gridColumnTracks.map(track => [track.id, track.mode, track.resolvedSize]), [
    ['decoded-a', 'HUG', 83.375], ['decoded-b', 'FIXED', 121.125],
  ]);
  assert.equal(node.layoutMode, undefined);
});

test('Grid Hug mode clears the authored metric for native reflow and returns focus to its owning combobox', () => {
  const nativeOwner = nativeRecordHarness(), node = gridNode();
  const operation = nativeOwner.command({ kind: 'track-mode', axis: 'column', id: 'c1', value: 'HUG' });
  const result = operation.mutate(node);
  assert.deepEqual([result.gridColumnTracks[0].mode, result.gridColumnTracks[0].value, result.gridColumnTracks[0].resolvedSize], ['HUG', 0, 207]);
  assert.equal(node.gridColumnTracks[0].mode, 'FILL');assert.equal(operation.options.directAutoLayoutReflow, true);
  const h = storeHarness(node);h.get().openMenu({ kind: 'track-sizing', axis: 'column', id: 'c1' }, anchor, true);
  const index = h.get().menus.at(-1).rows.findIndex(row => row.label === 'Hug contents');
  assert.equal(h.get().chooseMenu(index), true);
  assert.equal(h.get().focus.key, 'menu:track-sizing:column:c1');
  assert.equal(h.get().menus.length, 0);
});

test('actual native command dispatcher forwards captured Flow scope and rejects unavailable or retired commands before any port', () => {
  const scope = { scopeKey: 'doc:actor', pageId: 'page', selectionKey: 'selected', editable: true, available: true };
  const h = model(baseFrame({ layoutMode: 'HORIZONTAL' })), calls = [];
  let live = true;
  const operation = { ...scope, isCurrent: () => live };
  const execute = createInspectorLayoutCommandExecutor({
    getContext: () => scope, read: () => h.snapshot,
    flow: (command, captured) => { calls.push([command, captured]);return true; },
    records: () => { throw new Error('Flow must retain its native structural owner'); },
    createVariable: () => { throw new Error('Not a variable command'); }, history: () => { throw new Error('Not a history command'); },
  });
  assert.equal(execute({ kind: 'flow', value: 'VERTICAL' }, operation), true);
  assert.equal(calls[0][1], operation);
  live = false;assert.equal(execute({ kind: 'flow', value: 'GRID' }, operation), false);
  live = true;scope.editable = false;assert.equal(execute({ kind: 'flow', value: 'GRID' }, operation), false);
  scope.editable = true;assert.equal(execute({ kind: 'flow', value: 'invalid' }, operation), false);
  assert.equal(calls.length, 1);
});
