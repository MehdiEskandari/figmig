import assert from 'node:assert/strict';
import test from 'node:test';
import { createSelectionColorsNativeHarness, paletteKey } from './selection-colors-native-test-support.mjs';

test('private section receipts project primitives without exposing records or handing off after a structural change', () => {
  const h = createSelectionColorsNativeHarness(), before = h.records();
  assert.deepEqual(h.receipts.read(h.sectionToken), { key: paletteKey, color: 'rgba(18, 52, 86, 0.6)' });
  assert.equal(h.projections(), 1);
  h.structure();
  assert.equal(h.receipts.row(h.sectionToken, paletteKey), null);
  assert.equal(h.receipts.read(h.sectionToken), null);assert.equal(h.projections(), 1);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
});

test('observed context ABA permanently retires the displayed receipt', () => {
  for (const key of ['actorKey', 'pageId', 'selectionKey', 'routeKey', 'generation', 'permissionEpoch', 'editorEpoch', 'editable']) {
    const h = createSelectionColorsNativeHarness(), original = h.scope[key];
    h.scope[key] = typeof original === 'number' ? original + 1 : typeof original === 'boolean' ? !original : `${original}-foreign`;
    assert.equal(h.receipts.isCurrent(h.sectionToken), false, key);
    h.scope[key] = original;
    assert.equal(h.receipts.isCurrent(h.sectionToken), false, `${key} must not resurrect after A->B->A`);
    assert.equal(h.begin('hex'), null);assert.equal(h.count(), 0);
  }
});

test('an unpainted structural dependency remains guarded even when projection does not display its record', () => {
  const h = createSelectionColorsNativeHarness();
  const hidden = { ...structuredClone(h.documents.get('shape')), id: 'hidden', visible: false, fills: [], privateMetadata: { keep: true } };
  h.documents.set(hidden.id, hidden);h.env.nodes.push(hidden);h.trace('document', hidden.id);
  const token = h.receipts.capture();assert.ok(token);
  assert.ok(h.receipts.read(token));
  h.env.syncNodeRecord(hidden.id, { ...hidden, privateMetadata: { successor: true } });
  assert.equal(h.receipts.row(token, paletteKey), null, 'first intent must not recapture over a hidden descendant replacement');
  assert.equal(h.count(), 0);
});

test('reprojection cannot add a new source to the original displayed authority', () => {
  const h = createSelectionColorsNativeHarness();
  const additional = { ...structuredClone(h.documents.get('shape')), id: 'new-unpublished', fills: [] };
  h.documents.set(additional.id, additional);h.env.nodes.push(additional);h.trace('document', additional.id);
  h.receipts.invalidateProjection();
  assert.equal(h.receipts.read(h.sectionToken), null);
  assert.equal(h.receipts.isCurrent(h.sectionToken), false);
  assert.equal(h.count(), 0);
});

test('native complete install rebases only acknowledged declared records before publication; no source widening', () => {
  const h = createSelectionColorsNativeHarness(), before = h.records();
  const next = { ...structuredClone(h.documents.get('shape')), fills: [{ type: 'SOLID', color: '#112233', opacity: .25 }] };
  let acknowledged = false;
  const operation = { isCurrent: () => h.receipts.isCurrent(h.sectionToken), willWrite: () => true };
  const plan = h.native.prepare(new Map([['shape', next]]), new Map(), operation);
  assert.ok(plan);
  const install = h.receipts.wrapInstall(h.native.install);
  assert.equal(install(plan, { ...operation, deferPublication: true, acknowledge() {
    assert.equal(h.documents.get('shape'), plan.changes[0].record);
    assert.equal(h.receipts.isCurrent(h.sectionToken), true);
    acknowledged = true;return true;
  } }), true);
  assert.equal(acknowledged, true);
  assert.equal(h.receipts.isCurrent(h.sectionToken), true);
  assert.equal(h.receipts.read(h.sectionToken).color, 'rgba(17, 34, 51, 0.25)');
  assert.notDeepEqual(h.records(), before);
  assert.equal(h.count(), 0, 'the receipt does not create history or publish a record');
  const foreign = { ...structuredClone(next), id: 'outside-cohort' };
  h.documents.set(foreign.id, foreign);h.env.nodes.push(foreign);
  const widened = h.native.prepare(new Map([[foreign.id, { ...foreign, width: 301 }]]), new Map(), operation);
  assert.ok(widened);
  assert.equal(install(widened, { ...operation, acknowledge: () => assert.fail('unpublished source must never be acknowledged') }), false);
  assert.equal(h.documents.get(foreign.id), foreign);
});

test('a staged silent native installation cannot expose partial rows, project a view or recapture its section', () => {
  const h = createSelectionColorsNativeHarness();
  const operation = { isCurrent: () => h.receipts.isCurrent(h.sectionToken), willWrite: () => true };
  const next = { ...structuredClone(h.documents.get('shape')), fills: [{ type: 'SOLID', color: '#ABCDEF', opacity: .5 }] };
  const plan = h.native.prepare(new Map([['shape', next]]), new Map(), operation);assert.ok(plan);
  const projections = h.projections();let observed = false;
  assert.equal(h.receipts.wrapInstall(h.native.install)(plan, { ...operation, deferPublication: true,
    beforeAcknowledge() {
      observed = true;
      assert.equal(operation.isCurrent(), true, 'only the staged writer may check old/planned sources');
      assert.equal(h.receipts.read(h.sectionToken), null);
      assert.equal(h.receipts.surface(h.sectionToken), null);
      assert.equal(h.receipts.row(h.sectionToken, paletteKey), null);
      assert.equal(h.receipts.capture(), null, 'do not replace this lease during an unfinished batch');
    }, acknowledge: () => true }), true);
  assert.equal(observed, true);assert.equal(h.projections(), projections);
  assert.equal(h.receipts.read(h.sectionToken).color, 'rgba(171, 205, 239, 0.5)');
  assert.equal(h.receipts.isCurrent(h.sectionToken), true);
});

test('a reentrant acknowledged edit during projection cannot publish the earlier scalar snapshot', () => {
  const h = createSelectionColorsNativeHarness(), session = h.begin('hex');assert.ok(session);
  h.onProject(() => { h.onProject(null);assert.equal(h.preview(session, 'ABCDEF').accepted, true); });
  assert.equal(h.receipts.read(h.sectionToken), null, 'the old view belongs to the pre-write revision');
  assert.equal(h.receipts.isCurrent(h.sectionToken), true, 'the exact owned write still retains its native authority');
  assert.equal(h.receipts.read(h.sectionToken).color, 'rgba(171, 205, 239, 0.6)');
  assert.equal(h.finish(session, 'ABCDEF', 'escape').status, 'cancelled');
});

test('false or premature installation acknowledgement never fabricates a receipt rebase', () => {
  for (const premature of [false, true]) {
    const h = createSelectionColorsNativeHarness(), before = h.records();
    const next = { ...structuredClone(h.documents.get('shape')), width: 302 };
    const operation = { isCurrent: () => h.receipts.isCurrent(h.sectionToken), willWrite: () => true };
    const plan = h.native.prepare(new Map([['shape', next]]), new Map(), operation);assert.ok(plan);
    let acknowledgements = 0;
    const install = h.receipts.wrapInstall(premature ? (_plan, options) => options.acknowledge() : h.native.install);
    assert.equal(install(plan, { ...operation, deferPublication: true, acknowledge() { acknowledgements++;return false; } }), false);
    assert.equal(acknowledgements, premature ? 0 : 1);
    assert.equal(h.receipts.isCurrent(h.sectionToken), false);
    if (premature) assert.deepEqual(h.records(), before, 'an early ACK cannot install a record');
    else {
      assert.equal(h.documents.get('shape'), plan.changes[0].record,
        'the native silent installer does not restore on rejected ACK; the receipt must not invent that authority');
      assert.deepEqual(h.records().locals, before.locals);
    }
    assert.equal(h.count(), 0);
    assert.equal(h.calls.begin.length, 0);assert.equal(h.calls.persist.length, 0);
  }
});
