import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  incrementRequestedPageResourceRevisions,
  markPageResourceRequest,
  pageResourceCompletionOwnsActivePage,
  pageResourceRevision,
} from './page-resource-readiness.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(
  path.resolve(dirname, '..', 'viewer-app.js'),
  'utf8',
);
const videosManifest = JSON.parse(fs.readFileSync(
  path.resolve(
    dirname,
    '..',
    '..',
    'converter_app',
    'jobs',
    '0a7d67ecef3f434ca5aa52f5534e88c8',
    'manifest.json',
  ),
  'utf8',
));

function manifestNodes(manifest) {
  return Array.isArray(manifest?.nodes)
    ? manifest.nodes
    : Object.values(manifest?.nodes || {});
}

function imageRefsForPage(manifest, pageId) {
  const refs = new Set();
  for (const node of manifestNodes(manifest)) {
    if (node?.pageId !== pageId) {
      continue;
    }
    for (const paint of node?.fills || []) {
      const ref = paint?.imageRef || paint?.imageHash || '';
      if (paint?.type === 'IMAGE' && ref) {
        refs.add(ref);
      }
    }
  }
  return refs;
}

test('Videos fixture supplies a page-private image for the rapid page-switch contract', () => {
  const thumbnailPageId = '62:3206';
  const landingPageId = '32:1260';
  const thumbnailRefs = imageRefsForPage(videosManifest, thumbnailPageId);
  const landingRefs = imageRefsForPage(videosManifest, landingPageId);

  assert.equal(
    videosManifest.pages.find((page) => page.id === thumbnailPageId)?.name,
    '👍 Video thumbnail',
  );
  assert.equal(
    videosManifest.pages.find((page) => page.id === landingPageId)?.name,
    '💻 Landing page',
  );
  assert.ok(thumbnailRefs.has('793b6cacefaab8717c976403237a177343096d7b'));
  assert.equal(landingRefs.size, 0);
});

test('late resource completion refreshes only a page that requested the resource', () => {
  const record = {
    image: null,
    pending: {},
  };

  markPageResourceRequest(record, '62:3206');

  assert.equal(pageResourceCompletionOwnsActivePage(record, '62:3206'), true);
  assert.equal(pageResourceCompletionOwnsActivePage(record, '32:1260'), false);
});

test('a shared pending resource may refresh the newly active requesting page', () => {
  const record = {
    image: null,
    pending: {},
  };

  markPageResourceRequest(record, '62:3206');
  markPageResourceRequest(record, '927:4049');

  assert.equal(pageResourceCompletionOwnsActivePage(record, '927:4049'), true);
});

test('completed resource records retain their cache identity for an instant revisit', () => {
  const cachedImage = { naturalWidth: 960, naturalHeight: 505 };
  const record = {
    image: cachedImage,
    pending: null,
  };

  assert.equal(markPageResourceRequest(record, '62:3206'), record);
  assert.equal(record.image, cachedImage);
  assert.equal(record.pending, null);
  assert.equal(pageResourceCompletionOwnsActivePage(record, '62:3206'), true);
});

test('page-private readiness revisions leave unrelated cached pages valid', () => {
  const revisions = new Map();
  const record = {};

  markPageResourceRequest(record, '62:3206');
  assert.equal(incrementRequestedPageResourceRevisions(revisions, record), 1);

  assert.equal(pageResourceRevision(0, revisions, '62:3206'), 1);
  assert.equal(pageResourceRevision(0, revisions, '32:1260'), 0);
  assert.equal(pageResourceRevision(2, revisions, '62:3206'), 3);
  assert.equal(pageResourceRevision(2, revisions, '32:1260'), 2);
});

test('bitmap completion paths are page-owned before scheduling a document draw', () => {
  const requestStart = viewerSource.indexOf('function requestSceneDocumentBitmap(url)');
  const requestEnd = viewerSource.indexOf(
    'function drawSceneDocumentShapePath(',
    requestStart,
  );
  const requestSource = viewerSource.slice(requestStart, requestEnd);

  assert.ok(requestStart >= 0 && requestEnd > requestStart);
  assert.match(
    requestSource,
    /markPageResourceRequest\(record,\s*state\.pageId\)/,
  );
  assert.equal(
    (
      requestSource.match(
        /pageResourceCompletionOwnsActivePage\(record,\s*state\.pageId\)/g,
      ) || []
    ).length,
    2,
  );
});

test('embedded asset and node-image completion paths are page-owned', () => {
  const assetStart = viewerSource.indexOf('function requestSceneDocumentAsset(url)');
  const assetEnd = viewerSource.indexOf(
    'function sceneDocumentEntryNeedsSupplementalImage(',
    assetStart,
  );
  const assetSource = viewerSource.slice(assetStart, assetEnd);
  const nodeImageStart = viewerSource.indexOf(
    'function requestSceneDocumentNodeImage(',
  );
  const nodeImageEnd = viewerSource.indexOf(
    'function sceneDocumentGpuPrimitiveVersion(',
    nodeImageStart,
  );
  const nodeImageSource = viewerSource.slice(nodeImageStart, nodeImageEnd);

  assert.ok(assetStart >= 0 && assetEnd > assetStart);
  assert.match(assetSource, /markPageResourceRequest\(record,\s*state\.pageId\)/);
  assert.equal(
    (
      assetSource.match(
        /pageResourceCompletionOwnsActivePage\(record,\s*state\.pageId\)/g,
      ) || []
    ).length,
    4,
  );
  assert.ok(nodeImageStart >= 0 && nodeImageEnd > nodeImageStart);
  assert.match(
    nodeImageSource,
    /markPageResourceRequest\(record,\s*state\.pageId\)/,
  );
  assert.equal(
    (
      nodeImageSource.match(
        /pageResourceCompletionOwnsActivePage\(current,\s*state\.pageId\)/g,
      ) || []
    ).length,
    2,
  );
});

test('document font readiness ignores stale completions and refreshes the current page only', () => {
  const publishStart = viewerSource.indexOf('function publishSceneDocumentFontLoad(');
  const refreshStart = viewerSource.indexOf('function refreshSceneDocumentFonts()');
  const refreshEnd = viewerSource.indexOf(
    'function hasFallbackFontStack(',
    refreshStart,
  );
  const publishSource = viewerSource.slice(publishStart, refreshStart);
  const refreshSource = viewerSource.slice(refreshStart, refreshEnd);

  assert.ok(publishStart >= 0 && refreshStart > publishStart);
  assert.ok(refreshStart >= 0 && refreshEnd > refreshStart);
  assert.match(
    refreshSource,
    /if \(sceneDocumentFontState\.loadToken !== token\) \{\s*return;/,
  );
  assert.match(refreshSource, /boundedSceneDocumentFontLoad\(exactLoad\)/);
  assert.match(refreshSource, /sceneDocumentFontState\.loadTimedOut = result\.outcome === 'timeout'/);
  assert.match(publishSource, /if \(currentPage\(\)\) \{/);
  assert.match(
    publishSource,
    /resetSceneDocumentRasterImage\(\{\s*preserveCurrentImage: true,\s*preservePendingLoad: true,/,
  );
  assert.match(
    publishSource,
    /renderSceneDocumentNodeMarkupCache\.fontRevision = sceneDocumentFontState\.revision/,
  );
});
