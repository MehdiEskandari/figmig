import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { createInspectorPaintCapture } from './viewer-app/inspector-paint-capture.js';
import { createPaintEditorPresentation } from './viewer-app/paint-editor-presentation.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import * as utils from './core/utils.js';
import * as contrast from './viewer-app/color-contrast-utils.js';
import { fontWeightForStyle } from './viewer-app/typography-mutation-utils.js';

const bundle = await build({
  entryPoints: [new URL('./src/features/paint-editor/store.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createPaintEditorStore } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`
);
const nativeSource = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');
const key = (owner, id) => JSON.stringify([owner, id]);
const solid = color => ({ type: 'SOLID', color, opacity: 1, visible: true });
const hex = Object.freeze({ kind: 'field', field: 'hex' });
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

// Use the actual scalar presentation and its native color helpers. Catalogs,
// assets, camera and contrast background are explicit empty/fixed read ports;
// no HTML, browser, renderer or history behavior is claimed by this harness.
function presentation() {
  const env = {
    utils, ...contrast, fontWeightForStyle,
    variableById: new Map(), variableResolver: { resolveColor: () => null },
    variableCollectionRows: () => [], variableLibraries: [], providerFillStyles: [],
    localStyleNodes: () => [], activeVariableModesForNode: () => new Map(),
    isPrimitiveShapeDesignSelection: node => node.type === 'RECTANGLE',
    readPaintCollection: (node, collection) => node[collection] || [],
    styleRefMatchesNode: () => false,
    contrastSelectionNode: node => node, contrastBackgroundColorForNode: () => '#ffffff',
    wcagContrastRatio: contrast.contrastRatio,
    sceneDocumentImageHref: () => '', sceneDocumentVideoHref: () => '',
    currentPageColorSwatches: () => [], shaderPresets: [],
    variablesPreviewDefinitionsUnchanged: () => true,
  };
  for (const name of [
    'rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken', 'rgbaFromParts',
    'rgbaFromPreciseParts', 'rgbToHsv', 'hsvToRgb', 'paintDisplayColor', 'paintPreviewBackground',
    'assetPreviewUrlForPaint', 'videoPreviewUrlForPaint', 'designColorPickerVariantForEditor',
    'gradientStopsForPaint', 'defaultGradientCompanionColor', 'defaultPaintForType', 'roundMetric',
    'imageAdjustmentValues', 'imageAdjustmentFilter', 'imageAdjustmentFilterStyle',
    'imageTransformRotationDegrees', 'normalizeLayoutGuide', 'selectedLayoutGuides',
    'colorContrastRatio', 'paintCssColorWithOpacity',
  ]) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(nativeSource, name)});}`)(env);
  }
  return createPaintEditorPresentation(env);
}

function harness({ mixed = false } = {}) {
  const context = {
    scopeKey: 'manifest:paint-capture-fixture', documentId: '', actorKey: 'actor-a',
    pageId: 'page', selectionKey: '', routeKey: 'design', generation: 0,
    permissionEpoch: 0, editorEpoch: 0, available: true, editable: true,
  };
  let selected = mixed ? [['document', 'same'], ['local', 'same']] : [['document', 'same']];
  context.selectionKey = JSON.stringify(selected);
  const records = new Map();
  for (const owner of ['document', 'local']) {
    records.set(key(owner, 'same'), { owner, id: 'same', version: 0, record: {
      id: 'same', pageId: 'page', type: 'RECTANGLE', kind: owner === 'local' ? 'rectangle' : undefined,
      fills: [solid('#336699'), solid('#aabbcc')], strokes: [solid('#ffffff')],
      custom: { owner, retained: ['unrelated metadata'] },
    } });
  }
  const calls = { resolves: 0, writes: [], reads: [], close: [], finish: [], acknowledgments: [], consume: [], reports: [] };
  const store = createPaintEditorStore({ initialUi: { tab: 'custom', model: 'hex' }, report: error => calls.reports.push(error) });
  const state = () => store.getState();
  const projector = presentation();
  const editors = new Map(), gestures = new Map(), requests = [], observations = [];
  let sequence = 0, latestResolved = [], phase = 'idle', fault = '', afterAck = null;
  let publishDuringInstall = false;
  const readSource = (owner, id) => records.get(key(owner, id));
  const readSlot = (source, slot) => ({
    exists: source.record[slot.collection]?.[slot.index] != null,
    item: source.record[slot.collection]?.[slot.index] ?? null, version: source.version,
  });
  const capture = createInspectorPaintCapture({
    getContext: () => context,
    resolveTarget(request) {
      calls.resolves++;
      latestResolved = selected.map(([owner, id]) => readSource(owner, id));
      return {
        sources: latestResolved,
        slots: latestResolved.map(source => ({ owner: source.owner, id: source.id,
          collection: request.collection, index: request.index, ...readSlot(source, request) })),
      };
    },
    readSource, readSlot, cloneRecord: (_, record) => structuredClone(record),
    canUse: (snapshot, intent) => intent === 'inspect'
      || snapshot.context.editable && snapshot.sources.every(source => !source.record.locked),
    report: error => calls.reports.push(error),
    consume(snapshot, intent, protocol) {
      calls.consume.push(intent.kind);
      if (intent.kind === 'terminal') return protocol.acceptUnchanged();
      if (fault === 'reject') return false;
      const sources = snapshot.sources.map(source => ({ ...source, version: source.version + 1,
        record: { ...source.record, [snapshot.request.collection]: source.record[snapshot.request.collection]
          .map((paint, index) => index === snapshot.request.index ? { ...paint, color: `#${intent.color}` } : paint) },
      }));
      const slots = snapshot.slots.map(slot => ({ ...slot,
        ...readSlot(sources.find(source => source.owner === slot.owner && source.id === slot.id), slot) }));
      if (!protocol.willWrite({ sources, slots })) return false;
      phase = 'installing';
      for (const [index, next] of sources.entries()) {
        if (fault === 'partial' && index > 0) break;
        if (!protocol.isCurrent()) return false;
        records.set(key(next.owner, next.id), next);
        calls.writes.push([next.owner, next.id, snapshot.request.index]);
        if (publishDuringInstall) state().publish(); // Probe the synchronous typed action fence.
      }
      if (fault === 'throw') throw new Error('native install rejected');
      const acknowledged = protocol.acknowledge();
      calls.acknowledgments.push(acknowledged);
      phase = acknowledged ? 'acknowledged' : 'rejected';
      state().publish();
      afterAck?.();
      return fault === 'false-after-ack' ? false : acknowledged;
    },
  });
  const engine = {
    open(target) {
      const token = capture.capture(target);
      if (token) editors.set(token, { target, keys: latestResolved.map(source => [source.owner, source.id]) });
      return token;
    },
    isCurrent: token => capture.isCurrent(token),
    read(token, ui) {
      const descriptor = capture.describe(token), editor = editors.get(token);
      if (!descriptor || !editor) return null;
      calls.reads.push(phase);
      assert.notEqual(phase, 'installing', 'Typed reads cannot inspect an unacknowledged native batch');
      if (!capture.isCurrent(token)) return null;
      const [owner, id] = editor.keys[0];
      return projector.read({ active: true, editable: descriptor.scope.editable,
        node: readSource(owner, id).record, editor: editor.target }, ui);
    },
    close(token, reason) {
      calls.close.push([token, reason]);
      // Native gesture/history cleanup stays behind this port. Record rollback
      // is deliberately not invented here; the capture module never owns it.
      for (const [gesture, entry] of gestures) if (entry.editor === token) {
        calls.finish.push([token, gesture, 'release-on-close']);gestures.delete(gesture);
      }
      capture.release(token);editors.delete(token);
    },
    begin(editor, control, kind, operation) {
      if (!operation.isCurrent()) return null;
      const token = `gesture:${++sequence}`;
      gestures.set(token, { editor, control, kind, wrote: false });
      return { token, value: state().snapshot.color.hex };
    },
    preview(editor, token, value, operation) {
      const gesture = gestures.get(token);
      if (gesture?.editor !== editor || !operation.isCurrent()) return { valid: false, accepted: false };
      const valid = /^[0-9a-f]{6}$/i.test(String(value));
      publishDuringInstall = true;
      let accepted;
      try { accepted = valid && capture.consume(editor, { kind: 'color', color: String(value).toUpperCase() }); }
      finally { publishDuringInstall = false; }
      gesture.wrote ||= accepted;
      phase = 'idle';
      return { valid, accepted };
    },
    finish(editor, token, reason, operation) {
      const gesture = gestures.get(token);gestures.delete(token);
      calls.finish.push([editor, token, reason]);
      if (!gesture || !operation.isCurrent()) return { status: 'released', accepted: false };
      const accepted = capture.consume(editor, { kind: 'terminal' });
      return { status: accepted ? gesture.wrote ? 'committed' : 'unchanged' : 'rejected', accepted };
    },
    execute(editor, command, operation) {
      if (!operation.isCurrent() || command.kind !== 'swatch') return false;
      publishDuringInstall = true;
      let accepted;
      try { accepted = capture.consume(editor, { kind: 'color', color: command.color }); }
      finally { publishDuringInstall = false; }
      phase = 'idle';return accepted;
    },
    request(editor, request, operation) {
      const ticket = capture.checkpoint(editor), signal = ticket && capture.signal(ticket);
      if (!ticket || !signal) return Promise.resolve(false);
      const wait = deferred(), job = { ticket, signal, operation, ...wait };
      requests.push(job);
      return wait.promise.then(color => {
        // The async native boundary pins both UI request intent and exact
        // accepted capture revision. Neither token can substitute for the other.
        if (!operation.isCurrent() || !capture.isCurrent(ticket)) { capture.release(ticket);return false; }
        // Native async and external ports publish only after the complete batch
        // is acknowledged; they run outside the store's synchronous action fence.
        const accepted = capture.consume(ticket, { kind: 'color', color });
        phase = 'idle';return accepted;
      });
    },
  };
  store.subscribe(current => {
    if (current.snapshot) observations.push({ phase, hex: current.snapshot.color.hex, token: current.editorToken });
  });
  state().connect(engine);
  return {
    state, store, capture, context, records, calls, requests, observations,
    open: (index = 0) => state().open({ collection: 'fills', index }),
    record: (owner = 'document') => readSource(owner, 'same').record,
    fault(value) { fault = value; }, afterAck(value) { afterAck = value; },
    select(value) { selected = value;context.selectionKey = JSON.stringify(value);context.generation++; },
    replace(owner = 'document') {
      const previous = readSource(owner, 'same');
      records.set(key(owner, 'same'), { ...previous, record: structuredClone(previous.record) });
    },
    nativeColor(editor, color) { const result = capture.consume(editor, { kind: 'color', color });phase = 'idle';return result; },
  };
}

test('real capture acknowledgment keeps the same editor/slot through repeated typed previews', () => {
  const h = harness();
  assert.equal(h.open(), true);
  const editor = h.state().editorToken, initial = structuredClone(h.record()), initialReads = h.calls.reads.length;
  assert.equal(h.state().begin(hex), true);
  for (const value of ['E6A44A', 'AB78C8']) {
    assert.equal(h.state().setDraft(value), true);
    assert.equal(h.state().snapshot.color.hex, value);
    assert.equal(h.state().edit.draft, value);
    assert.equal(h.state().editorToken, editor);
    assert.equal(h.capture.isCurrent(editor), true);
  }
  assert.equal(h.calls.reads.length - initialReads, 2, 'One complete read per acknowledged preview');
  assert.deepEqual(h.calls.acknowledgments, [true, true]);
  assert.deepEqual(h.record(), { ...initial, fills: [{ ...initial.fills[0], color: '#AB78C8' }, initial.fills[1]] });
  assert.deepEqual(h.state().finish('enter'), { status: 'committed', accepted: true });
  assert.equal(h.state().edit, null);
  assert.equal(h.calls.resolves, 1, 'Continuation never resolves the current selection again');
  assert.ok(h.calls.reads.every(phase => phase !== 'installing'));
  assert.deepEqual(h.calls.reports, []);
});

for (const retirement of ['record', 'selection-aba', 'permission-aba', 'page-aba']) {
  test(`real ${retirement} retires an unsent typed draft and exact captured gesture`, () => {
    const h = harness();h.open();h.state().begin(hex);h.state().setDraft('partial', true);
    const editor = h.state().editorToken, before = structuredClone(h.record());
    if (retirement === 'record') h.replace();
    if (retirement === 'selection-aba') { h.select([['local', 'same']]);h.select([['document', 'same']]); }
    if (retirement === 'permission-aba') { h.context.editable = false;h.context.permissionEpoch++;h.context.editable = true;h.context.permissionEpoch++; }
    if (retirement === 'page-aba') { h.context.pageId = 'other';h.context.generation++;h.context.pageId = 'page';h.context.generation++; }
    h.state().publish();
    assert.equal(h.state().snapshot, null);assert.equal(h.state().edit, null);
    assert.equal(h.state().setDraft('FFFFFF'), false);
    assert.equal(h.capture.isCurrent(editor), false);
    assert.deepEqual(h.record(), before);assert.equal(h.calls.writes.length, 0);
    assert.deepEqual(h.calls.close.at(-1), [editor, 'retire']);
    assert.equal(h.calls.finish.at(-1)[2], 'release-on-close');
    assert.deepEqual(h.calls.reports, []);
  });
}

test('same raw ID and source index in another owner cannot accept the old request or clear the new request', async () => {
  const h = harness();h.open();
  const oldToken = h.state().editorToken, oldResult = h.state().request({ kind: 'eyedropper' });
  const old = h.requests[0], doc = structuredClone(h.record());
  h.select([['local', 'same']]);assert.equal(h.open(), true);
  const newToken = h.state().editorToken, freshResult = h.state().request({ kind: 'eyedropper' });
  assert.notEqual(oldToken, newToken);assert.equal(old.signal.aborted, true);
  assert.equal(old.operation.signal.aborted, true);
  old.resolve('FF0000');assert.equal(await oldResult, false);
  assert.equal(h.state().editorToken, newToken);assert.equal(h.state().pending, 'eyedropper');
  assert.deepEqual(h.record(), doc);assert.equal(h.calls.writes.length, 0);
  h.requests[1].resolve('00FF00');assert.equal(await freshResult, true);
  assert.equal(h.record('local').fills[0].color, '#00FF00');assert.deepEqual(h.record(), doc);
  assert.equal(h.state().snapshot.color.hex, '00FF00');assert.equal(h.state().pending, null);
  assert.deepEqual(h.calls.reports, []);
});

test('native acknowledgment retires a pending async checkpoint even while the editor UI scope remains current', async () => {
  const h = harness();h.open();const editor = h.state().editorToken;
  const result = h.state().request({ kind: 'eyedropper' }), job = h.requests[0];
  // A separate native ingress can publish an accepted edit without changing the
  // selected owner or UI editor. Its revision invalidates the awaited checkpoint.
  assert.equal(h.nativeColor(editor, 'AABBCC'), true);
  assert.equal(h.capture.isCurrent(editor), true);assert.equal(job.operation.isCurrent(), true);
  assert.equal(job.signal.aborted, true);assert.equal(job.operation.signal.aborted, false);
  job.resolve('FF0000');assert.equal(await result, false);
  assert.equal(h.record().fills[0].color, '#AABBCC');assert.equal(h.calls.writes.length, 1);
  assert.equal(h.state().snapshot.color.hex, 'AABBCC');assert.equal(h.state().pending, null);
  assert.deepEqual(h.calls.reports, []);
});

for (const fault of ['reject', 'partial', 'false-after-ack', 'throw']) {
  test(`failed native ${fault} never publishes partial success through the real typed store`, () => {
    const h = harness({ mixed: true });h.open();h.state().begin(hex);
    h.observations.length = 0;h.fault(fault);
    assert.equal(h.state().setDraft('FF0000'), false);
    assert.equal(h.state().snapshot, null);assert.equal(h.state().editorToken, null);assert.equal(h.state().edit, null);
    assert.ok(h.observations.every(view => view.hex === '336699'), 'No failed candidate color reaches the typed snapshot');
    if (fault === 'reject') assert.equal(h.calls.writes.length, 0);
    if (fault === 'partial') {
      assert.equal(h.calls.writes.length, 1);
      assert.deepEqual(h.calls.acknowledgments, [false]);
      assert.equal(h.record('local').fills[0].color, '#336699');
    }
    // Capture truthfully retires a partial installation. Native transaction
    // recovery is a separate mandatory port, not synthetic rollback in the UI.
    assert.equal(h.calls.close.at(-1)[1], 'retire');
    assert.deepEqual(h.calls.reports.map(error => error.message), fault === 'throw' ? ['native install rejected'] : []);
  });
}

test('reentrant selection replacement after acknowledgment cannot publish the old editor result', () => {
  const h = harness();h.open();h.state().begin(hex);
  h.observations.length = 0;
  h.afterAck(() => h.select([['local', 'same']]));
  assert.equal(h.state().setDraft('FF0000'), false);
  assert.deepEqual(h.calls.acknowledgments, [true]);
  assert.equal(h.state().snapshot, null);assert.equal(h.state().editorToken, null);
  assert.ok(h.observations.every(view => view.hex === '336699'));
  assert.equal(h.record('local').fills[0].color, '#336699');
  assert.deepEqual(h.calls.reports, []);
});

test('capture descriptor and actual typed snapshot never contain native source or slot records', () => {
  const h = harness({ mixed: true });h.open();
  const descriptor = h.capture.describe(h.state().editorToken), snapshot = h.state().snapshot;
  assert.deepEqual(JSON.parse(JSON.stringify(descriptor)), descriptor);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);
  const forbidden = new Set([h.record(), h.record('local'), h.record().fills, ...h.record().fills]);
  const walk = value => {
    assert.equal(forbidden.has(value), false);
    if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(descriptor);walk(snapshot);walk(h.state().edit);walk(h.state().ui);
  assert.equal(descriptor.sourceCount, 2);assert.equal(descriptor.slotCount, 2);
  assert.deepEqual(h.calls.reports, []);
});
