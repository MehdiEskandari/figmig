import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

import {
  buildSceneDocumentEmbeddedBlobPartsFromTemplate,
  cachedSceneDocumentAssetMarkupHref,
  createSceneDocumentEmbeddedBlobTemplate,
  createSceneDocumentEmbeddedHrefByteCache,
} from './scene-document-embedded-blob-parts.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const PNG_DATA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';
const TRANSPARENT_DATA = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `missing source boundaries: ${startMarker}`);
  return viewerSource.slice(start, end);
}

function createHarness({ audit = false, search = '', records = [], throwSearch = false, tiles = false } = {}) {
  const cache = new Map(records);
  const calls = { revisions: 0, resets: 0, refreshes: 0, success: 0, failure: 0 };
  let finishEncoding;
  let failEncoding;
  const encoded = new Promise((resolve, reject) => { finishEncoding = resolve; failEncoding = reject; });
  const context = vm.createContext({
    URLSearchParams: throwSearch ? class { constructor() { throw new Error('invalid search'); } } : URLSearchParams,
    window: { location: { search } },
    performanceAuditBeaconEnabled: audit,
    performance: { now: () => 0 },
    state: { pageId: 'page' },
    useDocumentTiles: tiles,
    sceneDocumentTileRasterFallbackActive: () => false,
    sceneDocumentAssetCache: cache,
    sceneDocumentEmbeddedBlobTemplateCache: null,
    embeddedSceneDocumentMarkupCache: null,
    sceneDocumentEmbeddedHrefByteCache: createSceneDocumentEmbeddedHrefByteCache(),
    SCENE_DOCUMENT_TRANSPARENT_PIXEL_HREF: TRANSPARENT_DATA,
    cachedSceneDocumentAssetMarkupHref,
    buildSceneDocumentEmbeddedBlobPartsFromTemplate,
    createSceneDocumentEmbeddedBlobTemplate,
    decodeHtmlAttribute: (value) => value,
    roundMetric: (value) => value,
    sceneDocumentAssetRecord(url) {
      if (!cache.has(url)) cache.set(url, { requestedPage: '', embeddedHref: '', rasterObjectUrl: '', pending: null, embeddedPending: null, error: false });
      return cache.get(url);
    },
    markPageResourceRequest: (record, pageId) => { record.requestedPage = pageId; },
    pageResourceWasRequestedByPage: (record, pageId) => record.requestedPage === pageId,
    pageResourceCompletionOwnsActivePage: (record, pageId) => record.requestedPage === pageId,
    incrementSceneDocumentAssetRevisionForRecord() { calls.revisions += 1; },
    sceneDocumentAssetRevisionForPage: () => calls.revisions,
    resetSceneDocumentRasterImage() { calls.resets += 1; },
    scheduleSceneDocumentAssetRefresh() { calls.refreshes += 1; },
    parityTraceLog() {},
    documentAssetResolver: {
      handleRenderSuccess() { calls.success += 1; },
      handleRenderFailure() { calls.failure += 1; },
    },
    fetch: async () => ({ ok: true, status: 200, blob: async () => ({ size: 1, type: 'image/png' }) }),
    URL: { createObjectURL: () => 'blob:current-document/image', revokeObjectURL() {} },
    readSceneDocumentBlobAsDataUrl: () => encoded,
    console: { warn() {} },
  });
  vm.runInContext([
    sourceBetween('const sceneDocumentRasterAssetTransport = (() => {', 'const performanceAuditPlane = (() => {'),
    sourceBetween('function sceneDocumentPendingAssetCount(', 'function sceneDocumentFailedResourceCount('),
    sourceBetween('function sceneDocumentAssetMarkupHref(', 'function revokeSceneDocumentAssetRasterObjectUrls('),
    sourceBetween('function requestSceneDocumentAsset(', 'function sceneDocumentEntryNeedsSupplementalImage('),
    sourceBetween('function sceneDocumentEmbeddedRasterBlobParts(', 'function primeSceneDocumentInitialRasterAssets('),
    'globalThis.selectedTransport = sceneDocumentRasterAssetTransport;',
  ].join('\n'), context);
  return { context, calls, cache, finishEncoding, failEncoding };
}

test('normal full-page SVG images use embedded data even when a blob query is supplied', () => {
  for (const search of ['', '?rasterAssetTransport=blob', '?rasterAssetTransport=data', '?rasterAssetTransport=unknown']) {
    const { context } = createHarness({ search });
    assert.equal(context.selectedTransport, 'data', search);
  }
});

test('only an explicit audited blob comparison enables external object URLs', () => {
  for (const search of ['', '?rasterAssetTransport=data', '?rasterAssetTransport=unknown']) {
    assert.equal(createHarness({ audit: true, search }).context.selectedTransport, 'data', search);
  }
  assert.equal(createHarness({ audit: true, search: '?rasterAssetTransport=blob' }).context.selectedTransport, 'blob');
  assert.equal(createHarness({ throwSearch: true }).context.selectedTransport, 'data');
});

test('a fetched blob remains pending until its embedded PNG bytes are ready', () => {
  const record = { rasterObjectUrl: 'blob:current-document/image', embeddedHref: '', requestedPage: 'page' };
  const { context } = createHarness({ records: [['/coin.png', record]] });
  assert.equal(context.sceneDocumentPendingAssetCount('page'), 1);
  assert.equal(context.sceneDocumentAssetRasterMarkupHref(record), TRANSPARENT_DATA);
  record.embeddedHref = PNG_DATA;
  assert.equal(context.sceneDocumentPendingAssetCount('page'), 0);
  assert.equal(context.sceneDocumentAssetRasterMarkupHref(record), PNG_DATA);
});

test('full-raster Blob assembly embeds PNG bytes and reuses the same image payload', async () => {
  const record = { rasterObjectUrl: 'blob:current-document/image', embeddedHref: PNG_DATA, requestedPage: 'page' };
  const { context } = createHarness({ records: [['/coin.png', record]] });
  const markup = '<svg><image href="/coin.png"/><image href="/coin.png"/></svg>';
  const plan = context.sceneDocumentEmbeddedRasterBlobParts(markup, { rawMarkup: markup, scaledWidth: 2, scaledHeight: 1 });
  const svg = await new Blob(plan.parts).text();
  assert.equal(svg, `<svg><image href="${PNG_DATA}"/><image href="${PNG_DATA}"/></svg>`);
  assert.equal(plan.sourceHrefResolveCount, 1);
  assert.equal(plan.sourceHrefReuseCount, 1);
});

test('unrelated page resources and terminal failures do not block readiness', () => {
  const { context } = createHarness({ records: [
    ['/other.png', { requestedPage: 'other', embeddedHref: '' }],
    ['/failed.png', { requestedPage: 'page', embeddedHref: '', error: true }],
  ] });
  assert.equal(context.sceneDocumentPendingAssetCount('page'), 0);
});

test('diagnostic blob mode retains its old readiness while exact tiles still wait for data', () => {
  const record = { rasterObjectUrl: 'blob:current-document/image', embeddedHref: '', requestedPage: 'page' };
  const { context } = createHarness({ audit: true, search: '?rasterAssetTransport=blob', records: [['/coin.png', record]] });
  assert.equal(context.sceneDocumentPendingAssetCount('page'), 0);
  assert.equal(context.sceneDocumentAssetRasterMarkupHref(record), record.rasterObjectUrl);
  context.useDocumentTiles = true;
  assert.equal(context.sceneDocumentPendingAssetCount('page'), 1);
});

test('normal asset completion publishes only after the data encoding owns the raster revision', async () => {
  const { context, calls, finishEncoding } = createHarness();
  const record = context.requestSceneDocumentAsset('/coin.png');
  await record.pending;
  assert.equal(record.rasterObjectUrl, 'blob:current-document/image');
  assert.equal(calls.success, 1);
  assert.equal(calls.revisions, 0, 'blob availability must not publish incomplete SVG markup');
  assert.equal(calls.resets, 0);
  assert.equal(context.sceneDocumentPendingAssetCount('page'), 1);
  const encodingComplete = record.embeddedPending;
  finishEncoding(PNG_DATA);
  await encodingComplete;
  assert.equal(record.embeddedHref, PNG_DATA);
  assert.equal(context.sceneDocumentPendingAssetCount('page'), 0);
  assert.equal(calls.revisions, 1);
  assert.equal(calls.resets, 1);
  assert.equal(calls.refreshes, 1);
});

test('failed data encoding becomes terminal and releases pending readiness', async () => {
  const { context, calls, failEncoding } = createHarness();
  const record = context.requestSceneDocumentAsset('/coin.png');
  await record.pending;
  const encodingComplete = record.embeddedPending;
  failEncoding(new Error('PNG encoding failed'));
  await encodingComplete;
  assert.equal(record.error, true);
  assert.equal(record.pending, null);
  assert.equal(record.embeddedPending, null);
  assert.equal(record.embeddedHref, '');
  assert.equal(context.sceneDocumentPendingAssetCount('page'), 0);
  assert.equal(context.sceneDocumentAssetRasterMarkupHref(record), TRANSPARENT_DATA);
  assert.equal(calls.revisions, 1);
  assert.equal(calls.refreshes, 1);
  assert.equal(context.requestSceneDocumentAsset('/coin.png'), record);
  assert.equal(calls.failure, 1, 'terminal resources are reported without a fetch retry');
});

test('data encoding completion cannot reset a different page raster', async () => {
  const { context, calls, finishEncoding } = createHarness();
  const record = context.requestSceneDocumentAsset('/coin.png');
  await record.pending;
  const encodingComplete = record.embeddedPending;
  context.state.pageId = 'other';
  finishEncoding(PNG_DATA);
  await encodingComplete;
  assert.equal(record.embeddedHref, PNG_DATA);
  assert.equal(calls.revisions, 1, 'the resource revision still advances for its requesting page');
  assert.equal(calls.resets, 0);
  assert.equal(calls.refreshes, 0);
  assert.equal(context.sceneDocumentPendingAssetCount('other'), 0);
});
