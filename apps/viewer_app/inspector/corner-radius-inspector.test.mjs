import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { transformSync } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import { decodedCornerRadiiValues, smoothedRectPathData, smoothedRectPathSegmentCount } from '../viewer-app/corner-smoothing-geometry.js';
import { createInstalledAppearanceHarness, installedNative, installedRegistration } from '../viewer-app/inspector-appearance-native-test-support.mjs';
import { createAppearanceTestHarness } from './inspector-appearance-react-test-support.mjs';

// The installed capture/commands/transaction/record/history callbacks execute.
// Persistence, realtime transport and renderer dispatch are observed ports;
// these unit tests do not claim browser raster or durable server completion.
function nativeCorners() {
  const h = createInstalledAppearanceHarness(), { env } = h;
  env.utils.clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  env.smoothedRectPathData = smoothedRectPathData;
  env.smoothedRectPathSegmentCount = smoothedRectPathSegmentCount;
  env.roundedRectPathNodeTypes = new Set(['FRAME', 'RECTANGLE', 'ROUNDED_RECTANGLE', 'SYMBOL', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE']);
  env.authoredVectorPathMatchesCurrentBox = () => true;
  for (const name of ['figmaCornerRadiiValues', 'nativeVectorPathRecord', 'clampCornerRadiusMetric',
    'normalizedCornerRadiiForSize', 'roundedRectPathData', 'roundedRectPathDataForNode', 'nodeWithGeneratedRoundedRectPath']) {
    env[name] = installedNative(name, env);
  }
  env.inspectorAppearanceCommands = installedRegistration('inspectorAppearanceCommands', env);
  env.inspectorAppearanceUi.readUi = () => ({ individualCornersOpen: true });
  return h;
}

function actualCornersToggle(store) {
  const source = transformSync(readFileSync(new URL('../src/components/molecules/InspectorAppearanceBody.tsx', import.meta.url), 'utf8'),
    { loader: 'tsx', jsx: 'automatic', format: 'esm' }).code;
  const matches = [];
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Property' && node.key?.name === 'onClick'
      && source.slice(node.value.start, node.value.end).includes('individualCornersOpen')) matches.push(source.slice(node.value.start, node.value.end));
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit);else if (value && typeof value === 'object') visit(value);
  }
  visit(parseAst(source));assert.equal(matches.length, 1, 'one actual Atomic corners toggle callback');
  return Function('inspectorAppearanceStore', `return (${matches[0]});`)(store);
}

const sideButton = {
  id: '126:6460', type: 'ROUNDED_RECTANGLE', name: 'Side Button', pageId: '1002:6666', width: 0.76, height: 6.86,
  cornerRadii: { topRight: 0.38, bottomRight: 0.38 },
};

test('iOS Side Button keeps its decoded fractional individual-corner contract', () => {
  assert.deepEqual(decodedCornerRadiiValues(sideButton), { topLeft: 0, topRight: 0.38, bottomRight: 0.38, bottomLeft: 0 });
});

test('corner-radius plans execute native rounded paths and preserve two-decimal metrics plus captured unequal deltas', () => {
  const h = nativeCorners(), commands = h.env.inspectorAppearanceCommands;
  const named = commands.numeric('topLeft', { kind: 'value', value: 0.375 }).mutate(sideButton);
  assert.deepEqual(decodedCornerRadiiValues(named), { topLeft: 0.38, topRight: 0.38, bottomRight: 0.38, bottomLeft: 0 });
  assert.match(named.vectorPaths[0].svgPath, /A 0\.38 0\.38/);
  const uniform = commands.numeric('cornerRadius', { kind: 'value', value: 0.38 }).mutate(sideButton);
  assert.equal(uniform.cornerRadius, 0.38);
  const delta = commands.numeric('cornerRadius', { kind: 'delta', value: 0.125 });
  const next = delta.mutate(sideButton, { cornerRadii: [0, 0.38, 0.38, 0] });
  assert.deepEqual(decodedCornerRadiiValues(next), { topLeft: 0.13, topRight: 0.51, bottomRight: 0.51, bottomLeft: 0.13 });
  assert.deepEqual(decodedCornerRadiiValues(sideButton), { topLeft: 0, topRight: 0.38, bottomRight: 0.38, bottomLeft: 0 });
  assert.deepEqual(delta.ownedFields, ['cornerRadius', 'cornerRadii', 'variableBindings']);
});

test('individual-corner edits use installed Appearance preview, full-record history, realtime and persistence ports', () => {
  for (const phase of ['commit', 'cancel']) {
    const h = nativeCorners(), original = structuredClone(h.documents.get('shape')), op = h.operation();
    const token = h.owner.begin('topRight', 'input', op);assert.ok(token);
    assert.equal(h.owner.preview(token, { kind: 'value', value: 0.38 }, op), true);
    assert.equal(h.owner.preview(token, { kind: 'value', value: 0.76 }, op), true);
    const preview = structuredClone(h.documents.get('shape'));
    assert.equal(preview.cornerRadii.topRight, 0.76);assert.equal(preview.cornerRadii.topLeft, 4);
    assert.ok(preview.vectorPaths[0].svgPath);
    assert.equal(h.state.inspectorMutationPreview.kind, 'appearance');
    assert.equal(h.localHistory.undo.length, 1);
    assert.deepEqual(h.localHistory.undo[0].changes[0].before, original);
    assert.deepEqual(h.localHistory.undo[0].changes[0].after, preview);
    assert.equal(h.events.filter(event => event[0] === 'mirror').length, 2);
    assert.deepEqual(h.events.filter(event => event[0] === 'publication').map(event => event.slice(1)),
      [['document', 'begin', 'appearance'], ['document', 'update', 'appearance']]);
    assert.equal(h.owner.finish(token, phase, op), true);
    assert.equal(h.owner.result(token).status, phase === 'commit' ? 'committed' : 'cancelled');
    assert.equal(h.events.filter(event => event[0] === 'persist').length, 1);
    assert.equal(h.env.inspectorAppearanceInteractionId, null);
    if (phase === 'cancel') { assert.deepEqual(h.documents.get('shape'), original);assert.equal(h.localHistory.undo.length, 0); }
    else { assert.deepEqual(h.documents.get('shape'), preview);assert.equal(h.localHistory.undo.length, 1); }
  }
});

test('actual individual-corners button changes canonical UI and requests scoped focus after projection', () => {
  const h = createAppearanceTestHarness({ id: 'rectangle', type: 'RECTANGLE', cornerRadius: 4 });
  try {
    const click = actualCornersToggle(h.store);
    assert.match(h.render(), /aria-label="Individual corners"[^>]*aria-expanded="false"[^>]*aria-controls="design-appearance-corners"/);
    click();assert.equal(h.get().ui.individualCornersOpen, true);
    assert.match(h.render(), /aria-label="Individual corners"[^>]*aria-expanded="true"/);
    assert.equal(h.get().snapshot.fields.filter(field => field.row === 'corners').length, 4);
    assert.equal(h.get().focus.key, 'individual-corners');
    assert.equal(h.calls.filter(call => call[0] === 'command').length, 0);
    click();assert.equal(h.get().ui.individualCornersOpen, false);
    assert.equal(h.get().focus.key, 'individual-corners');
    const before = h.get().focus;
    h.context.available = false;click();assert.equal(h.get().focus, null, 'retired source cannot leave a focus ticket');
    assert.notEqual(before, null);
  } finally { h.dispose(); }
});
