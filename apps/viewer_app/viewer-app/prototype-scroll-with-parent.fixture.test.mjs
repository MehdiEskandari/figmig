import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  normalizePrototypeScrollPosition,
  prototypeInteractionHitNode,
  prototypeScrollPositionTranslation,
} from './prototype-playback-utils.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startText, endText) {
  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

test('Videos Product Gallery has a real Scroll-with-parent branch in horizontal overflow', () => {
  const gallery = nodeById.get('1045:2234');
  const previews = ['1018:2518', '1018:2519', '1018:2520', '1018:2521']
    .map((id) => nodeById.get(id));

  assert.deepEqual(
    [
      gallery?.pageId,
      gallery?.parentId,
      gallery?.name,
      gallery?.type,
      gallery?.scrollDirection,
      gallery?.clipsContent,
      gallery?.x,
      gallery?.y,
      gallery?.width,
      gallery?.height,
    ],
    [
      '927:4049',
      '927:4072',
      'Gallery',
      'FRAME',
      'HORIZONTAL',
      true,
      2118,
      149,
      580,
      386,
    ],
  );
  assert.deepEqual(
    previews.map((node) => [
      node?.id,
      node?.parentId,
      node?.x,
      node?.width,
      Object.hasOwn(node || {}, 'scrollBehavior'),
      normalizePrototypeScrollPosition(node?.scrollBehavior),
    ]),
    [
      ['1018:2518', gallery.id, 2118, 580, false, 'SCROLLS'],
      ['1018:2519', gallery.id, 2698, 580, false, 'SCROLLS'],
      ['1018:2520', gallery.id, 3278, 580, false, 'SCROLLS'],
      ['1018:2521', gallery.id, 3858, 580, false, 'SCROLLS'],
    ],
  );
});

test('Scroll-with-parent follows its owning offset without Fixed or Sticky substitution', () => {
  assert.deepEqual(
    prototypeScrollPositionTranslation({
      behavior: undefined,
      direction: 'HORIZONTAL',
      scrollOffset: { x: -580, y: 0 },
    }),
    { x: -580, y: 0 },
  );
  assert.deepEqual(
    prototypeScrollPositionTranslation({
      behavior: 'SCROLLS',
      direction: 'BOTH',
      scrollOffset: { x: -1160, y: -72 },
    }),
    { x: -1160, y: -72 },
  );

  const transformOwner = sourceBetween(
    'function prototypePlaybackPositionOwnerForContainer(path, containerIndex)',
    'function prototypePlaybackScrollTransformForNode(node, renderableNodeMap)',
  );
  const transform = sourceBetween(
    'function prototypePlaybackScrollTransformForNode(node, renderableNodeMap)',
    'function prototypePlaybackClipOwnerForRect(node, clipRect, renderableNodeMap)',
  );
  assert.match(transformOwner, /normalizedPrototypeScrollBehavior\(candidate\) !== 'SCROLLS'/);
  assert.match(transform, /: 'SCROLLS';/);
  assert.match(transform, /prototypeScrollPositionTranslation\(\{/);
});

test('Scroll-with-parent translates artwork while the overflow owner keeps the outer clip fixed', () => {
  const secondPreview = nodeById.get('1018:2519');
  const translatedX = secondPreview.x + prototypeScrollPositionTranslation({
    behavior: secondPreview.scrollBehavior,
    direction: 'HORIZONTAL',
    scrollOffset: { x: -580, y: 0 },
  }).x;
  assert.equal(translatedX, nodeById.get('1045:2234').x);

  const translatedNode = sourceBetween(
    'function translatePrototypePlaybackScrolledNode(node, transform, renderableNodeMap)',
    'function comparePrototypePlaybackFixedStack(left, right)',
  );
  assert.match(translatedNode, /prototypePlaybackClipOwnerForRect\(/);
  assert.match(
    translatedNode,
    /clipOwner\s*\?\s*prototypePlaybackScrollTransformForNode\(clipOwner, renderableNodeMap\)\s*:\s*transform/,
  );
  assert.match(translatedNode, /x: roundMetric\(\(Number\(node\.x\) \|\| 0\) \+ transform\.translateX\)/);
  assert.match(translatedNode, /prototypePlaybackScrollTranslated: true/);
});

test('interaction hit testing follows the translated Scroll-with-parent rectangle', () => {
  const source = {
    ...nodeById.get('1018:2519'),
    id: 'scroll-with-parent-hit-source',
    x: 2118,
    prototypeInteractions: [{
      id: 'click',
      event: { interactionType: 'ON_CLICK' },
      actions: [{ navigationType: 'NAVIGATE', destinationId: 'destination' }],
    }],
  };
  assert.equal(
    prototypeInteractionHitNode(
      [source],
      { worldX: 2128, worldY: 159 },
      'ON_CLICK',
    )?.id,
    source.id,
  );
  assert.equal(
    prototypeInteractionHitNode(
      [source],
      { worldX: 2708, worldY: 159 },
      'ON_CLICK',
    ),
    null,
  );

  const renderableHitOwner = sourceBetween(
    'function prototypePlaybackRenderableNodes()',
    'function prototypePlaybackNodeBelongsToCurrentFrame(node)',
  );
  const eventHitOwner = sourceBetween(
    'function prototypePlaybackEventSourceAtClientPoint(clientX, clientY, eventType, options = {})',
    'function prototypePlaybackMouseBoundarySourceAtClientPoint(clientX, clientY)',
  );
  assert.match(renderableHitOwner, /nodes: collectOverlayRenderableNodes\(page\)/);
  assert.match(eventHitOwner, /const renderable = prototypePlaybackRenderableNodes\(\)/);
  assert.match(eventHitOwner, /prototypeInteractionHitNode\(\s*renderable\.concat\(decodedInteractionNodes\)/);
});

test('Scroll-with-parent offsets survive reload and Restart retains the global clear contract', () => {
  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: '927:4072',
      prototypePlaybackFrameId: '927:4072',
      prototypePlaybackHistory: ['927:4072'],
      prototypePlaybackSwaps: new Map(),
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: new Map(),
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map([['1045:2234', { x: -580, y: 0 }]]),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(JSON.stringify(snapshot), {
    hasFrame: (id) => id === '927:4072',
    hasNode: (id) => ['927:4072', '1045:2234'].includes(id),
    hasVariable: () => false,
  });
  const restoredOffsets = new Map();
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: {},
    scrollOffsets: restoredOffsets,
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.deepEqual(restoredOffsets.get('1045:2234'), { x: -580, y: 0 });

  const resetOwner = sourceBetween(
    'function resetPrototypePlaybackScrollOffsets()',
    'function resetPrototypePlaybackFrameScrollOffsets(frame)',
  );
  const restartOwner = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );
  assert.match(resetOwner, /prototypePlaybackScrollOffsets\.clear\(\)/);
  assert.match(resetOwner, /prototypePlaybackSharedScrollOffsets\.clear\(\)/);
  assert.match(restartOwner, /resetPrototypePlaybackScrollOffsets\(\)/);
});
