import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createInspectorFillRowValues } from './inspector-fill-values.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { inspectorNumericArrowAdjustment } from './numeric-input-step-utils.js';
import { paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const installed = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
const solid = () => ({ type: 'SOLID', color: 'rgba(51,102,153,0.337)', opacity: .4567, visible: false,
  blendMode: 'MULTIPLY', colorVariableId: 'stable-alias', boundVariables: { color: { id: 'stable-alias' }, width: { id: 'keep' } }, custom: { keep: true } });

function harness(initial = solid()) {
  let paint = initial, writes = 0;const terminals = [];
  const env = { utils, state: {}, parseInspectorNumericExpression, inspectorNumericArrowAdjustment,
    paintWithoutColorVariableBinding, inspectorPaintInputCanCommit: () => true,
    updatePaintCollection: (_collection, _index, mutation) => { paint = mutation(paint);writes++; },
    colorPickerRealtimeOptions: options => options,
    finishPaintInspectorPresentationInteraction: (...args) => terminals.push(args),
    updateActiveColorPickerPreviewControls() {}, clearPaintMutationRefresh() {}, schedulePaintMutationRefresh() {},
    closeFillHexAutocomplete() {}, openFillHexAutocomplete() {}, moveFillHexAutocompleteSelection() {},
  };
  for (const name of ['normalizedDesignHexInputValue', 'parseInspectorNumericValue', 'roundMetric', 'colorHexToken',
    'rgbaToHex', 'figmaColorChannelByte', 'rgbaParts', 'paintDisplayColor', 'paintWithPickerColor',
    'commitDesignFillRowHexInput', 'commitDesignFillRowOpacityInput']) env[name] = installed(name, env);
  env.paintValues = createPaintEditorValues(env);
  const policy = createInspectorFillRowValues(env);
  const carrier = { dataset: {} };
  const input = { value: '', defaultValue: '46', dataset: { designCollection: 'fills', designIndex: '0', lastCommittedValue: '46' },
    closest: () => carrier, focus() {}, select() {}, blur() {} };
  function nativeValue(field, raw, interactive = false) {
    input.value = raw;
    return (field === 'hex' ? env.commitDesignFillRowHexInput : env.commitDesignFillRowOpacityInput)(input,
      { interactive, restoreInvalid: !interactive });
  }
  const keydownStart = source.indexOf("el.inspectorBody.addEventListener('keydown', (event) => {");
  function keydown(field, key, shiftKey = false) {
    const selector = `[data-design-fill-${field}-input]`;
    const start = source.indexOf(`      const fill${field === 'hex' ? 'Hex' : 'Opacity'}Input = event.target.closest('${selector}');`, keydownStart);
    const end = source.indexOf(field === 'hex' ? '      const editor = event.target.closest' : '      const fillHexInput =', start + 1);
    assert.ok(start > keydownStart && end > start);
    const event = { key, shiftKey, prevented: false, stopped: false,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, target: { closest: value => value === selector ? input : null } };
    Function('env', 'event', `with(env){${source.slice(start, end)}}`)(env, event);return event;
  }
  return { policy, env, input, nativeValue, keydown, paint: () => paint, writes: () => writes, terminals };
}

test('actual native opacity entry evaluates expressions and percentages consistently instead of stripping operators', () => {
  for (const [raw, value] of [['50/2', .25], ['(20 + 10) * 2%', .6], ['1e1', .1], ['25,5%', .255], ['--2', .02], ['-5', 0], ['125', 1]]) {
    const h = harness();assert.equal(h.nativeValue('opacity', raw), true);
    assert.equal(h.paint().opacity, value, raw);
    assert.equal(h.input.value, String(h.env.roundMetric(value * 100)));
    assert.equal(h.terminals.length, 1);
  }
});

test('actual native invalid opacity preserves records and restores terminal text rather than prefix parsing or zeroing', () => {
  for (const raw of ['', '12oops', '1/0', '2+', '1e', 'Infinity', 'https://5', '2**3']) {
    const paint = solid(), h = harness(paint);
    assert.equal(h.nativeValue('opacity', raw, true), false, raw);
    assert.equal(h.writes(), 0);assert.equal(h.paint(), paint);assert.equal(h.input.dataset.inspectorInvalid, 'true');
    assert.equal(h.nativeValue('opacity', raw), false);assert.equal(h.input.value, '46');
    assert.equal(h.input.dataset.inspectorInvalid, '');assert.deepEqual(h.terminals, []);
  }
});

test('row initial values preserve precise scrub opacity and the native rounded field display', () => {
  const h = harness(), paint = solid();
  assert.equal(h.policy.initial(paint, 'opacity', 'scrub'), .4567);
  assert.equal(h.policy.initial(paint, 'opacity', 'field'), '46');
  assert.equal(h.policy.initial(paint, 'hex', 'field'), '336699');
  assert.equal(h.policy.initial(paint, 'hex', 'scrub'), null);
  assert.equal(h.policy.initial({ ...paint, opacity: NaN }, 'opacity', 'field'), null);
});

test('HEX typing normalizes/validates without producing a native write plan; terminal color matches actual callback and binding detach', () => {
  for (const raw of ['abc', '#a1b2c3', '  #12-z34!56--78  ']) {
    const paint = solid(), h = harness(paint), preview = h.policy.preview(paint, 'hex', 'field', raw);
    assert.equal(preview.valid, true);assert.equal(preview.draft, h.env.normalizedDesignHexInputValue(raw));
    assert.equal(Object.hasOwn(preview, 'nextPaint'), false);assert.equal(h.writes(), 0);
    const commit = h.policy.commit(paint, 'hex', 'field', preview.draft);
    assert.equal(h.nativeValue('hex', raw), true);assert.deepEqual(commit.nextPaint, h.paint());
    assert.equal(commit.nextPaint.colorVariableId, undefined);
    assert.deepEqual(commit.nextPaint.boundVariables, { width: { id: 'keep' } });
    assert.equal(commit.nextPaint.opacity, paint.opacity);assert.equal(commit.nextPaint.custom, paint.custom);
  }
  const h = harness();for (const raw of ['', 'g', '12', '1234', '12345']) {
    assert.equal(h.policy.preview(solid(), 'hex', 'field', raw).valid, false);
    assert.equal(h.policy.commit(solid(), 'hex', 'field', raw).valid, false);
  }
});

test('opacity input keeps authored draft for Arrow while native alpha mutation preserves color/aliases/metadata', () => {
  for (const raw of ['50/2', '10 + 2.345', '25.55%', '-20', '150']) {
    const paint = solid(), h = harness(paint), preview = h.policy.preview(paint, 'opacity', 'field', raw);
    assert.equal(preview.valid, true);assert.equal(preview.draft, raw);
    assert.equal(h.nativeValue('opacity', raw, true), true);assert.deepEqual(preview.nextPaint, h.paint());
    assert.equal(preview.nextPaint.color, paint.color);assert.equal(preview.nextPaint.boundVariables, paint.boundVariables);
    assert.equal(preview.nextPaint.custom, paint.custom);
    const terminal = h.policy.commit(paint, 'opacity', 'field', raw);
    assert.equal(h.nativeValue('opacity', raw), true);assert.equal(terminal.draft, h.input.value);
    assert.deepEqual(terminal.nextPaint, h.paint());
  }
});

test('opacity Arrow executes actual current-draft handler with ordinary1/Shift10, not rounded captured paint', () => {
  for (const [raw, direction, shift] of [['50/2', 1, false], ['50/2', -1, true], ['0', -1, false], ['100', 1, true], ['12.345', 1, false]]) {
    const paint = solid(), h = harness(paint);h.input.value = raw;
    const result = h.policy.step(paint, 'opacity', raw, direction, shift);
    const event = h.keydown('opacity', direction === 1 ? 'ArrowUp' : 'ArrowDown', shift);
    assert.equal(event.prevented, true);assert.equal(event.stopped, true);
    assert.equal(result.valid, true);assert.deepEqual(result.nextPaint, h.paint());assert.equal(result.draft, h.input.value);
    assert.equal(h.terminals.length, 1);
  }
  const h = harness();h.input.value = '1/0';h.keydown('opacity', 'ArrowUp');
  assert.equal(h.writes(), 0);assert.equal(h.policy.step(solid(), 'opacity', '1/0', 1, false).valid, false);
});

test('scrub consumes native fractional opacity without a percent conversion or discarded precision', () => {
  const h = harness(), paint = solid();
  for (const raw of [.456789, 0, 1, -1, 5]) {
    const result = h.policy.preview(paint, 'opacity', 'scrub', raw);
    assert.equal(result.valid, true);assert.equal(result.nextPaint.opacity, utils.clamp(raw, 0, 1));
    assert.equal(result.value, utils.clamp(raw, 0, 1));assert.equal(result.nextPaint.color, paint.color);
  }
  for (const raw of [NaN, Infinity, '0.5', null]) assert.equal(h.policy.preview(paint, 'opacity', 'scrub', raw).valid, false);
});

test('actual row Escape cancels HEX but commits valid opacity; row policy supplies no fabricated terminal/history result', () => {
  const h = harness();h.input.defaultValue = '336699';h.input.dataset.lastCommittedValue = '336699';h.input.value = 'FFFFFF';
  const hexEvent = h.keydown('hex', 'Escape');assert.equal(hexEvent.prevented, true);assert.equal(hexEvent.stopped, true);
  assert.equal(h.input.value, '336699');assert.equal(h.writes(), 0);
  h.input.value = '50/2';h.keydown('opacity', 'Escape');assert.equal(h.paint().opacity, .25);assert.equal(h.terminals.length, 1);
  const result = h.policy.commit(solid(), 'opacity', 'field', '50/2');
  assert.equal(Object.hasOwn(result, 'accepted'), false);assert.equal(Object.hasOwn(result, 'status'), false);
});

test('unsupported row inputs fail closed and unchanged paint remains a semantic no-op', () => {
  const h = harness(), paint = solid();
  for (const raw of ['', '12oops', '1/0', '2+', '1e', null, {}, Infinity]) {
    assert.equal(h.policy.preview(paint, 'opacity', 'field', raw).valid, false);
    assert.equal(h.policy.commit(paint, 'opacity', 'field', raw).valid, false);
  }
  assert.equal(h.policy.commit(paint, 'opacity', 'field', '45.67').changed, false);
  assert.equal(h.policy.commit(paint, 'unknown', 'field', '20').valid, false);
  assert.equal(h.policy.commit({ ...paint, type: 'GRADIENT_LINEAR' }, 'hex', 'field', 'ffffff').valid, false);
});
