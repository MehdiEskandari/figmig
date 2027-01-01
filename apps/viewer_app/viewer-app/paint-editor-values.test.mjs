import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { pickerHsv, pickerPointerHsv } from './color-model-data.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { parseAst } from 'rolldown/parseAst';
import * as utils from '../core/utils.js';
import { paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { imagePaintForScaleMode, imagePaintForTileScalePercent, imagePaintAfterQuarterTurn } from './image-paint-editor-lifecycle.js';
import { documentRecordsEquivalent } from '../core/document-records.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
function block(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Installed callback ${start}`);
  return source.slice(from, to);
}
const gradientAction = block('      const gradientAction = event.target.closest(', '      const patternMode = event.target.closest(');
const patternActions = block('      const patternTileType = event.target.closest(', '      const patternSource = event.target.closest(');
const patternField = block('      const patternField = event.target.closest(', '      const mediaTileScale = event.target.closest(');
const mediaField = block('      const mediaField = event.target.closest(', '      const mediaAdjust = event.target.closest(');
const mediaRotate = block('      const mediaRotate = event.target.closest(', '      const mediaMakeImage = event.target.closest(');
const mediaMode = block('      const mediaScale = event.target.closest(', '      const mediaScaleToggle = event.target.closest(');
function swatchDelegate() {
  const pending = [parseAst(source)], matches = [];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'BlockStatement') for (const [index, statement] of node.body.entries()) {
      const declaration = statement.type === 'VariableDeclaration' && statement.declarations[0];
      if (declaration?.id?.name !== 'swatch' || declaration.init?.arguments?.[0]?.value !== '[data-color-picker-swatch]') continue;
      const branch = node.body[index + 1];
      assert.equal(branch?.type, 'IfStatement');assert.equal(branch.test?.name, 'swatch');
      matches.push(source.slice(statement.start, branch.end));
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) pending.push(...value);
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
  assert.equal(matches.length, 1, 'One installed swatch declaration and its own native branch');
  return matches[0];
}
const swatchAction = swatchDelegate();
const solid = (extra = {}) => ({ type: 'SOLID', color: 'rgba(51,102,153,0.337)', opacity: .4567,
  visible: false, blendMode: 'MULTIPLY', custom: { retain: [1, 2] }, ...extra });
const gradient = (extra = {}) => ({ ...solid(), type: 'GRADIENT_LINEAR',
  gradientStops: [{ position: .8, color: 'rgba(10,20,30,0.337)', metadata: 'native normalizer removes this' },
    { position: 0, color: 'rgba(255,255,255,0.671)' }],
  gradientHandlePositions: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }], ...extra });
const deepFreeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze);Object.freeze(value); }
  return value;
};

function harness(initial, context = {}) {
  let paint = structuredClone(initial);
  const state = { colorPickerColorModel: context.model || 'hex', colorPickerActiveGradientStop: context.activeGradientStop || 0,
    colorPickerGradientStopColorOpen: null, colorPickerDrag: null, imageToolbarMode: 'crop' };
  const env = {
    pickerHsv, pickerPointerHsv, legacyPickerPosition: null,
    utils, state, paintWithoutColorVariableBinding, imagePaintForScaleMode, imagePaintForTileScalePercent, imagePaintAfterQuarterTurn,
    selectedNode: () => ({ fills: [paint] }), currentPage: () => ({ id: 'page' }),
    colorPickerCollectionPaint: () => paint, activeDrawPaint: () => paint, pageBackgroundSyntheticPaint: () => paint,
    selectedLayoutGuides: () => [paint], normalizeLayoutGuide: value => value,
    updatePaintCollection: (_collection, _index, mutate) => { paint = mutate(structuredClone(paint)); },
    updateDrawPaint: mutate => { paint = mutate(structuredClone(paint)); },
    updateLayoutGuide: (_index, mutate) => { paint = mutate(structuredClone(paint)); },
    renderDesignFlyouts() {}, renderInspector() {}, refreshGradientChromeForPicker() {}, syncVisibleGradientStopDom() {},
    updateActiveColorPickerPreviewControls() {}, flashToolHint() {}, persistCommittedPaintMutation() {},
    clearPaintMutationRefresh() {}, schedulePaintMutationRefresh() {}, focusColorPickerMediaScaleTrigger() {},
    enterImageToolbarMode() {},
  };
  for (const name of ['pickerPaint', 'currentPickerHsv', 'colorPickerCollectionIsSupported', 'colorPickerControlIsCurrent', 'rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'rgbaFromParts', 'rgbaFromPreciseParts',
    'rgbToHsv', 'hsvToRgb', 'paintDisplayColor', 'defaultGradientCompanionColor', 'defaultPaintForType',
    'gradientStopsForPaint', 'paintWithGradientStops', 'paintWithPickerColor', 'gradientStopInsertIndex',
    'gradientStopColorAtPosition', 'gradientStopColorIndexFromDataset', 'colorPickerCommitOptions',
    'colorPickerCommitOptionsForCollection', 'updatePaintGradientStop', 'updatePaintGradientStopColor',
    'updatePaintGradientStops', 'setGradientStopPosition', 'commitGradientPickerFieldValue',
    'addGradientStop', 'removeGradientStop', 'gradientStopCountForCollection', 'setPaintCollectionType',
    'setPaintCollectionBlendMode', 'gradientHandlePositionPoints', 'normalizedGradientHandleTriplet',
    'gradientPaintTransformForType', 'gradientPaintTransformFromHandles', 'gradientPaintTransformFromThreeHandles',
    'invertPaintMatrix', 'transformPaintPoint', 'linearGradientHandleAttrs', 'radialGradientHandleAttrs',
    'mediaAdjustmentPatch', 'normalizeLayoutGuide', 'roundMetric', 'updateMediaTileScaleFromInput', 'commitMediaAdjustmentInput',
    'commitFillColorPickerField', 'updateFillColorFromPickerControl']) env[name] = native(name, env);
  const planner = createPaintEditorValues(env);
  const collection = context.collection || 'fills';
  const dataset = extra => ({ designCollection: collection, designIndex: '0', ...extra });
  const eventFor = (selector, data) => ({ detail: 0, target: { closest: query => query === selector ? { dataset: dataset(data) } : null } });
  const executeBlock = (text, event) => Function('env', 'event', `with(env){${text}}`)(env, event);
  function channels(value, field) {
    const color = Number.isInteger(context.gradientStopIndex) ? env.gradientStopsForPaint(paint)[context.gradientStopIndex].color : env.paintDisplayColor(paint);
    const rgb = env.rgbaParts(color), hsv = env.rgbToHsv(rgb), hsl = utils.rgbToHsl(rgb);
    const names = { red: 'r', green: 'g', blue: 'b', hue: 'h', saturation: 's', brightness: 'b', lightness: 'l' };
    const values = context.model === 'rgb' ? { r: rgb.r, g: rgb.g, b: rgb.b }
      : context.model === 'hsl' ? { h: Math.round(hsl.h), s: Math.round(hsl.s * 100), l: Math.round(hsl.l * 100) }
        : { h: Math.round(hsv.h), s: Math.round(hsv.s * 100), b: Math.round(hsv.v * 100) };
    if (Number.isInteger(context.gradientStopIndex)) values.opacity = Math.round((rgb.a ?? 1) * 100);
    for (const [key, raw] of Object.entries(context.modelValues || {})) values[names[key] || key] = raw;
    values[names[field] || field] = value;
    return { names, values };
  }
  function legacyValue(control, value) {
    if (control.kind === 'field' && !['scale', 'rotation'].includes(control.field)) {
      const fields = channels(value, control.field);
      return env.commitFillColorPickerField({ value, dataset: dataset({ colorPickerField: fields.names[control.field] || control.field,
        ...(Number.isInteger(context.gradientStopIndex) ? { colorPickerGradientStopColorIndex: String(context.gradientStopIndex) } : {}) }),
        closest: () => ({ querySelector: selector => {
          const field = selector.match(/="([^"]+)"/)[1];
          return Object.hasOwn(fields.values, field) ? { value: String(fields.values[field]) } : null;
        } }) });
    }
    if (control.kind === 'gradient-field') return env.commitGradientPickerFieldValue(collection, 0, control.stopIndex, control.field, value);
    if (control.kind === 'gradient-stop') { env.setGradientStopPosition(collection, 0, control.stopIndex, value);return true; }
    if (['spectrum', 'hue', 'alpha'].includes(control.kind)) {
      env.updateFillColorFromPickerControl({ dataset: dataset({ colorPickerControl: control.kind,
        ...(Number.isInteger(context.gradientStopIndex) ? { colorPickerGradientStopColorIndex: String(context.gradientStopIndex) } : {}) }),
        getBoundingClientRect: () => ({ left: 20, top: 30, width: 224, height: 128 }) }, {
        clientX: control.kind === 'spectrum' ? 20 + value.x * 224 : 32 + value * 200,
        clientY: control.kind === 'spectrum' ? 30 + value.y * 128 : 30,
      });return true;
    }
    if (control.kind === 'media-adjustment') return env.commitMediaAdjustmentInput({ value: String(value), dataset: dataset({ colorPickerMediaAdjust: control.field }) });
    if (control.kind === 'pattern-field') {
      const target = { value, dataset: dataset({ colorPickerPatternField: control.field }) };
      executeBlock(patternField, { target: { closest: () => target } });return Number.isFinite(Number.parseFloat(String(value).replace(/[^0-9+-.]/g, '')));
    }
    if (control.field === 'scale') return env.updateMediaTileScaleFromInput({ value, dataset: dataset({}) });
    if (control.field === 'rotation') {
      executeBlock(mediaField, { target: { closest: () => ({ value, dataset: dataset({}) }) } });
      return Number.isFinite(Number.parseFloat(String(value).replace(/[^0-9+-.]/g, '')));
    }
    throw new Error(`Uncovered native control ${JSON.stringify(control)}`);
  }
  function legacyCommand(command) {
    if (command.kind === 'paint-type') env.setPaintCollectionType(collection, 0, command.value);
    else if (command.kind === 'blend') env.setPaintCollectionBlendMode(collection, 0, command.value);
    else if (command.kind === 'swatch') executeBlock(swatchAction, eventFor('[data-color-picker-swatch]', {
      colorPickerSwatch: command.color, colorPickerOpacity: String(command.opacity),
      ...(Number.isInteger(context.gradientStopIndex) ? { colorPickerGradientStopColorIndex: String(context.gradientStopIndex) } : {}),
    }));
    else if (command.kind === 'gradient-add') env.addGradientStop(collection, 0, command.position);
    else if (command.kind.startsWith('gradient-')) executeBlock(gradientAction, eventFor('[data-color-picker-gradient-action]', {
      colorPickerGradientAction: command.kind.slice(9), colorPickerGradientStopIndex: String(command.stopIndex),
    }));
    else if (command.kind === 'pattern-setting') {
      const tile = command.field === 'tile-type';
      executeBlock(patternActions, eventFor(tile ? '[data-color-picker-pattern-tile-type]' : '[data-color-picker-pattern-anchor]',
        { [tile ? 'colorPickerPatternTileType' : 'colorPickerPatternAnchor']: command.value }));
    } else if (command.kind === 'media-mode') executeBlock(mediaMode, eventFor('[data-color-picker-media-scale]', { colorPickerMediaScale: command.value }));
    else if (command.kind === 'media-rotate') executeBlock(mediaRotate, eventFor('[data-color-picker-media-rotate]', { colorPickerMediaRotate: '90' }));
    else throw new Error(`Uncovered native command ${command.kind}`);
  }
  function compare(kind, control, value) {
    const input = deepFreeze(structuredClone(initial));
    const planned = kind === 'value' ? planner.value(input, control, value, context) : planner.command(input, control, context);
    const valid = kind === 'value' ? legacyValue(control, value) : (legacyCommand(control), true);
    assert.equal(planned.valid, valid, JSON.stringify({ control, value, context }));
    assert.deepEqual(planned.nextPaint, paint, JSON.stringify({ control, value, context }));
    assert.equal(planned.changed, !documentRecordsEquivalent(initial, paint));
    assert.deepEqual(input, initial, 'Pure plan never mutates captured paint or nested metadata');
    if (planned.activeGradientStop !== undefined) assert.equal(planned.activeGradientStop, state.colorPickerActiveGradientStop);
    return planned;
  }
  return { planner, env, state, compare };
}

test('solid hex/CSS/opacity match actual native parsing, alpha and imported binding policy', () => {
  const bound = solid({ colorVariableId: 'color', boundVariables: { color: { id: 'color' }, opacity: { id: 'opacity' } } });
  for (const [field, values] of Object.entries({ hex: [' #abc ', 'aBc123', '', '#11223344', 'xyz'],
    css: ['rgba(12, 34, 56, .2345)', '#ABC', 'transparent', 'not-a-color'], opacity: ['33.57%', 'invalid', '-10', '200', '1e2'] })) {
    for (const raw of values) harness(bound).compare('value', { kind: 'field', field }, raw);
  }
  const opacity = harness(bound).planner.value(bound, { kind: 'field', field: 'opacity' }, '25');
  assert.equal(opacity.nextPaint.colorVariableId, 'color');
  const color = harness(bound).planner.value(bound, { kind: 'field', field: 'hex' }, 'abcdef');
  assert.equal(color.nextPaint.colorVariableId, undefined);assert.deepEqual(color.nextPaint.boundVariables, { opacity: { id: 'opacity' } });
});

test('RGB/HSL/HSB typed channels execute exact whole-model native sibling parsing', () => {
  for (const [model, fields] of Object.entries({ rgb: ['red', 'green', 'blue'], hsl: ['hue', 'saturation', 'lightness'], hsb: ['hue', 'saturation', 'brightness'] })) {
    for (const field of fields) for (const raw of ['12.5', '-721.4deg', '250%', 'invalid']) harness(solid(), { model }).compare('value', { kind: 'field', field }, raw);
  }
  harness(solid(), { model: 'rgb', modelValues: { red: '12.6', green: 'invalid', blue: '250' } })
    .compare('value', { kind: 'field', field: 'red' }, '255');
});

test('nested stop color/CSS/channels retain stop alpha and authoritative displayed opacity', () => {
  for (const [field, raw] of [['hex', '#0f0'], ['css', 'rgba(50,60,70,.1234)'], ['opacity', '37.5']]) {
    harness(gradient(), { gradientStopIndex: 0 }).compare('value', { kind: 'field', field }, raw);
  }
  harness(gradient(), { gradientStopIndex: 0, model: 'rgb' }).compare('value', { kind: 'field', field: 'red' }, '128');
  harness(gradient(), { gradientStopIndex: 0, model: 'hsb', modelValues: { opacity: '27.15' } })
    .compare('value', { kind: 'field', field: 'brightness' }, '72');
});

test('gradient stop fields and strip movement preserve sorted mirrored stops and selected index', () => {
  for (const [field, values] of Object.entries({ color: ['abc', '#123456', 'invalid'], position: ['-5%', '90.25%', 'invalid', '200'], opacity: ['33.337', 'invalid'] })) {
    for (const raw of values) harness(gradient()).compare('value', { kind: 'gradient-field', field, stopIndex: 0 }, raw);
  }
  for (const stopIndex of [0, 1, 99]) for (const position of [0, .4, 1.5]) harness(gradient()).compare('value', { kind: 'gradient-stop', stopIndex }, position);
});

test('main picker color edits preserve each authored stop array and active-stop metadata while detaching only color binding', () => {
  const paint = gradient({ colorVariableId: 'bound', stops: [{ position: 0, color: '#abc', extra: 'kept' }, { position: 1, color: '#def' }] });
  for (const activeGradientStop of [0, 1, 8]) harness(paint, { activeGradientStop })
    .compare('value', { kind: 'field', field: 'hex' }, '456789');
});

test('spectrum, hue gutters and alpha match actual pointer callback for ordinary, nested and guide colors', () => {
  for (const context of [{}, { gradientStopIndex: 0 }, { collection: 'layoutGrids' }, { collection: 'pageBackground' }, { collection: 'drawColor' }]) {
    for (const [kind, value] of [['spectrum', { x: .734, y: .12 }], ['spectrum', { x: -1, y: 2 }], ['hue', 1], ['hue', .314], ['alpha', .375]]) {
      harness(context.gradientStopIndex === undefined ? solid() : gradient(), context).compare('value', { kind }, value);
    }
  }
  for (const field of ['hex', 'opacity']) harness({ pattern: 'GRID', color: 'rgba(255,0,0,.127)' }, { collection: 'layoutGrids' })
    .compare('value', { kind: 'field', field }, field === 'hex' ? '#123' : '45.5%');
  harness({ pattern: 'GRID' }, { collection: 'layoutGrids' }).compare('value', { kind: 'spectrum' }, { x: .5, y: .5 });
});

test('Guide Color changes detach only color aliases, preserve numeric bindings and retain exact no-op records', () => {
  const paint = deepFreeze({ type: 'GRID', pattern: 'GRID', color: 'rgba(255,0,0,0.10)', colorVariableId: 'color',
    variableBindings: { color: { aliasId: 'color' }, size: { aliasId: 'size' } },
    boundVariables: { color: { id: 'color' }, gutter: { id: 'gutter' } }, privateGuide: { keep: true } });
  const h = harness(paint, { collection: 'layoutGrids' });
  const context = { collection: 'layoutGrids' };
  for (const field of ['hex', 'opacity']) {
    const result = h.planner.value(paint, { kind: 'field', field }, field === 'hex' ? 'FF0000' : '10%', context);
    assert.equal(result.valid, true);assert.equal(result.changed, false);assert.equal(result.nextPaint, paint);
  }
  const changed = h.planner.value(paint, { kind: 'field', field: 'hex' }, '338855', context);
  assert.equal(changed.nextPaint.color, 'rgba(51, 136, 85, 0.1)');
  assert.equal(changed.nextPaint.colorVariableId, undefined);
  assert.deepEqual(changed.nextPaint.variableBindings, { size: { aliasId: 'size' } });
  assert.deepEqual(changed.nextPaint.boundVariables, { gutter: { id: 'gutter' } });
  assert.equal(changed.nextPaint.type, 'GRID');assert.deepEqual(changed.nextPaint.privateGuide, paint.privateGuide);
  const alpha = h.planner.value(paint, { kind: 'field', field: 'opacity' }, '20 + 5%', context);
  assert.equal(alpha.nextPaint.color, 'rgba(255, 0, 0, 0.25)');assert.equal(alpha.nextPaint.colorVariableId, 'color');
  for (const invalid of ['https://x.test/25', '25junk', '2e', '1/0', '']) {
    assert.equal(h.planner.value(paint, { kind: 'field', field: 'opacity' }, invalid, context).valid, false, invalid);
  }
  assert.equal(h.planner.command(paint, { kind: 'paint-type', value: 'SOLID' }, context).nextPaint, paint);
  assert.equal(h.planner.command(paint, { kind: 'paint-type', value: 'GRADIENT_LINEAR' }, context).valid, false);
});

test('swatch callback matches ordinary, nested, guide and Draw alpha including native zero-opacity fallback', () => {
  for (const context of [{}, { gradientStopIndex: 1 }, { collection: 'layoutGrids' }, { collection: 'drawColor' }]) {
    for (const opacity of [0, .27, 1]) harness(Number.isInteger(context.gradientStopIndex) ? gradient() : solid(), context)
      .compare('command', { kind: 'swatch', color: 'AABBCC', opacity });
  }
});

test('paint type and Blend preserve native defaults, binding loss and unrelated paint fields', () => {
  for (const type of ['SOLID', 'GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND', 'PATTERN', 'IMAGE', 'VIDEO', 'CUSTOM']) {
    harness(solid({ colorVariableId: 'bound' })).compare('command', { kind: 'paint-type', value: type });
  }
  for (const value of ['multiply', 'NORMAL', '']) harness(solid({ colorVariableId: 'bound' })).compare('command', { kind: 'blend', value });
});

test('native add/remove/reverse/rotate preserve stop defaults and complete affine handles', () => {
  for (const paint of [gradient(), gradient({ gradientStops: [{ position: .7, color: '#234567' }] }),
    gradient({ type: 'GRADIENT_RADIAL' }), gradient({ type: 'GRADIENT_ANGULAR' }), gradient({ type: 'GRADIENT_DIAMOND' })]) {
    for (const command of [{ kind: 'gradient-add' }, { kind: 'gradient-add', position: .371 },
      { kind: 'gradient-remove', stopIndex: 0 }, { kind: 'gradient-reverse' }, { kind: 'gradient-rotate' }]) {
      harness(paint, { activeGradientStop: 1 }).compare('command', command);
    }
  }
});

test('media values use actual adjustment, tile and rotation helpers without replacing resource identity', () => {
  const paint = solid({ type: 'IMAGE', imageRef: 'asset', transform: { m00: .8, m01: 0, m02: .1, m10: 0, m11: .5, m12: .2 }, imageScaleMode: 'CROP',
    imageAdjustments: { exposure: 12, custom: 42 }, imageTransformRotation: 90 });
  for (const field of ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows']) {
    for (const raw of ['-120', '35.25', '1e2', 'invalid']) harness(paint).compare('value', { kind: 'media-adjustment', field }, raw);
  }
  for (const field of ['scale', 'rotation']) for (const raw of ['0%', '37.5%', '2500', 'invalid']) harness(paint).compare('value', { kind: 'field', field }, raw);
  for (const mode of ['FILL', 'FIT', 'CROP', 'TILE']) harness(paint).compare('command', { kind: 'media-mode', value: mode });
  for (const mode of ['FILL', 'CROP', 'TILE']) harness({ ...paint, imageScaleMode: mode }).compare('command', { kind: 'media-rotate' });
});

test('pattern numeric and discrete metadata match the active native delegated callbacks', () => {
  const paint = solid({ type: 'PATTERN', patternSpacing: { x: 10, y: 20, retain: 'yes' } });
  for (const field of ['scale', 'spacing-x', 'spacing-y']) for (const raw of ['-125%', '33.7', 'invalid']) {
    harness(paint).compare('value', { kind: 'pattern-field', field }, raw);
  }
  for (const value of ['RECTANGULAR', 'HEXAGONAL']) harness(paint).compare('command', { kind: 'pattern-setting', field: 'tile-type', value });
  for (const value of ['TOP_LEFT', 'MIDDLE_CENTER', 'BOTTOM_RIGHT']) harness(paint).compare('command', { kind: 'pattern-setting', field: 'anchor', value });
});

test('unchanged plans are explicit, unsupported effect domains never fabricate success', () => {
  const paint = deepFreeze(solid()), policy = harness(paint).planner;
  assert.deepEqual(policy.value(paint, { kind: 'field', field: 'opacity' }, '45.67'), { valid: true, changed: false, nextPaint: paint });
  for (const command of ['media-reset', 'media-flip', 'media-crop', 'detach-variable', 'detach-style', 'library-selection',
    'shader-action', 'contrast-autocorrect', 'open-definition', 'make-image', 'pattern-pick-source']) {
    const result = policy.command(paint, { kind: command });
    assert.equal(result.valid, false);assert.equal(result.changed, false);assert.equal(result.nextPaint, paint);
  }
  for (const control of [{ kind: 'gradient', field: 'angle' }, { kind: 'field', field: 'width' }, { kind: 'media-adjustment', field: '__proto__' }]) {
    assert.equal(policy.value(paint, control, 10).valid, false);
  }
  assert.equal(policy.value(paint, { kind: 'hue' }, NaN).valid, false);
});
