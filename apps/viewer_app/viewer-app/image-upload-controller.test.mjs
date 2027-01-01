import assert from 'node:assert/strict';
import test from 'node:test';

import { createImageUploadController } from './image-upload-controller.js';

function createHarness(overrides = {}) {
  const base = {
    el: {
      sceneStage: {
        getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 80 }),
      },
    },
    state: {},
    flashToolHint: () => {},
    data: { imageMap: {} },
    currentPage: () => ({ id: 'page-1' }),
    nextDocumentNodeName: () => 'Image',
    createLocalNodeId: () => 'local-node-a1b2c',
    roundMetric: (value) => value,
    addNodeToPageIndex: () => {},
    childrenById: new Map([['page-1', []]]),
    syncNodeRecord: () => {},
    normalizeSiblingOrder: () => {},
    pushLocalHistorySnapshot: () => {},
    withLocalHistorySuppressed: callback => callback(),
    structuralMutationFinalize: () => {},
    scenePointFromClient: () => ({ worldX: 1, worldY: 2 }),
    viewerContext: { documentId: 'doc-1' },
    PASTE_IMAGE_MAX_BYTES: 10 * 1024 * 1024,
    SUPPORTED_PASTE_IMAGE_MIME: /image\/(png|jpe?g|gif|webp|svg\+xml)/i,
    PASTE_VIDEO_MAX_BYTES: 300 * 1024 * 1024,
    SUPPORTED_PASTE_VIDEO_MIME: /video\/(mp4|quicktime|webm)/i,
  };
  for (const key of Object.keys(overrides)) {
    base[key] = overrides[key];
  }
  return createImageUploadController(base);
}

test('image upload controller identifies clipboard text targets', () => {
  const controller = createHarness();
  assert.equal(controller.viewerPasteEventTargetsTextInput({ tagName: 'INPUT' }), true);
  assert.equal(controller.viewerPasteEventTargetsTextInput({ tagName: 'textarea' }), true);
  assert.equal(controller.viewerPasteEventTargetsTextInput({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(controller.viewerPasteEventTargetsTextInput({ tagName: 'DIV' }), false);
});

test('image upload controller extracts first clipboard image file', () => {
  const controller = createHarness();
  const imageItem = {
    kind: 'file',
    type: 'image/png',
    getAsFile: () => ({ id: 'item' }),
  };
  const clipboardData = {
    items: [null, imageItem],
    files: [{ type: 'text/plain' }],
  };
  assert.deepEqual(controller.viewerExtractFirstClipboardImage(clipboardData), { id: 'item' });
});

test('image upload controller bails on oversized images when upload is blocked', async () => {
  let hint = '';
  const controller = createHarness({
    flashToolHint: (message) => {
      hint = message;
    },
  });
  const result = await controller.uploadImageAsset({ type: 'image/png', size: 11 * 1024 * 1024 });
  assert.equal(result, null);
  assert.equal(hint.includes('Image too large'), true);
});

test('image upload controller bails without apiFetch', async () => {
  const previousWindow = globalThis.window;
  try {
    globalThis.window = {};
    const controller = createHarness({
      viewerContext: { documentId: 'doc-1' },
    });
    const file = { type: 'image/png', size: 1000, name: 'foo.png' };
    const result = await controller.uploadImageAsset(file);
    assert.equal(result, null);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('image insertion persists the canonical URL while rendering the signed URL', () => {
  let inserted = null;
  const data = { imageMap: {} };
  const controller = createHarness({
    data,
    syncNodeRecord: (_id, node) => {
      inserted = node;
    },
  });
  const nodeId = controller.insertImageNodeFromAsset({
    assetUrl: '/assets/test.png',
    renderUrl: '/assets/test.png?signature=short-lived',
    sha256: 'abc123',
    naturalWidth: 400,
    naturalHeight: 80,
    worldRect: { x: 20, y: 30, width: 240, height: 120 },
  });

  assert.equal(nodeId, 'local-node-a1b2c');
  assert.deepEqual({ x: inserted.x, y: inserted.y, width: inserted.width, height: inserted.height }, {
    x: 20,
    y: 30,
    width: 240,
    height: 120,
  });
  assert.equal(inserted.fills[0].imageUrl, '/assets/test.png');
  assert.equal(
    data.imageMap[inserted.fills[0].imageRef],
    '/assets/test.png?signature=short-lived',
  );
  assert.equal(inserted.fills[0].imageScaleMode, 'FILL');
});

test('direct media placement keeps original dimensions like Figma', () => {
  let inserted = null;
  const controller = createHarness({
    syncNodeRecord: (_id, node) => {
      inserted = node;
    },
  });
  controller.insertMediaNodeFromAsset({
    assetUrl: '/assets/original.png',
    renderUrl: '/assets/original.png?signed=1',
    sha256: 'image-original',
    naturalWidth: 1600,
    naturalHeight: 900,
    worldX: 200,
    worldY: 300,
  });
  assert.deepEqual(
    { x: inserted.x, y: inserted.y, width: inserted.width, height: inserted.height },
    { x: -600, y: -150, width: 1600, height: 900 },
  );
});

test('video insertion persists canonical video and poster bindings on a rectangle fill', () => {
  let inserted = null;
  const data = { imageMap: {} };
  const controller = createHarness({
    data,
    nextDocumentNodeName: (kind) => kind,
    syncNodeRecord: (_id, node) => {
      inserted = node;
    },
  });
  controller.insertMediaNodeFromAsset({
    mediaType: 'VIDEO',
    mediaName: 'demo.mp4',
    assetUrl: '/assets/demo.mp4',
    renderUrl: '/assets/demo.mp4?signature=video',
    sha256: 'video123',
    naturalWidth: 640,
    naturalHeight: 360,
    duration: 2.5,
    posterAssetUrl: '/assets/demo-poster.png',
    posterRenderUrl: '/assets/demo-poster.png?signature=poster',
    posterSha256: 'poster123',
    worldRect: { x: 10, y: 20, width: 320, height: 180 },
  });

  const paint = inserted.fills[0];
  assert.equal(inserted.type, 'RECTANGLE');
  assert.equal(inserted.name, 'Video');
  assert.equal(paint.type, 'VIDEO');
  assert.equal(paint.videoUrl, '/assets/demo.mp4');
  assert.equal(paint.posterUrl, '/assets/demo-poster.png');
  assert.equal(paint.imageUrl, '/assets/demo-poster.png');
  assert.equal(paint.duration, 2.5);
  assert.equal(data.imageMap[paint.videoRef], '/assets/demo.mp4?signature=video');
  assert.equal(data.imageMap[paint.posterRef], '/assets/demo-poster.png?signature=poster');
});

test('media policy recognizes Figma video formats and enforces the video limit', async () => {
  let hint = '';
  const controller = createHarness({
    flashToolHint: (message) => {
      hint = message;
    },
  });
  assert.equal(controller.mediaKindForBlob({ type: 'video/mp4' }), 'VIDEO');
  assert.equal(controller.mediaKindForBlob({ type: 'video/quicktime' }), 'VIDEO');
  assert.equal(controller.mediaKindForBlob({ type: 'video/webm' }), 'VIDEO');
  assert.equal(controller.mediaKindForBlob({ type: 'video/avi' }), '');
  const result = await controller.uploadMediaAsset({
    type: 'video/mp4',
    size: 301 * 1024 * 1024,
  });
  assert.equal(result, null);
  assert.match(hint, /Video too large.*300MB/);
});

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
async function until(predicate) {
  for (let index = 0; index < 30 && !predicate(); index += 1) await Promise.resolve();
  assert.equal(Boolean(predicate()), true, 'The expected asynchronous media boundary was reached');
}
const response = (name = 'media') => ({ ok: true, json: async () => ({
  asset_url: `/assets/${name}`, download_url: `/assets/${name}?signed=1`, sha256: name,
}) });

// These ports model only browser resource events. The actual upload controller,
// FormData construction, captured endpoint and guarded preparation all execute.
async function withMediaEnvironment(run) {
  const previous = { document: globalThis.document, window: globalThis.window, Image: globalThis.Image,
    create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  const videos = [], images = [], encodings = [], requests = [], revoked = [], created = [];
  const env = { videos, images, encodings, requests, revoked, created, fetch: async () => response() };
  class Video {
    listeners = new Map(); readyState = 2; videoWidth = 640; videoHeight = 360; duration = 2.5; loads = 0;
    addEventListener(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name, new Set()); this.listeners.get(name).add(fn); }
    removeEventListener(name, fn) { this.listeners.get(name)?.delete(fn); }
    emit(name) { for (const fn of [...(this.listeners.get(name) || [])]) fn(); }
    load() { this.loads += 1; }
    removeAttribute(name) { if (name === 'src') { this.removedSrc = this.src; this.src = ''; } }
    get listenerCount() { return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0); }
  }
  try {
    URL.createObjectURL = blob => { const url = `blob:owned-${created.length}`; created.push({ blob, url }); return url; };
    URL.revokeObjectURL = url => revoked.push(url);
    globalThis.document = { body: { classList: { contains: () => false } }, createElement(tag) {
      if (tag === 'video') { const video = new Video(); videos.push(video); return video; }
      assert.equal(tag, 'canvas');
      return { getContext: () => ({ drawImage: () => {} }), toBlob: resolve => encodings.push(resolve) };
    } };
    globalThis.Image = class { constructor() { images.push(this); } naturalWidth = 320; naturalHeight = 180; };
    globalThis.window = { FigmaViewerApi: { apiFetch: (path, init) => { requests.push({ path, init }); return env.fetch(path, init); } } };
    env.poster = async () => {
      await until(() => videos.length);
      videos.at(-1).emit('loadedmetadata');
      await until(() => videos.at(-1).listeners.get('seeked')?.size);
      videos.at(-1).emit('seeked');
      await until(() => encodings.length);
      encodings.shift()(new Blob(['poster'], { type: 'image/png' }));
    };
    await run(env);
  } finally {
    globalThis.document = previous.document; globalThis.window = previous.window; globalThis.Image = previous.Image;
    URL.createObjectURL = previous.create; URL.revokeObjectURL = previous.revoke;
  }
}

test('guarded video preparation aborts metadata and seek waiters and releases only its own resource', async () => {
  for (const phase of ['metadata', 'seek']) await withMediaEnvironment(async env => {
    const hints = [], abort = new AbortController();
    const controller = createHarness({ flashToolHint: text => hints.push(text) });
    const pending = controller.prepareMediaAsset(new Blob(['video'], { type: 'video/mp4' }), { signal: abort.signal });
    const video = env.videos[0];
    if (phase === 'seek') {
      video.emit('loadedmetadata');
      await until(() => video.listeners.get('seeked')?.size);
    }
    abort.abort();
    assert.equal(await pending, null);
    assert.deepEqual(env.requests, []);
    assert.deepEqual(env.revoked, ['blob:owned-0']);
    assert.equal(video.removedSrc, 'blob:owned-0');
    assert.equal(video.listenerCount, 0);
    assert.deepEqual(hints, ['Uploading video…']);
    video.emit('loadedmetadata'); video.emit('seeked');
    assert.deepEqual(env.requests, []);
  });
});

test('retiring video while poster encoding is held prevents both uploads and late error hints', async () => {
  await withMediaEnvironment(async env => {
    let current = true;
    const hints = [];
    const controller = createHarness({ flashToolHint: text => hints.push(text) });
    const pending = controller.prepareMediaAsset(new Blob(['video'], { type: 'video/mp4' }), { isCurrent: () => current });
    const video = env.videos[0]; video.emit('loadedmetadata');
    await until(() => video.listeners.get('seeked')?.size); video.emit('seeked');
    await until(() => env.encodings.length); current = false;
    env.encodings.shift()(new Blob(['poster'], { type: 'image/png' }));
    assert.equal(await pending, null);
    assert.deepEqual(env.requests, []);
    assert.deepEqual(env.revoked, ['blob:owned-0']);
    assert.deepEqual(hints, ['Uploading video…']);
  });
});

test('accepted old upload cannot start image decode, poster upload, insertion or late feedback', async () => {
  for (const kind of ['image/png', 'video/mp4']) await withMediaEnvironment(async env => {
    const held = deferred(), hints = [], abort = new AbortController(), data = { imageMap: {} };
    let current = true, inserts = 0, jsonReads = 0;
    const viewerContext = { documentId: 'captured/document' };
    env.fetch = () => held.promise;
    const controller = createHarness({ viewerContext, data, flashToolHint: text => hints.push(text), syncNodeRecord: () => { inserts += 1; } });
    const pending = controller.uploadMediaAsset(new Blob(['media'], { type: kind }), { isCurrent: () => current, signal: abort.signal });
    if (kind.startsWith('video')) await env.poster();
    await until(() => env.requests.length);
    assert.equal(env.requests[0].path, '/v1/documents/captured%2Fdocument/assets');
    assert.equal(env.requests[0].init.signal, abort.signal);
    assert.equal(env.requests[0].init.body.get('file').type, kind);
    viewerContext.documentId = 'new-document'; current = false;
    held.resolve({ ok: true, json: async () => { jsonReads += 1; return { asset_url: '/accepted-old' }; } });
    assert.equal(await pending, null);
    assert.equal(jsonReads, 0);
    assert.equal(env.requests.length, 1, 'An already accepted server upload is not undone or followed by another write');
    assert.equal(env.images.length, 0); assert.equal(inserts, 0);
    assert.deepEqual(data.imageMap, {});
    assert.equal(hints.length, 1);
  });
});

test('guarded image preparation checks again after canonical response and natural-size decode', async () => {
  for (const phase of ['json', 'decode']) await withMediaEnvironment(async env => {
    let current = true;
    const held = deferred(), hints = [], data = { imageMap: {} };
    env.fetch = async () => ({ ok: true, json: () => phase === 'json' ? held.promise : Promise.resolve({ asset_url: '/canonical', download_url: '/signed' }) });
    const controller = createHarness({ data, flashToolHint: text => hints.push(text) });
    const pending = controller.prepareImageAsset(new Blob(['png'], { type: 'image/png' }), { isCurrent: () => current });
    await until(() => phase === 'json' ? env.requests.length : env.images.length);
    current = false;
    if (phase === 'json') held.resolve({ asset_url: '/canonical', download_url: '/signed' });
    else { assert.equal(env.images[0].src, '/signed'); env.images[0].onload(); }
    assert.equal(await pending, null);
    assert.deepEqual(data.imageMap, {});
    assert.deepEqual(hints, ['Uploading image…']);
  });
});

test('unguarded compatibility still captures both video upload destinations before asynchronous metadata', async () => {
  await withMediaEnvironment(async env => {
    const viewerContext = { documentId: 'original' }, data = { imageMap: {} };
    env.fetch = async () => response(env.requests.length === 1 ? 'video' : 'poster');
    const controller = createHarness({ viewerContext, data });
    const pending = controller.prepareMediaAsset(new Blob(['video'], { type: 'video/mp4' }));
    viewerContext.documentId = 'different';
    await env.poster();
    const asset = await pending;
    assert.deepEqual(env.requests.map(request => request.path), ['/v1/documents/original/assets', '/v1/documents/original/assets']);
    assert.equal(asset.assetUrl, '/assets/video'); assert.equal(asset.renderUrl, '/assets/video?signed=1');
    assert.equal(asset.posterAssetUrl, '/assets/poster'); assert.equal(asset.posterRenderUrl, '/assets/poster?signed=1');
    assert.deepEqual([asset.naturalWidth, asset.naturalHeight, asset.duration], [640, 360, 2.5]);
    assert.deepEqual(env.revoked, ['blob:owned-0']);
    assert.deepEqual(data.imageMap, {}, 'Preparation does not publish resources into document state');
  });
});

test('retired failed response does not read fallback text or publish an obsolete error', async () => {
  await withMediaEnvironment(async env => {
    let current = true, textReads = 0;
    const held = deferred(), hints = [];
    env.fetch = async () => ({ ok: false, status: 400, json: () => held.promise, text: async () => { textReads += 1; return 'old failure'; } });
    const controller = createHarness({ flashToolHint: text => hints.push(text) });
    const pending = controller.prepareImageAsset(new Blob(['png'], { type: 'image/png' }), { isCurrent: () => current });
    await until(() => env.requests.length); current = false; held.reject(new Error('bad json'));
    assert.equal(await pending, null); assert.equal(textReads, 0);
    assert.deepEqual(hints, ['Uploading image…']);
  });
});
