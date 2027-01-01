import { DESIGN_SHADER_FILL_PRESETS as shaderPresets } from './shader-presets.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import * as utils from '../core/utils.js';
import * as contrast from './color-contrast-utils.js';
import * as library from './color-variable-library-picker.js';
import * as styleCatalog from './page-style-catalog-utils.js';
import { providerFillStylesForFilter } from './provider-fill-style-catalogs.js';
import { documentStyleDescription } from './document-style-metadata.js';
import { COLOR_MODELS, colorModelLabelForValue, pickerHsv } from './color-model-data.js';
import { imageEditorScaleMode } from './image-toolbar-presets.js';
import { APPEARANCE_BLEND_MODE_GROUPS, DESIGN_FILL_SWATCHES } from './inspector-options-data.js';
import { ASSET_LIBRARY_SWATCHES } from './assets-data.js';
import { DRAW_COLOR_SWATCHES } from './palette-data.js';
import { paintColorVariableId } from '../data/paint-variable-bindings.js';
import { createVariableResolver, createVariableIdentityMap } from '../data/variable-resolver.js';
import { variableManagerValueForMode, variableManagerValueRecord } from './variable-manager-model.js';
import { fontWeightForStyle } from './typography-mutation-utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const solid = (extra = {}) => ({ type: 'SOLID', color: '#336699', opacity: .4567, ...extra });
const shape = (paint = solid(), collection = 'fills', extra = {}) => ({ id: 'shape', type: 'RECTANGLE', [collection]: [paint], ...extra });
const defaultUi = { tab: 'custom', model: 'hex' };
const uiToState = { tab: 'colorPickerTab', model: 'colorPickerColorModel', blendMenuOpen: 'colorPickerBlendMenuOpen', modelMenuOpen: 'colorPickerModelMenuOpen', contrastOpen: 'colorPickerContrastOpen', contrastDetailsOpen: 'colorPickerContrastDetailsOpen', contrastSettingsOpen: 'colorPickerContrastSettingsOpen', contrastCategory: 'colorPickerContrastCategory', contrastLevel: 'colorPickerContrastLevel', activeGradientStop: 'colorPickerActiveGradientStop', gradientTypeMenuOpen: 'colorPickerGradientTypeMenuOpen', gradientStopColorOpen: 'colorPickerGradientStopColorOpen', mediaScaleMenuOpen: 'colorPickerMediaScaleMenuOpen', patternSourcePicking: 'colorPickerPatternSourcePicking', librarySearch: 'colorPickerLibrarySearch', libraryFilter: 'colorPickerLibraryFilter', libraryMenuOpen: 'colorPickerLibraryMenuOpen', librariesGrid: 'colorPickerLibrariesGrid', swatchSet: 'colorPickerSwatchSet', swatchMenuOpen: 'colorPickerSwatchMenuOpen', shaderOpen: 'colorPickerShaderOpen', shaderSearch: 'colorPickerShaderSearch', shaderUpgradeOpen: 'colorPickerShaderUpgradeOpen', providerStyleViewerId: 'providerFillStyleViewerId' };
function fixture({ variables = [], variableCollections = [], styles = [], providerStyles = [], libraries = [], modes = new Map(), node = shape(), editor = { collection: 'fills', index: 0 }, input = {}, ui = {}, background = '#ffffff' } = {}) {
  const calls = [], state = Object.fromEntries(Object.entries({ ...defaultUi, ...ui }).map(([key, value]) => [uiToState[key] || key, value]));
  const env = { pickerHsv, legacyPickerPosition: null, nativeColorStyleEditor: null, ...library, ...styleCatalog, ...contrast, utils, state, COLOR_MODELS, colorModelLabelForValue, imageEditorScaleMode, APPEARANCE_BLEND_MODE_GROUPS,
    DESIGN_FILL_SWATCHES, ASSET_LIBRARY_SWATCHES, DRAW_COLOR_SWATCHES, DESIGN_SHADER_FILL_PRESETS: shaderPresets, shaderPresets,
    variableManagerValueForMode, variableManagerValueRecord, fontWeightForStyle, paintColorVariableId, providerFillStylesForFilter, documentStyleDescription,
    window: { innerWidth: 1440, innerHeight: 1000 }, figmaIconMarkup: () => '',
    escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    variableById: createVariableIdentityMap(variables), variableResolver: createVariableResolver({ variables, variableCollections }), variableCollections, variables,
    variableLibraries: libraries, providerFillStyles: providerStyles, providerFillStyleById: new Map(providerStyles.map(style => [style.id, style])),
    activeVariableModesForNode: record => { calls.push(['modes', record]);return modes; },
    variableCollectionRows: () => { calls.push(['catalog']);return variableCollections.map(collection => ({ ...collection, variables: variables.filter(variable => variable.collectionId === collection.id) })); },
    localStyleNodes: () => styles,
    designVariableDisplayName: variable => variable.name,
    isPrimitiveShapeDesignSelection: record => record.type === 'RECTANGLE',
    selectionColorVariableIsCompatible: variable => !variable.scopes?.length || variable.scopes.includes('ALL_FILLS'),
    readPaintCollection: (record, collection) => record[collection] || [],
    selectionColorStackPreview: paints => paints.map(paint => paint.color).join(', '),
    styleRefMatchesNode: (ref, style) => ref?.id === style.id,
    sceneDocumentImageHref: paint => { calls.push(['asset', paint]);return paint.imageUrl || paint.posterUrl || ''; },
    sceneDocumentVideoHref: paint => paint.videoUrl || '',
    shortType: value => text(value).toLowerCase().replaceAll('_', ' '),
    selectedLocalInspectorTarget: () => null, selectedNode: () => node, contrastSelectionNode: () => node,
    contrastBackgroundColorForNode: () => background,
    inspectorVariableColorPickerPopoverPosition: () => ({ left: 500, top: 80 }), mediaColorPickerPopoverPosition: () => ({ left: 500, top: 80 }), colorPickerPopoverPosition: () => ({ left: 500, top: 80 }), designInspectorSidePopoverPosition: () => ({ left: 500, top: 80 }),
    cloneVariableDefinitionState: value => value, variableDefinitionStateSignature: () => 'definitions', designVariablesPreviewImportedSignature: 'definitions', variablesPreviewDefinitionsUnchanged: () => true,
    currentPageColorSwatches: () => [{ hex: '000000', bordered: true, usageCount: 3 }, { hex: 'FF0000', opacity: .5, checker: true }],
    wcagContrastRatio: contrast.contrastRatio,
  };
  for (const name of ['currentPickerHsv', 'colorPickerCollectionIsSupported', 'rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken', 'rgbaFromParts', 'rgbaFromPreciseParts', 'rgbToHsv', 'hsvToRgb', 'paintDisplayColor', 'paintPreviewBackground', 'assetPreviewUrlForPaint', 'videoPreviewUrlForPaint', 'designColorPickerVariantForEditor', 'gradientStopsForPaint', 'defaultGradientCompanionColor', 'defaultPaintForType', 'roundMetric', 'imageAdjustmentValues', 'imageAdjustmentFilter', 'imageAdjustmentFilterStyle', 'imageTransformRotationDegrees', 'normalizeLayoutGuide', 'selectedLayoutGuides', 'variableResolvedType', 'variableValueForMode', 'variableValueColor', 'colorContrastRatio', 'paintCssColorWithOpacity']) env[name] = native(name, env);
  const projector = createPaintEditorPresentation(env), args = { active: true, editable: true, node, editor, ...input }, currentUi = { ...defaultUi, ...ui };
  const result = () => projector.read(args, currentUi);
  const html = () => native('designFillColorPickerMarkup', env)(node, editor, { left: 900, right: 920, top: 100, bottom: 124 }, {
    variant: input.variantOverride, itemOverride: input.itemOverride, allowMissingPaint: input.allowMissingPaint,
    dataCollection: input.dataCollection, dataIndex: input.dataIndex, gradientStopIndex: input.gradientStopIndex, activePickerTabOverride: input.activePickerTabOverride,
  });
  return { projector, args, ui: currentUi, env, calls, node, result, html };
}
const text = value => value == null ? '' : String(value);
const deepFreeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze);Object.freeze(value); }return value; };
function tagWith(html, attribute, value) { return [...html.matchAll(/<[^>]+>/g)].map(match => match[0]).find(tag => tag.includes(`${attribute}="${value}"`)); }
function attr(tag, name) { return tag?.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]; }
const drawVariant = { name: 'drawColor', popoverClassName: 'design-color-picker-popover--draw-color', customTabLabel: 'Solid', librariesTabLabel: 'Gradient', showLibrariesTab: true, showCreateStyleAction: false, showPaintTypeControls: false, showBlendControls: false, showContrastControls: false, allowColorModelMenu: true, allowNonSolidPaintTypes: false, customHeight: 444 };
const stopVariant = { name: 'gradientStop', showLibrariesTab: true, showCreateStyleAction: false, showPaintTypeControls: false, showBlendControls: false, showContrastControls: false, allowColorModelMenu: true, allowNonSolidPaintTypes: false };

test('Draw projects the actual chosen gradient type after native value commands and reopening', () => {
  const h = fixture({ node: shape(solid(), 'drawColor'), editor: { collection: 'drawColor', index: 0 },
    input: { variantOverride: drawVariant }, ui: { tab: 'libraries' } });
  const values = createPaintEditorValues(h.env);
  for (const [type, label] of [['GRADIENT_LINEAR', 'Linear'], ['GRADIENT_RADIAL', 'Radial'], ['GRADIENT_ANGULAR', 'Angular'], ['GRADIENT_DIAMOND', 'Diamond']]) {
    const before = structuredClone(h.node.drawColor[0]);
    const result = values.command(h.node.drawColor[0], { kind: 'paint-type', value: type }, { collection: 'drawColor' });
    assert.equal(result.valid, true);assert.equal(result.nextPaint.type, type);
    assert.deepEqual(h.node.drawColor[0], before, 'Value planning remains pure');
    h.node.drawColor[0] = result.nextPaint;
    const projection = h.result();
    assert.equal(projection.gradient.type, type);
    assert.deepEqual(projection.gradient.types.filter(option => option.selected).map(option => option.label), [label]);
    const reopened = fixture({ node: deepFreeze(structuredClone(h.node)), editor: { collection: 'drawColor', index: 0 },
      input: { variantOverride: drawVariant }, ui: { tab: 'libraries' } }).result();
    assert.equal(reopened.gradient.type, type);assert.equal(reopened.paintType.value, type);
    const fill = fixture({ node: shape(result.nextPaint), ui: { tab: 'custom' } }).result();
    assert.equal(fill.gradient.type, type, 'Ordinary Fill retains its existing native type');
  }
});

test('inactive, missing and ineligible picker projections stay cold before helpers and catalog traversal', () => {
  const poison = new Proxy({}, { get() { assert.fail('cold access'); } });
  const p = createPaintEditorPresentation(poison);
  for (const input of [null, {}, { active: false, node: poison }, { active: true, node: null }, { active: true, node: poison, editor: { collection: 'unknown', index: 0 } }, { active: true, node: poison, editor: { collection: 'fills', index: -1 } }]) assert.equal(p.read(input), null);
  const h = fixture({ node: shape() });h.args.editor.index = 2;assert.equal(h.result(), null);assert.equal(h.calls.length, 0);
});

test('all native target variants retain exact tabs, create/type/blend/model capabilities and panel heights', () => {
  for (const collection of ['fills', 'strokes', 'selectionColors', 'pageBackground', 'drawColor', 'designPencilStrokes', 'effects', 'layoutGrids', 'styleVariableDraft', 'gradientStopColor']) {
    const node = shape(solid(), collection), variantOverride = collection === 'drawColor' ? drawVariant : collection === 'gradientStopColor' ? stopVariant : undefined;
    const h = fixture({ node, editor: { collection, index: 0 }, input: { variantOverride }, ui: { modelMenuOpen: true, blendMenuOpen: true } });
    const dto = h.result(), html = h.html();
    if (collection === 'selectionColors') {
      assert.equal(h.env.colorPickerCollectionIsSupported(collection), false, 'Legacy collection gate stays closed');
      assert.equal(html, '', 'The retired palette HTML owner never renders');
      assert.deepEqual(dto.target, { collection: 'selectionColors', sourceIndex: 0, gradientStopIndex: null, createMissing: false });
      assert.deepEqual(dto.variant, { name: 'selectionColors', className: 'design-color-picker-popover--selection-colors', nestedGradientStop: false });
      assert.deepEqual(dto.tabs, [
        { value: 'custom', label: 'Custom', selected: true, enabled: true },
        { value: 'libraries', label: 'Libraries', selected: false, enabled: true },
      ]);
      assert.deepEqual(dto.create, { visible: true, enabled: true, collection: 'selectionColors' });
      assert.equal(dto.paintType.visible, true);assert.equal(dto.paintType.value, 'SOLID');
      assert.deepEqual(dto.paintType.options, [
        { value: 'SOLID', label: 'Solid', selected: true, enabled: true, icon: 'paintSolid' },
        { value: 'GRADIENT_LINEAR', label: 'Gradient', selected: false, enabled: true, icon: 'paintGradient' },
      ]);
      assert.equal(dto.blend.visible, true);assert.equal(dto.blend.open, true);assert.equal(dto.blend.value, 'NORMAL');
      assert.equal(dto.color.visible, true);assert.equal(dto.color.eyedropper, true);
      assert.equal(dto.color.model.enabled, true);assert.equal(dto.color.model.open, true);
      assert.deepEqual(dto.color.model.options.map(row => [row.value, row.label, row.selected, row.enabled]), [
        ['hex', 'Hex', true, true], ['rgb', 'RGB', false, true], ['css', 'CSS', false, true],
        ['hsl', 'HSL', false, true], ['hsb', 'HSB', false, true],
      ]);
      assert.deepEqual(dto.color.model.fields.map(row => [row.key, row.value, row.label, row.enabled]), [
        ['hex', '336699', 'Color', true], ['opacity', '46', 'Opacity', true],
      ]);
      assert.equal(dto.color.alpha.value, 46);assert.equal(dto.color.alpha.fraction, .4567);
      assert.equal(dto.contrast.visible, true);assert.equal(dto.contrast.open, false);
      assert.deepEqual(dto.metrics, { width: 240, height: 473, bottomGap: 16, gradientPanelHeight: 216, gradientStopsListHeight: 64 });
      assert.equal(dto.swatches.visible, true);assert.equal(dto.swatches.rows.length, 2);
      continue;
    }
    assert.equal(dto.tabs.length === 2, !!tagWith(html, 'data-color-picker-tab', 'libraries'), collection);
    assert.equal(dto.create.visible, html.includes('data-design-create-style='));
    assert.equal(dto.paintType.visible, html.includes('aria-label="Paint type"'));
    assert.equal(dto.blend.visible, html.includes('data-color-picker-blend-toggle='));
    assert.equal(dto.color.model.open, html.includes('class="design-color-model-menu"'));
    assert.ok(html.includes(`height:${dto.metrics.height}px;`));
    for (const option of dto.paintType.options) if (dto.paintType.visible) {
      const tag = tagWith(html, 'data-color-picker-paint-type', option.value);
      assert.equal(attr(tag, 'aria-disabled'), String(!option.enabled));
    }
  }
});

test('Selection Colors current DTO preserves contrast and Libraries metrics while legacy HTML stays retired', () => {
  for (const [tab, contrastOpen, height] of [['custom', false, 473], ['custom', true, 521], ['libraries', true, 427]]) {
    const node = deepFreeze(shape(solid(), 'selectionColors'));
    const h = fixture({ node, editor: { collection: 'selectionColors', index: 0 }, ui: { tab, contrastOpen } });
    const dto = h.result();
    assert.equal(h.html(), '');assert.equal(dto.metrics.width, 240);assert.equal(dto.metrics.height, height);
    assert.equal(dto.tab, tab);assert.equal(dto.body, tab);assert.equal(dto.paintType.visible, tab === 'custom');
    assert.deepEqual(dto.tabs.map(row => [row.value, row.label, row.selected, row.enabled]), [
      ['custom', 'Custom', tab === 'custom', true], ['libraries', 'Libraries', tab === 'libraries', true],
    ]);
    assert.deepEqual(dto.create, { visible: true, enabled: true, collection: 'selectionColors' });
    assert.equal(dto.blend.visible, true);assert.equal(dto.color.model.enabled, true);
    assert.equal(dto.contrast.visible, true);assert.equal(dto.contrast.open, contrastOpen);
    assert.ok(Object.isFrozen(dto));assert.deepEqual(JSON.parse(JSON.stringify(dto)), dto);
    assert.deepEqual(node.selectionColors[0], solid(), 'Projection does not rewrite captured paints');
  }
});

test('five color models reuse exact native math, separate color alpha from opacity and never normalize drafts', () => {
  for (const model of ['hex', 'rgb', 'css', 'hsl', 'hsb']) {
    const h = fixture({ node: shape(solid({ color: 'rgba(17, 34, 51, 0.2)', opacity: .4567 })), ui: { model, modelMenuOpen: true } });
    const dto = h.result(), html = h.html();
    assert.equal(dto.color.opacity, .4567);assert.equal(dto.color.alpha.value, 46);assert.equal(dto.color.alpha.fraction, .4567);
    for (const field of dto.color.model.fields) {
      const tag = tagWith(html, 'data-color-picker-field', field.key);assert.ok(tag, field.key);
      assert.equal(attr(tag, 'value'), field.value);assert.equal(attr(tag, 'aria-label'), field.label);
    }
    assert.equal(attr(tagWith(html, 'data-color-picker-control', 'hue'), 'aria-valuenow'), String(dto.color.hue.value));
    assert.ok(html.includes(`left:${dto.color.spectrum.x}px;top:${dto.color.spectrum.y}px`));
  }
});

test('all gradient kinds preserve sorted detached stops, fractional fields, nested stop state and single-stop removal guard', () => {
  for (const type of ['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']) {
    const paint = { type, opacity: .7, gradientStops: [{ position: .805, color: 'rgba(255,0,0,.335)' }, { position: .123, color: '#00ff00' }] };
    const h = fixture({ node: shape(paint), ui: { activeGradientStop: 1, gradientStopColorOpen: 0, gradientTypeMenuOpen: true } });
    const before = structuredClone(paint), dto = h.result(), html = h.html();
    assert.deepEqual(dto.gradient.stops.map(stop => stop.position), [.123, .805]);
    assert.equal(dto.gradient.stops[1].opacityLabel, '34');assert.equal(dto.gradient.stops[0].nestedOpen, true);
    assert.equal(dto.gradient.type, type);assert.equal(dto.color.visible, false);
    for (const stop of dto.gradient.stops) assert.ok(html.includes(`value="${stop.positionLabel}"`));
    assert.ok(html.includes(dto.gradient.preview));assert.deepEqual(paint, before);
  }
  const h = fixture({ node: shape({ type: 'GRADIENT_LINEAR', stops: [{ position: .5, color: '#fff' }] }) });
  assert.equal(h.result().gradient.stops[0].remove, false);assert.ok(!h.html().includes('Delete gradient stop'));
});

test('Draw Gradient tab is projected without converting the native source, while nested stop target remains parent-addressed', () => {
  const node = deepFreeze(shape(solid(), 'drawColor'));
  const h = fixture({ node, editor: { collection: 'drawColor', index: 0 }, input: { variantOverride: drawVariant }, ui: { tab: 'libraries' } });
  const dto = h.result();assert.equal(dto.body, 'custom');assert.equal(dto.tab, 'libraries');assert.ok(dto.gradient);
  assert.equal(node.drawColor[0].type, 'SOLID');assert.ok(h.html().includes('design-color-picker-gradient-panel'));
  const nested = fixture({ node: shape(solid(), 'gradientStopColor'), editor: { collection: 'gradientStopColor', index: 0 }, input: { variantOverride: stopVariant, dataCollection: 'fills', dataIndex: 3, gradientStopIndex: 2 } });
  assert.deepEqual(nested.result().target, { collection: 'fills', sourceIndex: 3, gradientStopIndex: 2, createMissing: false });
  assert.equal(nested.result().metrics.height, 496);assert.equal(nested.result().gradient, null);
});

test('missing-slot display overrides never grant arbitrary mutation; only explicit native apply-style index zero does', () => {
  for (const [index, allowMissingPaint, expected] of [[0, false, false], [0, true, true], [1, true, false]]) {
    const h = fixture({ node: { id: 'n', fills: [] }, editor: { collection: 'fills', index }, input: { itemOverride: solid(), allowMissingPaint } });
    const dto = h.result();assert.equal(dto.editable, expected);assert.equal(dto.color.eyedropper, expected);
    assert.equal(dto.target.createMissing, expected);
  }
  const h = fixture({ node: { id: 'n', effects: [] }, editor: { collection: 'effects', index: 0 }, input: { itemOverride: solid(), allowMissingPaint: true } });assert.equal(h.result().editable, false);
});

test('Image/Video use actual native transforms, adjustments, resource paths and upload/fallback distinctions', () => {
  for (const type of ['IMAGE', 'VIDEO']) for (const hasResource of [true, false]) {
    const paint = { type, imageUrl: hasResource ? '/private/poster.png' : '', videoUrl: type === 'VIDEO' && hasResource ? '/private/video.mp4' : '', imageScaleMode: 'TILE', scale: 1.23456, rotation: 450, mediaName: 'Private clip', imageAdjustments: { exposure: 25, tint: -130 }, imageContrast: 15 };
    const h = fixture({ node: shape(paint), ui: { mediaScaleMenuOpen: true } }), dto = h.result(), html = h.html();
    assert.equal(dto.media.rotation, 90);assert.equal(dto.media.tileScale.value, 123.46);
    assert.equal(dto.media.tileScale.visible, type === 'IMAGE');assert.equal(dto.media.adjustments.length, type === 'VIDEO' ? 0 : 7);
    assert.equal(dto.media.scaleOptions.length, 4);assert.equal(dto.media.uploadLabel, type === 'VIDEO' && hasResource ? 'Replace video' : 'Upload from computer');
    if (type === 'IMAGE') { assert.equal(dto.media.makeImageAction, 'unavailable-hint');assert.equal(dto.media.adjustments.find(row => row.key === 'tint').value, -100);if (hasResource) assert.ok(html.includes(dto.media.filterStyle)); }
    assert.equal(html.includes('<video '), !!dto.media.videoUrl);
    if (hasResource) assert.ok(html.includes(`src="${type === 'VIDEO' ? dto.media.videoUrl : dto.media.assetUrl}"`));
    assert.ok(h.calls.some(call => call[0] === 'asset' && call[1] === paint));
  }
});

test('Pattern and Shader retain all native controls without implying renderer or generation availability', () => {
  const h = fixture({ node: shape({ type: 'PATTERN', patternTile: 'HEXAGONAL', patternScale: 2.123, patternSpacing: { x: -2.4, y: 13.6 }, patternAnchor: 'BOTTOM_RIGHT' }), ui: { patternSourcePicking: true, shaderOpen: true, shaderSearch: 'mesh', shaderUpgradeOpen: true } });
  const dto = h.result(), html = h.html();assert.equal(dto.pattern.rendererSupported, false);assert.equal(dto.pattern.anchors.length, 9);
  assert.deepEqual(dto.pattern.fields.map(field => field.value), ['212%', '-2%', '14%']);
  assert.equal(dto.pattern.tileTypes.find(row => row.selected).value, 'HEXAGONAL');assert.equal(dto.pattern.anchors.find(row => row.selected).value, 'BOTTOM_RIGHT');
  dto.pattern.fields.forEach(field => assert.ok(html.includes(`value="${field.value}"`)));
  assert.equal(dto.shader.rendererSupported, false);assert.equal(dto.shader.createAction, 'upgrade-message');assert.equal(dto.shader.agentsAction, 'hint');assert.equal(dto.shader.presets.length, 1);
  const shaderHtml = native('designShaderFillPickerMarkup', h.env)({ left: 500, top: 80 }, h.args.editor);assert.ok(shaderHtml.includes(dto.shader.presets[0].preview));
  h.ui.shaderSearch = 'does not exist';assert.equal(h.result().shader.emptyText, 'No matching shader fills.');
});

test('contrast uses native thresholds and fallback level without mutating requested UI state', () => {
  const ui = deepFreeze({ contrastOpen: true, contrastSettingsOpen: true, contrastDetailsOpen: true, contrastCategory: 'graphics', contrastLevel: 'AAA' });
  const h = fixture({ ui, node: shape(solid({ color: '#888888', opacity: 1 })) });
  const dto = h.result(), html = h.html();assert.equal(dto.contrast.level, 'AA');assert.equal(h.ui.contrastLevel, 'AAA');
  assert.equal(dto.contrast.levels.find(row => row.value === 'AAA').enabled, false);
  assert.ok(html.includes(`Color contrast ratio: ${dto.contrast.ratioLabel}:1.`));
  assert.equal(dto.contrast.ratio, contrast.contrastRatio(h.env.rgbaParts('#888888'), h.env.rgbaParts('#ffffff')));
  assert.equal(dto.contrast.threshold, 3);assert.equal(dto.contrast.autocorrect, !dto.contrast.pass);
});

const catalogData = () => {
  const variableCollections = [
    { id: 'theme', name: 'Theme', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] },
    { id: 'provider-theme', name: 'Provider', sourceLibraryKey: 'provider', remote: true, modes: [{ id: 'remote', name: 'Remote' }] },
    { id: 'deleted', name: 'Deleted', isSoftDeleted: true, modes: [] },
  ];
  const color = (id, name, value, extra = {}) => ({ id, name, collectionId: 'theme', resolvedType: 'COLOR', scopes: ['ALL_FILLS'], values: [{ modeId: 'light', value: { color: value } }], ...extra });
  const variables = [
    color('white', 'Base/White', '#ffffff'), color('black', 'Base/Black', '#000000'),
    color('surface', 'UI/Surface', '#ff0000', { identityAliases: ['published-surface'], sortPosition: 'a', scopes: ['SHAPE_FILL'], values: [{ modeId: 'light', value: { type: 'ALIAS', aliasId: 'white' } }, { modeId: 'dark', value: { type: 'ALIAS', aliasId: 'black' } }] }),
    color('text-only', 'UI/Text', '#123456', { scopes: ['TEXT_FILL'] }),
    color('deleted-color', 'Removed', '#fedcba', { isSoftDeleted: true }),
    color('empty-scope-color', 'NoScope/Color', '#ff00ff', { scopes: [] }),
    color('empty-scope-alias', 'NoScope/Alias', '#ff00ff', { scopes: [], values: [{ modeId: 'light', value: { type: 'ALIAS', aliasId: 'white' } }] }),
    color('stroke', 'Stroke/Ink', '#00ff00', { scopes: ['STROKE'] }),
    color('remote-color', 'Remote/Green', '#00ff00', { collectionId: 'provider-theme', values: [{ modeId: 'remote', value: { color: '#00ff00' } }] }),
    color('wrong-type', 'Number', '#fff', { resolvedType: 'FLOAT' }),
  ];
  return { variableCollections, variables, libraries: [{ key: 'provider', name: 'iOS and iPadOS 27' }], modes: new Map([['theme', 'dark']]) };
};

test('library projection executes real alias/mode resolution, source filters, soft delete and field scopes', () => {
  const data = catalogData();
  const h = fixture({ ...data, node: shape(solid({ colorVariableId: 'published-surface' })), ui: { tab: 'libraries', libraryMenuOpen: true, libraryFilter: 'local' } });
  const dto = h.result(), html = h.html(), rows = dto.libraries.variableGroups.flatMap(group => group.rows);
  const active = rows.find(row => row.id === 'surface');assert.equal(active.selected, true);assert.equal(active.color, '#000000');
  assert.ok(rows.some(row => row.id === 'empty-scope-color'));assert.ok(!rows.some(row => ['remote-color', 'deleted-color', 'wrong-type', 'text-only', 'stroke'].includes(row.id)));
  for (const row of rows) { assert.ok(html.includes(`data-color-picker-variable-id="${row.id}"`));assert.ok(html.includes(`background:${row.color};`)); }
  assert.equal(dto.libraries.sourceLabel, 'Created in this file');assert.equal(dto.libraries.selectedMenuOffset, 39);
  h.ui.libraryFilter = 'provider';const remote = h.result().libraries;
  assert.deepEqual(remote.variableGroups.flatMap(group => group.rows).map(row => row.id), ['remote-color']);
  assert.equal(remote.providerControlWidth, 156.90625);assert.equal(remote.sourceId, 'provider');
  const stroke = fixture({ ...data, node: shape(solid(), 'strokes'), editor: { collection: 'strokes', index: 0 }, ui: { tab: 'libraries' } });
  const strokeRows = stroke.result().libraries.variableGroups.flatMap(group => group.rows).map(row => row.id);
  assert.ok(strokeRows.includes('empty-scope-alias'));assert.ok(strokeRows.includes('stroke'));assert.ok(!strokeRows.includes('empty-scope-color'));
  assert.ok(!stroke.html().includes('data-color-picker-variable-id="empty-scope-color"'));
});

test('library grouping/search/grid and duplicate style identity retain native presentation and navigation distinctions', () => {
  const styles = [
    { id: 'style-a', name: 'Surface/Card', index: 1, fills: [solid({ color: '#010203' })], description: 'First card' },
    { id: 'style-b', name: 'Surface/Card', index: 2, fills: [solid({ color: '#112233' })] },
  ];
  const providerStyles = [{ id: 'remote-style', name: 'Remote/Matte', sourceLibraryKey: 'provider', catalogOnly: true, fills: [solid()], thumbnailUrl: '/private/style.png', outlined: true, description: 'Provider description', applicationStatus: 'ready' }];
  const h = fixture({ ...catalogData(), styles, providerStyles, node: shape(solid(), 'fills', { fillStyleRef: { id: 'style-b' } }), ui: { tab: 'libraries', librariesGrid: true } });
  const dto = h.result(), html = h.html();assert.equal(dto.libraries.grid, true);assert.ok(html.includes('is-grid'));
  assert.equal(dto.libraries.styleRows.length, 3);assert.equal(dto.libraries.styleRows[1].selected, true);
  assert.notEqual(dto.libraries.styleRows[0].accessibleName, dto.libraries.styleRows[1].accessibleName);
  assert.equal(dto.libraries.styleRows[2].navigation, 'view');assert.equal(dto.libraries.styleRows[0].navigation, 'edit');
  h.ui.librarySearch = 'ui/surface';const queried = h.result().libraries;
  assert.equal(queried.grid, false);assert.equal(queried.gridRequested, true);assert.equal(queried.gridToggleVisible, false);
  assert.deepEqual(queried.variableGroups.flatMap(group => group.rows).map(row => row.id), ['surface']);assert.equal(queried.variableGroups[0].headingVisible, false);
  h.ui.librarySearch = 'no match';assert.equal(h.result().libraries.emptyText, 'No matching colors.');
  h.ui.librarySearch = '';h.ui.libraryFilter = 'local';assert.equal(h.result().libraries.styleRows.length, 2);
  const list = fixture({ styles, providerStyles, ui: { tab: 'libraries', styleEditorId: 'style-b', providerStyleViewerId: 'remote-style' } });
  assert.equal(list.result().libraries.styleRows[1].viewing, true);assert.ok(list.html().includes('data-color-style-editor-open="style-b"'));
});

test('provider viewer is wholly inert, keeps missing-image qualification and never exposes source paints', () => {
  const style = { id: 'provider-placeholder', name: 'Image Placeholder', sourceLibraryKey: 'provider', catalogOnly: true,
    description: 'No local image bytes', definitionStatus: 'missing-image-resource', fills: [{ type: 'IMAGE', opacity: .2 }, solid({ color: '#e3e3e3', providerVariableBindingUnresolved: true })] };
  const h = fixture({ providerStyles: [style], ui: { tab: 'libraries', providerStyleViewerId: style.id } });
  const dto = h.result(), html = h.html(), viewer = dto.nested.providerViewer;
  assert.equal(viewer.missingImageResource, true);assert.equal(viewer.rows.length, 2);assert.equal(viewer.height, 360);
  assert.equal(viewer.rows[1].unresolvedVariable, true);assert.ok(viewer.rows.every(row => row.inert));
  assert.ok(html.includes('is-missing-resource'));assert.ok(html.includes('data-provider-fill-style-viewer-inert="true"'));
  assert.ok(html.includes(`height:${viewer.height}px;`));assert.ok(!Object.values(viewer.rows[0]).includes(style.fills[0]));
  h.ui.tab = 'custom';assert.equal(h.result().nested.providerViewer, null);
});

test('swatch source/color/alpha and imported-preview handling reuse native catalog policy without signature writes', () => {
  const data = catalogData();const h = fixture({ ...data, ui: { swatchSet: 'local', swatchMenuOpen: true } });
  const dto = h.result(), html = h.html();assert.equal(dto.swatches.label, 'Created in this file');
  assert.ok(dto.swatches.rows.some(row => row.hex === '123456'), 'native swatches include definitions beyond field-scope eligibility');
  for (const row of dto.swatches.rows) assert.ok(html.includes(`data-color-picker-swatch="${row.hex}"`));
  const page = fixture();assert.equal(page.result().swatches.rows[0].usageCount, 3);assert.equal(page.result().swatches.rows[1].opacity, .5);
  const names = ['Primitive [ Level 1 ]', 'Tokens [ Level 3 ]', 'Mapped [ Defined Components - Level 4]', 'Theme [ State ]', 'Semantic [ Level 2 ]'];
  const preview = fixture({ variableCollections: names.map((name, index) => ({ id: String(index), name, variables: [] })), ui: { swatchSet: 'local' } });
  const prior = preview.env.designVariablesPreviewImportedSignature;
  assert.deepEqual(preview.result().swatches.rows.map(row => row.hex), ASSET_LIBRARY_SWATCHES.variablesPreviewLocal);
  assert.equal(preview.env.designVariablesPreviewImportedSignature, prior);
  preview.env.variablesPreviewDefinitionsUnchanged = () => false;
  assert.deepEqual(preview.result().swatches.rows.map(row => row.hex), ['000000', 'FF0000']);
});

test('readonly/inert projections preserve display and source navigation while fencing mutation capabilities', () => {
  for (const inert of [false, true]) {
    const h = fixture({ ...catalogData(), input: { editable: false, inert }, ui: { tab: 'libraries' } });
    const dto = h.result();assert.equal(dto.editable, false);assert.equal(dto.interactive, !inert);
    assert.equal(dto.create.enabled, false);assert.ok(dto.paintType.options.every(row => !row.enabled));
    assert.ok(dto.color.model.fields.every(row => !row.enabled));assert.equal(dto.color.eyedropper, false);
    assert.ok(dto.libraries.variableGroups.flatMap(group => group.rows).every(row => !row.enabled));
    assert.ok(dto.tabs.every(row => row.enabled === !inert));assert.ok(dto.libraries.sourceOptions.every(row => row.enabled === !inert));
  }
});

test('the entire picker DTO is immutable JSON scalar data detached from sources, UI and library records', () => {
  const data = catalogData(), node = shape({ type: 'GRADIENT_RADIAL', gradientStops: [{ position: 0, color: '#111' }, { position: 1, color: '#eee' }], opacity: .8 });
  deepFreeze(data.variables);deepFreeze(data.variableCollections);deepFreeze(node);
  const ui = deepFreeze({ tab: 'libraries', activeGradientStop: 1, gradientStopColorOpen: 1, definitionDraftOpen: true, definitionKind: 'variable', definitionAliasPickerOpen: true, styleEditorId: 'edit', styleEditorDirty: true });
  const before = structuredClone({ node, variables: data.variables, collections: data.variableCollections, ui });
  const h = fixture({ ...data, node, ui }), result = h.result();
  const visit = value => {
    if (value === null || ['string', 'boolean'].includes(typeof value)) return;
    if (typeof value === 'number') { assert.ok(Number.isFinite(value));return; }
    assert.equal(typeof value, 'object');assert.ok(Object.isFrozen(value));
    assert.ok(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);
    assert.notEqual(value, node);assert.ok(!data.variables.includes(value));Object.values(value).forEach(visit);
  };
  visit(result);assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  assert.deepEqual({ node, variables: data.variables, collections: data.variableCollections, ui }, before);
  assert.deepEqual(result.nested, { gradientStopColorOpen: 1, providerViewer: null, styleEditorId: 'edit', styleEditorDirty: true, definitionDraftOpen: true, definitionKind: 'variable', definitionAliasPickerOpen: true });
});

test('actual Effect entrance supplies solid display alpha without rewriting the effect, and guides use color alpha', () => {
  const effect = deepFreeze({ type: 'DROP_SHADOW', color: 'rgba(12,34,56,0.23)', opacity: .9, offset: { x: 3, y: 4 } });
  const h = fixture({ node: shape(effect, 'effects'), editor: { collection: 'effects', index: 0 } });
  let forwarded;
  h.env.designFillColorPickerMarkup = (node, editor, anchor, options) => { forwarded = { node, editor, anchor, options };return 'captured'; };
  assert.equal(native('designEffectColorPickerMarkup', h.env)(h.node, h.args.editor, { getBoundingClientRect: () => ({ left: 900, top: 100 }) }), 'captured');
  const dto = h.projector.read({ ...h.args, itemOverride: forwarded.options.itemOverride });
  assert.equal(dto.color.opacity, .23);assert.equal(dto.paintType.value, 'SOLID');assert.equal(dto.create.visible, false);
  assert.equal(effect.type, 'DROP_SHADOW');assert.equal(effect.opacity, .9);
  const guide = fixture({ node: shape({ type: 'ROWS', color: 'rgba(255,0,0,.12)', opacity: .8 }, 'layoutGrids'), editor: { collection: 'layoutGrids', index: 0 }, ui: { model: 'rgb', modelMenuOpen: true } });
  assert.equal(guide.result().color.opacity, .12);assert.equal(guide.result().color.model.value, 'hex');
  assert.equal(guide.result().color.model.enabled, false);assert.equal(guide.result().color.model.open, false);
  assert.equal(attr(tagWith(guide.html(), 'data-color-picker-field', 'opacity'), 'value'), '12');
});

test('paint Blend menus omit pass-through and preserve native group/active state for every supported mode', () => {
  const h = fixture({ node: shape(solid({ blendMode: 'MULTIPLY' })), ui: { blendMenuOpen: true } });
  const dto = h.result(), html = h.html(), rows = dto.blend.groups.flat();
  assert.ok(!rows.some(row => row.value === 'PASS_THROUGH'));assert.equal(rows.find(row => row.selected).value, 'MULTIPLY');
  for (const row of rows) assert.equal(attr(tagWith(html, 'data-color-picker-blend-mode', row.value), 'aria-checked'), String(row.selected));
  assert.equal(dto.blend.groups.length, APPEARANCE_BLEND_MODE_GROUPS.map(group => group.filter(row => row.value !== 'PASS_THROUGH')).filter(group => group.length).length);
});
