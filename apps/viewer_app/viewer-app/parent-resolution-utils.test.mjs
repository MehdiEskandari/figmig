import assert from 'node:assert/strict';
import test from 'node:test';

import { createParentResolutionUtils } from './parent-resolution-utils.js';

function createHarness({ nodes = [], localObjects = [] } = {}) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const pageNodeIds = new Map([['page:1', nodes.map((node) => node.id)]]);
  const normalize = (rect) => rect ? ({
    x: Number(rect.x) || 0,
    y: Number(rect.y) || 0,
    w: Number(rect.w ?? rect.width) || 0,
    h: Number(rect.h ?? rect.height) || 0,
  }) : null;
  return createParentResolutionUtils({
    state: { localObjects },
    nodeById,
    pageNodeIds,
    normalizedInteractionRect: normalize,
    rectContainsRect: (outer, inner, tolerance = 0) => !!(
      outer && inner &&
      inner.x >= outer.x - tolerance &&
      inner.y >= outer.y - tolerance &&
      inner.x + inner.width <= outer.x + outer.width + tolerance &&
      inner.y + inner.height <= outer.y + outer.height + tolerance
    ),
    rectArea: (rect) => (rect?.width || 0) * (rect?.height || 0),
    worldRectForItem: (item) => item,
    displayRectForNode: (node) => node,
    localObjectLookupForPage: (pageId) => new Map(localObjects.filter((item) => item.pageId === pageId).map((item) => [item.id, item])),
    localObjectAcceptsChildren: (item) => item?.kind === 'frame',
    localObjectEffectivelyVisible: (item) => item?.visible !== false,
    localObjectContainerDepth: (item) => item?.depth || 0,
    documentNodeAcceptsLocalChildren: (node) => node?.type === 'FRAME',
    nodeEffectivelyVisible: (node) => node?.visible !== false,
    nodeDepth: (nodeId) => nodeById.get(nodeId)?.depth || 0,
  });
}

test('document tools choose the smallest deepest containing frame', () => {
  const resolver = createHarness({
    nodes: [
      { id: 'outer', pageId: 'page:1', type: 'FRAME', x: 0, y: 0, width: 500, height: 500, depth: 1 },
      { id: 'inner', pageId: 'page:1', type: 'FRAME', x: 100, y: 100, width: 200, height: 200, depth: 2 },
    ],
  });

  assert.equal(resolver.bestDocumentParentIdForRect('page:1', { x: 140, y: 140, width: 20, height: 20 }), 'inner');
  assert.equal(resolver.bestDocumentParentIdForRect('page:1', { x: 10, y: 10, width: 20, height: 20 }), 'outer');
  assert.equal(resolver.bestDocumentParentIdForRect('page:1', { x: 800, y: 800, width: 20, height: 20 }), 'page:1');
});

test('document tools keep negative world-space inserts inside an imported page frame', () => {
  const resolver = createHarness({
    nodes: [
      {
        id: '4957:45434',
        pageId: 'page:1',
        type: 'FRAME',
        x: -3698,
        y: -3549,
        width: 1600,
        height: 960,
        depth: 1,
      },
    ],
  });

  assert.equal(
    resolver.bestDocumentParentIdForRect('page:1', { x: -3600, y: -3450, width: 120, height: 80 }),
    '4957:45434',
  );
});

test('local tools prefer the smallest local or document container and honor exclusions', () => {
  const resolver = createHarness({
    nodes: [
      { id: 'doc-frame', pageId: 'page:1', type: 'FRAME', x: 0, y: 0, width: 500, height: 500, depth: 1 },
    ],
    localObjects: [
      { id: 'local-frame', pageId: 'page:1', kind: 'frame', x: 100, y: 100, width: 200, height: 200, depth: 2 },
    ],
  });

  assert.equal(resolver.bestLocalObjectParentIdForRect('page:1', { x: 140, y: 140, width: 20, height: 20 }), 'local-frame');
  assert.equal(
    resolver.bestLocalObjectParentIdForRect('page:1', { x: 140, y: 140, width: 20, height: 20 }, { excludeId: 'local-frame' }),
    'doc-frame',
  );
});

test('hidden containers and invalid rectangles are never selected', () => {
  const resolver = createHarness({
    nodes: [
      { id: 'hidden', pageId: 'page:1', type: 'FRAME', x: 0, y: 0, width: 500, height: 500, visible: false },
    ],
  });

  assert.equal(resolver.bestLocalObjectParentIdForRect('page:1', null), null);
  assert.equal(resolver.bestDocumentParentIdForRect('page:1', { x: 10, y: 10, width: 20, height: 20 }), 'page:1');
});

test('native scene tools preserve the owner of the smallest mixed-hierarchy parent', () => {
  const resolver = createHarness({
    nodes: [
      { id: 'shared-id', pageId: 'page:1', type: 'FRAME', x: 0, y: 0, width: 500, height: 500, depth: 1 },
    ],
    localObjects: [
      { id: 'local-frame', pageId: 'page:1', kind: 'frame', x: 100, y: 100, width: 200, height: 200, depth: 2 },
    ],
  });

  assert.deepEqual(
    resolver.bestSceneParentForRect('page:1', { x: 140, y: 140, width: 20, height: 20 }),
    { id: 'local-frame', owner: 'local' },
  );
  assert.deepEqual(
    resolver.bestSceneParentForRect('page:1', { x: 20, y: 20, width: 20, height: 20 }),
    { id: 'shared-id', owner: 'document' },
  );
  assert.deepEqual(
    resolver.bestSceneParentForRect('page:1', { x: 900, y: 900, width: 20, height: 20 }),
    { id: 'page:1', owner: 'document' },
  );
});
