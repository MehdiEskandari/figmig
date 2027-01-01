import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  shouldWaitForInitialDocumentRasterResources,
  uniqueSceneDocumentRasterAssetHrefs,
} from './scene-document-initial-raster-gate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

test('initial covered raster waits for fonts and embedded assets', () => {
  assert.equal(shouldWaitForInitialDocumentRasterResources({
    viewerReady: false,
    hasRasterImage: false,
    fontReady: false,
    pendingAssets: 0,
  }), true);
  assert.equal(shouldWaitForInitialDocumentRasterResources({
    viewerReady: false,
    hasRasterImage: false,
    fontReady: true,
    pendingAssets: 3,
  }), true);
  assert.equal(shouldWaitForInitialDocumentRasterResources({
    viewerReady: false,
    hasRasterImage: false,
    fontReady: true,
    pendingAssets: 0,
  }), false);
});

test('visible or already-painted documents retain progressive raster behavior', () => {
  assert.equal(shouldWaitForInitialDocumentRasterResources({
    viewerReady: true,
    hasRasterImage: false,
    fontReady: false,
    pendingAssets: 8,
  }), false);
  assert.equal(shouldWaitForInitialDocumentRasterResources({
    viewerReady: false,
    hasRasterImage: true,
    fontReady: false,
    pendingAssets: 8,
  }), false);
});

test('asset priming collapses repeated image references without changing order', () => {
  assert.deepEqual(uniqueSceneDocumentRasterAssetHrefs({
    imageEntries: [
      { sourceHref: '/a.png' },
      { sourceHref: '/a.png' },
      { sourceHref: '' },
      { sourceHref: '/b.png' },
    ],
  }), ['/a.png', '/b.png']);
});

test('viewer primes initial assets before the full raster Blob plan', () => {
  const ensureStart = viewerSource.indexOf('function ensureSceneDocumentRaster()');
  const ensureEnd = viewerSource.indexOf(
    'function ensureSceneDocumentTileImage(',
    ensureStart,
  );
  const ensureSource = viewerSource.slice(ensureStart, ensureEnd);

  assert.ok(ensureStart >= 0 && ensureEnd > ensureStart);
  assert.ok(
    ensureSource.indexOf('primeSceneDocumentInitialRasterAssets(rawMarkup, pageId)')
      < ensureSource.indexOf('sceneDocumentEmbeddedRasterBlobParts(scaledRawMarkup'),
  );
  assert.match(
    ensureSource,
    /finishEnsureAudit\('initial-resources-pending'\);\s*return;/,
  );
  assert.match(
    ensureSource,
    /if \(viewerReady \|\| sceneDocumentRasterState\.image\) \{\s*sceneDocumentInitialRasterAssetPrime = null;/,
  );
});
