/** Installed metadata-less Prototype mutation owner, cohort resolver and native
 * setters. Effective ancestor locks, interaction resolution/cardinality and
 * record equality use their actual shared modules. Record installation/history,
 * persistence and UI sinks are explicitly observed fixture ports: they contain
 * no permission or lock guard, so a rejected attempt must come from the actual
 * native owner before those ports or its supplied mutator are called.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { partitionPrototypeInstanceInteractions, resolvePrototypeInstanceInteractions } from './prototype-playback-utils.js';
import { prototypeTriggerCanAssign } from './prototype-trigger-cardinality.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const declarations = ['mutatePrototypeInteractions', 'prototypeInteractionMutationTargets',
  'prototypeInteractionById', 'prototypeResolvedInteractions', 'prototypeOwnedInteractionsForAuthoring',
  'setPrototypeInteractionTrigger', 'setPrototypeInteractionAfterDelay', 'prototypeAfterDelaySeconds'];
const clone = value => structuredClone(value);

function interaction(id) {
  return { id, event: { interactionType: 'AFTER_TIMEOUT', transitionTimeout: 0.2, privateEvent: { retain: id } },
    actions: [{ navigationType: 'URL', url: `https://example.invalid/${id}`, privateAction: { retain: true } }],
    privateInteraction: { retain: id, values: [1, null, { nested: true }] } };
}

function harness() {
  const page = { id: 'page-a', type: 'PAGE', name: 'Page A', privatePage: { retain: 'page' } };
  const parent = { id: 'parent', type: 'FRAME', pageId: page.id, parentId: page.id, name: 'Parent',
    privateNode: { retain: 'parent' } };
  const makeNode = (id, interactionId) => ({ id, type: 'FRAME', pageId: page.id, parentId: parent.id,
    name: id, width: 200, height: 100, fills: [{ type: 'SOLID', color: { r: 0.1, g: 0.2, b: 0.3, a: 0.7 } }],
    privateNode: { retain: id, deep: ['unknown', { decoded: true }] }, prototypeInteractions: [interaction(interactionId)] });
  const first = makeNode('first', 'interaction-first'), peer = makeNode('peer', 'interaction-peer');
  const other = { id: 'unrelated', type: 'TEXT', pageId: page.id, parentId: page.id,
    name: 'Unrelated', characters: 'Preserve complete unrelated records', privateNode: { retain: 'other' } };
  const records = new Map([page, parent, first, peer, other].map(record => [record.id, record]));
  const localHistory = { applying: false, suppressRecordDepth: 0,
    undo: [{ label: 'preexisting undo', completeRecords: clone([...records]) }],
    redo: [{ label: 'preexisting redo', completeRecords: clone([...records]) }] };
  const events = [], effects = { mutator: 0 }, faults = { readonly: false };
  const env = {
    nodeById: records, initialNodeById: new Map([...records].map(([id, record]) => [id, clone(record)])),
    currentPage: () => records.get(page.id), localHistory,
    state: { prototypeInteractionEditor: { nodeId: first.id, interactionId: 'interaction-first', actionIndex: 0 } },
    viewerSessionAllowsMutation: () => !faults.readonly,
    cloneLocalObject: clone, documentRecordsEquivalent, resolvePrototypeInstanceInteractions,
    partitionPrototypeInstanceInteractions, prototypeTriggerCanAssign,
    // Supported test inputs are a catalog port; catalog completeness is not
    // asserted here. Cardinality decisions still use the actual shared helper.
    PROTOTYPE_TRIGGER_OPTIONS: [['ON_CLICK', 'Click'], ['ON_HOVER', 'While hovering'], ['AFTER_TIMEOUT', 'After delay']],
    prototypeVideoPaint: () => null,
    utils: { clamp: (value, min, max) => Math.max(min, Math.min(value, max)) },
    prepareInspectorSessionMutation: () => { events.push({ kind: 'prepare' });return true; },
    updateNodeById(id, mutator, options) {
      events.push({ kind: 'update', id, options: clone(options) });
      const previous = records.get(id), next = mutator(previous);
      if (options.history !== false) {
        events.push({ kind: 'history', id });
        localHistory.undo.push({ label: options.historyLabel, completeRecords: clone([...records]) });
        localHistory.redo = [];
      }
      records.set(id, next);return next;
    },
    // Guarded install ports are deliberately unavailable: these tests exercise
    // the retained native flyout's ordinary, metadata-less command path.
    createLocalHistorySnapshot: () => { throw Error('Unexpected captured-history path'); },
    applyMixedAutoLayoutEntries: () => { throw Error('Unexpected guarded-install path'); },
    nodeMutationNeedsComponentRefresh: () => { throw Error('Unexpected guarded-refresh path'); },
    commitInspectorCapturedHistory: () => { throw Error('Unexpected guarded-history path'); },
    refreshAfterNodeMutation: () => { throw Error('Unexpected guarded-refresh path'); },
    persistLocalScene: () => events.push({ kind: 'persist', completeRecords: clone([...records]),
      undo: clone(localHistory.undo), redo: clone(localHistory.redo) }),
    renderInspector: () => events.push({ kind: 'inspector' }),
    renderDesignFlyouts: () => events.push({ kind: 'flyouts' }),
  };
  Object.assign(env, createVisibilityLockUtils({ getNodeById: id => records.get(id) || null,
    getPages: () => [page] }));
  for (const name of declarations) {
    env[name] = Function('env', `with (env) { ${viewerFunctionSource(source, name)};return ${name}; }`)(env);
  }
  const installedMutation = env.mutatePrototypeInteractions;
  env.mutatePrototypeInteractions = (...args) => {
    const [id, label, mutator, options] = args;
    return installedMutation(id, label, items => { effects.mutator += 1;return mutator(items); }, options);
  };
  function matching() {
    env.state.prototypeInteractionEditor.matchingTargets = [
      { nodeId: first.id, interactionId: 'interaction-first' },
      { nodeId: peer.id, interactionId: 'interaction-peer' },
    ];
  }
  return { env, page, parent, first, peer, records, localHistory, events, effects, faults, matching };
}

function capture(h) {
  return { recordMap: h.records, records: [...h.records], completeRecords: clone([...h.records]),
    history: h.localHistory, undo: h.localHistory.undo, redo: h.localHistory.redo,
    undoEntries: [...h.localHistory.undo], redoEntries: [...h.localHistory.redo],
    completeUndo: clone(h.localHistory.undo), completeRedo: clone(h.localHistory.redo),
    editor: h.env.state.prototypeInteractionEditor, completeEditor: clone(h.env.state.prototypeInteractionEditor) };
}

function unchanged(h, before) {
  assert.equal(h.records, before.recordMap);
  assert.deepEqual([...h.records.keys()], before.records.map(([id]) => id));
  for (const [id, record] of before.records) assert.equal(h.records.get(id), record, `Exact record reference ${id}`);
  assert.deepEqual([...h.records], before.completeRecords, 'Every complete record remains equal');
  assert.equal(h.localHistory, before.history);
  assert.equal(h.localHistory.undo, before.undo);assert.equal(h.localHistory.redo, before.redo);
  for (const [index, entry] of before.undoEntries.entries()) assert.equal(h.localHistory.undo[index], entry);
  for (const [index, entry] of before.redoEntries.entries()) assert.equal(h.localHistory.redo[index], entry);
  assert.deepEqual(h.localHistory.undo, before.completeUndo);assert.deepEqual(h.localHistory.redo, before.completeRedo);
  assert.equal(h.env.state.prototypeInteractionEditor, before.editor);
  assert.deepEqual(h.env.state.prototypeInteractionEditor, before.completeEditor);
  assert.equal(h.effects.mutator, 0, 'Preflight rejects before the supplied native mutator');
  assert.deepEqual(h.events, [], 'No record install, history, persistence or UI publication');
}

const commands = [
  { name: 'ordinary owner', invoke(h) {
    return h.env.mutatePrototypeInteractions(h.first.id, 'permission owner edit', items => items.map(item =>
      item.id === 'interaction-first' ? { ...item, event: { ...item.event, transitionTimeout: 0.9 } } : item),
    { interactionId: 'interaction-first' });
  }, edit(record) { record.prototypeInteractions[0].event.transitionTimeout = 0.9; } },
  { name: 'installed Trigger setter', invoke(h) {
    return h.env.setPrototypeInteractionTrigger(h.first.id, 'interaction-first', 'ON_HOVER');
  }, edit(record) { record.prototypeInteractions[0].event = { interactionType: 'ON_HOVER' }; } },
  { name: 'installed Delay setter', invoke(h) {
    return h.env.setPrototypeInteractionAfterDelay(h.first.id, 'interaction-first', '900ms');
  }, edit(record) { record.prototypeInteractions[0].event.transitionTimeout = 0.9; } },
];

const denied = [
  { name: 'directly locked primary', prepare(h) { h.first.locked = true; } },
  { name: 'ancestor-locked primary', prepare(h) { h.parent.locked = true;assert.equal(h.first.locked, undefined); } },
  { name: 'matching cohort with directly locked later peer', prepare(h) { h.matching();h.peer.locked = true; } },
  { name: 'matching cohort with ancestor-locked later peer', prepare(h) {
    h.matching();const peerParent = { id: 'peer-parent', type: 'FRAME', pageId: h.page.id,
      parentId: h.page.id, locked: true, privateNode: { retain: 'peer-parent' } };
    h.records.set(peerParent.id, peerParent);h.peer.parentId = peerParent.id;
    assert.equal(h.env.nodeEffectivelyLocked(h.first), false);assert.equal(h.env.nodeEffectivelyLocked(h.peer), true);
  } },
  { name: 'primary on a foreign page', prepare(h) { h.first.pageId = 'page-foreign'; } },
  { name: 'matching cohort with later peer on a foreign page', prepare(h) { h.matching();h.peer.pageId = 'page-foreign'; } },
  { name: 'missing primary record', prepare(h) { h.records.delete(h.first.id); } },
  { name: 'viewer role', prepare(h) { h.faults.readonly = true; } },
  { name: 'active native history restore', prepare(h) { h.localHistory.applying = true; } },
];

for (const command of commands) {
  for (const scenario of denied) test(`${command.name} rejects ${scenario.name} before metadata-less native effects`, () => {
    const h = harness();scenario.prepare(h);const before = capture(h);
    assert.equal(command.invoke(h), false);unchanged(h, before);
  });

  for (const cohort of [false, true]) test(`${command.name} installs editable ${cohort ? 'matching cohort' : 'single target'} and records one native history step`, () => {
    const h = harness();if (cohort) h.matching();const before = capture(h);
    const expected = clone(before.completeRecords);
    const targetIds = cohort ? [h.first.id, h.peer.id] : [h.first.id];
    for (const [id, record] of expected) if (targetIds.includes(id)) command.edit(record);
    assert.equal(command.invoke(h), true);
    assert.equal(h.effects.mutator, targetIds.length, 'Native mutator executes once per authorized target');
    assert.deepEqual(h.events.filter(event => event.kind === 'update').map(event => event.id), targetIds);
    assert.equal(h.events.filter(event => event.kind === 'history').length, 1, 'One history step for the complete cohort');
    assert.deepEqual([...h.records], expected, 'Full installed records, including translated peer IDs and unknown metadata');
    for (const [id, record] of before.records) {
      if (targetIds.includes(id)) assert.notEqual(h.records.get(id), record);
      else assert.equal(h.records.get(id), record, `Untouched record ${id} preserves identity`);
    }
    assert.equal(h.localHistory.undo, before.undo);assert.equal(h.localHistory.undo.length, before.undoEntries.length + 1);
    for (const [index, entry] of before.undoEntries.entries()) assert.equal(h.localHistory.undo[index], entry);
    assert.deepEqual(h.localHistory.undo.at(-1).completeRecords, before.completeRecords, 'History retains the full before state');
    assert.deepEqual(h.localHistory.redo, []);
    const published = h.events.filter(event => event.kind === 'persist');assert.equal(published.length, 1);
    assert.deepEqual(published[0].completeRecords, expected);
    assert.deepEqual(published[0].undo, h.localHistory.undo);assert.deepEqual(published[0].redo, h.localHistory.redo);
    assert.deepEqual(h.events.slice(-3).map(event => event.kind), ['persist', 'inspector', 'flyouts']);
    assert.equal(h.env.state.prototypeInteractionEditor, before.editor);
    assert.deepEqual(h.env.state.prototypeInteractionEditor, before.completeEditor);
  });
}
