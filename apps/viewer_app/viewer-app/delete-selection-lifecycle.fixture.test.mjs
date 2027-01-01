import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const iosManifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const videosManifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));

function nodeById(manifest, nodeId) {
  return manifest.nodes.find((node) => node.id === nodeId) || null;
}

test('iOS fixture locks deletion and exposes an Auto Layout deletion parent', () => {
  const lockedToken = nodeById(iosManifest, '5:137');
  const autoLayoutParent = nodeById(iosManifest, '5:45');
  const autoLayoutChild = nodeById(iosManifest, '5:16');

  assert.equal(iosManifest.meta?.file_name, 'iOS 16 UI Kit for Figma (Community)');
  assert.equal(lockedToken?.locked, true);
  assert.equal(autoLayoutParent?.layoutMode, 'VERTICAL');
  assert.equal(autoLayoutParent?.itemSpacing, 64);
  assert.equal(autoLayoutChild?.parentId, autoLayoutParent.id);
});

test('Videos fixture supplies regular and instance selection records without synthetic nodes', () => {
  const regularChild = nodeById(videosManifest, '1307:2013');
  const instanceRoot = nodeById(videosManifest, '1307:2022');

  assert.equal(videosManifest.meta?.file_name, 'Videos in prototypes playground (Community)');
  assert.equal(regularChild?.parentId, '1307:2011');
  assert.equal(regularChild?.locked, false);
  assert.equal(instanceRoot?.type, 'INSTANCE');
  assert.equal(instanceRoot?.parentId, '1307:2011');
});
