import assert from 'node:assert/strict';
import test from 'node:test';
import { createSelectionColorsNativeHarness, paletteKey } from './selection-colors-native-test-support.mjs';

test('captured palette hex previews preserve authored complete document/local records; Escape cancels both owners', () => {
  const h = createSelectionColorsNativeHarness(), before = h.records(), session = h.begin('hex');
  assert.ok(session, h.calls.reports.map(String).join('\n'));
  assert.equal(session.value, '123456');
  assert.deepEqual(h.preview(session, 'ABCDEF'), { accepted: true, valid: true });
  assert.notDeepEqual(h.records(), before);
  for (const record of [...h.records().documents, ...h.records().locals]) {
    assert.equal(record.fills[0].color, 'rgba(171, 205, 239, 1)');
    assert.equal(record.fills[0].opacity, .6);
  }
  assert.equal(h.receipts.isCurrent(h.sectionToken), true, 'only exact own writes rebase the displayed section');
  assert.equal(h.finish(session, 'ABCDEF', 'escape').status, 'cancelled');
  assert.deepEqual(h.records(), before);
  assert.equal(h.count(), 0);
  assert.equal(h.receipts.read(h.sectionToken).color, 'rgba(18, 52, 86, 0.6)');
  assert.equal(h.calls.reports.length, 0);
});

test('three-character inline draft previews no records, then native terminal creates one compact Undo/Redo transaction', () => {
  const h = createSelectionColorsNativeHarness(), before = h.records(), session = h.begin('hex');
  assert.ok(session);
  assert.deepEqual(h.preview(session, 'A1B'), { accepted: true, valid: false });
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  assert.equal(h.finish(session, 'A1B', 'enter').status, 'committed');
  const after = h.records();
  assert.equal(h.count(), 1);
  assert.equal(h.localHistory.undo[0].label, 'selection color');
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.equal(h.receipts.isCurrent(h.sectionToken), false, 'history replacement retires the former publication');
});

test('captured opacity uses native arrow/Shift stepping, cancels on Escape and commits only accepted previews on invalid blur', () => {
  const h = createSelectionColorsNativeHarness(), before = h.records();
  const cancelled = h.begin('opacity');assert.ok(cancelled);assert.equal(cancelled.value, '60');
  assert.deepEqual(h.fields.step(cancelled.sessionToken, '60', { key: 'ArrowUp', shiftKey: true }, h.operation()), { draft: '70' });
  assert.equal(h.finish(cancelled, '70', 'escape').status, 'cancelled');
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  const committed = h.begin('opacity');assert.ok(committed);
  assert.equal(h.preview(committed, '31.25%').valid, true);
  const after = h.records();
  assert.deepEqual(h.preview(committed, '31.25garbage'), { accepted: true, valid: false });
  assert.equal(h.finish(committed, '31.25garbage', 'blur').status, 'committed');
  assert.deepEqual(h.records(), after);assert.equal(h.count(), 1);
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
});

test('record equality no-op and unopened invalid terminal reserve no history, presentation or persistence', () => {
  for (const field of ['hex', 'opacity']) {
    const h = createSelectionColorsNativeHarness(), before = h.records(), session = h.begin(field);
    assert.ok(session);
    assert.equal(h.preview(session, session.value).accepted, true);
    assert.equal(h.finish(session, 'not valid', 'blur').status, 'unchanged');
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
    assert.equal(h.calls.begin.length, 0);assert.equal(h.calls.persist.length, 0);
  }
});

test('foreign canonical source successor owns its records; an old palette Escape cannot restore or persist it', () => {
  const h = createSelectionColorsNativeHarness(), session = h.begin('hex');assert.ok(session);
  assert.equal(h.preview(session, 'ABCDEF').accepted, true);
  const incoming = { ...structuredClone(h.documents.get('shape')), incoming: { actor: 'remote' },
    fills: [{ type: 'SOLID', color: '#998877', opacity: .125, metadata: ' foreign ' }] };
  h.env.syncNodeRecord('shape', incoming);
  const beforeTerminal = h.records(), history = h.count(), persisted = h.calls.persist.length;
  assert.equal(h.finish(session, 'ABCDEF', 'escape').status, 'released');
  assert.deepEqual(h.records(), beforeTerminal);assert.equal(h.count(), history);assert.equal(h.calls.persist.length, persisted);
  assert.equal(h.receipts.isCurrent(h.sectionToken), false);
});

test('exact displayed token, literal key and complete closure must still match before first field capture', () => {
  const h = createSelectionColorsNativeHarness(), before = h.records();
  assert.equal(h.fields.begin(h.sectionToken, paletteKey.trim(), 'hex', h.operation()), null);
  const attempts = h.capturedRows();
  assert.equal(h.fields.begin(h.sectionToken, paletteKey, 'hex', h.operation('different-section')), null);
  assert.equal(h.capturedRows(), attempts, 'operation/section substitution rejects before native row capture');
  h.env.syncNodeRecord('shape', structuredClone(h.documents.get('shape')));
  assert.equal(h.begin('hex'), null, 'equal JSON with a foreign identity/version is stale');
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.begin.length, 0);
});

test('readonly palette remains inspectable but cannot begin an edit or allocate history', () => {
  const h = createSelectionColorsNativeHarness();h.scope.editable = false;
  const readonly = h.receipts.capture(), before = h.records();assert.ok(readonly);
  assert.ok(h.receipts.read(readonly));
  assert.equal(h.fields.begin(readonly, paletteKey, 'hex', h.operation(readonly)), null);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.calls.begin.length, 0);
});

test('inline hex retains each consumer\'s authored alpha decomposition and full unrelated metadata', () => {
  const h = createSelectionColorsNativeHarness({ setup(h) {
    h.documents.get('shape').fills = [{ type: 'SOLID', color: 'rgba(18, 52, 86, 0.5)', opacity: .4, privatePaint: { keep: [1, ' a '] } }];
    h.state.localObjects[0].fills = [{ type: 'SOLID', color: 'rgba(18, 52, 86, 0.2)', opacity: 1, privatePaint: { local: true } }];
  } });
  const before = h.records(), session = h.begin('hex');assert.ok(session);
  assert.equal(h.preview(session, 'AABBCC').valid, true);
  const expected = structuredClone(before);
  expected.documents[0].fills[0].color = 'rgba(170, 187, 204, 0.5)';
  expected.locals[0].fills[0].color = 'rgba(170, 187, 204, 0.2)';
  assert.deepEqual(h.records(), expected);
  assert.equal(h.finish(session, 'AABBCC', 'enter').status, 'committed');
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), expected);
});

test('gradient inline opacity preserves stops, affine coordinates and complete records while hex remains unavailable', () => {
  const gradient = { type: 'GRADIENT_RADIAL', color: '#123456', opacity: .6,
    transform: [1.234567, -.000123, .123456, .25, 2, .765432],
    gradientStops: [{ id: ' zero ', color: '#010203', position: 0 }, { color: '#FEDCBA', position: 1 }], privatePaint: { keep: true } };
  const h = createSelectionColorsNativeHarness({ setup(h) {
    for (const record of [h.documents.get('shape'), h.state.localObjects[0]]) record.fills = [structuredClone(gradient)];
  } });
  const before = h.records();assert.equal(h.begin('hex'), null);
  const session = h.begin('opacity');assert.ok(session);
  assert.equal(h.preview(session, '27.25').valid, true);
  const expected = structuredClone(before);
  for (const record of [...expected.documents, ...expected.locals]) record.fills[0].opacity = .2725;
  assert.deepEqual(h.records(), expected);
  assert.equal(h.finish(session, '27.25', 'escape').status, 'cancelled');
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
});

test('a locked concrete consumer or bound chip cannot borrow the literal palette inline field permission', () => {
  for (const kind of ['locked', 'style', 'variable']) {
    const h = createSelectionColorsNativeHarness({ setup(h) {
      if (kind === 'locked') h.state.localObjects[0].locked = true;
      if (kind === 'style') h.documents.get('shape').fillStyleRef = { nodeId: ' literal style ' };
      if (kind === 'variable') h.documents.get('shape').fills[0].colorVariableId = ' literal variable ';
    } });
    const before = h.records();
    assert.equal(h.begin('hex'), null, kind);assert.equal(h.begin('opacity'), null, kind);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
    assert.equal(h.calls.begin.length, 0);
  }
});
