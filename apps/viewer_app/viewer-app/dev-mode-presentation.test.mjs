import assert from 'node:assert/strict';
import test from 'node:test';
import { readDevModeInspectorPresentation } from './dev-mode-presentation.js';
import { DEV_MODE_PLUGINS, devModeAssets, devModeCodeText,
  devModeCssDeclarations, devModeSelectionColors } from './dev-mode-inspector.js';
import { devModeCodeConnectSnippet } from './dev-mode-code-connect.js';
import { devModeHandoffRevisionInfo } from './dev-mode-handoff.js';

const ui = { view: 'code', language: 'css', unit: 'px', query: '' };
const node = { id: '41:2', pageId: 'page', name: 'Primary <Button>', type: 'FRAME',
  x: -12.345, y: 24.256, width: 160.555, height: 48.004,
  layoutMode: 'HORIZONTAL', itemSpacing: 8.126, paddingTop: 12.125, paddingRight: 16,
  paddingBottom: 12.125, paddingLeft: 16, primaryAxisAlignItems: 'CENTER', counterAxisAlignItems: 'CENTER',
  cornerRadius: 8, opacity: .75,
  fills: [{ type: 'SOLID', color: '#0D99FF', privatePaint: { retain: true } }],
  strokes: [{ type: 'SOLID', color: '#FFFFFF', opacity: .2 }], strokeWeight: 1.126,
  effects: [{ type: 'DROP_SHADOW', color: '#000000', offset: { x: 0, y: 2 }, radius: 4 }],
  privateRecord: { value: 'NATIVE_PRIVATE_CANARY' } };

function assertFrozenScalars(value) {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return;
  assert.equal(typeof value, 'object');
  assert.ok(Object.isFrozen(value));
  assert.ok(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);
  for (const child of Object.values(value)) assertFrozenScalars(child);
}

test('complete Inspect projection uses actual native code, declarations, colors and assets in their original order', () => {
  const before = structuredClone(node);
  const snapshot = readDevModeInspectorPresentation(ui, node);
  assert.equal(snapshot.visible, true);
  assert.equal(snapshot.empty, false);
  assert.equal(snapshot.targetId, node.id);
  assert.equal(snapshot.name, node.name);
  assert.equal(snapshot.type, 'FRAME');
  assert.equal(snapshot.glyph, 'F');
  assert.equal(snapshot.code, devModeCodeText(node, 'css', 'px'));
  const declarations = devModeCssDeclarations(node);
  const rows = snapshot.properties.flatMap(group => group.rows.map(row => ({ section: group.title, ...row })));
  assert.deepEqual(rows, declarations.map((declaration, index) => ({ ...declaration, index })));
  assert.deepEqual(snapshot.colors, devModeSelectionColors(node).map(({ css, source }, index) => ({ index, css, source })));
  assert.deepEqual(snapshot.assets, devModeAssets(node).map((asset, index) => ({ index, ...asset })));
  assert.equal(snapshot.canCopyCode, true);
  assert.equal(snapshot.canCopyLink, true);
  assert.equal(snapshot.canCopyColors, true);
  assert.equal(snapshot.canRunPlugin, true);
  assertFrozenScalars(snapshot);
  assert.deepEqual(node, before);
});

test('box-model labels retain presentation rounding, fractional padding, nonnegative border and native fallback fields', () => {
  assert.deepEqual(readDevModeInspectorPresentation(ui, node).box, {
    x: '-12.34', y: '24.26', width: '160.56', height: '48',
    top: '12.125', right: '16', bottom: '12.125', left: '16', border: '1.13', gap: '8.13',
  });
  assert.deepEqual(readDevModeInspectorPresentation(ui, { id: 'fallback', stackVerticalPadding: 3.375,
    stackHorizontalPadding: 4.625, primaryAxisSpacing: -1.235, strokeWeight: -8 }).box, {
    x: '0', y: '0', width: '0', height: '0', top: '3.375', right: '4.625', bottom: '3.375', left: '4.625',
    border: '0', gap: '-1.24',
  });
});

for (const [language, units, fallback] of [
  ['css', [['px', 'px'], ['rem', 'rem']], 'px'],
  ['swiftui', [['pt', 'pt'], ['px', 'px']], 'pt'],
  ['uikit', [['pt', 'pt'], ['px', 'px']], 'pt'],
  ['compose', [['dp', 'dp'], ['sp', 'sp'], ['px', 'px']], 'dp'],
  ['xml', [['dp', 'dp'], ['sp', 'sp'], ['px', 'px']], 'dp'],
  ['json', [['px', 'raw']], 'px'],
]) test(`${language}: native output and every displayed unit option remain coherent`, () => {
  for (const [unit] of units) {
    const snapshot = readDevModeInspectorPresentation({ ...ui, view: 'list', language, unit }, node);
    assert.equal(snapshot.language, language);
    assert.equal(snapshot.unit, unit);
    assert.equal(snapshot.view, 'list');
    assert.equal(snapshot.codeLabel, language.toUpperCase());
    assert.equal(snapshot.code, devModeCodeText(node, language, unit));
    assert.deepEqual(snapshot.units, units.map(([value, label]) => ({ value, label })));
    assert.deepEqual(snapshot.languages.map(option => option.value), ['css', 'swiftui', 'uikit', 'compose', 'xml', 'json']);
    assertFrozenScalars(snapshot);
  }
  assert.equal(readDevModeInspectorPresentation({ ...ui, language, unit: 'invalid' }, node).unit, fallback);
});

test('assets retain visible IMAGE/VIDEO fill and preset order plus actual selected vector/render fallback', () => {
  const source = { id: 'assets', name: 'Assets', fills: [
    { type: 'IMAGE', name: 'Hidden', imageRef: 'hidden', visible: false },
    { type: 'IMAGE', name: 'Hero', imageRef: 'image-ref' },
    { type: 'VIDEO', videoRef: 'video-ref' },
  ], exportSettings: [{ format: 'SVG', suffix: '@vector' }, { name: 'Large', format: 'PNG', suffix: '@2x' }] };
  assert.deepEqual(readDevModeInspectorPresentation(ui, source).assets, [
    { index: 0, name: 'Hero', detail: 'image-ref', type: 'IMAGE' },
    { index: 1, name: 'Video fill 2', detail: 'video-ref', type: 'VIDEO' },
    { index: 2, name: 'Export 1', detail: 'SVG · @vector', type: 'EXPORT' },
    { index: 3, name: 'Large', detail: 'PNG · @2x', type: 'EXPORT' },
  ]);
  assert.equal(readDevModeInspectorPresentation(ui, { id: 'vector', vectorPaths: [] }).assets[0].type, 'SVG');
  assert.equal(readDevModeInspectorPresentation(ui, { id: 'shape', type: 'RECTANGLE' }).assets[0].type, 'PNG');
});

test('Plugins query and private result use the legacy exact source-local target gate without exposing copy payload', () => {
  const local = { ...node, id: 'inspector-local-render-id', sourceLocalObjectId: 'local-node-1' };
  const privateResult = { pluginId: 'design-lint', nodeId: local.sourceLocalObjectId, title: 'Design Lint',
    lines: ['No common handoff issues found.'], copyText: 'NATIVE_PRIVATE_CANARY', privateOperation: () => {} };
  const snapshot = readDevModeInspectorPresentation({ ...ui, query: '  LiNt  ' }, local, null, 'plugins', null, privateResult);
  assert.equal(snapshot.tab, 'plugins');
  assert.deepEqual(snapshot.plugins, [DEV_MODE_PLUGINS.find(plugin => plugin.id === 'design-lint')]);
  assert.deepEqual(snapshot.pluginResult, { title: 'Design Lint', lines: ['No common handoff issues found.'], canCopy: true });
  assert.ok(!JSON.stringify(snapshot).includes('NATIVE_PRIVATE_CANARY'));
  assert.equal(readDevModeInspectorPresentation(ui, local, null, 'plugins', null,
    { ...privateResult, nodeId: local.id }).pluginResult, null);
  assert.equal(readDevModeInspectorPresentation(ui, local, null, 'plugins', null,
    { ...privateResult, copyText: '' }).pluginResult.canCopy, false);
  assert.deepEqual(readDevModeInspectorPresentation({ ...ui, query: 'no match xyz' }, local, null, 'plugins').plugins, []);
  assertFrozenScalars(snapshot);
});

test('Code Connect projects current native snippets for React/SwiftUI/Compose and source precedence without mapping records', () => {
  for (const language of ['React', 'SwiftUI', 'Compose']) {
    const source = { ...node, componentProperties: { Label: { value: 'Publish' }, Disabled: { value: false } },
      mainComponent: { code_connect: { componentName: 'Button', language, filePath: 'src/Button',
        sourceUrl: 'https://example.test/Button', importPath: '@product/ui',
        props: { Label: { codeName: 'label' }, Disabled: { codeName: 'disabled', defaultValue: true } },
        privateMapping: { value: 'NATIVE_PRIVATE_CANARY' } } } };
    const snapshot = readDevModeInspectorPresentation(ui, source);
    assert.deepEqual(snapshot.codeConnect, { componentName: 'Button', source: 'src/Button',
      snippet: devModeCodeConnectSnippet(source) });
    assert.ok(!JSON.stringify(snapshot).includes('NATIVE_PRIVATE_CANARY'));
    assertFrozenScalars(snapshot);
  }
  assert.equal(readDevModeInspectorPresentation(ui, node).codeConnect, null);
});

test('handoff Live/current/stale/unavailable/version-only labels match actual native revision data', () => {
  const currentUrl = 'http://localhost/design/?handoff-revision=8&version-id=v8';
  const cases = [
    [devModeHandoffRevisionInfo('http://localhost/design/', 9),
      { tone: 'unpinned', title: 'Live document', detail: 'Create a layer link to pin an immutable handoff version.' }],
    [devModeHandoffRevisionInfo(currentUrl, 8),
      { tone: 'pinned', title: 'Handoff version is current', detail: 'Revision 8 · immutable v8' }],
    [devModeHandoffRevisionInfo(currentUrl, 9),
      { tone: 'stale', title: 'Handoff version differs', detail: 'Revision 8 · live revision 9 · immutable v8' }],
    [devModeHandoffRevisionInfo(currentUrl, null),
      { tone: 'pinned', title: 'Pinned handoff version', detail: 'Revision 8 · immutable v8' }],
    [devModeHandoffRevisionInfo('http://localhost/design/?version-id=v8', 8),
      { tone: 'pinned', title: 'Handoff version is current', detail: 'immutable v8' }],
  ];
  for (const [revision, expected] of cases) {
    assert.deepEqual(readDevModeInspectorPresentation(ui, node, null, 'inspect', revision).handoff, expected);
  }
});

test('no-selection/Page and Plugins empty targets retain explicit scalar shape and disable target operations', () => {
  for (const tab of ['inspect', 'plugins']) {
    const snapshot = readDevModeInspectorPresentation(ui, null, { id: 'page', name: 'Page One' }, tab);
    assert.equal(snapshot.empty, true);
    assert.equal(snapshot.emptyTitle, 'Page One');
    assert.equal(snapshot.targetId, '');
    assert.equal(snapshot.code, '');
    assert.deepEqual(snapshot.properties, []);
    assert.deepEqual(snapshot.colors, []);
    assert.deepEqual(snapshot.assets, []);
    assert.equal(snapshot.canCopyCode, false);
    assert.equal(snapshot.canCopyLink, false);
    assert.equal(snapshot.canCopyColors, false);
    assert.equal(snapshot.canRunPlugin, false);
    assert.equal(snapshot.plugins.length, 4);
    assertFrozenScalars(snapshot);
  }
});

test('exact whitelist freezes only scalar output, preserves native inputs, and drops services, callbacks and private roots', () => {
  const callback = () => { throw Error('Private callback must not be invoked'); };
  const nativeNode = { ...node, services: { callback }, expression: { callback }, history: { undo: [] },
    dom: { nodeType: 1, ownerDocument: { callback } } };
  const privateResult = { nodeId: node.id, title: 'Result', lines: ['Allowed scalar line', { callback }, callback],
    copyText: 'NATIVE_PRIVATE_CANARY', receipts: { callback } };
  const snapshot = readDevModeInspectorPresentation({ ...ui, unknownUi: { callback } }, nativeNode,
    { name: 'Page', unknownRecord: { callback } }, 'inspect', { pinned: false, services: { callback } }, privateResult);
  assert.deepEqual(Object.keys(snapshot), [
    'visible', 'tab', 'empty', 'emptyTitle', 'targetId', 'name', 'type', 'glyph', 'view', 'language', 'unit', 'languages', 'units',
    'code', 'codeLabel', 'properties', 'colors', 'assets', 'box', 'handoff', 'codeConnect', 'plugins', 'pluginResult',
    'canCopyCode', 'canCopyLink', 'canCopyColors', 'canRunPlugin',
  ]);
  assert.deepEqual(snapshot.pluginResult.lines, ['Allowed scalar line']);
  assertFrozenScalars(snapshot);
  assert.equal(nativeNode.services.callback, callback);
  assert.deepEqual(nativeNode.privateRecord, node.privateRecord);
  assert.equal(privateResult.copyText, 'NATIVE_PRIVATE_CANARY');
  assert.ok(!JSON.stringify(snapshot).includes('NATIVE_PRIVATE_CANARY'));
  assert.equal(readDevModeInspectorPresentation({ language: callback, unit: callback, view: callback }, node).language, 'css');
});
