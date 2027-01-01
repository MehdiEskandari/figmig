import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createSceneDocumentRasterSignatureCache } from './scene-document-raster-signature-cache.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

test('reuses one raw-markup hash while font and asset revisions advance', () => {
  const hashed = [];
  const cache = createSceneDocumentRasterSignatureCache((markup) => {
    hashed.push(markup);
    return `raw:${markup}`;
  });

  assert.deepEqual(cache.signatureFor('<svg>A</svg>', { fontRevision: 1, assetRevision: 74 }), {
    cacheHit: false,
    rawSignature: 'raw:<svg>A</svg>',
    signature: '1:74:raw:<svg>A</svg>',
  });
  assert.deepEqual(cache.signatureFor('<svg>A</svg>', { fontRevision: 2, assetRevision: 89 }), {
    cacheHit: true,
    rawSignature: 'raw:<svg>A</svg>',
    signature: '2:89:raw:<svg>A</svg>',
  });
  assert.deepEqual(hashed, ['<svg>A</svg>']);
});

test('rehashes when the raw document markup changes', () => {
  let hashCalls = 0;
  const cache = createSceneDocumentRasterSignatureCache((markup) => {
    hashCalls += 1;
    return `m${markup.length}:${hashCalls}`;
  });

  assert.equal(cache.signatureFor('<svg>A</svg>').cacheHit, false);
  assert.equal(cache.signatureFor('<svg>A</svg>').cacheHit, true);
  assert.equal(cache.signatureFor('<svg>B</svg>').cacheHit, false);
  assert.equal(hashCalls, 2);
});

test('viewer keys the expanded raster from raw markup plus resource revisions', () => {
  assert.match(
    viewerSource,
    /createSceneDocumentRasterSignatureCache\(\s*sceneDocumentRasterMarkupSignature,?\s*\)/,
  );
  assert.match(
    viewerSource,
    /sceneDocumentRasterSignatureCache\.signatureFor\(\s*rawMarkup,\s*\{[\s\S]*?fontRevision:[\s\S]*?assetRevision:/,
  );
  assert.doesNotMatch(
    viewerSource,
    /sceneDocumentRasterMarkupSignature\(embeddedMarkup\)/,
  );
});

test('viewer retains raw markup and its revision-aware signature as raster identity', () => {
  assert.match(
    viewerSource,
    /function sceneDocumentRasterIdentityMatchesMarkup\([\s\S]*?stateMarkup === rawMarkup && stateSignature === expectedSignature;/,
  );
  assert.match(
    viewerSource,
    /sceneDocumentRasterState\.pendingMarkup = rawMarkup;/,
  );
  assert.match(
    viewerSource,
    /applySceneDocumentRasterCacheEntry\(\s*cacheKey,\s*nextEntry,\s*rawMarkup,\s*markupSignature,\s*rasterScale,\s*pageId,\s*rasterIdentity,?\s*\);/,
  );
  assert.doesNotMatch(
    viewerSource,
    /embeddedMarkup\s*=\s*embeddedSceneDocumentMarkup\(sceneDocumentSnapshot\.markup\)/,
  );
  assert.doesNotMatch(
    viewerSource,
    /embeddedSceneDocumentMarkupCache\s*=\s*\{/,
  );
});

test('pending and strict draw comparisons reject stale page, content, font, or asset identity', () => {
  const waitingStart = viewerSource.indexOf('const waitingForRaster = !!(');
  const waitingEnd = viewerSource.indexOf('const preservePendingRasterCanvas', waitingStart);
  assert.ok(waitingStart >= 0 && waitingEnd > waitingStart);
  const waitingSource = viewerSource.slice(waitingStart, waitingEnd);
  const waitingForRaster = new Function(
    'sceneDocumentRasterState',
    'sceneDocumentSnapshot',
    `${waitingSource}; return waitingForRaster;`,
  );
  const current = {
    image: {},
    pageId: 'page',
    pendingMarkup: '<svg/>',
    pendingMarkupSignature: '3:5:svg',
    identityKey: 'page-content',
    pendingIdentityKey: 'page-content',
    contentRevision: 2,
    pendingContentRevision: 2,
    fontRevision: 3,
    pendingFontRevision: 3,
    assetRevision: 5,
    pendingAssetRevision: 5,
  };
  assert.equal(waitingForRaster(current, { pageId: 'page' }), false);
  for (const [field, staleValue] of [
    ['image', null],
    ['pageId', 'previous-page'],
    ['identityKey', 'previous-content'],
    ['contentRevision', 1],
    ['fontRevision', 2],
    ['assetRevision', 4],
  ]) {
    assert.equal(
      waitingForRaster({ ...current, [field]: staleValue }, { pageId: 'page' }),
      true,
      `a stale ${field} must keep the matching raster pending`,
    );
  }
  assert.equal(waitingForRaster({ ...current, pendingMarkup: '' }, { pageId: 'page' }), false);
  assert.match(
    viewerSource,
    /const rasterMarkupMatchesSnapshot = hasSceneDocumentMarkup && \(\s*staleRasterAllowed \|\|\s*sceneDocumentRasterIdentityMatchesSnapshot\(\)/,
  );
  const identityStart = viewerSource.indexOf('function sceneDocumentRasterIdentityMatchesSnapshot()');
  const identityEnd = viewerSource.indexOf('function sceneDocumentRasterMatchesSnapshot()', identityStart);
  assert.ok(identityStart >= 0 && identityEnd > identityStart);
  const identitySource = viewerSource.slice(identityStart, identityEnd);
  for (const field of ['pageId', 'identityKey', 'contentRevision', 'fontRevision', 'assetRevision']) {
    assert.match(identitySource, new RegExp(`sceneDocumentRasterState\\.${field}`));
  }
});
