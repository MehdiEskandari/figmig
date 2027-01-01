import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseAst } from 'rolldown/parseAst';
import { createPositionTestPresentation, createPositionTestHarness } from '../inspector/inspector-position-react-test-support.mjs';
import { createInspectorPositionTransaction } from './inspector-position-transaction.js';
import { createInspectorPositionScalarWriter } from './inspector-position-native-commands.js';
import { rotateAffineRecord } from './multi-selection-transform-utils.js';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

const iosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

function rotationFixture() {
  const decoded = iosManifest.nodes.find((node) => node?.id === '1340:17029');
  assert.ok(decoded, 'missing rotated iOS instance fixture');
  assert.deepEqual(
    [
      decoded.name,
      decoded.type,
      decoded.pageId,
      decoded.x,
      decoded.y,
      decoded.width,
      decoded.height,
      decoded.localWidth,
      decoded.localHeight,
      decoded.rotation,
      decoded.locked,
    ],
    ['MessageBubble', 'INSTANCE', '1002:6668', -789.78, 823.58, 270.87, 94.86, 267, 81, 3, false],
  );
  const documentRecord = Object.freeze(structuredClone(decoded));
  const localRecord = Object.freeze({
    ...structuredClone(decoded),
    id: `local-rotation:${decoded.id}`,
    kind: 'rectangle',
    label: `${decoded.name} local mirror`,
    rotation: -12,
  });
  return { documentRecord, localRecord };
}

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
  assert.ok(functions.has(name), `Missing native owner ${name}`);
  return Function('env', `with(env){return (${functions.get(name)});}`)(env);
}
const clone = value => structuredClone(value);

function selectionFor(records, locked = false) {
  const entries = [...records].map(([owner, record]) => ({
    key: `${owner}:${record.id}`, owner, sourceId: record.id, inspectorNode: record, record,
    pageId: record.pageId, movable: !locked, locked,
  }));
  return { entries, rootEntries: entries, primary: entries[0], isMulti: true };
}

test('real Position projector/store/SSR preserve decoded mixed Rotation and eligible scrub controls', () => {
  const fixture = rotationFixture(), records = new Map([['document', fixture.documentRecord], ['local', fixture.localRecord]]);
  const projector = createPositionTestPresentation();
  for (const locked of [false, true]) {
    const snapshot = projector.read({ selection: selectionFor(records, locked) });
    const field = snapshot.fields.find(field => field.property === 'rotation');
    assert.equal(field.value, null);
    assert.equal(field.display, 'Mixed');
    assert.equal(field.editable, !locked);
    assert.equal(field.scrubbable, !locked);
    const h = createPositionTestHarness(snapshot);
    try {
      const markup = h.render();
      const input = markup.match(/<input[^>]*data-inspector-position-field="rotation"[^>]*>/)?.[0];
      assert.ok(input);
      assert.match(input, /aria-valuetext="Mixed"/);
      assert.match(input, /value="Mixed"/);
      assert.equal(input.includes('disabled=""'), locked);
      assert.equal(markup.includes('is-scrubbable'), !locked, 'Only eligible mixed Rotation exposes the scrub carrier');
      assert.equal(h.state().beginEdit('rotation'), !locked);
      if (!locked) assert.equal(h.state().edit.draft, 'Mixed');
    } finally { h.dispose(); }
  }
});

function nativeRotationHarness() {
  const fixture = rotationFixture();
  const records = new Map([['document', fixture.documentRecord], ['local', fixture.localRecord]]);
  const initial = clone([...records]), pageId = fixture.documentRecord.pageId;
  const context = { scopeKey: 'decoded:actor', pageId, selectionKey: 'mixed', available: true, editable: true };
  const state = { pageId, inspectorMutationPreview: null, inspectorMultiSelectionMutationPreview: null };
  const localHistory = { undo: [], redo: [] }, captures = [], persisted = [], snapshots = new Map(), deliveries = [];
  const presenter = createImmediateLocalPresentation();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) presenter.subscribe(surface, snapshot => {
    const sameRevision = snapshots.get(snapshot.revision);
    if (sameRevision) assert.equal(snapshot, sameRevision, `${surface} must consume the identical mixed snapshot`);
    else snapshots.set(snapshot.revision, snapshot);
    deliveries.push([surface, snapshot.revision, snapshot.phase]);
    return true;
  });
  const selection = () => selectionFor(records);
  const nodeById = new Map([[fixture.documentRecord.id, fixture.documentRecord]]);
  const publish = (changes, options) => {
    const primary = changes.find(change => change.owner === 'document');
    return presenter.publish({ owner: 'document', targetId: primary.id, previousRecord: primary.previousRecord, record: primary.record,
      relatedTargetIds: changes.map(change => change.id), relatedChanges: changes.map(change => ({ ...change, targetId: change.id })),
      source: options.source, kind: options.kind, interactionId: options.interactionId, phase: options.phase }).atomic;
  };
  // These are explicit native record/history/persistence ports. The migrated
  // capture, scalar, affine geometry, transaction and terminal execute below;
  // this fixture does not substitute synthetic DOM events for command dispatch.
  const env = {
    state, localHistory, nodeById, inspectorPositionWriting: 0, inspectorPositionRollbackDepth: 0, inspectorPositionInteractionId: null,
    readInspectorPositionSelection: () => ({ selection: selection(), node: records.get('document'), relative: true }),
    readInspectorPositionPresentation: () => ({ fields: [{ property: 'rotation', value: null, editable: context.editable }], vector: null }),
    currentPage: () => ({ id: pageId }), currentPageMixedHierarchy: () => ({ entry: key => {
      const entry = selection().entries.find(entry => entry.key === key); return entry && { owner: entry.owner, id: entry.sourceId };
    }, childKeys: () => [] }),
    localObjectForId: id => records.get('local').id === id ? records.get('local') : null,
    readInspectorPositionTarget: owner => ({ record: records.get(owner), version: 0 }),
    cloneNodeRecord: clone, cloneLocalObject: clone, cloneHistoryValue: clone,
    roundMetric: value => Math.round(Number(value) * 100) / 100, isFigmaNativeLineNode: () => false,
    CONST: { DOCUMENT_RESIZE_MIN_SIZE: 0.01 }, rotateAffineRecord, normalizedNativeToolGeometryNode: value => value,
    pushLocalHistorySnapshot: () => { localHistory.undo.push(clone([...records])); localHistory.redo = []; },
    persistLocalScene: () => persisted.push(JSON.stringify([...records])),
    endInspectorMutationPreview: () => { state.inspectorMutationPreview = null; },
    scheduleInspectorMutationPreviewRelease() {}, scheduleInspectorMutationRefresh() {},
    syncInspectorSelectionRecordsFast(documents, locals, options) {
      const changes = [...documents].map(([id, record]) => ({ owner: 'document', id, record, previousRecord: records.get('document') }))
        .concat([...locals].map(([id, record]) => ({ owner: 'local', id, record, previousRecord: records.get('local') })));
      if (!options.willWrite(changes)) return false;
      for (const change of changes) {
        records.set(change.owner, change.record);
        if (change.owner === 'document') nodeById.set(change.id, change.record);
      }
      assert.equal(options.acknowledge(changes), true, 'All mixed records must be acknowledged before any subscriber');
      assert.equal(options.isCurrent(), true);
      return publish(changes, options);
    },
  };
  for (const name of ['captureInspectorPosition', 'applyInspectorPositionValue', 'finishInspectorPosition', 'normalizeRotationDegrees', 'rotatedNodeRecord']) env[name] = native(name, env);
  env.inspectorPositionScalarWriter = createInspectorPositionScalarWriter({
    readSelection: env.readInspectorPositionSelection, positionValues: node => node, positionParent: () => null,
    roundMetric: env.roundMetric, normalizeRotation: env.normalizeRotationDegrees, isNativeLine: () => false,
    beginRotationSelectionPreview: () => {}, rotateRecord: env.rotatedNodeRecord, formatMetric: String, formatDegrees: String,
    commitSelection(mutator, target, options) {
      assert.equal(target, null);
      assert.equal(options.history, false);
      assert.equal(options.persist, false);
      return env.syncInspectorSelectionRecordsFast(
        new Map([[records.get('document').id, mutator(records.get('document'))]]),
        new Map([[records.get('local').id, mutator(records.get('local'))]]), options);
    },
  });
  const owner = createInspectorPositionTransaction({
    getContext: () => context, capture: env.captureInspectorPosition, readTarget: env.readInspectorPositionTarget,
    canEdit: () => context.editable,
    prepare(captured, options) {
      captures.push(captured);
      assert.deepEqual([...records], initial, 'Capture precedes both affine mutations');
      state.inspectorMutationPreview = { interactionId: options.interactionId };
      state.inspectorMultiSelectionMutationPreview = { interactionId: options.interactionId };
      env.inspectorPositionInteractionId = options.interactionId;
      return true;
    },
    apply: env.applyInspectorPositionValue, terminal: env.finishInspectorPosition,
    report: error => { throw error; },
  });
  const operation = { ...context, isCurrent: () => true };
  return { owner, operation, records, initial, captures, localHistory, persisted, snapshots, deliveries };
}

test('actual native capture/scalar/terminal rotate decoded document and local owners with one history boundary and exact cancel', () => {
  const h = nativeRotationHarness(), token = h.owner.begin('rotation', 'scrub', h.operation);
  assert.ok(token);
  assert.equal(h.owner.preview(token, 24, h.operation), true);
  assert.equal(h.owner.preview(token, 36, h.operation), true);
  assert.equal(h.captures.length, 1);
  assert.deepEqual(h.captures[0].targets.map(target => target.owner), ['document', 'local']);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual([...h.records.values()].map(record => record.rotation), [324, 324]);
  assert.equal(h.owner.finish(token, 'cancel', h.operation), true);
  assert.deepEqual([...h.records], h.initial);
  assert.equal(h.localHistory.undo.length, 0);
  assert.deepEqual(JSON.parse(h.persisted.at(-1)), h.initial);
});

test('native mixed terminal delivers identical records to five surfaces and persists the final affine records', () => {
  const h = nativeRotationHarness(), token = h.owner.begin('rotation', 'input', h.operation);
  assert.equal(h.owner.preview(token, 24, h.operation), true);
  assert.equal(h.owner.preview(token, 36, h.operation), true);
  const finalRecords = clone([...h.records]);
  assert.equal(h.owner.finish(token, 'commit', h.operation), true);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0], h.initial);
  assert.deepEqual(JSON.parse(h.persisted.at(-1)), finalRecords);
  assert.equal(h.snapshots.size, 3);
  for (const [revision, snapshot] of h.snapshots) {
    assert.deepEqual(h.deliveries.filter(delivery => delivery[1] === revision).map(delivery => delivery[0]), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
    assert.deepEqual(snapshot.recordChanges.map(change => change.owner), ['document', 'local']);
  }
  assert.equal([...h.snapshots.values()].at(-1).phase, 'commit');
  assert.deepEqual([...h.snapshots.values()].at(-1).recordChanges.map(change => change.record), finalRecords.map(([, record]) => record));
});
