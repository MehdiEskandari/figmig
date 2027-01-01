import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { createPaintEditorEngine } from './paint-editor-engine.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { createPaintEditorAuxiliaryPlan } from './paint-editor-auxiliary-plan.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { applyTypographyDraftToLocalTextRecord, fontWeightForStyle } from './typography-mutation-utils.js';
import * as utils from '../core/utils.js';
import * as contrast from './color-contrast-utils.js';

const bundle = await build({ entryPoints: [new URL('../src/features/paint-editor/store.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPaintEditorStore } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const key = (owner, id) => JSON.stringify([owner, id]);
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const solid = color => ({ type: 'SOLID', color, opacity: 1, visible: true, custom: { paint: 'retained' } });
const gradient = () => ({ ...solid('#336699'), type: 'GRADIENT_LINEAR', gradientStops: [
  { position: 0, color: '#123456' }, { position: .5, color: '#ABCDEF' }, { position: 1, color: '#FFFFFF' }],
  gradientHandlePositions: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] });
const hex = Object.freeze({ kind: 'field', field: 'hex' });
const deferred = () => { let resolve;const promise = new Promise(done => { resolve = done; });return { promise, resolve }; };

// Actual native color/local-conversion helpers plus the actual pure planners.
// These tests deliberately inject installation, revision allocation and terminal
// ports: they prove orchestration/acknowledgment, not mounted native history.
function nativeEnvironment(page) {
  const env = { utils, ...contrast, fontWeightForStyle, applyTypographyDraftToLocalTextRecord,
    variableById: new Map(), variableResolver: { resolveColor: () => null }, variableCollectionRows: () => [],
    variableLibraries: [], providerFillStyles: [], localStyleNodes: () => [], activeVariableModesForNode: () => new Map(),
    isPrimitiveShapeDesignSelection: node => node.type === 'RECTANGLE', readPaintCollection: (node, collection) => node[collection] || [],
    styleRefMatchesNode: () => false, contrastSelectionNode: node => node, contrastBackgroundColorForNode: () => '#FFFFFF',
    wcagContrastRatio: contrast.contrastRatio, sceneDocumentImageHref: () => '', sceneDocumentVideoHref: () => '',
    currentPageColorSwatches: () => [], shaderPresets: [], variablesPreviewDefinitionsUnchanged: () => true };
  for (const name of ['rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'colorHexToken', 'rgbaFromParts',
    'rgbaFromPreciseParts', 'rgbToHsv', 'hsvToRgb', 'paintDisplayColor', 'paintPreviewBackground',
    'assetPreviewUrlForPaint', 'videoPreviewUrlForPaint', 'designColorPickerVariantForEditor',
    'gradientStopsForPaint', 'defaultGradientCompanionColor', 'defaultPaintForType', 'roundMetric',
    'imageAdjustmentValues', 'imageAdjustmentFilter', 'imageAdjustmentFilterStyle', 'imageTransformRotationDegrees',
    'normalizeLayoutGuide', 'selectedLayoutGuides', 'colorContrastRatio', 'paintCssColorWithOpacity',
    'paintWithGradientStops', 'gradientStopInsertIndex', 'gradientStopColorAtPosition',
    'gradientHandlePositionPoints', 'normalizedGradientHandleTriplet', 'gradientPaintTransformForType',
    'gradientPaintTransformFromHandles', 'gradientPaintTransformFromThreeHandles', 'invertPaintMatrix',
    'transformPaintPoint', 'linearGradientHandleAttrs', 'radialGradientHandleAttrs', 'mediaAdjustmentPatch',
    'clonePaint', 'effectTypeValue', 'effectDefaultColorForType', 'effectSupportsColor', 'normalizeEffectRecord',
    'selectionColorStyleReplacementPaint', 'currentPageStoredBackgroundColor', 'normalizeCanvasPageBackgroundColor',
    'pageBackgroundSyntheticPaint', 'localObjectFromInspectorDraft']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  const locals = createLocalObjectRecordUtils({ state: {}, currentPage: () => page, pageById: new Map([[page.id, page]]),
    sanitizeLocalObjectParentId: value => value, worldRectForItem: record => record,
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: env.rgbaParts });
  return Object.assign(env, locals);
}

function harness({ mixed = false, collection = 'fills', paint = solid('#336699'), selectionStyle = false,
  omitStylePolicy = false, sourceWithoutKeys = false, inspection = null, definition = null, navigation = null } = {}) {
  const context = { scopeKey: 'private-engine-fixture', documentId: '', actorKey: 'actor-a', pageId: 'page',
    selectionKey: mixed ? 'document:same|local:same' : 'document:same', routeKey: 'design', generation: 0,
    permissionEpoch: 0, editorEpoch: 0, available: true, editable: true };
  const page = { id: 'page', name: 'Keep page', backgroundColor: 'rgba(51,102,153,1)', backgroundVisible: true };
  const env = nativeEnvironment(page), records = new Map();
  for (const owner of ['document', 'local']) records.set(key(owner, 'same'), { owner, id: 'same', version: 0, record: {
    id: 'same', pageId: 'page', ...(owner === 'document' ? { type: 'RECTANGLE' } : { kind: 'rectangle' }),
    x: 12.3456, y: 23.4567, width: 100, height: 60, fills: [clone(paint), solid('#AABBCC')], strokes: [solid('#FFFFFF')],
    custom: { owner, keep: [1, 2] },
  } });
  records.set(key('page', 'page'), { owner: 'page', id: 'page', version: 0, record: page });
  records.set(key('tool', 'pen'), { owner: 'tool', id: 'pen', version: 0, record: clone(paint) });
  let selected = mixed ? ['document', 'local'] : ['document'], fault = '', finishFault = '', afterAck = null;
  let phase = 'idle', activeNative = null, metadataReads = 0, denied = false;
  const calls = { publish: [], install: [], begin: [], finish: [], release: [], resolves: 0,
    planOptions: [], requests: [], disposal: [], reports: [], commands: [] };
  const store = createPaintEditorStore({ initialUi: { tab: 'custom', model: 'hex' }, report: error => calls.reports.push(error) });
  const state = () => store.getState();
  const get = (owner, id) => records.get(key(owner, id));
  const readSource = (owner, id) => {
    const record = get(owner, id);
    return sourceWithoutKeys && record ? { record: record.record, version: record.version } : record;
  };
  const readSlot = (source, slot) => {
    assert.ok(source?.record, 'Captured owner-qualified source is passed to slot reader');
    const item = slot.collection === 'pageBackground' ? source.record.backgroundColor : slot.collection === 'drawColor' ? source.record : source.record[slot.collection]?.[slot.index] ?? null;
    return { exists: item !== null, item, version: source.version };
  };
  const native = { ...env, readSource, readSlot, clamp: utils.clamp, projectLocal: env.inspectorNodeForLocalObject };
  const recordPlan = createInspectorPaintRecordPlan(native);
  const auxiliaryPlan = createPaintEditorAuxiliaryPlan({ ...native, equivalent: documentRecordsEquivalent,
    parseColorString: utils.parseColorString, readDrawDefaults: () => ({ color: '#336699', opacity: 1, defaultInkColor: '#000000' }) });
  const values = createPaintEditorValues(env), projector = createPaintEditorPresentation(env);
  function install(snapshot, plan, protocol, lifecycle) {
    calls.install.push(lifecycle);
    if (fault === 'reject') return false;
    const changes = plan.changes || [{ owner: plan.owner, id: plan.id, record: plan.kind === 'patch' ? plan.previousRecord : plan.nextRecord }];
    const nextSources = changes.map(change => ({ owner: change.owner, id: change.id, record: change.record,
      version: get(change.owner, change.id).version + 1 }));
    const nextSlots = snapshot.slots.filter(slot => nextSources.some(next => next.owner === slot.owner && next.id === slot.id)).map(slot => {
      const next = nextSources.find(entry => entry.owner === slot.owner && entry.id === slot.id);
      return { ...slot, ...(plan.kind === 'patch' ? { exists: true, item: plan.nextSlot, version: next.version } : readSlot(next, slot)) };
    });
    if (!protocol.willWrite({ sources: nextSources, slots: nextSlots })) return false;
    phase = 'installing';
    for (const [index, next] of nextSources.entries()) {
      if (fault === 'partial' && index > 0) break;
      if (!protocol.isCurrent()) return false;
      if (plan.kind === 'patch') Object.assign(next.record, plan.fields);
      records.set(key(next.owner, next.id), next);
    }
    if (fault === 'throw') throw new Error('install failed');
    const accepted = protocol.acknowledge();phase = accepted ? 'acknowledged' : 'rejected';
    if (activeNative && accepted) activeNative.wrote = true;
    afterAck?.();
    return fault === 'false-after-ack' ? false : accepted;
  }
  const ports = {
    values,
    ...(definition ? { definition } : {}),
    ...(navigation ? { navigation } : {}),
    capture: {
      getContext: () => context,
      resolveTarget(request) {
        calls.resolves++;
        const sources = request.collection === 'pageBackground' ? [get('page', 'page')] : request.collection === 'drawColor' ? [get('tool', 'pen')] : selected.map(owner => get(owner, 'same'));
        if (request.collection === 'selectionColors') metadataReads++;
        return { sources, slots: sources.flatMap(source => {
          const indices = request.collection === 'selectionColors' && selectionStyle ? source.record.fills.map((_, index) => index) : [request.index];
          return indices.map(index => ({ owner: source.owner, id: source.id, index,
            collection: request.collection === 'selectionColors' ? 'fills' : request.collection,
            ...readSlot(source, { collection: request.collection === 'selectionColors' ? 'fills' : request.collection, index }) }));
        }), ...(request.collection === 'selectionColors' && !omitStylePolicy ? { selectionStyle } : {}) };
      },
      readSource, readSlot, cloneRecord: (_, record) => clone(record),
      canUse: (_, intent) => intent === 'inspect' || context.editable && !denied,
      ...(inspection ? { canInspect: inspection } : {}),
      report: error => calls.reports.push(error),
    },
    requestForTarget: target => ({ ...target, ...(target.collection === 'selectionColors' ? { key: 'original-selection-key' } : {}) }),
    readUi: () => state().ui,
    readGradientStop(snapshot, index) {
      // Stable captured backing identity. These authored fixtures are already
      // sorted; the production port owns decoded/synthetic stop normalization.
      const paint = snapshot.slots[0].item;
      return String(paint?.type).startsWith('GRADIENT') ? paint.gradientStops?.[index] ?? null : null;
    },
    project(snapshot, target, ui) {
      assert.notEqual(phase, 'installing');
      for (const entry of snapshot.sources) {
        assert.equal(entry.record, get(entry.owner, entry.id).record, 'Projection only receives current acknowledged source refs');
        assert.equal(entry.version, get(entry.owner, entry.id).version);
      }
      const node = snapshot.sources[0].record;
      const special = target.collection === 'pageBackground';
      const stop = Number.isInteger(target.gradientStopIndex) ? env.gradientStopsForPaint(snapshot.slots[0].item)[target.gradientStopIndex] : null;
      const nested = stop && { ...solid(env.rgbaFromParts({ ...env.rgbaParts(stop.color), a: 1 })), opacity: env.rgbaParts(stop.color).a };
      return projector.read({ active: true, editable: snapshot.context.editable, node,
        editor: target.collection === 'selectionColors' ? { ...target, collection: 'fills' } : target,
        ...(special ? { itemOverride: env.pageBackgroundSyntheticPaint(node) } : target.collection === 'drawColor' ? { itemOverride: snapshot.slots[0].item } : {}),
        ...(nested ? { itemOverride: nested, gradientStopIndex: target.gradientStopIndex,
          variantOverride: { name: 'gradientStop' } } : {}) }, ui);
    },
    planRecords(snapshot, mutate, options) { calls.planOptions.push(options);return recordPlan(snapshot, mutate, options); },
    planAuxiliary: auxiliaryPlan, install,
    begin(snapshot, target, control, kind) {
      const handle = { before: snapshot.sources.map(entry => ({ ...entry })), control, target, kind, wrote: false };
      activeNative = handle;calls.begin.push(handle);
      return { handle, value: control.kind === 'gradient-field' ? String(env.gradientStopsForPaint(snapshot.slots[0].item)[control.stopIndex].position * 100)
        : state().snapshot?.color.hex || '' };
    },
    finish(snapshot, handle, reason, protocol) {
      calls.finish.push([handle, reason]);
      if (finishFault === 'throw') throw new Error('terminal failed');
      if (finishFault === 'false') return { status: 'committed', accepted: false };
      if (finishFault === 'no-ack') return { status: 'committed', accepted: true };
      if (reason === 'cancel' || reason === 'pointer-cancel') {
        const changes = handle.before.map(previous => ({ owner: previous.owner, id: previous.id, record: previous.record }));
        if (handle.wrote && !install(snapshot, { changes }, protocol, { kind: 'rollback', handle })) return { status: 'rejected', accepted: false };
        if (!handle.wrote && !protocol.acceptUnchanged()) return { status: 'rejected', accepted: false };
        activeNative = null;return { status: 'cancelled', accepted: true };
      }
      activeNative = null;
      return { status: handle.wrote ? 'committed' : 'unchanged', accepted: protocol.acceptUnchanged() };
    },
    releaseGesture(handle, reason) { calls.release.push([handle, reason]);if (activeNative === handle) activeNative = null; },
    publish(token) { calls.publish.push({ token, phase });phase = 'idle';state().publish(); },
    commands: {},
    request: (snapshot, target, request, operation) => {
      const job = { snapshot, target, request, operation, ...deferred() };calls.requests.push(job);return job.promise;
    },
    commitRequest(snapshot, target, request, prepared, protocol) {
      const plan = recordPlan(snapshot, paint => values.value(paint, hex, prepared.color,
        { collection: target.collection, gradientStopIndex: request.gradientStopIndex }), { isCurrent: protocol.isCurrent });
      return plan && (plan.changed ? install(snapshot, plan, protocol, { kind: 'request', handle: null, request }) : protocol.acceptUnchanged());
    },
    disposeRequest(prepared, outcome) { calls.disposal.push([prepared, outcome]); },
    report: error => calls.reports.push(error),
  };
  const engine = createPaintEditorEngine(ports);state().connect(engine);
  return { state, store, engine, ports, calls, records, context, env,
    open: () => state().open({ collection, index: 0 }), record: (owner = 'document') => get(owner, 'same').record,
    operation: token => ({ editorToken: token, signal: new AbortController().signal, isCurrent: () => engine.isCurrent(token) }),
    metadataReads: () => metadataReads,
    fault: value => { fault = value; }, finishFault: value => { finishFault = value; }, afterAck: callback => { afterAck = callback; },
    deny: () => { denied = true; }, select: owners => { selected = owners;context.selectionKey = owners.join('|');context.generation++; },
    replace: (owner = 'document') => { const before = get(owner, 'same');records.set(key(owner, 'same'), { ...before, record: clone(before.record) }); },
  };
}

test('real store/capture/values/node plan preview mixed same-ID sources, acknowledge then publish, one captured gesture', () => {
  const h = harness({ mixed: true, sourceWithoutKeys: true });assert.equal(h.open(), true);
  const before = ['document', 'local'].map(owner => clone(h.record(owner))), token = h.state().editorToken;
  assert.equal(h.state().begin(hex), true);
  for (const color of ['E6A44A', 'AB78C8']) {
    assert.equal(h.state().setDraft(color), true);
    assert.equal(h.state().snapshot.color.hex, color);assert.equal(h.state().editorToken, token);
    for (const owner of ['document', 'local']) assert.equal(h.env.rgbaToHex(h.record(owner).fills[0].color), `#${color}`);
  }
  assert.equal(h.calls.resolves, 1);assert.equal(h.calls.begin.length, 1);
  assert.ok(h.calls.install.every(entry => entry.handle === h.calls.begin[0] && entry.kind === 'preview'));
  assert.ok(h.calls.publish.every(entry => entry.phase === 'acknowledged'));
  for (const [index, owner] of ['document', 'local'].entries()) {
    const after = clone(h.record(owner));delete after.fills;delete after.fillStyleRef;delete after.fillStyleName;
    const original = before[index];delete original.fills;assert.deepEqual(after, original);
  }
  assert.deepEqual(h.state().finish('enter'), { status: 'committed', accepted: true });
  assert.equal(h.state().edit, null);assert.deepEqual(h.calls.reports, []);
  const json = JSON.stringify({ view: h.state().snapshot, ui: h.state().ui });
  assert.equal(json.includes('"pageId"'), false);assert.equal(json.includes('"record"'), false);
});

test('invalid and IME drafts preserve lease without writes; unchanged release permits the next gesture', () => {
  const h = harness();h.open();h.state().begin(hex);
  assert.equal(h.state().setDraft('partial', true), true);assert.equal(h.calls.install.length, 0);
  assert.equal(h.state().setDraft('not hex'), false);assert.equal(h.state().edit.invalid, true);
  assert.equal(h.engine.isCurrent(h.state().editorToken), true);assert.equal(h.calls.install.length, 0);
  assert.deepEqual(h.state().finish('enter'), { status: 'unchanged', accepted: true });
  assert.equal(h.state().begin({ kind: 'field', field: 'opacity' }), true);
  assert.equal(h.calls.begin.length, 2);assert.equal(h.calls.finish.length, 1);
});

test('same native gesture rollback consumes the accepted lease and preserves unrelated metadata', () => {
  const h = harness({ mixed: true });h.open();const before = ['document', 'local'].map(owner => clone(h.record(owner)));
  h.state().begin(hex);h.state().setDraft('ABCDEF');h.state().setDraft('FEDCBA');
  assert.deepEqual(h.state().finish('cancel'), { status: 'cancelled', accepted: true });
  assert.deepEqual(['document', 'local'].map(owner => h.record(owner)), before);
  assert.equal(h.engine.isCurrent(h.state().editorToken), true);
});

for (const failure of ['false', 'throw', 'no-ack']) test(`terminal ${failure} never invents a successful commit or starts a following command`, () => {
  const h = harness();h.open();h.state().begin(hex);h.state().setDraft('ABCDEF');
  h.finishFault(failure);const count = h.calls.install.length;
  assert.equal(h.state().execute({ kind: 'swatch', color: '#112233', opacity: 1 }), false);
  assert.equal(h.calls.install.length, count);assert.equal(h.calls.release.length, 1);
  assert.equal(h.state().editorToken, null);
});

for (const failure of ['reject', 'partial', 'throw', 'false-after-ack']) test(`native install ${failure} never publishes a partial/failed record plan`, () => {
  const h = harness({ mixed: true });h.open();h.state().begin(hex);h.fault(failure);
  assert.equal(h.state().setDraft('ABCDEF'), false);assert.equal(h.calls.publish.length, 0);
  assert.equal(h.state().editorToken, null);assert.equal(h.calls.release.length, 1);
});

for (const retirement of ['record', 'selection-aba', 'page-aba', 'actor-aba', 'permission-aba']) test(`${retirement} retires the exact unsent edit without writing another target`, () => {
  const h = harness();h.open();h.state().begin(hex);h.state().setDraft('unsent', true);
  const before = clone(h.record());
  if (retirement === 'record') h.replace();
  else if (retirement === 'permission-aba') { h.context.permissionEpoch += 2; }
  else { h.context.generation += 2; }
  h.state().publish();
  assert.equal(h.state().editorToken, null);assert.equal(h.calls.release.length, 1);
  assert.equal(h.calls.install.length, 0);assert.deepEqual(h.record(), before);
});

test('a capability rejection precedes native begin and any history preparation', () => {
  const h = harness();h.open();h.deny();assert.equal(h.state().begin(hex), false);
  assert.equal(h.calls.begin.length, 0);assert.equal(h.calls.install.length, 0);
});

test('wrong gesture token cannot finish the live handle', () => {
  const h = harness();h.open();const token = h.state().editorToken;
  const begun = h.engine.begin(token, hex, 'field', h.operation(token));assert.ok(begun);
  assert.deepEqual(h.engine.finish(token, 'other', 'enter', h.operation(token)), { status: 'rejected', accepted: false });
  assert.equal(h.calls.finish.length, 0);
  assert.deepEqual(h.engine.finish(token, begun.token, 'enter', h.operation(token)), { status: 'unchanged', accepted: true });
});

test('invalid native begin result releases its allocated private handle', () => {
  const h = harness();h.open();const handle = {};
  h.ports.begin = () => ({ handle, value: null });assert.equal(h.state().begin(hex), false);
  assert.deepEqual(h.calls.release, [[handle, 'retire']]);
});

test('gradient field sorting returns accepted UI and control index to the real single store owner', () => {
  const h = harness({ paint: gradient() });h.open();h.state().updateUi({ activeGradientStop: 0, gradientStopColorOpen: 0 });
  assert.equal(h.state().begin({ kind: 'gradient-field', field: 'position', stopIndex: 0 }), true);
  assert.equal(h.state().setDraft('75'), true);
  assert.equal(h.state().edit.control.stopIndex, 1);assert.equal(h.state().ui.activeGradientStop, 1);
  assert.equal(h.state().ui.gradientStopColorOpen, 1);
  assert.equal(h.state().setDraft('90'), true);
  assert.equal(h.record().fills[0].gradientStops[1].color, '#123456');
  assert.equal(h.record().fills[0].gradientStops[1].position, .9);
  assert.equal(h.record().fills[0].gradientStops[0].color, '#ABCDEF');
  h.state().finish('enter');
  assert.equal(h.state().execute({ kind: 'gradient-add', position: .25 }), true);
  assert.equal(h.state().ui.activeGradientStop, 0);assert.equal(h.state().ui.gradientStopColorOpen, null);
  assert.equal(h.record().fills[0].gradientStops.length, 4);
});

test('UI-only gradient selection uses explicit unchanged acknowledgement and never installs records', () => {
  const h = harness({ paint: gradient() });h.open();
  assert.equal(h.state().execute({ kind: 'gradient-select', stopIndex: 2 }), true);
  assert.equal(h.state().ui.activeGradientStop, 2);assert.equal(h.calls.install.length, 0);
  assert.equal(h.state().selectTab('libraries'), true);assert.equal(h.state().ui.tab, 'libraries');
  assert.equal(h.calls.install.length, 0);
});

test('captured style-label-only Selection Colors collapses every stack and keeps original policy after detachment', () => {
  const h = harness({ collection: 'selectionColors', mixed: true, selectionStyle: true });
  assert.equal(h.record().fillStyleRef, undefined);assert.equal(h.open(), true);
  h.state().begin(hex);
  for (const color of ['ABCDEF', 'FEDCBA']) {
    assert.equal(h.state().setDraft(color), true);
    for (const owner of ['document', 'local']) {
      assert.equal(h.record(owner).fills.length, 1);assert.equal(h.env.rgbaToHex(h.record(owner).fills[0].color), `#${color}`);
    }
  }
  assert.equal(h.metadataReads(), 1);assert.equal(h.calls.resolves, 1);
  assert.ok(h.calls.planOptions.every(options => options.selectionStyle === true));
  h.state().finish('enter');assert.equal(h.engine.isCurrent(h.state().editorToken), true);
  assert.equal(harness({ collection: 'selectionColors', omitStylePolicy: true }).open(), false);
});

test('real page auxiliary plan acknowledges in-place identity plus actual allocated version', () => {
  const h = harness({ collection: 'pageBackground' }), entry = h.records.get(key('page', 'page')), identity = entry.record;
  assert.equal(h.open(), true);h.state().begin(hex);assert.equal(h.state().setDraft('ABCDEF'), true);
  assert.equal(h.records.get(key('page', 'page')).record, identity);
  assert.equal(h.records.get(key('page', 'page')).version, 1);
  assert.equal(h.env.rgbaToHex(identity.backgroundColor), '#ABCDEF');assert.equal(identity.name, 'Keep page');
  assert.deepEqual(h.state().finish('enter'), { status: 'committed', accepted: true });
});

test('dedicated command ports require explicit acknowledgement, truthful return, and detached scalar UI', () => {
  const h = harness();h.open();
  h.ports.commands['open-definition'] = (snapshot, target, command, protocol) => {
    h.calls.commands.push([snapshot, target, command]);return { accepted: protocol.acceptUnchanged(), ui: { styleEditorId: command.id } };
  };
  assert.equal(h.state().execute({ kind: 'open-definition', entryType: 'style', id: 'native-style' }), true);
  assert.equal(h.state().ui.styleEditorId, 'native-style');assert.equal(h.calls.commands.length, 1);
  h.ports.commands['create-definition'] = () => ({ accepted: true, ui: { record: h.record() } });
  assert.equal(h.state().execute({ kind: 'create-definition', entryType: 'style' }), false);
  assert.equal(h.state().editorToken, null);
  const missing = harness();missing.open();assert.equal(missing.state().execute({ kind: 'media-reset' }), false);
  assert.equal(missing.calls.install.length, 0);
});

test('post-ack reentrant selection replacement cannot publish or complete into replacement UI', () => {
  const h = harness();h.open();h.state().begin(hex);h.afterAck(() => h.select(['local']));
  assert.equal(h.state().setDraft('ABCDEF'), false);assert.equal(h.calls.publish.length, 0);
  assert.equal(h.state().editorToken, null);assert.equal(h.env.rgbaToHex(h.record().fills[0].color), '#ABCDEF');
  assert.equal(h.record('local').fills[0].color, '#336699');
});

test('async preparation pins a checkpoint before await and commits only through acknowledged real plan', async () => {
  const h = harness();h.open();const task = h.state().request({ kind: 'eyedropper' });
  assert.equal(h.calls.requests.length, 1);assert.equal(h.calls.requests[0].operation.isCurrent(), true);
  h.calls.requests[0].resolve({ color: 'ABCDEF', resource: 'private' });assert.equal(await task, true);
  assert.equal(h.env.rgbaToHex(h.record().fills[0].color), '#ABCDEF');assert.equal(h.calls.publish.length, 1);
  assert.deepEqual(h.calls.disposal[0][1], { accepted: true });
  assert.equal(JSON.stringify(h.state().snapshot).includes('resource'), false);
});

test('late same-index request cannot mutate a newly opened other-owner editor', async () => {
  const h = harness();h.open();const task = h.state().request({ kind: 'eyedropper' }), job = h.calls.requests[0];
  h.select(['local']);assert.equal(h.open(), true);const replacement = h.state().editorToken;
  assert.equal(job.operation.signal.aborted, true);job.resolve({ color: 'ABCDEF' });
  assert.equal(await task, false);assert.equal(h.state().editorToken, replacement);
  assert.equal(h.record('local').fills[0].color, '#336699');assert.equal(h.calls.install.length, 0);
  assert.deepEqual(h.calls.disposal[0][1], { accepted: false });
});

test('another accepted command invalidates the pending native checkpoint even when caller signal stays live', async () => {
  const h = harness();h.open();const token = h.state().editorToken;
  const task = h.engine.request(token, { kind: 'eyedropper' }, h.operation(token));
  assert.equal(h.engine.execute(token, { kind: 'swatch', color: 'E6A44A', opacity: 1 }, h.operation(token)), true, h.calls.reports.map(error => error.stack).join('\n'));
  assert.equal(h.calls.requests[0].operation.signal.aborted, true);
  h.calls.requests[0].resolve({ color: 'ABCDEF' });assert.equal(await task, false);
  assert.equal(h.env.rgbaToHex(h.record().fills[0].color), '#E6A44A');assert.equal(h.calls.install.length, 1);
});

test('nested read uses the same accepted lease and explicit stop intents never borrow an open UI panel target', () => {
  const h = harness({ paint: gradient() });h.open();const token = h.state().editorToken;
  h.state().updateUi({ gradientStopColorOpen: 1 });
  const nested = h.engine.readNested(token, h.state().ui, 1);
  assert.equal(nested.target.gradientStopIndex, 1);assert.equal(nested.color.hex, 'ABCDEF');
  assert.equal(h.engine.readNested(token, h.state().ui, 99), null);
  assert.equal(h.state().editorToken, token);assert.equal(h.calls.resolves, 1);
  assert.equal(h.state().begin({ kind: 'field', field: 'opacity' }), true);
  assert.equal(h.state().setDraft('40'), true);h.state().finish('enter');
  assert.equal(h.record().fills[0].opacity, .4, 'Parent opacity stays parent while a nested panel is visible');
  assert.equal(h.env.rgbaParts(h.record().fills[0].gradientStops[1].color).a, 1);
  assert.equal(h.state().begin({ kind: 'field', field: 'opacity', gradientStopIndex: 1 }), true);
  assert.equal(h.state().setDraft('25'), true);h.state().finish('enter');
  assert.equal(h.record().fills[0].opacity, .4);
  assert.equal(h.env.rgbaParts(h.record().fills[0].gradientStops[1].color).a, .25);
  assert.equal(h.state().editorToken, token);assert.equal(h.calls.resolves, 1);
});

test('explicit nested swatch and held eyedropper preserve stop alpha and captured stop identity', async () => {
  const h = harness({ paint: gradient() });h.open();
  assert.equal(h.state().execute({ kind: 'swatch', color: 'FF0000', opacity: .3, gradientStopIndex: 1 }), true);
  assert.equal(h.env.rgbaToHex(h.record().fills[0].gradientStops[1].color), '#FF0000');
  assert.equal(h.env.rgbaParts(h.record().fills[0].gradientStops[1].color).a, .3);
  const task = h.state().request({ kind: 'eyedropper', gradientStopIndex: 1 });
  h.state().updateUi({ gradientStopColorOpen: 0 });
  h.calls.requests[0].resolve({ color: '00FF00' });assert.equal(await task, true);
  assert.equal(h.env.rgbaToHex(h.record().fills[0].gradientStops[1].color), '#00FF00');
  assert.equal(h.env.rgbaParts(h.record().fills[0].gradientStops[1].color).a, .3);
  assert.equal(h.record().fills[0].gradientStops[0].color, '#123456');
});

test('a deleted/replaced backing stop is rejected before another preview despite unchanged paint/source references', () => {
  const h = harness({ paint: gradient() });h.open();h.state().begin({ ...hex, gradientStopIndex: 1 });
  h.record().fills[0].gradientStops[1] = { position: .5, color: '#FEDCBA' };
  assert.equal(h.state().setDraft('FFFFFF'), false);assert.equal(h.calls.install.length, 0);
  assert.equal(h.record().fills[0].gradientStops[1].color, '#FEDCBA');assert.equal(h.state().editorToken, null);
});

test('own sorted stop movement updates the explicit marker and keeps repeated edits on its original color', () => {
  const h = harness({ paint: gradient() });h.open();
  h.state().begin({ kind: 'gradient-field', field: 'position', stopIndex: 0, gradientStopIndex: 0 });
  assert.equal(h.state().setDraft('75'), true);
  assert.equal(h.state().edit.control.gradientStopIndex, 1);assert.equal(h.state().edit.control.stopIndex, 1);
  assert.equal(h.state().setDraft('25'), true);
  assert.equal(h.state().edit.control.gradientStopIndex, 0);assert.equal(h.state().edit.control.stopIndex, 0);
  assert.equal(h.record().fills[0].gradientStops[0].color, '#123456');
  assert.equal(h.record().fills[0].gradientStops[0].position, .25);
});

test('terminal also rejects a changed nested stop before releasing the matching native handle', () => {
  const h = harness({ paint: gradient() });h.open();h.state().begin({ ...hex, gradientStopIndex: 1 });
  h.record().fills[0].gradientStops.splice(1, 1);
  assert.deepEqual(h.state().finish('enter'), { status: 'rejected', accepted: false });
  assert.equal(h.calls.finish.length, 0);assert.equal(h.calls.release.length, 1);
});

test('mistaken async synchronous ports cannot claim acknowledgment and rejected promises are observed', async () => {
  for (const port of ['begin', 'finish', 'install', 'command']) {
    const h = harness();h.open();
    const failed = () => Promise.reject(new Error(`${port} must be synchronous`));
    if (port === 'command') {
      h.ports.commands['detach-style'] = failed;
      assert.equal(h.state().execute({ kind: 'detach-style' }), false);
    } else if (port === 'begin') {
      h.ports.begin = failed;assert.equal(h.state().begin(hex), false);
    } else {
      h.state().begin(hex);h.ports[port] = failed;
      if (port === 'finish') assert.deepEqual(h.state().finish('enter'), { status: 'rejected', accepted: false });
      else assert.equal(h.state().setDraft('ABCDEF'), false);
    }
    await Promise.resolve();
    assert.equal(h.calls.publish.length, 0);assert.equal(h.state().editorToken, null);
    assert.equal(h.calls.reports.some(error => error.message === `${port} must be synchronous`), true);
  }
});

test('explicitly undefined optional scalar intent fields preserve native default command behavior', () => {
  const h = harness({ paint: gradient() });h.open();
  assert.equal(h.state().execute({ kind: 'gradient-add', position: undefined, gradientStopIndex: undefined }), true);
  assert.equal(h.record().fills[0].gradientStops.length, 4);
  assert.equal(h.state().ui.activeGradientStop, 1);
});

test('cancelled native preparation has no resource disposal or publication to invent', async () => {
  const h = harness();h.open();const task = h.state().request({ kind: 'eyedropper' });
  h.calls.requests[0].resolve(false);assert.equal(await task, false);
  assert.equal(h.calls.disposal.length, 0);assert.equal(h.calls.install.length, 0);assert.equal(h.calls.publish.length, 0);
  assert.equal(h.engine.isCurrent(h.state().editorToken), true);
});

test('caller mutation after async start cannot retarget the captured nested request', async () => {
  const h = harness({ paint: gradient() });h.open();
  const request = { kind: 'eyedropper', gradientStopIndex: 1 };
  const task = h.state().request(request);request.gradientStopIndex = 0;
  h.calls.requests[0].resolve({ color: '00FF00' });assert.equal(await task, true);
  assert.equal(h.env.rgbaToHex(h.record().fills[0].gradientStops[1].color), '#00FF00');
  assert.equal(h.record().fills[0].gradientStops[0].color, '#123456');
  assert.equal(Object.isFrozen(h.calls.requests[0].request), true);
});

test('gradient reverse reads nested UI policy before replacement and publishes the reversed stop only after ack', () => {
  const h = harness({ paint: gradient() });h.open();
  h.state().updateUi({ gradientStopColorOpen: 0, activeGradientStop: 0 });
  assert.equal(h.state().execute({ kind: 'gradient-reverse' }), true);
  assert.equal(h.state().ui.gradientStopColorOpen, 2);assert.equal(h.state().ui.activeGradientStop, 2);
  assert.equal(h.record().fills[0].gradientStops[2].color, '#123456');
  assert.equal(h.calls.publish.length, 1);assert.equal(h.calls.publish[0].phase, 'acknowledged');
});

test('async publication promotes only a fully accepted checkpoint and pins its accepted editor revision', async () => {
  const h = harness();h.open();
  let capturedProtocol;
  const commit = h.ports.commitRequest;
  h.ports.commitRequest = (...args) => {
    capturedProtocol = args.at(-1);
    assert.equal(capturedProtocol.isCurrent(), true);
    assert.equal(capturedProtocol.publicationCurrent(), false, 'No publication before installation');
    const accepted = commit(...args);
    assert.equal(accepted, true);
    assert.equal(capturedProtocol.isCurrent(), true, 'Checkpoint still owns the completed silent install');
    assert.equal(capturedProtocol.publicationCurrent(), false, 'ACK alone is not enclosing consume acceptance');
    return accepted;
  };
  const publish = h.ports.publish;
  h.ports.publish = token => {
    assert.equal(capturedProtocol.isCurrent(), false, 'Consumed request checkpoint is retired');
    assert.equal(capturedProtocol.publicationCurrent(), true, 'Only the accepted editor revision owns publication');
    publish(token);
  };
  const pending = h.state().request({ kind: 'eyedropper' });
  h.calls.requests[0].resolve({ color: 'ABCDEF' });
  assert.equal(await pending, true);
  assert.equal(capturedProtocol.publicationCurrent(), true);
  h.ports.publish = publish;
  assert.equal(h.state().begin(hex), true, 'A later accepted operation advances the publication owner');
  assert.equal(capturedProtocol.publicationCurrent(), false);
  assert.equal(h.engine.isCurrent(h.state().editorToken), true, 'The current editor itself remains valid');
});

for (const fault of ['reject', 'partial', 'throw', 'false-after-ack']) {
  test(`async ${fault} installation never promotes a postconsume publication guard`, async () => {
    const h = harness({ mixed: true });h.open();h.fault(fault);
    let capturedProtocol;
    const commit = h.ports.commitRequest;
    h.ports.commitRequest = (...args) => { capturedProtocol = args.at(-1);return commit(...args); };
    const pending = h.state().request({ kind: 'eyedropper' });
    h.calls.requests[0].resolve({ color: 'ABCDEF' });
    assert.equal(await pending, false);
    assert.equal(capturedProtocol.publicationCurrent(), false);
    assert.equal(h.calls.publish.length, 0);
    assert.equal(h.state().editorToken, null);
  });
}

test('accepted async publication guard rejects foreign same-ID record replacement', async () => {
  const h = harness();h.open();
  let capturedProtocol;
  const commit = h.ports.commitRequest;
  h.ports.commitRequest = (...args) => { capturedProtocol = args.at(-1);return commit(...args); };
  const pending = h.state().request({ kind: 'eyedropper' });
  h.calls.requests[0].resolve({ color: 'ABCDEF' });
  assert.equal(await pending, true);
  assert.equal(capturedProtocol.publicationCurrent(), true);
  h.replace();
  assert.equal(capturedProtocol.publicationCurrent(), false);
});

test('engine inspection passes only the null-prototype read protocol to dedicated native provider commands', () => {
  let permitted = 0, nativeProtocol;
  const h = harness({ inspection: (_snapshot, intent) => { permitted++;return intent.command === 'select-tab' || intent.command === 'open-definition'; } });
  h.context.editable = false;
  h.ports.commands['open-definition'] = (_snapshot, _target, command, protocol) => {
    nativeProtocol = protocol;
    assert.equal(Object.getPrototypeOf(protocol), null);
    assert.deepEqual(Object.keys(protocol).sort(), ['acceptUnchanged', 'isCurrent']);
    assert.equal(protocol.willWrite, undefined);assert.equal(protocol.install, undefined);
    return { accepted: protocol.acceptUnchanged(), ui: { providerStyleViewerId: command.id } };
  };
  assert.equal(h.open(), true);const before = clone(h.record());
  try {
    Object.defineProperty(Object.prototype, 'willWrite', { configurable: true, get() { assert.fail('Inherited writer must be inaccessible'); } });
    Object.defineProperty(Object.prototype, 'install', { configurable: true, get() { assert.fail('Inherited installer must be inaccessible'); } });
    assert.equal(h.state().execute({ kind: 'open-definition', entryType: 'style', id: 'captured-provider' }), true);
  } finally { delete Object.prototype.willWrite;delete Object.prototype.install; }
  assert.equal(h.state().ui.providerStyleViewerId, 'captured-provider');
  assert.equal(nativeProtocol.isCurrent(), false);assert.equal(nativeProtocol.acceptUnchanged(), false);
  assert.equal(h.state().execute({ kind: 'select-tab', tab: 'libraries' }), true);
  assert.equal(h.state().ui.tab, 'libraries');assert.ok(permitted >= 4);
  assert.deepEqual(h.record(), before);assert.equal(h.calls.install.length, 0);assert.equal(h.calls.begin.length, 0);
  assert.deepEqual(h.calls.reports, []);
});
test('native inspection permission cannot admit mutations, nested stops, variables or Draw tab writes', () => {
  for (const kind of ['paint-type', 'open-variable', 'nested', 'draw', 'no-native']) {
    let visits = 0;
    const h = harness({ collection: kind === 'draw' ? 'drawColor' : 'fills',
      inspection: kind === 'no-native' ? null : () => { visits++;return true; } });
    h.context.editable = false;assert.equal(h.open(), true, h.calls.reports.map(String).join('\n'));
    const command = kind === 'paint-type' ? { kind: 'paint-type', value: 'GRADIENT_LINEAR', readonly: true }
      : kind === 'open-variable' ? { kind: 'open-definition', entryType: 'variable', id: 'v' }
        : { kind: 'select-tab', tab: 'libraries', ...(kind === 'nested' ? { gradientStopIndex: 0 } : {}) };
    assert.equal(h.state().execute(command), false, kind);assert.equal(visits, 0, kind);
    assert.equal(h.calls.install.length, 0);assert.deepEqual(h.calls.reports, []);
  }
});
test('Draw Gradient tab still installs actual native paint while arbitrary native inspection permission is unused', () => {
  let visits = 0;const h = harness({ collection: 'drawColor', inspection: () => { visits++;return true; } });
  assert.equal(h.open(), true);assert.equal(h.state().execute({ kind: 'select-tab', tab: 'libraries' }), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.records.get(key('tool', 'pen')).record.type, 'GRADIENT_LINEAR');
  assert.equal(h.calls.install.length, 1);assert.equal(visits, 0);assert.deepEqual(h.calls.reports, []);
});
test('editable previews retain full writer acknowledgement even when an inspection port is installed', () => {
  let visits = 0;const h = harness({ mixed: true, inspection: () => { visits++;return true; } });
  assert.equal(h.open(), true);assert.equal(h.state().begin(hex), true);
  assert.equal(h.state().setDraft('AABBCC'), true);assert.equal(h.state().setDraft('102030'), true);
  assert.equal(h.calls.install.length, 2);assert.equal(h.calls.publish.length, 2);
  assert.equal(h.state().finish('enter').accepted, true);
  assert.equal(h.env.rgbaToHex(h.record().fills[0].color), '#102030');assert.equal(visits, 0);
  assert.deepEqual(h.calls.reports, []);
});
test('inspection reentry and post-accept replacement cannot publish stale UI or pretend success', () => {
  for (const failure of ['false', 'no-ack', 'throw', 'promise', 'replace', 'actor-aba', 'gate-reentry']) {
    const h = harness({ inspection: () => true });h.context.editable = false;assert.equal(h.open(), true);
    const token = h.state().editorToken, operation = h.operation(token);
    let calls = 0;
    h.ports.commands['open-definition'] = (_snapshot, _target, _command, protocol) => {
      calls++;
      assert.equal(h.engine.execute(token, { kind: 'select-tab', tab: 'libraries' }, operation), false);
      if (failure !== 'no-ack') assert.equal(protocol.acceptUnchanged(), true);
      if (failure === 'throw') throw new Error('inspection failed');
      if (failure === 'replace') h.replace();
      if (failure === 'actor-aba') h.context.generation += 2;
      if (failure === 'promise') return Promise.resolve(true);
      return { accepted: failure !== 'false', ui: { providerStyleViewerId: 'stale' } };
    };
    if (failure === 'gate-reentry') h.ports.capture.canInspect = () => {
      assert.equal(h.engine.execute(token, { kind: 'select-tab', tab: 'libraries' }, operation), false);
      h.context.generation += 2;return true;
    };
    assert.equal(h.state().execute({ kind: 'open-definition', entryType: 'style', id: 'provider' }), false, failure);
    assert.equal(calls, failure === 'gate-reentry' ? 0 : 1);
    assert.equal(h.state().ui.providerStyleViewerId, undefined);assert.equal(h.calls.install.length, 0);assert.equal(h.calls.publish.length, 0);
    assert.equal(h.state().editorToken, null);
    assert.ok(h.calls.reports.every(error => error.message === 'inspection failed'));
  }
});

function definitionHarness() {
  let active = null;
  const closed = [], definition = {
    isCurrent: token => active === token,
    close(token, reason) { closed.push([token, reason]);if (active === token) active = null; },
  };
  const h = harness({ definition });
  h.open();
  h.ports.commands['create-definition'] = (_snapshot, _target, _command, protocol) => {
    assert.equal(protocol.acceptUnchanged(), true);
    active = 'native-definition:1';return { accepted: true, definitionToken: active };
  };
  return { ...h, definition, closed, active: () => active, replaceDefinition: value => { active = value; } };
}

test('create-definition delivers only its opaque acknowledged token and exposes its independent native owner', () => {
  const h = definitionHarness(), token = h.state().editorToken, before = clone(h.record());
  assert.equal(h.engine.definition, h.definition);
  const result = h.engine.execute(token, { kind: 'create-definition', entryType: 'variable' }, h.operation(token));
  assert.deepEqual(result, { accepted: true, definitionToken: 'native-definition:1' });
  assert.ok(Object.isFrozen(result));assert.deepEqual(h.closed, []);
  h.engine.close(token, 'retire');
  assert.equal(h.definition.isCurrent(result.definitionToken), true, 'Parent picker retirement cannot own the transferred form');
  assert.deepEqual(h.record(), before);assert.equal(h.calls.install.length, 0);assert.equal(h.calls.begin.length, 0);
});

for (const failure of ['rejected', 'invalid-ui', 'no-ack', 'source-replaced', 'after-publish', 'publish-throws', 'newer-definition']) {
  test(`undelivered definition token is released exactly once after ${failure}`, () => {
    const h = definitionHarness(), token = h.state().editorToken;
    const execute = h.ports.commands['create-definition'];
    h.ports.commands['create-definition'] = (...args) => {
      const result = failure === 'no-ack'
        ? (h.replaceDefinition('native-definition:1'), { accepted: true, definitionToken: 'native-definition:1' }) : execute(...args);
      if (failure === 'source-replaced') h.replace();
      if (failure === 'rejected') return { ...result, accepted: false };
      if (failure === 'invalid-ui') return { ...result, ui: { documentRecord: {} } };
      return result;
    };
    h.ports.publish = () => {
      if (failure === 'after-publish') h.replace();
      if (failure === 'publish-throws') throw new Error('definition publication failed');
      if (failure === 'newer-definition') h.replaceDefinition('native-definition:2');
    };
    const run = () => h.engine.execute(token, { kind: 'create-definition', entryType: 'style' }, h.operation(token));
    if (failure === 'publish-throws') assert.throws(run, /definition publication failed/);
    else assert.equal(run(), false);
    assert.deepEqual(h.closed, [['native-definition:1', 'retire']]);
    assert.equal(h.active(), failure === 'newer-definition' ? 'native-definition:2' : null);
  });
}

test('other commands and malformed results cannot transfer or close a native definition owner', () => {
  for (const invalid of ['other-command', '', 1, { record: 'private' }, 'unknown-definition']) {
    const h = definitionHarness(), token = h.state().editorToken;
    const kind = invalid === 'other-command' ? 'open-definition' : 'create-definition';
    h.replaceDefinition('native-definition:1');
    h.ports.commands[kind] = (_snapshot, _target, _command, protocol) => ({
      accepted: protocol.acceptUnchanged(), definitionToken: invalid === 'other-command' ? 'native-definition:1' : invalid,
    });
    assert.equal(h.engine.execute(token, { kind, entryType: 'style' }, h.operation(token)), false);
    assert.equal(h.active(), 'native-definition:1');
    assert.deepEqual(h.closed, invalid === 'unknown-definition' ? [['unknown-definition', 'retire']] : []);
  }
});

test('Fill and Draw reject a Pencil terminal receipt and retire its failed capture without accepting a command', () => {
  for (const collection of ['fills', 'drawColor']) {
    const h = harness({ collection });h.open();
    h.ports.commands['library-selection'] = (_snapshot, _target, _command, protocol) => ({
      accepted: protocol.acceptUnchanged(), closed: true,
    });
    assert.equal(h.state().execute({ kind: 'library-selection', entryType: 'style', id: 'style' }), false);
    assert.equal(h.state().editorToken, null);assert.deepEqual(h.calls.install, []);
  }
});

test('ordinary commands cannot smuggle terminal closure or bypass capture acknowledgment', () => {
  for (const command of [{ kind: 'make-image' }, { kind: 'create-definition', entryType: 'style' }]) {
    const h = harness();h.open();
    h.ports.commands[command.kind] = () => ({ accepted: true, closed: true });
    assert.equal(h.state().execute(command), false);assert.equal(h.state().editorToken, null);
    assert.deepEqual(h.calls.install, []);
  }
});

test('real capture stages navigation with private anchor only after unchanged ACK and typed store consumes once', () => {
  const anchor = { isConnected: true };anchor.self = anchor;
  const calls = [];let held = false, h;
  const navigation = { isCurrent: token => token === 'destination' && held,
    open(token, element) { assert.equal(token, 'destination');assert.equal(element, anchor);held = false;calls.push('open');h.state().close();return true; },
    close(token) { calls.push(['close', token]);held = false; } };
  h = harness({ navigation });h.open();const before = clone(h.record());
  h.ports.commands['open-definition'] = (snapshot, target, command, protocol) => {
    assert.equal(protocol.anchor, anchor);assert.equal(Object.hasOwn(command, 'anchor'), false);
    assert.equal(snapshot.sources[0].record, h.record());assert.equal(protocol.acceptUnchanged(), true);
    held = true;calls.push('stage');return { accepted: true, navigationToken: 'destination' };
  };
  assert.equal(h.state().execute({ kind: 'open-definition', entryType: 'variable', id: 'variable' }, anchor), true);
  assert.deepEqual(calls, ['stage', 'open']);assert.equal(h.state().editorToken, null);
  assert.deepEqual(h.record(), before);assert.equal(h.calls.install.length, 0);
  assert.doesNotThrow(() => JSON.stringify(h.state()));assert.deepEqual(h.calls.reports, []);
});

for (const failure of ['no-ack', 'false', 'publication', 'namespace']) test(`navigation ${failure} rejects and releases exact ticket without opening destination`, () => {
  const calls = [];let held = false;
  const navigation = { isCurrent: () => failure === 'namespace' ? false : held,
    open() { assert.fail('Rejected stage cannot open destination'); }, close(token) { calls.push(token);held = false; } };
  const h = harness({ navigation });h.open();
  h.ports.commands['edit-definition'] = (_snapshot, _target, _command, protocol) => {
    if (failure !== 'no-ack') assert.equal(protocol.acceptUnchanged(), true);
    held = true;return { accepted: failure !== 'false', navigationToken: 'held-ticket' };
  };
  if (failure === 'publication') h.ports.publish = () => h.replace();
  assert.equal(h.state().execute({ kind: 'edit-definition', entryType: 'style', id: 'style' }, { isConnected: true }), false);
  assert.deepEqual(calls, ['held-ticket']);assert.equal(h.calls.install.length, 0);
});

test('provider inspection with actual anchor keeps null prototype and cannot inherit writer ports', () => {
  const anchor = { isConnected: true }, h = harness({ inspection: () => true });h.context.editable = false;h.open();
  h.ports.commands['open-definition'] = (_snapshot, _target, command, protocol) => {
    assert.equal(Object.getPrototypeOf(protocol), null);assert.equal(protocol.anchor, anchor);
    assert.deepEqual(Object.keys(protocol).sort(), ['acceptUnchanged', 'anchor', 'isCurrent']);
    assert.equal(protocol.willWrite, undefined);assert.equal(protocol.install, undefined);
    return { accepted: protocol.acceptUnchanged(), ui: { providerStyleViewerId: command.id } };
  };
  try {
    Object.defineProperty(Object.prototype, 'willWrite', { configurable: true, get() { assert.fail('No inherited write authority'); } });
    assert.equal(h.state().execute({ kind: 'open-definition', entryType: 'style', id: 'provider' }, anchor), true);
  } finally { delete Object.prototype.willWrite; }
  assert.ok(h.state().editorToken);assert.equal(h.calls.install.length, 0);
});
