import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createInspectorRecordTransaction } from './inspector-record-transaction.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createInstalledAppearanceHarness } from './inspector-appearance-native-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

// Execute each actual installed terminal with the real session kernel and
// coordinator. Record installation acknowledges real identity/version changes;
// renderer/persistence endpoints are explicit observations or injected failures.
function terminalHarness(section, fault) {
  const owner = section.toLowerCase(), idKey = `inspector${section}InteractionId`;
  let record = { id: 'shape', x: 4 }, version = 0, terminalCalls = 0, persistCalls = 0;
  const scope = { available: true, editable: true, scopeKey: 'doc:actor', pageId: 'page', selectionKey: 'selection' };
  const original = structuredClone(record), history = { undo: [{}], redo: [] };
  const errors = [], releases = [], ends = [], terminalResults = [];
  const state = {}, coordinator = createInspectorSessionCoordinator();
  const env = { state, nodeById: new Map([['shape', record]]), localHistory: history,
    inspectorPositionWriting: 0, inspectorLayoutWriting: 0, inspectorAppearanceWriting: 0,
    inspectorPositionRollbackDepth: 0, [idKey]: null,
    localObjectForId: () => null, cloneHistoryValue: structuredClone,
    readInspectorPositionTarget: () => ({ record, version }),
    inspectorLayoutHistory: { rollback: () => {} }, inspectorAppearanceHistory: { rollback: () => {} },
    persistLocalScene() {
      persistCalls++;
      if (fault === 'foreign-record' || fault === 'foreign-owner') {
        record = { id: 'shape', x: 99, foreign: true };version++;env.nodeById.set('shape', record);
        if (fault === 'foreign-owner') {
          env[idKey] = `${owner}:newer`;
          state.inspectorMutationPreview = { interactionId: env[idKey], nodeId: 'newer' };
          state.inspectorMultiSelectionMutationPreview = { interactionId: env[idKey], nodeId: 'newer' };
        }
        throw new Error('Persistence publication replaced the captured source');
      }
      if (fault === 'persist-throws-both' || fault === 'persist-throws-once' && persistCalls === 1) {
        throw new Error('Persistence endpoint failed');
      }
    },
    endInspectorMutationPreview() {
      ends.push(state.inspectorMutationPreview?.interactionId);state.inspectorMutationPreview = null;
    },
    scheduleInspectorMutationPreviewRelease() {
      const token = state.inspectorMutationPreview?.interactionId;
      releases.push({ token, leaseActive: coordinator.isInteractionActive(token) });
    },
    prepareInspectorMutationCommittedRaster: () => {}, scheduleInspectorMutationRefresh: () => {},
    syncInspectorSelectionRecordsFast(docs, _locals, metadata) {
      terminalCalls++;
      if (fault === 'sink-throws-both') throw new Error('Record sink failed');
      if (fault === 'sink-rejects-both') return false;
      const next = docs.get('shape');
      if (JSON.stringify(record) !== JSON.stringify(next)) {
        const changes = [{ owner: 'document', id: 'shape', previousRecord: record, record: next }];
        assert.equal(metadata.willWrite(changes), true);
        record = next;version++;env.nodeById.set('shape', record);
        assert.equal(metadata.acknowledge(changes), true);
      }
      return true;
    },
  };
  const captured = { targets: [{ owner: 'document', id: 'shape', record, version }],
    originals: [{ owner: 'document', id: 'shape', record: original, version }], value: 4,
    selection: { primary: { owner: 'document', sourceId: 'shape' } },
    historyOwned: { undo: history.undo.slice(), redo: [] }, historyBefore: { undo: [], redo: [] } };
  const nativeFinish = Function('env', `with(env){return (${viewerFunctionSource(source, `finishInspector${section}`)});}`)(env);
  const operation = { ...scope, isCurrent: () => true };
  const tx = createInspectorRecordTransaction({ getContext: () => scope, capture: () => captured,
    readTarget: () => ({ record, version }), canEdit: () => true, acceptsTarget: () => true, tokenPrefix: owner,
    prepare(_capture, metadata) {
      env[idKey] = metadata.interactionId;
      state.inspectorMutationPreview = { interactionId: metadata.interactionId };
      state.inspectorMultiSelectionMutationPreview = { interactionId: metadata.interactionId };
    },
    apply(_capture, value, metadata) {
      const next = { ...record, x: value }, changes = [{ owner: 'document', id: 'shape', previousRecord: record, record: next }];
      assert.equal(metadata.willWrite(changes), true);
      record = next;version++;env.nodeById.set('shape', record);
      assert.equal(metadata.acknowledge(changes), true);return true;
    },
    terminal(capture, metadata) {
      try {
        const result = nativeFinish(capture, metadata);
        terminalResults.push({ phase: metadata.phase, result });return result;
      } catch (error) {
        terminalResults.push({ phase: metadata.phase, error: error.message });throw error;
      }
    },
    report: error => errors.push(error.message),
  });
  coordinator.register(owner, { interactionId: () => env[idKey], writing: () => false,
    requestCancel: () => tx.cancel(), cancel: () => { tx.cancel();return true; } });
  const token = tx.begin('x', 'scrub', operation);
  assert.equal(tx.preview(token, 10, operation), true);
  return { env, state, scope, tx, token, idKey, operation, coordinator, errors, releases, ends, terminalResults,
    record: () => record, terminalCalls: () => terminalCalls, persistCalls: () => persistCalls };
}

for (const section of ['Position', 'Layout', 'Appearance']) {
  for (const fault of ['persist-throws-both', 'sink-throws-both']) {
    test(`${section}: ${fault} retires the native lease and requests only its remaining preview release`, () => {
      const h = terminalHarness(section, fault);
      assert.equal(h.tx.finish(h.token, 'commit', h.operation), true, 'The kernel reports release, not successful commit');
      assert.equal(h.tx.cancel(), false, 'The kernel no longer owns a live session');
      assert.deepEqual(h.terminalResults.map(result => result.phase), ['commit', 'cancel']);
      assert.ok(h.terminalResults.every(result => result.error && !Object.hasOwn(result, 'result')));
      assert.equal(h.errors.length, 1);
      assert.equal(h.env[h.idKey], null);
      assert.equal(h.coordinator.isInteractionActive(h.token), false);
      assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
      assert.equal(h.state.inspectorMutationPreview?.interactionId, h.token, 'Keep raster handoff rather than synchronously discarding its preview');
      assert.ok(h.releases.some(event => event.token === h.token && event.leaseActive === false));
      assert.ok(h.releases.every(event => event.token === h.token));
      assert.equal(h.env[`inspector${section}Writing`], 0);
      assert.equal(h.env.inspectorPositionRollbackDepth, 0);
      assert.equal(h.record().x, fault === 'persist-throws-both' ? 4 : 10,
        'Successful rollback restores the original; a throwing sink does not invent a write');
    });
  }

  test(`${section}: twice-rejected sink is distinct from an exception and never reports native terminal success`, () => {
    const h = terminalHarness(section, 'sink-rejects-both');
    assert.equal(h.tx.finish(h.token, 'commit', h.operation), true, 'Kernel release is not commit acknowledgement');
    assert.deepEqual(h.terminalResults, [{ phase: 'commit', result: false }, { phase: 'cancel', result: false }]);
    assert.equal(h.tx.cancel(), false);assert.deepEqual(h.errors, []);
    assert.equal(h.env[h.idKey], null);assert.equal(h.coordinator.isInteractionActive(h.token), false);
    assert.equal(h.state.inspectorMutationPreview, null);
    assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
    assert.equal(h.record().x, 10, 'Rejected rollback did not install the original record');
  });

  test(`${section}: one failed persistence followed by acknowledged cancellation ends its preview`, () => {
    const h = terminalHarness(section, 'persist-throws-once');
    h.tx.finish(h.token, 'commit', h.operation);
    assert.equal(h.persistCalls(), 2);assert.equal(h.record().x, 4);
    assert.equal(h.env[h.idKey], null);assert.equal(h.state.inspectorMutationPreview, null);
    assert.deepEqual(h.ends, [h.token]);assert.equal(h.errors.length, 1);
    assert.equal(h.terminalResults[1].result, true);
  });

  for (const fault of ['foreign-record', 'foreign-owner']) {
    test(`${section}: ${fault} during terminal failure survives old-session cleanup`, () => {
      const h = terminalHarness(section, fault);
      h.tx.finish(h.token, 'commit', h.operation);
      assert.deepEqual(h.record(), { id: 'shape', x: 99, foreign: true });
      assert.equal(h.terminalCalls(), 1, 'Fallback cancellation cannot write a foreign record');
      assert.equal(h.tx.cancel(), false);assert.equal(h.coordinator.isInteractionActive(h.token), false);
      if (fault === 'foreign-owner') {
        const newer = `${section.toLowerCase()}:newer`;
        assert.equal(h.env[h.idKey], newer);assert.equal(h.coordinator.isInteractionActive(newer), true);
        assert.deepEqual(h.state.inspectorMutationPreview, { interactionId: newer, nodeId: 'newer' });
        assert.deepEqual(h.state.inspectorMultiSelectionMutationPreview, { interactionId: newer, nodeId: 'newer' });
        assert.deepEqual(h.releases, []);assert.deepEqual(h.ends, []);
      } else {
        assert.equal(h.env[h.idKey], null);assert.equal(h.state.inspectorMutationPreview, null);
        assert.deepEqual(h.ends, [h.token]);
      }
    });
  }
}

for (const fault of ['persist-throws-both', 'sink-rejects-both']) {
  test(`installed Appearance ${fault} keeps truthful rejected completion while releasing its native lease`, () => {
    const h = createInstalledAppearanceHarness(), errors = [], releases = [];
    h.env.console.warn = (_label, error) => errors.push(error.message);
    const operation = h.operation(), token = h.owner.begin('cornerRadius', 'scrub', operation);
    assert.equal(h.owner.preview(token, { kind: 'value', value: 10 }, operation), true);
    if (fault === 'persist-throws-both') h.env.persistLocalScene = () => { throw new Error('Installed persistence endpoint failed'); };
    else h.env.syncInspectorSelectionRecordsFast = () => false;
    h.env.scheduleInspectorMutationPreviewRelease = () => releases.push({
      token: h.state.inspectorMutationPreview?.interactionId,
      leaseActive: h.env.inspectorSessions.isInteractionActive(token),
    });
    assert.equal(h.owner.finish(token, 'commit', operation), false);
    assert.equal(h.owner.result(token).status, 'rejected');
    assert.equal(h.owner.result(token).acknowledged, false);
    assert.equal(h.owner.cancel(), false);
    assert.equal(h.env.inspectorAppearanceInteractionId, null);
    assert.equal(h.env.inspectorSessions.isInteractionActive(token), false);
    if (fault === 'persist-throws-both') {
      assert.equal(h.documents.get('shape').cornerRadius, 4);
      assert.ok(releases.some(event => event.token === token && !event.leaseActive));
      assert.equal(errors.length, 1);
    } else {
      assert.equal(h.documents.get('shape').cornerRadius, 10);
      assert.deepEqual(errors, []);
    }
  });
}
