import test from 'node:test';
import assert from 'node:assert/strict';
import { readTypographyStyleCatalog, typographyStyleChoiceAllowed, nodeWithTypographyPreset } from './inspector-typography-styles.js';

test('Text style display preserves native group/order/metrics/reference identity without exposing definitions', () => {
  const styles = [
    { id: 'auto', key: 'auto-key', version: 'v1', name: 'Label / Fine', fontSize: 12.5, lineHeightUnit: 'AUTO', privateDefinition: { kept: true } },
    { id: 'percent', name: 'Body / Large', fontSize: 20, lineHeight: 150, lineHeightUnit: 'PERCENT', libraryName: 'Library' },
    { id: 'fallback', name: '<Standalone>', fontSize: 10 },
  ];
  const catalog = readTypographyStyleCatalog({ styles, activeStyleKey: 'auto-key@v1' });
  assert.deepEqual(catalog.rows.map(row => [row.id, row.name, row.group, row.metric, row.active]), [
    ['auto', 'Fine', 'Label', '12.5/Auto', true], ['percent', 'Large', 'Library', '20/150', false],
    ['fallback', '<Standalone>', 'Document', '10/14', false],
  ]);
  assert.ok(catalog.rows.every(row => Object.values(row).every(value => ['string', 'boolean'].includes(typeof value))));
  assert.ok(Object.isFrozen(catalog) && Object.isFrozen(catalog.rows) && catalog.rows.every(Object.isFrozen));
  styles[0].name = 'Foreign change'; assert.equal(catalog.rows[0].fullName, 'Label / Fine');
});

test('a filtered existing Text definition catalog never falls through to unrelated presets', () => {
  const styles = [{ id: 'style', name: 'Body / Primary', fontSize: 16, lineHeight: 24 }];
  const presets = [{ id: 'preset', label: 'Other', fontSize: 18, lineHeight: 28 }];
  assert.deepEqual(readTypographyStyleCatalog({ styles, presets, query: 'other' }), { rows: [], hasDefinitions: true });
  assert.equal(readTypographyStyleCatalog({ styles, query: '16/24' }).rows[0].id, 'style');
  assert.equal(readTypographyStyleCatalog({ styles, query: 'primary', activeStyleKey: 'style' }).rows[0].active, true);
});

test('native empty-catalog presets retain their own metrics, labels, action kind and selected identity', () => {
  const presets = [{ id: 'body', label: 'Body', fontSize: 16, lineHeight: 24 }, { id: 'heading', label: 'Heading', fontSize: 24, lineHeight: 32 }];
  const catalog = readTypographyStyleCatalog({ presets, activePresetId: 'body', query: 'BODY' });
  assert.deepEqual(catalog, { hasDefinitions: false, rows: [{ id: 'body', fullName: 'Body', name: 'Body', group: 'Typography presets', metric: '16/24', kind: 'preset', active: true, unavailable: false }] });
});

test('unavailable definition data remains inspectable without opening a writable style choice', () => {
  const rows = readTypographyStyleCatalog({ styles: [{ id: 'catalog', name: 'Library/Body', catalogOnly: true },
    { id: 'ready', name: 'Ready', catalogOnly: true, applicationStatus: 'ready' }] }).rows;
  assert.deepEqual(rows.map(row => row.unavailable), [true, false]);
  assert.equal(typographyStyleChoiceAllowed({ action: 'apply-typography-style', kind: 'style', id: 'ready' }), true);
  for (const choice of [null, { action: 'apply-typography-style', kind: 'foreign', id: 'ready' }, { action: 'apply-typography-style', kind: 'preset', id: '' }])
    assert.equal(typographyStyleChoiceAllowed(choice), false);
});

test('native presets detach owned aliases while preserving authored alignment, color, geometry and private fields', () => {
  const record = { fontSize: 16, fontWeight: 400, fontStyleVariableId: 'bold', boundFontStyleVariableId: 'bold',
    textAlignHorizontal: 'RIGHT', fills: [{ color: '#f00' }], width: 100, private: { preserved: true }, variableBindings: [{ field: 'FUTURE' }] };
  const next = nodeWithTypographyPreset(record, { fontStyle: 'Bold', fontSize: 24, lineHeight: 46 }, {
    mergedTextStyleVariableBindings: node => node.variableBindings, fontWeightForStyle: style => style === 'Bold' ? 700 : 400 });
  assert.equal(next.fontWeight, 700); assert.equal(next.lineHeightUnit, 'PIXELS'); assert.equal(next.fontSize, 24);
  assert.equal('fontStyleVariableId' in next || 'boundFontStyleVariableId' in next, false);
  for (const property of ['textAlignHorizontal', 'fills', 'width', 'private', 'variableBindings']) assert.deepEqual(next[property], record[property]);
  assert.equal(record.fontStyleVariableId, 'bold');
});
