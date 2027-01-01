import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspectorStrokePresentation } from './inspector-stroke-presentation.js';
import { createStrokePresentationFixture, escape, strokeNode, strokePaint } from './inspector-stroke-test-support.mjs';
import { NATIVE_LINE_BRUSH_GROUPS } from './native-line-brush-presets.js';

const fixture = createStrokePresentationFixture();
const read = (node, extra = {}, ui = {}) => fixture.presenter.read({ active: true, editable: true, route: 'node', node, ...extra }, ui);
const fields = snapshot => [...snapshot.fields, ...(snapshot.settings?.fields || [])];
const field = (snapshot, id) => fields(snapshot).find(field => field.id === id);
const choices = snapshot => [...snapshot.choices, ...(snapshot.settings?.choices || [])];

test('inactive, Scale, Slice, player and unknown routes are cold before native record/helper access', () => {
  const blocked = new Proxy({}, { get() { assert.fail('cold dependency access'); } });
  const presenter = createInspectorStrokePresentation(blocked);
  for (const input of [undefined, {}, { active: false, node: blocked }, ...['page', 'scale', 'local-slice', 'player', 'dev', 'pencil', 'unknown']
    .map(route => ({ active: true, node: blocked, route }))]) assert.equal(presenter.read(input).visible, false);
});

test('forward paint rows retain exact native source indices, labels and absent reorder handles', () => {
  const node = strokeNode({ strokes: [strokePaint('#aabbcc'), strokePaint('#223344', { opacity: .4567 }), strokePaint('#887766', { visible: false })] });
  const snapshot = read(node), markup = fixture.native.designStrokeSectionMarkup(node);
  assert.deepEqual(snapshot.rows.map(row => row.sourceIndex), [0, 1, 2]);
  assert.deepEqual(snapshot.rows.map(row => row.hex.value), ['AABBCC', '223344', '887766']);
  let previous = -1;
  for (const row of snapshot.rows) {
    const position = markup.indexOf(`data-layer-index="${row.sourceIndex}"`);
    assert.ok(position > previous);previous = position;
    assert.equal(row.controls.reorder, false);assert.equal(row.controls.reorderVisible, false);
    assert.ok(markup.includes(`aria-label="${escape(row.valueAriaLabel)}"`));
  }
  assert.equal(snapshot.rows[1].opacity.value, .4567);assert.equal(snapshot.rows[1].opacity.label, '46');
  assert.equal(snapshot.rows[2].visible, false);assert.equal(Object.isFrozen(snapshot.rows[1].opacity), true);
  assert.equal(snapshot.header.addLabel, 'Add stroke fill');
  node.strokes[1].opacity = 1;assert.equal(snapshot.rows[1].opacity.value, .4567);
});

test('empty strokes expose Add and native empty label without geometry/settings', () => {
  const node = strokeNode({ strokes: [] }), snapshot = read(node);
  assert.equal(snapshot.header.addLabel, 'Add stroke');assert.deepEqual(snapshot.fields, []);assert.equal(snapshot.settings, null);
  assert.ok(fixture.native.designStrokeSectionMarkup(node).includes(snapshot.emptyLabel));
  assert.equal(snapshot.disclosure.defaultOpen, false);assert.equal(snapshot.disclosure.fixedOpen, false);
});

test('mixed compatible weight uses native tolerance and no primary-only scrub; incompatible Stroke is absent', () => {
  for (const [second, mixed] of [[1.0005, false], [1.002, true]]) {
    const node = strokeNode({ __mixedSelection: true, __mixedSelectionValues: { strokes: { compatible: true } },
      __mixedSelectionEntries: [{ inspectorNode: { strokeWeight: 1 } }, { record: { strokeWeight: second } }] });
    const snapshot = read(node), weight = field(snapshot, 'strokeWeight'), markup = fixture.native.designStrokeSectionMarkup(node);
    assert.equal(weight.mixed, mixed);assert.equal(weight.scrubbable, false);
    assert.ok(markup.includes(`<strong>${weight.display}</strong>`));assert.equal(weight.draft, mixed ? '' : '1');
    assert.equal(snapshot.rows[0].opacity.mode, 'picker');assert.equal(snapshot.endpoints, null);
  }
  assert.equal(read(strokeNode({ __mixedSelection: true, __mixedSelectionValues: { strokes: { compatible: false } } })).visible, false);
});

test('individual sides reuse resolved native weights and preserve Left Top Right Bottom order', () => {
  const node = strokeNode({ strokeWeight: 2.4567, strokeTopWeight: 1.2, strokeRightWeight: 0, strokeBottomWeight: -3, strokeSideMode: 'CUSTOM' });
  const snapshot = read(node), markup = fixture.native.designStrokeSectionMarkup(node);
  assert.equal(snapshot.individual.value, 'CUSTOM');
  assert.deepEqual(snapshot.fields.slice(1).map(f => [f.id, f.value]), [['strokeLeftWeight', 2.4567], ['strokeTopWeight', 1.2], ['strokeRightWeight', 0], ['strokeBottomWeight', 0]]);
  for (const entry of snapshot.fields.slice(1)) assert.ok(markup.includes(`value="${entry.draft}" aria-label="${entry.label}"`));
  assert.equal(read(strokeNode({ strokeWeight: 0, strokeTopWeight: 3 })).individual.value, 'TOP');
});

test('connector/open-path endpoint eligibility, swap and active Pen controls match native owners', () => {
  for (const node of [strokeNode({ type: 'CONNECTOR', strokeEndCap: 'ARROW_LINES' }), strokeNode({ type: 'VECTOR', vectorPaths: [{ closed: false }] }), strokeNode({ kind: 'pen', points: [{}, {}] })]) {
    const snapshot = read(node), markup = fixture.native.designStrokeSectionMarkup(node);
    assert.equal(snapshot.endpoints.controls.length, 2);assert.equal(snapshot.individual, null);
    assert.match(markup, /aria-label="Start point:/);assert.match(markup, /aria-label="End point:/);
    assert.equal(markup.includes('aria-label="Swap start and end points"'), snapshot.endpoints.swap);
    assert.equal(snapshot.choices[0].enabled, node.type !== 'CONNECTOR');
  }
  const node = strokeNode({ sourceLocalObjectId: 'pen', kind: 'pen', points: [{}, {}] });
  const h = createStrokePresentationFixture({ draftObject: { tool: 'pen', localObjectId: 'pen', points: [{}, {}] } });
  const snapshot = h.presenter.read({ active: true, node, editable: true, activePenDraftEndpoint: true });
  assert.deepEqual(snapshot.endpoints.controls.map(choice => choice.label), ['End point']);
  assert.equal(choices(snapshot).find(choice => choice.id === 'set-stroke-join').enabled, false);
  assert.equal(field(snapshot, 'miterAngle'), undefined);
  assert.doesNotMatch(h.native.designStrokeSectionMarkup(node), /aria-label="Start point:/);
  assert.match(h.native.designStrokeAdvancedPopoverMarkup(node, {}), /aria-label="Join" aria-disabled="true"/);
});

test('Basic dash defaults, custom pattern, width profile and miter view match actual native settings', () => {
  for (const extra of [{}, { dashPattern: [7] }, { dashPattern: [2, 3, 4] }, { strokeStyleMode: 'CUSTOM' }, { miterLimit: 1 }, { strokeJoin: 'ROUND' }]) {
    const node = strokeNode(extra), snapshot = read(node), markup = fixture.native.designStrokeAdvancedPopoverMarkup(node, {});
    for (const entry of snapshot.settings.fields) {
      const text = entry.draft;
      assert.ok(markup.includes(`value="${escape(text)}"`), `${entry.id} ${text}`);
      assert.ok(markup.includes(`aria-label="${entry.label}"`));
    }
    const profile = choices(snapshot).find(choice => choice.id === 'set-stroke-width-profile');
    assert.equal(profile.enabled, !extra.dashPattern?.length && extra.strokeStyleMode !== 'CUSTOM');
  }
});

test('Dynamic and every native Brush preset project canonical field defaults and exact preview asset', () => {
  const dynamic = read(strokeNode({ type: 'LINE', strokeType: 'DYNAMIC' }));
  assert.deepEqual(dynamic.settings.fields.map(f => f.value), [75, 30, 50]);assert.equal(dynamic.settings.endpoints.length, 2);
  for (const [, brushes] of NATIVE_LINE_BRUSH_GROUPS) for (const brush of brushes) {
    const node = strokeNode({ strokeType: 'BRUSH', strokeBrush: brush }), snapshot = read(node);
    const markup = fixture.native.designStrokeAdvancedPopoverMarkup(node, {});
    assert.ok(markup.includes(escape(snapshot.settings.brushPreview)), brush);
    assert.equal(snapshot.settings.endpoints.length, 0);
    assert.equal(choices(snapshot).find(choice => choice.id === 'set-stroke-brush').options.length, NATIVE_LINE_BRUSH_GROUPS.flatMap(([, names]) => names).length);
    for (const entry of snapshot.settings.fields) assert.ok(markup.includes(`value="${entry.draft}"`), `${brush} ${entry.id}=${entry.draft}`);
  }
});

test('read-only routes preserve paint inspection while every geometry, side, endpoint and settings mutation is disabled', () => {
  for (const route of ['node', 'connector', 'local-primitive', 'local-vector', 'mixed-text', 'component', 'instance']) {
    const snapshot = read(strokeNode({ type: 'LINE' }), { route, editable: false });
    assert.equal(snapshot.visible, true);assert.equal(snapshot.rows[0].controls.openEditor, true);
    assert.equal(snapshot.header.add, false);
    for (const field of fields(snapshot)) assert.equal(field.enabled, false);
    for (const choice of [...choices(snapshot), ...snapshot.endpoints.controls]) assert.equal(choice.enabled, false);
  }
  assert.equal(read(strokeNode(), { inert: true }).rows[0].controls.openEditor, false);
});
