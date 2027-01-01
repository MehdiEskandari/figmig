import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createQuickToolbarPixelBuffer } from './editor-react-quick-toolbar-capture.mjs';
import { createInspectorFillFixture, INSPECTOR_FILL_FIXTURE_NAME, materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';
import { assertFillDefinitionFixture, assertFillDefinitionFootprint, clickFillDefinitionControl, DEFINITION_SELECTORS } from './editor-react-inspector-fill-definition-capture.mjs';
import { createImageUploadController } from '../apps/viewer_app/viewer-app/image-upload-controller.js';

export const FILL_RESOURCE_DOCUMENT = '00000000-0000-4000-8000-000000000f71';
export const FILL_RESOURCE_WORKSPACE = '00000000-0000-4000-8000-000000000f72';
export const FILL_RESOURCE_SESSION = 'figmig:editor-inspector-fill-resources:v1';
export const FILL_RESOURCE_MARKER = 'private-fill-image-v1';
export const FILL_RESOURCE_SHA = '9afe81786e85f0888c352aaef6f873beb9055e30b301ed7509d8d24d44d9b68c';
export const FILL_RESOURCE_VIDEO_SHA = '207904f0e2c38cbe7dfdf00bd263829d667384628b20fedf712c97970e48567e';
// Fixed local AVFoundation H.264 fixture: ten identical 32×24 black/white frames,
// one second, no audio. Browser metadata/decoded poster remain actual native work.
export function createFillResourceVideoBuffer() {
  return Buffer.from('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', 'base64');
}
export const FILL_RESOURCE_LIMITS = Object.freeze([
  'The transport serves only the deterministic 32×24 PNG and one-second 32×24 H.264 movie plus its actually decoded native poster in an exact private document; no external upload/provider or user document is exercised.',
  'Canonical imageMap is read directly only in source builds. Release uses actual decoded preview, durable style/consumer records, resource GET and cold reload canvas pixels; it has no direct imageMap observation.',
  'Native imageMap is a session resource cache, not an undoable authored record. Undo/Redo asserts full authored records; retained accepted cache entries are permitted after Undo.',
  'Exact cross-phase resource pixels are compared after the public Zoom to selection action. Raw projections are retained; reload camera continuity is not verified by this resource test.',
  'VIDEO playback over time/audio, other codecs, crop, adjustments, upload failure/retry, local/mixed consumers and non-creation media entrances remain separate browser acceptance work.',
]);

/** Also serialized into the browser. No imported constants: the whitelist is
 * part of the private service boundary, not caller-controlled configuration. */
export function fillResourceUrlIsPrivate(href, marker) {
  const url = new URL(href), query = url.searchParams, hash = new URLSearchParams(url.hash.slice(1));
  return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && url.pathname === '/design/' && query.getAll('audit').join() === '1'
    && query.getAll('doc').join() === '00000000-0000-4000-8000-000000000f71'
    && query.getAll('manifest').length === 1 && ['/fixture.json', '/inspector-fill-fixture.json'].includes(query.get('manifest'))
    && [...query.keys()].every(key => ['manifest', 'audit', 'doc'].includes(key))
    && [...hash.keys()].every(key => ['page', 'selection'].includes(key))
    && hash.getAll('page').length <= 1 && (!hash.has('page') || hash.get('page') === 'page-1')
    && hash.getAll('selection').length <= 1 && (!hash.has('selection') || ['fill-solid', 'fill-other', 'fill-frame'].includes(hash.get('selection')))
    && marker === 'private-fill-image-v1';
}

/** Init script installs only on the exact private resource document. It cannot
 * proxy arbitrary URLs, multipart bodies or bytes. Held responses deliberately
 * ignore AbortSignal so the REAL native owner must reject late completion. */
export function installFillResourceServices({ uploadBytes, videoBytes }) {
  function guard(href, marker) {
    const url = new URL(href), query = url.searchParams, hash = new URLSearchParams(url.hash.slice(1));
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      && url.pathname === '/design/' && query.getAll('audit').join() === '1'
      && query.getAll('doc').join() === '00000000-0000-4000-8000-000000000f71'
      && query.getAll('manifest').length === 1 && ['/fixture.json', '/inspector-fill-fixture.json'].includes(query.get('manifest'))
      && [...query.keys()].every(key => ['manifest', 'audit', 'doc'].includes(key))
      && [...hash.keys()].every(key => ['page', 'selection'].includes(key))
      && hash.getAll('page').length <= 1 && (!hash.has('page') || hash.get('page') === 'page-1')
      && hash.getAll('selection').length <= 1 && (!hash.has('selection') || ['fill-solid', 'fill-other', 'fill-frame'].includes(hash.get('selection')))
      && marker === 'private-fill-image-v1';
  }
  if (!guard(location.href, sessionStorage.getItem('figmig:editor-inspector-fill-resources:v1'))) return false;
  if (sessionStorage.getItem('figmig:editor-inspector-fill-fixture:v1') !== '1') return false;
  const url = new URL(location.href), id = '00000000-0000-4000-8000-000000000f71', workspaceId = '00000000-0000-4000-8000-000000000f72';
  const sha = '9afe81786e85f0888c352aaef6f873beb9055e30b301ed7509d8d24d44d9b68c';
  if (!Array.isArray(uploadBytes) || uploadBytes.length !== 265 || !uploadBytes.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) throw Error('Private PNG bytes required');
  const videoSha = '207904f0e2c38cbe7dfdf00bd263829d667384628b20fedf712c97970e48567e';
  if (!Array.isArray(videoBytes) || videoBytes.length !== 1802 || !videoBytes.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) throw Error('Private MP4 bytes required');
  const nativeFetch = window.fetch.bind(window), releases = [], base = `/v1/documents/${id}`, workspace = `/v1/workspaces/${workspaceId}`;
  const assetUrl = `${url.origin}/assets/${id}/${sha}.png`;
  const videoUrl = `${url.origin}/assets/${id}/${videoSha}.mp4`;
  const service = window.__fillDefinitionResourceFixture = { calls: [], unexpected: [], uploads: [], completed: 0, hold: false,
    release() { releases.splice(0).forEach(resolve => resolve()); }, assetUrl, videoUrl };
  const current = () => guard(location.href, sessionStorage.getItem('figmig:editor-inspector-fill-resources:v1'));
  const response = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const reject = (path, method, reason) => { service.unexpected.push({ path, method, reason });return response(501, { detail: reason }); };
  const resources = new Map([[assetUrl, { bytes: uploadBytes, mime: 'image/png', sha256: sha }],
    [videoUrl, { bytes: videoBytes, mime: 'video/mp4', sha256: videoSha }]]);
  const movieNames = new Set(['private-fill-video-draft.mp4', 'private-fill-video-held.mp4', 'private-fill-video-create.mp4']);
  const completedMovies = new Set(), posters = new Map(), posterKey = 'figmig:editor-inspector-fill-resources:posters:v1';
  const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))].map(value => value.toString(16).padStart(2, '0')).join('');
  const validatePoster = async bytes => {
    if (!Array.isArray(bytes) || bytes.length < 60 || bytes.length > 16384 || !bytes.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) return false;
    if ([137, 80, 78, 71, 13, 10, 26, 10].some((value, i) => bytes[i] !== value)) return false;
    const header = new DataView(Uint8Array.from(bytes).buffer);
    if (header.getUint32(16) !== 32 || header.getUint32(20) !== 24) return false;
    let bitmap;
    try {
      bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }));
      if (bitmap.width !== 32 || bitmap.height !== 24) return false;
      const canvas = new OffscreenCanvas(32, 24), ctx = canvas.getContext('2d');ctx.drawImage(bitmap, 0, 0);
      return [8, 24].every((x, index) => [...ctx.getImageData(x, 12, 1, 1).data].every((value, channel) =>
        channel === 3 ? value === 255 : Math.abs(value - (index ? 255 : 0)) <= 4));
    } catch { return false; } finally { bitmap?.close(); }
  };
  // These are fixture service resources only, never application imageMap.
  // Keep exactly the browser-produced poster across a fresh realm so reload
  // reads the same bytes, and revalidate persisted fixture metadata before use.
  const resourcesReady = (async () => {
    let saved;try { saved = JSON.parse(sessionStorage.getItem(posterKey) || '[]'); } catch { saved = null; }
    if (!Array.isArray(saved) || saved.length > 3) return false;
    for (const entry of saved) {
      if (!entry || Object.keys(entry).sort().join() !== 'bytes,name,sha256' || !movieNames.has(entry.name?.replace(/-poster\.png$/, ''))
        || !entry.name.endsWith('-poster.png') || posters.has(entry.name) || !await validatePoster(entry.bytes)
        || await digest(entry.bytes) !== entry.sha256) return false;
      posters.set(entry.name, entry);
      resources.set(`${url.origin}/assets/${id}/${entry.sha256}.png`, { bytes: entry.bytes, mime: 'image/png', sha256: entry.sha256 });
    }
    return true;
  })();
  service.resource = async resourceUrl => current() && await resourcesReady ? resources.get(resourceUrl) || null : null;
  window.FIGMA_API_BASE = url.origin;
  window.fetch = async (input, init = {}) => {
    const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    const method = String(init.method || input?.method || 'GET').toUpperCase(), path = target.pathname;
    if (!current()) return reject(target.href, method, 'Private resource scope retired');
    if (target.origin !== url.origin) return reject(target.href, method, 'External request forbidden');
    if (!path.startsWith('/v1/')) return nativeFetch(input, init);
    service.calls.push({ path, method });
    // The real account service requests this bounded first members page while
    // the private document is open. No cursor, arbitrary limit or other query
    // inherits permission from that exact read-only route.
    const privateMembersQuery = method === 'GET' && path === `${workspace}/members`
      && target.search === '?limit=200';
    if (target.search && !privateMembersQuery) return reject(target.href, method, 'Unknown API query');
    if (method === 'GET' && path === '/v1/me') return response(200, { id: 'fill-resource-private-actor', display_name: 'Private resource fixture', email: 'resource@example.test' });
    if (method === 'GET' && path === '/v1/me/feature-flags') return response(200, { flags: { public_share: false } });
    if (method === 'GET' && path === '/v1/me/notification-prefs') return response(200, { preferences: {} });
    if (method === 'POST' && path === '/v1/auth/job-assets/session') return response(204);
    if (method === 'GET' && path === base) return response(200, { id, workspace_id: workspaceId, name: 'Inspector Fill migration fixture', owner_user_id: 'fill-resource-private-owner', your_role: 'editor', kind: 'design', schema_version: 1, document_revision: 1, manifest_url: new URL(url.searchParams.get('manifest'), url).href });
    if (path === `${base}/session` && method === 'POST') return response(503, { message: 'Private fixture intentionally has no realtime provider.' });
    if (method === 'POST' && path === `${base}/viewed`) return response(204);
    if (method === 'GET' && path === workspace) return response(200, { id: workspaceId, name: 'Private resource workspace', your_role: 'editor' });
    const lists = new Map([[`${base}/viewers`, 'viewers'], [`${base}/versions`, 'versions'], [`${base}/branches`, 'branches'], [`${base}/comments`, 'comments'], [`${base}/share`, 'shares'], [`${base}/edit-requests`, 'requests'], [`${workspace}/members`, 'members'], [`${workspace}/projects`, 'projects']]);
    if (method === 'GET' && lists.has(path)) return response(200, { [lists.get(path)]: [] });
    if (method === 'GET' && path === `${base}/edit-requests/mine`) return response(200, { request: null });
    if (method === 'POST' && path === `${base}/assets`) {
      if (!await resourcesReady) return reject(path, method, 'Invalid persisted private poster');
      const entries = typeof init.body?.entries === 'function' ? [...init.body.entries()] : [], file = entries[0]?.[1];
      if (entries.length !== 1 || entries[0][0] !== 'file' || typeof file?.arrayBuffer !== 'function') return reject(path, method, 'Unexpected multipart file');
      const image = ['private-fill-draft.png', 'private-fill-held.png', 'private-fill-create.png'].includes(file.name);
      const movie = movieNames.has(file.name), posterFor = String(file.name || '').replace(/-poster\.png$/, '');
      const poster = movieNames.has(posterFor) && file.name === `${posterFor}-poster.png` && completedMovies.has(posterFor);
      if (image && (file.type !== 'image/png' || file.size !== 265)
        || movie && (file.type !== 'video/mp4' || file.size !== 1802)
        || poster && (file.type !== 'image/png' || file.size < 60 || file.size > 16384)
        || !image && !movie && !poster) return reject(path, method, 'Unexpected multipart file');
      const bytes = [...new Uint8Array(await file.arrayBuffer())], hash = await digest(bytes);
      if (image && (hash !== sha || bytes.length !== uploadBytes.length || bytes.some((value, index) => value !== uploadBytes[index]))) return reject(path, method, 'Unexpected PNG bytes');
      if (movie && (hash !== videoSha || bytes.length !== videoBytes.length || bytes.some((value, index) => value !== videoBytes[index]))) return reject(path, method, 'Unexpected MP4 bytes');
      if (poster && !await validatePoster(bytes)) return reject(path, method, 'Unexpected decoded video poster');
      service.uploads.push({ name: file.name, type: file.type, size: file.size, sha256: hash });
      if (service.hold) await new Promise(resolve => releases.push(resolve));
      if (movie) completedMovies.add(file.name);
      const acceptedUrl = `${url.origin}/assets/${id}/${hash}.${movie ? 'mp4' : 'png'}`;
      if (poster) {
        const entry = { name: file.name, bytes, sha256: hash };posters.set(file.name, entry);
        resources.set(acceptedUrl, { bytes, mime: 'image/png', sha256: hash });
        sessionStorage.setItem(posterKey, JSON.stringify([...posters.values()]));
      }
      service.completed++;
      return response(200, { asset_url: acceptedUrl, download_url: acceptedUrl, sha256: hash, content_type: file.type });
    }
    if (method === 'POST' && path === `${base}/assets/resolve`) {
      let body;try { body = JSON.parse(init.body); } catch {}
      if (!await resourcesReady || !body || Object.keys(body).length !== 1 || !Array.isArray(body.asset_urls) || body.asset_urls.length !== 1 || !resources.has(body.asset_urls[0])) return reject(path, method, 'Unexpected asset resolution');
      return response(200, { assets: [{ asset_url: body.asset_urls[0], download_url: body.asset_urls[0] }] });
    }
    return reject(path, method, 'Unknown private API');
  };
  return true;
}

/** Persisted Yjs only, read into a detached document; never read/mutate live
 * Y.Doc state. Query actual checkpoint/outbox stores without creating a DB. */
export async function readFillResourceDurable() {
  function guard(href, marker) {
    const url = new URL(href), query = url.searchParams, hash = new URLSearchParams(url.hash.slice(1));
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      && url.pathname === '/design/' && query.getAll('audit').join() === '1'
      && query.getAll('doc').join() === '00000000-0000-4000-8000-000000000f71'
      && query.getAll('manifest').length === 1 && ['/fixture.json', '/inspector-fill-fixture.json'].includes(query.get('manifest'))
      && [...query.keys()].every(key => ['manifest', 'audit', 'doc'].includes(key))
      && [...hash.keys()].every(key => ['page', 'selection'].includes(key))
      && hash.getAll('page').length <= 1 && (!hash.has('page') || hash.get('page') === 'page-1')
      && hash.getAll('selection').length <= 1 && (!hash.has('selection') || ['fill-solid', 'fill-other', 'fill-frame'].includes(hash.get('selection')))
      && marker === 'private-fill-image-v1';
  }
  const id = '00000000-0000-4000-8000-000000000f71';
  if (!guard(location.href, sessionStorage.getItem('figmig:editor-inspector-fill-resources:v1'))) throw Error('Private resource durable scope required');
  const realtime = window.FigmaViewerRealtime;
  if (realtime?.documentId !== id || realtime?.offlineChanges?.durable !== true || !window.Y?.Doc || !window.Y?.applyUpdateV2) throw Error('Private resource durable Yjs owner unavailable');
  const names = new Set((await indexedDB.databases()).map(item => item.name));
  const read = async (name, storeName, request) => {
    if (!names.has(name)) return null;
    const database = await new Promise((resolve, reject) => { const request = indexedDB.open(name);request.onsuccess = () => resolve(request.result);request.onerror = () => reject(request.error); });
    try {
      if (!database.objectStoreNames.contains(storeName)) return null;
      return await new Promise((resolve, reject) => { const transaction = database.transaction(storeName, 'readonly'), pending = request(transaction.objectStore(storeName));let result;
        pending.onsuccess = () => { result = pending.result; };pending.onerror = () => reject(pending.error);
        transaction.oncomplete = () => resolve(result);transaction.onerror = transaction.onabort = () => reject(transaction.error || Error('Durable read failed'));
      });
    } finally { database.close(); }
  };
  const checkpoint = await read('figma-viewer-offline-documents', 'realtime-checkpoints', store => store.get(id));
  const updates = await read('figma-viewer-realtime', 'pending-yjs-updates', store => store.index('scopeKey').getAll(`${id}\u0000page-1`)) || [];
  const isolated = new window.Y.Doc();
  try {
    if (checkpoint?.realtimeState) {
      if (checkpoint.documentId !== id || Number(checkpoint.realtimeDocumentRevision) !== 1) throw Error('Foreign private checkpoint');
      window.Y.applyUpdateV2(isolated, new Uint8Array(checkpoint.realtimeState));
    }
    for (const entry of updates.sort((a, b) => Number(a.createdAt) - Number(b.createdAt) || String(a.id).localeCompare(String(b.id)))) {
      if (entry.documentId !== id || entry.pageId !== 'page-1' || entry.scopeKey !== `${id}\u0000page-1`) throw Error('Foreign private update');
      window.Y.applyUpdateV2(isolated, new Uint8Array(entry.update));
    }
    return { nodes: Object.entries(isolated.getMap('nodes').toJSON()), pages: isolated.getMap('pages').toJSON(),
      variables: isolated.getMap('variables').toJSON(), collections: isolated.getMap('variable-collections').toJSON() };
  } finally { isolated.destroy(); }
}

export function materializeFillResourceRecords(fixture, scene, durable) {
  const records = materializeInspectorFillRecords(fixture, scene);
  for (const [id, record] of durable.nodes) {
    assert.equal(typeof id, 'string');
    if (record === null) records.documents.delete(id);
    else {
      assert.equal(record.id, id, 'Durable identity must match its key');
      assert.ok(records.documents.has(id) || /^local-style-fill-[a-z0-9]+-[a-z0-9]{1,4}$/.test(id) && record.styleType === 'FILL' && record.pageId === null && record.parentId === null, 'Only exact authored native Fill definitions may be added');
      records.documents.set(id, structuredClone(record));
    }
  }
  return { ...records, definitions: { variables: durable.variables, collections: durable.collections }, pages: durable.pages };
}

export function assertFillResourceCreate(before, after, { name, assetUrl }) {
  assert.deepEqual(after.pages, before.pages, 'Resource Create cannot change page records');
  const oldPaint = before.documents.get('fill-solid').fills[0];
  assert.equal(oldPaint.type, 'IMAGE', 'Native creation Custom inherits IMAGE; parent type conversion is separate setup history');
  // Real converter is the oracle for its complete resource metadata footprint.
  const scratch = { imageMap: {} }, paint = createImageUploadController({ data: scratch }).mediaPaintFromAsset({
    mediaType: 'IMAGE', assetUrl, renderUrl: assetUrl, sha256: FILL_RESOURCE_SHA,
    mediaName: 'private-fill-create.png', naturalWidth: 32, naturalHeight: 24,
  }, oldPaint);
  const style = assertFillDefinitionFootprint(before, after, { targets: ['document:fill-solid'], kind: 'style', name, expectedPaints: [paint] });
  return { style, imageMap: scratch.imageMap };
}

export function assertFillResourceVideoCreate(before, after, { name, assetUrl, posterUrl, posterSha }) {
  assert.deepEqual(after.pages, before.pages, 'Resource Create cannot change page records');
  const oldPaint = before.documents.get('fill-solid').fills[0];
  assert.equal(oldPaint.type, 'VIDEO', 'Native creation Custom inherits VIDEO; parent type conversion is separate setup history');
  assert.match(posterSha, /^[a-f0-9]{64}$/);
  assert.equal(posterUrl, new URL(`${posterSha}.png`, assetUrl).href, 'Poster remains in the exact private resource directory');
  const scratch = { imageMap: {} }, paint = createImageUploadController({ data: scratch }).mediaPaintFromAsset({
    mediaType: 'VIDEO', assetUrl, renderUrl: assetUrl, sha256: FILL_RESOURCE_VIDEO_SHA,
    mediaName: 'private-fill-video-create.mp4', naturalWidth: 32, naturalHeight: 24, duration: 1,
    posterAssetUrl: posterUrl, posterRenderUrl: posterUrl, posterSha256: posterSha,
  }, oldPaint);
  const style = assertFillDefinitionFootprint(before, after, { targets: ['document:fill-solid'], kind: 'style', name, expectedPaints: [paint] });
  return { style, imageMap: scratch.imageMap };
}

/** Independent doc-backed phase after the normal definition helper. `shot`
 * must be the raw private runner screenshot callback, NOT base capture(), whose
 * doc-less boundary remains unchanged. Source requires exact imageMap by
 * default; release calls with sourceMapRequired:false and records that limit. */
export async function checkInspectorFillDefinitionResources({ page, checks, shot, emitArtifact, sourceMapRequired = true }) {
  assert.equal(process.env.FIGMIG_EDITOR_INSPECTOR_FILL_DEFINITION_RESOURCES, '1', 'Resource acceptance must be explicitly enabled');
  assert.notEqual(process.env.FIGMIG_EDITOR_INSPECTOR_FILL_LEGACY_BASELINE, '1', 'Resource acceptance requires React');
  assert.equal(typeof shot, 'function', 'Resource capture needs the raw private screenshot callback');
  const { fixture } = await assertFillDefinitionFixture(page), originalUrl = page.url(), original = new URL(originalUrl);
  const manifestUrl = new URL(original.searchParams.get('manifest'), original).href;
  const storage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const pixel = createQuickToolbarPixelBuffer();assert.equal(createHash('sha256').update(pixel).digest('hex'), FILL_RESOURCE_SHA);
  const video = createFillResourceVideoBuffer();assert.equal(createHash('sha256').update(video).digest('hex'), FILL_RESOURCE_VIDEO_SHA);
  const resourceUrl = new URL(original);resourceUrl.searchParams.delete('restore-local-scene');resourceUrl.searchParams.set('doc', FILL_RESOURCE_DOCUMENT);resourceUrl.hash = 'page=page-1';
  assert.equal(fillResourceUrlIsPrivate(resourceUrl.href, FILL_RESOURCE_MARKER), true);
  const assetUrl = `${original.origin}/assets/${FILL_RESOURCE_DOCUMENT}/${FILL_RESOURCE_SHA}.png`;
  const videoUrl = `${original.origin}/assets/${FILL_RESOURCE_DOCUMENT}/${FILL_RESOURCE_VIDEO_SHA}.mp4`;
  const assetPattern = `${original.origin}/assets/${FILL_RESOURCE_DOCUMENT}/*`;
  const evidence = { phases: [], requests: [], pixelReadiness: [], projections: [], renderer: [], mapInspected: false, limits: [...FILL_RESOURCE_LIMITS] }, assetGets = [];
  let phase = 'resource setup', failure;
  const assetRoute = async route => {
    assert.equal(fillResourceUrlIsPrivate(page.url(), FILL_RESOURCE_MARKER), true, 'Asset GET escaped private resource document');
    const requestUrl = route.request().url();assert.equal(route.request().method(), 'GET');
    const resource = await page.evaluate(url => window.__fillDefinitionResourceFixture.resource(url), requestUrl);
    assert.ok(resource, `Unknown private asset URL: ${requestUrl}`);
    const bytes = Buffer.from(resource.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'), resource.sha256);
    assetGets.push({ url: requestUrl, method: 'GET', mime: resource.mime, sha256: resource.sha256, range: route.request().headers().range || null });
    await route.fulfill({ status: 200, contentType: resource.mime, body: bytes });
  };
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.waitForFunction(() => { const viewport = document.getElementById('viewport');return viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling'); }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready;await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const eventually = async (read, accept, label) => { const deadline = Date.now() + 15000;let value;
    do { value = await read();if (accept(value)) return value;await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value, (_key, item) => item instanceof Map ? [...item] : item).slice(0, 8000)}`);
  };
  const form = page.locator(DEFINITION_SELECTORS.form), parent = page.locator(DEFINITION_SELECTORS.parent), custom = page.locator(DEFINITION_SELECTORS.custom);
  const click = locator => clickFillDefinitionControl(page, locator);
  const close = async () => {
    if (await custom.count()) { await click(custom.getByRole('button', { name: 'Close', exact: true }));await custom.waitFor({ state: 'hidden' }); }
    if (await form.count()) { await click(form.getByRole('button', { name: 'Close', exact: true }));await form.waitFor({ state: 'hidden' }); }
    if (await parent.count()) { await click(parent.getByRole('button', { name: 'Close', exact: true }));await parent.waitFor({ state: 'hidden' }); }
    await settle();
  };
  const select = async () => {
    await page.locator('[data-sidebar-mode="file"]:visible').first().click();
    const frame = page.locator('#sidebar-panel .layer-row[data-node-id="fill-frame"]');
    if (await frame.getAttribute('aria-expanded') !== 'true') await frame.locator('[data-toggle-id]').click();
    await page.locator('#sidebar-panel .layer-row[data-node-id="fill-solid"] .layer-name').click();await settle();
    assert.equal(await page.locator('[data-inspector-fill="react"]').count(), 1);
  };
  const read = async () => {
    assert.equal(fillResourceUrlIsPrivate(page.url(), FILL_RESOURCE_MARKER), true);
    const scene = await page.evaluate(name => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage).filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } }))
      .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, INSPECTOR_FILL_FIXTURE_NAME);
    return materializeFillResourceRecords(fixture, scene, await page.evaluate(readFillResourceDurable));
  };
  const map = async () => {
    const value = await page.evaluate(() => window.__figmaViewerDebug?.documentImageMapSnapshot?.() ?? null);
    if (sourceMapRequired) assert.notEqual(value, null, 'Source exact imageMap oracle required');
    if (value !== null) evidence.mapInspected = true;return value;
  };
  const snapshot = async name => {
    phase = name;await settle();assert.equal(fillResourceUrlIsPrivate(page.url(), FILL_RESOURCE_MARKER), true);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('figmig:editor-inspector-fill-resources:v1')), FILL_RESOURCE_MARKER);
    assert.equal(await page.locator('[data-color-picker-popover^="fills-"]').count(), 0);
    assert.ok(await parent.count() <= 1 && await form.count() <= 1 && await custom.count() <= 1, 'No duplicate parent/definition/Custom owner');
    const records = await read();evidence.phases.push({ name, records: { ...records, documents: [...records.documents] }, imageMap: await map() });return shot(name);
  };
  const open = async () => {
    await select();await page.locator('[data-inspector-fill-row="fills"][data-inspector-fill-index="0"] [data-inspector-fill-action="open-editor"]').first().click();
    await parent.waitFor({ state: 'visible' });await click(parent.getByRole('button', { name: 'New style or variable', exact: true }));
    await form.waitFor({ state: 'visible' });await click(form.getByRole('tab', { name: 'Style', exact: true }));
    await click(form.locator('[data-paint-nested-row="0"] .design-style-variable-create-paint-swatch'));
    await custom.waitFor({ state: 'visible' });await settle();
    assert.equal(await custom.getByRole('radiogroup', { name: 'Paint type', exact: true }).count(), 0,
      'Native styleVariableDraft Custom edits its captured type; it does not expose parent type conversion');
    await custom.locator('.design-color-picker-media-panel').waitFor({ state: 'visible' });
  };
  const upload = async (name, media = 'IMAGE') => {
    // The native overlay has pointer-events:none until its preview is hovered.
    await custom.locator('.design-color-picker-media-preview').hover();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), click(custom.locator('.design-color-picker-upload-button'))]);
    await chooser.setFiles({ name, mimeType: media === 'VIDEO' ? 'video/mp4' : 'image/png', buffer: media === 'VIDEO' ? video : pixel });
  };
  const preview = () => eventually(() => custom.locator('.design-color-picker-media-preview-image').evaluateAll(images => images.map(image => ({ src: image.currentSrc, complete: image.complete, width: image.naturalWidth, height: image.naturalHeight }))),
    rows => rows.length === 1 && rows[0].src === assetUrl && rows[0].complete && rows[0].width === 32 && rows[0].height === 24, 'Real private PNG decoded in Custom preview');
  const equal = (expected, label) => eventually(read, value => isDeepStrictEqual(value, expected), label);
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+${redo ? 'Shift+' : ''}z`);await settle(); };
  const pixels = async encoded => page.evaluate(async ({ encoded, points }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d');ctx.drawImage(bitmap, 0, 0);bitmap.close();
    return points.map(point => { const client = window.FigmaViewerRuntime.clientPointFromWorld(point.x, point.y), rect = window.FigmaViewerRuntime.getCanvasClientRect();
      const x = client.clientX ?? client.x, y = client.clientY ?? client.y;
      if (![x, y].every(Number.isFinite) || x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) throw Error('Resource canvas sample outside actual viewport');
      return [...ctx.getImageData(Math.round(x * canvas.width / innerWidth), Math.round(y * canvas.height / innerHeight), 1, 1).data]; });
  }, { encoded, points: [0.25, 0.75].map(fraction => { const node = fixture.nodes.find(node => node.id === 'fill-solid');return { x: node.x + node.width * fraction, y: node.y + node.height / 2 }; }) });
  const rendererObservation = label => page.evaluate(label => {
    // Observe already-published source diagnostics only. Do not invoke bitmap
    // requests, refresh, render, asset flush or any state-changing debug port.
    if (sessionStorage.getItem('figmig:editor-inspector-fill-resources:v1') !== 'private-fill-image-v1'
      || new URL(location.href).searchParams.get('doc') !== '00000000-0000-4000-8000-000000000f71') throw Error('Private renderer observation scope required');
    const debug = window.__figmaViewerDebug;
    if (!debug) return { label, available: false };
    const raster = debug.sceneDocumentRasterState, node = debug.nodeById?.get('fill-solid');
    let audit = null;try { audit = JSON.parse(document.getElementById('viewer-performance-audit-snapshot')?.textContent || 'null'); } catch {}
    const markup = String(raster?.markup || ''), needle = 'data-node-id="fill-solid"', index = markup.indexOf(needle);
    return { label, available: true, resolver: debug.documentAssetResolverSnapshot?.() || null,
      tiles: debug.__tileStatus?.() || null,
      sourceNode: node ? { id: node.id, pageId: node.pageId, fills: node.fills, fillStyleRef: node.fillStyleRef } : null,
      raster: raster ? { pageId: raster.pageId, identityKey: raster.identityKey, contentRevision: raster.contentRevision,
        imageReady: !!raster.image, pending: !!raster.pendingMarkup, markupLength: markup.length,
        includesNode: index >= 0, includesAsset: !!node?.fills?.[0]?.imageUrl && markup.includes(node.fills[0].imageUrl),
        selectionMarkup: index < 0 ? '' : markup.slice(Math.max(0, index - 80), index + 2200) } : null,
      audit: audit ? { pageId: audit.pageId, selection: audit.selection, sceneMembership: audit.sceneMembership,
        raster: audit.raster, tiles: audit.tiles } : null };
  }, label);
  const paintedImage = async (name, media = 'IMAGE') => {
    const readProjection = () => page.evaluate(node => {
      const runtime = window.FigmaViewerRuntime, state = runtime.getStateSnapshot();
      if (state.selectedId !== node.id) throw Error('Resource pixel projection must retain its selected fixture node');
      const root = document.getElementById('scene-root'), rect = root?.getBoundingClientRect();
      const topLeft = runtime.clientPointFromWorld(node.x, node.y), bottomRight = runtime.clientPointFromWorld(node.x + node.width, node.y + node.height);
      return { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, camera: state.viewport,
        scene: rect ? { origin: runtime.scenePointFromClient(rect.left, rect.top),
          width: root.offsetWidth, height: root.offsetHeight,
          clientRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } } : null,
        selectedViewportRect: { x: topLeft.clientX, y: topLeft.clientY,
          width: bottomRight.clientX - topLeft.clientX, height: bottomRight.clientY - topLeft.clientY },
        points: [0.25, 0.75].map(fraction => runtime.clientPointFromWorld(node.x + node.width * fraction, node.y + node.height / 2)) };
    }, (() => { const node = fixture.nodes.find(node => node.id === 'fill-solid');return { id: node.id, x: node.x, y: node.y, width: node.width, height: node.height }; })());
    const beforeNormalization = await readProjection();
    // Reload restores its own pan, while this PNG has a per-row color ramp.
    // Use the real public Zoom to selection action at every comparison so
    // exact RGB equality also means the same projected screenshot samples.
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press('Shift+2');await settle();
    const projection = await readProjection();
    const comparable = value => ({ width: value.width, height: value.height, dpr: value.dpr,
      selectedViewportRect: value.selectedViewportRect, points: value.points });
    const priorProjection = evidence.projections.find(value => value.media === media);
    if (priorProjection) assert.deepEqual(comparable(projection), comparable(priorProjection.projection),
      'Exact cross-phase media pixels require identical actual public camera projection');
    evidence.projections.push({ name, media, beforeNormalization, projection });
    const began = Date.now(), expected = media === 'VIDEO' ? [[0, 0, 0, 255], [255, 255, 255, 255]] : [[70, 164, 180, 255], [220, 90, 88, 255]];
    evidence.renderer.push(await rendererObservation(`${name}:before`));
    const matches = samples => samples.length === expected.length && samples.every((pixel, index) => pixel.length === 4
      && pixel.every((channel, part) => Math.abs(channel - expected[index][part]) <= (part === 3 ? 0 : 4)));
    let samples, attempts = 0;
    do {
      samples = await pixels((await shot(name)).toString('base64'));attempts++;
      if (evidence.pixelReadiness.length < 120) evidence.pixelReadiness.push({ name, ms: Date.now() - began, samples });
      if (matches(samples)) { evidence.renderer.push(await rendererObservation(`${name}:ready`));return samples; }
      await page.waitForTimeout(200);
    } while (Date.now() - began < 15000);
    evidence.renderer.push(await rendererObservation(`${name}:timeout`));
    assert.fail(`${name}: actual media interior never reached known fixture pixels after ${attempts} samples; actual=${JSON.stringify(samples)}, expected=${JSON.stringify(expected)}`);
  };
  try {
    await page.addInitScript(installFillResourceServices, { uploadBytes: [...pixel], videoBytes: [...video] });
    await page.goto(manifestUrl);
    await page.evaluate(({ session, marker, fileName }) => {
      for (const storage of [localStorage, sessionStorage]) for (const key of Object.keys(storage)) if (key.startsWith('figma-viewer:local-scene:')) {
        try { if (JSON.parse(storage.getItem(key))?.fileName === fileName) storage.removeItem(key); } catch {}
      }
      sessionStorage.setItem(session, marker);sessionStorage.setItem('figmig:editor-inspector-fill-fixture:v1', '1');
    }, { session: FILL_RESOURCE_SESSION, marker: FILL_RESOURCE_MARKER, fileName: INSPECTOR_FILL_FIXTURE_NAME });
    await page.route(assetPattern, assetRoute);await page.goto(resourceUrl.href);await settle();await select();
    assert.equal(await page.locator('body').evaluate(body => body.classList.contains('viewer-mode-readonly')), false);
    const pristine = await read();
    assert.deepEqual([...pristine.documents.keys()], fixture.nodes.map(node => node.id), 'Private resource document must start pristine');
    // Native creation Custom deliberately has no type chooser. Enter IMAGE
    // through the actual parent UI first, then separate that authored edit
    // from the single creation history boundary under test.
    phase = 'fill-resource-image-setup';
    await page.locator('[data-inspector-fill-row="fills"][data-inspector-fill-index="0"] [data-inspector-fill-action="open-editor"]').first().click();
    await parent.waitFor({ state: 'visible' });await click(parent.getByRole('radio', { name: 'Image', exact: true }));
    await eventually(read, value => value.documents.get('fill-solid').fills[0]?.type === 'IMAGE', 'Parent Image type persists before creation begins');
    await close();
    const before = await read(), beforeMap = await map();
    phase = 'fill-resource-private-preview';await open();await upload('private-fill-draft.png');await preview();
    await equal(before, 'Upload preview cannot mutate any authored record');assert.deepEqual(await map(), beforeMap);
    await snapshot(phase);await close();await equal(before, 'Cancelling ready upload preserves complete records');assert.deepEqual(await map(), beforeMap);
    checks.push('Creation Custom IMAGE uses an actual FileList and native multipart upload, decodes the exact private PNG, and Cancel leaves all authored records and source-observed canonical imageMap unchanged');

    phase = 'fill-resource-held-retirement';await open();await page.evaluate(() => { window.__fillDefinitionResourceFixture.hold = true; });await upload('private-fill-held.png');
    await eventually(() => page.evaluate(() => window.__fillDefinitionResourceFixture.uploads.length), count => count === 2, 'Held real upload reached private service');
    await close();await open();
    await page.evaluate(() => { window.__fillDefinitionResourceFixture.hold = false;window.__fillDefinitionResourceFixture.release(); });
    await eventually(() => page.evaluate(() => window.__fillDefinitionResourceFixture.completed), count => count === 2, 'Retired upload actually returned');await settle();
    assert.equal(await custom.locator('.design-color-picker-media-preview-image').count(), 0, 'Retired upload must not populate the newer Custom draft');
    await equal(before, 'Late retired upload cannot mutate authored records');assert.deepEqual(await map(), beforeMap);await snapshot(phase);await close();
    checks.push('An upload held across actual form Close and a newer Custom owner returns from transport but cannot populate the new draft, records or source-observed canonical imageMap');

    phase = 'fill-resource-create-history';await open();await upload('private-fill-create.png');await preview();await equal(before, 'Final ready image remains a private draft before Create');assert.deepEqual(await map(), beforeMap);
    await click(custom.getByRole('button', { name: 'Close', exact: true }));await custom.waitFor({ state: 'hidden' });
    const name = 'Acceptance private IMAGE style';await form.getByRole('textbox', { name: 'Name', exact: true }).fill(name);await page.keyboard.press('Enter');await form.waitFor({ state: 'hidden' });await settle();
    const after = await eventually(read, current => [...current.documents.values()].some(record => record.styleType === 'FILL' && record.name === name), 'Created style is present in actual durable records');
    const expected = assertFillResourceCreate(before, after, { name, assetUrl });
    if (beforeMap !== null) assert.deepEqual(await map(), { ...beforeMap, ...expected.imageMap });
    await close();await page.mouse.move(10, 500);await snapshot('fill-resource-created');
    const committedPixels = await paintedImage('fill-resource-created-paint-ready');
    await history(false);await equal(before, 'Exactly one Undo restores every definition and consumer record');await snapshot('fill-resource-undone');
    await history(true);await equal(after, 'Exactly one Redo restores the complete IMAGE style and consumer');await snapshot('fill-resource-redone');
    assert.deepEqual(await paintedImage('fill-resource-redone-paint-ready'), committedPixels, 'Redo paints the same uploaded image interior');
    evidence.requests.push(await page.evaluate(() => ({ uploads: window.__fillDefinitionResourceFixture.uploads, calls: window.__fillDefinitionResourceFixture.calls, unexpected: window.__fillDefinitionResourceFixture.unexpected })));
    assert.equal(evidence.requests[0].uploads.length, 3);assert.deepEqual(evidence.requests[0].unexpected, []);
    const beforeReload = await page.evaluate(() => performance.timeOrigin);await page.reload();await settle();await select();
    assert.notEqual(await page.evaluate(() => performance.timeOrigin), beforeReload, 'Reload must create a fresh document realm');
    await equal(after, 'Cold reload preserves full durable definition and consumer records');
    const attached = page.locator('[data-inspector-fill="react"] .design-fill-consumed-style-title');
    assert.equal(await attached.getAttribute('aria-label'), name, 'Reload retains the attached Style summary');
    await attached.click();await parent.waitFor({ state: 'visible' });
    await click(parent.getByRole('tab', { name: 'Custom', exact: true }));await settle();
    await eventually(() => parent.locator('.design-color-picker-media-preview-image').evaluateAll(images => images.map(image => ({ src: image.currentSrc, width: image.naturalWidth, height: image.naturalHeight, complete: image.complete }))),
      rows => rows.some(row => row.src === assetUrl && row.complete && row.width === 32 && row.height === 24), 'Cold resource preview decodes canonical asset');
    await close();await equal(after, 'Reloaded attached Style inspection is read-only');
    await page.mouse.move(10, 500);await snapshot('fill-resource-reloaded');
    assert.deepEqual(await paintedImage('fill-resource-reloaded-paint-ready'), committedPixels, 'Cold reload paints the same image interior');
    evidence.requests.push(await page.evaluate(() => ({ calls: window.__fillDefinitionResourceFixture.calls, unexpected: window.__fillDefinitionResourceFixture.unexpected })));
    assert.deepEqual(evidence.requests[1].unexpected, []);assert.ok(evidence.requests[1].calls.some(row => row.path.endsWith('/assets/resolve') && row.method === 'POST'), 'Cold native asset resolver runs');
    assert.ok(assetGets.length > 0, 'Actual private asset bytes requested');
    checks.push('Create atomically stores one IMAGE style and its captured consumer, installs the source-observed resource map, passes complete-record one Undo/Redo, and cold reload resolves/decodes/paints the same private image');

    // VIDEO follows the same real captured creation owner, using actual native
    // metadata decode and poster extraction. No injected paint/asset metadata.
    phase = 'fill-resource-video-setup';
    await attached.click();await parent.waitFor({ state: 'visible' });
    await click(parent.getByRole('tab', { name: 'Custom', exact: true }));
    await click(parent.getByRole('radio', { name: 'Video', exact: true }));
    await eventually(read, value => value.documents.get('fill-solid').fills[0]?.type === 'VIDEO', 'Parent Video type persists before creation begins');
    await close();
    const videoBefore = await read(), videoBeforeMap = await map();
    const videoPreview = async (owner, filename) => {
      const poster = await eventually(() => page.evaluate(filename => window.__fillDefinitionResourceFixture.uploads.find(row => row.name === `${filename}-poster.png`) || null, filename),
        value => value?.type === 'image/png' && /^[a-f0-9]{64}$/.test(value.sha256), 'Actual native extracted poster uploaded after its movie');
      const posterUrl = `${original.origin}/assets/${FILL_RESOURCE_DOCUMENT}/${poster.sha256}.png`;
      const decoded = await eventually(() => owner.locator('.design-color-picker-media-preview-video').evaluateAll(videos => videos.map(video => ({ src: video.currentSrc, poster: video.poster,
        width: video.videoWidth, height: video.videoHeight, duration: video.duration, ready: video.readyState, paused: video.paused }))),
        rows => rows.length === 1 && rows[0].src === videoUrl && rows[0].poster === posterUrl && rows[0].width === 32 && rows[0].height === 24 && rows[0].duration === 1 && rows[0].ready >= 1,
        'Real MP4 metadata and its native poster reach the VIDEO preview');
      await page.evaluate(async url => { const image = new Image();image.src = url;await image.decode();if (image.naturalWidth !== 32 || image.naturalHeight !== 24) throw Error('Native video poster dimensions changed'); }, posterUrl);
      return { posterUrl, posterSha: poster.sha256, decoded };
    };
    phase = 'fill-resource-video-private-preview';await open();await upload('private-fill-video-draft.mp4', 'VIDEO');
    const draftVideo = await videoPreview(custom, 'private-fill-video-draft.mp4');
    evidence.phases.push({ name: `${phase}:decoded`, ...draftVideo });
    await equal(videoBefore, 'VIDEO private preview cannot mutate any authored record');assert.deepEqual(await map(), videoBeforeMap);
    await snapshot(phase);await close();await equal(videoBefore, 'Cancelling ready VIDEO preserves complete records');assert.deepEqual(await map(), videoBeforeMap);
    checks.push('Creation Custom VIDEO uses the exact local MP4 through real FileList/native metadata decode and poster upload; preview reports 32×24 and one second while Cancel preserves complete authored records and source-observed imageMap');

    phase = 'fill-resource-video-held-retirement';await open();await page.evaluate(() => { window.__fillDefinitionResourceFixture.hold = true; });
    await upload('private-fill-video-held.mp4', 'VIDEO');
    await eventually(() => page.evaluate(() => window.__fillDefinitionResourceFixture.uploads.length), count => count === 3, 'Held VIDEO upload reaches private service after the ready movie and poster');
    await close();await open();
    await page.evaluate(() => { window.__fillDefinitionResourceFixture.hold = false;window.__fillDefinitionResourceFixture.release(); });
    await eventually(() => page.evaluate(() => window.__fillDefinitionResourceFixture.completed), count => count === 3, 'Retired VIDEO upload actually returns');await settle();
    assert.equal(await custom.locator('.design-color-picker-media-preview-video').count(), 0, 'Retired movie must not populate the newer Custom draft');
    assert.equal(await page.evaluate(() => window.__fillDefinitionResourceFixture.uploads.some(row => row.name === 'private-fill-video-held.mp4-poster.png')), false, 'Retired native operation cannot upload its extracted poster');
    await equal(videoBefore, 'Late retired VIDEO cannot mutate authored records');assert.deepEqual(await map(), videoBeforeMap);await snapshot(phase);await close();
    checks.push('Held VIDEO completion after Close/new Custom cannot attach its movie, upload its poster, write captured records or install canonical resources');

    phase = 'fill-resource-video-create-history';await open();await upload('private-fill-video-create.mp4', 'VIDEO');
    const createdVideo = await videoPreview(custom, 'private-fill-video-create.mp4');
    await equal(videoBefore, 'Final ready VIDEO remains private before Create');assert.deepEqual(await map(), videoBeforeMap);
    await click(custom.getByRole('button', { name: 'Close', exact: true }));await custom.waitFor({ state: 'hidden' });
    const videoName = 'Acceptance private VIDEO style';await form.getByRole('textbox', { name: 'Name', exact: true }).fill(videoName);await page.keyboard.press('Enter');await form.waitFor({ state: 'hidden' });await settle();
    const videoAfter = await eventually(read, current => [...current.documents.values()].some(record => record.styleType === 'FILL' && record.name === videoName), 'Created VIDEO style is durably present');
    const expectedVideo = assertFillResourceVideoCreate(videoBefore, videoAfter, { name: videoName, assetUrl: videoUrl, ...createdVideo });
    if (videoBeforeMap !== null) assert.deepEqual(await map(), { ...videoBeforeMap, ...expectedVideo.imageMap });
    await close();await page.mouse.move(10, 500);await snapshot('fill-resource-video-created');
    const videoPixels = await paintedImage('fill-resource-video-created-paint-ready', 'VIDEO');
    await history(false);await equal(videoBefore, 'One Undo restores every pre-VIDEO definition and consumer record');await snapshot('fill-resource-video-undone');
    await history(true);await equal(videoAfter, 'One Redo restores the complete VIDEO style and consumer');await snapshot('fill-resource-video-redone');
    assert.deepEqual(await paintedImage('fill-resource-video-redone-paint-ready', 'VIDEO'), videoPixels, 'Redo paints the same native video poster');
    const videoRequests = await page.evaluate(() => ({ uploads: window.__fillDefinitionResourceFixture.uploads, calls: window.__fillDefinitionResourceFixture.calls, unexpected: window.__fillDefinitionResourceFixture.unexpected }));
    assert.deepEqual(videoRequests.uploads.map(row => row.name), ['private-fill-video-draft.mp4', 'private-fill-video-draft.mp4-poster.png', 'private-fill-video-held.mp4', 'private-fill-video-create.mp4', 'private-fill-video-create.mp4-poster.png']);
    assert.deepEqual(videoRequests.unexpected, []);evidence.requests.push(videoRequests);
    const videoBeforeReload = await page.evaluate(() => performance.timeOrigin);await page.reload();await settle();await select();
    assert.notEqual(await page.evaluate(() => performance.timeOrigin), videoBeforeReload, 'VIDEO reload must create a fresh realm');
    await equal(videoAfter, 'Cold reload preserves complete durable VIDEO style and consumer records');
    assert.equal(await attached.getAttribute('aria-label'), videoName);
    await attached.click();await parent.waitFor({ state: 'visible' });await click(parent.getByRole('tab', { name: 'Custom', exact: true }));await settle();
    await eventually(() => parent.locator('.design-color-picker-media-preview-video').evaluateAll(videos => videos.map(video => ({ src: video.currentSrc, poster: video.poster, width: video.videoWidth, height: video.videoHeight, duration: video.duration, ready: video.readyState }))),
      rows => rows.length === 1 && rows[0].src === videoUrl && rows[0].poster === createdVideo.posterUrl && rows[0].width === 32 && rows[0].height === 24 && rows[0].duration === 1 && rows[0].ready >= 1,
      'Cold reload decodes canonical VIDEO and retained native poster');
    await close();await equal(videoAfter, 'Reloaded VIDEO Style inspection is read-only');
    await page.mouse.move(10, 500);await snapshot('fill-resource-video-reloaded');
    assert.deepEqual(await paintedImage('fill-resource-video-reloaded-paint-ready', 'VIDEO'), videoPixels, 'Cold reload paints the same native poster');
    const videoReloadRequests = await page.evaluate(() => ({ calls: window.__fillDefinitionResourceFixture.calls, unexpected: window.__fillDefinitionResourceFixture.unexpected }));
    assert.deepEqual(videoReloadRequests.unexpected, []);evidence.requests.push(videoReloadRequests);
    assert.ok(videoReloadRequests.calls.some(row => row.path.endsWith('/assets/resolve') && row.method === 'POST'), 'Cold native VIDEO/poster resolver runs');
    assert.ok(assetGets.some(row => row.url === videoUrl && row.mime === 'video/mp4'), 'Actual private MP4 bytes requested');
    assert.ok(assetGets.some(row => row.url === createdVideo.posterUrl && row.mime === 'image/png'), 'Actual native poster bytes requested');
    checks.push('Create atomically stores complete VIDEO metadata, native poster and captured Style consumer with both source-observed resource mappings; exact records survive one Undo/Redo and cold reload, real video metadata decodes and canvas poster pixels remain exact after public camera normalization');

  } catch (error) {
    failure = new Error(`[${phase}] ${String(error?.stack || error).slice(0, 6500)}`, { cause: error });
    try { await shot('fill-resource-failure'); } catch {}
  } finally {
    const errors = [], cleanup = async (label, action) => { try { await action(); } catch (error) { errors.push(new Error(`${label}: ${String(error?.stack || error).slice(0, 2000)}`, { cause: error })); } };
    await cleanup('release held fixture upload', () => page.evaluate(() => window.__fillDefinitionResourceFixture?.release()));
    await cleanup('inert original manifest', () => page.goto(manifestUrl));
    await cleanup('remove private asset route', () => page.unroute(assetPattern, assetRoute));
    await cleanup('restore private storage', () => page.evaluate(({ local, session }) => { localStorage.clear();sessionStorage.clear();for (const [key, value] of local) localStorage.setItem(key, value);for (const [key, value] of session) sessionStorage.setItem(key, value); }, storage));
    await cleanup('restore original fixture', async () => { await page.goto(originalUrl);await settle();await assertFillDefinitionFixture(page); });
    if (emitArtifact) await cleanup('resource evidence', () => emitArtifact('fill-definition-resources.json', { ...evidence, assetGets, failure: failure?.message || null, cleanupErrors: errors.map(error => error.message) }));
    if (errors.length) failure = new AggregateError([failure, ...errors].filter(Boolean), [failure, ...errors].filter(Boolean).map(error => error.message).join('\n'));
  }
  if (failure) throw failure;
  checks.push('Resource fixture restores its original private manifest URL and both storage areas; the exact service retires with its session marker');
  return evidence;
}
