import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import { fillResourceUrlIsPrivate, installFillResourceServices, readFillResourceDurable, materializeFillResourceRecords,
  assertFillResourceCreate, assertFillResourceVideoCreate, createFillResourceVideoBuffer, FILL_RESOURCE_VIDEO_SHA as VIDEO_SHA, FILL_RESOURCE_DOCUMENT as DOC, FILL_RESOURCE_WORKSPACE as WORKSPACE,
  FILL_RESOURCE_SESSION as SESSION, FILL_RESOURCE_MARKER as MARKER, FILL_RESOURCE_SHA as SHA } from './editor-react-inspector-fill-definition-resources.mjs';
import { createQuickToolbarPixelBuffer } from './editor-react-quick-toolbar-capture.mjs';
import { createInspectorFillFixture } from './editor-react-inspector-fill-capture.mjs';
import { createImageUploadController } from '../apps/viewer_app/viewer-app/image-upload-controller.js';
import { createPaintDefinitionCreatePlan } from '../apps/viewer_app/viewer-app/paint-definition-create-plan.js';
import { viewerFunctionSource } from '../apps/viewer_app/viewer-app/viewer-function-test-support.mjs';
import * as utils from '../apps/viewer_app/core/utils.js';

const href = `http://127.0.0.1:49872/design/?audit=1&manifest=/inspector-fill-fixture.json&doc=${DOC}#page=page-1`;
const video = createFillResourceVideoBuffer();
const poster = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAYAAACbU/80AAAAOElEQVR4nO3RsQ0AQAzCQD/775wfIgVFfD2SJR4wLMys5oSyGIAXlMUAvKAsBuAFZTEALyjL+YAPl5IELD/zPGYAAAAASUVORK5CYII=', 'base64');
const pixel = createQuickToolbarPixelBuffer(), copy = value => structuredClone(value);
const source = readFileSync(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8');
const native = (name, env) => Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
function service({ url = href, marker = MARKER, baseMarker = '1', bytes = [...pixel], movieBytes = [...video], storage = new Map(), posterColors = [0, 255] } = {}) {
  // Explicit media decode boundary for service unit tests; actual Chromium
  // metadata/poster decoding and pixels belong to the browser acceptance.
  const fetches = [], decoded = [], context = { URL, URLSearchParams, Response, Blob, crypto: webcrypto, Uint8Array, location: { href: url },
    createImageBitmap: async blob => { decoded.push(blob);return { width: 32, height: 24, close() {} }; },
    OffscreenCanvas: class { getContext() { return { drawImage() {}, getImageData(x) { const value = posterColors[x === 8 ? 0 : 1];return { data: [value, value, value, 255] }; } }; } },
    sessionStorage: { getItem: key => key === SESSION ? marker : key === 'figmig:editor-inspector-fill-fixture:v1' ? baseMarker : storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value) } };
  const fetch = (...args) => { fetches.push(args);return Promise.resolve(new Response('static fixture')); };
  context.window = { fetch };vm.createContext(context);
  const installed = vm.runInContext(`(${installFillResourceServices.toString()})(${JSON.stringify({ uploadBytes: bytes, videoBytes: movieBytes })})`, context);
  return { context, window: context.window, fetches, fetch, installed, storage, decoded };
}
function file(name = 'private-fill-create.png', bytes = pixel, type = 'image/png') { return new File([bytes], name, { type }); }
function body(value = file()) { const form = new FormData();form.append('file', value);return form; }

test('resource guard accepts only exact isolated document, whitelisted manifest and bounded hash', () => {
  for (const manifest of ['/fixture.json', '/inspector-fill-fixture.json']) for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const url = new URL(href);url.hostname = host;url.searchParams.set('manifest', manifest);
    assert.equal(fillResourceUrlIsPrivate(url.href, MARKER), true);
    url.hash = 'page=page-1&selection=fill-solid';assert.equal(fillResourceUrlIsPrivate(url.href, MARKER), true);
  }
  const invalid = [href.replace('/design/', '/files/'), href.replace('http:', 'https:'), href.replace('127.0.0.1', 'example.com'),
    href.replace(DOC, WORKSPACE), href.replace('/inspector-fill-fixture.json', '/jobs/private/manifest.json'),
    href.replace('audit=1', 'audit=1&audit=1'), href.replace('doc=', `doc=${DOC}&doc=`),
    href.replace('#page=page-1', '#page=page-2'), href.replace('#page=page-1', '#page=page-1&selection=private-node'),
    ...['share', 'branch', 'branch-id', 'version-id', 'token', 'restore-local-scene'].map(key => href.replace('#', `&${key}=1#`))];
  for (const url of invalid) {
    assert.equal(fillResourceUrlIsPrivate(url, MARKER), false, url);
    const h = service({ url });assert.equal(h.installed, false);assert.equal(h.window.fetch, h.fetch);assert.equal(h.window.__fillDefinitionResourceFixture, undefined);
  }
  assert.equal(fillResourceUrlIsPrivate(href, 'wrong'), false);
  assert.equal(service({ marker: null }).installed, false);assert.equal(service({ baseMarker: null }).installed, false);
});

test('private resource transport has editor metadata but no proxy, arbitrary-write, or cross-document capability', async () => {
  const h = service(), request = (path, options) => h.window.fetch(path, options), base = `/v1/documents/${DOC}`;
  const doc = await (await request(base)).json();assert.equal(doc.id, DOC);assert.equal(doc.your_role, 'editor');assert.equal(doc.workspace_id, WORKSPACE);
  assert.equal((await request(`${base}/session`, { method: 'POST' })).status, 503);
  for (const [path, init] of [['https://example.com/upload', { method: 'POST' }], ['/v1/documents/user-document', {}],
    [base, { method: 'PATCH' }], [`${base}/assets?unknown=1`, { method: 'POST', body: body() }],
    [`${base}/comments`, { method: 'POST' }], [`${base}/assets/resolve`, { method: 'POST', body: JSON.stringify({ asset_urls: ['https://example.com/a.png'] }) }]]) {
    assert.equal((await request(path, init)).status, 501);
  }
  assert.equal(h.fetches.length, 0, 'No API request may reach a server');assert.equal(h.window.__fillDefinitionResourceFixture.unexpected.length, 6);
  await request('/viewer.css');assert.equal(h.fetches.length, 1, 'Static application files use the existing local route');
  h.context.location.href = href.replace(DOC, 'a-user-document');
  assert.equal((await request('/viewer.css')).status, 501);assert.equal(h.fetches.length, 1, 'Retired scope cannot continue even static pass-through');
});

test('upload validates actual complete PNG bytes, MIME, exact multipart field and names', async () => {
  assert.equal(createHash('sha256').update(pixel).digest('hex'), SHA);assert.equal(pixel.length, 265);
  assert.equal(pixel.readUInt32BE(16), 32);assert.equal(pixel.readUInt32BE(20), 24);
  const h = service(), path = `/v1/documents/${DOC}/assets`;
  const extra = body();extra.append('unexpected', 'value');
  const corrupt = Buffer.from(pixel);corrupt[90] ^= 1;
  for (const form of [body(file('user.png')), body(file('private-fill-create.png', pixel, 'video/mp4')), body(file('private-fill-create.png', corrupt)), extra]) {
    assert.equal((await h.window.fetch(path, { method: 'POST', body: form })).status, 501);
  }
  // Supplying matching corrupt bytes as a harness argument cannot bypass SHA.
  const broaden = service({ bytes: [...corrupt] });
  assert.equal((await broaden.window.fetch(path, { method: 'POST', body: body(file('private-fill-create.png', corrupt)) })).status, 501);
  const accepted = await (await h.window.fetch(path, { method: 'POST', body: body() })).json();
  assert.equal(accepted.sha256, SHA);assert.equal(accepted.asset_url, `http://127.0.0.1:49872/assets/${DOC}/${SHA}.png`);
  assert.equal(h.window.__fillDefinitionResourceFixture.uploads.length, 1);assert.equal(h.fetches.length, 0);
});

test('only the actual private account members first-page query is allowed', async () => {
  const h = service(), path = `/v1/workspaces/${WORKSPACE}/members`;
  assert.deepEqual(await (await h.window.fetch(`${path}?limit=200`)).json(), { members: [] });
  assert.equal(h.window.__fillDefinitionResourceFixture.unexpected.length, 0);
  for (const [url, init] of [
    [`${path}?limit=200&cursor=foreign`, {}], [`${path}?limit=201`, {}],
    [`${path}?limit=200&limit=200`, {}], [`${path}?unknown=200`, {}],
    [`${path}?limit=200`, { method: 'POST' }],
    [`/v1/workspaces/user-workspace/members?limit=200`, {}],
    [`/v1/documents/${DOC}/comments?limit=200`, {}],
  ]) assert.equal((await h.window.fetch(url, init)).status, 501);
  assert.equal(h.fetches.length, 0, 'All account metadata stays inside the exact private fixture transport');
});

test('held transport really returns after abort; native upload owner, not the service, fences stale completion', async () => {
  const h = service(), controller = new AbortController();h.window.__fillDefinitionResourceFixture.hold = true;
  let settled = false;
  const pending = h.window.fetch(`/v1/documents/${DOC}/assets`, { method: 'POST', body: body(file('private-fill-held.png')), signal: controller.signal }).then(value => { settled = true;return value; });
  while (!h.window.__fillDefinitionResourceFixture.uploads.length) await new Promise(resolve => setTimeout(resolve, 1));
  controller.abort();await new Promise(resolve => setTimeout(resolve, 0));assert.equal(settled, false);
  h.window.__fillDefinitionResourceFixture.release();assert.equal((await pending).status, 200);assert.equal(h.window.__fillDefinitionResourceFixture.completed, 1);
});

test('real upload controller accepts this multipart service and never installs its preparation into canonical imageMap', async () => {
  const h = service(), globals = new Map(['window', 'document', 'Image'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const data = { imageMap: { retained: '/existing.png' } }, hints = [], images = [];
  // Browser decoding is deliberately not claimed here. The browser helper
  // separately requires a real natural 32×24 preview and screenshot pixels.
  class ImageBoundary { naturalWidth = 32;naturalHeight = 24;set src(value) { images.push(value);queueMicrotask(() => this.onload()); } }
  Object.assign(globalThis, { window: { FigmaViewerApi: { apiFetch: h.window.fetch } }, document: { body: { classList: { contains: () => false } } }, Image: ImageBoundary });
  try {
    const native = createImageUploadController({ data, viewerContext: { documentId: DOC }, SUPPORTED_PASTE_IMAGE_MIME: /^image\/png$/,
      PASTE_IMAGE_MAX_BYTES: 1024, flashToolHint: (...value) => hints.push(value) });
    const prepared = await native.prepareMediaAsset(file(), { isCurrent: () => true, signal: new AbortController().signal });
    assert.equal(prepared.mediaType, 'IMAGE');assert.equal(prepared.naturalWidth, 32);assert.equal(prepared.naturalHeight, 24);assert.equal(prepared.sha256, SHA);
    assert.deepEqual(data.imageMap, { retained: '/existing.png' });assert.deepEqual(images, [prepared.assetUrl]);
    let current = true;h.window.__fillDefinitionResourceFixture.hold = true;
    const pending = native.prepareMediaAsset(file('private-fill-held.png'), { isCurrent: () => current });
    while (h.window.__fillDefinitionResourceFixture.uploads.length !== 2) await new Promise(resolve => setTimeout(resolve, 1));
    current = false;h.window.__fillDefinitionResourceFixture.release();assert.equal(await pending, null);assert.equal(images.length, 1);
    assert.deepEqual(data.imageMap, { retained: '/existing.png' });
  } finally {
    for (const [key, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor);else delete globalThis[key]; }
  }
});

test('complete resource creation oracle matches actual native type conversion, upload conversion and definition plan', () => {
  const fixture = createInspectorFillFixture(), durable = { nodes: [], variables: {}, collections: {}, pages: {} };
  const before = materializeFillResourceRecords(fixture, null, durable), original = before.documents.get('fill-solid');
  const env = { utils, clonePaintList: copy, cloneStylePaintsForNode: node => copy(node.fills), nextDocumentStyleName: () => 'Style' };
  for (const name of ['rgbaParts', 'figmaColorChannelByte', 'rgbaFromPreciseParts', 'paintDisplayColor', 'defaultGradientCompanionColor', 'defaultPaintForType', 'styleRefForNode', 'paintStylePatch', 'createLocalStyleNode']) env[name] = native(name, env);
  original.fills = [env.defaultPaintForType('IMAGE', original.fills[0])];
  const assetUrl = `http://127.0.0.1:49872/assets/${DOC}/${SHA}.png`, scratch = { imageMap: {} };
  const paint = createImageUploadController({ data: scratch }).mediaPaintFromAsset({ mediaType: 'IMAGE', assetUrl, renderUrl: assetUrl, sha256: SHA, mediaName: 'private-fill-create.png', naturalWidth: 32, naturalHeight: 24 }, original.fills[0]);
  const captured = { owner: 'document', id: original.id, record: original, version: 1 };
  const target = { owner: 'document', id: original.id, usages: [{ collection: 'fills', index: 0 }] };
  const snapshot = { context: {}, sources: [captured], targets: [target], primary: { ...target, collection: 'fills', index: 0 } };
  const planner = createPaintDefinitionCreatePlan({ readSource: () => captured, canEdit: () => true, projectSource: source => source.record,
    readPaintCollection: (node, collection) => node[collection], localObjectFromInspectorPaintDraft: () => assert.fail('Document-only fixture'),
    variableState: () => ({ collections: [], variables: [] }), collectionWritable: () => true, activeModes: () => ({}),
    createStyle: env.createLocalStyleNode, paintStylePatch: env.paintStylePatch, defaultPaintForType: env.defaultPaintForType,
    parseColor: utils.parseColorString, nextCollectionId: () => 'unused', nextModeId: () => 'unused', nextVariableId: () => 'unused', nextCollectionName: () => 'unused' });
  const name = 'Acceptance private IMAGE style', plan = planner.create(snapshot, { tab: 'style', name, stylePaints: [paint] }, { isCurrent: () => true });
  assert.ok(plan);const after = copy(before);
  for (const [id, record] of plan.documentRecords) after.documents.set(id, record);
  after.documents.set(plan.definition.record.id, plan.definition.record);
  assert.deepEqual(assertFillResourceCreate(before, after, { name, assetUrl }).imageMap, scratch.imageMap);
  const wrongSetup = copy(before);wrongSetup.documents.get('fill-solid').fills = copy(fixture.nodes.find(node => node.id === 'fill-solid').fills);
  assert.throws(() => assertFillResourceCreate(wrongSetup, after, { name, assetUrl }), /inherits IMAGE/);
  const changed = copy(after);changed.documents.get('fill-other').width++;
  assert.throws(() => assertFillResourceCreate(before, changed, { name, assetUrl }), /unselected/);
  const missingField = copy(after);delete missingField.documents.get(original.id).fills[0].imageAdjustments;
  assert.throws(() => assertFillResourceCreate(before, missingField, { name, assetUrl }));
  const pageMutation = copy(after);pageMutation.pages['page-1'] = { id: 'page-1', name: 'Changed' };
  assert.throws(() => assertFillResourceCreate(before, pageMutation, { name, assetUrl }), /page records/);
  assert.deepEqual(fixture, createInspectorFillFixture(), 'No oracle mutates fixture source');
});

test('durable materialization preserves complete updates/tombstones and rejects foreign authored membership', () => {
  const fixture = createInspectorFillFixture(), node = { ...copy(fixture.nodes[1]), opacity: .73 };
  const state = materializeFillResourceRecords(fixture, null, { nodes: [[node.id, node], ['fill-other', null]], variables: {}, collections: {}, pages: {} });
  assert.deepEqual(state.documents.get(node.id), node);assert.equal(state.documents.has('fill-other'), false);
  const read = record => materializeFillResourceRecords(fixture, null, { nodes: [['foreign', record]], variables: {}, collections: {}, pages: {} });
  assert.throws(() => read({ id: 'different' }), /identity/);assert.throws(() => read({ id: 'foreign' }), /Only exact/);
  const context = { URL, URLSearchParams, location: { href: href.replace(DOC, 'user') }, sessionStorage: { getItem: () => MARKER }, window: {},
    indexedDB: { databases: () => assert.fail('Invalid scope cannot inspect IndexedDB') } };
  return assert.rejects(vm.runInNewContext(`(${readFillResourceDurable.toString()})()`, context), /private resource durable scope/i);
});

test('exact local VIDEO fixture and native poster transport reject foreign bytes, ordering and pixel geometry', async () => {
  assert.equal(video.length, 1802);assert.equal(createHash('sha256').update(video).digest('hex'), VIDEO_SHA);
  assert.equal(video.toString('ascii', 4, 8), 'ftyp');assert.ok(video.includes(Buffer.from('avc1')));
  const h = service(), path = `/v1/documents/${DOC}/assets`, send = value => h.window.fetch(path, { method: 'POST', body: body(value) });
  const movie = name => file(name, video, 'video/mp4'), posterFile = (bytes = poster) => file('private-fill-video-create.mp4-poster.png', bytes);
  assert.equal((await send(posterFile())).status, 501, 'Poster requires the exact preceding accepted movie');
  const corrupt = Buffer.from(video);corrupt[800] ^= 1;
  for (const value of [file('foreign.mp4', video, 'video/mp4'), file('private-fill-video-create.mp4', corrupt, 'video/mp4'), file('private-fill-video-create.mp4', video, 'video/webm')]) assert.equal((await send(value)).status, 501);
  const broaden = service({ movieBytes: [...corrupt] });
  assert.equal((await broaden.window.fetch(path, { method: 'POST', body: body(file('private-fill-video-create.mp4', corrupt, 'video/mp4')) })).status, 501, 'Caller bytes cannot broaden the fixed movie hash');
  const accepted = await (await send(movie('private-fill-video-create.mp4'))).json();assert.equal(accepted.sha256, VIDEO_SHA);
  const wrongSize = Buffer.from(poster);wrongSize.writeUInt32BE(33, 16);
  assert.equal((await send(posterFile(wrongSize))).status, 501);
  assert.equal(h.decoded.length, 0, 'Header bounds checked before decoder');
  const result = await (await send(posterFile())).json(), posterSha = createHash('sha256').update(poster).digest('hex');
  assert.equal(result.sha256, posterSha);assert.equal(h.decoded.length, 1);
  const movieResource = await h.window.__fillDefinitionResourceFixture.resource(accepted.asset_url), posterResource = await h.window.__fillDefinitionResourceFixture.resource(result.asset_url);
  assert.deepEqual(Buffer.from(movieResource.bytes), video);assert.deepEqual(Buffer.from(posterResource.bytes), poster);assert.equal(posterResource.mime, 'image/png');
  assert.equal(await h.window.__fillDefinitionResourceFixture.resource(result.asset_url + '?other=1'), null);
  const reload = service({ storage: h.storage });
  const restored = await reload.window.__fillDefinitionResourceFixture.resource(result.asset_url);
  assert.deepEqual(Buffer.from(restored.bytes), poster);assert.equal(reload.decoded.length, 1, 'Fresh realm validates retained native poster bytes again');
  for (const asset of [accepted.asset_url, result.asset_url]) assert.equal((await reload.window.fetch(`${path}/resolve`, { method: 'POST', body: JSON.stringify({ asset_urls: [asset] }) })).status, 200);
  const invalid = service({ posterColors: [80, 220] });
  await invalid.window.fetch(path, { method: 'POST', body: body(movie('private-fill-video-create.mp4')) });
  assert.equal((await invalid.window.fetch(path, { method: 'POST', body: body(posterFile()) })).status, 501, 'Unrelated decoded content is not a private video poster');
  const badStorage = new Map(h.storage), saved = JSON.parse([...badStorage.values()][0]);saved[0].sha256 = SHA;badStorage.set([...badStorage.keys()][0], JSON.stringify(saved));
  const tampered = service({ storage: badStorage });assert.equal(await tampered.window.__fillDefinitionResourceFixture.resource(result.asset_url), null);
  assert.equal(h.fetches.length + reload.fetches.length + invalid.fetches.length + tampered.fetches.length, 0);
});

test('actual VIDEO preparation decodes through media events, uploads its generated poster, and fences held movie before poster upload', async () => {
  const h = service(), globals = new Map(['window', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const data = { imageMap: { retained: '/existing.png' } }, media = [], canvasReads = [];
  class VideoBoundary extends EventTarget {
    videoWidth = 32;videoHeight = 24;duration = 1;readyState = 4;
    load() { if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata'))); }
    set currentTime(value) { this.seek = value;queueMicrotask(() => this.dispatchEvent(new Event('seeked'))); }
    removeAttribute(name) { if (name === 'src') this.src = ''; }
  }
  Object.assign(globalThis, { window: { FigmaViewerApi: { apiFetch: h.window.fetch } }, document: {
    body: { classList: { contains: () => false } }, createElement(name) {
      if (name === 'video') { const element = new VideoBoundary();media.push(element);return element; }
      assert.equal(name, 'canvas');return { width: 0, height: 0,
        getContext(type) { assert.equal(type, '2d');return { drawImage(...args) { canvasReads.push(args); } }; },
        toBlob(callback, mime) { assert.equal(mime, 'image/png');callback(new Blob([poster], { type: mime })); } };
    },
  } });
  try {
    const controller = createImageUploadController({ data, viewerContext: { documentId: DOC }, SUPPORTED_PASTE_IMAGE_MIME: /^image\/png$/, PASTE_IMAGE_MAX_BYTES: 1024, flashToolHint: text => assert.equal(text, 'Uploading video…') });
    const value = await controller.prepareMediaAsset(file('private-fill-video-create.mp4', video, 'video/mp4'), { isCurrent: () => true });
    assert.equal(value.mediaType, 'VIDEO');assert.equal(value.sha256, VIDEO_SHA);assert.equal(value.duration, 1);
    assert.equal(value.naturalWidth, 32);assert.equal(value.naturalHeight, 24);assert.equal(value.posterSha256, createHash('sha256').update(poster).digest('hex'));
    assert.deepEqual(Array.from(h.window.__fillDefinitionResourceFixture.uploads, row => row.name), ['private-fill-video-create.mp4', 'private-fill-video-create.mp4-poster.png']);
    assert.equal(media[0].seek, .1);assert.equal(media[0].src, '');assert.equal(canvasReads[0][0], media[0]);assert.deepEqual(canvasReads[0].slice(1), [0, 0, 32, 24]);
    assert.deepEqual(data.imageMap, { retained: '/existing.png' }, 'Preparation never installs either movie or poster into canonical imageMap');
    let current = true;h.window.__fillDefinitionResourceFixture.hold = true;
    const pending = controller.prepareMediaAsset(file('private-fill-video-held.mp4', video, 'video/mp4'), { isCurrent: () => current });
    while (h.window.__fillDefinitionResourceFixture.uploads.length !== 3) await new Promise(resolve => setTimeout(resolve, 1));
    current = false;h.window.__fillDefinitionResourceFixture.release();assert.equal(await pending, null);
    assert.equal(h.window.__fillDefinitionResourceFixture.uploads.length, 3, 'Late movie response cannot start its poster upload');
    assert.deepEqual(data.imageMap, { retained: '/existing.png' });assert.equal(media[1].src, '', 'Native metadata video released');
  } finally { for (const [key, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor);else delete globalThis[key]; } }
});

test('VIDEO Create oracle checks every native media field, both resource mappings and the exact style/consumer footprint', () => {
  const fixture = createInspectorFillFixture(), before = materializeFillResourceRecords(fixture, null, { nodes: [], variables: {}, collections: {}, pages: {} });
  const original = before.documents.get('fill-solid'), env = { utils, clonePaintList: copy, cloneStylePaintsForNode: node => copy(node.fills), nextDocumentStyleName: () => 'Style' };
  for (const name of ['rgbaParts', 'figmaColorChannelByte', 'rgbaFromPreciseParts', 'paintDisplayColor', 'defaultGradientCompanionColor', 'defaultPaintForType', 'styleRefForNode', 'paintStylePatch', 'createLocalStyleNode']) env[name] = native(name, env);
  original.fills = [env.defaultPaintForType('VIDEO', original.fills[0])];
  const assetUrl = `http://127.0.0.1:49872/assets/${DOC}/${VIDEO_SHA}.mp4`, posterSha = createHash('sha256').update(poster).digest('hex'), posterUrl = new URL(`${posterSha}.png`, assetUrl).href;
  const scratch = { imageMap: {} }, paint = createImageUploadController({ data: scratch }).mediaPaintFromAsset({ mediaType: 'VIDEO', assetUrl, renderUrl: assetUrl, sha256: VIDEO_SHA,
    mediaName: 'private-fill-video-create.mp4', naturalWidth: 32, naturalHeight: 24, duration: 1, posterAssetUrl: posterUrl, posterRenderUrl: posterUrl, posterSha256: posterSha }, original.fills[0]);
  const captured = { owner: 'document', id: original.id, record: original, version: 1 }, target = { owner: 'document', id: original.id, usages: [{ collection: 'fills', index: 0 }] };
  const snapshot = { context: {}, sources: [captured], targets: [target], primary: { ...target, collection: 'fills', index: 0 } };
  const planner = createPaintDefinitionCreatePlan({ readSource: () => captured, canEdit: () => true, projectSource: source => source.record,
    readPaintCollection: (node, collection) => node[collection], localObjectFromInspectorPaintDraft: () => assert.fail('Document-only fixture'),
    variableState: () => ({ collections: [], variables: [] }), collectionWritable: () => true, activeModes: () => ({}),
    createStyle: env.createLocalStyleNode, paintStylePatch: env.paintStylePatch, defaultPaintForType: env.defaultPaintForType,
    parseColor: utils.parseColorString, nextCollectionId: () => 'unused', nextModeId: () => 'unused', nextVariableId: () => 'unused', nextCollectionName: () => 'unused' });
  const name = 'Acceptance private VIDEO style', plan = planner.create(snapshot, { tab: 'style', name, stylePaints: [paint] }, { isCurrent: () => true });
  assert.ok(plan);const after = copy(before);for (const [id, record] of plan.documentRecords) after.documents.set(id, record);after.documents.set(plan.definition.record.id, plan.definition.record);
  const expected = assertFillResourceVideoCreate(before, after, { name, assetUrl, posterUrl, posterSha });assert.deepEqual(expected.imageMap, scratch.imageMap);assert.equal(Object.keys(expected.imageMap).length, 2);
  for (const property of ['duration', 'videoRef', 'posterRef', 'imageRef', 'originalImageWidth', 'muted']) {
    const changed = copy(after);delete changed.documents.get('fill-solid').fills[0][property];
    assert.throws(() => assertFillResourceVideoCreate(before, changed, { name, assetUrl, posterUrl, posterSha }), undefined, property);
  }
  const wrong = copy(after);wrong.documents.get('fill-other').x++;
  assert.throws(() => assertFillResourceVideoCreate(before, wrong, { name, assetUrl, posterUrl, posterSha }), /unselected/);
  assert.throws(() => assertFillResourceVideoCreate(before, after, { name, assetUrl, posterUrl: 'https://other.test/poster.png', posterSha }), /exact private/);
  assert.deepEqual(fixture, createInspectorFillFixture());
});
