import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createPrototypeInteractionAuthority } from './prototype-interaction-authority.js';
import { planPrototypeInteractionMutation } from './prototype-interaction-mutation-plan.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const clone = value => structuredClone(value);
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const editor = () => ({ nodeId: 'source', interactionId: 'source-interaction', actionIndex: 0,
  matchingTargets: [{ nodeId: 'source', interactionId: 'source-interaction' },
    { nodeId: 'peer', interactionId: 'peer-interaction' }] });

test('same-ID foreign replacement and close/reopen cannot reuse an opening authority', () => {
  const authority = createPrototypeInteractionAuthority(), a = editor(), scope = 'file:page:actor';
  const first = authority.observe(a, scope);
  assert.equal(authority.observe(a, scope), first);
  const b = editor(), foreign = authority.observe(b, scope);
  assert.notEqual(first, foreign);assert.equal(authority.isCurrent(first, b, scope), false);
  assert.equal(authority.clear(first, b, scope), false);
  assert.equal(authority.clear(foreign, b, scope), true);
  const reopened = authority.observe(b, scope);
  assert.notEqual(reopened, foreign);assert.equal(authority.isCurrent(foreign, b, scope), false);
});

test('explicit own action/menu successor keeps authority without granting a new cohort', () => {
  const authority = createPrototypeInteractionAuthority(), a = editor(), scope = 'scope';
  const key = authority.observe(a, scope);
  const own = { ...a, actionIndex: 3, stateManagementExpanded: true, menu: 'easing' };
  assert.equal(authority.adopt(key, a, own, scope), true);
  assert.equal(authority.isCurrent(key, own, scope), true);
  assert.equal(authority.isCurrent(key, a, scope), false);
  const foreign = { ...own, matchingTargets: [{ nodeId: 'other', interactionId: 'other-interaction' }] };
  assert.equal(authority.adopt(key, own, foreign, scope), false);
  assert.notEqual(authority.observe(foreign, scope), key);
});

test('actor/Page scope and in-place cohort changes invalidate native opening authority', () => {
  const authority = createPrototypeInteractionAuthority(), a = editor();
  const key = authority.observe(a, 'actor-a:page-a');
  assert.equal(authority.isCurrent(key, a, 'actor-b:page-a'), false);
  assert.notEqual(authority.observe(a, 'actor-b:page-a'), key);
  const second = authority.observe(a, 'actor-b:page-a');
  a.matchingTargets.reverse();assert.equal(authority.isCurrent(second, a, 'actor-b:page-a'), false);
  assert.notEqual(authority.observe(a, 'actor-b:page-a'), second);
  assert.equal(authority.observe(null, 'actor-b:page-a'), null);
  assert.equal(authority.isCurrent(second, a, 'actor-b:page-a'), false);
});

test('malformed or duplicate cohort descriptors cannot produce an authority', () => {
  const authority = createPrototypeInteractionAuthority();
  for (const invalid of [null, {}, { nodeId: 'source', interactionId: '' },
    { ...editor(), matchingTargets: [{}] }, { ...editor(), matchingTargets: [editor().matchingTargets[0], editor().matchingTargets[0]] }])
    assert.equal(authority.observe(invalid, 'scope'), null);
  assert.equal(authority.observe(editor(), ''), null);
});

test('a witnessed in-place or scope mismatch cannot resurrect an old opening when restored', () => {
  for (const change of ['cohort', 'scope']) {
    const authority = createPrototypeInteractionAuthority(), a = editor(), key = authority.observe(a, 'scope');
    if (change === 'cohort') a.matchingTargets.reverse();
    assert.equal(authority.isCurrent(key, a, change === 'scope' ? 'foreign-scope' : 'scope'), false);
    if (change === 'cohort') a.matchingTargets.reverse();
    assert.equal(authority.isCurrent(key, a, 'scope'), false);
    assert.notEqual(authority.observe(a, 'scope'), key);
  }
});

function fixture() {
  const interaction = id => ({ id, event: { interactionType: 'ON_CLICK', privateEvent: { unknown: true } },
    actions: [{ navigationType: 'NAVIGATE', destinationId: 'destination', authoredUnknown: [1, null, { keep: true }] }],
    privateInteraction: { unknown: id } });
  const make = (id, ownId) => ({ id, pageId: 'page', type: 'FRAME', parentId: 'page',
    prototypeInteractions: [interaction(ownId)], privateNode: { decoded: id },
    fills: [{ type: 'SOLID', opacity: 0.65, privatePaint: 'preserve' }] });
  const records = new Map([['source', make('source', 'source-interaction')], ['peer', make('peer', 'peer-interaction')]]);
  let current = true, calls = 0;
  const input = { nodeId: 'source', interactionId: 'source-interaction', pageId: 'page',
    targets: editor().matchingTargets, getNodeById: id => records.get(id) || null,
    getResolvedInteractions: node => node.prototypeInteractions, nodeEffectivelyLocked: node => node.locked === true,
    clone, equivalent: documentRecordsEquivalent, isCurrent: () => current,
    mutate(items) { calls++;return items.map(item => item.id === 'source-interaction'
      ? { ...item, event: { ...item.event, interactionType: 'ON_HOVER' } } : item); } };
  return { input, records, calls: () => calls, retire: () => { current = false; } };
}

test('one pure cohort plan retains complete records, translated IDs and every unknown field', () => {
  const h = fixture(), before = clone([...h.records]);
  const entries = planPrototypeInteractionMutation(h.input);
  assert.deepEqual([...h.records], before);assert.equal(h.calls(), 2);
  assert.equal(entries.length, 2);assert.equal(Object.isFrozen(entries), true);
  for (const entry of entries) {
    assert.equal(entry.before, h.records.get(entry.nodeId));
    const expected = clone(entry.before);expected.prototypeInteractions[0].event.interactionType = 'ON_HOVER';
    assert.deepEqual(entry.node, expected);assert.equal(Object.isFrozen(entry), true);
  }
});

for (const denial of ['locked peer', 'missing peer', 'foreign Page', 'missing interaction', 'duplicate owner', 'missing primary', 'retired lease']) {
  test(`complete cohort preflight rejects ${denial} before any mutator`, () => {
    const h = fixture();
    if (denial === 'locked peer') h.records.get('peer').locked = true;
    if (denial === 'missing peer') h.records.delete('peer');
    if (denial === 'foreign Page') h.records.get('peer').pageId = 'other-page';
    if (denial === 'missing interaction') h.records.get('peer').prototypeInteractions = [];
    if (denial === 'duplicate owner') h.input.targets = [...h.input.targets, h.input.targets[0]];
    if (denial === 'missing primary') h.input.targets = [h.input.targets[1]];
    if (denial === 'retired lease') h.retire();
    const before = clone([...h.records]);
    assert.equal(planPrototypeInteractionMutation(h.input), null);
    assert.equal(h.calls(), 0);assert.deepEqual([...h.records], before);
  });
}

test('a foreign successor introduced by a mutator prevents publication of the complete proposal', () => {
  const h = fixture(), primary = h.records.get('source'), foreign = { ...h.records.get('peer'), privateNode: { foreign: true } };
  const mutate = h.input.mutate;
  h.input.mutate = items => { h.records.set('peer', foreign);return mutate(items); };
  assert.equal(planPrototypeInteractionMutation(h.input), null);
  assert.equal(h.records.get('source'), primary);assert.equal(h.records.get('peer'), foreign);
});

test('in-place foreign metadata and retirement during planning cannot become own successors', () => {
  for (const ingress of ['metadata', 'retire']) {
    const h = fixture(), mutate = h.input.mutate;
    h.input.mutate = items => {
      if (ingress === 'metadata') h.records.get('source').privateNode.foreign = true;
      else h.retire();
      return mutate(items);
    };
    assert.equal(planPrototypeInteractionMutation(h.input), null);
    assert.equal(h.records.get('source').prototypeInteractions[0].event.interactionType, 'ON_CLICK');
  }
});

test('a complete no-op returns an empty plan and preserves all canonical references', () => {
  const h = fixture(), before = [...h.records];h.input.mutate = items => items;
  const result = planPrototypeInteractionMutation(h.input);
  assert.deepEqual(result, []);assert.equal(Object.isFrozen(result), true);
  for (const [id, record] of before) assert.equal(h.records.get(id), record);
});

test('private in-place transforms produce complete proposals without mutating canonical records', () => {
  const h = fixture(), before = clone([...h.records]);
  h.input.mutate = items => { items[0].event.interactionType = 'ON_PRESS';return items; };
  const entries = planPrototypeInteractionMutation(h.input);
  assert.equal(entries.length, 2);assert.deepEqual([...h.records], before);
  for (const entry of entries) assert.equal(entry.node.prototypeInteractions[0].event.interactionType, 'ON_PRESS');
});

test('peer translation collisions and duplicate target interaction IDs fail before callbacks', () => {
  for (const ingress of ['translated collision', 'duplicate own ID']) {
    const h = fixture(), peer = h.records.get('peer');
    peer.prototypeInteractions.push({ ...clone(peer.prototypeInteractions[0]),
      id: ingress === 'translated collision' ? 'source-interaction' : 'peer-interaction' });
    const before = clone([...h.records]);
    assert.equal(planPrototypeInteractionMutation(h.input), null);
    assert.equal(h.calls(), 0);assert.deepEqual([...h.records], before);
  }
});

test('installed native captured mutation consumes one planned batch and one history/persist publication', () => {
  const h = fixture(), events = [], before = clone([...h.records]);
  const metadata = { isCurrent: h.input.isCurrent };
  const env = { nodeById: h.records, currentPage: () => ({ id: 'page' }), viewerSessionAllowsMutation: () => true,
    state: { prototypeInteractionEditor: editor() },
    localHistory: { applying: false, suppressRecordDepth: 0 }, prepareInspectorSessionMutation: () => true,
    prototypeInteractionMutationTargets: () => h.input.targets,
    prototypeResolvedInteractions: h.input.getResolvedInteractions, nodeEffectivelyLocked: h.input.nodeEffectivelyLocked,
    cloneLocalObject: clone, documentRecordsEquivalent, planPrototypeInteractionMutation,
    createLocalHistorySnapshot(label) { events.push('history-capture');return { label, full: before }; },
    nodeMutationNeedsComponentRefresh: () => false,
    commitInspectorCapturedHistory(history) { assert.deepEqual(history.full, before);events.push('history-commit'); },
    applyMixedAutoLayoutEntries(entries, options) {
      assert.equal(options.inspectorMutationMetadata, metadata);events.push('install-batch');
      assert.deepEqual([...h.records], before);
      for (const entry of entries) { assert.equal(entry.before, h.records.get(entry.nodeId));h.records.set(entry.nodeId, entry.node); }
      options.commitHistory();return { installed: true };
    },
    updateNodeById() { assert.fail('Captured commands cannot use an ordinary per-record writer'); },
    refreshAfterNodeMutation: () => events.push('refresh'), persistLocalScene: () => events.push('persist'),
    renderInspector: () => events.push('inspector'), renderDesignFlyouts: () => events.push('flyout'),
  };
  const run = Function('env', `with(env){${viewerFunctionSource(source, 'mutatePrototypeInteractions')};return mutatePrototypeInteractions;}`)(env);
  assert.equal(run('source', 'native cohort edit', h.input.mutate,
    { interactionId: 'source-interaction', inspectorMutationMetadata: metadata }), true);
  assert.deepEqual(events, ['history-capture', 'install-batch', 'history-commit', 'refresh', 'persist', 'inspector', 'flyout']);
  for (const record of h.records.values()) assert.equal(record.prototypeInteractions[0].event.interactionType, 'ON_HOVER');
});

for (const missing of ['record', 'interaction']) test(`installed captured owner rejects a ${missing} omitted by the ordinary matching resolver`, () => {
  const h = fixture();
  if (missing === 'record') h.records.delete('peer');
  else h.records.get('peer').prototypeInteractions = [];
  const before = clone([...h.records]), never = () => assert.fail('A rejected complete cohort cannot reach an authoring sink');
  const env = { nodeById: h.records, currentPage: () => ({ id: 'page' }), viewerSessionAllowsMutation: () => true,
    localHistory: { applying: false, suppressRecordDepth: 0 }, state: { prototypeInteractionEditor: editor() },
    prepareInspectorSessionMutation: () => true,
    prototypeInteractionMutationTargets: () => [h.input.targets[0]],
    prototypeResolvedInteractions: h.input.getResolvedInteractions, nodeEffectivelyLocked: h.input.nodeEffectivelyLocked,
    cloneLocalObject: clone, documentRecordsEquivalent, planPrototypeInteractionMutation,
    createLocalHistorySnapshot: never, applyMixedAutoLayoutEntries: never,
    updateNodeById: never, persistLocalScene: never, renderInspector: never, renderDesignFlyouts: never,
  };
  const run = Function('env', `with(env){${viewerFunctionSource(source, 'mutatePrototypeInteractions')};return mutatePrototypeInteractions;}`)(env);
  assert.equal(run('source', 'must reject partial matching cohort', h.input.mutate,
    { interactionId: 'source-interaction', inspectorMutationMetadata: { isCurrent: () => true } }), false);
  assert.equal(h.calls(), 0);assert.deepEqual([...h.records], before);
});
