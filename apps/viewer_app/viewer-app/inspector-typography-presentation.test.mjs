import assert from 'node:assert/strict';
import test from 'node:test';
import { createInspectorTypographyPresentation, typographyVerticalAlignment } from './inspector-typography-presentation.js';
import { nodeWithVariableAliasBindings } from '../data/variable-binding-records.js';
import { TYPOGRAPHY_ICON_PATHS } from '../data/typography-icon-catalog.js';

const node = overrides => ({ id: 'text-1', type: 'TEXT', fontFamily: 'Inter', fontStyle: 'Regular',
  fontSize: 16, lineHeight: 150, lineHeightUnit: 'PERCENT', lineHeightPercent: 150,
  letterSpacing: -0.25, letterSpacingUnit: 'PIXELS', ...overrides });
const presentation = overrides => createInspectorTypographyPresentation({
  isText: value => value?.type === 'TEXT' || value?.kind === 'text' && !!value.sourceLocalObjectId,
  primaryFamily: value => String(value || '').split(',')[0].trim().replace(/^['"]|['"]$/g, ''),
  formatMetric: value => String(Number(value)), fontAvailability: () => ({ installed: true }),
  installedFamilies: ['Inter', 'Arial'], embeddedFamilies: ['File Face'],
  familyStacks: { 'File Face': ['File Face'], 'Inter': ['Inter'], 'Font VF': ['Font VF'] }, ...overrides,
});
function assertDetached(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  assert.ok(Object.getPrototypeOf(value) === Object.prototype || Array.isArray(value));
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!['record', 'text', 'fills', 'nodes', 'variableBindings', 'variableById'].includes(key), key);
    assertDetached(child);
  }
}
test('single presentation preserves authored units and returns detached immutable data', () => {
  const source = node({ text: 'Private text', fills: [{ color: 'red' }] }), before = structuredClone(source);
  const result = presentation().read(source);
  assert.equal(result.family, 'Inter');assert.equal(result.fontStyle, 'Regular');
  assert.equal(result.fields.fontSize.editorValue, '16');assert.equal(result.fields.fontSize.min, 1);
  assert.equal(result.fields.lineHeight.display, '150%');assert.equal(result.fields.letterSpacing.display, '-0.25px');
  assert.equal(result.style, null);assert.equal(result.fields.fontSize.binding.active, false);
  assertDetached(result);assert.deepEqual(source, before);
});
test('linked style and range summary consume authoritative style metadata without leaking it', () => {
  const style = { fontSize: 24, lineHeight: 32, lineHeightUnit: 'AUTO', text: 'Style record' };
  const result = presentation({ styleNameForRef: () => ' Body / Medium ', resolveStyle: () => style,
    rangeSummary: () => ' 2 sizes ' }).read(node({ textStyleRef: { nodeId: 'style-1' } }));
  assert.deepEqual(result.style, { name: 'Body/Medium', metric: '24/Auto', range: '2 sizes' });
  assertDetached(result);assert.notEqual(result.style, style);
});
test('unresolved decoded style names and linked percent summary retain the native display contract', () => {
  assert.deepEqual(presentation().read(node({ textStyleName: ' Imported / Style ' })).style,
    { name: 'Imported/Style', metric: '16/150%', range: '' });
  assert.equal(presentation({ resolveStyle: () => ({ fontSize: 20, lineHeightPercent: 125 }) })
    .read(node({ styleName: 'Linked' })).style.metric, '20/125');
});
test('font style aliases show their variable label and metric aliases expose only scalar identity', () => {
  let source = nodeWithVariableAliasBindings(node(), ['FONT_STYLE'], 'weight', 'STRING');
  source = nodeWithVariableAliasBindings(source, ['FONT_SIZE'], 'size', 'FLOAT');
  const result = presentation({ variableById: new Map([['weight', { id: 'weight', name: 'Typography/Weight', value: 'Bold' }]]) }).read(source);
  assert.equal(result.fontStyle, 'Typography/Weight');assert.equal(result.fontStyleBindingId, 'weight');
  assert.deepEqual(result.fields.fontSize.binding, { menuId: 'typography-fontSize-variable', id: 'size', active: true });
  assertDetached(result);
});
test('local and absent document records cannot expose numeric variable affordances', () => {
  const service = presentation({ nodeById: new Map([['other', node({ id: 'other' })]]) });
  assert.equal(service.read(node()).fields.fontSize.binding, null);
  assert.equal(service.read(node({ sourceLocalObjectId: 'local-1', kind: 'text' })).fields.fontSize.binding, null);
});
test('font readiness preserves exact catalog faces, declared fallback stacks and missing-face flags', () => {
  const service = presentation({ fontAvailability: () => ({ installed: false }), familyStacks: { Ghost: ['Arial'] } });
  assert.equal(service.missingFont(node()), false);assert.equal(service.missingFont(node({ fontFamily: 'Ghost' })), true);
  assert.equal(service.missingFont(node({ fontFamily: 'Absent' })), true);
  assert.equal(presentation({ installedFamilies: [], embeddedFamilies: [], familyStacks: {},
    fontAvailability: () => ({ installed: true }) }).missingFont(node({ fontFamily: 'Host Face' })), false);
});
test('seeded search keeps the complete catalog until an actual dirty query is supplied', () => {
  const service = presentation(), all = service.fontFamilies();
  assert.deepEqual(service.fontFamilies({ query: 'Inter', dirty: false }), all);
  assert.deepEqual(service.fontFamilies({ query: 'INTER', dirty: true }), ['Inter']);
  assert.equal(all.filter(value => value.toLowerCase() === 'inter').length, 1);assert.ok(Object.isFrozen(all));
});
test('all six native font sets preserve their distinct catalog memberships', () => {
  const service = presentation();
  assert.deepEqual(service.fontFamilies({ fontSet: 'INSTALLED' }), ['Arial', 'Inter']);
  assert.deepEqual(service.fontFamilies({ fontSet: 'THIS_FILE' }), ['File Face', 'Font VF', 'Inter']);
  assert.deepEqual(service.fontFamilies({ fontSet: 'VARIABLE' }), ['Font VF']);
  assert.deepEqual(service.fontFamilies({ fontSet: 'POPULAR' }), ['Arial', 'Helvetica Neue', 'Inter']);
  const google = service.fontFamilies({ fontSet: 'GOOGLE' });assert.ok(google.includes('File Face'));assert.ok(!google.includes('Arial'));
  assert.deepEqual(service.fontFamilies({ fontSet: 'ALL' }), service.fontFamilies());
});
test('font style catalogs retain an unknown authored style and deduplicate case-insensitively', () => {
  const service = presentation(), standard = service.fontStyles(node());
  assert.equal(standard.length, 18);assert.equal(service.fontStyles(node({ fontStyle: 'regular' })).length, 18);
  assert.equal(service.fontStyles(node({ fontStyle: 'Book' })).at(-1).value, 'Book');assertDetached(standard);
});
test('mixed selection compares authored display values and ignores non-text entries', () => {
  const a = node(), b = node({ id: 'text-2', textAlignVertical: 'MIDDLE', lineHeightUnit: 'PIXELS', lineHeight: 24 });
  const service = presentation(), result = service.readMixed([a, b, { type: 'RECTANGLE' }]);
  assert.equal(result.fields.lineHeight.display, '');assert.equal(result.fields.letterSpacing.display, '-0.25px');
  assert.equal(result.horizontal, 'LEFT');assert.equal(result.vertical, '');assertDetached(result);
  assert.equal(service.readMixed([a, { type: 'RECTANGLE' }]), null);assert.equal(service.read({ type: 'RECTANGLE' }), null);
});
test('text-on-path, decoded flip and vertical aliases remain explicit scalar presentation', () => {
  const result = presentation().read(node({ shapeType: 'TEXT_ON_PATH', textPathFlipped: true, textAlignVertical: 'middle' }));
  assert.equal(result.textOnPath, true);assert.equal(result.pathFlipped, true);assert.equal(result.vertical, 'CENTER');
  assert.equal(typographyVerticalAlignment({ textAlignVertical: 'bottom' }), 'BOTTOM');
  assert.equal(typographyVerticalAlignment({ textAlignVertical: 'unknown' }), 'TOP');
});
test('the shared native icon catalog contains only frozen SVG path data', () => {
  assert.ok(Object.isFrozen(TYPOGRAPHY_ICON_PATHS));assert.ok(TYPOGRAPHY_ICON_PATHS.textLeft);
  assert.ok(TYPOGRAPHY_ICON_PATHS.typeSettings);assert.ok(TYPOGRAPHY_ICON_PATHS.detachStyle);
  for (const value of Object.values(TYPOGRAPHY_ICON_PATHS)) assert.ok(typeof value === 'string' && !value.includes('<'));
});

test('numeric weights follow the painted face even without a style label or after range formatting', async () => {
  const { nodeWithFontStyle } = await import('./typography-mutation-utils.js');
  const service = presentation();
  for (const [weight, face, expected] of [['700', undefined, 'Bold'], [600, 'Regular', 'Semi Bold'],
    [700, 'Italic', 'Bold Italic'], [400, 'Book', 'Book'], ['650', undefined, '650']]) {
    const record = node({ fontSize: 27, fontStyle: face, fontWeight: weight });
    const label = service.read(record).fontStyle;
    assert.equal(label, expected);
    assert.ok(service.fontStyles(record).some(option => option.value === label));
    assert.equal(nodeWithFontStyle(record, label).fontWeight, Number(weight));
  }
});
