import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');

const assetBaseUrl = new URL('../assets/prototype-devices/android-large/', import.meta.url);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function pngDimensions(bytes) {
  assert.deepEqual(
    [...bytes.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
  );
  assert.equal(bytes.subarray(12, 16).toString('ascii'), 'IHDR');
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

test('Figmig Android Large frames retain preset geometry and local checksums', async () => {
  const manifest = JSON.parse(await readFile(new URL('device.json', assetBaseUrl), 'utf8'));

  assert.deepEqual(manifest.source, { project: 'Figmig', generator: 'scripts/generate-android-large.mjs' });
  assert.equal(manifest.deviceName, 'Android Large');
  assert.equal(manifest.archived, true);
  assert.deepEqual(manifest.framePreset, { width: 360, height: 800 });
  assert.equal(manifest.scaleFactor, 3);
  assert.deepEqual(manifest.imageSize, { width: 1179, height: 2490 });
  assert.deepEqual(manifest.offset, { x: 15, y: 15 });
  assert.deepEqual(
    manifest.styles.map(({ presetIdentifier, styleName }) => ({
      presetIdentifier,
      styleName,
    })),
    [
      {
        presetIdentifier: 'GOOGLE_ANDROID_L_SILVER',
        styleName: 'Silver',
      },
      {
        presetIdentifier: 'GOOGLE_ANDROID_L_GREY',
        styleName: 'Grey',
      },
    ],
  );

  for (const style of manifest.styles) {
    const [frameBytes, thumbnailBytes] = await Promise.all([
      readFile(new URL(style.frame, assetBaseUrl)),
      readFile(new URL(style.thumbnail, assetBaseUrl)),
    ]);
    assert.deepEqual(pngDimensions(frameBytes), manifest.imageSize);
    assert.deepEqual(pngDimensions(thumbnailBytes), { width: 143, height: 300 });
    assert.equal(sha256(frameBytes), style.frameSha256);
    assert.equal(sha256(thumbnailBytes), style.thumbnailSha256);

    // Check both sides of each 3x aperture edge, independent of the manifest.
    const { width, data } = PNG.sync.read(frameBytes);
    const alpha = (x, y) => data[(y * width + x) * 4 + 3];
    for (const [x, y] of [[44, 1245], [1125, 1245], [585, 44], [585, 2445]]) {
      assert.equal(alpha(x, y), 255, 'bezel must cover the screen edge');
    }
    for (const [x, y] of [[45, 1245], [1124, 1245], [585, 45], [585, 2444], [585, 1245], [0, 0]]) {
      assert.equal(alpha(x, y), 0, 'screen and outer corners must stay transparent');
    }
    const picker = PNG.sync.read(thumbnailBytes);
    assert.equal(picker.data[(150 * picker.width + 71) * 4 + 3], 0);
    assert.equal(picker.data[(150 * picker.width + 2) * 4 + 3], 255);
  }

  const hitTargetBytes = await readFile(new URL(manifest.hitTarget.path, assetBaseUrl));
  assert.equal(sha256(hitTargetBytes), manifest.hitTarget.sha256);
  const hitTargetSource = hitTargetBytes.toString('utf8');
  assert.match(hitTargetSource, /<svg width="1179" height="2490"/);
  assert.match(hitTargetSource, /viewBox="0 0 393 830"/);
  assert.match(hitTargetSource, /<title>Figmig Android Large<\/title>/);
  assert.match(hitTargetSource, /<rect width="390" height="830" rx="46"/);
});
