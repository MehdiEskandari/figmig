import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createImmediateLocalPresentation } from '../state/immediate-local-presentation.js';
import { createPositionTestPresentation, createPositionTestHarness } from '../inspector/inspector-position-react-test-support.mjs';
import { createLayoutTestPresentation, layoutReactApi } from '../inspector/inspector-layout-react-test-support.mjs';
import { createInspectorAppearancePresentation } from './inspector-appearance-presentation.js';
import { createInspectorAppearanceReactAdapter } from './inspector-appearance-react-adapter.js';
import { createInspectorFillPresentation } from './inspector-fill-presentation.js';
import { installCanvasPrototypeFlowsHarness, installInspectorStrokeHarness } from './inspector-session-test-support.mjs';

const { outputFiles } = await build({
  stdin: { contents: "export { createInspectorAppearanceStore } from './src/features/inspector-appearance/store'; export { createInspectorFillStore } from './src/features/inspector-fill/store';",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createInspectorAppearanceStore, createInspectorFillStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const functions = new Map();
let inspectorCallback, numericFields;
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
  if (node.type === 'VariableDeclarator' && node.id?.name === 'immediateInspectorNumericFields') numericFields = source.slice(node.init.start, node.init.end);
  if (node.type === 'CallExpression' && node.callee?.object?.name === 'immediateLocalPresentation'
    && node.callee?.property?.name === 'subscribe' && node.arguments[0]?.value === 'inspector') {
    inspectorCallback = source.slice(node.arguments[1].start, node.arguments[1].end);
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const evaluate = (expression, env) => Function('env', `with(env){return (${expression});}`)(env);
function native(name, env) {
  if(!Object.hasOwn(env,'nativeVariableBindingCreation'))env.nativeVariableBindingCreation=null;
  assert.ok(functions.has(name), `Installed native ${name} exists`);
  return evaluate(functions.get(name), env);
}

function harness() {
  let node = { id: 'shape', type: 'RECTANGLE', pageId: 'page', x: 10, y: 20, width: 120, height: 80, opacity: 1, rotation: 0 };
  let canonicalRecord = node, owner = 'document';
  const selection = () => ({ isMulti: false, entries: [{ owner, inspectorNode: node, sourceId: canonicalRecord.id }] });
  const positionProjection = createPositionTestPresentation();
  const position = createPositionTestHarness(positionProjection.read({ node, selection: selection() }));
  const layoutProjection = createLayoutTestPresentation(), layout = layoutReactApi.createInspectorLayoutStore();
  const context = position.scope, reads = { position: 0, layout: 0, appearance: 0, fill: 0 }, reconcile = { position: 0, layout: 0, appearance: 0 };
  const publications = { fill: 0, paint: 0 };
  context.pageRevision = 0;
  layout.getState().connect({
    context: () => context,
    read: ui => { reads.layout++;return layoutProjection.read({ active: context.available, node, selection: selection() }, ui); },
    menu: () => [], variables: () => ({ rows: [], libraries: [] }),
    format: (_, value) => String(value), parse: Number,
    uiChanged() {}, hover() {}, finish: () => true,
  });
  const appearance = createInspectorAppearanceStore();
  const appearanceProjection = createInspectorAppearancePresentation({
    nodeById: new Map(), childrenById: new Map(), variableById: new Map(), variableCollectionById: new Map(),
    formatMetric: String, formatPercent: value => `${Math.round(value * 100)}%`,
    variableDisplayName: value => value.name, selectionHasVariantOwner: () => false,
    variableBindingRevision: () => 1,
    activeVariableModesForNode: () => new Map(), inheritedVariableModesForNode: () => new Map(),
  });
  const appearanceAdapter = createInspectorAppearanceReactAdapter({
    getContext: () => context,
    read(ui) { reads.appearance++;return appearanceProjection.read({ active: true, route: 'node', node, editable: context.editable }, ui); },
    menu: () => null, visibilityVariables: () => ({ rows: [], collections: [], detachable: false }),
    format: (_, value) => String(value), begin: () => null, preview: () => false, finish: () => false,
    completion: () => null, beginBlend: () => null, chooseBlend: () => false, cancelBlend: () => false,
    execute: () => false, uiChanged() {},
    editorUi: {
      connectInspectorAppearance: engine => appearance.getState().connect(engine),
      publishInspectorAppearance: () => appearance.getState().publish(),
      readInspectorAppearanceUi: () => appearance.getState().readUi(),
      changeInspectorAppearanceUi: value => appearance.getState().changeUi(value),
      cancelInspectorAppearanceInteractions: () => appearance.getState().cancelInteractions(),
      disconnectInspectorAppearance: () => appearance.getState().disconnect(),
    },
  });
  // The native Fill bridge publishes the canonical store, which retires stale
  // source leases before reading a new scalar projection. No document command
  // is needed or permitted by this publication-only harness.
  const fill = createInspectorFillStore({ report: error => { throw error; } });
  const fillProjection = createInspectorFillPresentation({
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    paintDisplayColor: paint => paint.color, paintPreviewBackground: paint => paint.color,
    colorHexToken: color => color.replace('#', '').toUpperCase(),
    assetPreviewUrlForPaint: () => '', paintKindLabel: paint => paint.type,
    designVariableNameForPaint: () => '', designVariableInspectorLabel: value => value,
  });
  const fillCaptures = new Map();let fillSequence = 0;
  const fillCurrent = token => {
    const capture = fillCaptures.get(token);
    return !!capture && context.available && capture.record === canonicalRecord && capture.owner === owner
      && capture.pageRevision === context.pageRevision && capture.selectionKey === context.selectionKey;
  };
  fill.getState().connect({
    capture() {
      if (!context.available) return null;
      const token = `section:${++fillSequence}`;
      fillCaptures.set(token, { record: canonicalRecord, owner, pageRevision: context.pageRevision, selectionKey: context.selectionKey });
      return token;
    },
    isCurrent: fillCurrent,
    read(token, ui) {
      assert.equal(fillCurrent(token), true, 'Fill reads only its current native source lease');
      reads.fill++;
      return fillProjection.read({ active: true, node, editable: context.editable }, ui);
    },
    release(token) { fillCaptures.delete(token); },
    execute() { assert.fail('Presentation publication must never execute a Fill mutation'); },
    autocomplete() { assert.fail('Publication without a draft must not scan the variable catalog'); },
  });
  const text = { textContent: '' }, shell = { dataset: {} }, editor = { value: '' }, updates = [];
  const field = {
    dataset: {}, querySelector: selector => ({ '.design-input strong': text, '.design-input': shell, '.design-inline-editor': editor })[selector],
    querySelectorAll: () => [],
  };
  const env = {
    capturedVariablesManagerScope: null, capturedVariableEditorSession: null,
    window: { FigmigEditorUI: {
      publishInspectorFill() { publications.fill++;fill.getState().publish(); },
      publishPaintEditor() { publications.paint++; },
    } },
    state: { selectedId: 'shape', activeLocalObjectId: null, paintMutationPreview: null },
    inspectorPositionReady: true, inspectorLayoutReady: true, inspectorAppearanceReady: true, inspectorFillReady: true,
    inspectorPositionTransactions: { reconcile() { reconcile.position++; } },
    inspectorLayoutTransactions: { reconcile() { reconcile.layout++; } },
    inspectorAppearanceTransactions: { reconcile() { reconcile.appearance++; } },
    inspectorPositionUi: { publish() { reads.position++;position.publish(); } },
    inspectorLayoutUi: { publish() { layout.getState().publish(); } },
    inspectorAppearanceUi: appearanceAdapter,
    immediateInspectorNumericFields: evaluate(numericFields, {}),
    utils: { formatMetric: String, formatDegrees: value => `${value}°` }, roundMetric: value => Math.round(value * 1000) / 1000,
    designInspectorDisplayRectForPosition: value => ({ x: value.x, y: value.y }),
    designInspectorRotationValue: value => -value.rotation,
    document: { activeElement: null }, CSS: { escape: String },
    el: { inspectorBody: { querySelectorAll(selector) { updates.push(selector);return selector === '.design-field[data-design-property="primaryAxisSpacing"]' ? [field] : []; } } },
    localObjectForId: id => canonicalRecord.id === id && owner === 'local' ? canonicalRecord : null,
    nodeById: { get: id => canonicalRecord.id === id && owner === 'document' ? canonicalRecord : null },
    documentContentRevision: 1, performanceAuditBeaconEnabled: false, immediatePresentationMutationAudit: null,
    reconcileRealtimePreviewPublication() {},
    activeTextEditorOwnsPresentationRecord: () => false,
    renderInspectorForDiscreteLiveMutation() { throw new Error('Ordinary scalar packet must not rebuild the full Inspector'); },
    renderInspector() { throw new Error('Ordinary scalar packet must not rebuild the full Inspector'); },
  };
  installInspectorStrokeHarness(env);
  installCanvasPrototypeFlowsHarness(env);
  for (const name of ['publishInspectorPosition', 'publishInspectorLayout', 'publishInspectorAppearance', 'publishInspectorFill', 'publishInspectorSections',
    'applyInspectorGeometryPreviewValues', 'updateInspectorGeometryPreviewForNode', 'updateDesignPropertyFieldPreview',
    'publishImmediateLocalObjectPresentation', 'publishImmediateDocumentPresentation', 'syncDocumentCornerRadiusInspectorDom']) env[name] = native(name, env);
  assert.ok(inspectorCallback && numericFields, 'Actual immediate Inspector subscription and field allowlist exist');
  const errors = [];
  let derived = {};
  const immediate = createImmediateLocalPresentation({ derive: () => derived, onListenerError: error => errors.push(error) });
  env.immediateLocalPresentation = immediate;
  immediate.subscribe('inspector', evaluate(inspectorCallback, env));
  const reset = () => {
    for (const key of Object.keys(reads)) reads[key] = 0;
    for (const key of Object.keys(reconcile)) reconcile[key] = 0;
    publications.fill = publications.paint = 0;updates.length = 0;position.calls.length = 0;
  };
  reset();
  return {
    env, reads, reconcile, publications, updates, text, shell, editor, position, layout, appearance, fill, context, reset,
    publish(changedFields, override = {}) {
      const previousRecord = canonicalRecord;
      const record = { ...canonicalRecord, ...override.record };
      canonicalRecord = record;
      owner = override.owner || owner;
      env.state.selectedId = owner === 'document' ? record.id : null;
      env.state.activeLocalObjectId = owner === 'local' ? record.id : null;
      derived = override.derived || {};
      node = derived.inspectorNode || record;
      position.setSnapshot(positionProjection.read({ node, selection: selection() }));
      const options = { source: override.source || 'inspector-continuous', kind: 'geometry', phase: override.phase || 'update', changedFields };
      const result = owner === 'local'
        ? env.publishImmediateLocalObjectPresentation(record.id, previousRecord, options)
        : env.publishImmediateDocumentPresentation({ ...options, previousRecord, record });
      assert.deepEqual(errors, []);assert.equal(result.atomic, true);
      return result;
    },
    dispose() { fill.getState().disconnect();layout.getState().disconnect();appearanceAdapter.dispose();position.dispose(); },
  };
}

for (const changedFields of [['width'], ['width', 'height']]) test(`${changedFields.join('+')} packet publishes Position, Layout, Appearance and Fill exactly once through their actual stores`, () => {
  const h = harness();
  try {
    h.publish(changedFields);
    assert.deepEqual(h.reconcile, { position: 1, layout: 1, appearance: 1 });
    assert.deepEqual(h.reads, { position: 1, layout: 1, appearance: 1, fill: 1 });
    assert.deepEqual(h.publications, { fill: 1, paint: 1 });
    assert.equal(h.fill.getState().snapshot.kind, 'empty');
    assert.equal(h.position.state().snapshot.fields.find(field => field.property === 'x').value, 10);
    assert.equal(h.layout.getState().snapshot.fields.find(field => field.id === 'width').value, 120);
    assert.equal(h.layout.getState().snapshot.fields.find(field => field.id === 'height').value, 80);
    assert.deepEqual(h.updates, [], 'React-owned width/height never query retired native fields');
  } finally { h.dispose(); }
});

test('derived mixed corners publish the authoritative Appearance value once alongside Position and Layout', () => {
  const h = harness();
  try {
    h.publish(['width'], { record: { cornerRadius: 2 }, derived: {
      inspectorNode: { id: 'mixed-selection', type: 'RECTANGLE', x: 8, y: 9, width: 150, height: 90, cornerRadius: 6.25, primaryAxisSpacing: 7 },
      changedFields: ['width', 'height', 'cornerRadius', 'primaryAxisSpacing'], multiSelection: true,
    } });
    assert.deepEqual(h.reconcile, { position: 1, layout: 1, appearance: 1 });
    assert.deepEqual(h.reads, { position: 1, layout: 1, appearance: 1, fill: 1 });
    assert.deepEqual(h.publications, { fill: 1, paint: 1 });
    assert.equal(h.editor.value, '7');assert.equal(h.text.textContent, '7');
    assert.equal(h.shell.dataset.designCurrentValue, '7', 'Only the retained native spacing field owns this imperative editor');
    assert.deepEqual(h.updates, ['.design-field[data-design-property="cornerRadius"]', '.design-field[data-design-property="primaryAxisSpacing"]']);
    assert.equal(h.appearance.getState().snapshot.fields.find(field => field.target === 'cornerRadius').value, 6.25, 'Mixed derived corner value reaches the real typed Appearance owner');
    assert.equal(h.layout.getState().snapshot.fields.find(field => field.id === 'width').value, 150);
  } finally { h.dispose(); }
});

test('unavailable and uninitialized sections retain cheap lifecycle checks without metadata reads', () => {
  const h = harness();
  try {
    h.context.available = false;
    h.publish(['width', 'height']);
    assert.deepEqual(h.reconcile, { position: 1, layout: 1, appearance: 1 });
    assert.equal(h.position.calls.filter(call => call[0] === 'read').length, 0);
    assert.equal(h.reads.layout, 0);
    assert.equal(h.position.state().snapshot, null);assert.equal(h.layout.getState().snapshot, null);
    assert.equal(h.reads.appearance, 0);assert.equal(h.appearance.getState().snapshot, null);
    assert.equal(h.reads.fill, 0);assert.equal(h.fill.getState().snapshot, null);
    assert.equal(h.fill.getState().sectionToken, null, 'Unavailable Fill releases its old source lease');
    assert.deepEqual(h.publications, { fill: 1, paint: 1 }, 'Unavailable stores still receive one cheap lifecycle publication');
    h.reset();h.env.inspectorPositionReady = false;h.env.inspectorLayoutReady = false;h.env.inspectorAppearanceReady = false;h.env.inspectorFillReady = false;
    h.publish(['width', 'height'], { record: { width: 140 } });
    assert.deepEqual(h.reconcile, { position: 0, layout: 0, appearance: 0 });
    assert.deepEqual(h.reads, { position: 0, layout: 0, appearance: 0, fill: 0 });
    assert.deepEqual(h.publications, { fill: 0, paint: 1 }, 'An uninitialized Fill owner never receives bridge work');
  } finally { h.dispose(); }
});

test('direct external field and geometry ingress still publish the owning section and preserve stale-target rejection', () => {
  const h = harness();
  try {
    h.env.updateDesignPropertyFieldPreview('width', 140);
    assert.deepEqual(h.publications, { fill: 0, paint: 0 }, 'An isolated Layout field update does not publish Fill');
    assert.deepEqual(h.reconcile, { position: 0, layout: 1, appearance: 0 });
    h.env.updateDesignPropertyFieldPreview('x', 25);
    assert.deepEqual(h.reconcile, { position: 1, layout: 1, appearance: 0 });
    h.env.updateDesignPropertyFieldPreview('primaryAxisSpacing', 0.4);
    assert.equal(h.editor.value, '0.4');assert.deepEqual(h.reconcile, { position: 1, layout: 1, appearance: 0 });
    h.env.updateInspectorGeometryPreviewForNode({ id: 'shape', x: 10, y: 20, width: 140, height: 90 });
    assert.deepEqual(h.publications, { fill: 1, paint: 1 });
    assert.deepEqual(h.reconcile, { position: 2, layout: 2, appearance: 1 });
    h.env.updateInspectorGeometryPreviewForNode({ id: 'retired-shape', x: 1, y: 2, width: 3, height: 4 });
    assert.deepEqual(h.publications, { fill: 1, paint: 1 }, 'A stale document target cannot republish Fill or the picker');
    assert.deepEqual(h.reconcile, { position: 2, layout: 2, appearance: 1 });
  } finally { h.dispose(); }
});

test('canvas corner ingresses use the current local packet and reject stale document/local geometry targets', () => {
  const h = harness();
  try {
    assert.equal(h.env.syncDocumentCornerRadiusInspectorDom({ id: 'shape' }), true);
    assert.deepEqual(h.reconcile, { position: 0, layout: 0, appearance: 1 });
    assert.equal(h.env.syncDocumentCornerRadiusInspectorDom({ id: 'old-shape' }), false);
    h.publish(['cornerRadius'], { owner: 'local', record: { id: 'local-shape', cornerRadius: 9 } });
    assert.deepEqual(h.reconcile, { position: 1, layout: 1, appearance: 2 });
    assert.equal(h.appearance.getState().snapshot.fields.find(field => field.target === 'cornerRadius').value, 9);
    h.reset();
    h.env.updateInspectorGeometryPreviewForNode({ id: 'local-shape', x: 10, y: 20, width: 120, height: 80 }, { owner: 'local' });
    assert.deepEqual(h.reconcile, { position: 1, layout: 1, appearance: 1 });
    h.env.updateInspectorGeometryPreviewForNode({ id: 'old-local', cornerRadius: 100 }, { owner: 'local' });
    assert.equal(h.env.publishImmediateLocalObjectPresentation('old-local', null), null, 'Removed local records cannot publish a replacement target');
    assert.deepEqual(h.publications, { fill: 1, paint: 1 }, 'A stale local target cannot republish Fill or the picker');
    assert.deepEqual(h.reconcile, { position: 1, layout: 1, appearance: 1 });
    assert.equal(h.appearance.getState().snapshot.fields.find(field => field.target === 'cornerRadius').value, 9);
    assert.deepEqual(h.updates, []);
  } finally { h.dispose(); }
});

for (const owner of ['document', 'local']) test(`${owner} paint publication replaces the Fill scalar view once and fences callbacks from its previous source`, () => {
  const h = harness();
  try {
    const previousToken = h.fill.getState().sectionToken;
    h.publish(['fills'], { owner, record: { fills: [{ type: 'SOLID', color: '#123456', opacity: 0.4567, visible: true }] } });
    assert.deepEqual(h.publications, { fill: 1, paint: 1 });
    assert.equal(h.reads.fill, 1);
    const next = h.fill.getState();
    assert.notEqual(next.sectionToken, previousToken, 'External whole-record publication gets a new scoped Fill lease');
    assert.equal(next.snapshot.rows[0].hex.value, '123456');
    assert.equal(next.snapshot.rows[0].opacity.value, 0.4567, 'Native precision survives scalar publication');
    assert.equal(next.snapshot.rows[0].opacity.label, '46');
    assert.equal(next.command(previousToken, { kind: 'add', collection: 'fills', mode: 'append' }), false,
      'A callback rendered for the old source cannot reach any native command');
    assert.equal(h.fill.getState().snapshot, next.snapshot);
    assert.deepEqual(h.publications, { fill: 1, paint: 1 });
  } finally { h.dispose(); }
});

for (const source of ['canvas-document-resize', 'canvas-native-resize', 'canvas-rotate']) {
  test(source + ' updates live geometry once and restores full inspector publication on commit', () => {
    const h = harness();
    try {
      const session = { active: true, nodeId: 'shape' };
      h.env.state[source === 'canvas-rotate' ? 'nodeRotate' : 'nodeResize'] = session;
      h.publish(['x', 'width', 'height'], { source, record: { x: 45, width: 186, height: 97 } });
      assert.deepEqual(h.reads, { position: 1, layout: 1, appearance: 0, fill: 0 });
      assert.equal(h.position.state().snapshot.fields.find(field => field.property === 'x').value, 45);
      assert.equal(h.layout.getState().snapshot.fields.find(field => field.id === 'width').value, 186);
      h.reset();
      h.publish(['cornerRadius'], { source, record: { cornerRadius: 4 } });
      assert.equal(h.reads.appearance, 1);
      h.reset();
      h.publish(['width'], { source, phase: 'commit', record: { width: 190 } });
      assert.deepEqual(h.reads, { position: 1, layout: 1, appearance: 1, fill: 1 });
    } finally { h.dispose(); }
  });
}
