import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { projectPrototypeFixture, prototypeTestUi, renderPrototypeSnapshot } from './prototype-react-render-test-support.mjs';
import { createCanvasPrototypeFlowsNative } from './canvas-prototype-flows-native.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';

import {
  prototypeFlowRenameCommitNodeId,
  prototypeFlowStartingPointWithName,
} from './prototype-flow-starting-point.js';

const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

// Compile the canonical store and input. The separate callback import isolates
// only the input's ref cells; React JSX and the vanilla Zustand store are real.
// This is lifecycle evidence, not a substitute for mounted caret/focus QA.
const resolveDir = fileURLToPath(new URL('..', import.meta.url));
const banner = { js: `import { createRequire } from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` };
const actual = await build({ stdin: { resolveDir, contents: `
  export * from './src/features/canvas-prototype-flows/store';
  export * from './src/components/atoms/CanvasPrototypeFlowNameInput';
  export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner });
const canvasUi = await import(`data:text/javascript;base64,${Buffer.from(actual.outputFiles[0].contents).toString('base64')}`);
const callbacks = await build({ stdin: { resolveDir, contents: `export * from './src/components/atoms/CanvasPrototypeFlowNameInput';` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', banner,
  plugins: [{ name: 'flow-name-input-ref-cells', setup(builder) {
    builder.onResolve({ filter: /^react$/ }, args => args.importer.endsWith('/CanvasPrototypeFlowNameInput.tsx')
      ? { path: 'input-refs', namespace: 'flow-name-input-hooks' } : null);
    builder.onLoad({ filter: /.*/, namespace: 'flow-name-input-hooks' }, () => ({ loader: 'js',
      contents: 'export const useRef=value=>({current:value});export const useCallback=fn=>fn;' }));
  } }] });
const canvasEvents = await import(`data:text/javascript;base64,${Buffer.from(callbacks.outputFiles[0].contents).toString('base64')}`);

function inputEvent(value, extra = {}) {
  const stats = { stopped: 0, prevented: 0 };
  return { currentTarget: { value }, nativeEvent: {}, keyCode: 0, ...extra,
    stopPropagation() { stats.stopped++; }, preventDefault() { stats.prevented++; }, stats };
}

test('flow rename commits only while the matching editor session is active', () => {
  assert.equal(
    prototypeFlowRenameCommitNodeId('1045:2265', '1045:2265'),
    '1045:2265',
  );
  assert.equal(
    prototypeFlowRenameCommitNodeId('', '1045:2265'),
    '',
    'Escape clears the active session before focusout can commit',
  );
  assert.equal(
    prototypeFlowRenameCommitNodeId('1045:2265', '524:1753'),
    '',
    'a stale input cannot rename a different flow',
  );
  assert.equal(prototypeFlowRenameCommitNodeId('1045:2265', ''), '');
});

test('canvas blur retains its native session guard while Atomic inspector drafts use their private typed receipt', () => {
  const page = { id: 'page' }, node = { id: 'frame', pageId: page.id, parentId: page.id, type: 'FRAME', name: 'Screen', prototypeStartingPoint: { name: 'Original', position: '!', privateMetadata: [1, 2] } };
  const before = structuredClone({ page, node }), context = { available: true, editable: true, actor: 'actor',
    pageId: page.id, selectionKey: 'document:other', permissionKey: 'editor', accessScopeEpoch: 0 };
  const errors = [], terminalResults = [], environment = { active: {}, body: {} };
  const store = canvasUi.createCanvasPrototypeFlowsStore({ report: error => errors.push(error), focusEnvironment: () => environment });
  const state = () => store.getState(), coordinator = createInspectorSessionCoordinator();
  let engine, left = 10, nativeRenameCalls = 0, preparations = 0;
  engine = createCanvasPrototypeFlowsNative({
    getContext: () => context, currentPage: () => page, pageVersion: () => 'page-v1', pageNodeIds: () => [node.id],
    readTarget: id => id === node.id ? { record: node, version: 'node-v1' } : null,
    eligible: (_record, { editable }) => !editable || context.editable,
    prepareOpening(id) { preparations++;if (!coordinator.beforeTransition()) return false;context.selectionKey = `document:${id}`;return true; },
    snapshot: () => ({ visible: true, pageId: page.id, badges: [{ nodeId: node.id, name: 'Original', renameName: 'Original',
      editable: context.editable, left, top: 20, inverseScale: 1, worldBounds: { x: -166, y: 20, width: 176, height: 24 }, drag: null }] }),
    // These guards exercise the real private native factory without fabricating
    // its durable install/ACK protocol. The retained authoring tests own writes.
    rename() { nativeRenameCalls++;throw Error('This session guard case must never author a record'); },
    onCancel: () => state().cancel(), select: () => true, preview: () => true, beginDrag: () => true,
  });
  coordinator.register('canvas-flow', { interactionId: engine.interaction, writing: engine.writing,
    requestCancel: engine.requestCancel, cancel: engine.cancel });
  state().connect(engine);
  function openInput() {
    assert.equal(state().begin(node.id), true);
    const receipt = state().rename.receipt;
    const props = { nodeId: node.id, receipt, value: state().rename.draft,
      bindInput() {}, onPan: () => false, onDraft: (key, value) => state().draft(key, value),
      onComposition: (key, composing, value) => state().composition(key, composing, value),
      onFinish(key, reason, value) { const accepted = state().finish(key, reason, value);terminalResults.push(accepted);return accepted; } };
    return { receipt, props, element: canvasEvents.CanvasPrototypeFlowNameInput(props) };
  }
  try {
    const first = openInput(), token = engine.interaction(), rename = state().rename, inputFocus = state().focus.sequence;
    const inputMarkup = canvasUi.renderToStaticMarkup(canvasUi.createElement(canvasUi.CanvasPrototypeFlowNameInput, first.props));
    assert.match(inputMarkup, /data-prototype-flow-starting-point-name-input="frame"/);
    assert.match(inputMarkup, /aria-label="Flow name"/);assert.match(inputMarkup, /value="Original"/);
    assert.notEqual(first.receipt, token, 'the React receipt does not disclose the native section token');
    assert.equal(state().begin(node.id), true);assert.equal(preparations, 1, 'double opening is idempotent');
    left = 55;state().publish();assert.equal(state().rename, rename);
    assert.equal(state().focus.sequence, inputFocus);assert.equal(state().snapshot.badges[0].left, 55);
    assert.equal(state().canApplyFocus(inputFocus), true);
    const origin = environment.active;environment.active = {};
    assert.equal(state().canApplyFocus(inputFocus), false, 'a pending input focus cannot steal unrelated focus');
    environment.active = origin;assert.equal(state().canApplyFocus(inputFocus), true);
    first.element.props.onKeyDown(inputEvent('Original', { key: 'Enter', keyCode: 229 }));
    first.element.props.onKeyDown(inputEvent('Original', { key: 'Enter', nativeEvent: { isComposing: true } }));
    assert.deepEqual(terminalResults, []);
    const enter = inputEvent('Original', { key: 'Enter' });first.element.props.onKeyDown(enter);
    assert.deepEqual(enter.stats, { stopped: 1, prevented: 1 });assert.equal(state().rename, null);
    first.element.props.onBlur(inputEvent('Late duplicate'));
    assert.deepEqual(terminalResults, [true, false], 'Enter consumes the private opening before blur');
    const canvasFocus = state().focus.sequence;
    assert.equal(engine.isCurrent(token), true, 'only this finished lease remains readable for focus');
    assert.equal(state().canApplyFocus(canvasFocus), true);state().consumeFocus(canvasFocus);
    assert.equal(state().focus, null);assert.equal(engine.isCurrent(token), false);
    assert.equal(state().isFocusCurrent(canvasFocus), false);

    const cancelled = openInput();cancelled.element.props.onChange(inputEvent('Cancelled'));
    assert.equal(state().rename.draft, 'Cancelled');assert.deepEqual({ page, node }, before);
    cancelled.element.props.onKeyDown(inputEvent('Cancelled', { key: 'Escape' }));
    cancelled.element.props.onBlur(inputEvent('Cancelled'));
    assert.deepEqual(terminalResults.slice(-2), [true, false], 'Escape closes before focusout can author');
    state().consumeFocus(state().focus.sequence);

    const composing = openInput();composing.element.props.onCompositionStart(inputEvent('Original'));
    composing.element.props.onBlur(inputEvent('Original'));assert.equal(state().rename.receipt, composing.receipt);
    assert.equal(state().beforeDrag(), false, 'unresolved IME cannot become a foreign gesture');
    composing.element.props.onCompositionEnd(inputEvent('Original'));
    assert.equal(state().rename, null);assert.equal(state().focus, null);
    composing.element.props.onBlur(inputEvent('Late composition blur'));assert.equal(terminalResults.at(-1), false);

    const stale = openInput();context.accessScopeEpoch++;engine.cancel();
    assert.equal(state().rename, null);assert.equal(state().focus, null);
    stale.element.props.onChange(inputEvent('Foreign title'));
    stale.element.props.onCompositionEnd(inputEvent('Foreign title'));
    stale.element.props.onBlur(inputEvent('Foreign title'));
    assert.equal(terminalResults.at(-1), false);assert.equal(state().rename, null);
    assert.deepEqual({ page, node }, before);assert.equal(nativeRenameCalls, 0);assert.deepEqual(errors, []);
  } finally { state().disconnect();engine.dispose(); }
  const snapshot = projectPrototypeFixture({ page, node, nodes: [node] });
  const markup = renderPrototypeSnapshot(snapshot, { titleEditing: true, titleDraft: 'Private draft' });
  assert.match(markup, /aria-label="Edit flow title"/);
  assert.match(markup, /data-prototype-flow-title-input="frame"/);
  assert.match(markup, /value="Private draft"/);
  assert.deepEqual(node.prototypeStartingPoint, { name: 'Original', position: '!', privateMetadata: [1, 2] });
  assert.doesNotMatch(viewerSource, /state\.prototypeFlowTitleEditing|const prototypeFlowTitleInput = event\.target/);
});

test('actual Zustand title terminals commit once, cancel without blur writes, and reject a foreign scope', () => {
  const page = { id: 'page' };
  let epoch = 0, sequence = 0, record = { id: 'frame', pageId: page.id, parentId: page.id, type: 'FRAME', name: 'Screen', prototypeStartingPoint: { name: 'Original', position: '!', retained: { private: true } } };
  const captures = new Map(), commands = [], history = [], errors = [];
  const store = prototypeTestUi.createInspectorPrototypeStore(error => errors.push(error));
  const engine = {
    capture() { const token = `native-${++sequence}`;captures.set(token, epoch);return token; },
    isCurrent: token => captures.get(token) === epoch,
    release: token => captures.delete(token),
    read: () => projectPrototypeFixture({ page, node: record, nodes: [record] }),
    closeTransient: (_token, operation) => operation.isCurrent(),
    layout() {},
    execute(token, command, operation) {
      assert.equal(operation.sectionToken, token);assert.equal(operation.isCurrent(), true);
      assert.equal(command.kind, 'flow-rename');commands.push(command);
      const next = prototypeFlowStartingPointWithName(record, command.value);
      if (next === record) return false;
      history.push(structuredClone(record));record = next;return true;
    },
  };
  store.getState().connect(engine);
  const token = store.getState().token, initial = structuredClone(record);
  assert.equal(store.getState().beginTitle(token), true);
  assert.equal(store.getState().updateTitle(token, 'Authored title'), true);
  assert.deepEqual(record, initial);assert.deepEqual(history, []);
  assert.equal(store.getState().finishTitle(token, true), true);
  assert.equal(store.getState().finishTitle(token, true), false, 'a later blur cannot repeat an accepted Enter');
  assert.deepEqual(commands, [{ kind: 'flow-rename', value: 'Authored title' }]);
  assert.equal(history.length, 1);assert.equal(record.prototypeStartingPoint.name, 'Authored title');
  assert.equal(record.prototypeStartingPoint.position, '!');assert.deepEqual(record.prototypeStartingPoint.retained, { private: true });
  const next = store.getState().token;
  assert.equal(store.getState().beginTitle(next), true);
  store.getState().updateTitle(next, 'Cancelled');
  assert.equal(store.getState().finishTitle(next, false), true);
  assert.equal(store.getState().finishTitle(next, true), false, 'Escape consumes the draft before blur');
  assert.equal(record.prototypeStartingPoint.name, 'Authored title');assert.equal(history.length, 1);
  assert.equal(store.getState().beginTitle(next), true);
  store.getState().updateTitle(next, 'Stale foreign title');epoch++;
  assert.equal(store.getState().finishTitle(next, true), false);
  assert.equal(commands.length, 1);assert.equal(history.length, 1);assert.equal(record.prototypeStartingPoint.name, 'Authored title');
  assert.deepEqual(errors, []);store.getState().disconnect();
});
