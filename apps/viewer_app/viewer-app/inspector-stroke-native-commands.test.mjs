import test from 'node:test';
import assert from 'node:assert/strict';
import { strokePolicyHarness, copy } from './inspector-stroke-native-test-support.mjs';
import { NATIVE_LINE_BRUSH_GROUPS } from './native-line-brush-presets.js';
import { STROKE_ENDPOINT_OPTIONS } from './inspector-options-data.js';

const fixture = patch => ({ id: 'local-node-line', pageId: 'page', parentId: 'page', type: 'LINE', nativeToolKind: 'line',
  x: 12.25, y: 18.5, width: 120.25, height: 0, strokeWeight: 2.5, strokeAlign: 'CENTER', strokeCap: 'NONE',
  strokes: [{ type: 'SOLID', color: '#2468AC', opacity: .65 }], strokeStyleRef: { nodeId: 'stroke-style' },
  localTransform: { m00: 1, m01: 0, m02: 12.25, m10: 0, m11: 1, m12: 18.5 },
  custom: { keep: ['complete', 'record'] }, ...patch });

test('all settings field drafts execute the retained parser policy, including suffixes, invalid input and native clamping quirks', () => {
  const h = strokePolicyHarness(), node = fixture({ dashPattern: [3, 7, 9], miterLimit: 4 }), original = copy(node);
  for (const field of ['dashPattern', 'miterLimit', 'miterAngle', 'dashLength', 'dashGap', 'dynamicFrequency', 'dynamicWiggle',
    'dynamicSmoothen', 'brushGap', 'brushWiggle', 'brushSizeJitter', 'brushAngularJitter', 'brushRotation']) {
    for (const raw of ['', 'garbage', '12.75%', '-200°', '720', '3, 7 bad -1 9px']) {
      const native = h.field(node, field, raw), plan = h.commands.field(field, raw);
      assert.deepEqual(plan?.mutate(node) ?? null, native, `${field}: ${raw}`);
      if (plan) assert.equal(plan.options.kind, 'appearance');
    }
  }
  assert.deepEqual(node, original);
});

test('Basic/Dynamic/Brush, dash, join, direction and profile draft policies match actual setNodeChoice callback', () => {
  const h = strokePolicyHarness(), node = fixture({ dashPattern: [5, 3], strokeWidthProfile: 'WEDGE', strokeWidthProfileFlipped: true });
  const groups = { 'set-stroke-type': ['BASIC', 'DYNAMIC', 'BRUSH'], 'set-stroke-style': ['SOLID', 'DASHED', 'CUSTOM'],
    'set-stroke-width-profile': ['UNIFORM', 'WEDGE', 'TAPER', 'QUARTER_TAPER', 'EYE', 'MIRRORED_TAPER'],
    'set-stroke-dash-cap': ['NONE', 'ROUND', 'SQUARE'], 'set-stroke-join': ['MITER', 'ROUND', 'BEVEL'],
    'set-stroke-brush-direction': ['FORWARD', 'REVERSE'], 'set-stroke-align': ['CENTER', 'INSIDE', 'OUTSIDE'] };
  for (const [id, values] of Object.entries(groups)) for (const value of values) {
    const plan = h.commands.command({ kind: 'choice', id, value });assert.ok(plan);
    assert.deepEqual(plan.mutate(node), h.choice(node, id, value), `${id}: ${value}`);
    assert.equal(plan.reflow, false);assert.equal(plan.mutate(node).strokes, node.strokes);
  }
  assert.deepEqual(h.commands.command({ kind: 'flip-profile' }).mutate(node), h.choice(node, 'flip-stroke-width-profile'));
});

test('every native brush preset preserves actual preset parameters and unrelated paint/style/geometry', () => {
  const h = strokePolicyHarness(), node = fixture(), before = copy(node);
  for (const [, brushes] of NATIVE_LINE_BRUSH_GROUPS) for (const value of brushes) {
    const next = h.commands.command({ kind: 'choice', id: 'set-stroke-brush', value }).mutate(node);
    assert.deepEqual(next, h.choice(node, 'set-stroke-brush', value));
    assert.equal(next.localTransform, node.localTransform);assert.equal(next.strokeStyleRef, node.strokeStyleRef);
  }
  assert.deepEqual(node, before);
});

test('endpoint commands preserve complete generated native line geometry rather than scalar cap metadata only', () => {
  const h = strokePolicyHarness(), node = fixture(), before = copy(node);
  for (const row of STROKE_ENDPOINT_OPTIONS.filter(row => !row.divider)) for (const id of ['set-stroke-start-cap', 'set-stroke-end-cap']) {
    const plan = h.commands.command({ kind: 'choice', id, value: row.value }), next = plan.mutate(node);
    assert.deepEqual(next, h.choice(node, id, row.value));
    assert.ok(next.strokeVectorPaths[0].svgPath);assert.equal(next.vectorViewWidth, 120.25);
    assert.equal(plan.geometry, true);assert.equal(plan.options.separateHistoryStep, true);
  }
  const unequal = { ...node, strokeStartCap: 'ROUND', strokeEndCap: 'ARROW_LINES' };
  assert.deepEqual(h.commands.command({ kind: 'swap-endpoints' }).mutate(unequal), h.choice(unequal, 'swap-stroke-endpoints'));
  assert.deepEqual(node, before);
});

test('weight normalizes actual native endpoint paths and requests ancestor solver only from its native policy', () => {
  const calls = [], h = strokePolicyHarness({ strokeAncestorConsumes: (node, kind) => { calls.push([node.id, kind]);return node.included === true; } });
  const node = fixture({ included: true, strokeEndCap: 'ARROW_LINES', variableBindings: [
    { field: 'STROKE_WEIGHT', value: { type: 'ALIAS', aliasId: 'weight' } },
    { field: 'OPACITY', value: { type: 'ALIAS', aliasId: 'opacity' } },
  ] });
  const plan = h.commands.numeric('strokeWeight', 7.25, { nodes: [node] }), next = plan.mutate(node);
  assert.equal(next.strokeWeight, 7.25);assert.equal(plan.reflow, true);assert.deepEqual(calls, [[node.id, 'stroke']]);
  assert.deepEqual(next.variableBindings, node.variableBindings.slice(1));
  assert.deepEqual(next.strokeVectorPaths, h.env.nativeLineStrokeVectorPaths('line', h.env.nativeLineMetricsFromBox(next), 7.25, { startCap: 'NONE', endCap: 'ARROW_LINES' }));
  assert.notDeepEqual(next.strokeVectorPaths, h.env.normalizedNativeToolGeometryNode(node).strokeVectorPaths);
  assert.equal(h.commands.numeric('strokeTopWeight', 3, { nodes: [node] }).reflow, true);
  assert.equal(h.commands.numeric('strokeWeight', -5).mutate(node).strokeWeight, 0);
});

test('side presets use native resolved thickness and detach their exact binding footprint', () => {
  const h = strokePolicyHarness({ resolveNodeVariableBindings: node => ({ ...node, strokeWeight: 11 }) });
  const node = fixture({ id: 'box', type: 'RECTANGLE', nativeToolKind: undefined });
  for (const value of ['ALL', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT', 'CUSTOM']) {
    const next = h.commands.command({ kind: 'choice', id: 'set-stroke-sides', value }).mutate(node);
    assert.deepEqual(next, h.choice(node, 'set-stroke-sides', value));
  }
});

test('occupied alignment, sides and line endpoints use captured native parent eligibility; unrelated settings do not reflow', () => {
  const h = strokePolicyHarness({ strokeAncestorConsumes: node => node.included === true });
  for (const command of [
    { kind: 'choice', id: 'set-stroke-align', value: 'OUTSIDE' },
    { kind: 'choice', id: 'set-stroke-sides', value: 'TOP' },
    { kind: 'choice', id: 'set-stroke-end-cap', value: 'ROUND' },
    { kind: 'swap-endpoints' },
  ]) {
    assert.equal(h.commands.command(command, { nodes: [fixture({ included: true })] }).reflow, true);
    assert.equal(h.commands.command(command, { nodes: [fixture({ included: false })] }).reflow, false);
  }
  assert.equal(h.commands.command({ kind: 'choice', id: 'set-stroke-join', value: 'ROUND' }, {
    nodes: [fixture({ included: true })],
  }).reflow, false);
});

test('ordinary commands fail closed for unknown values, mixed endpoints and active-Pen draft ownership', () => {
  const h = strokePolicyHarness();
  assert.equal(h.commands.field('brushGap', '35', { activePen: true }), null);
  assert.equal(h.commands.numeric('strokeWeight', 4, { activePen: true }), null);
  assert.equal(h.commands.numeric('opacity', 40), null);
  assert.equal(h.commands.command({ kind: 'swap-endpoints' }, { mixed: true }), null);
  assert.equal(h.commands.command({ kind: 'choice', id: 'set-stroke-type', value: 'FUTURE' }), null);
  assert.equal(h.commands.command({ kind: 'choice', id: 'set-stroke-end-cap', value: 'ROUND' }, { activePen: true }), null);
  assert.equal(h.commands.command({ kind: 'swap-endpoints' }).mutate(fixture({ type: 'RECTANGLE' })), null);
});

test('local side/binding/endpoint metadata survives native normalization and JSON reload without synthetic box copying', () => {
  const h = strokePolicyHarness();
  const raw = h.local.normalizeLocalObjectRecord({ id: 'local', pageId: 'page', kind: 'rectangle', x: 10.12345, y: 20.87654,
    width: 40.125, height: 30.75, strokeWeight: 5, strokes: [{ color: '#245678' }], custom: { keep: ['raw'] },
    variableBindings: [{ field: 'STROKE_WEIGHT', value: { type: 'ALIAS', aliasId: 'weight' } }] });
  const plan = h.commands.command({ kind: 'choice', id: 'set-stroke-sides', value: 'TOP' });
  const draft = plan.mutate(h.records.read(raw));draft.x = 999;draft.width = 999;
  const next = h.records.write(raw, draft, plan.ownedFields), reloaded = h.local.normalizeLocalObjectRecord(JSON.parse(JSON.stringify(next)));
  assert.equal(next.x, raw.x);assert.equal(next.width, raw.width);assert.equal(next.custom, raw.custom);
  assert.equal(next.strokeTopWeight, 5);assert.equal(next.strokeRightWeight, 0);assert.equal(next.strokeSideMode, 'TOP');
  assert.deepEqual(h.records.read(reloaded), h.records.read(next));
  assert.equal(next.variableBindings?.length || 0, 0);
  assert.equal(h.records.write(raw, draft, ['x']), null);
  assert.equal(h.records.write(raw, { ...draft, sourceLocalObjectId: 'other' }, plan.ownedFields), null);
});

test('local Brush preset conversion uses actual native Draw ID and preserves complete unrelated local record', () => {
  const h = strokePolicyHarness();
  const raw = h.local.normalizeLocalObjectRecord({ id: 'brush', pageId: 'page', kind: 'pen', drawTool: 'brush', brushPreset: 'heist',
    points: [{ x: 10, y: 20, mirrorMode: 'NONE' }, { x: 50, y: 45 }], custom: { keep: true } });
  for (const preset of h.env.DRAW_BRUSH_PRESETS) {
    if (!NATIVE_LINE_BRUSH_GROUPS.some(([, names]) => names.includes(preset.label))) continue;
    const plan = h.commands.command({ kind: 'choice', id: 'set-stroke-brush', value: preset.label });
    const next = h.records.write(raw, plan.mutate(h.records.read(raw)), plan.ownedFields);
    assert.equal(next.brushPreset, preset.id);assert.equal(next.points, raw.points);assert.equal(next.custom, raw.custom);
    assert.deepEqual(h.records.read(h.local.normalizeLocalObjectRecord(copy(next))), h.records.read(next));
  }
});
