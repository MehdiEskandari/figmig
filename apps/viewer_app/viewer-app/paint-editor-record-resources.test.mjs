import assert from 'node:assert/strict';
import test from 'node:test';
import { createPaintEditorRecordResources, createPaintEditorMediaInstaller } from './paint-editor-record-resources.js';
import { createRecordPaintEditorEngine } from './paint-editor-record-gesture.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';
import { createImageUploadController } from './image-upload-controller.js';

const deferred = () => { let resolve;const promise = new Promise(done => { resolve = done; });return { promise, resolve }; };
const mediaAsset = (mediaType = 'IMAGE') => ({ mediaType, assetUrl: '/assets/canonical', renderUrl: '/assets/signed?token=private',
  sha256: 'abc123', mediaName: 'Uploaded media', naturalWidth: 320, naturalHeight: 180,
  duration: 2.5, posterSha256: 'def456', posterAssetUrl: '/assets/poster', posterRenderUrl: '/assets/poster?signed' });
const file = media => new File(['file bytes'], media === 'image' ? 'test.png' : 'test.mp4', { type: `${media}/` + (media === 'image' ? 'png' : 'mp4') });
const hex = { kind: 'field', field: 'hex' };

function harness(options = {}) {
  let resources, ports, pendingRequest, lastPrepared, installs = 0;
  const resourceMap = { retained: '/keep' }, events = [], faults = {};
  const media = createImageUploadController({ data: { imageMap: {} }, SUPPORTED_PASTE_IMAGE_MIME: /^image\/(png|jpeg)$/i });
  const h = createRecordPaintTestHarness({ mixed: true, ...options, engineFactory({ native, engine }) {
    ports = { ...native, values: engine.values,
      allowed: () => !faults.denied,
      mediaKindForBlob: media.mediaKindForBlob,
      prepareMediaAsset: async (blob, operation) => {
        pendingRequest = { blob, operation };return options.prepare ? options.prepare(blob, operation)
          : options.wait ? options.wait.promise : mediaAsset(blob.type.startsWith('video/') ? 'VIDEO' : 'IMAGE');
      },
      canSampleColor: () => !faults.eyedropperUnavailable,
      sampleColor: async operation => { pendingRequest = { operation };return options.wait ? options.wait.promise : { sRGBHex: '#AABBCC' }; },
    };
    return createRecordPaintEditorEngine({ native, engine: { ...engine,
      createCommands({ planRecords, install }) {
        resources = createPaintEditorRecordResources({ ...ports, planRecords,
          install(...args) { installs++;if (faults.reject) return false;return install(...args); },
          installMedia(snapshot, plan, mappings, protocol, lifecycle) {
            const mediaInstall = createPaintEditorMediaInstaller({ getResourceMap: () => resourceMap,
              install(snapshot, plan, accepted, lifecycle) {
                installs++;events.push('resource-plan');assert.deepEqual(resourceMap, { retained: '/keep' });
                faults.onInstall?.(snapshot, accepted);
                if (faults.reject) return false;
                const result = install(snapshot, plan, accepted, lifecycle);
                return faults.falseAfterAck ? false : result;
              },
            });
            return mediaInstall(snapshot, plan, mappings, { ...protocol,
              acknowledge() {
                events.push('install-resources');assert.equal(resourceMap['local-asset-abc123'], mappings.imageMap['local-asset-abc123']);
                const ok = protocol.acknowledge();events.push('acknowledge');return ok;
              },
            }, lifecycle);
          },
        });return {};
      },
      request: (...args) => resources.request(...args).then(value => { lastPrepared = value;return value; }),
      commitRequest: (...args) => resources.commitRequest(...args),
      disposeRequest: (...args) => resources.disposeRequest(...args),
    } });
  } });
  return { ...h, resourceMap, events, faults, resources, ports, pending: () => pendingRequest,
    prepared: () => lastPrepared, installs: () => installs };
}

test('actual media conversion privately plans per-target metadata, then complete mixed records commit with one native Undo/Redo', async () => {
  const h = harness(), before = h.records();h.open();
  const oldOpacity = before.locals[0].fills[0].opacity;
  assert.equal(await h.ui().request({ kind: 'media-file', media: 'image', file: file('image') }), true, JSON.stringify({reports:h.calls.reports.map(String),installs:h.installs(),events:h.events,prepared:h.prepared(),pending:!!h.pending()}));
  assert.equal(h.count(), 1);assert.equal(h.installs(), 1);
  const after = h.records();
  for (const record of [...after.documents.filter(value => value.id === 'shape'), ...after.locals]) {
    assert.equal(record.fills[0].type, 'IMAGE');assert.equal(record.fills[0].assetUrl, '/assets/canonical');
    assert.equal(JSON.stringify(record).includes('token=private'), false, 'Signed resource URL is not persisted');
    assert.equal(record.fills[0].originalImageWidth, 320);assert.equal(record.fills[0].originalImageHeight, 180);
  }
  assert.equal(after.locals[0].fills[0].opacity, oldOpacity);
  assert.equal(h.resourceMap['local-asset-abc123'], '/assets/signed?token=private');
  assert.deepEqual(h.events, ['resource-plan', 'install-resources', 'acknowledge']);
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(h.calls.reports, []);
});

test('actual video paint policy preserves playback settings and carries canonical poster plus separate signed resource entries', async () => {
  const h = harness();for (const record of [h.documents.get('shape'), h.state.localObjects[0]]) Object.assign(record.fills[0],
    { autoplay: true, loop: true, muted: false, imageAdjustments: { exposure: .2 }, custom: { untouched: true } });
  h.open();assert.equal(await h.ui().request({ kind: 'media-file', media: 'video', file: file('video') }), true);
  const paint = h.documents.get('shape').fills[0];
  assert.equal(paint.type, 'VIDEO');assert.equal(paint.videoUrl, '/assets/canonical');assert.equal(paint.posterUrl, '/assets/poster');
  assert.equal(paint.duration, 2.5);assert.equal(paint.autoplay, true);assert.equal(paint.loop, true);assert.equal(paint.muted, false);
  assert.equal(paint.imageAdjustments, undefined);assert.deepEqual(paint.custom, { untouched: true });
  assert.equal(h.resourceMap['local-asset-def456'], '/assets/poster?signed');
});

test('actual upload controller captures document/API before await and supplies guarded preparation, with transport/decoder injected', async () => {
  const previous = { window: globalThis.window, Image: globalThis.Image };
  const requests = [], hints = [];
  try {
    globalThis.window = { FigmaViewerApi: { apiFetch: async (path, request) => {
      requests.push({ path, request });return { ok: true, json: async () => ({ asset_url: '/assets/canonical', download_url: '/signed', sha256: 'abc123' }) };
    } } };
    globalThis.Image = class { naturalWidth = 320;naturalHeight = 180;set src(value) { queueMicrotask(() => this.onload()); } };
    const upload = createImageUploadController({ data: { imageMap: {} }, viewerContext: { documentId: 'wrong-late-doc' },
      PASTE_IMAGE_MAX_BYTES: 10000, SUPPORTED_PASTE_IMAGE_MIME: /^image\/png$/, flashToolHint: text => hints.push(text) });
    const h = harness({ prepare: upload.prepareMediaAsset });h.open();
    assert.equal(await h.ui().request({ kind: 'media-file', media: 'image', file: file('image') }), true);
    assert.equal(requests.length, 1);assert.equal(requests[0].path, '/v1/documents/doc/assets');
    assert.equal(requests[0].request.method, 'POST');assert.equal(requests[0].request.body.get('file').name, 'test.png');
    assert.equal(requests[0].request.signal.aborted, true, 'Engine retires the request signal after completion');
    assert.ok(hints.includes('Uploading image…'));assert.equal(h.documents.get('shape').fills[0].originalImageWidth, 320);
  } finally { globalThis.window = previous.window;globalThis.Image = previous.Image; }
});

for (const mode of ['source', 'slot', 'actor-ABA', 'page', 'permission', 'close', 'independent-edit']) {
  test(`${mode} during upload rejects late completion before resources, records or history`, async () => {
    const wait = deferred(), h = harness({ wait });h.open();const before = h.records();
    const requested = h.ui().request({ kind: 'media-file', media: 'image', file: file('image') });
    if (mode === 'source') h.documents.set('shape', { ...h.documents.get('shape'), name: 'peer' });
    else if (mode === 'slot') h.documents.get('shape').fills[0] = { ...h.documents.get('shape').fills[0], color: '#654321' };
    else if (mode === 'actor-ABA') { const actor = h.scope.actorKey;h.scope.actorKey = 'other';h.scope.generation++;h.scope.actorKey = actor;h.scope.generation++; }
    else if (mode === 'page') { h.scope.pageId = 'new-page';h.scope.generation++; }
    else if (mode === 'permission') { h.scope.editable = false;h.scope.permissionEpoch++; }
    else if (mode === 'close') h.ui().close('outside');
    else { h.ui().begin(hex);h.ui().setDraft('FF0000');h.ui().finish('enter'); }
    const replaced = h.records(), history = h.count();wait.resolve(mediaAsset());
    assert.equal(await requested, false);assert.deepEqual(h.records(), replaced);assert.equal(h.count(), history);
    assert.deepEqual(h.resourceMap, { retained: '/keep' });assert.equal(h.installs(), 0);
    if (!['source', 'slot', 'independent-edit'].includes(mode)) assert.deepEqual(h.records(), before);
  });
}

test('EyeDropper uses real value policy and same native history, keeps alpha, and requests no media resource map', async () => {
  const h = harness();h.documents.get('shape').fills[0].opacity = .37;h.open();const before = h.records();
  assert.equal(await h.ui().request({ kind: 'eyedropper' }), true, JSON.stringify({reports:h.calls.reports.map(String),installs:h.installs(),events:h.events,prepared:h.prepared(),pending:!!h.pending()}));
  assert.deepEqual(h.env.rgbaParts(h.documents.get('shape').fills[0].color), { r: 170, g: 187, b: 204, a: 1 });
  assert.equal(h.documents.get('shape').fills[0].opacity, .37);assert.equal(h.count(), 1);
  assert.deepEqual(h.resourceMap, { retained: '/keep' });const after = h.records();
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
});

test('denied/unsupported/mismatched media and malformed eyedropper results never install', async () => {
  for (const mode of ['denied', 'kind', 'result', 'eyedropper', 'library']) {
    const wait = mode === 'result' ? deferred() : null, h = harness(wait ? { wait } : {});h.open();
    if (mode === 'denied') h.faults.denied = true;if (mode === 'eyedropper') h.faults.eyedropperUnavailable = true;
    const request = mode === 'eyedropper' ? { kind: 'eyedropper' } : mode === 'library' ? { kind: 'library', sourceId: 'unknown' }
      : { kind: 'media-file', media: 'image', file: file(mode === 'kind' ? 'video' : 'image') };
    const pending = h.ui().request(request);wait?.resolve(mediaAsset('VIDEO'));
    assert.equal(await pending, false, mode);assert.equal(h.installs(), 0);assert.equal(h.count(), 0);
  }
  const wait = deferred(), h = harness({ wait });h.open();const pending = h.ui().request({ kind: 'eyedropper' });
  wait.resolve({ sRGBHex: 'bad' });assert.equal(await pending, false);assert.equal(h.installs(), 0);
});

test('native installer rejection preserves all records and resources, disposal makes handle reuse impossible', async () => {
  const h = harness(), before = h.records();h.faults.reject = true;h.open();
  const request = { kind: 'media-file', media: 'image', file: file('image') };
  assert.equal(await h.ui().request(request), false);assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  assert.deepEqual(h.resourceMap, { retained: '/keep' });assert.equal(h.prepared().token.startsWith('paint-resource:'), true);
  assert.equal(h.resources.commitRequest(null, { collection: 'fills', index: 0 }, request, h.prepared(), { isCurrent: () => true }), false);
});


test('prepared media is single-use under reentrant native installation and thrown endpoints do not report success', async () => {
  const h = harness();h.open();const request = { kind: 'media-file', media: 'image', file: file('image') };
  h.faults.onInstall = (snapshot, protocol) => {
    assert.equal(h.resources.commitRequest(snapshot, { collection: 'fills', index: 0 }, request, h.prepared(), protocol), false);
    throw new Error('fixture install endpoint');
  };
  const before = h.records();assert.equal(await h.ui().request(request), false);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.deepEqual(h.resourceMap, { retained: '/keep' });
  assert.equal(h.calls.reports.some(error => String(error).includes('fixture install endpoint')), true);
});

test('rejected upload transport has no accepted paint or resource owner', async () => {
  const h = harness({ prepare: async () => { throw new Error('fixture transport failure'); } });h.open();const before = h.records();
  assert.equal(await h.ui().request({ kind: 'media-file', media: 'image', file: file('image') }), false);
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.equal(h.installs(), 0);
  assert.deepEqual(h.resourceMap, { retained: '/keep' });
  assert.equal(h.calls.reports.some(error => String(error).includes('fixture transport failure')), true);
});


test('publication replacing a source cannot run old resource terminal or persist into the new owner', async () => {
  const h = harness();h.open();
  h.onPublication(() => { h.documents.set('shape', { ...h.documents.get('shape'), name: 'peer after accepted upload' }); });
  assert.equal(await h.ui().request({ kind: 'media-file', media: 'image', file: file('image') }), false);
  assert.equal(h.documents.get('shape').name, 'peer after accepted upload');
  assert.equal(h.calls.persist.length, 0);assert.equal(h.calls.terminal.length, 0);
  assert.equal(h.engine.interaction(), null, 'Only the old exact native handle is retired');
});

test('a native resource port returning false after acknowledgment never publishes a successful terminal', async () => {
  const h = harness();h.faults.falseAfterAck = true;h.open();
  assert.equal(await h.ui().request({ kind: 'media-file', media: 'image', file: file('image') }), false);
  assert.equal(h.calls.persist.length, 0);assert.equal(h.calls.terminal.length, 0);
  assert.equal(h.observed.publications.length, 0);
  assert.equal(h.ui().editorToken, null, 'Rejected consume retires its captured editor');
  assert.equal(h.engine.interaction(), null, 'Rejected resource consumes must release their exact native discrete handle');
  assert.equal(h.state.inspectorMultiSelectionMutationPreview, null);
});


function mapProtocol(overrides = {}) {
  return { isCurrent: () => true, willWrite: () => true, acknowledge: () => true,
    acceptUnchanged: () => true, ...overrides };
}
const mapping = values => ({ imageMap: values });

for (const outcome of ['false', 'throw', 'retired']) {
  test(`media-map decorator restores exactly its previous/absent entries after ${outcome} following ACK`, () => {
    const map = { existing: '/old', untouched: '/keep' };let current = true;
    const original = Object.getOwnPropertyDescriptors(map);
    const install = createPaintEditorMediaInstaller({ getResourceMap: () => map,
      install(_snapshot, _plan, protocol) {
        assert.deepEqual(map, { existing: '/old', untouched: '/keep' }, 'Pure planning/preflight has not installed resources');
        assert.equal(protocol.acknowledge(), true);
        assert.equal(map.existing, '/new');assert.equal(map.added, '/new-added');
        if (outcome === 'throw') throw new Error('fixture post-ACK error');
        if (outcome === 'retired') current = false;
        return outcome !== 'false';
      },
    });
    const run = () => install({}, {}, mapping({ existing: '/new', added: '/new-added' }), mapProtocol({ isCurrent: () => current }), {});
    if (outcome === 'throw') assert.throws(run, /post-ACK error/);else assert.equal(run(), false);
    assert.deepEqual(Object.getOwnPropertyDescriptors(map), original);
  });
}

test('media-map decorator has one complete acceptance boundary and never accepts an installer without ACK', () => {
  const map = { existing: '/old' };let acks = 0;
  const install = createPaintEditorMediaInstaller({ getResourceMap: () => map,
    install(_snapshot, _plan, protocol) {
      assert.equal(protocol.acknowledge(), true);assert.equal(protocol.acknowledge(), false);return true;
    },
  });
  assert.equal(install({}, {}, mapping({ existing: '/new', added: '/extra' }), mapProtocol({ acknowledge() {
    acks++;assert.deepEqual(map, { existing: '/new', added: '/extra' });return true;
  } }), {}), true);assert.equal(acks, 1);
  const noAck = createPaintEditorMediaInstaller({ getResourceMap: () => map, install: () => true });
  assert.equal(noAck({}, {}, mapping({ existing: '/bad' }), mapProtocol(), {}), false);assert.equal(map.existing, '/new');
});

test('media-map decorator accepts no-op records while refreshing resources without inventing record history', () => {
  const map = { image: '/expired-signed' };let unchanged = 0;
  const install = createPaintEditorMediaInstaller({ getResourceMap: () => map,
    install(_snapshot, _plan, protocol) { return protocol.acceptUnchanged(); },
  });
  assert.equal(install({}, { changes: [] }, mapping({ image: '/renewed-signed' }), mapProtocol({
    acknowledge: () => assert.fail('No changed records'), acceptUnchanged() { unchanged++;return true; },
  }), {}), true);assert.equal(map.image, '/renewed-signed');assert.equal(unchanged, 1);
});

test('media-map decorator rejects complete map preflight before any entry or acceptance changes', () => {
  for (const mode of ['readonly', 'accessor', 'nonextensible']) {
    const map = { first: '/old' };let acks = 0;
    if (mode === 'readonly') Object.defineProperty(map, 'last', { value: '/locked', writable: false });
    else if (mode === 'accessor') Object.defineProperty(map, 'last', { get: () => '/getter', configurable: true });
    else Object.preventExtensions(map);
    const original = Object.getOwnPropertyDescriptors(map);
    const install = createPaintEditorMediaInstaller({ getResourceMap: () => map, install: (_s, _p, protocol) => protocol.acknowledge() });
    assert.equal(install({}, {}, mapping({ first: '/new', last: '/new' }), mapProtocol({ acknowledge: () => { acks++;return true; } }), {}), false);
    assert.deepEqual(Object.getOwnPropertyDescriptors(map), original);assert.equal(acks, 0);
  }
});

test('media-map decorator preserves a newer reentrant mapping even when its URL equals the rejected old write', () => {
  const map = { image: '/before' };
  const newer = createPaintEditorMediaInstaller({ getResourceMap: () => map, install: (_s, _p, protocol) => protocol.acknowledge() });
  const outer = createPaintEditorMediaInstaller({ getResourceMap: () => map,
    install(_snapshot, _plan, protocol) {
      assert.equal(protocol.acknowledge(), true);
      assert.equal(newer({}, {}, mapping({ image: '/same-owned-url' }), mapProtocol(), {}), true);
      return false;
    },
  });
  assert.equal(outer({}, {}, mapping({ image: '/same-owned-url', oldOnly: '/old-only' }), mapProtocol(), {}), false);
  assert.deepEqual(map, { image: '/same-owned-url' }, 'New claim retained, only still-owned old-only mapping removed');
});

test('media-map rollback preserves a foreign different mapping and a replacement canonical map', () => {
  for (const replacement of ['entry', 'map']) {
    const original = { image: '/before' };let map = original;
    const install = createPaintEditorMediaInstaller({ getResourceMap: () => map,
      install(_s, _p, protocol) {
        assert.equal(protocol.acknowledge(), true);
        if (replacement === 'entry') map.image = '/foreign';else map = { image: '/new-document' };
        return false;
      },
    });
    assert.equal(install({}, {}, mapping({ image: '/ours' }), mapProtocol(), {}), false);
    assert.equal(map.image, replacement === 'entry' ? '/foreign' : '/new-document');
  }
});

test('mistaken asynchronous native installation cannot accept resources after the synchronous boundary closed', async () => {
  const map = {}, wait = deferred();let late;
  const install = createPaintEditorMediaInstaller({ getResourceMap: () => map,
    async install(_s, _p, protocol) { await wait.promise;late = protocol.acknowledge();return late; },
  });
  assert.equal(install({}, {}, mapping({ image: '/ours' }), mapProtocol(), {}), false);
  wait.resolve();await Promise.resolve();await Promise.resolve();assert.equal(late, false);assert.deepEqual(map, {});
});
