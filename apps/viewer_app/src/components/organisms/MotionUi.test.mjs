import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readMotionTimelinePresentation } from '../../../viewer-app/motion-timeline-presentation.js';

const resolveDir = fileURLToPath(new URL('.', import.meta.url));
const banner = { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` };
const exports = `export * from './MotionTimeline';export * from './MotionInspector';
export * from '../atoms/MotionField';export * from '../atoms/MotionRange';
export * from '../atoms/MotionKeyframeButton';export * from '../molecules/MotionNumericField';
export * from '../atoms/MotionCommandButton';export * from '../molecules/MotionAdvancedField';export * from '../molecules/MotionTimeControls';`;
const built = await build({ stdin: { resolveDir, contents: `${exports}export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner });
const ui = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);

// Only ref cells/effect scheduling are isolated for callback invocation. JSX
// remains real React, and the separate SSR bundle above uses real hooks. These
// cases are not mounted caret/native-history or browser gesture acceptance.
const isolated = await build({ stdin: { resolveDir, contents: `${exports}export * from 'motion-test-hooks';` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner,
  plugins: [{ name: 'motion-ref-effect-cells', setup(builder) {
    builder.onResolve({ filter: /^motion-test-hooks$/ }, () => ({ path: 'cells', namespace: 'motion-hooks' }));
    builder.onResolve({ filter: /^react$/ }, args => /\/(MotionField|MotionRange|MotionNumericField|MotionInspector|MotionCommandButton)\.tsx$/.test(args.importer)
      ? { path: 'cells', namespace: 'motion-hooks' } : null);
    builder.onLoad({ filter: /.*/, namespace: 'motion-hooks' }, () => ({ loader: 'js', contents: `
      export const refs=[];let cursor=0;export let effects=[];
      export function reset(){refs.length=0;cursor=0;effects=[];}
      export function rerender(){cursor=0;effects=[];}
      export function useRef(value){if(!refs[cursor]) refs[cursor]={current:value};return refs[cursor++];}
      export function useLayoutEffect(effect){effects.push(effect);}
      export function flush(){const cleanups=effects.map(effect=>effect()).filter(v=>typeof v==='function');effects=[];return()=>cleanups.forEach(fn=>fn());}
    ` }));
  } }] });
const eventsUi = await import(`data:text/javascript;base64,${Buffer.from(isolated.outputFiles[0].contents).toString('base64')}`);

function snapshot(options = {}) {
  const { state: stateOverrides, ...projectionOptions } = options;
  const state = { selectedId: 'frame', motionDurationMs: 2000, motionCurrentTimeMs: 125,
    motionZoomPercent: 150, motionLoop: true, motionAutoKeyframe: false, motionPlaying: false,
    motionKeyframes: { frame: { x: [{ time: 125, value: 7 }], fill: [{ time: 0, value: { private: true } }],
      foreignImported: [{ time: 1000, value: { doNotExpose: true } }] } }, motionValuesByNode: {}, ...stateOverrides };
  return readMotionTimelinePresentation({ state,
    node: { id: 'frame', name: 'Frame < & >', type: 'FRAME', x: 7, y: 12, width: 200, height: 100, rotation: 5, opacity: .8 },
    target: { kind: 'document', id: 'frame', title: 'Frame < & >', selectionCount: 1, primaryOnly: false },
    available: true, editable: true, timelineVisible: true, inspectorVisible: true, ...projectionOptions });
}
function actions({ begin = true, prepared = true } = {}) {
  const calls = [];let sequence = 0;
  return { calls, begin(field, value) { calls.push(['begin', field, value]);return begin ? `field-${++sequence}` : null; },
    input(receipt, value) { calls.push(['input', receipt, value]);return true; },
    finish(receipt, reason, value) { calls.push(['finish', receipt, reason, value]);return true; },
    composition(receipt, active, value) { calls.push(['composition', receipt, active, value]);return true; },
    beginCommand(command) { calls.push(['prepare', command]);return prepared ? `command-${++sequence}` : null; },
    cancelCommand(receipt) { calls.push(['cancel-command', receipt]); },
    command(command, receipt) { calls.push(['command', command, receipt]);return true; },
    range: { begin(field) { calls.push(['range-begin', field]);return begin ? `range-${++sequence}` : null; },
      input(receipt, value) { calls.push(['range-input', receipt, value]);return true; },
      finish(receipt, reason) { calls.push(['range-finish', receipt, reason]);return true; } } };
}
function event(value = '', extra = {}) {
  const input = { value, ownerDocument: {}, blurred: 0, blur() { this.blurred++; }, captures: [], setPointerCapture(id) { this.captures.push(id); } };
  input.ownerDocument.activeElement = input;
  return { currentTarget: input, key: '', keyCode: 0, nativeEvent: {}, pointerId: 3, detail: 1,
    prevented: 0, stopped: 0, preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; }, ...extra };
}
function children(element) { return [].concat(element?.props?.children ?? []).flat().filter(Boolean); }
function find(element, predicate) {
  if (!element || typeof element !== 'object') return null;
  if (predicate(element)) return element;
  for (const child of children(element)) { const found = find(child, predicate);if (found) return found; }
  return null;
}
const props = value => ({ snapshot: value, fields: {}, ranges: {}, actions: actions() });

test('real React Timeline preserves its four direct grid children and all native controls', () => {
  const html = ui.renderToStaticMarkup(ui.createElement(ui.MotionTimeline, props(snapshot())));
  assert.ok(html.startsWith('<div class="motion-timeline-controls">'));
  for (const name of ['controls', 'track-list', 'stage', 'zoom']) assert.match(html, new RegExp(`class="motion-timeline-${name}"`));
  for (const selector of ['play', 'auto', 'current', 'current-padded', 'duration', 'format', 'loop', 'tracks', 'ticks', 'scrubber', 'playhead', 'markers', 'zoom', 'collapse'])
    assert.match(html, new RegExp(`data-motion-${selector}="true"`));
  assert.equal((html.match(/type="range"/g) || []).length, 2);
  assert.match(html, /aria-label="Timeline scrubber"/);assert.match(html, /aria-label="Timeline zoom level"/);
  assert.match(html, /width:calc\(150% - 19px\);--motion-progress:0.0625/);
  assert.match(html, /data-motion-current-padded="true">0125/);
  assert.match(html, /data-motion-format="true" disabled=""/);
});

test('real React Inspector preserves nine numeric and four advanced rows with inert unsupported actions', () => {
  const html = ui.renderToStaticMarkup(ui.createElement(ui.MotionInspector, props(snapshot())));
  assert.match(html, /data-motion-inspector="react"/);assert.match(html, /Frame &lt; &amp; &gt;/);
  for (const name of ['Animations', 'Transform', 'Layout', 'Appearance', 'Fill', 'Stroke', 'Effects', 'Export']) assert.match(html, new RegExp(`<h2>${name}</h2>`));
  for (const name of ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius'])
    assert.equal((html.match(new RegExp(`data-motion-field="${name}"`, 'g')) || []).length, 1);
  assert.equal((html.match(/class="motion-inspector-advanced-row"/g) || []).length, 4);
  assert.equal((html.match(/class="motion-keyframe-button/g) || []).length, 13);
  for (const label of ['Create component', 'More selection actions', 'Animation styles', 'Edit anchor point', 'Add export settings'])
    assert.match(html, new RegExp(`aria-label="${label}" disabled=""`));
  assert.match(html, /aria-label="Add Position X keyframe"/);
  assert.match(html, /d="M7\.293 3\.293a1 1 0 0 1 1\.414 0l4 4/);
  assert.ok(!html.includes('doNotExpose'));assert.ok(!html.includes('private'));
});

for (const kind of ['page', 'none', 'unsupported']) test(`${kind} projection disables authoring while preserving global transport`, () => {
  const value = snapshot({ target: { kind, id: kind === 'none' ? '' : kind, title: kind, selectionCount: 0, primaryOnly: false } });
  const html = ui.renderToStaticMarkup(ui.createElement(ui.MotionInspector, props(value)));
  assert.equal((html.match(/data-motion-field="[^"]+" disabled=""/g) || []).length, 9);
  assert.match(html, /data-motion-add-animation="true" aria-label="Add animation" disabled=""/);
  assert.equal(value.controls.play, true);assert.equal(value.controls.auto, true);
});

test('unknown imported track stays decorative and contributes native row-index marker geometry', () => {
  const value = snapshot(), html = ui.renderToStaticMarkup(ui.createElement(ui.MotionTimeline, props(value)));
  assert.match(html, /foreignImported/);assert.match(html, /--motion-marker:0.5;--motion-track:2/);
  assert.match(html, /class="motion-timeline-markers" data-motion-markers="true" aria-hidden="true"/);
  assert.ok(!html.includes('data-motion-keyframe="foreignImported"'));assert.ok(!html.includes('tabindex'));
});

test('playing/loop/Auto scalar observations keep native icons and pressed/checked state without a UI clock', () => {
  const html = ui.renderToStaticMarkup(ui.createElement(ui.MotionTimeline, props(snapshot({ state: { motionPlaying: true, motionAutoKeyframe: true } }))));
  assert.match(html, /data-motion-play="true" aria-label="Pause" aria-pressed="true"/);
  assert.match(html, /data-motion-auto="true" checked=""/);
  assert.match(html, /data-motion-loop="true" aria-label="Loop" aria-pressed="true"/);
  assert.match(html, /d="M3 3\.9A1\.4 1\.4/);
});

test('field input and blur without a locally issued opening cannot recapture authority', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionField({ field: 'x', value: '7', actions: a });eventsUi.flush();
  atom.props.onChange(event('9'));atom.props.onBlur(event('9'));atom.props.onCompositionEnd(event('9'));
  assert.deepEqual(a.calls, []);
});

for (const reason of ['enter', 'escape']) test(`${reason} consumes the same input receipt before blur, and later explicit pointer gesture may begin again`, () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionField({ field: 'x', value: '7', actions: a });eventsUi.flush();
  atom.props.onFocus(event('7'));atom.props.onChange(event(' 1e2 '));
  const key = event(' 1e2 ', { key: reason === 'enter' ? 'Enter' : 'Escape' });atom.props.onKeyDown(key);
  atom.props.onBlur(key);atom.props.onChange(event('Late'));
  assert.deepEqual(a.calls, [['begin', 'x', '7'], ['input', 'field-1', ' 1e2 '], ['finish', 'field-1', reason, ' 1e2 ']]);
  assert.equal(key.currentTarget.blurred, 1);assert.equal(key.prevented, 1);assert.equal(key.stopped, 1);
  atom.props.onPointerDown(event('100'));assert.deepEqual(a.calls.at(-1), ['begin', 'x', '100']);
});

test('field Enter does not blur a foreign focused element', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionField({ field: 'duration', value: '2000', actions: a });
  atom.props.onFocus(event('2000'));const key = event('2500', { key: 'Enter' });key.currentTarget.ownerDocument.activeElement = {};
  atom.props.onKeyDown(key);assert.equal(key.currentTarget.blurred, 0);assert.deepEqual(a.calls.at(-1), ['finish', 'field-1', 'enter', '2500']);
});

test('composition blur keeps the exact receipt until compositionend and never emits a duplicate terminal', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionField({ field: 'x', value: '7', actions: a });eventsUi.flush();
  atom.props.onFocus(event('7'));atom.props.onCompositionStart(event('途'));atom.props.onChange(event('途中'));
  const key = event('途中', { key: 'Enter', keyCode: 229, nativeEvent: { isComposing: true } });atom.props.onKeyDown(key);
  assert.equal(key.prevented, 0);atom.props.onBlur(event('途中'));atom.props.onCompositionEnd(event('123'));atom.props.onBlur(event('Late'));
  assert.deepEqual(a.calls, [['begin', 'x', '7'], ['composition', 'field-1', true, '途'], ['input', 'field-1', '途中'],
    ['finish', 'field-1', 'blur', '途中'], ['composition', 'field-1', false, '123']]);
});

test('retired field opening removes its ref before late blur and composition callbacks', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionField({ field: 'x', value: '7', actions: a });eventsUi.flush();
  atom.props.onFocus(event('7'));atom.props.onCompositionStart(event('途中'));
  eventsUi.rerender();const retired = eventsUi.MotionField({ field: 'x', value: '88', actions: a });eventsUi.flush();
  retired.props.onCompositionEnd(event('Late'));retired.props.onBlur(event('Late'));
  assert.equal(a.calls.length, 2);assert.equal(retired.props.value, '88');
});

test('readonly and rejected field focus cannot create a lease on typing or blur', () => {
  for (const disabled of [true, false]) {
    eventsUi.reset();const a = actions({ begin: false }), atom = eventsUi.MotionField({ field: 'x', value: '7', actions: a, disabled });
    atom.props.onFocus(event('7'));atom.props.onChange(event('8'));atom.props.onBlur(event('8'));
    assert.deepEqual(a.calls, disabled ? [] : [['begin', 'x', '7']]);
  }
});

for (const phase of ['onPointerUp', 'onPointerCancel', 'onLostPointerCapture']) test(`range ${phase} consumes one locally issued gesture`, () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionRange({ field: 'seek', value: 125, actions: a.range });
  atom.props.onChange(event('400'));const down = event('125');atom.props.onPointerDown(down);atom.props.onChange(event('400'));
  atom.props[phase](event());atom.props.onBlur();atom.props.onChange(event('Late'));
  assert.deepEqual(a.calls, [['range-begin', 'seek'], ['range-input', 'range-1', '400'], ['range-finish', 'range-1', phase === 'onPointerUp' ? 'end' : 'cancel']]);
  assert.deepEqual(down.currentTarget.captures, [3]);
});

test('range keyboard opens only actual range keys and Escape cancels without accepting a late keyup', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionRange({ field: 'zoom', value: 100, actions: a.range });
  atom.props.onKeyDown(event('100', { key: 'Tab' }));atom.props.onKeyDown(event('100', { key: 'ArrowRight' }));atom.props.onChange(event('105'));
  const escape = event('105', { key: 'Escape' });atom.props.onKeyDown(escape);atom.props.onKeyUp(event('105', { key: 'ArrowRight' }));
  assert.deepEqual(a.calls, [['range-begin', 'zoom'], ['range-input', 'range-1', '105'], ['range-finish', 'range-1', 'cancel']]);assert.equal(escape.prevented, 1);
});

test('numeric diamond preserves original input string and addresses only its pointer preparation after blur formatting', () => {
  eventsUi.reset();const a = actions(), field = snapshot().numericFields[0], row = eventsUi.MotionNumericField({ field, actions: a });
  const input = find(row, element => element.type === eventsUi.MotionField), diamond = find(row, element => element.type === eventsUi.MotionKeyframeButton);
  input.props.inputRef.current = { value: ' 1e2 ' };diamond.props.onPointerDown();input.props.inputRef.current.value = '100';
  diamond.props.onKeyframe('x', true);diamond.props.onKeyframe('x', true);
  assert.deepEqual(a.calls, [['prepare', { kind: 'keyframe', property: 'x', value: ' 1e2 ' }],
    ['command', { kind: 'keyframe', property: 'x', value: ' 1e2 ' }, 'command-1']]);
});

test('denied numeric pointer preparation never falls back to an uncaptured click', () => {
  eventsUi.reset();const a = actions({ prepared: false }), row = eventsUi.MotionNumericField({ field: snapshot().numericFields[0], actions: a });
  const input = find(row, element => element.type === eventsUi.MotionField), diamond = find(row, element => element.type === eventsUi.MotionKeyframeButton);
  input.props.inputRef.current = { value: '4' };diamond.props.onPointerDown();diamond.props.onKeyframe('x', true);
  assert.deepEqual(a.calls, [['prepare', { kind: 'keyframe', property: 'x', value: '4' }]]);
});

test('numeric pointer cancellation and unmount retire the exact prepared command', () => {
  eventsUi.reset();const a = actions(), row = eventsUi.MotionNumericField({ field: snapshot().numericFields[0], actions: a }), cleanup = eventsUi.flush();
  const input = find(row, element => element.type === eventsUi.MotionField), diamond = find(row, element => element.type === eventsUi.MotionKeyframeButton);
  input.props.inputRef.current = { value: '4' };diamond.props.onPointerDown();diamond.props.onPointerCancel();diamond.props.onKeyframe('x', true);
  diamond.props.onPointerDown();cleanup();assert.deepEqual(a.calls.filter(call => call[0] === 'cancel-command'), [['cancel-command', 'command-1'], ['cancel-command', 'command-2']]);
  assert.equal(a.calls.filter(call => call[0] === 'command').length, 0);
});

test('numeric keyboard activation cancels an abandoned pointer receipt and reads the exact current input string', () => {
  eventsUi.reset();const a = actions(), row = eventsUi.MotionNumericField({ field: snapshot().numericFields[0], actions: a });
  const input = find(row, element => element.type === eventsUi.MotionField), diamond = find(row, element => element.type === eventsUi.MotionKeyframeButton);
  input.props.inputRef.current = { value: '4' };diamond.props.onPointerDown();input.props.inputRef.current.value = '5e1';diamond.props.onKeyframe('x', false);
  assert.deepEqual(a.calls.at(-2), ['cancel-command', 'command-1']);assert.deepEqual(a.calls.at(-1), ['command', { kind: 'keyframe', property: 'x', value: '5e1' }, undefined]);
});

test('Add animation captures only the first X input inside its own Inspector and consumes one pointer receipt', () => {
  eventsUi.reset();const a = actions(), panel = eventsUi.MotionInspector({ snapshot: snapshot(), fields: {}, actions: a });
  let value = ' 6e1 ';panel.props.ref.current = { querySelector(selector) { assert.equal(selector, 'input[data-motion-field="x"]');return { value }; } };
  const add = find(panel, element => element.props?.['data-motion-add-animation']);add.props.onPointerDown();value = '60';add.props.onClick(event());add.props.onClick(event());
  assert.deepEqual(a.calls, [['prepare', { kind: 'add-animation', value: ' 6e1 ' }], ['command', { kind: 'add-animation', value: ' 6e1 ' }, 'command-1']]);
});

test('denied Add preparation and missing exact Inspector input never adopt a fresh click scope', () => {
  for (const hasInput of [true, false]) {
    eventsUi.reset();const a = actions({ prepared: false }), panel = eventsUi.MotionInspector({ snapshot: snapshot(), fields: {}, actions: a });
    panel.props.ref.current = { querySelector: () => hasInput ? { value: '3' } : null };
    const add = find(panel, element => element.props?.['data-motion-add-animation']);add.props.onPointerDown();add.props.onClick(event());
    assert.deepEqual(a.calls, hasInput ? [['prepare', { kind: 'add-animation', value: '3' }]] : []);
  }
});

test('Add keyboard activation uses actual X string, while its pointer cancellation retires the captured receipt', () => {
  eventsUi.reset();const a = actions(), panel = eventsUi.MotionInspector({ snapshot: snapshot(), fields: {}, actions: a });
  panel.props.ref.current = { querySelector: () => ({ value: '02.50' }) };
  const add = find(panel, element => element.props?.['data-motion-add-animation']);add.props.onPointerDown();add.props.onPointerCancel();add.props.onClick(event('', { detail: 0 }));
  assert.deepEqual(a.calls.at(-2), ['cancel-command', 'command-1']);assert.deepEqual(a.calls.at(-1), ['command', { kind: 'add-animation', value: '02.50' }, undefined]);
});

test('disabled keyframe button cannot dispatch and forwards pointer-versus-keyboard activation explicitly', () => {
  const calls = [], a = ui.MotionKeyframeButton({ property: 'fill', label: 'Add Fill keyframe', active: false, disabled: true, onKeyframe: (...args) => calls.push(args) });
  a.props.onClick(event());assert.deepEqual(calls, []);
  const b = ui.MotionKeyframeButton({ property: 'fill', label: 'Add Fill keyframe', active: false, disabled: false, onKeyframe: (...args) => calls.push(args) });
  b.props.onClick(event());b.props.onClick(event('', { detail: 0 }));assert.deepEqual(calls, [['fill', true], ['fill', false]]);
});

for (const kind of ['play', 'loop', 'collapse']) test(`${kind} discrete button prepares before blur and never reacquires a denied/consumed pointer command`, () => {
  eventsUi.reset();const a = actions(), button = eventsUi.MotionCommandButton({ command: { kind }, actions: a });
  button.props.onPointerDown();button.props.onClick(event());button.props.onClick(event());
  assert.deepEqual(a.calls, [['prepare', { kind }], ['command', { kind }, 'command-1']]);
  eventsUi.reset();const rejected = actions({ prepared: false }), denied = eventsUi.MotionCommandButton({ command: { kind }, actions: rejected });
  denied.props.onPointerDown();denied.props.onClick(event());assert.deepEqual(rejected.calls, [['prepare', { kind }]]);
});

test('command button cancels prepared pointer intent on cancel/unmount and uses a fresh direct keyboard command', () => {
  eventsUi.reset();const a = actions(), button = eventsUi.MotionCommandButton({ command: { kind: 'play' }, actions: a }), cleanup = eventsUi.flush();
  button.props.onPointerDown();button.props.onPointerCancel();button.props.onClick(event());
  button.props.onPointerDown();button.props.onClick(event('', { detail: 0 }));button.props.onPointerDown();cleanup();
  assert.deepEqual(a.calls.filter(call => call[0] === 'cancel-command'), [['cancel-command', 'command-1'], ['cancel-command', 'command-2'], ['cancel-command', 'command-3']]);
  assert.deepEqual(a.calls.filter(call => call[0] === 'command'), [['command', { kind: 'play' }, undefined]]);
});

test('advanced diamond pins its exact property without borrowing a numeric input value', () => {
  eventsUi.reset();const a = actions(), row = eventsUi.MotionAdvancedField({ field: snapshot().advancedFields[0], actions: a });
  const diamond = find(row, element => element.type === eventsUi.MotionKeyframeButton);
  diamond.props.onPointerDown();diamond.props.onKeyframe('fill', true);diamond.props.onKeyframe('fill', true);
  assert.deepEqual(a.calls, [['prepare', { kind: 'keyframe', property: 'fill' }], ['command', { kind: 'keyframe', property: 'fill' }, 'command-1']]);
});

test('Auto checkbox distinguishes prepared physical click from keyboard change, with rejected preparation denied', () => {
  for (const prepared of [true, false]) {
    eventsUi.reset();const a = actions({ prepared }), controls = eventsUi.MotionTimeControls({ snapshot: snapshot(), fields: {}, actions: a });
    const auto = find(controls, element => element.props?.['data-motion-auto']);
    auto.props.onPointerDown();auto.props.onChange(event('', { nativeEvent: { detail: 1 } }));
    assert.deepEqual(a.calls, prepared ? [['prepare', { kind: 'auto' }], ['command', { kind: 'auto' }, 'command-1']] : [['prepare', { kind: 'auto' }]]);
    auto.props.onChange(event('', { nativeEvent: { detail: 0 } }));assert.deepEqual(a.calls.at(-1), ['command', { kind: 'auto' }, undefined]);
  }
});

test('disabled range never begins or dispatches a gesture even if callbacks are retained', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionRange({ field: 'seek', value: 125, actions: a.range, disabled: true });
  atom.props.onPointerDown(event());atom.props.onKeyDown(event('', { key: 'ArrowRight' }));atom.props.onChange(event('400'));atom.props.onPointerUp(event());
  assert.deepEqual(a.calls, []);
});

test('a prepared command retains its initiating actions across a foreign render', () => {
  eventsUi.reset();const before = actions(), button = eventsUi.MotionCommandButton({ command: { kind: 'play' }, actions: before });eventsUi.flush();button.props.onPointerDown();
  eventsUi.rerender();const foreign = actions(), rerendered = eventsUi.MotionCommandButton({ command: { kind: 'loop' }, actions: foreign });
  rerendered.props.onClick(event());
  assert.deepEqual(before.calls, [['prepare', { kind: 'play' }], ['command', { kind: 'play' }, 'command-1']]);assert.deepEqual(foreign.calls, []);
  // The feature/native owner rejects this old UI receipt if its source retired;
  // the component does not use the foreign render's fresh actions as fallback.
});

test('range receipt override preserves the held input string through a native clock publication', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionRange({ field: 'seek', value: 125, actions: a.range });eventsUi.flush();
  atom.props.onPointerDown(event());atom.props.onChange(event('0126'));
  eventsUi.rerender();const observed = eventsUi.MotionRange({ field: 'seek', value: 1500,
    opening: { receipt: 'range-1', value: '0126' }, actions: a.range });eventsUi.flush();
  assert.equal(observed.props.value, '0126');observed.props.onPointerUp(event());
  assert.deepEqual(a.calls.at(-1), ['range-finish', 'range-1', 'end']);
});

test('range retirement clears its old ref without recapturing on late input or pointerup', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionRange({ field: 'seek', value: 125, actions: a.range });eventsUi.flush();atom.props.onPointerDown(event());
  eventsUi.rerender();const retired = eventsUi.MotionRange({ field: 'seek', value: 600, actions: a.range });eventsUi.flush();
  retired.props.onChange(event('Late'));retired.props.onPointerUp(event());assert.deepEqual(a.calls, [['range-begin', 'seek']]);
  assert.equal(retired.props.value, 600);
});

test('range pointer terminal must match its initiating pointer and keyboard keyup cannot finish it', () => {
  eventsUi.reset();const a = actions(), atom = eventsUi.MotionRange({ field: 'zoom', value: 100, actions: a.range });
  atom.props.onPointerDown(event('', { pointerId: 9 }));atom.props.onPointerUp(event('', { pointerId: 10 }));
  atom.props.onPointerCancel(event('', { pointerId: 10 }));atom.props.onKeyUp(event('', { key: 'ArrowRight' }));
  assert.deepEqual(a.calls, [['range-begin', 'zoom']]);atom.props.onPointerUp(event('', { pointerId: 9 }));
  assert.deepEqual(a.calls.at(-1), ['range-finish', 'range-1', 'end']);
});
