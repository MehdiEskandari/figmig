import assert from 'node:assert/strict';
import test from 'node:test';
import { createInspectorAppearanceTransaction } from './inspector-appearance-transaction.js';

function harness() {
  let scope = { scopeKey: 'actor:a:document:d:epoch:1', pageId: 'page-a', pageRevision: 1,
    selectionKey: 'document:a,local:b', available: true, editable: true };
  let editable = true, failure = '', applyFailure = '', beforeCapture = true, prepareFailure = '';
  let onCapture = () => {};
  let afterPublish = () => {}, onTerminal = () => {}, onPrepare = () => {};
  const records = new Map([
    ['document:a', { id: 'a', opacity: 1, cornerRadius: 4, cornerSmoothing: 0, visible: true }],
    ['local:b', { id: 'b', opacity: 0.8, cornerRadius: 8, cornerSmoothing: 0, visible: true }],
  ]);
  const versions = new Map([...records.keys()].map(key => [key, 0]));
  const calls = [], history = [], persisted = [], errors = [];
  const read = (owner, id) => ({ record: records.get(`${owner}:${id}`), version: versions.get(`${owner}:${id}`) });
  const set = (key, record) => { records.set(key, record);versions.set(key, versions.get(key) + 1); };
  const targets = () => [...records].map(([key, record]) => ({ owner: key.split(':')[0], id: record.id,
    record, version: versions.get(key) }));
  let controller;
  controller = createInspectorAppearanceTransaction({
    getContext: () => scope, readTarget: read, canEdit: () => editable,
    beforeCapture: () => beforeCapture,
    acceptsBlend: value => ['NORMAL', 'SCREEN', 'MULTIPLY'].includes(value),
    acceptsCommand: command => command.kind === 'toggle-visibility' || command.kind === 'remove-blend',
    capture(target, gestureKind) {
      calls.push(['capture', target, gestureKind]);onCapture();
      return { target, targets: targets(), originals: new Map(records), cursor: history.length,
        // A native baseline equal to an action payload must not bypass apply.
        value: target?.kind === 'command' ? null : target?.kind === 'blend' ? 'NORMAL' : 100 };
    },
    prepare(captured, metadata) {
      calls.push(['prepare', metadata.gestureKind, metadata.kind]);onPrepare(metadata);
      if (prepareFailure === 'throw') throw Error('prepare failed');
      return prepareFailure !== 'false';
    },
    apply(captured, change, metadata) {
      calls.push(['apply', change]);
      const changes = targets().flatMap(target => {
        const before = target.record, original = captured.originals.get(`${target.owner}:${target.id}`);
        let next;
        if (captured.target?.kind === 'blend') next = { ...before, blendMode: change.value, blendModeApplied: true };
        else if (captured.target?.kind === 'command') {
          if (captured.target.command.kind === 'toggle-visibility') next = { ...before, visible: !before.visible };
          else { next = { ...before };delete next.blendMode;delete next.blendModeApplied; }
        } else if (captured.target === 'opacity') next = { ...before, opacity: Math.max(0, Math.min(1, change.value / 100)) };
        else if (captured.target === 'smoothing') next = { ...before, cornerSmoothing: Math.max(0, Math.min(1, change.value / 100)) };
        else next = { ...before, cornerRadius: change.kind === 'delta' ? original.cornerRadius + change.value : change.value };
        return JSON.stringify(before) === JSON.stringify(next) ? [] : [{ ...target, previousRecord: before, record: next }];
      });
      if (!changes.length) return true;
      assert.equal(metadata.willWrite(changes), true, 'complete batch accepted before history or any record write');
      if (history.length === captured.cursor) history.push({ before: new Map(captured.originals), after: null });
      for (const entry of changes) set(`${entry.owner}:${entry.id}`, entry.record);
      if (applyFailure !== 'missing-ack') assert.equal(metadata.acknowledge(changes), true);
      calls.push(['publish', metadata.interactionId, metadata.phase]);
      afterPublish(metadata);
      if (applyFailure === 'throw') throw Error('apply failed');
      return applyFailure !== 'false';
    },
    terminal(captured, metadata) {
      calls.push(['terminal', metadata.phase, metadata.rollback, metadata.gestureKind, metadata.hasWrites]);
      onTerminal(metadata);
      if (metadata.phase === 'commit' && failure) {
        if (failure === 'throw') throw Error('terminal failed');
        return false;
      }
      if (metadata.phase === 'cancel' && metadata.rollback && metadata.hasWrites) {
        const changes = [...captured.originals].map(([key, record]) => ({
          owner: key.split(':')[0], id: record.id, previousRecord: records.get(key), record,
        }));
        assert.equal(metadata.willWrite(changes), true);
        for (const entry of changes) set(`${entry.owner}:${entry.id}`, entry.record);
        assert.equal(metadata.acknowledge(changes), true);
        history.length = captured.cursor;
      }
      if (metadata.phase === 'commit' && metadata.isCurrent()) history.at(-1).after = new Map(records);
      if (metadata.hasWrites && metadata.isCurrent()) persisted.push(structuredClone([...records]));
      return true;
    },
    report: error => errors.push(error.message),
  });
  const operation = () => {
    const captured = { ...scope };
    return { ...captured, isCurrent: () => scope.available && captured.scopeKey === scope.scopeKey
      && captured.pageId === scope.pageId && captured.pageRevision === scope.pageRevision
      && captured.selectionKey === scope.selectionKey };
  };
  return { controller, records, calls, history, persisted, errors, operation, targets, set,
    scope: () => scope, setScope: patch => { scope = { ...scope, ...patch }; },
    setEditable: value => { editable = value; }, failTerminal: value => { failure = value; },
    failApply: value => { applyFailure = value; }, beforeCapture: value => { beforeCapture = value; },
    onPublish: value => { afterPublish = value; }, onTerminal: value => { onTerminal = value; },
    onPrepare: value => { onPrepare = value; }, failPrepare: value => { prepareFailure = value; },
    onCapture: value => { onCapture = value; } };
}
const values = h => [...h.records.values()];

test('input, scrub and range acknowledge mixed native previews and one terminal/history action', () => {
  for (const kind of ['input', 'scrub', 'range']) {
    const h = harness(), op = h.operation(), token = h.controller.begin('opacity', kind, op);
    assert.ok(token);assert.equal(h.history.length, 0);
    assert.equal(h.controller.preview(token, { kind: 'value', value: 45 }, op), true);
    assert.equal(h.controller.preview(token, { kind: 'value', value: 55 }, op), true);
    assert.deepEqual(values(h).map(record => record.opacity), [0.55, 0.55]);
    assert.equal(h.history.length, 1);
    assert.equal(h.controller.finish(token, 'commit', op), true);
    assert.equal(h.controller.result(token).status, 'committed');
    assert.equal(h.controller.result(token).acknowledged, true);
    assert.equal(h.controller.finish(token, 'commit', op), false, 'no duplicate terminal');
    assert.deepEqual(h.calls.filter(call => call[0] === 'prepare'), [['prepare', kind, kind === 'range' ? 'scrub' : kind]]);
    assert.equal(h.persisted.length, 1);
    assert.deepEqual([...h.history[0].after], [...h.records]);
  }
});

test('signed corner deltas retain captured native baselines and repeated identical previews do not write twice', () => {
  const h = harness(), op = h.operation(), token = h.controller.begin('cornerRadius', 'scrub', op);
  assert.equal(h.controller.preview(token, { kind: 'delta', value: -2 }, op), true);
  assert.deepEqual(values(h).map(record => record.cornerRadius), [2, 6]);
  assert.equal(h.controller.preview(token, { kind: 'delta', value: 3 }, op), true);
  assert.equal(h.controller.preview(token, { kind: 'delta', value: 3 }, op), true);
  assert.deepEqual(values(h).map(record => record.cornerRadius), [7, 11]);
  assert.equal(h.calls.filter(call => call[0] === 'apply').length, 2);
  assert.equal(h.controller.finish(token, 'commit', op), true);
});

test('every numeric/range false or throwing terminal returns false and rolls back only the owned preview', () => {
  for (const kind of ['input', 'scrub', 'range']) for (const failure of ['false', 'throw']) {
    const h = harness(), before = [...h.records], op = h.operation(), token = h.controller.begin('smoothing', kind, op);
    h.controller.preview(token, { kind: 'value', value: 75 }, op);h.failTerminal(failure);
    assert.equal(h.controller.finish(token, 'commit', op), false);
    assert.deepEqual([...h.records], before);assert.equal(h.history.length, 0);
    assert.equal(h.controller.result(token).status, 'rejected');
    assert.equal(h.controller.result(token).acknowledged, false);
    assert.equal(h.controller.result(token).rollbackAcknowledged, true);
    assert.deepEqual(h.errors, failure === 'throw' ? ['terminal failed'] : []);
  }
});

test('untouched and normalized no-write releases are explicit unchanged outcomes without history', () => {
  const h = harness(), op = h.operation(), token = h.controller.begin('smoothing', 'range', op);
  assert.equal(h.controller.preview(token, { kind: 'value', value: -20 }, op), true);
  assert.equal(h.controller.finish(token, 'commit', op), false);
  assert.equal(h.controller.result(token).status, 'unchanged');
  assert.equal(h.controller.result(token).wrote, false);
  assert.equal(h.history.length, 0);assert.equal(h.persisted.length, 0);
  const untouched = h.controller.begin('opacity', 'input', op);
  assert.equal(h.controller.finish(untouched, 'commit', op), false);
  assert.equal(h.controller.result(untouched).status, 'unchanged');
  assert.equal(h.calls.filter(call => call[0] === 'terminal').length, 1);
});

test('untouched source replacement and capability or operation retirement are released, never reusable unchanged', () => {
  for (const retirement of ['record', 'record-aba', 'version', 'page', 'permission', 'capability', 'operation']) {
    const h = harness(), originalOp = h.operation();
    let current = true;
    const op = { ...originalOp, isCurrent: () => current && originalOp.isCurrent() };
    const token = h.controller.begin('opacity', 'input', op);
    const original = h.records.get('document:a');
    if (retirement === 'record' || retirement === 'record-aba') h.set('document:a', { ...original, peer: true });
    if (retirement === 'record-aba' || retirement === 'version') h.set('document:a', original);
    if (retirement === 'page') h.setScope({ pageRevision: 3 });
    if (retirement === 'permission') h.setScope({ editable: false });
    if (retirement === 'capability') h.setEditable(false);
    if (retirement === 'operation') current = false;
    const before = [...h.records];
    assert.equal(h.controller.finish(token, 'commit', op), false);
    assert.equal(h.controller.result(token).status, 'released', retirement);
    assert.equal(h.controller.result(token).wrote, false);
    assert.deepEqual([...h.records], before);
    assert.equal(h.calls.filter(call => call[0] === 'terminal').length, 0);
    assert.equal(h.history.length, 0);
  }
});

test('prepared no-write outcomes require current operation and native capability before continuation', () => {
  for (const retirement of ['operation', 'capability']) {
    const h = harness(), originalOp = h.operation();
    let current = true;
    const op = { ...originalOp, isCurrent: () => current && originalOp.isCurrent() };
    const token = h.controller.begin('smoothing', 'range', op);
    assert.equal(h.controller.preview(token, { kind: 'value', value: -20 }, op), true);
    if (retirement === 'operation') current = false;else h.setEditable(false);
    assert.equal(h.controller.finish(token, 'commit', op), false);
    assert.equal(h.controller.result(token).status, 'released');
    assert.equal(h.history.length, 0);
  }
});

test('Blend explicit Normal, choice failure and unopened cancellation have truthful distinct outcomes', () => {
  const h = harness(), op = h.operation(), token = h.controller.beginBlend(op);
  assert.equal(h.history.length, 0);
  assert.equal(h.controller.chooseBlend(token, 'NORMAL', op), true);
  assert.ok(values(h).every(record => record.blendMode === 'NORMAL' && record.blendModeApplied));
  assert.equal(h.history.length, 1);assert.equal(h.controller.result(token).status, 'committed');
  for (const failure of ['false', 'throw']) {
    const h = harness(), before = [...h.records], op = h.operation(), token = h.controller.beginBlend(op);
    h.failTerminal(failure);assert.equal(h.controller.chooseBlend(token, 'SCREEN', op), false);
    assert.deepEqual([...h.records], before);assert.equal(h.history.length, 0);
    assert.equal(h.controller.result(token).status, 'rejected');
  }
  const unopened = h.controller.beginBlend(op);
  assert.equal(h.controller.cancelBlend(unopened, op), false);
  assert.equal(h.controller.result(unopened).status, 'unchanged');assert.equal(h.history.length, 1);
});

test('record commands require injected acceptance and their own successful terminal token', () => {
  const h = harness(), op = h.operation();
  assert.equal(h.controller.execute({ kind: 'history', direction: 'undo' }, op), false);
  assert.equal(h.calls.length, 0, 'external native managers/history are not fabricated record writes');
  assert.equal(h.controller.execute({ kind: 'toggle-visibility' }, op), true);
  assert.ok(values(h).every(record => record.visible === false));assert.equal(h.history.length, 1);
  const before = [...h.records];h.failTerminal('false');
  assert.equal(h.controller.execute({ kind: 'toggle-visibility' }, op), false);
  assert.deepEqual([...h.records], before);assert.equal(h.history.length, 1);
  assert.equal(h.controller.execute({ kind: 'remove-blend' }, op), false, 'no-op remove is not an acknowledged commit');
  assert.equal(h.history.length, 1);
});

test('page generation, actor epoch, selection and record/version replacement permit release only', () => {
  for (const retirement of ['page-aba', 'actor-aba', 'selection', 'record', 'record-aba']) {
    const h = harness(), op = h.operation(), token = h.controller.begin('opacity', 'input', op);
    h.controller.preview(token, { kind: 'value', value: 50 }, op);
    if (retirement === 'page-aba') h.setScope({ pageRevision: 3 });
    if (retirement === 'actor-aba') h.setScope({ scopeKey: 'actor:a:document:d:epoch:3' });
    if (retirement === 'selection') h.setScope({ selectionKey: 'document:other' });
    if (retirement.startsWith('record')) {
      const accepted = h.records.get('document:a');
      h.set('document:a', { id: 'a', opacity: 0.9, peer: true });
      if (retirement === 'record-aba') h.set('document:a', accepted);
    }
    const beforeFinish = [...h.records];
    assert.equal(h.controller.finish(token, 'commit', op), false);
    assert.deepEqual([...h.records], beforeFinish, retirement);
    assert.equal(h.controller.result(token).status, 'released');
    assert.equal(h.persisted.length, 0);
    assert.equal(h.calls.at(-1)[2], false, 'native terminal receives rollback:false');
  }
});

test('readonly and native capability loss restore owned previews; observed permission ABA cannot revive token', () => {
  for (const mode of ['readonly', 'capability', 'permission-aba']) {
    const h = harness(), before = [...h.records], op = h.operation(), token = h.controller.begin('opacity', 'input', op);
    h.controller.preview(token, { kind: 'value', value: 30 }, op);
    if (mode === 'capability') h.setEditable(false);else h.setScope({ editable: false });
    if (mode === 'permission-aba') { assert.equal(h.controller.reconcile(), false);h.setScope({ editable: true }); }
    assert.equal(h.controller.finish(token, 'commit', op), false);
    assert.deepEqual([...h.records], before);assert.equal(h.history.length, 0);
    assert.equal(h.controller.result(token).status, 'cancelled');
  }
});

test('reentrant finish reports deferred false until the actual acknowledged terminal, never release-only true', () => {
  for (const phase of ['commit', 'cancel']) {
    const h = harness(), before = [...h.records], op = h.operation(), token = h.controller.begin('opacity', 'scrub', op);
    h.onPublish(() => {
      assert.equal(h.controller.begin('smoothing', 'range', op), null);
      assert.equal(h.controller.finish(token, phase, op), false);
      assert.equal(h.controller.result(token).status, 'deferred');
    });
    assert.equal(h.controller.preview(token, { kind: 'value', value: 25 }, op), false);
    assert.equal(h.controller.result(token).status, phase === 'commit' ? 'committed' : 'cancelled');
    assert.equal(h.controller.finish(token, 'commit', op), false);
    if (phase === 'cancel') assert.deepEqual([...h.records], before);
  }
});

test('terminal true followed by reentrant retirement is not a successful old commit or rollback', () => {
  const h = harness(), op = h.operation(), token = h.controller.begin('opacity', 'input', op);
  h.controller.preview(token, { kind: 'value', value: 60 }, op);
  h.onTerminal(metadata => {
    if (metadata.phase === 'commit') h.setScope({ pageRevision: 2 });
  });
  assert.equal(h.controller.finish(token, 'commit', op), false);
  assert.equal(h.controller.result(token).status, 'released');
  assert.deepEqual(values(h).map(record => record.opacity), [0.6, 0.6]);
  assert.equal(h.persisted.length, 0);
  assert.deepEqual(h.calls.filter(call => call[0] === 'terminal').map(call => call.slice(1,3)),
    [['commit', true], ['cancel', false]]);
});

test('missing acknowledgement, false/throwing apply and synchronous disposal cannot invent commit success', () => {
  for (const failure of ['missing-ack', 'false', 'throw', 'dispose']) {
    const h = harness(), before = [...h.records], op = h.operation(), token = h.controller.begin('opacity', 'input', op);
    if (failure === 'dispose') h.onPublish(() => h.controller.dispose());else h.failApply(failure);
    assert.equal(h.controller.preview(token, { kind: 'value', value: 22 }, op), false);
    assert.equal(h.controller.finish(token, 'commit', op), false);
    if (failure !== 'missing-ack') assert.deepEqual([...h.records], before);
    else assert.equal(h.controller.result(token).status, 'released', 'unacknowledged replacements cannot be overwritten');
    if (failure === 'dispose') assert.equal(h.controller.begin('opacity', 'input', h.operation()), null);
  }
});

test('target/value/token acceptance is exact and only the last completed result is retained', () => {
  const h = harness(), op = h.operation();
  assert.equal(h.controller.begin('width', 'input', op), null);
  assert.equal(h.controller.begin('opacity', 'pointer', op), null);
  assert.equal(h.controller.begin('opacity', 'input', { ...op, pageRevision: undefined }), null);
  h.beforeCapture(false);assert.equal(h.controller.begin('opacity', 'input', op), null);h.beforeCapture(true);
  const first = h.controller.begin('opacity', 'input', op);
  assert.equal(h.controller.preview(first, { kind: 'delta', value: 5 }, op), false);
  assert.equal(h.controller.preview(first, { kind: 'value', value: NaN }, op), false);
  assert.equal(h.controller.preview('not-the-token', { kind: 'value', value: 5 }, op), false);
  assert.equal(h.controller.finish('not-the-token', 'cancel', op), false);
  const second = h.controller.begin('smoothing', 'range', op);
  assert.equal(h.controller.result(first).status, 'unchanged');
  assert.equal(h.controller.finish(second, 'cancel', op), false);
  assert.equal(h.controller.result(first), null);assert.equal(h.controller.result(second).status, 'unchanged');
  assert.ok(Object.isFrozen(h.controller.result(second)));
});


test('failed or throwing preparation is rejected, distinct from normalized no-write, without history', () => {
  for (const failure of ['false', 'throw']) {
    const h = harness(), before = [...h.records], op = h.operation(), token = h.controller.begin('opacity', 'input', op);
    h.failPrepare(failure);
    assert.equal(h.controller.preview(token, { kind: 'value', value: 10 }, op), false);
    assert.equal(h.controller.result(token).status, 'rejected');
    assert.equal(h.controller.result(token).wrote, false);
    assert.deepEqual([...h.records], before);assert.equal(h.history.length, 0);
    assert.equal(h.calls.some(call => call[0] === 'apply'), false);
    assert.deepEqual(h.errors, failure === 'throw' ? ['prepare failed'] : []);
  }
});

test('reentrant prepare completion defers and cannot fabricate a write or terminal commit', () => {
  const h = harness(), op = h.operation(), token = h.controller.begin('opacity', 'input', op);
  h.onPrepare(() => {
    assert.equal(h.controller.finish(token, 'commit', op), false);
    assert.equal(h.controller.result(token).status, 'deferred');
  });
  assert.equal(h.controller.preview(token, { kind: 'value', value: 30 }, op), false);
  assert.equal(h.controller.result(token).status, 'unchanged');
  assert.equal(h.history.length, 0);
  assert.equal(h.calls.some(call => call[0] === 'apply'), false);
  assert.deepEqual(h.calls.filter(call => call[0] === 'terminal').map(call => call[1]), ['cancel']);
});

test('capture failure reports only to its still-current context and starts no native session', () => {
  for (const retired of [false, true]) {
    const h = harness(), op = h.operation();
    h.onCapture(() => {
      if (retired) h.setScope({ pageRevision: 2 });
      throw Error('capture failed');
    });
    assert.equal(h.controller.begin('opacity', 'input', op), null);
    assert.deepEqual(h.errors, retired ? [] : ['capture failed']);
    assert.equal(h.history.length, 0);
  }
});
