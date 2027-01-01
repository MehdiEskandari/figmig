import test from 'node:test';
import assert from 'node:assert/strict';
import { createSceneDocumentTileCurrentVisibilityTest } from './scene-document-tile-visibility.js';

const snapshot = {
  pageBounds: { x: 0, y: 0, width: 400, height: 200 },
  tiles: [
    {
      imageKey: 'old-visible',
      rect: { x: 0, y: 0, width: 100, height: 100 },
      visible: true,
    },
    {
      imageKey: 'prefetched-right',
      rect: { x: 100, y: 0, width: 100, height: 100 },
      visible: false,
    },
    {
      imageKey: 'prefetched-below',
      rect: { x: 100, y: 100, width: 100, height: 100 },
      visible: false,
    },
  ],
};

test('rapid pan derives visibility from the current camera instead of the snapshot bit', () => {
  const tileIsVisible = createSceneDocumentTileCurrentVisibilityTest(
    snapshot,
    { x: 100, y: 0, width: 100, height: 100 },
  );

  assert.equal(tileIsVisible(snapshot.tiles[0]), false);
  assert.equal(tileIsVisible(snapshot.tiles[1]), true);
  assert.equal(tileIsVisible(snapshot.tiles[2]), false);
});

test('a narrowed zoom viewport exposes only tiles intersecting the current scale window', () => {
  const tileIsVisible = createSceneDocumentTileCurrentVisibilityTest(
    snapshot,
    { x: 125, y: 25, width: 50, height: 50 },
  );

  assert.equal(tileIsVisible(snapshot.tiles[0]), false);
  assert.equal(tileIsVisible(snapshot.tiles[1]), true);
  assert.equal(tileIsVisible(snapshot.tiles[2]), false);
});

test('missing live camera geometry fails back to the authored snapshot classification', () => {
  const tileIsVisible = createSceneDocumentTileCurrentVisibilityTest(snapshot, null);

  assert.equal(tileIsVisible(snapshot.tiles[0]), true);
  assert.equal(tileIsVisible(snapshot.tiles[1]), false);
});
