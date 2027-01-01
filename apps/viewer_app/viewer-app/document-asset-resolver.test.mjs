import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canonicalDocumentAssetUrl,
  collectDocumentAssetBindings,
  createDocumentAssetResolver,
} from './document-asset-resolver.js';

const DOCUMENT_ID = '019f4e65-aec3-7052-9c85-8b126dbfd841';
const SHA = 'a'.repeat(64);
const CANONICAL = `http://127.0.0.1:9000/figma-assets/assets/${DOCUMENT_ID}/${SHA}.png`;
const VIDEO_CANONICAL = `http://127.0.0.1:9000/figma-assets/assets/${DOCUMENT_ID}/${'b'.repeat(64)}.mp4`;

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function nodeWithAsset(overrides = {}) {
  return {
    id: 'image-node',
    fills: [{
      type: 'IMAGE',
      imageRef: 'image-ref',
      imageHash: 'image-ref',
      imageUrl: CANONICAL,
    }],
    ...overrides,
  };
}

test('canonical document assets strip signatures and reject foreign shapes', () => {
  assert.equal(
    canonicalDocumentAssetUrl(DOCUMENT_ID, `${CANONICAL}?X-Amz-Signature=secret#fragment`),
    CANONICAL,
  );
  assert.equal(
    canonicalDocumentAssetUrl('another-document', CANONICAL),
    '',
  );
  assert.equal(
    canonicalDocumentAssetUrl(DOCUMENT_ID, `${CANONICAL}/nested.png`),
    '',
  );
  assert.equal(
    canonicalDocumentAssetUrl(DOCUMENT_ID, 'data:image/png;base64,AAAA'),
    '',
  );
  assert.equal(
    canonicalDocumentAssetUrl(DOCUMENT_ID, `${VIDEO_CANONICAL}?X-Amz-Signature=video`),
    VIDEO_CANONICAL,
  );
});

test('binding collection registers canonical video and poster assets independently', () => {
  const bindings = collectDocumentAssetBindings(DOCUMENT_ID, {
    id: 'video-node',
    fills: [{
      type: 'VIDEO',
      videoRef: 'video-ref',
      assetRef: 'video-ref',
      videoUrl: `${VIDEO_CANONICAL}?X-Amz-Signature=old-video`,
      assetUrl: VIDEO_CANONICAL,
      imageRef: 'poster-ref',
      posterRef: 'poster-ref',
      imageUrl: `${CANONICAL}?X-Amz-Signature=old-poster`,
      posterUrl: CANONICAL,
    }],
  });
  assert.equal(bindings.get('video-ref'), VIDEO_CANONICAL);
  assert.equal(bindings.get('poster-ref'), CANONICAL);
  assert.equal(bindings.size, 2);
});

test('binding collection recursively finds image paints without persisting render URLs', () => {
  const bindings = collectDocumentAssetBindings(DOCUMENT_ID, {
    id: 'nested',
    fills: [{ type: 'SOLID' }],
    pluginData: {
      preview: {
        imageHash: 'nested-ref',
        imageUrl: `${CANONICAL}?X-Amz-Signature=old`,
      },
    },
  });
  assert.deepEqual(Array.from(bindings), [['nested-ref', CANONICAL]]);
});

test('resolver batches canonical URLs and writes only signed runtime mappings', async () => {
  const imageMap = {};
  const requests = [];
  let resolved = 0;
  const signed = `${CANONICAL}?X-Amz-Date=20260716T120000Z&X-Amz-Expires=3600&X-Amz-Signature=one`;
  const resolver = createDocumentAssetResolver({
    documentId: DOCUMENT_ID,
    imageMap,
    now: () => Date.parse('2026-07-16T12:01:00Z'),
    getApiFetch: () => async (url, options) => {
      requests.push({ url, body: JSON.parse(options.body) });
      return response({ assets: [{ asset_url: CANONICAL, download_url: signed }] });
    },
    onResolved: () => {
      resolved += 1;
    },
  });

  resolver.registerNode(nodeWithAsset());
  await resolver.whenIdle();

  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].body, { asset_urls: [CANONICAL] });
  assert.equal(imageMap['image-ref'], signed);
  assert.equal(resolver.renderUrlForPaint(nodeWithAsset().fills[0]), signed);
  assert.equal(nodeWithAsset().fills[0].imageUrl, CANONICAL);
  assert.equal(resolved, 1);
  resolver.destroy();
});

test('resolver reports only source nodes bound to each resolved asset', async () => {
  const imageMap = {};
  const resolutions = [];
  const signed = `${CANONICAL}?X-Amz-Signature=page-scoped`;
  const resolver = createDocumentAssetResolver({
    documentId: DOCUMENT_ID,
    imageMap,
    getApiFetch: () => async () => response({
      assets: [{ asset_url: CANONICAL, download_url: signed }],
    }),
    onResolved: (changed, metadata) => {
      resolutions.push({ changed, metadata });
    },
  });

  resolver.registerNode(nodeWithAsset({ id: 'page-a-image' }));
  resolver.registerNode(nodeWithAsset({ id: 'page-b-image' }));
  resolver.registerNode({ id: 'unrelated-shape', fills: [{ type: 'SOLID' }] });
  await resolver.whenIdle();

  assert.deepEqual(resolutions, [{
    changed: [CANONICAL],
    metadata: {
      nodeIds: ['page-a-image', 'page-b-image'],
      changes: [{
        canonicalUrl: CANONICAL,
        previousDownloadUrl: '',
        downloadUrl: signed,
      }],
    },
  }]);
  resolver.destroy();
});

test('resolver refreshes an invalidated signed URL and keeps the canonical binding', async () => {
  const imageMap = {};
  let requestCount = 0;
  const signedUrls = [
    `${CANONICAL}?X-Amz-Signature=first`,
    `${CANONICAL}?X-Amz-Signature=second`,
  ];
  const resolver = createDocumentAssetResolver({
    documentId: DOCUMENT_ID,
    imageMap,
    getApiFetch: () => async () => {
      const downloadUrl = signedUrls[Math.min(requestCount, signedUrls.length - 1)];
      requestCount += 1;
      return response({ assets: [{ asset_url: CANONICAL, download_url: downloadUrl }] });
    },
  });

  resolver.registerNode(nodeWithAsset());
  await resolver.whenIdle();
  assert.equal(imageMap['image-ref'], signedUrls[0]);
  assert.equal(resolver.invalidate(signedUrls[0]), true);
  await resolver.whenIdle();
  assert.equal(imageMap['image-ref'], signedUrls[1]);
  assert.equal(requestCount, 2);
  assert.equal(resolver.snapshot().bindingCount, 1);
  resolver.destroy();
});

test('a locally uploaded signed mapping seeds the cache without another request', async () => {
  const signed = `${CANONICAL}?X-Amz-Signature=upload`;
  const imageMap = { 'image-ref': signed };
  let requestCount = 0;
  const resolver = createDocumentAssetResolver({
    documentId: DOCUMENT_ID,
    imageMap,
    getApiFetch: () => async () => {
      requestCount += 1;
      return response({ assets: [] });
    },
  });

  resolver.registerNode(nodeWithAsset());
  await resolver.whenIdle();
  assert.equal(requestCount, 0);
  assert.equal(resolver.renderUrlForPaint(nodeWithAsset().fills[0]), signed);
  resolver.destroy();
});

test('resolver retries a failed request without replacing the canonical image URL', async () => {
  const imageMap = {};
  const timers = [];
  let requestCount = 0;
  const signed = `${CANONICAL}?X-Amz-Signature=recovered`;
  const resolver = createDocumentAssetResolver({
    documentId: DOCUMENT_ID,
    imageMap,
    setTimeoutFn: (callback) => {
      timers.push(callback);
      return timers.length;
    },
    clearTimeoutFn: () => {},
    getApiFetch: () => async () => {
      requestCount += 1;
      return requestCount === 1
        ? response({}, 503)
        : response({ assets: [{ asset_url: CANONICAL, download_url: signed }] });
    },
  });

  const node = nodeWithAsset();
  resolver.registerNode(node);
  await resolver.whenIdle();
  assert.equal(imageMap['image-ref'], undefined);
  assert.equal(node.fills[0].imageUrl, CANONICAL);
  assert.equal(timers.length, 1);
  timers.shift()();
  await resolver.whenIdle();
  assert.equal(imageMap['image-ref'], signed);
  assert.equal(requestCount, 2);
  resolver.destroy();
});

test('an expired signed URL is cleared and cannot be extended by repeated renders', async () => {
  let currentTime = Date.parse('2026-07-16T12:00:00Z');
  const imageMap = {};
  let requestCount = 0;
  const firstSigned = `${CANONICAL}?X-Amz-Date=20260716T120000Z&X-Amz-Expires=60&X-Amz-Signature=first`;
  const secondSigned = `${CANONICAL}?X-Amz-Date=20260716T120200Z&X-Amz-Expires=60&X-Amz-Signature=second`;
  const resolver = createDocumentAssetResolver({
    documentId: DOCUMENT_ID,
    imageMap,
    now: () => currentTime,
    expirySafetyMs: 5_000,
    getApiFetch: () => async () => {
      const downloadUrl = requestCount === 0 ? firstSigned : secondSigned;
      requestCount += 1;
      return response({ assets: [{ asset_url: CANONICAL, download_url: downloadUrl }] });
    },
  });

  const node = nodeWithAsset();
  resolver.registerNode(node);
  await resolver.whenIdle();
  assert.equal(resolver.renderUrlForPaint(node.fills[0]), firstSigned);

  currentTime = Date.parse('2026-07-16T12:01:01Z');
  assert.equal(resolver.renderUrlForPaint(node.fills[0]), '');
  assert.equal(imageMap['image-ref'], undefined);
  await resolver.whenIdle();
  assert.equal(resolver.renderUrlForPaint(node.fills[0]), secondSigned);
  assert.equal(requestCount, 2);
  resolver.destroy();
});

test('a renderer revisit requeues a presigned URL that previously failed', async () => {
  const imageMap = {};
  const timers = [];
  let requestCount = 0;
  const firstSigned = `${CANONICAL}?X-Amz-Signature=storage-down`;
  const recoveredSigned = `${CANONICAL}?X-Amz-Signature=storage-recovered`;
  const resolver = createDocumentAssetResolver({
    documentId: DOCUMENT_ID,
    imageMap,
    setTimeoutFn: (callback) => {
      timers.push(callback);
      return timers.length;
    },
    clearTimeoutFn: () => {},
    getApiFetch: () => async () => {
      requestCount += 1;
      const downloadUrl = requestCount < 3 ? firstSigned : recoveredSigned;
      return response({ assets: [{ asset_url: CANONICAL, download_url: downloadUrl }] });
    },
  });
  resolver.registerNode(nodeWithAsset());
  await resolver.whenIdle();
  assert.equal(imageMap['image-ref'], firstSigned);

  resolver.handleRenderFailure(firstSigned);
  await resolver.flush();
  assert.equal(imageMap['image-ref'], firstSigned, 'API may reissue the same URL during an outage');
  resolver.handleRenderFailure(firstSigned);
  await resolver.flush();
  assert.equal(imageMap['image-ref'], recoveredSigned);
  assert.equal(requestCount, 3);
  assert.equal(resolver.snapshot().renderFailureCount, 1);
  resolver.handleRenderSuccess(recoveredSigned);
  assert.equal(resolver.snapshot().renderFailureCount, 0);
  resolver.destroy();
});
