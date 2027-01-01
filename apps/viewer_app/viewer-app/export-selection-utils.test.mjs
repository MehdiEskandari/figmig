import assert from 'node:assert/strict';
import test from 'node:test';
import { buildExportSelectionModel, nextExportSettings, buildSelectionExportPlan } from './export-selection-utils.js';
import { localExportPixelSize, exportSettingWithFormat } from './export-utils.js';

const normalize = (setting) => ({ constraintMode: 'scale', constraintValue: 1, format: 'PNG', suffix: '',
  colorProfile: 'sRGB (same as file)', imageResampling: 'Detailed', ignoreOverlappingLayers: true,
  includeBoundingBox: false, ...setting });

test('common rows ignore decoder bookkeeping but compare every visible setting in order', () => {
  const a = { id: 'a', exportSettings: [normalize({ rawConstraint: { value: 1 } })] };
  const b = { id: 'b', exportSettings: [normalize({ rawConstraint: { value: 99 } })] };
  const shared = buildExportSelectionModel([a, b, a], normalize);
  assert.equal(shared.exportSelectionCount, 2);
  assert.equal(shared.exportSettingsMixed, false);
  assert.equal(shared.exportSettings.length, 1);
  for (const patch of [{ suffix: '@a' }, { format: 'SVG' }, { ignoreOverlappingLayers: false },
    { includeBoundingBox: true }, { imageResampling: 'Basic' }, { colorProfile: 'Display P3' }, { constraintValue: 2 }]) {
    assert.equal(buildExportSelectionModel([a, { ...b, exportSettings: [normalize(patch)] }], normalize).exportSettingsMixed, true);
  }
  const emptyPeer = buildExportSelectionModel([a, { id: 'c' }], normalize);
  assert.equal(emptyPeer.exportSettingsMixed, true);
  assert.deepEqual(emptyPeer.exportSettings, []);
  assert.equal(buildExportSelectionModel([{ id: 'a' }, { id: 'b' }], normalize).exportSettingsMixed, false);
  for (const exportSettings of [null, 'PNG', { format: 'PNG' }, true]) {
    assert.equal(buildExportSelectionModel([a, { id: 'malformed', exportSettings }], normalize).exportSettingsMixed, true);
  }
});

test('add replaces mixed settings and prepends observed scale/suffix presets', () => {
  let settings = [];
  for (let i = 0; i < 3; i += 1) settings = nextExportSettings(settings, normalize);
  assert.deepEqual(settings.map(({ constraintValue, suffix }) => [constraintValue, suffix]), [[3, '@3x'], [2, '@2x'], [1, '']]);
  assert.deepEqual(nextExportSettings(settings, normalize, { mixed: true }), [normalize({})]);
  assert.deepEqual(settings.map((setting) => setting.constraintValue), [3, 2, 1], 'the previous list is not modified');
});

test('export plan executes every authored row, skips unconfigured layers and bounds work', () => {
  const a = { id: 'a', exportSettings: [normalize({ constraintValue: 3 }), normalize({ format: 'SVG' })] };
  const b = { id: 'b', exportSettings: [normalize({})] };
  const plan = buildSelectionExportPlan([a, b, { id: 'empty' }], normalize);
  assert.deepEqual(plan.map(({ node, setting }) => [node.id, setting.format, setting.constraintValue]),
    [['a', 'PNG', 3], ['a', 'SVG', 1], ['b', 'PNG', 1]]);
  assert.throws(() => buildSelectionExportPlan([a, b], normalize, 2), /maximum 256/);
  assert.deepEqual(buildSelectionExportPlan([{ id: 'bad', exportSettings: { format: 'PNG' } }], normalize), []);
});

test('4x exports retain requested size while large rasters remain bounded', () => {
  assert.deepEqual(localExportPixelSize(300, 52, 4), { width: 1200, height: 208, clamped: false });
  assert.deepEqual(localExportPixelSize(300, 52, 0.05), { width: 15, height: 3, clamped: false });
  const large = localExportPixelSize(5000, 5000, 4);
  assert.equal(large.clamped, true);
  assert.ok(large.width * large.height <= 48 * 1024 * 1024);
  const vector = exportSettingWithFormat({ constraint: '3x', constraintValue: 3, format: 'PNG' }, 'SVG');
  assert.equal(vector.constraint, undefined);
  assert.equal(vector.constraintValue, 1);
});
