import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import * as utils from '../core/utils.js';
import { paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createSelectionColorInputValues } from './selection-color-values.js';
import { createSelectionColorsPresentation } from './selection-colors-presentation.js';

const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const native = vm.createContext({ utils, state: {}, paintWithoutColorVariableBinding });
vm.runInContext(['rgbaParts', 'rgbaFromParts', 'rgbaToHex', 'figmaColorChannelByte', 'paintWithPickerColor']
  .map(name => viewerFunctionSource(source, name)).join('\n'), native);
const values = createSelectionColorInputValues({ ...native, clamp: utils.clamp });

test('native inline terminals preserve authored alpha/metadata and validate three character hex only on commit', () => {
  const paint = { type: 'SOLID', color: 'rgba(1, 2, 3, 0.5)', opacity: .4, opaqueMetadata: { literal: ' untouched ', values: [0, false] } };
  const before = structuredClone(paint);
  assert.equal(values.read(' #A1B ', 'hex'), null);
  const next = values.read(' #A1B ', 'hex', true).mutate(paint);
  assert.equal(next.color, 'rgba(170, 17, 187, 0.5)');
  assert.equal(next.opacity, .4);
  assert.deepEqual(next.opaqueMetadata, paint.opaqueMetadata);
  assert.deepEqual(paint, before);
  assert.equal(values.read('010203', 'hex').mutate(paint), paint);
  for (const draft of ['', 'rgba(1,2,3,1)', 'FFFF', 'GGGGGG', 'Infinity']) assert.equal(values.read(draft, 'hex', true), null);
});

test('native inline opacity keeps effective-alpha no-ops and full gradient space intact', () => {
  const paint = { type: 'SOLID', color: 'rgba(1, 2, 3, 0.5)', opacity: .4, unknown: { authored: true } };
  assert.equal(values.read('20%', 'opacity').mutate(paint), paint);
  const next = values.read('45%', 'opacity').mutate(paint);
  assert.equal(next.opacity, .45);
  assert.equal(next.color, 'rgba(1, 2, 3, 1)');
  assert.deepEqual(next.unknown, paint.unknown);
  const gradient = { type: 'GRADIENT_RADIAL', opacity: .8, transform: [1.234567, 0, .123456, .25, 2, .765432],
    gradientStops: [{ color: '#FFFFFF', position: 0, id: ' stop ' }, { color: '#010203', position: 1 }], unknown: { exact: true } };
  assert.equal(values.read('AABBCC', 'hex').mutate(gradient), gradient);
  assert.deepEqual(values.read('40', 'opacity').mutate(gradient), { ...gradient, opacity: .4 });
  for (const draft of ['', '-2', 'NaN', '40garbage', '1+2']) assert.equal(values.read(draft, 'opacity'), null);
  assert.equal(values.read('150', 'opacity').mutate(paint).opacity, 1);
});

function entry(overrides = {}) {
  return { key: ' literal palette\nkey ', paintType: 'SOLID', color: 'rgba(255, 51, 102, 0.125)', label: 'Fill', opacity: .25,
    paint: { privatePaint: true }, usages: [{ owner: 'document', nodeId: ' a ', collection: 'fills', paintIndex: 0, key: 'literal-usage' }],
    usageNodeIds: new Set([' a ']), ...overrides };
}
function model(entries) {
  return { entries, utility: false, connector: false, options: { fixedOpen: true, semanticHeading: true },
    summaryKind: 'ordered', summaryEntries: entries.slice(0, 3), summaryTitle: 'Native title', moreCount: Math.max(0, entries.length - 3) };
}
function assertScalar(value) {
  if (value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value)) return;
  assert.equal(Object.isFrozen(value), true);
  assert.ok(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);
  for (const item of Object.values(value)) assertScalar(item);
}

test('palette projection carries literal receipts and native values without exporting private record/usage objects', () => {
  const original = entry(), presentation = createSelectionColorsPresentation({ ...native,
    resolveEntry: current => { assert.equal(current, original);return { carrier: true, editable: true, selectable: true, record: { private: true } }; } });
  const view = presentation.read(model([original]));
  assertScalar(view);
  assert.equal(view.rows[0].key, original.key);
  assert.equal(view.rows[0].hex.value, 'FF3366');
  assert.equal(view.rows[0].opacity.value, '12.5');
  assert.equal(view.rows[0].controls.select, true);
  assert.equal(view.rows[0].hex.enabled, true);
  assert.equal(JSON.stringify(view).includes('private'), false);
  assert.equal(JSON.stringify(view).includes('paintIndex'), false);
  const successor = presentation.read(model([original]));
  assert.notEqual(successor, view);
  assert.notEqual(successor.rows[0], view.rows[0]);
});

test('whole Style/Variable carriers keep their chips and private capabilities while incomplete or virtual rows stay inert', () => {
  const style = entry({ styleId: ' style ', variableId: '', label: 'Stack' }), variable = entry({ variableId: ' variable ', key: 'variable-row' });
  const presentation = createSelectionColorsPresentation({ ...native, resolveEntry: current => ({
    carrier: true, editable: false, selectable: true, styleName: 'Local/Stack', variableName: 'Local/Tint', stackBackground: 'linear-gradient(red, blue)',
    active: current === style, libraryOpen: false,
  }) });
  const view = presentation.read(model([style, variable]));
  assert.equal(view.rows[0].styleId, ' style ');
  assert.equal(view.rows[0].label, 'Local/Stack');
  assert.equal(view.rows[0].swatch.background, 'linear-gradient(red, blue)');
  assert.equal(view.rows[0].controls.detach, false);
  assert.equal(view.rows[1].variableId, ' variable ');
  assert.equal(view.rows[1].label, 'Local/Tint');
  assert.ok(view.rows.every(row => !row.hex.present && !row.opacity.present && !row.controls.picker));
  const inert = createSelectionColorsPresentation({ ...native, resolveEntry: () => null }).read(model([style, variable]));
  assert.ok(inert.rows.every(row => row.fallback && Object.values(row.controls).every(value => value === false)));
  assertScalar(inert);
});
