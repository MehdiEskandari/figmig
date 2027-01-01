import assert from 'node:assert/strict';
import test from 'node:test';

import { createSceneCoordinateUtils } from './scene-coordinate-utils.js';

function createState() {
  return {
    viewport: {
      scale: 2,
      panX: 10,
      panY: -20,
    },
  };
}

function createUtils({
  hostRect = null,
  worldViewportRectFromHost = null,
  partialCoverage = 0.5,
  roundMetric = (value) => Math.round(Number(value) * 1000) / 1000,
} = {}) {
  const insets = { left: 5, top: 6, right: 7, bottom: 8 };
  const calls = [];
  const state = createState();
  const nodeById = new Map([
    ['n-1', { id: 'n-1' }],
    ['n-2', { id: 'n-2', idForFallback: 'n-2' }],
  ]);

  const utils = createSceneCoordinateUtils({
    state,
    roundMetric,
    canvasMathHost: () => ({
      worldRectToViewportRect: hostRect ? (() => hostRect) : undefined,
      worldViewportRect: worldViewportRectFromHost ? worldViewportRectFromHost : undefined,
    }),
    canvasChromeInsets: () => insets,
    nodeById,
    displayRectForNode: (node) => node?.rect || (node && node.id === 'n-2' ? { x: 4, y: 6, w: 3, h: 4 } : null),
    clipRectFromNode: (node) => node?.clipRect || null,
    CANVAS_VIEWPORT_CULL_PADDING_PX: 12,
    partialRasterCoverageMinCoverage: partialCoverage,
  });

  return {
    state,
    insets,
    calls,
    utils,
    nodeById,
  };
}

test('scene-coordinate helpers keep transformation behavior', () => {
  const { utils } = createUtils({ hostRect: { x: 1, y: 2, width: 3, height: 4 } });

  const projected = utils.rectInViewportSpace({ x: 1, y: 2, width: 10, height: 20 }, { x: 5, y: 6 });
  assert.deepEqual(projected, { x: 1, y: 2, width: 3, height: 4 });

  const fallbackUtils = createUtils({
    hostRect: null,
  }).utils;
  const fallback = fallbackUtils.rectInViewportSpace({ x: 15, y: 25, width: 10, height: 20 }, { x: 5, y: 6 });
  assert.deepEqual(fallback, {
    x: Math.round(((15 - 5) * 2 + (10 + 5)) * 1000) / 1000,
    y: Math.round(((25 - 6) * 2 + (-20 + 6)) * 1000) / 1000,
    width: Math.round(10 * 2 * 1000) / 1000,
    height: Math.round(20 * 2 * 1000) / 1000,
  });
});

test('rectInViewportSpaceFast applies scale/pan math without host', () => {
  const { utils } = createUtils({ hostRect: null });
  const fast = utils.rectInViewportSpaceFast({ x: 15, y: 25, width: 10, height: 20 }, { x: 5, y: 6 }, 3, 100, 50);
  assert.deepEqual(fast, {
    x: Math.round(((15 - 5) * 3 + 100) * 1000) / 1000,
    y: Math.round(((25 - 6) * 3 + 50) * 1000) / 1000,
    width: Math.round(10 * 3 * 1000) / 1000,
    height: Math.round(20 * 3 * 1000) / 1000,
  });
});

test('buildCanvasInteractionNodes resolves source id and rects safely', () => {
  const { utils, nodeById } = createUtils({ hostRect: null });
  const nodes = [
    {
      sourceId: 'n-1',
      visibleWorldBounds: { x: 1, y: 2, width: 3, height: 4 },
      sortOrder: 8,
    },
    {
      sourceNode: { id: 'n-2', layerSelectionTargetId: 'n-3', originInstanceId: 'n-4' },
      worldBounds: { x: 2, y: 3, w: 4, h: 5 },
    },
    {
      sourceId: 'missing',
      visibleWorldBounds: { x: 3, y: 4, width: 5, h: 6 },
    },
    {
      sourceId: 'n-2',
      visibleWorldBounds: null,
    },
  ];
  nodeById.set('n-3', { id: 'n-3', layerSelectionTargetId: 'n-5' });
  const entries = utils.buildCanvasInteractionNodes(nodes);

  assert.equal(entries.length, 4);
  assert.equal(entries[0].sourceId, 'n-1');
  assert.equal(entries[1].sourceId, 'n-3');
  assert.equal(entries[2].sourceId, 'missing');
  assert.equal(entries[3].sourceId, 'n-2');
  assert.equal(entries[0].sortOrder, 8);
  assert.equal(entries[1].sortOrder, 1);
});

test('ruler origin follows the common immediate parent coordinate space', () => {
  const { utils, nodeById } = createUtils({ hostRect: null });
  nodeById.set('outer', {
    id: 'outer',
    pageId: 'page-1',
    parentId: 'page-1',
    rect: { x: 40, y: 60, width: 600, height: 400 },
  });
  nodeById.set('frame', {
    id: 'frame',
    pageId: 'page-1',
    parentId: 'outer',
    rect: { x: 140, y: 160, width: 300, height: 200 },
  });
  nodeById.set('title', { id: 'title', pageId: 'page-1', parentId: 'frame' });
  nodeById.set('subtitle', { id: 'subtitle', pageId: 'page-1', parentId: 'frame' });
  nodeById.set('other', { id: 'other', pageId: 'page-1', parentId: 'outer' });

  assert.deepEqual(
    utils.rulerOriginRectForSelectedNodeIds(['title'], 'page-1'),
    { x: 140, y: 160, w: 300, h: 200 },
  );
  assert.deepEqual(
    utils.rulerOriginRectForSelectedNodeIds(['title', 'subtitle'], 'page-1'),
    { x: 140, y: 160, w: 300, h: 200 },
  );
  assert.deepEqual(
    utils.rulerOriginRectForSelectedNodeIds(['frame'], 'page-1'),
    { x: 40, y: 60, w: 600, h: 400 },
  );
  assert.equal(utils.rulerOriginRectForSelectedNodeIds(['outer'], 'page-1'), null);
  assert.equal(utils.rulerOriginRectForSelectedNodeIds(['title', 'other'], 'page-1'), null);
  assert.equal(utils.rulerOriginRectForSelectedNodeIds(['title'], 'page-2'), null);
});

test('ruler parent scope uses authored bounds instead of visual overflow', () => {
  const { utils, nodeById } = createUtils({ hostRect: null });
  nodeById.set('frame', {
    id: 'frame',
    pageId: 'page-1',
    parentId: 'page-1',
    rect: { x: 708, y: -76, width: 3064, height: 3258 },
    clipRect: { x: 788, y: 0, width: 2904, height: 3098 },
  });
  nodeById.set('header', { id: 'header', pageId: 'page-1', parentId: 'frame' });

  assert.deepEqual(utils.rulerOriginRectForSelectedNodeIds(['header'], 'page-1'), {
    x: 788,
    y: 0,
    w: 2904,
    h: 3098,
  });
});

test('ruler coordinate origin removes scene overscan while preserving scoped coordinates', () => {
  const { utils } = createUtils({ hostRect: null });
  const sceneBounds = { x: -1024, y: -1024, w: 4448, h: 3248 };

  assert.deepEqual(utils.rulerCoordinateOrigin(null, sceneBounds), {
    x: 1024,
    y: 1024,
  });
  assert.deepEqual(utils.rulerCoordinateOrigin({ x: 216, y: 180 }, sceneBounds), {
    x: 1240,
    y: 1204,
  });
});

test('ruler selection edges publish parent-relative coordinates', () => {
  const { utils } = createUtils({ hostRect: null });
  const selection = { x: 852, y: 64, width: 2776, height: 144 };

  assert.deepEqual(utils.rulerSelectionCoordinateEdges(selection), {
    left: 852,
    right: 3628,
    top: 64,
    bottom: 208,
  });
  assert.deepEqual(utils.rulerSelectionCoordinateEdges(selection, { x: 788, y: 0 }), {
    left: 64,
    right: 2840,
    top: 64,
    bottom: 208,
  });
});

test('ruler cadence matches Figma at audited zoom levels', () => {
  const { utils } = createUtils({ hostRect: null });

  assert.equal(utils.rulerMajorStepForScale(0.3854166666666667), 250);
  assert.equal(utils.rulerMajorStepForScale(0.5), 100);
  assert.equal(utils.rulerMajorStepForScale(1), 50);
  assert.equal(utils.rulerMajorStepForScale(2), 25);
  assert.equal(utils.rulerMinorStepForScale(0.3854166666666667, 250), 25);
  assert.equal(utils.rulerMinorStepForScale(0.5, 100), 20);
  assert.equal(utils.rulerMinorStepForScale(1, 50), 10);
  assert.equal(utils.rulerMinorStepForScale(2, 25), 5);
});

test('queryRectCoveredByAnyRect uses partial-raster threshold defaults', () => {
  const { utils } = createUtils({ partialCoverage: 0.75 });
  const target = { x: 0, y: 0, width: 10, height: 10 };
  const covering = [{ x: 0, y: 0, width: 5, height: 10 }];
  assert.equal(utils.queryRectCoveredByAnyRect(target, covering), false);
  assert.equal(utils.queryRectCoveredByAnyRect(target, covering, 0.5), true);
});

test('queryRectIntersectsAnyRect blocks even a small later-raster overlap', () => {
  const { utils } = createUtils({ partialCoverage: 0.75 });
  const target = { x: 0, y: 0, width: 100, height: 100 };
  assert.equal(utils.queryRectIntersectsAnyRect(target, [{ x: 99, y: 99, width: 2, height: 2 }]), true);
  assert.equal(utils.queryRectIntersectsAnyRect(target, [{ x: 100, y: 20, width: 2, height: 2 }]), false);
});

test('selectionVisibleWorldBounds includes visible overflow descendants for unclipped selections', () => {
  const { utils } = createUtils();
  const entries = [{
    sourceId: 'component',
    record: { id: 'component', clipsContent: false },
    worldRect: { x: 100, y: 200, width: 624, height: 421 },
  }];
  const sceneNodes = [
    {
      sourceNode: { id: 'component' },
      visibleWorldBounds: { x: 100, y: 200, width: 624, height: 421 },
    },
    {
      sourceNode: { id: 'overflow-child', parentId: 'component' },
      visibleWorldBounds: { x: 100, y: 621, width: 624, height: 659 },
    },
    {
      sourceNode: { id: 'unrelated' },
      visibleWorldBounds: { x: -500, y: -500, width: 20, height: 20 },
    },
  ];

  assert.deepEqual(utils.selectionVisibleWorldBounds(entries, sceneNodes, {
    sceneNodeBelongsToEntry: (sceneNode, entry) => (
      sceneNode.sourceNode?.id === entry.sourceId
      || sceneNode.sourceNode?.parentId === entry.sourceId
    ),
  }), {
    x: 100,
    y: 200,
    width: 624,
    height: 1080,
  });
});

test('selectionVisibleWorldBounds respects clip-content boundaries', () => {
  const { utils } = createUtils();
  const entries = [{
    sourceId: 'clipped-frame',
    record: { id: 'clipped-frame', clipsContent: true },
    worldRect: { x: 40, y: 60, width: 320, height: 240 },
  }];

  assert.deepEqual(utils.selectionVisibleWorldBounds(entries, [{
    sourceNode: { id: 'overflow-child', parentId: 'clipped-frame' },
    visibleWorldBounds: { x: 0, y: 0, width: 900, height: 900 },
  }], {
    sceneNodeBelongsToEntry: () => true,
  }), {
    x: 40,
    y: 60,
    width: 320,
    height: 240,
  });
});

test('collectAtomicCanvasPaintPromotions rejects media beneath any later raster pixel', () => {
  const { utils } = createUtils();
  const entries = [
    { id: 'media', rect: { x: 0, y: 0, width: 100, height: 100 }, candidate: true },
    { id: 'overlay', rect: { x: 99, y: 99, width: 2, height: 2 } },
  ];
  const promoted = utils.collectAtomicCanvasPaintPromotions(entries, {
    candidateForEntry: (entry) => entry.candidate ? entry.id : null,
    rectForEntry: (entry) => entry.rect,
  });
  assert.deepEqual(promoted, []);
});

test('collectAtomicCanvasPaintPromotions preserves order for complete trailing-plane ownership', () => {
  const { utils } = createUtils();
  const entries = [
    { id: 'background', rect: { x: 0, y: 0, width: 100, height: 100 }, candidate: true },
    { id: 'media', rect: { x: 10, y: 10, width: 80, height: 80 }, candidate: true },
    { id: 'layout-only', rect: { x: 20, y: 20, width: 10, height: 10 }, rasterOwned: false },
    { id: 'disjoint-overlay', rect: { x: 200, y: 200, width: 10, height: 10 } },
  ];
  const promoted = utils.collectAtomicCanvasPaintPromotions(entries, {
    candidateForEntry: (entry) => entry.candidate ? entry.id : null,
    rectForEntry: (entry) => entry.rect,
    rasterOwnedForEntry: (entry) => entry.rasterOwned !== false,
  });
  assert.deepEqual(promoted, ['background', 'media']);
});

test('collectAtomicCanvasPaintPromotions lets a blocked later candidate block an earlier candidate', () => {
  const { utils } = createUtils();
  const entries = [
    { id: 'background', rect: { x: 0, y: 0, width: 100, height: 100 }, candidate: true },
    { id: 'media', rect: { x: 0, y: 0, width: 100, height: 100 }, candidate: true },
    { id: 'overlay', rect: { x: 20, y: 20, width: 10, height: 10 } },
  ];
  const promoted = utils.collectAtomicCanvasPaintPromotions(entries, {
    candidateForEntry: (entry) => entry.candidate ? entry.id : null,
    rectForEntry: (entry) => entry.rect,
  });
  assert.deepEqual(promoted, []);
});

test('collectAtomicCanvasPaintPromotions skips raster geometry when there are no candidates', () => {
  const { utils } = createUtils();
  let rectCallCount = 0;
  const promoted = utils.collectAtomicCanvasPaintPromotions(
    Array.from({ length: 10_000 }, (_, index) => ({ id: String(index) })),
    {
      candidateForEntry: () => null,
      rectForEntry: () => {
        rectCallCount += 1;
        return { x: 0, y: 0, width: 1, height: 1 };
      },
    },
  );
  assert.deepEqual(promoted, []);
  assert.equal(rectCallCount, 0);
});

test('collectAtomicCanvasPaintPromotions checks expensive raster ownership only after coarse overlap', () => {
  const { utils } = createUtils();
  let rasterOwnerCheckCount = 0;
  const entries = [
    { id: 'candidate', rect: { x: 0, y: 0, width: 10, height: 10 }, candidate: true },
    ...Array.from({ length: 10_000 }, (_, index) => ({
      id: `far-${index}`,
      rect: { x: 1000 + index * 2, y: 1000, width: 1, height: 1 },
    })),
  ];
  const promoted = utils.collectAtomicCanvasPaintPromotions(entries, {
    candidateForEntry: (entry) => entry.candidate ? entry.id : null,
    coarseRectForEntry: (entry) => entry.rect,
    rectForEntry: (entry) => entry.rect,
    rasterOwnedForEntry: () => {
      rasterOwnerCheckCount += 1;
      return true;
    },
  });
  assert.deepEqual(promoted, ['candidate']);
  assert.equal(rasterOwnerCheckCount, 0);
});

test('visibleCanvasQueryIndices sorts by order and applies viewport culling', () => {
  const { utils } = createUtils({ hostRect: null });
  const nodes = [
    { sourceIndex: 0, rect: { x: 0, y: 0, width: 10, height: 10 }, sortOrder: 2 },
    { sourceIndex: 1, rect: { x: 1000, y: 1000, width: 10, height: 10 }, sortOrder: 1 },
    { sourceIndex: 2, rect: { x: 1, y: 1, w: 2, h: 2 }, sortOrder: 0.1 },
  ];
  const indices = utils.visibleCanvasQueryIndices(nodes, { x: 0, y: 0, w: 20, h: 20 });
  assert.deepEqual(indices, [2, 0]);
});

test('sourceEntriesForVisibleCanvasQueryIndices maps source entries by sourceIndex', () => {
  const { utils } = createUtils({ hostRect: null });
  const sourceEntries = [{ id: 'a' }, null, { id: 'b' }];
  const visible = utils.sourceEntriesForVisibleCanvasQueryIndices(sourceEntries, [
    { sourceIndex: 2 },
    { sourceIndex: 1 },
  ], [0, 1, 2]);
  assert.deepEqual(visible, [{ id: 'b' }]);
});

test('worldViewportRect uses host projection when available, otherwise math fallback', () => {
  const { utils, insets } = createUtils({ worldViewportRectFromHost: () => ({ x: 9, y: 10, width: 11, height: 12 }) });
  const projected = utils.worldViewportRect({ x: 1, y: 2 }, { width: 300, height: 200 });
  assert.deepEqual(projected, { x: 9, y: 10, width: 11, height: 12 });

  const fallback = createUtils({ hostRect: null }).utils;
  const fallbackWorld = fallback.worldViewportRect({ x: 100, y: 50 }, { width: 200, height: 100 }, 0);
  const expected = {
    x: Math.round((100 - 10 / 2 - 0) * 1000) / 1000,
    y: Math.round((50 - (-20) / 2 - 0) * 1000) / 1000,
    width: Math.round((200 - insets.left - insets.right) / 2 * 1000) / 1000,
    height: Math.round((100 - insets.top - insets.bottom) / 2 * 1000) / 1000,
  };
  assert.deepEqual(fallbackWorld, expected);
});
