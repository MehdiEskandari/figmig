import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyPageViewportCameraSnapshot,
  hydratePageViewportCameraState,
  pageViewportCameraSnapshot,
  rememberPageViewportCamera,
  restorePageViewportCamera,
  serializePageViewportCameraState,
} from './page-camera-state.js';

test('page camera snapshots reject invalid geometry and preserve fit metadata', () => {
  assert.equal(pageViewportCameraSnapshot('', { scale: 1, panX: 0, panY: 0 }), null);
  assert.equal(pageViewportCameraSnapshot('page-a', { scale: 0, panX: 0, panY: 0 }), null);
  assert.deepEqual(
    pageViewportCameraSnapshot('page-a', {
      scale: 1.5,
      panX: -40,
      panY: 80,
      fitScale: 0.5,
      fitTargetKey: 'node:one',
    }),
    {
      pageId: 'page-a',
      scale: 1.5,
      panX: -40,
      panY: 80,
      fitScale: 0.5,
      fitTargetKey: 'node:one',
    },
  );
});

test('page cameras remain isolated while switching between pages', () => {
  const cameras = new Map();
  const viewport = {};
  assert.equal(
    rememberPageViewportCamera(cameras, 'page-a', {
      scale: 2,
      panX: 10,
      panY: 20,
      fitScale: 0.75,
      fitTargetKey: 'page:page-a',
    }),
    true,
  );
  assert.equal(
    rememberPageViewportCamera(cameras, 'page-b', {
      scale: 0.5,
      panX: -30,
      panY: 45,
      fitScale: 0.25,
      fitTargetKey: 'page:page-b',
    }),
    true,
  );

  assert.equal(restorePageViewportCamera(cameras, 'page-a', viewport), true);
  assert.deepEqual(viewport, {
    pageId: 'page-a',
    scale: 2,
    panX: 10,
    panY: 20,
    fitScale: 0.75,
    fitTargetKey: 'page:page-a',
  });
  assert.equal(restorePageViewportCamera(cameras, 'page-b', viewport), true);
  assert.equal(viewport.pageId, 'page-b');
  assert.equal(viewport.scale, 0.5);
  assert.equal(viewport.panX, -30);
  assert.equal(viewport.panY, 45);
});

test('history camera snapshots apply only to their owning page', () => {
  const viewport = {
    pageId: 'page-b',
    scale: 1,
    panX: 0,
    panY: 0,
  };
  const snapshot = pageViewportCameraSnapshot('page-a', {
    scale: 3,
    panX: 120,
    panY: -80,
  });

  assert.equal(applyPageViewportCameraSnapshot(snapshot, 'page-b', viewport), false);
  assert.equal(viewport.pageId, 'page-b');
  assert.equal(applyPageViewportCameraSnapshot(snapshot, 'page-a', viewport), true);
  assert.equal(viewport.pageId, 'page-a');
  assert.equal(viewport.scale, 3);
});

test('reload persistence retains every visited page and hydrates legacy v1 records', () => {
  const cameras = new Map();
  rememberPageViewportCamera(cameras, 'page-a', {
    scale: 2,
    panX: 10,
    panY: 20,
  });
  const serialized = serializePageViewportCameraState(cameras, 'page-b', {
    scale: 0.5,
    panX: -30,
    panY: 45,
  });
  const restored = new Map();

  assert.equal(serialized.version, 2);
  assert.deepEqual(Object.keys(serialized.pages), ['page-a', 'page-b']);
  assert.equal(hydratePageViewportCameraState(serialized, restored), 2);
  assert.equal(restored.get('page-a').scale, 2);
  assert.equal(restored.get('page-b').panY, 45);

  const legacy = new Map();
  assert.equal(hydratePageViewportCameraState({
    version: 1,
    pageId: 'legacy-page',
    scale: 1.25,
    panX: 7,
    panY: 9,
  }, legacy), 1);
  assert.equal(legacy.get('legacy-page').scale, 1.25);
});

test('iOS and Videos fixture page ids round-trip independent cameras', () => {
  for (const [firstPageId, secondPageId] of [
    ['1002:6666', '1002:6667'],
    ['32:1260', '32:1261'],
  ]) {
    const cameras = new Map();
    rememberPageViewportCamera(cameras, firstPageId, {
      scale: 1.1,
      panX: 111,
      panY: -222,
    });
    const serialized = serializePageViewportCameraState(cameras, secondPageId, {
      scale: 0.65,
      panX: -333,
      panY: 444,
    });
    const restored = new Map();
    hydratePageViewportCameraState(serialized, restored);

    assert.equal(restored.get(firstPageId).panX, 111);
    assert.equal(restored.get(secondPageId).panY, 444);
  }
});
