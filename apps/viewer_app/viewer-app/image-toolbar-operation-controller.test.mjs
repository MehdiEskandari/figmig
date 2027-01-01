import test from 'node:test';
import assert from 'node:assert/strict';
import { createImageToolbarOperationController } from './image-toolbar-operation-controller.js';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = async () => { for (let index = 0; index < 30; index++) await Promise.resolve(); };
function harness(overrides = {}) {
  const live = { actor: 'actor', documentId: 'doc', page: 'page', permission: 'edit', canMutate: true,
    nodeId: 'image-a', paintIndex: 1, source: 'source-a', nodeIdentity: 1, paintIdentity: 1, ui: 1 };
  const calls = [], imageMap = new Map(), released = [], canvases = [], stages = {};
  let count = 0, controller;
  const runStage = async (name, fallback, ...args) => { calls.push([name, ...args]); return stages[name] ? stages[name](...args) : fallback; };
  const ports = {
    captureTarget(context, details) {
      if (!live.canMutate || context?.isCurrent?.() === false) return null;
      const captured = { ...live };
      const same = keys => live.canMutate && keys.every(key => live[key] === captured[key]);
      return Object.freeze({ ...captured, sourceUrl: `source:${captured.source}`, canUpload: true,
        isCurrent: () => same(Object.keys(captured)) && context?.isCurrent?.() !== false,
        canFinish: () => same(['actor', 'documentId', 'page', 'permission', 'ui']),
      });
    },
    readSource(target, options, operation) {
      const canvas = { width: 10, height: 20, id: ++count }; canvases.push(canvas);
      return runStage('decode', { canvas, context: {}, sourceUrl: target.sourceUrl }, target, options, operation);
    },
    encodeCanvas: (canvas, operation) => runStage('encode', { type: 'image/png' }, canvas, operation),
    prepareImageAsset: (blob, options) => runStage('prepare', { assetUrl: `asset:${count}`, renderUrl: `render:${count}`, sha256: `${count}` }, blob, options),
    readBlobDataUrl: (blob, operation) => runStage('data-url', 'data:image/png;base64,result', blob, operation),
    generateImageAssetRef: hash => `ref:${hash || count}`,
    commitPixels(target, prepared, canvas, options, operation) {
      operation.assertCurrent(); calls.push(['commit-pixels', target.nodeId, target.paintIndex, options]);
      imageMap.set(prepared.imageRef, prepared.asset.renderUrl || prepared.asset.assetUrl);
      live.source = 'own-commit'; live.nodeIdentity++;
      if (options.isolate) live.nodeId = 'own-duplicate';
      assert.equal(controller.getBusyAction(), operation.action, 'Own synchronous native publication must not cancel its command');
      return { id: options.isolate ? 'own-duplicate' : target.nodeId };
    },
    trace: (source, options, operation) => runStage('trace', { vectorPaths: [{ d: 'M0 0L10 20' }], fills: ['native-fill'] }, source, options, operation),
    commitVector(target, trace, source, operation) {
      operation.assertCurrent(); calls.push(['commit-vector', target.nodeId, trace, source.canvas]); live.source = 'vector'; live.nodeIdentity++;
      assert.equal(controller.getBusyAction(), 'vectorize'); return { id: target.nodeId, vectorPaths: trace.vectorPaths };
    },
    prepareMediaAsset: (file, options) => runStage('media', { assetUrl: file.name, mediaType: 'IMAGE' }, file, options),
    commitPlacements(assets, target, operation) { operation.assertCurrent(); calls.push(['placements', assets, target.page]); live.nodeId = 'placement-owner'; return assets; },
    beginUi: (action, operation) => calls.push(['begin', action, operation]),
    finishUi: value => { calls.push(['finish', value]); assert.equal(controller.getBusyAction(), ''); },
    releaseSource: source => released.push(['source', source]), releaseCanvas: canvas => released.push(['canvas', canvas]), releaseAsset: asset => released.push(['asset', asset]),
    ...overrides,
  };
  controller = createImageToolbarOperationController(ports);
  return { live, calls, imageMap, released, canvases, stages, ports, controller,
    run: options => controller.runPixels('edit-prompt', source => runStage('transform', source, source), options) };
}
test('held decode, transform, encode and preparation never register an asset or mutate a retired target', async () => {
  for (const stage of ['decode', 'transform', 'encode', 'prepare']) for (const key of ['actor', 'documentId', 'page', 'permission', 'nodeId', 'paintIndex', 'source', 'nodeIdentity', 'paintIdentity', 'ui', 'canMutate']) {
    const h = harness(), gate = deferred(); h.stages[stage] = () => gate.promise;
    const pending = h.run(); await tick(); assert.ok(h.calls.some(call => call[0] === stage));
    h.live[key] = key === 'canMutate' ? false : `${h.live[key]}:new`;
    const value = stage === 'decode' || stage === 'transform' ? { canvas: { width: 10, height: 20 } } : stage === 'prepare' ? { assetUrl: 'accepted-old-upload' } : { type: 'image/png' };
    gate.resolve(value); assert.equal(await pending, false, `${stage}/${key}`);
    assert.equal(h.imageMap.size, 0); assert.equal(h.calls.some(call => call[0].startsWith('commit') || call[0] === 'finish'), false);
    assert.equal(h.controller.getBusyAction(), '');
    if (stage === 'prepare') assert.equal(h.released.filter(call => call[0] === 'asset' && call[1] === value).length, 1);
  }
});
test('successful pixels commit once to captured node/paint and release busy after their own revision or isolation selection', async () => {
  for (const isolate of [false, true]) {
    const h = harness(), mutateNode = node => ({ ...node, width: 30 });
    h.stages.transform = source => ({ canvas: source.canvas, mutateNode, kind: 'layout' });
    assert.equal(await h.run({ isolate, historyLabel: 'native edit image', success: 'Done' }), true);
    const commits = h.calls.filter(call => call[0] === 'commit-pixels'); assert.equal(commits.length, 1);
    assert.deepEqual(commits[0].slice(1, 3), ['image-a', 1]); assert.equal(commits[0][3].mutateNode, mutateNode); assert.equal(commits[0][3].kind, 'layout');
    assert.equal(h.imageMap.size, 1); assert.equal(h.calls.at(-1)[0], 'finish'); assert.equal(h.calls.at(-1)[1].success, true); assert.equal(h.calls.at(-1)[1].options.success, 'Done');
    assert.equal(h.released.filter(call => call[0] === 'canvas').length, 1, 'Shared source/result canvas is released once');
    assert.equal(h.released.some(call => call[0] === 'asset'), false, 'Committed renderer resource remains owned by the document');
  }
});
test('older completion releases its own uncommitted upload without clearing a newer busy operation or dialog', async () => {
  const h = harness(), old = deferred(), next = deferred(); let preparations = 0;
  h.stages.prepare = () => ++preparations === 1 ? old.promise : next.promise;
  const first = h.run(); await tick(); h.live.ui++; const second = h.run(); await tick();
  old.resolve({ assetUrl: 'old-upload' }); assert.equal(await first, false); assert.equal(h.controller.getBusyAction(), 'edit-prompt');
  assert.equal(h.calls.some(call => call[0] === 'finish'), false);
  next.resolve({ assetUrl: 'new-upload' }); assert.equal(await second, true); assert.equal(h.calls.filter(call => call[0] === 'finish').length, 1);
  assert.deepEqual(h.released.filter(call => call[0] === 'asset').map(call => call[1].assetUrl), ['old-upload']);
});
test('vector trace carries native paths into one guarded transaction and suppresses stale completion', async () => {
  for (const stale of [false, true]) {
    const h = harness(), gate = deferred(); h.stages.trace = () => gate.promise;
    const pending = h.controller.vectorize({ colors: 8 }); await tick(); if (stale) h.live.source = 'replacement';
    const traced = { vectorPaths: [{ d: 'native-path' }], fills: [{ type: 'SOLID' }] }; gate.resolve(traced);
    assert.equal(await pending, !stale); const commits = h.calls.filter(call => call[0] === 'commit-vector'); assert.equal(commits.length, stale ? 0 : 1);
    if (!stale) { assert.equal(commits[0][2], traced); assert.equal(h.calls.find(call => call[0] === 'decode')[2].maxSide, 640); }
    assert.equal(h.imageMap.size, 0);
  }
});
test('multi-file preparation fences each next request and queue publication, releasing only abandoned resources', async () => {
  for (const stale of [false, true]) {
    const h = harness(), gate = deferred(), files = [{ name: 'first.png' }, { name: 'second.mp4' }]; let requests = 0;
    h.stages.media = file => ++requests === 1 ? gate.promise : { assetUrl: file.name };
    const pending = h.controller.importFiles(files); await tick(); if (stale) h.live.documentId = 'new-document';
    gate.resolve({ assetUrl: files[0].name }); assert.equal(await pending, !stale); assert.equal(requests, stale ? 1 : 2);
    assert.equal(h.calls.filter(call => call[0] === 'placements').length, stale ? 0 : 1);
    assert.equal(h.released.filter(call => call[0] === 'asset').length, stale ? 1 : 0);
  }
});
test('local PNG fallback is guarded and registers only at the native commit boundary', async () => {
  const h = harness(), gate = deferred(); h.live.documentId = ''; h.stages['data-url'] = () => gate.promise;
  const pending = h.run(); await tick(); assert.equal(h.calls.some(call => call[0] === 'prepare'), false); assert.equal(h.imageMap.size, 0);
  gate.resolve('data:image/png;base64,captured'); assert.equal(await pending, true); assert.deepEqual([...h.imageMap.values()], ['data:image/png;base64,captured']);
});
test('current failures retain error feedback; explicit cancellation retires work and never emits late UI cleanup', async () => {
  const h = harness(), gate = deferred(); h.stages.decode = () => gate.promise;
  const pending = h.run(); await tick(); gate.reject(new Error('Decode failed')); assert.equal(await pending, false);
  assert.equal(h.calls.at(-1)[1].error.message, 'Decode failed'); assert.equal(h.calls.at(-1)[1].success, false);
  const other = harness(), cancelled = deferred(); other.stages.decode = () => cancelled.promise;
  const old = other.run(); await tick(); const operation = other.calls.find(call => call[0] === 'begin')[2]; other.controller.cancel();
  assert.equal(operation.signal.aborted, true); cancelled.reject(new Error('Late decode failure')); assert.equal(await old, false);
  assert.equal(other.calls.some(call => call[0] === 'finish'), false); assert.equal(other.controller.getBusyAction(), '');
});
