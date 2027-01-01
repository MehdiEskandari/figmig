import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createCapturedExportOperation, exportOperationIsCurrent } from './export-operation.js';
import { buildSelectionExportPlan } from './export-selection-utils.js';
import { createExportArchive, EXPORT_ARTIFACT_MAX_BYTES, EXPORT_ARCHIVE_MAX_BYTES } from './export-archive.js';
import { canonicalExportFormat, buildCanonicalExportPayload } from './export-job-utils.js';
import { localExportScaleValue, localExportPixelSize, sanitizeDownloadFilename } from './export-utils.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { inspectorSessionHarnessSource, installCanvasPrototypeFlowsHarness, installInspectorGuidesHarness, installSelectionColorsHarness } from './inspector-session-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){ ${viewerFunctionSource(source, name)}; return ${name}; }`)(env);
const deferred = () => { let resolve;const promise = new Promise(value => { resolve = value; });return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  const page = { id: 'page', name: 'Page', type: 'CANVAS' }, node = { id: 'a', name: 'A', type: 'RECTANGLE', exportSettings: [{ format: 'PNG' }] };
  const local = { id: 'local', exportSettings: [{ format: 'SVG' }] }, hints = [], downloads = [], requests = [];
  let readonly = false, actorEpoch = 0;
  const env = {
    inspectorExportRunning: false, inspectorExportOperation: null,
    createCapturedExportOperation, exportOperationIsCurrent,
    state: { pageId: page.id, selectedId: node.id, selectedLayerTreeId: node.id, selectedLayerTreeIds: [node.id],
      activeLocalObjectId: null, activeTool: 'move', activeMoveTool: 'move', activeToolbarMode: 'design', draftObject: null },
    viewerContext: { me: { id: 'actor' }, documentId: 'doc', manifestUrl: '/manifest.json' }, branching: { activeId: '' },
    window: { FigmaViewerComments: { service: { getScopeEpoch: () => actorEpoch } }, FigmaViewerApi: { apiFetch: async (url, init) => {
      requests.push({ url, init });return { ok: true, json: async () => ({ id: 'job', status: 'completed', result: { download_url: 'https://storage.example/file.png' } }) };
    } } },
    currentPage: () => page, localObjectForId: id => id === local.id ? local : null, nodeById: new Map([[node.id, node]]),
    inspectorPositionEpoch: 0, inspectorAppearanceEpoch: 0, pageSwitchSettleToken: 1, documentContentRevision: 1,
    prototypePlayerSurface: false, versionHistory: { open: false },
    inspectorUiValue: () => ({ tab: 'design' }), contextMenuIdentity: () => '', viewerSessionAllowsMutation: () => !readonly,
    selectedInspectorSelectionModel: () => ({ isMulti: false, entries: [{ inspectorNode: node, record: node }] }),
    selectedLocalInspectorTarget: () => null, exportSettingsOwnerForSource: value => value,
    createDefaultExportSetting: value => ({ format: 'PNG', constraintMode: 'scale', constraintValue: 1, ...value }), buildSelectionExportPlan,
    flashToolHint: message => hints.push(message), console: { warn: () => {} },
    createExportArchive, EXPORT_ARTIFACT_MAX_BYTES, EXPORT_ARCHIVE_MAX_BYTES, sanitizeDownloadFilename,
    triggerBlobDownload: (blob, filename) => { downloads.push({ blob, filename });return true; },
    buildCurrentFrameExportPayload: (value, options) => ({ svgMarkup: '<svg><rect width="20" height="10"/></svg>',
      target: { name: options.name || value?.name || 'Selection', width: 20, height: 10, nodeIds: value?.id ? [value.id] : [] } }),
    canonicalExportFormat, buildCanonicalExportPayload, designExportScaleFactor: () => 1,
    flushRealtimeBeforeCanonicalJob: async () => {}, pollJobUntilDone: async () => ({ status: 'completed', result: { download_url: 'https://storage.example/file.png' } }),
    fetchExportArtifact: async (_url, filename) => ({ filename, blob: new Blob(['artifact']) }),
    localExportScaleValue, localExportPixelSize,
    rasterizeSvgMarkupToBlob: async () => new Blob(['pixels'], { type: 'image/png' }),
    document: { body: { appendChild() {} }, createElement: () => ({ click: () => downloads.push({ link: true }), remove() {} }) },
  };
  installCanvasPrototypeFlowsHarness(env);
  env.fileHeaderContextKey = native('fileHeaderContextKey', env);
  for (const name of ['createInspectorExportOperation', 'runSelectedNodeExport', 'exportNodeWithSetting', 'exportCurrentPageViaJobs', 'downloadCurrentFrame']) env[name] = native(name, env);
  return { env, page, node, local, hints, downloads, requests,
    readonly(value) { readonly = value; }, actorEpoch(value) { actorEpoch = value; } };
}

test('actual native capture pins actor, file, branch, selection generation, route, permission, Page and authored settings', () => {
  const mutations = [
    f => { f.env.viewerContext.me.id = 'other'; }, f => f.actorEpoch(1),
    f => { f.env.viewerContext.documentId = 'other'; }, f => { f.env.viewerContext.manifestUrl = '/other.json'; },
    f => { f.env.branching.activeId = 'branch'; }, f => { f.env.state.selectedId = 'b'; },
    f => { f.env.state.selectedLayerTreeIds.push('b'); }, f => { f.env.inspectorPositionEpoch++; },
    f => { f.env.state.activeLocalObjectId = 'local'; }, f => { f.env.state.activeToolbarMode = 'dev'; },
    f => { f.env.pageSwitchSettleToken++; }, f => { f.env.inspectorAppearanceEpoch++; }, f => f.readonly(true),
    f => { f.env.documentContentRevision++; }, f => { f.env.versionHistory.open = true; },
    f => { f.env.state.pageSwitchSettling = true; }, f => { f.env.currentPage = () => ({ ...f.page }); },
    f => { f.env.nodeById.set(f.node.id, { ...f.node }); }, f => { f.node.exportSettings[0].privateDecoderField = 'changed'; },
  ];
  for (const mutate of mutations) {
    const f = fixture(), operation = f.env.createInspectorExportOperation([f.node]);
    assert.equal(operation.isCurrent(), true);mutate(f);
    assert.equal(operation.isCurrent(), false, mutate.toString());assert.equal(operation.signal.aborted, true);
  }
  const f = fixture(), local = f.env.createInspectorExportOperation([{ sourceLocalObjectId: f.local.id }]);
  f.local.exportSettings[0].suffix = '@new';assert.equal(local.isCurrent(), false);
  const page = f.env.createInspectorExportOperation([f.page]);f.page.exportSettings = [{ format: 'SVG' }];assert.equal(page.isCurrent(), false);
  const readonly = fixture();readonly.readonly(true);
  assert.equal(readonly.env.createInspectorExportOperation([readonly.node]).isCurrent(), true, 'existing viewer downloads remain available');
});

test('the shipped session registration retires an export before foreign mutation or a selection ABA transition', () => {
  const f = fixture(), operation = f.env.createInspectorExportOperation([f.node]);
  const code = `${inspectorSessionHarnessSource()}
    inspectorExportOperation = operation;
    return inspectorSessions;`;
  const coordinator = Function('operation', 'inspectorPositionWriting', 'inspectorPositionTransactions', 'cancelInspectorPositionBeforeTransition', code)
    (operation, 0, null, () => true);
  assert.equal(coordinator.beforeMutation(), true);assert.equal(operation.isCurrent(), false);
  const second = f.env.createInspectorExportOperation([f.node]);
  const transitioning = createInspectorSessionCoordinator();
  transitioning.register('export', { interactionId: () => second, writing: () => false,
    requestCancel: () => second.cancel(), cancel() { second.cancel();return true; } });
  assert.equal(transitioning.beforeTransition(), true);assert.equal(second.signal.aborted, true);
  f.env.state.selectedId = 'b';f.env.state.selectedId = 'a';assert.equal(second.isCurrent(), false);
});

test('actual scope publication retires an actor capture before the same actor scope can return', () => {
  const f = fixture(), operation = f.env.createInspectorExportOperation([f.node]);
  f.env.inspectorExportOperation = operation;
  for (const name of ['publishInspectorPosition', 'publishInspectorLayout', 'publishInspectorAppearance',
    'publishInspectorFill', 'publishInspectorStroke', 'publishInspectorPencil', 'publishInspectorPage', 'publishInspectorExport', 'publishInspectorEffects']) f.env[name] = () => {};
  f.env.capturedVariablesManagerScope = null;f.env.capturedVariableEditorSession = null;
  installInspectorGuidesHarness(f.env);
  installSelectionColorsHarness(f.env);
  f.actorEpoch(1);native('publishInspectorSections', f.env)();assert.equal(operation.signal.aborted, true);
  f.actorEpoch(0);assert.equal(operation.isCurrent(), false);
});

test('a retired dispatcher cannot publish a partial archive, hold a retry hostage or clear its newer request', async () => {
  const f = fixture(), first = deferred(), second = deferred(), gates = [first, second];
  f.env.exportNodeWithSetting = async (_node, _setting, _collect, operation) => {
    const result = await gates.shift().promise;return operation.isCurrent() ? result : false;
  };
  const old = f.env.runSelectedNodeExport(f.node), original = f.env.inspectorExportOperation;
  assert.equal(await f.env.runSelectedNodeExport(f.node), false, 'repeat activation is blocked while the current request runs');
  f.env.inspectorPositionEpoch++;assert.equal(original.isCurrent(), false);
  const current = f.env.runSelectedNodeExport(f.node), newer = f.env.inspectorExportOperation;
  assert.notEqual(original, newer);first.resolve(true);assert.equal(await old, false);
  assert.equal(f.env.inspectorExportRunning, true);assert.equal(f.env.inspectorExportOperation, newer);
  second.resolve(true);assert.equal(await current, true);assert.equal(f.env.inspectorExportRunning, false);
  assert.equal(f.env.inspectorExportOperation, null);assert.deepEqual(f.downloads, []);assert.deepEqual(f.hints, []);
});

test('actual local raster export discards retired bytes and keeps the current request bytes and filename', async () => {
  for (const retired of [false, true]) {
    const f = fixture(), pending = deferred(), operation = f.env.createInspectorExportOperation([f.node]);
    f.env.rasterizeSvgMarkupToBlob = () => pending.promise;
    const run = f.env.downloadCurrentFrame({ sourceNode: f.node, format: 'PNG', suffix: '@2x', operation });
    if (retired) f.env.inspectorPositionEpoch++;
    pending.resolve(new Blob(['original pixels'], { type: 'image/png' }));
    assert.equal(await run, !retired);
    assert.equal(f.downloads.length, retired ? 0 : 1);
    if (retired) assert.deepEqual(f.hints, []);
    else { assert.equal(f.downloads[0].filename, 'A_2x.png');assert.equal(await f.downloads[0].blob.text(), 'original pixels'); }
    assert.deepEqual(f.node.exportSettings, [{ format: 'PNG' }], 'export authors no presets or history');
    operation.dispose();
  }
});

test('canonical export fences late sync, enqueue, response body, polling and artifact results without stale fallback or download', async () => {
  for (const phase of ['sync', 'enqueue', 'body', 'poll', 'artifact']) {
    const f = fixture(), pending = deferred(), entered = deferred(), operation = f.env.createInspectorExportOperation([f.node]);
    const wait = async result => { entered.resolve();await pending.promise;return result; };
    if (phase === 'sync') f.env.flushRealtimeBeforeCanonicalJob = () => wait(undefined);
    if (phase === 'enqueue') f.env.window.FigmaViewerApi.apiFetch = () => wait({ ok: true, json: async () => ({ id: 'job', status: 'completed' }) });
    if (phase === 'body') f.env.window.FigmaViewerApi.apiFetch = async () => ({ ok: true, json: () => wait({ id: 'job', status: 'completed' }) });
    if (phase === 'poll') {
      f.env.window.FigmaViewerApi.apiFetch = async () => ({ ok: true, json: async () => ({ id: 'job', status: 'queued' }) });
      f.env.pollJobUntilDone = () => wait({ status: 'completed', result: { download_url: 'https://storage.example/file.png' } });
    }
    if (phase === 'artifact') f.env.fetchExportArtifact = () => wait({ filename: 'A.png', blob: new Blob(['late']) });
    let fallback = 0;f.env.downloadCurrentFrame = async () => { fallback++;return true; };
    const run = f.env.exportCurrentPageViaJobs('png', { sourceNode: f.node, operation, collectArtifact: phase === 'artifact' });
    await entered.promise;const priorHints = f.hints.length;
    f.env.state.selectedId = 'b';assert.equal(operation.isCurrent(), false);pending.resolve();
    assert.equal(await run, false, phase);assert.equal(fallback, 0, phase);assert.deepEqual(f.downloads, [], phase);
    assert.equal(f.hints.length, priorHints, 'retired service results cannot replace a newer tool hint');
  }
});

test('current canonical operations retain actual service payloads, cancellation signals and signed artifact output', async () => {
  const f = fixture(), operation = f.env.createInspectorExportOperation([f.node]);
  const result = await f.env.exportCurrentPageViaJobs('png', { name: 'A', scale: 2, suffix: '@2x', sourceNode: f.node, operation, collectArtifact: true });
  assert.equal(result.filename, 'A_2x.png');assert.equal(await result.blob.text(), 'artifact');
  assert.equal(f.requests[0].init.signal, operation.signal);
  assert.deepEqual(JSON.parse(f.requests[0].init.body), { kind: 'export', payload: {
    page_id: 'page', format: 'png', scale: 2, node_ids: ['a'], include_background: false, suffix: '@2x',
  } });
  operation.dispose();await tick();
});
