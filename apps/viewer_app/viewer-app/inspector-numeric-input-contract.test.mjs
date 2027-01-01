import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';
import { createInspectorPositionReactAdapter } from './inspector-position-react-adapter.js';
import { createInspectorPositionTransaction } from './inspector-position-transaction.js';
import { createPositionTestPresentation, renderPositionSnapshot } from '../inspector/inspector-position-react-test-support.mjs';

import { createLayoutNumericTestHarness, renderLayoutSnapshot, layoutReactApi } from '../inspector/inspector-layout-react-test-support.mjs';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fieldSource = fs.readFileSync(new URL('../src/components/atoms/InspectorPositionField.tsx', import.meta.url), 'utf8');
const functions = new Map();
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, viewerSource.slice(node.start, node.end));
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(viewerSource));
function native(name, env) {
  assert.ok(functions.has(name), `missing native owner ${name}`);
  return Function('env', `with(env){return (${functions.get(name)});}`)(env);
}
function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing ${startMarker}`);
  assert.notEqual(end, -1, `missing ${endMarker}`);
  return viewerSource.slice(start, end);
}
const { outputFiles } = await build({
  stdin: { contents: "export {createInspectorPositionStore} from './src/features/inspector-position/store';", resolveDir: fileURLToPath(new URL('..', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createInspectorPositionStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

function numericInputRuntime() {
  const commits = [], restores = [];
  const env = {
    parseInspectorNumericExpression,
    typographyMutationKindForProperty: property => ['fontSize', 'lineHeight', 'letterSpacing'].includes(property) ? 'text' : '',
    isAutoLayoutPaddingProperty: property => /^padding/.test(property),
    commitNumericScrubValue: (target, value, options) => commits.push({ target, value, options }),
    restoreInlineFieldEditorDisplay: field => restores.push(field),
    layoutInspectorPresentationInteractionOptions: () => ({ interactionId: 'layout-1', phase: 'update' }),
  };
  for (const name of ['designInlineFieldLiveCommitKind', 'parseInspectorNumericValue', 'commitLiveInlineDesignField', 'applyInlineFieldValue']) env[name] = native(name, env);
  return { commits, restores, ...env };
}

// The store/adapter/transaction and native terminal are real owners. The small
// record port simulates a complete synchronous native batch, including the
// acknowledgement-before-publication contract. Geometry/browser parity is
// covered by their separate native and mounted suites.
function positionRuntime() {
  const store = createInspectorPositionStore(), calls = [], terminals = [];
  const original = { id: 'rect', pageId: 'page', x: -369, y: -216, width: 300, height: 80, rotation: 0,
    variableBindings: [{ field: 'X', id: 'original-binding' }], metadata: { untouched: ['a', 'b'] } };
  const nodeById = new Map([['rect', structuredClone(original)]]), localHistory = { undo: [], redo: [{ kind: 'existing-redo' }] };
  const initialRedo = localHistory.redo[0];
  const state = { inspectorMutationPreview: null, inspectorMultiSelectionMutationPreview: null };
  const scope = { scopeKey: 'actor:doc', pageId: 'page', selectionKey: 'rect', available: true, editable: true };
  const projector = createPositionTestPresentation({ formatDegrees: String }), snapshot = () => projector.read({ node: nodeById.get('rect') });
  let version = 0, stored = null;
  const env = {
    state, nodeById, localHistory, inspectorPositionWriting: 0, inspectorPositionRollbackDepth: 0,
    inspectorPositionTransitioning: false, inspectorPositionEpoch: 0, inspectorPositionInteractionId: null,
    localObjectForId: () => null, cloneHistoryValue: structuredClone,
    persistLocalScene: () => { stored = structuredClone({ record: nodeById.get('rect'), history: localHistory }); },
    endInspectorMutationPreview: () => { state.inspectorMutationPreview = null; },
    scheduleInspectorMutationPreviewRelease: () => {}, scheduleInspectorMutationRefresh: () => {},
    syncInspectorSelectionRecordsFast(documentRecords, localRecords, metadata) {
      assert.equal(localRecords.size, 0);
      const previousRecord = nodeById.get('rect'), record = documentRecords.get('rect');
      const changes = [{ owner: 'document', id: 'rect', previousRecord, record }];
      assert.equal(metadata.willWrite(changes), true);
      nodeById.set('rect', record);version++;
      assert.equal(metadata.acknowledge(changes), true);
      terminals.push({ phase: metadata.phase, publishWhenUnchanged: metadata.publishWhenUnchanged, record: structuredClone(record) });
      return true;
    },
  };
  env.finishInspectorPosition = native('finishInspectorPosition', env);
  const owner = createInspectorPositionTransaction({
    getContext: () => scope,
    capture(property) {
      const record = nodeById.get('rect');
      return { property, value: record[property], targets: [{ owner: 'document', id: record.id, record, version }],
        originals: [{ owner: 'document', id: record.id, record: structuredClone(record) }],
        selection: { primary: { owner: 'document', sourceId: record.id } },
        historyBefore: { undo: localHistory.undo.slice(), redo: localHistory.redo.slice() } };
    },
    readTarget: () => ({ record: nodeById.get('rect'), version }), canEdit: () => scope.editable,
    prepare(captured, metadata) {
      env.inspectorPositionInteractionId = metadata.interactionId;
      state.inspectorMutationPreview = { kind: 'position', nodeId: 'rect', interactionId: metadata.interactionId };
      state.inspectorMultiSelectionMutationPreview = { interactionId: metadata.interactionId };
      return true;
    },
    apply(captured, value, metadata) {
      const previousRecord = nodeById.get('rect');
      const record = value === original[captured.property]
        ? structuredClone(original)
        : { ...previousRecord, [captured.property]: value, variableBindings: [] };
      const changes = [{ owner: 'document', id: 'rect', previousRecord, record }];
      assert.equal(metadata.willWrite(changes), true);
      if (!captured.historyOwned) {
        localHistory.undo.push({ kind: 'document-node-changes', before: structuredClone(previousRecord) });
        localHistory.redo = [];
        captured.historyOwned = { undo: localHistory.undo.slice(), redo: localHistory.redo.slice() };
      }
      nodeById.set('rect', record);version++;
      assert.equal(metadata.acknowledge(changes), true);
      calls.push(['preview', captured.property, value]);
      return true;
    },
    terminal: env.finishInspectorPosition,
  });
  const adapter = createInspectorPositionReactAdapter({
    getContext: () => scope, read: snapshot, format: (_property, value) => String(value),
    begin: (property, kind, context) => { calls.push(['begin', property, kind]);return owner.begin(property, kind, context); },
    preview: owner.preview, finish: owner.finish,
    execute: command => { calls.push(['execute', command]);return true; },
    editorUi: {
      connectInspectorPosition: engine => store.getState().connect(engine),
      publishInspectorPosition: () => store.getState().publish(),
      readInspectorPositionUi: () => store.getState().readUi(),
      cancelInspectorPositionInteractions: () => store.getState().cancelInteractions(),
      disconnectInspectorPosition: () => store.getState().disconnect(),
    },
  });
  env.inspectorPositionUi = adapter;env.inspectorPositionTransactions = owner;
  env.cancelInspectorPositionBeforeTransition = native('cancelInspectorPositionBeforeTransition', env);
  return { store, calls, terminals, original, localHistory, initialRedo, scope, state, env,
    record: () => nodeById.get('rect'), stored: () => stored, dispose: () => { adapter.dispose();owner.dispose(); } };
}

test('retained native text inputs reject pasted URLs and incomplete arithmetic before mutation', () => {
  for (const property of ['fontSize', 'lineHeight']) {
    const runtime = numericInputRuntime();
    const field = { dataset: { designProperty: property }, querySelector: () => field };
    const editor = { value: '', dataset: {}, closest: () => field };
    for (const value of ['http://127.0.0.1:8123/', '300/', '2e+', '20px junk', '1/0']) {
      editor.value = value;
      assert.equal(runtime.commitLiveInlineDesignField(editor), false, `${property}: ${value}`);
      assert.equal(editor.dataset.inspectorInvalid, 'true');
      assert.equal(runtime.applyInlineFieldValue(field, value), false);
    }
    assert.equal(runtime.commits.length, 0, 'No geometry, style detachment or history command');
    assert.equal(runtime.restores.length, 5);
  }
});

test('React Position parser retains invalid drafts without opening a native transaction or changing records/history', () => {
  for (const property of ['x', 'y', 'rotation']) {
    const h = positionRuntime();
    try {
      assert.equal(h.store.getState().beginEdit(property), true);
      for (const value of ['http://127.0.0.1:8123/', '300/', '2e+', '20px junk', '1/0']) {
        assert.equal(h.store.getState().setDraft(value), true);
        assert.equal(h.store.getState().edit.invalid, true);
        assert.equal(h.store.getState().edit.draft, value);
        assert.deepEqual(h.record(), h.original);
      }
      assert.equal(h.calls.length, 0);assert.equal(h.localHistory.undo.length, 0);
      assert.equal(h.localHistory.redo[0], h.initialRedo);
      h.store.getState().finishEdit();assert.equal(h.terminals.length, 0);
    } finally { h.dispose(); }
  }
});

test('React Layout rejects invalid numeric drafts without native mutation or history', async () => {
  for (const property of ['width', 'paddingLeft']) {
    const h = await createLayoutNumericTestHarness({ node: { type: 'FRAME', layoutMode: 'HORIZONTAL', paddingLeft: 20 } });
    try {
      if (property === 'paddingLeft') h.store.getState().changeUi({ paddingIndependent: true });
      assert.equal(h.store.getState().beginEdit(property), true);
      for (const value of ['http://127.0.0.1:8123/', '300/', '2e+', '20px junk', '1/0']) {
        assert.equal(h.store.getState().setDraft(value), false);
        assert.equal(h.store.getState().edit.invalid, true);
        assert.equal(h.store.getState().edit.draft, value);
        assert.deepEqual(h.records(), h.original);
      }
      assert.equal(h.store.getState().finishEdit(), false);
      assert.equal(h.calls.length, 0);assert.equal(h.history.undo.length, 0);
      assert.equal(h.history.redo[0], h.initialRedo);
    } finally { h.dispose(); }
  }
});

test('Layout dimensions and padding preview valid input without an early terminal', async () => {
  for (const property of ['width', 'height']) {
    const h = await createLayoutNumericTestHarness();
    try {
      assert.equal(h.store.getState().beginEdit(property), true);
      assert.equal(h.store.getState().setDraft('(150+3)*2'), true);
      assert.equal(h.calls.length, 1);
      assert.equal(h.record()[property], 306);
      assert.equal(h.calls[0].metadata.interactive, true);
      assert.deepEqual(h.terminals, []);
      assert.equal(h.stored(), null);
      assert.equal(h.store.getState().setDraft('306'), true);
      assert.equal(h.calls.length, 1, 'same value does not repeat the preview');
      assert.equal(h.store.getState().finishEdit(), true);
      assert.equal(h.record()[property], 306);assert.equal(h.calls.length, 1);
      assert.equal(h.history.undo.length, 1);assert.deepEqual(h.terminals, ['commit']);
    } finally { h.dispose(); }
  }
  const h = await createLayoutNumericTestHarness({ node: { type: 'FRAME', layoutMode: 'HORIZONTAL', paddingLeft: 20 } });
  try {
    h.store.getState().changeUi({ paddingIndependent: true });
    assert.equal(h.store.getState().beginEdit('paddingLeft'), true);
    assert.equal(h.store.getState().setDraft('(15+3)*2'), true);
    assert.equal(h.record().paddingLeft, 36);assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].metadata.interactive, true);
    assert.equal(h.store.getState().setDraft('(15+3)*2'), true);assert.equal(h.calls.length, 1);
    assert.equal(h.store.getState().setDraft('37'), true);assert.equal(h.history.undo.length, 1);
    h.store.getState().finishEdit(true);
    assert.deepEqual(h.records(), h.original);assert.equal(h.history.undo.length, 0);
    assert.equal(h.history.redo[0], h.initialRedo);
    assert.deepEqual(h.stored().records, h.original);
  } finally { h.dispose(); }
});

test('React scalar expressions publish once per evaluated value and incomplete suffixes retain the accepted native record', () => {
  const h = positionRuntime();
  try {
    assert.equal(h.store.getState().beginEdit('x'), true);
    assert.equal(h.store.getState().setDraft('-369+10'), true);
    assert.equal(h.record().x, -359);assert.equal(h.localHistory.undo.length, 1);
    const count = h.calls.length;
    assert.equal(h.store.getState().setDraft('-369+10'), true);assert.equal(h.calls.length, count);
    assert.equal(h.store.getState().setDraft('-369+'), true);
    assert.equal(h.store.getState().edit.invalid, true);assert.equal(h.record().x, -359);assert.equal(h.calls.length, count);
    h.store.getState().finishEdit(true);
  } finally { h.dispose(); }
});

test('typed Escape and native transition cancellation restore complete owned records and the exact history cursor', () => {
  for (const cancelFrom of ['typed', 'native']) for (const alreadyRestored of [false, true]) {
    const h = positionRuntime();
    try {
      h.store.getState().beginEdit('x');h.store.getState().setDraft('-369+10');
      assert.equal(h.record().x, -359);assert.deepEqual(h.record().variableBindings, []);
      if (alreadyRestored) h.store.getState().setDraft('-369');
      assert.equal(cancelFrom === 'typed' ? h.store.getState().finishEdit(true) : h.env.cancelInspectorPositionBeforeTransition(), true);
      assert.deepEqual(h.record(), h.original, 'Bindings and untouched metadata are restored with geometry');
      assert.equal(h.localHistory.undo.length, 0);assert.equal(h.localHistory.redo[0], h.initialRedo);
      assert.deepEqual(h.stored(), { record: h.original, history: { undo: [], redo: [h.initialRedo] } });
      assert.equal(h.store.getState().edit, null);assert.equal(h.state.inspectorMutationPreview, null);
      assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
      assert.equal(h.terminals.at(-1).phase, 'cancel');assert.equal(h.terminals.at(-1).publishWhenUnchanged, true);
      assert.equal(h.env.inspectorPositionInteractionId, null);
      assert.equal(h.store.getState().finishEdit(), false, 'A trailing blur cannot commit a second transaction');
    } finally { h.dispose(); }
  }
});

test('native Inspector keeps neighbor scrub handles while React Position and Layout own their controls', async () => {
  const pointerdown = sourceBetween("el.inspectorBody.addEventListener('pointerdown'", "el.inspectorBody.addEventListener('pointerover'");
  for (const selector of ['design-appearance-field-icon', 'design-typography-input-icon', 'design-stroke-control-icon', 'design-stroke-side-field-icon', 'design-fill-opacity-handle']) assert.ok(pointerdown.includes(selector), selector);
  assert.match(pointerdown, /inspectorPositionIslands\?\.ownsTarget\(event\.target\)/);
  assert.match(pointerdown, /event\.target\.closest\('input, textarea, \[contenteditable="true"\]'\)/);
  assert.doesNotMatch(pointerdown, /\.design-inline-editor\.is-scrubbable/);
  const html = renderPositionSnapshot(createPositionTestPresentation().read({ node: { id: 'rect', x: 10, y: 20 } }));
  assert.match(html, /design-position-field-prefix[^\"]*is-scrubbable/);
  assert.match(html, /data-inspector-position-field="x"/);
  assert.doesNotMatch(html, /data-design-property=/, 'Native field delegates cannot acquire React Position');
  assert.match(fieldSource, /\.beginScrub\(field\.property, event\.pointerId, event\.clientX, event\.clientY\)/);
  assert.match(fieldSource, /onLostPointerCapture=[\s\S]*?finishScrub\(event\.pointerId, true\)/);
  const layout = await createLayoutNumericTestHarness();
  try {
    const html = renderLayoutSnapshot(layout.store.getState().snapshot);
    assert.match(html, /data-inspector-layout-scrub="width"/);
    assert.doesNotMatch(html, /data-design-property=/);
    assert.equal(layout.store.getState().beginScrub('width', 7, 100, 40), true);
    assert.equal(layout.store.getState().moveScrub(8, 130, 40), false);
    assert.equal(layout.store.getState().moveScrub(7, 102, 40), true);assert.equal(layout.calls.length, 0);
    assert.equal(layout.store.getState().moveScrub(7, 120, 40), true);assert.notEqual(layout.record().width, 300);
    assert.equal(layout.history.undo.length, 1);
    assert.equal(layout.store.getState().finishScrub(8, true), false);
    assert.equal(layout.store.getState().finishScrub(7, true), true);assert.deepEqual(layout.records(), layout.original);
    assert.equal(layout.store.getState().finishScrub(7), false);
  } finally { layout.dispose(); }
  const h = positionRuntime();
  try {
    assert.equal(h.store.getState().beginScrub('x', 7, 100, 40), true);
    assert.equal(h.store.getState().moveScrub(8, 130, 40), false);
    assert.equal(h.store.getState().moveScrub(7, 102, 40), true);assert.equal(h.calls.length, 0);
    assert.equal(h.store.getState().moveScrub(7, 120, 40), true);assert.equal(h.record().x, -359);
    assert.equal(h.store.getState().finishScrub(8, true), false);
    assert.equal(h.store.getState().finishScrub(7, true), true);assert.deepEqual(h.record(), h.original);
    assert.equal(h.store.getState().finishScrub(7), false);
  } finally { h.dispose(); }
});

test('React scalar one/ten and angle one/fifteen stepping keep native history shortcuts outside active text edits', () => {
  const keydown = sourceBetween("el.inspectorBody.addEventListener('keydown'", "el.inspectorBody.addEventListener('focusout'");
  assert.match(keydown, /inspectorPositionIslands\?\.ownsTarget\(event\.target\)/);
  for (const marker of ['inspectorNumericArrowAdjustment(event', 'data-design-fill-opacity-input', 'commitLiveInlineDesignField(editor)']) assert.ok(keydown.includes(marker), marker);
  for (const [property, start, first, second] of [['x', -369, -368, -378], ['rotation', 0, -1, 14]]) {
    const h = positionRuntime();
    try {
      assert.equal(h.record()[property], start);
      assert.equal(h.store.getState().step(property, 'ArrowUp'), true);assert.equal(h.record()[property], first);
      assert.equal(h.store.getState().step(property, 'ArrowDown', true), true);assert.equal(h.record()[property], second);
      assert.equal(h.store.getState().history('undo'), false, 'An active input retains its text Undo');
      assert.equal(h.store.getState().step(property, 'ArrowLeft'), false);
      assert.equal(h.store.getState().finishEdit(), true);
      assert.equal(h.store.getState().history('undo'), true);
      assert.deepEqual(h.calls.at(-1), ['execute', { kind: 'history', direction: 'undo' }]);
      assert.equal(h.localHistory.undo.length, 1);
    } finally { h.dispose(); }
  }
});

// Layout/Grid fields have their own keyboard lifecycle; they no longer enter
// the retained native fill/text input delegate tested above.
test('Layout constraints and real fixed Grid track input step by one/ten through their own transactions', async () => {
  const h = await createLayoutNumericTestHarness({ node: { type: 'FRAME', layoutMode: 'GRID', minWidth: 20,
    gridColumnCount: 1, gridRowCount: 1,
    gridColumnTracks: [{ id: 'col', axis: 'column', mode: 'FIXED', value: 50, resolvedSize: 50 }],
    gridRowTracks: [{ id: 'row', axis: 'row', mode: 'FIXED', value: 80, resolvedSize: 80 }],
  } });
  try {
    assert.equal(h.store.getState().step('minWidth', 'ArrowUp'), true);assert.equal(h.record().minWidth, 21);
    assert.equal(h.store.getState().step('minWidth', 'ArrowDown', true), true);assert.equal(h.record().minWidth, 11);
    assert.equal(h.store.getState().step('minWidth', 'ArrowLeft'), false);
    h.store.getState().changeUi({ panel: 'grid' });
    const track = h.store.getState().snapshot.grid.tracks.find(track => track.id === 'col');
    assert.ok(track);
    let prevented = 0, stopped = 0;
    const event = { key: 'ArrowUp', shiftKey: false, metaKey: false, ctrlKey: false, nativeEvent: {},
      currentTarget: { getBoundingClientRect() { throw new Error('Fixed track stepping does not open a popup'); } },
      preventDefault() { prevented++; }, stopPropagation() { stopped++; } };
    layoutReactApi.handleLayoutTrackInputKey(event, track, h.store.getState());
    assert.equal(h.record().gridColumnTracks[0].value, 51);
    event.key = 'ArrowDown';event.shiftKey = true;
    layoutReactApi.handleLayoutTrackInputKey(event, track, h.store.getState());
    assert.equal(h.record().gridColumnTracks[0].value, 41);
    assert.equal(prevented, 2);assert.equal(stopped, 2);
    assert.deepEqual(h.terminals, ['commit', 'commit', 'commit', 'commit']);
    assert.equal(h.history.undo.length, 4);
  } finally { h.dispose(); }
});

test('locked dimensions use each original ratio after a clamped first digit and restore history on Escape', async () => {
  const records = [1440, 900].map((width, i) => ({
    id: 'rect-' + i, pageId: 'page', type: 'RECTANGLE', x: 0, y: i * 1200,
    width, height: 900, aspectRatioLocked: true,
  }));
  for (const cancel of [true, false]) {
    const h = await createLayoutNumericTestHarness({ records, selectedIds: records.map(node => node.id) });
    try {
      assert.equal(h.store.getState().beginEdit('width'), true);
      for (const draft of ['1', '10', '100', '1000']) {
        assert.equal(h.store.getState().setDraft(draft), true);
        assert.equal(h.history.undo.length, 1);
      }
      assert.deepEqual(h.records().map(node => [node.width, node.height]), [[1000, 625], [1000, 1000]]);
      h.store.getState().finishEdit(cancel);
      assert.deepEqual(h.terminals, [cancel ? 'cancel' : 'commit']);
      assert.deepEqual(h.stored().records, h.records());
      if (cancel) {
        assert.deepEqual(h.records(), h.original);
        assert.equal(h.history.undo.length, 0);
        assert.equal(h.history.redo[0], h.initialRedo);
      } else {
        assert.equal(h.history.undo.length, 1);
        assert.deepEqual(h.records().map(node => node.height), [625, 1000]);
      }
    } finally { h.dispose(); }
  }
});
