import assert from 'node:assert/strict';
import test from 'node:test';
import { createInstalledAppearanceHarness, installedNative } from './inspector-appearance-native-test-support.mjs';
import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { createPaintEditorRecordInstaller } from './paint-editor-record-install.js';
import * as utils from '../core/utils.js';

function harness(options = {}) {
  const h = createInstalledAppearanceHarness({ mixed: true }), { env } = h;
  const originalIdentity = env.contextMenuIdentity;
  env.contextMenuIdentity = value => value && typeof value === 'object' ? originalIdentity(value) : 0;
  env.utils = utils;
  for (const name of ['clonePaint', 'rgbaParts', 'rgbaFromParts', 'effectTypeValue', 'effectDefaultColorForType',
    'normalizeEffectRecord', 'normalizeLayoutGuide', 'selectionColorStyleReplacementPaint',
    'localObjectFromInspectorDraft', 'preparePaintRecordPlan', 'nextPaintNodeRecordVersion']) env[name] = installedNative(name, env);
  // A recovered raw local record can lack fields that generic normalization
  // would materialize. A paint edit must retain that exact unrelated footprint.
  delete h.state.localObjects[0].opacity;delete h.state.localObjects[0].cornerRadius;
  const page = env.currentPage(), scope = { scopeKey: 'doc', documentId: 'doc', actorKey: 'actor', pageId: page.id,
    selectionKey: 'mixed', routeKey: 'design', generation: 0, permissionEpoch: 0, editorEpoch: 0,
    available: true, editable: true };
  const readers = createInspectorPaintTargets({ getState: () => h.state, selectedInspectorSelectionModel: env.selectedInspectorSelectionModel,
    readTarget: env.readInspectorPositionTarget, readPage: id => env.pageById.get(id), normalizedDrawToolName: () => 'pen',
    selectionColorEntry: () => null, selectionColorScopeForEntry: () => null, selectionColorScopeIsCurrent: () => false,
    readStyle: () => null, readVariable: () => null, readAuxiliaryVersion: () => null,
    dependencies: () => ({ sources: [] }), allowMissingSlot: () => false, pencilToolId: 'design-pencil' });
  const planRecords = createInspectorPaintRecordPlan({ ...env, ...readers,
    projectLocal: env.inspectorNodeForLocalObject, clamp: utils.clamp });
  const queued = [], errors = [];
  const install = createPaintEditorRecordInstaller({ ...readers,
    prepare: env.preparePaintRecordPlan, install: (...args) => env.installInspectorRecordPlan(...args),
    nextVersion: env.nextPaintNodeRecordVersion,
    ...(options.beforeInstall ? { beforeInstall: (...args) => options.beforeInstall(h, ...args) } : {}),
    installed: (plan, lifecycle) => queued.push({ plan, lifecycle }),
  });
  let pending, protocol, savedPlan;
  const capture = createInspectorPaintCapture({ ...readers, getContext: () => scope,
    cloneRecord: (_owner, record) => structuredClone(record), canUse: () => env.viewerSessionAllowsMutation(),
    report: error => errors.push(error),
    consume(snapshot, _intent, live) {
      protocol = live;
      savedPlan = planRecords(snapshot, paint => ({ valid: true, nextPaint: pending(paint) }), { isCurrent: live.isCurrent });
      return !!savedPlan && install(snapshot, savedPlan, live, { kind: 'preview', handle: 'native' });
    } });
  const token = capture.capture({ collection: 'fills', index: 0 });assert.ok(token);
  return { ...h, scope, queued, errors, capture, token,
    get protocol() { return protocol; }, get plan() { return savedPlan; },
    apply(mutate) { pending = mutate;return capture.consume(token, { kind: 'color' }); },
    publish() { return queued.splice(0).every(({ plan }) => env.publishInspectorRecordPlan(plan, { isCurrent: () => capture.isCurrent(token) })); },
  };
}

test('real captured mixed plan installs complete records before acknowledgment and postpones publication until consume accepts', () => {
  const h = harness(), local = structuredClone(h.state.localObjects[0]);
  assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), true);
  assert.deepEqual(h.errors, []);assert.equal(h.capture.isCurrent(h.token), true);
  assert.equal(h.documents.get('shape').fills[0].color, '#AABBCC');
  assert.deepEqual(h.state.localObjects[0], { ...local, fills: [{ ...local.fills[0], color: '#AABBCC' }] });
  assert.deepEqual(h.events.map(entry => entry[0]), ['install']);
  assert.equal(h.queued.length, 1);assert.deepEqual(h.queued[0].lifecycle, { kind: 'preview', handle: 'native' });
  assert.equal(h.publish(), true);assert.deepEqual(h.events.map(entry => entry[0]), ['install', 'mirror', 'context']);
  assert.equal(h.apply(paint => ({ ...paint, color: '#112233' })), true);
  assert.equal(h.capture.isCurrent(h.token), true);assert.deepEqual(h.errors, []);
});

test('no-op complete record plans neither publish, create history nor replace source identities', () => {
  const h = harness(), doc = h.documents.get('shape'), local = h.state.localObjects[0];
  assert.equal(h.apply(paint => paint), true);
  assert.equal(h.documents.get('shape'), doc);assert.equal(h.state.localObjects[0], local);
  assert.equal(h.queued.length, 0);assert.deepEqual(h.events, []);assert.deepEqual(h.localHistory.undo, []);
});

test('native pre-write history hook cannot let a reentrant replacement overwrite the foreign document', () => {
  const h = harness({ beforeInstall(h) {
    h.documents.set('shape', { ...h.documents.get('shape'), name: 'remote replacement' });return true;
  } }), local = h.state.localObjects[0];
  assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), false);
  assert.equal(h.documents.get('shape').name, 'remote replacement');assert.equal(h.documents.get('shape').fills[0].color, '#123456');
  assert.equal(h.state.localObjects[0], local);assert.equal(h.queued.length, 0);assert.deepEqual(h.events, []);
});

test('a partial native batch never queues publication and cannot be acknowledged', () => {
  const h = harness(), oldLocal = h.state.localObjects[0];
  h.env.syncNodeRecord = (id, record) => { h.documents.set(id, record);return false; };
  assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), false);
  assert.equal(h.documents.get('shape').fills[0].color, '#AABBCC');assert.equal(h.state.localObjects[0], oldLocal);
  assert.equal(h.queued.length, 0);assert.equal(h.capture.isCurrent(h.token), false);assert.deepEqual(h.events, []);
});

test('queued native publication is rejected after accepted records are superseded', () => {
  const h = harness();assert.equal(h.apply(paint => ({ ...paint, color: '#AABBCC' })), true);
  h.documents.set('shape', { ...h.documents.get('shape'), name: 'remote' });
  assert.equal(h.publish(), false);assert.deepEqual(h.events.map(entry => entry[0]), ['install']);
});

test('actual default Inspector callers retain immediate post-ack publication', () => {
  const h = harness(), doc = h.documents.get('shape');let acknowledged = false;
  const plan = h.env.prepareInspectorRecordPlan(new Map([['shape', { ...doc, opacity: .25 }]]), new Map(), {
    isCurrent: () => true, willWrite: () => true,
  });
  h.env.mirrorNodeMutationBatchToRealtime = () => { assert.equal(acknowledged, true);h.events.push(['mirror']); };
  assert.equal(h.env.installInspectorRecordPlan(plan, { isCurrent: () => true, acknowledge: () => { acknowledged = true;return true; } }), true);
  assert.deepEqual(h.events.map(entry => entry[0]), ['install', 'mirror', 'context']);
});
