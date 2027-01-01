import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  prototypeScrollStatePathKey,
  prototypeTopLevelFrameScrollMatchKey,
} from './prototype-scroll-state.js';

const videosManifestUrl = new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
);
const videosManifest = JSON.parse(readFileSync(videosManifestUrl, 'utf8'));
const videosNodesById = new Map(
  videosManifest.nodes.map((node) => [String(node.id), node]),
);

function tree(nodes) {
  const nodeById = new Map(nodes.map((node) => [String(node.id), node]));
  const childrenById = new Map();
  for (const node of nodes) {
    const parentId = String(node.parentId || '');
    if (!childrenById.has(parentId)) {
      childrenById.set(parentId, []);
    }
    childrenById.get(parentId).push(node);
  }
  return {
    keyFor(nodeId) {
      return prototypeScrollStatePathKey(nodeById.get(nodeId), {
        getParentNode: (node) => nodeById.get(String(node.parentId || '')) || null,
        getSiblingNodes: (parent) => childrenById.get(String(parent.id)) || [],
      });
    },
  };
}

test('top-level matching uses exact names or the shared prefix before slash', () => {
  assert.equal(
    prototypeTopLevelFrameScrollMatchKey('Checkout / Empty'),
    prototypeTopLevelFrameScrollMatchKey('Checkout / Complete'),
  );
  assert.notEqual(
    prototypeTopLevelFrameScrollMatchKey('Checkout'),
    prototypeTopLevelFrameScrollMatchKey('Checkout / Empty'),
  );
  assert.notEqual(
    prototypeTopLevelFrameScrollMatchKey('Checkout'),
    prototypeTopLevelFrameScrollMatchKey('Confirmation'),
  );
});

test('matching top-level frames restore the same decoded nested layer path', () => {
  const fixture = tree([
    { id: 'page', type: 'CANVAS', name: 'Page' },
    { id: 'start', parentId: 'page', type: 'FRAME', name: 'Checkout / Empty' },
    { id: 'start-body', parentId: 'start', type: 'FRAME', name: 'Body' },
    { id: 'start-scroll', parentId: 'start-body', type: 'FRAME', name: 'Results' },
    { id: 'complete', parentId: 'page', type: 'FRAME', name: 'Checkout / Complete' },
    { id: 'complete-body', parentId: 'complete', type: 'FRAME', name: 'Body' },
    { id: 'complete-scroll', parentId: 'complete-body', type: 'FRAME', name: 'Results' },
  ]);

  assert.equal(
    fixture.keyFor('start-scroll'),
    fixture.keyFor('complete-scroll'),
  );
});

test('unrelated top-level frames do not share an otherwise identical path', () => {
  const fixture = tree([
    { id: 'page', type: 'CANVAS', name: 'Page' },
    { id: 'catalog', parentId: 'page', type: 'FRAME', name: 'Catalog' },
    { id: 'catalog-body', parentId: 'catalog', type: 'FRAME', name: 'Body' },
    { id: 'catalog-scroll', parentId: 'catalog-body', type: 'FRAME', name: 'Results' },
    { id: 'search', parentId: 'page', type: 'FRAME', name: 'Search' },
    { id: 'search-body', parentId: 'search', type: 'FRAME', name: 'Body' },
    { id: 'search-scroll', parentId: 'search-body', type: 'FRAME', name: 'Results' },
  ]);

  assert.notEqual(
    fixture.keyFor('catalog-scroll'),
    fixture.keyFor('search-scroll'),
  );
});

test('same-name sibling ordinals isolate duplicates and match corresponding instances', () => {
  const fixture = tree([
    { id: 'page', type: 'CANVAS', name: 'Page' },
    { id: 'start', parentId: 'page', type: 'FRAME', name: 'Checkout / Empty' },
    { id: 'start-body', parentId: 'start', type: 'FRAME', name: 'Body' },
    { id: 'start-first', parentId: 'start-body', type: 'FRAME', name: 'Results' },
    { id: 'start-second', parentId: 'start-body', type: 'FRAME', name: 'Results' },
    { id: 'complete', parentId: 'page', type: 'FRAME', name: 'Checkout / Complete' },
    { id: 'complete-body', parentId: 'complete', type: 'FRAME', name: 'Body' },
    { id: 'complete-first', parentId: 'complete-body', type: 'FRAME', name: 'Results' },
    { id: 'complete-second', parentId: 'complete-body', type: 'FRAME', name: 'Results' },
  ]);

  assert.notEqual(
    fixture.keyFor('start-first'),
    fixture.keyFor('start-second'),
  );
  assert.equal(
    fixture.keyFor('start-first'),
    fixture.keyFor('complete-first'),
  );
  assert.equal(
    fixture.keyFor('start-second'),
    fixture.keyFor('complete-second'),
  );
});

test('Videos STATE-001 fixture maps the decoded scroll owner across matching frame prefixes', () => {
  const firstFrame = structuredClone(videosNodesById.get('557:1757'));
  const secondFrame = structuredClone(videosNodesById.get('557:1806'));
  const decodedScrollOwner = videosNodesById.get('557:1819');

  assert.equal(firstFrame.name, 'Example: Landing page');
  assert.equal(secondFrame.name, 'Example - Landing page');
  assert.equal(decodedScrollOwner.name, 'Scrolling homepage');
  assert.equal(decodedScrollOwner.parentId, secondFrame.id);
  assert.equal(decodedScrollOwner.symbolId, '453:2266');
  assert.deepEqual(
    [decodedScrollOwner.width, decodedScrollOwner.height],
    [624, 421],
  );

  firstFrame.name = 'Landing / Start';
  secondFrame.name = 'Landing / Detail';
  const firstScrollOwner = {
    ...structuredClone(decodedScrollOwner),
    id: '557:1770',
    parentId: firstFrame.id,
  };
  const secondScrollOwner = structuredClone(decodedScrollOwner);
  const fixture = tree([
    { id: '32:1260', type: 'CANVAS', name: 'Landing page' },
    firstFrame,
    firstScrollOwner,
    secondFrame,
    secondScrollOwner,
  ]);

  assert.equal(
    fixture.keyFor(firstScrollOwner.id),
    fixture.keyFor(secondScrollOwner.id),
  );
});
