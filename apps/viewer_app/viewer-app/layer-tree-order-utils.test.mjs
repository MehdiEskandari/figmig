import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  layerTreeDisplayOrder,
  layerTreeDisplayOrderForParent,
  layerTreeSceneIndexForStoredSibling,
  layerTreeSceneOrder,
  layerTreeSceneOrderFromPageRoots,
} from './layer-tree-order-utils.js';

test('nested concrete and virtual siblings keep scene order until display', () => {
  const sceneOrder = ['Labels', 'Benefits', 'Title', 'Components Frame', 'Figma', 'Rectangle 1'];

  assert.deepEqual(layerTreeSceneOrder(sceneOrder), sceneOrder);
  assert.deepEqual(layerTreeDisplayOrder(layerTreeSceneOrder(sceneOrder)), [
    'Rectangle 1',
    'Figma',
    'Components Frame',
    'Title',
    'Benefits',
    'Labels',
  ]);
  assert.deepEqual(sceneOrder, ['Labels', 'Benefits', 'Title', 'Components Frame', 'Figma', 'Rectangle 1']);
});

test('Auto Layout parents preserve flow order in Layers independently of canvas stacking', () => {
  const flowOrder = ['Variables', 'Design System'];

  for (const layoutMode of ['HORIZONTAL', 'VERTICAL', 'WRAP', 'GRID']) {
    for (const layoutCanvasStacking of ['LAST_ON_TOP', 'FIRST_ON_TOP']) {
      assert.deepEqual(layerTreeDisplayOrderForParent(flowOrder, {
        layoutMode,
        layoutCanvasStacking,
      }), flowOrder);
    }
  }
  assert.deepEqual(layerTreeDisplayOrderForParent(flowOrder, { layoutMode: 'NONE' }), [
    'Design System', 'Variables',
  ]);
});

test('legacy page roots normalize to scene order exactly once', () => {
  const pageRootDisplayOrder = ['Front frame', 'Middle frame', 'Back frame'];
  const sceneOrder = layerTreeSceneOrderFromPageRoots(pageRootDisplayOrder);

  assert.deepEqual(sceneOrder, ['Back frame', 'Middle frame', 'Front frame']);
  assert.deepEqual(layerTreeDisplayOrder(sceneOrder), pageRootDisplayOrder);
});

test('stored page-root display indices become scene positions while nested indices stay unchanged', () => {
  const storedDisplayOrder = ['New front', 'Existing middle', 'Existing back'];
  const rootPositions = storedDisplayOrder.map((_id, index) => (
    layerTreeSceneIndexForStoredSibling(index, storedDisplayOrder.length, true)
  ));

  assert.deepEqual(rootPositions, [2, 1, 0]);
  assert.deepEqual(
    storedDisplayOrder.slice().sort((left, right) => (
      rootPositions[storedDisplayOrder.indexOf(left)] - rootPositions[storedDisplayOrder.indexOf(right)]
    )),
    ['Existing back', 'Existing middle', 'New front'],
  );
  assert.deepEqual(
    storedDisplayOrder.map((_id, index) => layerTreeSceneIndexForStoredSibling(index, storedDisplayOrder.length, false)),
    [0, 1, 2],
  );
});

test('legacy appended local overlay stays above existing siblings until shared ordering is persisted', () => {
  const sceneOrder = layerTreeSceneOrder(['Imported back', 'Imported front']);
  sceneOrder.push('Local rectangle');

  assert.deepEqual(layerTreeDisplayOrder(sceneOrder), [
    'Local rectangle',
    'Imported front',
    'Imported back',
  ]);
});

test('layer order helpers tolerate missing arrays', () => {
  assert.deepEqual(layerTreeSceneOrder(null), []);
  assert.deepEqual(layerTreeSceneOrderFromPageRoots(undefined), []);
  assert.deepEqual(layerTreeDisplayOrder('not-an-array'), []);
});

test('active layer tree normalizes storage order once and reverses only for display', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const buildStart = source.indexOf('function buildLayerTreeForPage(page)');
  const buildEnd = source.indexOf('function appendLocalObjectToCachedLayerTree', buildStart);
  const buildLayerTree = source.slice(buildStart, buildEnd);
  const projection = readFileSync(new URL('./layers-presentation.js', import.meta.url), 'utf8');
  assert.ok(buildStart >= 0 && buildEnd > buildStart);
  assert.equal((buildLayerTree.match(/layerTreeSceneOrder\(childrenById\.get\(/g) || []).length, 2);
  assert.match(buildLayerTree, /createSceneHierarchyModel\(/);
  assert.match(buildLayerTree, /sceneHierarchy\.childKeys\(/);
  assert.doesNotMatch(buildLayerTree, /displayLayerOrder\(childrenById\.get\(/);
  assert.match(source, /function displayLayerOrder\(ids, parentNode = null\)/);
  assert.match(source, /layerTreeDisplayOrderForParent\(ids, parentNode\)/);
  assert.match(projection, /deps\.displayLayerOrder\(layerTree\.childrenById\.get\(id\) \|\| \[\], node\)/);
  assert.match(projection, /deps\.displayLayerOrder\(layerTree\.roots \|\| \[\]\)/);
});
