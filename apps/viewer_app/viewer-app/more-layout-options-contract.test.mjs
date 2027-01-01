import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('More layout options exposes the live Figma command family', () => {
  for (const action of [
    'suggest-auto-layout',
    'remove-all-auto-layout',
    'resize-layer-to-fit',
  ]) {
    assert.match(viewerSource, new RegExp(`['"]${action}['"]`));
  }
  for (const label of [
    'Suggest auto layout',
    'Remove all auto layout',
    'Resize to fit',
  ]) {
    assert.match(viewerSource, new RegExp(label));
  }
  assert.match(viewerSource, /const ownsAutoLayout = !!autoLayoutInfo\(node\)/);
  assert.match(viewerSource, /\.\.\.\(!ownsAutoLayout[\s\S]*action: 'suggest-auto-layout'/);
});

test('layout commands reuse shared layout and geometry owners', () => {
  assert.match(viewerSource, /function suggestedAutoLayoutNode/);
  assert.match(viewerSource, /enableAutoLayoutNode\(node, mode\)/);
  assert.match(viewerSource, /syncNodeRecord\(id, disableAutoLayoutNode\(node\)\)/);
  assert.match(viewerSource, /resizeNodeToFitChildren\(node\)/);
});

test('layout submenu actions have atomic history and persistence', () => {
  assert.match(viewerSource, /historyLabel: 'suggest auto layout'/);
  assert.match(viewerSource, /pushLocalHistorySnapshot\('remove all auto layout'/);
  assert.match(viewerSource, /historyLabel: 'resize to fit'/);
  assert.match(viewerSource, /contextAction === 'suggest-auto-layout'[\s\S]*suggestAutoLayoutCommand\(id\)/);
  assert.match(viewerSource, /contextAction === 'remove-all-auto-layout'[\s\S]*removeAllAutoLayoutCommand\(id\)/);
  assert.match(viewerSource, /contextAction === 'resize-layer-to-fit'[\s\S]*resizeLayerToFitCommand\(id\)/);
  assert.match(viewerSource, /persistLocalScene\(\);/);
});

test('Figma shortcuts execute the layout commands without placeholders', () => {
  assert.match(viewerSource, /code === 'KeyA'\) return 'layout\.suggest-auto'/);
  assert.match(viewerSource, /code === 'KeyR'\) return 'layout\.resize-to-fit'/);
  assert.match(viewerSource, /case 'layout\.suggest-auto'/);
  assert.match(viewerSource, /case 'layout\.resize-to-fit'/);
  assert.doesNotMatch(viewerSource, /More layout options are not available in this viewer yet/);
});
