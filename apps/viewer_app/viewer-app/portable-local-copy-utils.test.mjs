import assert from 'node:assert/strict';
import test from 'node:test';

import {
  portableDocumentAssetCandidates,
  portableDocumentAssetPath,
  rewritePortableDocumentAssetStrings,
} from './portable-local-copy-utils.js';

const documentId = 'doc-1';
const videoCanonical = `https://assets.example.test/assets/${documentId}/${'a'.repeat(64)}.mp4`;
const posterCanonical = `https://assets.example.test/assets/${documentId}/${'b'.repeat(64)}.png`;
const videoSigned = `${videoCanonical}?X-Amz-Date=20260723T000000Z&X-Amz-Expires=3600`;
const posterSigned = `${posterCanonical}?X-Amz-Date=20260723T000000Z&X-Amz-Expires=3600`;

test('portable media candidates deduplicate canonical VIDEO and poster bindings', () => {
  const manifest = {
    nodes: [{
      id: '1:1',
      fills: [{
        type: 'VIDEO',
        videoRef: 'video-ref',
        videoUrl: videoCanonical,
        assetRef: 'video-ref',
        assetUrl: videoCanonical,
        posterRef: 'poster-ref',
        posterUrl: posterCanonical,
        imageRef: 'poster-ref',
        imageUrl: posterCanonical,
      }],
    }],
  };
  const imageMap = { 'video-ref': videoSigned, 'poster-ref': posterSigned };
  const candidates = portableDocumentAssetCandidates({ documentId, manifest, imageMap });
  assert.equal(candidates.length, 2);
  assert.deepEqual(candidates.map((candidate) => candidate.canonicalUrl).sort(), [posterCanonical, videoCanonical].sort());
  assert.ok(candidates.find((candidate) => candidate.canonicalUrl === videoCanonical).sourceStrings.includes(videoSigned));
});

test('portable asset rewrite replaces canonical and signed strings with stable bundled paths', () => {
  const manifest = {
    nodes: [{ fills: [{ type: 'VIDEO', videoUrl: videoCanonical, posterUrl: posterCanonical }] }],
    imageMap: { video: videoSigned, poster: posterSigned },
  };
  const captures = [
    {
      path: portableDocumentAssetPath(videoCanonical, 0, 'video/mp4'),
      sourceStrings: [videoCanonical, videoSigned],
    },
    {
      path: portableDocumentAssetPath(posterCanonical, 1, 'image/png'),
      sourceStrings: [posterCanonical, posterSigned],
    },
  ];
  const rewritten = rewritePortableDocumentAssetStrings(manifest, captures);
  assert.equal(rewritten.nodes[0].fills[0].videoUrl, `assets/document-assets/${'a'.repeat(64)}.mp4`);
  assert.equal(rewritten.nodes[0].fills[0].posterUrl, `assets/document-assets/${'b'.repeat(64)}.png`);
  assert.equal(rewritten.imageMap.video, `assets/document-assets/${'a'.repeat(64)}.mp4`);
  assert.equal(rewritten.imageMap.poster, `assets/document-assets/${'b'.repeat(64)}.png`);
});
