import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';
import { createInspectorAppearanceLocalRecord } from './inspector-appearance-local-record.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { APPEARANCE_BLEND_MODE_GROUPS } from './inspector-options-data.js';
import { decodedCornerRadiiValues, smoothedRectPathData, smoothedRectPathSegmentCount } from './corner-smoothing-geometry.js';
import { nativeCountableShapeKind, nativeCountableShapePatch, nativeStarRatioValue, nativeStarRatioPatch } from './native-shape-tool-utils.js';
import { appearanceVariableBindingForProperty, nodeWithoutAppearanceVariableBindings } from '../inspector/appearance-variable-binding-utils.js';
import { resolveVariableBoundNode, variableBindingScalar } from '../data/variable-consumption.js';
import { nodeWithVariableAliasBindings } from '../data/variable-binding-records.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { variableModeEntriesWithOverride, variableModeOverrideRequiresAutoLayoutReflow } from './variable-mode-override.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const functions = new Map();
const historicalPolicy = JSON.parse(readFileSync(new URL('../inspector/testfixtures/appearance-native-command-policy.fixture.json', import.meta.url), 'utf8'));
assert.equal(historicalPolicy.historicalOnly, true);
const smoothingCallbacks = historicalPolicy.smoothingCallbacks;
const historicalNumeric = JSON.parse(readFileSync(new URL('../inspector/testfixtures/appearance-native-numeric-policy.fixture.json', import.meta.url), 'utf8'));
assert.equal(historicalNumeric.historicalOnly, true);
const historical = (name, env) => {
  assert.ok(historicalPolicy.functions[name], `historical policy ${name}`);
  return Function('env', `with(env){return (${historicalPolicy.functions[name]});}`)(env);
};
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const native = (name, env) => {
  assert.ok(functions.has(name), `actual native ${name}`);
  return Function('env', `with(env){return (${functions.get(name)});}`)(env);
};
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const roundMetric = value => Math.round(value * 100) / 100;
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const binding = (field, id = field) => ({ field, value: { type: 'VARIABLE_ALIAS', aliasId: id } });
const corners = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
const cornerBindings = ['RECTANGLE_TOP_LEFT_CORNER_RADIUS', 'RECTANGLE_TOP_RIGHT_CORNER_RADIUS',
  'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS', 'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS'];
const page = { id: 'page', type: 'PAGE' };
const local = createLocalObjectRecordUtils({
  state: { localObjects: [] }, pageById: new Map([[page.id, page]]), currentPage: () => page,
  sanitizeLocalObjectParentId: (id, self) => id && id !== self ? id : null,
  worldRectForItem: node => ({ x: node.x, y: node.y, width: node.width, height: node.height }),
  currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
});
const localRecords = createInspectorAppearanceLocalRecord({
  projectLocal: local.inspectorNodeForLocalObject, normalizeLocal: local.normalizeLocalObjectRecord,
});

function harness() {
  const env = {
    roundMetric, decodedCornerRadiiValues, smoothedRectPathData, smoothedRectPathSegmentCount,
    nativeCountableShapeKind, nativeCountableShapePatch, nativeStarRatioValue, nativeStarRatioPatch,
    nodeWithoutAppearanceVariableBindings, appearanceVariableBindingForProperty,
    resolveVariableBoundNode, variableBindingScalar,
    nodeWithVariableAliasBindings, variableModeEntriesWithOverride, variableModeOverrideRequiresAutoLayoutReflow,
    resolveActiveVariableModes, nodeById: new Map(), pageById: new Map([[page.id, page]]),
    variableCollectionById: new Map([['theme', { id: 'theme', modes: [{ id: 'light' }, { id: 'dark' }] }]]),
    utils: { clamp, clampUnitOpacity: value => clamp(value, 0, 1), formatMetric: String, formatPercent: String },
    roundedRectPathNodeTypes: new Set(['FRAME', 'RECTANGLE', 'ROUNDED_RECTANGLE', 'SYMBOL', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE']),
    authoredVectorPathMatchesCurrentBox: () => true,
    activeVariableModesForNode: node => new Map((node.variableModeBySet || []).map(mode => [mode.setId, mode.modeId])),
    prototypePlaybackVariableRecord: (id, modes) => {
      const dark = modes?.get('theme') === 'dark';
      return ({ opacity: dark ? 0.75 : 0.25, radius: dark ? 8.25 : 3.5, visible: !dark,
        width: dark ? 240 : 120, gap: dark ? 24 : 8 })[id];
    },
    resolvedVariableBindingExpression: () => undefined,
    cloneNodeRecord: clone,
    state: {}, node: null, result: null, options: null,
    typographyMutationKindForProperty: () => '', typographyVariableFieldsForProperty: () => [],
    inspectorCornerRadiusPresentationAction: () => null,
    selectedLocalInspectorTarget: () => null,
    selectedNode: () => env.node,
    commitSelectedNodeMutation: (mutate, _target, options) => {
      env.options = options; env.result = mutate(env.node); return env.result;
    },
    commitLocalDiscreteTypefaceChoice: () => false, commitLocalDiscreteTextFormatChoice: () => false,
    commitMixedAppearanceBlendModeChoice: () => false,
    renderInspectorForDiscreteLiveMutation() {}, renderDesignFlyouts() {}, renderQuickToolbar() {},
    completeTextVariableBindingAction() {},
  };
  for (const name of ['figmaCornerRadiiValues', 'nativeVectorPathRecord', 'nativeStarPoints', 'nativeStarPathData',
    'regularPolygonPoints', 'pathDataFromPoints', 'regularPolygonPathData', 'clampCornerRadiusMetric',
    'normalizedCornerRadiiForSize', 'roundedRectPathData', 'roundedRectPathDataForNode',
    'nodeWithGeneratedRoundedRectPath', 'resolveNodeVariableBindings', 'resolvedVariableBindingScalar',
    'variableResolvedType']) env[name] = native(name, env);
  const commands = createInspectorAppearanceNativeCommands({
    readRadii: env.figmaCornerRadiiValues, withRoundedRectPath: env.nodeWithGeneratedRoundedRectPath,
    starPath: env.nativeStarPathData, polygonPath: env.regularPolygonPathData, vectorPath: env.nativeVectorPathRecord,
    roundMetric, resolveNodeBindings: env.resolveNodeVariableBindings, activeVariableModes: env.activeVariableModesForNode,
    resolveBindingScalar: env.resolvedVariableBindingScalar,
    withVariableAliasBindings: nodeWithVariableAliasBindings,
    modeEntriesWithOverride: variableModeEntriesWithOverride,
    modeRequiresReflow: variableModeOverrideRequiresAutoLayoutReflow,
    resolveActiveModes: node => resolveActiveVariableModes(node, {
      nodeById: { get: id => id === node.id ? node : env.nodeById.get(id) }, pageById: env.pageById,
    }),
    blendModes: APPEARANCE_BLEND_MODE_GROUPS.flat().map(mode => mode.value), localRecords,
  });
  async function oldNumeric(node, target, value, baseline) {
    env.node = node; env.result = null;
    const element = { dataset: { designProperty: target, designMin: '0' } };
    element.dataset.designAction = ({ opacity: 'appearance-opacity', count: 'appearance-count', starRatio: 'appearance-star-ratio' })[target]
      || (corners.includes(target) ? 'corner-radius' : '');
    if (target === 'opacity' || target === 'starRatio') element.dataset.designMax = '100';
    env.state.numericScrub = baseline ? { target: element, initialCornerRadii: baseline, active: false } : null;
    await Function('env', `with(env){return (${historicalNumeric.functions.commitNumericScrubValue});}`)(env)(element, value);
    assert.ok(env.result, `native numeric accepted ${target}`);
    return env.result;
  }
  function oldChoice(node, action, property, value, mixed = false) {
    env.node = node; env.result = null;
    if (mixed) {
      env.inspectorMixedAppearanceBlendModeAction = () => ({ selection: 'captured by owner' });
      env.beginMixedAppearanceBlendModePreview = () => ({ interactionId: 'native-blend' });
      env.finishMixedAppearanceBlendModePreview = () => {};
      historical('commitMixedAppearanceBlendModeChoice', env)(action, value);
    } else historical('setNodeChoice', env)(action, property, value);
    assert.ok(env.result, `native choice accepted ${action}`);
    return env.result;
  }
  return { env, commands, oldNumeric, oldChoice };
}
const fixture = (overrides = {}) => ({
  id: 'document', pageId: page.id, type: 'RECTANGLE', x: 10.125, y: 20.875, width: 90.5, height: 80.25,
  opacity: 0.8, visible: true, cornerRadius: 4, cornerRadii: Object.fromEntries(corners.map(corner => [corner, 4])),
  fills: [{ type: 'SOLID', color: '#123456', opacity: 0.6 }], fillStyleRef: { id: 'paint-style' },
  strokes: [{ color: '#654321', opacity: 0.5 }], strokeStyleRef: { id: 'stroke-style' },
  effects: [{ type: 'DROP_SHADOW', radius: 3 }], variableModeBySet: [{ setId: 'theme', modeId: 'dark' }],
  variableBindings: [binding('OPACITY', 'opacity'), binding('CORNER_RADIUS', 'radius'), binding('STROKE_WEIGHT', 'stroke')],
  custom: { retain: ['all', 'metadata'] }, ...overrides,
});
const localFixture = (kind, overrides = {}) => local.normalizeLocalObjectRecord({
  ...fixture(), id: `local-${kind}`, kind, type: undefined, pointCount: 5, innerRatio: 0.382, ...overrides,
});
const reload = record => local.normalizeLocalObjectRecord(clone(record));

test('opacity matches the frozen pre-retirement native callback, detaches only node opacity, and preserves paint alpha/styles/modes', async () => {
  const h = harness(), original = fixture(), before = clone(original);
  for (const value of [-5, 0, 12.345, 100, 125]) {
    const plan = h.commands.numeric('opacity', { kind: 'value', value }), next = plan.mutate(original);
    assert.deepEqual(next, await h.oldNumeric(original, 'opacity', value));
    assert.equal(next.fills, original.fills); assert.equal(next.fillStyleRef, original.fillStyleRef);
    assert.equal(next.variableModeBySet, original.variableModeBySet);
    assert.deepEqual(next.variableBindings, original.variableBindings.slice(1));
    assert.equal(plan.options.previewOpacity, next.opacity); assert.equal(plan.options.kind, 'appearance');
  }
  assert.deepEqual(original, before);
});

test('uniform and named corner policies execute native radius decoding/path generation and detach only the written binding', async () => {
  const h = harness(), original = fixture({ cornerRadii: { topLeft: 2.125, topRight: 8.5, bottomRight: 12.25, bottomLeft: 6 },
    variableBindings: [binding('CORNER_RADIUS', 'radius'), ...cornerBindings.map(field => binding(field, 'radius')), binding('OPACITY', 'opacity')] });
  for (const target of ['cornerRadius', ...corners]) {
    for (const value of [-2, 3.456, 1000]) {
      const next = h.commands.numeric(target, { kind: 'value', value }).mutate(original);
      assert.deepEqual(next, await h.oldNumeric(original, target, value));
      assert.ok(next.vectorPaths[0].svgPath); assert.equal(next.vectorViewWidth, original.width);
      assert.equal(next.fills, original.fills); assert.equal(next.variableModeBySet, original.variableModeBySet);
      assert.ok(next.variableBindings.some(entry => entry.field === 'OPACITY'));
      if (target !== 'cornerRadius') assert.equal(next.variableBindings.length, 4);
    }
  }
});

test('unequal-corner scrub is a captured-baseline delta with native minimum and precision, never a cumulative UI tuple', async () => {
  const h = harness(), baseline = [2.125, 8.5, 12.25, 6], original = fixture({ cornerRadius: undefined,
    cornerRadii: Object.fromEntries(corners.map((corner, index) => [corner, baseline[index]])) });
  const before = clone(original);
  let latest = original;
  for (const value of [3.456, -99, 8.25, 0]) {
    const plan = h.commands.numeric('cornerRadius', { kind: 'delta', value });
    latest = plan.mutate(latest, { cornerRadii: baseline });
    assert.deepEqual(latest, await h.oldNumeric(original, 'cornerRadius', value, baseline));
    assert.equal(plan.mutate(original), null); assert.equal(plan.mutate(original, { cornerRadii: [1, 2, NaN, 3] }), null);
  }
  assert.deepEqual(clone(original), before); assert.deepEqual(baseline, [2.125, 8.5, 12.25, 6]);
});

test('Polygon/Star count and ratio preserve native aliases and regenerated document path geometry', async () => {
  const h = harness();
  for (const type of ['REGULAR_POLYGON', 'STAR']) {
    const original = fixture({ type, pointCount: 5, innerRatio: 0.382 });
    for (const value of [-1, 3, 8.4]) {
      const plan = h.commands.numeric('count', { kind: 'value', value });
      assert.deepEqual(plan.mutate(original), await h.oldNumeric(original, 'count', value));
      const next = plan.mutate(original);
      for (const key of ['appearanceCount', 'count', 'pointCount', ...(type === 'STAR' ? ['starPointCount'] : ['polygonSides', 'sides'])]) {
        assert.ok(plan.ownedFields.includes(key)); assert.equal(next[key], Math.max(3, Math.round(value)));
      }
      assert.equal(plan.options.kind, 'geometry'); assert.equal(plan.options.preserveSceneDocumentRaster, false);
    }
    if (type === 'STAR') for (const value of [-2, 0, 38.2, 75, 100, 150]) {
      assert.deepEqual(h.commands.numeric('starRatio', { kind: 'value', value }).mutate(original), await h.oldNumeric(original, 'starRatio', value));
    }
  }
  const rect = fixture();
  assert.equal(h.commands.numeric('count', { kind: 'value', value: 8 }).mutate(rect), rect);
  assert.equal(h.commands.numeric('starRatio', { kind: 'value', value: 50 }).mutate(rect), rect);
});

test('smoothing matches frozen historical range/text/Enter mutation callbacks and the shared smoothed geometry owner', () => {
  const h = harness(), original = fixture({ cornerRadius: 12 });
  assert.ok(smoothingCallbacks.length >= 3, 'three frozen pre-retirement range/text/Enter callbacks');
  for (const value of [-1, 0, 37.5, 100, 150]) {
    const next = h.commands.numeric('smoothing', { kind: 'value', value }).mutate(original);
    for (const callback of smoothingCallbacks) {
      const expected = Function('env', `with(env){return (${callback});}`)({ ...h.env, percent: clamp(value, 0, 100) })(original);
      assert.deepEqual(next, expected);
    }
    assert.equal(next.variableBindings, original.variableBindings); assert.equal(next.variableModeBySet, original.variableModeBySet);
  }
});

test('single and mixed Blend plans match frozen pre-retirement callback policies', () => {
  const h = harness(), original = fixture({ blendMode: 'SCREEN', blendModeApplied: true });
  for (const mixed of [false, true]) {
    for (const value of ['NORMAL', 'SCREEN', 'COLOR_BURN']) {
      const next = h.commands.record({ kind: 'blend-set', value }, { mixed }).mutate(original);
      assert.deepEqual(next, h.oldChoice(original, 'set-blend-mode', '', value, mixed));
      assert.equal(next.blendModeApplied, true);
    }
    const next = h.commands.record({ kind: 'blend-remove' }, { mixed }).mutate(original);
    assert.deepEqual(next, h.oldChoice(original, 'remove-blend-mode', '', '', mixed));
    assert.equal(Object.hasOwn(next, 'blendMode'), mixed);
    assert.equal(Object.hasOwn(next, 'blendModeApplied'), mixed);
  }
});

test('numeric variable detach matches historical policy using actual per-node mode resolution and preserves unrelated aliases/mode maps', () => {
  const h = harness();
  for (const modeId of ['light', 'dark']) for (const target of ['opacity', 'cornerRadius', ...corners]) {
    const original = fixture({ variableModeBySet: [{ setId: 'theme', modeId }], variableBindings: [
      binding('OPACITY', 'opacity'), binding('CORNER_RADIUS', 'radius'), ...cornerBindings.map(field => binding(field, 'radius')),
      binding('STROKE_WEIGHT', 'stroke'), binding('VISIBLE', 'visible'),
    ] });
    const next = h.commands.record({ kind: 'detach-variable', target }).mutate(original);
    assert.deepEqual(next, h.oldChoice(original, 'detach-appearance-variable', target));
    assert.equal(next.variableModeBySet, original.variableModeBySet);
    assert.ok(next.variableBindings.some(entry => entry.field === 'VISIBLE'));
    assert.ok(next.variableBindings.some(entry => entry.field === 'STROKE_WEIGHT'));
    if (target === 'opacity') assert.equal(next.opacity, modeId === 'dark' ? 0.75 : 0.25);
    else assert.equal(next.cornerRadii.topLeft, modeId === 'dark' ? 8.25 : 3.5);
  }
});

test('mixed visibility follows the frozen historical primary/shared policy and single bound visibility resolves before detaching', () => {
  const h = harness(), primary = fixture({ visible: true }), secondary = fixture({ id: 'secondary', visible: false });
  for (const visibility of [{ kind: 'mixed' }, { kind: 'shared', value: false }, { kind: 'shared', value: true }]) {
    const selection = { isMulti: true, primary: { inspectorNode: primary }, entries: [primary, secondary].map(record => ({ pageId: page.id, sourceId: record.id, record })) };
    const nativeAction = historical('inspectorMixedVisibilityAction', { currentPage: () => page, selectedInspectorSelectionModel: () => selection,
      buildMixedInspectorSelectionAggregate: () => ({ __mixedSelectionValues: { visible: visibility } }) })();
    const plan = h.commands.record({ kind: 'visibility-toggle' }, { mixed: true, primary, visibility });
    for (const node of [primary, secondary]) {
      assert.equal(plan.mutate(node).visible, nativeAction.targetVisible);
      assert.equal(plan.mutate(node).variableBindings, node.variableBindings);
    }
  }
  for (const modeId of ['light', 'dark']) {
    const node = fixture({ visible: false, variableModeBySet: [{ setId: 'theme', modeId }],
      variableBindings: [binding('VISIBLE', 'visible'), binding('OPACITY', 'opacity')] });
    const next = h.commands.record({ kind: 'visibility-toggle' }).mutate(node);
    const resolved = h.env.resolvedVariableBindingScalar(appearanceVariableBindingForProperty(node, 'visibility').binding, h.env.activeVariableModesForNode(node));
    assert.equal(next.visible, !resolved); assert.deepEqual(next.variableBindings, node.variableBindings.slice(1));
    assert.equal(next.variableModeBySet, node.variableModeBySet);
  }
  assert.equal(h.commands.record({ kind: 'visibility-toggle' }, { mixed: true }), null);
});

test('local numeric commands own copy/delete fields through actual normalization and JSON reload; local paths remain renderer-owned', () => {
  const h = harness();
  for (const [kind, target, value] of [['star', 'count', 8.4], ['polygon', 'count', 1], ['star', 'starRatio', 100],
    ['star', 'starRatio', 0], ['rectangle', 'smoothing', 37.5], ['rectangle', 'opacity', 25], ['rectangle', 'topRight', 9.456]]) {
    const original = localFixture(kind, { vectorPaths: [{ svgPath: 'local-owner-marker' }] });
    const before = clone(original), plan = h.commands.numeric(target, { kind: 'value', value });
    const next = h.commands.applyLocal(original, plan);
    assert.ok(next); assert.deepEqual(reload(next), next);
    for (const field of Object.keys(original).filter(field => !plan.ownedFields.includes(field))) assert.equal(next[field], original[field], field);
    assert.equal(next.vectorPaths, original.vectorPaths); assert.deepEqual(original, before);
    if (target === 'count') {
      assert.equal(next.pointCount, kind === 'star' ? 8 : 3);
      assert.equal(next.count, next.pointCount); assert.equal(next.appearanceCount, next.pointCount);
      assert.equal(next[kind === 'star' ? 'starPointCount' : 'polygonSides'], next.pointCount);
    }
    if (target === 'starRatio') {
      assert.equal(next.innerRatio, value === 100 ? 0.95 : 0.05, 'actual local canonical storage clamp');
      assert.equal(next.starInnerRatio, value / 100, 'native aliases retained, not silently normalized by a duplicate policy');
    }
    if (target === 'opacity') assert.deepEqual(next.variableBindings, original.variableBindings.slice(1));
  }
});

test('mixed document/local plans preserve all unrelated records and maps, and Blend absence survives local reload', () => {
  const h = harness(), doc = fixture(), record = localFixture('rectangle'), neighbor = fixture({ id: 'unselected' });
  const before = clone([doc, record, neighbor]), plan = h.commands.numeric('opacity', { kind: 'value', value: 45 });
  const output = [plan.mutate(doc), h.commands.applyLocal(record, plan), neighbor];
  assert.equal(output[0].opacity, 0.45); assert.equal(output[1].opacity, 0.45); assert.equal(output[2], neighbor);
  for (const [next, original] of [[output[0], doc], [output[1], record]]) {
    assert.equal(next.fills, original.fills); assert.equal(next.strokes, original.strokes);
    assert.equal(next.variableModeBySet, original.variableModeBySet); assert.equal(next.custom, original.custom);
  }
  const explicitNormal = h.commands.applyLocal(record, h.commands.record({ kind: 'blend-set', value: 'NORMAL' }));
  assert.equal(reload(explicitNormal).blendModeApplied, true);
  const removed = h.commands.applyLocal(explicitNormal, h.commands.record({ kind: 'blend-remove' }));
  assert.equal(Object.hasOwn(reload(removed), 'blendMode'), false); assert.equal(Object.hasOwn(reload(removed), 'blendModeApplied'), false);
  const mixedRemoved = h.commands.applyLocal(explicitNormal, h.commands.record({ kind: 'blend-remove' }, { mixed: true }));
  assert.equal(reload(mixedRemoved).blendMode, 'NORMAL'); assert.equal(reload(mixedRemoved).blendModeApplied, false);
  assert.deepEqual([doc, record, neighbor], before);
});

test('plans reject invalid inputs, leave no-op acceptance to the record owner, and expose no installation/history callbacks', () => {
  const h = harness();
  for (const value of [NaN, Infinity, -Infinity, '20', null, undefined]) assert.equal(h.commands.numeric('opacity', { kind: 'value', value }), null);
  for (const target of ['x', 'width', 'visible', 'unknown']) assert.equal(h.commands.numeric(target, { kind: 'value', value: 20 }), null);
  assert.equal(h.commands.numeric('opacity', { kind: 'delta', value: 1 }), null);
  assert.equal(h.commands.record({ kind: 'blend-set', value: 'unsupported' }), null);
  assert.equal(h.commands.record({ kind: 'detach-variable', target: 'width' }), null);
  assert.equal(h.commands.record({ kind: 'set-mode' }), null);
  const node = fixture({ opacity: 0.5, variableBindings: [] }), plan = h.commands.numeric('opacity', { kind: 'value', value: 50 });
  assert.deepEqual(plan.mutate(node), node, 'equal document draft does not claim an edit or history action');
  const record = localFixture('rectangle', { opacity: 0.5, variableBindings: [] });
  assert.equal(h.commands.applyLocal(record, plan), record, 'local owner returns exact original identity for unchanged fields');
  assert.equal(h.commands.applyLocal(record, null), null);
  assert.ok(Object.isFrozen(plan)); assert.ok(Object.isFrozen(plan.ownedFields)); assert.ok(Object.isFrozen(plan.options));
  assert.deepEqual(Object.keys(h.commands), ['numeric', 'record', 'applyLocal']);
});

test('visibility binding matches frozen historical policy and resolves each target mode without touching other aliases', () => {
  const h = harness(), command = { kind: 'visibility-bind', variableId: 'visible' };
  const plan = h.commands.record(command);
  assert.ok(plan);
  command.variableId = 'foreign-after-plan';
  for (const modeId of ['light', 'dark']) {
    const original = fixture({ visible: modeId === 'dark', variableModeBySet: [{ setId: 'theme', modeId }],
      variableBindings: [binding('VISIBLE', 'old'), binding('OPACITY', 'opacity'), binding('WIDTH', 'width')] });
    const before = clone(original);
    h.env.node = original;
    const expected = historical('applyVisibilityVariable', h.env)({ id: 'visible', resolvedType: 'BOOLEAN' });
    const next = plan.mutate(original);
    assert.deepEqual(next, expected);
    assert.equal(next.visible, modeId === 'light');
    assert.equal(next.variableModeBySet, original.variableModeBySet);
    assert.equal(next.fills, original.fills); assert.equal(next.custom, original.custom);
    assert.equal(next.variableBindings[0], original.variableBindings[1]);
    assert.equal(next.variableBindings[1], original.variableBindings[2]);
    assert.deepEqual(next.variableBindings.at(-1), { field: 'VISIBLE', value: { type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId: 'visible' } });
    assert.deepEqual(original, before);
  }
  assert.deepEqual(plan.ownedFields, ['visible', 'variableBindings']);
});

test('visibility binding keeps unresolved source values and preserves actual same-alias no-op identity', () => {
  const h = harness(), original = fixture({ visible: false }), unresolved = h.commands.record({ kind: 'visibility-bind', variableId: 'missing-value' });
  assert.ok(unresolved);
  h.env.node = original;
  assert.deepEqual(unresolved.mutate(original), historical('applyVisibilityVariable', h.env)({ id: 'missing-value', resolvedType: 'BOOLEAN' }));
  assert.equal(unresolved.mutate(original).visible, false);
  const bound = fixture({ visible: false, variableBindings: [binding('VISIBLE', 'visible'), binding('OPACITY', 'opacity')] });
  h.env.node = bound;
  assert.equal(historical('applyVisibilityVariable', h.env)({ id: 'visible', resolvedType: 'BOOLEAN' }), bound);
  assert.equal(h.commands.record({ kind: 'visibility-bind', variableId: 'visible' }).mutate(bound), bound);
});

test('visibility detach preserves each resolved Boolean and native fallback while removing only VISIBLE', () => {
  const h = harness(), plan = h.commands.record({ kind: 'detach-variable', target: 'visibility' });
  assert.ok(plan);
  for (const [modeId, variableId, visible] of [['light', 'visible', false], ['dark', 'visible', true], ['light', 'unresolved', false]]) {
    const original = fixture({ visible, variableModeBySet: [{ setId: 'theme', modeId }],
      variableBindings: [binding('VISIBLE', variableId), binding('OPACITY', 'opacity')] });
    h.env.node = original;
    const next = plan.mutate(original);
    assert.deepEqual(next, historical('detachSelectedVisibilityVariableBinding', h.env)());
    assert.deepEqual(next.variableBindings, original.variableBindings.slice(1));
    assert.equal(next.variableModeBySet, original.variableModeBySet); assert.equal(next.fills, original.fills);
  }
  const lone = fixture({ variableBindings: [binding('VISIBLE', 'visible')] });
  assert.equal(Object.hasOwn(plan.mutate(lone), 'variableBindings'), false);
  const unbound = fixture();
  assert.equal(plan.mutate(unbound), unbound, 'no binding is an unchanged plan, never a commit');
  assert.equal(plan.options.allowNoneditable, undefined, 'legacy option does not grant permission');
});

test('non-reflow mode plans match frozen historical callbacks and local normalization only owns the override map', () => {
  const h = harness();
  for (const modeId of ['light', 'INHERIT']) {
    const original = fixture({ variableModeBySet: [{ setId: 'theme', modeId: 'dark' }, { setId: 'density', modeId: 'compact' }] });
    const plan = h.commands.record({ kind: 'variable-mode', collectionId: 'theme', modeId }, { nodes: [original] });
    assert.ok(plan);
    const next = plan.mutate(original);
    assert.deepEqual(next, h.oldChoice(original, 'set-appearance-variable-mode', 'theme', modeId));
    assert.equal(next.variableBindings, original.variableBindings); assert.equal(next.width, original.width);
    assert.equal(plan.options.kind, 'variable-mode'); assert.equal(plan.options.reflowAutoLayout, false);
    assert.equal(plan.options.directAutoLayoutReflow, false); assert.equal(plan.options.reflowAutoLayoutAncestors, false);
    assert.deepEqual(plan.ownedFields, ['variableModeBySet']);
    const localNode = localFixture('rectangle', { variableModeBySet: original.variableModeBySet });
    const localBefore = clone(localNode), applied = h.commands.applyLocal(localNode, plan);
    assert.deepEqual(applied.variableModeBySet, next.variableModeBySet);
    for (const key of Object.keys(localNode).filter(key => key !== 'variableModeBySet')) assert.equal(applied[key], localNode[key], key);
    assert.deepEqual(reload(applied), applied); assert.deepEqual(localNode, localBefore);
  }
  const unbound = fixture({ variableModeBySet: [] }), plan = h.commands.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'INHERIT' }, { nodes: [unbound] });
  assert.deepEqual(plan.mutate(unbound), unbound);
  const localNode = localFixture('rectangle', { variableModeBySet: [] });
  assert.equal(h.commands.applyLocal(localNode, plan), localNode, 'unchanged override has no local record replacement');
});

test('mode reflow plans declare the actual native mixed requirement and refuse the narrow local-only installer', () => {
  const h = harness(), visual = fixture(), localNode = localFixture('rectangle', {
    variableBindings: [binding('WIDTH', 'width'), binding('STACK_SPACING', 'gap')],
  });
  const localProjection = localRecords.read(localNode), originals = clone([visual, localNode]);
  const plan = h.commands.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'light' }, { nodes: [visual, localProjection] });
  assert.ok(plan);
  assert.equal(plan.options.reflowAutoLayout, true); assert.equal(plan.options.directAutoLayoutReflow, true);
  assert.equal(plan.options.reflowAutoLayoutAncestors, false); assert.equal(plan.options.kind, 'variable-mode');
  const next = plan.mutate(localProjection);
  assert.equal(next.width, 120); assert.equal(next.itemSpacing, 8); assert.equal(next.stackSpacing, 8);
  assert.equal(h.commands.applyLocal(localNode, plan), null, 'whole mixed reflow must install through the native geometry plan, never lose resolved width/gap');
  assert.deepEqual([visual, localNode], originals);
  const document = fixture({ variableBindings: localProjection.variableBindings });
  h.env.nodeById.set(document.id, document);
  const singlePlan = h.commands.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'light' }, { nodes: [document] });
  assert.deepEqual(singlePlan.mutate(document), h.oldChoice(document, 'set-appearance-variable-mode', 'theme', 'light'));
});

test('INHERIT reflow uses actual draft-overlay mode resolution rather than reintroducing the canonical old override', () => {
  const h = harness(), parent = fixture({ id: 'parent', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] });
  const original = fixture({ parentId: parent.id, width: 240, variableModeBySet: [{ setId: 'theme', modeId: 'dark' }],
    variableBindings: [binding('WIDTH', 'width')] });
  h.env.nodeById.set(parent.id, parent); h.env.nodeById.set(original.id, original);
  const draft = { ...original, variableModeBySet: variableModeEntriesWithOverride(original.variableModeBySet, 'theme', 'INHERIT') };
  assert.equal(resolveActiveVariableModes(draft, h.env).get('theme'), 'dark', 'actual helper canonical lookup demonstrates why the injected port must overlay its draft');
  const plan = h.commands.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'INHERIT' }, { nodes: [original] });
  assert.ok(plan);
  const next = plan.mutate(original);
  assert.equal(next.width, 120); assert.deepEqual(next.variableModeBySet, []);
  assert.equal(next.variableBindings, original.variableBindings); assert.equal(next.fills, original.fills);
  assert.equal(h.env.nodeById.get(original.id), original); assert.equal(original.width, 240);
  assert.equal(plan.options.historyLabel, 'remove variable mode');
});

test('mode planning stages all overrides before resolving values against the complete owner-qualified selected map', () => {
  const parent = fixture({ id: 'parent', pageId: 'page', variableBindings: [binding('STACK_SPACING', 'gap')] });
  const child = fixture({ id: 'child', parentId: 'parent', pageId: 'page', width: 240, variableBindings: [binding('WIDTH', 'width')] });
  const nodes = new Map([[parent.id, parent], [child.id, child]]), pages = new Map([['page', { id: 'page', variableModeBySet: [{ setId: 'theme', modeId: 'light' }] }]]);
  let resolutions = 0;
  const commands = createInspectorAppearanceNativeCommands({ blendModes: [], localRecords,
    modeEntriesWithOverride: variableModeEntriesWithOverride, modeRequiresReflow: variableModeOverrideRequiresAutoLayoutReflow,
    resolveActiveModes(node, stagedNodes) {
      resolutions++;
      assert.ok(stagedNodes instanceof Map);assert.deepEqual(stagedNodes.get('document:parent').variableModeBySet, []);
      assert.deepEqual(stagedNodes.get('document:child').variableModeBySet, []);
      return resolveActiveVariableModes(node, { nodeById: { get: id => stagedNodes.get(`document:${id}`) || nodes.get(id) }, pageById: pages });
    },
    resolveNodeBindings: (node, modes) => resolveVariableBoundNode(node, modes, {
      resolveAlias: (id, active) => ({ numberValue: active.get('theme') === 'light' ? (id === 'width' ? 120 : 8) : (id === 'width' ? 240 : 16) }),
    }),
  });
  const plan = commands.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'INHERIT' }, { nodes: [child, parent] });
  assert.equal(typeof plan.stage, 'function');assert.equal(typeof plan.resolve, 'function');
  const stagedNodes = new Map([child, parent].map(node => [`document:${node.id}`, plan.stage(node)]));
  assert.equal(resolutions, 0, 'staging never resolves against incomplete selected overrides');
  assert.equal(stagedNodes.get('document:child').width, 240, 'staging changes mode ownership only');
  const resolved = plan.resolve(stagedNodes.get('document:child'), stagedNodes);
  assert.equal(resolved.width, 120);assert.equal(resolutions, 1);
  assert.deepEqual(child.variableModeBySet, [{ setId: 'theme', modeId: 'dark' }]);
});

test('new variable policies fail closed on malformed commands or missing planning ports, not catalog guesses', () => {
  const h = harness();
  for (const variableId of ['', ' ', null, 3]) assert.equal(h.commands.record({ kind: 'visibility-bind', variableId }), null);
  for (const modeId of ['', ' ', null, 3]) assert.equal(h.commands.record({ kind: 'variable-mode', collectionId: 'theme', modeId }, { nodes: [fixture()] }), null);
  for (const nodes of [undefined, [], [null]]) assert.equal(h.commands.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'light' }, { nodes }), null);
  const missing = createInspectorAppearanceNativeCommands({ blendModes: [], localRecords });
  assert.equal(missing.record({ kind: 'visibility-bind', variableId: 'visible' }), null);
  assert.equal(missing.record({ kind: 'variable-mode', collectionId: 'theme', modeId: 'light' }, { nodes: [fixture()] }), null);
});
