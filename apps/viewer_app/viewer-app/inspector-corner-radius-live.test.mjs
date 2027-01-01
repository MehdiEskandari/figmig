import { installCanvasPrototypeFlowsHarness, installInspectorFillHarness } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseAst } from 'rolldown/parseAst';
import { createImmediateLocalPresentation } from '../state/immediate-local-presentation.js';
import { createAppearanceTestHarness } from '../inspector/inspector-appearance-react-test-support.mjs';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';
import { createInspectorRecordHistory } from './inspector-record-history.js';
import { decodedCornerRadiiValues } from './corner-smoothing-geometry.js';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const cornerKeys = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
const labels = { cornerRadius: 'Corner radius', topLeft: 'Top left corner radius', topRight: 'Top right corner radius', bottomRight: 'Bottom right corner radius', bottomLeft: 'Bottom left corner radius' };
const metric = value => String(Math.round(Number(value) * 100) / 100);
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
const evaluate = (body, env) => Function('env', `with(env){return (${body});}`)(env);
function implementation(name, env) {
  assert.ok(functions.has(name), `Installed ${name} exists`);
  return evaluate(functions.get(name), env);
}
function harness(extra = {}, owner = 'document') {
  const initial = { id: owner, type: 'RECTANGLE', cornerRadii: { topLeft: 20 }, ...extra };
  const h = createAppearanceTestHarness(initial, { expanded: true });
  const errors = [], queries = [];
  let canonical = initial, derived = {};
  const env = {
    window: {},
    capturedVariablesManagerScope: null, capturedVariableEditorSession: null,
    // The mounted Atomic fields have no legacy data-design-property selector.
    // Only their actual SSR inputs below are asserted as the input owner.
    el: { inspectorBody: { querySelectorAll: selector => { queries.push(selector);return []; } } },
    state: { selectedId: owner === 'document' ? owner : null, activeLocalObjectId: owner === 'local' ? owner : null,
      selectedLayerTreeIds: [], paintMutationPreview: null },
    current: initial, publications: 0,
    inspectorAppearanceReady: true,
    inspectorAppearanceTransactions: { reconcile() {} },
    inspectorAppearanceUi: { publish() { env.publications++;h.setNode(env.current); } },
    // Companion-section publication is covered with all three real stores in
    // inspector-section-publication.test.mjs; this fixture isolates radius UI.
    publishInspectorPosition() {}, publishInspectorLayout() {},
    immediateInspectorNumericFields: evaluate(numericFields, {}),
    utils: { formatMetric: metric, formatDegrees: value => `${value}°` },
    roundMetric: value => Number(metric(value)), CSS: { escape: String }, document: { activeElement: null },
    localObjectForId: id => owner === 'local' && canonical.id === id ? canonical : null,
    nodeById: { get: id => owner === 'document' && canonical.id === id ? canonical : null },
    documentContentRevision: 1, performanceAuditBeaconEnabled: false, immediatePresentationMutationAudit: null,
    reconcileRealtimePreviewPublication() {},
    activeTextEditorOwnsPresentationRecord: () => false,
    renderInspectorForDiscreteLiveMutation: () => assert.fail('Radius packet must not rebuild the Inspector'),
    renderInspector: () => assert.fail('Radius packet must not rebuild the Inspector'),
  };
  installInspectorFillHarness(env);
  installCanvasPrototypeFlowsHarness(env);
  for (const name of ['publishInspectorAppearance', 'publishInspectorSections', 'updateDesignPropertyFieldPreview',
    'publishImmediateLocalObjectPresentation', 'publishImmediateDocumentPresentation', 'syncDocumentCornerRadiusInspectorDom']) {
    env[name] = implementation(name, env);
  }
  const immediate = createImmediateLocalPresentation({ derive: () => derived, onListenerError: error => errors.push(error) });
  env.immediateLocalPresentation = immediate;
  immediate.subscribe('inspector', evaluate(inspectorCallback, env));
  function packet(record, previousRecord, options = {}) {
    const before = env.publications;
    const publication = owner === 'local'
      ? env.publishImmediateLocalObjectPresentation(record.id, previousRecord, options)
      : env.publishImmediateDocumentPresentation({ ...options, record, previousRecord });
    assert.deepEqual(errors, []);
    assert.equal(publication.atomic, true);
    assert.equal(env.publications, before + 1, 'One canonical packet publishes the mounted Appearance store exactly once');
    return publication;
  }
  return { ...h, env, queries,
    present(node, { phase = 'update', projected = null } = {}) {
      const previous = canonical;
      canonical = { id: owner, type: 'RECTANGLE', ...node };
      env.current = projected || canonical;
      derived = projected ? { inspectorNode: projected } : {};
      return packet(canonical, previous, { source: 'canvas-corner-radius', kind: 'appearance', phase,
        changedFields: ['cornerRadius', 'cornerRadii'] });
    },
    publishStale(record) {
      assert.equal(owner, 'document');
      derived = {};
      return packet(record, null, { source: 'canvas-corner-radius', kind: 'appearance', changedFields: ['cornerRadius'] });
    },
  };
}
function assertField(h, target, label, value) {
  const field = h.get().snapshot.fields.find(field => field.target === target);
  assert.ok(field, target);assert.equal(field.display, label);assert.equal(field.value, value);
  assert.equal(field.mixed, value === null);
  const markup = h.render();
  assert.match(markup, new RegExp(`<input[^>]*aria-label="${labels[target]}"[^>]*value="${h.get().edit?.target === target ? h.get().edit.draft : field.editorValue}"`));
}

test('document and local canvas radius publication preserve independent values through update, cancel and uniform restore', () => {
  for (const owner of ['document', 'local']) {
    const h = harness({}, owner);
    try {
      const steps = [
        { values: [20, 0, 0, 0], phase: 'start' },
        { values: [23.5, 3.5, 3.5, 3.5], phase: 'update' },
        { values: [20, 0, 0, 0], phase: 'cancel' },
      ];
      for (const { values, phase } of steps) {
        h.present({ cornerRadius: 99, cornerRadii: Object.fromEntries(cornerKeys.map((key, i) => [key, values[i]])) }, { phase });
        assertField(h, 'cornerRadius', 'Mixed', null);
        cornerKeys.forEach((key, i) => assertField(h, key, metric(values[i]), values[i]));
      }
      h.present({ cornerRadius: 7.25 }, { phase: 'undo' });
      for (const key of ['cornerRadius', ...cornerKeys]) assertField(h, key, '7.25', 7.25);
      const count = h.env.publications;
      if (owner === 'document') {
        assert.equal(h.env.syncDocumentCornerRadiusInspectorDom({ id: 'unselected', cornerRadius: 4 }), false);
      } else {
        assert.equal(h.env.publishImmediateLocalObjectPresentation('removed-local', null), null);
      }
      assert.equal(h.env.publications, count);
      assertField(h, 'cornerRadius', '7.25', 7.25);
    } finally { h.dispose(); }
  }
});

test('an active radius draft and IME composition survive native publication without a second input owner', () => {
  const h = harness();
  try {
    assert.equal(h.get().beginEdit('topLeft'), true);h.get().setDraft('12.');
    const draft = h.get().edit;
    h.present({ cornerRadii: { topLeft: 12 } });
    assert.equal(h.get().edit, draft);assert.equal(h.get().edit.draft, '12.');
    assertField(h, 'topLeft', '12', 12);assertField(h, 'cornerRadius', 'Mixed', null);
    assert.equal((h.render().match(/aria-label="Top left corner radius"/g) || []).length, 1);
    h.get().setDraft('12..', true);h.present({ cornerRadii: { topLeft: 12 } });
    assert.equal(h.get().edit.composing, true);assert.equal(h.get().edit.draft, '12..');
    assert.equal(h.calls.filter(call => call[0] === 'preview').length, 1);
    h.get().finishEdit(true);assert.equal(h.get().edit, null);
    assertField(h, 'topLeft', '12', 12);
  } finally { h.dispose(); }
});

test('canonical radius publication cannot replace Mixed with an average, scrub delta or retired record', () => {
  const h = harness();
  try {
    h.present({ cornerRadius: 5, cornerRadii: { topLeft: 20 } }, { phase: 'commit' });
    assertField(h, 'cornerRadius', 'Mixed', null);assertField(h, 'topLeft', '20', 20);
    h.present({ cornerRadius: 8 }, { phase: 'commit' });
    h.publishStale({ id: 'retired', type: 'RECTANGLE', cornerRadius: 3 });
    for (const key of ['cornerRadius', ...cornerKeys]) assertField(h, key, '8', 8);
    assert.doesNotMatch(h.render(), /data-design-property="(?:cornerRadius|topLeft|topRight|bottomRight|bottomLeft)"/);
  } finally { h.dispose(); }
});

test('aggregate Mixed/shared metadata remains authoritative in canonical packet presentation', () => {
  const h = harness();
  try {
    h.env.state.selectedLayerTreeIds = ['first', 'second'];
    const canonical = { cornerRadius: 5 };
    h.present(canonical, { projected: { id: 'mixed', type: 'RECTANGLE', cornerRadius: 5,
      __mixedSelectionValues: { cornerRadius: { kind: 'mixed' } } } });
    assertField(h, 'cornerRadius', 'Mixed', null);
    h.present(canonical, { projected: { id: 'mixed', type: 'RECTANGLE', cornerRadius: 5,
      __mixedSelectionValues: { cornerRadius: { kind: 'shared', value: 8 } } } });
    assertField(h, 'cornerRadius', '8', 8);
  } finally { h.dispose(); }
});

test('multi-selection corners keep independent Mixed values through typing and native undo/restore packets', () => {
  const h = harness();
  const present = (nodes, phase = 'update') => {
    const records = nodes.map((node, index) => ({ id: `shape-${index}`, type: 'RECTANGLE', ...node }));
    h.present(records[0], { phase, projected: buildMixedInspectorSelectionAggregate(records) });
  };
  try {
    h.env.state.selectedLayerTreeIds = ['first', 'second'];
    const baseline = [{ cornerRadius: 0 }, { cornerRadius: 20 }];present(baseline);
    for (const key of cornerKeys) assertField(h, key, 'Mixed', null);
    assert.equal(h.get().beginEdit('topLeft'), true);h.get().setDraft('7.');
    present([{ cornerRadii: { topLeft: 7 } }, { cornerRadii: { topLeft: 7, topRight: 20, bottomRight: 20, bottomLeft: 20 } }]);
    assert.equal(h.get().edit.draft, '7.');assertField(h, 'topLeft', '7', 7);
    for (const key of cornerKeys.slice(1)) assertField(h, key, 'Mixed', null);
    h.get().finishEdit(true);present(baseline, 'undo');
    for (const key of cornerKeys) assertField(h, key, 'Mixed', null);
    present([{ cornerRadius: 8 }, { cornerRadius: 8 }], 'redo');
    for (const key of ['cornerRadius', ...cornerKeys]) assertField(h, key, '8', 8);
  } finally { h.dispose(); }
});

test('bound corner publication preserves chips and prevents numeric edit ownership', () => {
  const binding = { field: 'CORNER_RADIUS', value: { type: 'ALIAS', aliasId: 'radius' } };
  const h = harness({ cornerRadius: 8, cornerRadii: undefined, variableBindings: [binding] });
  try {
    h.present(h.env.current);const field = h.get().snapshot.fields.find(field => field.target === 'cornerRadius');
    assert.equal(field.binding.id, 'radius');assert.equal(field.editable, false);
    assert.equal(h.get().beginEdit('cornerRadius'), false);
    assert.match(h.render(), /class="design-appearance-bound-variable-trigger"/);
    assert.doesNotMatch(h.render(), /<input[^>]*aria-label="Corner radius"/);
    assert.equal(h.calls.some(call => call[0] === 'begin'), false);
  } finally { h.dispose(); }
});

test('one native local gesture keeps one original history snapshot across repeated corner updates', () => {
  const history = { undo: [], redo: [] }, snapshots = [];
  let record = { id: 'local', type: 'RECTANGLE', cornerRadius: 0 };
  const owner = createInspectorRecordHistory({ history, clone: structuredClone,
    pushLocal(label) { const snapshot = { label, before: structuredClone(record) };snapshots.push(snapshot);history.undo.push(snapshot); },
    pushDocument: () => assert.fail('local-only radius must retain local history'),
    pushFull: () => assert.fail('local-only radius must not capture document history') });
  const commands = createInspectorAppearanceNativeCommands({ blendModes: [], readRadii: decodedCornerRadiiValues,
    withRoundedRectPath: node => node, roundMetric: value => Number(metric(value)) });
  const captured = { historyLabel: 'change corner radius' };owner.capture(captured);
  const metadata = { interactionId: 'radius-drag', kind: 'appearance', isCurrent: () => true };
  for (const radius of [1.5, 2, 2.5, 3]) {
    const next = commands.numeric('cornerRadius', { kind: 'value', value: radius }).mutate(record);
    assert.equal(owner.willWrite(captured, [{ owner: 'local', id: record.id, previousRecord: record, record: next }], metadata), true);
    record = next;
  }
  assert.equal(snapshots.length, 1);assert.equal(snapshots[0].before.cornerRadius, 0);
  assert.equal(record.cornerRadius, 3);
  const next = { historyLabel: 'change corner radius' };owner.capture(next);
  assert.equal(owner.willWrite(next, [{ owner: 'local', id: record.id, previousRecord: record, record: { ...record, cornerRadius: 4 } }], { ...metadata, interactionId: 'next-drag' }), true);
  assert.equal(snapshots.length, 2);assert.equal(snapshots[1].before.cornerRadius, 3);
  assert.equal(owner.willWrite(next, [{ owner: 'local', id: record.id, previousRecord: record, record: { ...record, cornerRadius: 5 } }], { ...metadata, isCurrent: () => false }), false);
  assert.equal(snapshots.length, 2, 'retired writes cannot create history');
});
