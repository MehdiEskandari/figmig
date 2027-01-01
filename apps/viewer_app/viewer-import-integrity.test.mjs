import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const loaderSource = await readFile(new URL('./viewer-loader.js', import.meta.url), 'utf8');

function integrityHelpers() {
  const start = loaderSource.indexOf('const MISSING_ASSET_TRANSPARENT_PIXEL');
  const end = loaderSource.indexOf('\n  function mountManifestIntegrityWarning', start);
  assert.ok(start >= 0 && end > start, 'manifest integrity helpers should remain extractable');
  return Function(
    `${loaderSource.slice(start, end)}\nreturn { manifestMissingImageAssets, applyManifestIntegrityFallbacks };`,
  )();
}

test('known missing source images get a non-network fallback instead of guessed 404 URLs', () => {
  const { manifestMissingImageAssets, applyManifestIntegrityFallbacks } = integrityHelpers();
  const missingRef = 'b'.repeat(40);
  const converterLossRef = 'c'.repeat(40);
  const payload = {
    imageMap: { [converterLossRef]: 'https://example.test/jobs/job/assets/images/missing.png' },
    importIntegrity: {
      status: 'degraded',
      missingAssets: [
        { assetType: 'image', assetRef: missingRef, reason: 'source_missing' },
        { assetType: 'image', assetRef: converterLossRef, reason: 'converter_output_missing' },
        { assetType: 'image', assetRef: '__proto__', reason: 'source_missing' },
      ],
    },
  };

  const normalized = applyManifestIntegrityFallbacks(payload);
  assert.equal(manifestMissingImageAssets(normalized).length, 2);
  assert.match(normalized.imageMap[missingRef], /^data:image\/gif;base64,/);
  assert.equal(normalized.imageMap[converterLossRef], normalized.imageMap[missingRef]);
  assert.equal(Object.getPrototypeOf(normalized.imageMap), Object.prototype);
});

test('viewer mounts a persistent actionable warning with inspectable missing refs', () => {
  assert.match(loaderSource, /id = 'viewer-import-integrity-warning'/);
  assert.match(loaderSource, /role', 'alert'/);
  assert.match(loaderSource, /Re-export the original file with linked images included/);
  assert.match(loaderSource, /View \$\{missingImages\.length\} missing asset/);
  assert.match(loaderSource, /showManifestIntegrityWarning\(payload\)/);
  assert.match(loaderSource, /payload\.imageMap\[asset\.assetRef\] = MISSING_ASSET_TRANSPARENT_PIXEL/);
});
