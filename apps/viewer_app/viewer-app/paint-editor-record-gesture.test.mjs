import assert from 'node:assert/strict';
import test from 'node:test';
import { createRecordPaintTestHarness as harness } from './paint-editor-record-test-support.mjs';
import { createRecordPaintEditorEngine } from './paint-editor-record-gesture.js';
const hex = Object.freeze({ kind: 'field', field: 'hex' });

test('a closing palette record command publishes complete native history/persistence before external retirement', () => {
  const h = harness({ mixed: true, collections: ['selectionColors'], engineFactory({ native, engine }) {
    const resolveTarget = engine.capture.resolveTarget;
    return createRecordPaintEditorEngine({ native, engine: { ...engine,
      capture: { ...engine.capture, resolveTarget(request, context) {
        const resolved = resolveTarget({ ...request, collection: 'fills' }, context);
        return resolved && { ...resolved, selectionStyle: false };
      } },
      project(snapshot, target, ui) {
        const view = engine.project(snapshot, { ...target, collection: 'fills' }, ui);
        return view && { ...view, target: { ...view.target, collection: 'selectionColors' } };
      },
      createCommands({ planRecords, install }) {
        return { 'library-selection': (snapshot, _target, command, protocol) => {
          const plan = planRecords(snapshot, paint => ({ valid: true, nextPaint: { ...paint, color: '#AABBCC' } }),
            { isCurrent: protocol.isCurrent, selectionStyle: false });
          return plan && install(snapshot, plan, protocol, { kind: 'command', command }) ? { accepted: true, closed: true } : false;
        } };
      },
    } });
  } });
  const before = h.records();
  const token = h.engine.open({ collection: 'selectionColors', index: 0, key: 'opaque palette row' });
  assert.ok(token, h.calls.reports.map(String).join('\n'));
  const operation = { editorToken: token, signal: new AbortController().signal, isCurrent: () => h.engine.isCurrent(token) };
  assert.deepEqual(h.engine.execute(token, { kind: 'library-selection', entryType: 'style', id: 'closing-fixture' }, operation), { accepted: true, closed: true });
  assert.equal(h.count(), 1);assert.equal(h.calls.persist.length, 1);h.engine.close(token, 'close');
  const after = h.records();assert.notDeepEqual(after, before);
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);assert.deepEqual(h.calls.reports, []);
});

test('an Effects record entrance requires explicit native authorization and does not grant Fill or Stroke writes', () => {
  const ordinary = harness({ collection: 'effects' }), before = ordinary.records();
  assert.equal(ordinary.open(), false);assert.deepEqual(ordinary.records(), before);assert.equal(ordinary.count(), 0);
  const effect = harness({ collection: 'effects', collections: ['effects'] });
  assert.equal(effect.ui().open({ collection: 'fills', index: 0 }), false);
  assert.equal(effect.ui().open({ collection: 'strokes', index: 0 }), false);
  assert.equal(effect.open(), true);assert.equal(effect.ui().snapshot.variant.name, 'effectColor');
  assert.equal(effect.ui().snapshot.paintType.visible, false);assert.equal(effect.ui().snapshot.create.visible, false);
  assert.deepEqual(effect.calls.reports, []);
});

for (const owner of [{}, { local: true }, { mixed: true }]) {
  test(`Effects Color ${JSON.stringify(owner)} preserves complete geometry and metadata across native history`, () => {
    const h = harness({ ...owner, collection: 'effects', collections: ['effects'] }), before = h.records();
    assert.equal(h.open(), true);assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('AABBCC'), true);
    assert.equal(h.ui().setDraft('112233'), true);assert.equal(h.count(), 1);
    assert.equal(h.ui().finish('enter').accepted, true);const after = h.records();
    const expected = structuredClone(before);
    for (const node of [...expected.documents, ...expected.locals]) {
      if (owner.mixed || owner.local && Object.hasOwn(node, 'kind') || !owner.local && !Object.hasOwn(node, 'kind')) node.effects[0].color = 'rgba(17, 34, 51, 0.4)';
    }
    assert.deepEqual(after, expected);assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);assert.deepEqual(h.calls.reports, []);
  });
}

test('Effects Color pointer cancellation restores authored alpha and complete native undo/redo cursors', () => {
  const h = harness({ mixed: true, collection: 'effects', collections: ['effects'] }), before = h.records();
  const prior = { prior: true }, future = { future: true };h.localHistory.undo.push(prior);h.localHistory.redo.push(future);
  assert.equal(h.open(), true);assert.equal(h.ui().begin({ kind: 'alpha' }, 4), true);assert.equal(h.ui().previewPointer(4, .2), true);
  assert.deepEqual(h.ui().finish('pointer-cancel', 4), { status: 'cancelled', accepted: true });
  assert.deepEqual(h.records(), before);assert.deepEqual(h.localHistory.undo, [prior]);assert.deepEqual(h.localHistory.redo, [future]);assert.deepEqual(h.calls.reports, []);
});

test('closing an older editor token cannot release the replacement native record interaction', () => {
  const h = harness();h.open();
  const oldToken = h.ui().editorToken;
  h.ui().close('outside');h.open();
  assert.equal(h.ui().begin(hex), true);
  assert.equal(h.ui().setDraft('AABBCC'), true);
  const interaction = h.engine.interaction(), preview = h.state.inspectorMultiSelectionMutationPreview;
  assert.equal(h.engine.close(oldToken, 'retire'), false);
  assert.equal(h.engine.interaction(), interaction);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, preview);
  assert.equal(h.ui().finish('enter')?.accepted, true);
});

test('release-only cleanup does not clear a newer native interaction opened reentrantly', () => {
  const h = harness();h.open();h.ui().begin(hex);h.ui().setDraft('AABBCC');
  const oldToken = h.ui().editorToken, oldInteraction = h.engine.interaction();
  const releasePreview = h.native.releasePreview;
  let nextToken, nextInteraction;
  h.native.releasePreview = metadata => {
    releasePreview(metadata);
    h.native.releasePreview = releasePreview;
    nextToken = h.engine.open({ collection: 'fills', index: 0 });
    const operation = { editorToken: nextToken, signal: new AbortController().signal,
      isCurrent: () => h.engine.isCurrent(nextToken) };
    assert.ok(h.engine.begin(nextToken, hex, 'field', operation));
    nextInteraction = h.engine.interaction();
  };
  assert.equal(h.engine.close(oldToken, 'replace'), true);
  assert.ok(nextToken);assert.notEqual(nextInteraction, oldInteraction);
  assert.equal(h.engine.interaction(), nextInteraction);
  assert.equal(h.engine.isCurrent(nextToken), true);
  assert.equal(h.calls.persist.length, 0);
});

for (const options of [{}, { local: true }, { mixed: true }, { mixed: true, collection: 'strokes' }]) {
  test(`actual ${JSON.stringify(options)} paint gesture previews twice, commits one native entry and repeated complete-record Undo/Redo`, () => {
    const h = harness(options), before = h.records();assert.equal(h.open(), true);
    assert.equal(h.ui().begin(hex), true);assert.equal(h.count(), 0);
    for (const value of ['E6A44A', 'AB78C8']) assert.equal(h.ui().setDraft(value), true, h.calls.reports.map(String).join('\n'));
    assert.equal(h.count(), 1);assert.equal(h.calls.begin.length, 1);
    assert.deepEqual(h.ui().finish('enter'), { status: 'committed', accepted: true });
    assert.equal(h.calls.persist.length, 1);assert.equal(h.engine.interaction(), null);
    const after = h.records();assert.notDeepEqual(after, before);
    for (let index = 0; index < 2; index++) {
      assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
      assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
    }
    assert.deepEqual(h.calls.reports, []);
  });
}

test('mixed cancellation acknowledges complete original records before publication and restores exact undo/redo cursor', () => {
  const h = harness({ mixed: true, rawLocal: true }), before = h.records();
  const undo = { prior: true }, redo = { future: true };h.localHistory.undo.push(undo);h.localHistory.redo.push(redo);
  h.open();h.ui().begin({ kind: 'alpha' }, 4);assert.equal(h.ui().previewPointer(4, .2), true);
  assert.equal(h.count(), 2);assert.deepEqual(h.localHistory.redo, []);
  assert.deepEqual(h.ui().finish('pointer-cancel', 4), { status: 'cancelled', accepted: true });
  assert.deepEqual(h.records(), before);assert.deepEqual(h.localHistory.undo, [undo]);assert.deepEqual(h.localHistory.redo, [redo]);
  assert.equal(h.calls.terminal[0].phase, 'cancel');assert.equal(h.calls.persist.length, 1);
  assert.equal(h.observed.publications.length, 2, 'One complete publication for preview and one for acknowledged rollback');
  assert.deepEqual(h.calls.reports, []);
});

test('raw local records retain absent unrelated fields and exact metadata through preview and cancel', () => {
  const h = harness({ local: true, rawLocal: true }), before = h.records();h.open();h.ui().begin(hex);
  assert.equal(h.ui().setDraft('FF0000'), true);
  const after = h.records();assert.deepEqual(after.documents, before.documents);
  const paint = after.locals[0].fills;after.locals[0].fills = before.locals[0].fills;
  assert.deepEqual(after.locals, before.locals);assert.notDeepEqual(paint, before.locals[0].fills);
  assert.equal(h.ui().finish('cancel').accepted, true);assert.deepEqual(h.records(), before);
});

test('focus, invalid and IME drafts have no history, native preview, record replacement or persistence', () => {
  const h = harness({ mixed: true }), before = h.records();h.open();h.ui().begin(hex);
  assert.equal(h.ui().setDraft('FF', true), true);assert.equal(h.ui().setDraft('invalid'), false);
  assert.deepEqual(h.ui().finish('enter'), { status: 'unchanged', accepted: true });
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.begin.length, 0);
  assert.equal(h.calls.persist.length, 0);assert.equal(h.engine.interaction(), null);
});

test('field Escape commits the accepted shared-picker value while discrete blend owns a separate entry', () => {
  const h = harness();h.open();h.ui().begin(hex);assert.equal(h.ui().setDraft('AABBCC'), true);
  assert.equal(h.ui().finish('escape').accepted, true);const first = h.records();
  assert.equal(h.ui().execute({ kind: 'blend', value: 'MULTIPLY' }), true);
  assert.equal(h.count(), 2);assert.equal(h.documents.get('shape').fills[0].blendMode, 'MULTIPLY');
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), first);
  assert.equal(h.calls.persist.length, 2);assert.deepEqual(h.calls.reports, []);
});

for (const change of ['actor', 'page', 'selection', 'permission', 'record']) {
  test(`${change} replacement/ABA retires without rolling old records/history into the new owner`, () => {
    const h = harness({ mixed: true });h.open();h.ui().begin(hex);h.ui().setDraft('AABBCC');
    if (change === 'record') h.documents.set('shape', { ...h.documents.get('shape'), name: 'peer replacement' });
    else if (change === 'permission') { h.scope.editable = false;h.scope.permissionEpoch++; }
    else {
      const key = change === 'actor' ? 'actorKey' : change === 'page' ? 'pageId' : 'selectionKey';
      const original = h.scope[key];h.scope[key] = `${original}:other`;h.scope.generation++;
      h.scope[key] = original;h.scope.generation++;
    }
    const after = h.records(), cursor = h.localHistory.undo.slice();h.ui().publish();
    assert.equal(h.ui().editorToken, null);assert.equal(h.engine.interaction(), null);
    assert.deepEqual(h.records(), after);assert.deepEqual(h.localHistory.undo, cursor);assert.equal(h.calls.persist.length, 0);
    assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
  });
}

test('foreign history between focus and first write rejects before any write and never truncates the foreign entry', () => {
  const h = harness(), before = h.records();h.open();h.ui().begin(hex);
  const foreign = { peer: true };h.localHistory.undo.push(foreign);
  assert.equal(h.ui().setDraft('AABBCC'), false);assert.deepEqual(h.records(), before);
  assert.deepEqual(h.localHistory.undo, [foreign]);assert.equal(h.engine.interaction(), null);
});

test('prior owner completion before begin is captured after its history transition', () => {
  const h = harness();h.open();const prior = { earlier: true };
  h.faults.beforeBegin = () => { h.localHistory.undo.push(prior); };
  assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('AABBCC'), true);
  assert.equal(h.count(), 2);assert.equal(h.localHistory.undo[0], prior);assert.equal(h.ui().finish('enter').accepted, true);
});

for (const port of ['beforeBegin', 'initialValue', 'beginPreview', 'publishRecords', 'present', 'publishUi', 'finishPreview', 'persist']) {
  test(`throwing ${port} releases only the exact handle without inventing terminal success`, () => {
    const h = harness({ mixed: true });h.open();h.faults[port] = () => { throw new Error(`fixture ${port}`); };
    const started = h.ui().begin(hex);
    if (port === 'beforeBegin' || port === 'initialValue') assert.equal(started, false);
    else {
      assert.equal(started, true);const preview = h.ui().setDraft('AABBCC');
      if (port === 'finishPreview' || port === 'persist') {
        assert.equal(preview, true);assert.equal(h.ui().finish('enter'), null, 'Thrown native terminal has no completion acknowledgment');
      } else assert.equal(preview, false);
    }
    assert.equal(h.engine.interaction(), null);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
    assert.ok(h.calls.reports.some(error => String(error).includes(port)));
    if (['beforeBegin', 'initialValue', 'beginPreview'].includes(port)) assert.equal(h.count(), 0);
  });
}

test('reentrant publication replacing a source cannot run stale canvas/persistence tails or cancel the new preview', () => {
  const h = harness({ mixed: true });h.open();h.ui().begin(hex);
  h.onPublication(() => {
    h.documents.set('shape', { ...h.documents.get('shape'), name: 'peer' });
    h.state.inspectorMultiSelectionMutationPreview = { interactionId: 'new-preview' };
  });
  assert.equal(h.ui().setDraft('AABBCC'), false);
  assert.equal(h.documents.get('shape').name, 'peer');assert.equal(h.calls.persist.length, 0);
  assert.equal(h.observed.publications.length, 0);
  assert.equal(h.state.inspectorMultiSelectionMutationPreview.interactionId, 'new-preview');
  assert.equal(h.engine.interaction(), null);
});

test('history-only publication reentry rejects rather than returning a success from a still-current capture', () => {
  const h = harness();h.open();h.ui().begin(hex);const foreign = { newer: true };
  h.onPublication(() => h.localHistory.undo.push(foreign));
  assert.equal(h.ui().setDraft('AABBCC'), false);assert.equal(h.localHistory.undo.at(-1), foreign);
  assert.equal(h.engine.interaction(), null);assert.equal(h.calls.persist.length, 0);
});

for (const firstOwner of ['document', 'local']) {
  test(`a ${firstOwner}-only first sample upgrades to one complete mixed history entry on the next sample`, () => {
    const h = harness({ mixed: true });
    const unchanged = firstOwner === 'document' ? h.state.localObjects[0] : h.documents.get('shape');
    unchanged.fills[0].color = h.env.rgbaFromParts({ r: 170, g: 187, b: 204, a: 1 });
    const before = h.records();h.open();h.ui().begin(hex);
    assert.equal(h.ui().setDraft('AABBCC'), true);
    assert.equal(h.count(), 1);
    assert.equal(h.localHistory.undo[0].kind, firstOwner === 'document' ? 'document-node-changes' : 'local-objects');
    assert.equal(h.ui().setDraft('FF2200'), true);assert.equal(h.count(), 1);
    assert.deepEqual(h.localHistory.undo[0].nodes, before.documents);
    assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
    const after = h.records();assert.equal(h.ui().finish('blur').accepted, true);
    assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
    assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  });
}

test('successful pointer samples have one native history entry and terminal persistence', () => {
  const h = harness({ mixed: true });const before = h.records();h.open();
  assert.equal(h.ui().begin({ kind: 'alpha' }, 9), true);
  assert.equal(h.ui().previewPointer(9, .2), true);assert.equal(h.ui().previewPointer(9, .7), true);
  assert.equal(h.count(), 1);assert.equal(h.calls.persist.length, 0);
  assert.deepEqual(h.ui().finish('pointer-up', 9), { status: 'committed', accepted: true });
  assert.equal(h.calls.persist.length, 1);assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
});

for (const port of ['finishPreview', 'persist']) {
  test(`false ${port} acknowledgment rejects completion and clears the exact native preview`, () => {
    const h = harness();h.open();h.ui().begin(hex);h.ui().setDraft('AABBCC');
    h.native[port] = () => false;
    assert.equal(h.ui().finish('enter'), null);
    assert.equal(h.engine.interaction(), null);assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
    assert.equal(h.count(), 1, 'The accepted record write remains represented in native history');
    assert.ok(h.calls.reports.length > 0);
  });
}

test('a partial native installation cannot publish or persist, and retained history still records the accepted prefix', () => {
  const h = harness({ mixed: true }), before = h.records();h.open();h.ui().begin(hex);
  const sync = h.env.syncNodeRecord;
  h.env.syncNodeRecord = (...args) => { sync(...args);return false; };
  assert.equal(h.ui().setDraft('AABBCC'), false);
  assert.notDeepEqual(h.records().documents, before.documents);assert.deepEqual(h.records().locals, before.locals);
  assert.equal(h.observed.publications.length, 0);assert.equal(h.calls.persist.length, 0);
  assert.equal(h.engine.interaction(), null);assert.equal(h.count(), 1);
  assert.deepEqual(h.localHistory.undo[0].nodes, before.documents);
  assert.deepEqual(h.localHistory.undo[0].localObjects, before.locals);
});

test('unchanged color and repeated blend do not allocate history or preview owners', () => {
  const h = harness();h.open();assert.equal(h.ui().execute({ kind: 'blend', value: 'MULTIPLY' }), true);
  const history = h.localHistory.undo.slice(), record = h.documents.get('shape'), begins = h.calls.begin.length;
  assert.equal(h.ui().execute({ kind: 'blend', value: 'MULTIPLY' }), true);
  assert.deepEqual(h.localHistory.undo, history);assert.equal(h.documents.get('shape'), record);
  assert.equal(h.calls.begin.length, begins);assert.equal(h.engine.interaction(), null);
});

test('native reentry opening a newer same-scope engine lease keeps its distinct handle', () => {
  const h = harness();h.open();h.ui().begin(hex);const old = h.engine.interaction();
  let newer, token, interaction, operation;
  h.faults.present = () => {
    delete h.faults.present;
    // The typed store intentionally blocks nested actions while busy. A native
    // host can still replace its engine lease; old store cleanup must not close it.
    token = h.engine.open({ collection: 'fills', index: 0 });assert.ok(token);
    operation = { editorToken: token, signal: new AbortController().signal, isCurrent: () => h.engine.isCurrent(token) };
    interaction = h.engine.begin(token, hex, 'field', operation);assert.ok(interaction);
    newer = h.engine.interaction();
  };
  assert.equal(h.ui().setDraft('AABBCC'), false);
  assert.ok(newer && newer !== old);assert.equal(h.engine.interaction(), newer);
  assert.equal(h.engine.preview(token, interaction.token, 'FF0000', operation).accepted, true);
  assert.equal(h.engine.finish(token, interaction.token, 'enter', operation).accepted, true);
});
