import assert from 'node:assert/strict';
import test from 'node:test';

import {
  adaptCommittedLocalObjectToDocumentSceneNode,
  adaptCommittedLocalObjectsToDocumentSceneNodes,
  COMMITTED_LOCAL_DOCUMENT_SCENE_KINDS,
} from './local-document-scene-adapter.js';

const fill = { type: 'SOLID', color: '#D9D9D9', opacity: 0.8, visible: true, blendMode: 'MULTIPLY' };
const stroke = { type: 'SOLID', color: '#112233', opacity: 0.5, visible: true, blendMode: 'NORMAL' };

test('supports the committed frame, rectangle, ellipse, line, and text basics', () => {
  assert.deepEqual(COMMITTED_LOCAL_DOCUMENT_SCENE_KINDS, [
    'frame', 'rectangle', 'ellipse', 'line', 'text',
  ]);
  for (const [kind, expectedType, expectedClass] of [
    ['frame', 'FRAME', 'paintedBox'],
    ['rectangle', 'RECTANGLE', 'paintedBox'],
    ['ellipse', 'ELLIPSE', 'paintedBox'],
    ['text', 'TEXT', 'text'],
  ]) {
    const sceneNode = adaptCommittedLocalObjectToDocumentSceneNode({
      id: `${kind}-1`, pageId: 'page', kind, x: 10, y: 20, width: 80, height: 40,
    });
    assert.equal(sceneNode.sourceNode.type, expectedType);
    assert.equal(sceneNode.renderClass, expectedClass);
  }
  const lineNode = adaptCommittedLocalObjectToDocumentSceneNode({
    id: 'line-1', pageId: 'page', kind: 'line', x1: 10, y1: 20, x2: 40, y2: 60,
    strokes: [stroke], strokeWeight: 2,
  });
  assert.equal(lineNode.sourceNode.type, 'LINE');
  assert.equal(lineNode.sourceNode.width, 50);
  assert.equal(lineNode.sourceNode.height, 0);
  assert.equal(lineNode.sourceNode.rotation, -53.130102);
  assert.deepEqual(
    [lineNode.sourceNode.localLineStartX, lineNode.sourceNode.localLineStartY, lineNode.sourceNode.localLineEndX, lineNode.sourceNode.localLineEndY],
    [0, 0, 50, 0],
  );
});

test('emits owner-qualified stable identities and parent ownership without id collisions', () => {
  const sceneNode = adaptCommittedLocalObjectToDocumentSceneNode({
    id: 'same', pageId: 'page', parentId: 'same', parentOwner: 'document', parentPosition: 'idx:00000003',
    kind: 'rectangle', x: 1, y: 2, width: 3, height: 4,
  });
  assert.equal(sceneNode.id, 'renderable:local:same');
  assert.equal(sceneNode.sceneKey, 'local:same');
  assert.equal(sceneNode.sourceOwner, 'local');
  assert.equal(sceneNode.sourceLocalObjectId, 'same');
  assert.equal(sceneNode.sourceId, 'local:same');
  assert.equal(sceneNode.interactionSourceId, 'local:same');
  assert.equal(sceneNode.parentId, 'same');
  assert.equal(sceneNode.parentOwner, 'document');
  assert.equal(sceneNode.parentSceneKey, 'document:same');
  assert.equal(sceneNode.parentPosition, 'idx:00000003');
  assert.equal(sceneNode.sourceNode.id, 'local:same');
  assert.equal(sceneNode.sourceNode.sceneKey, 'local:same');
  assert.equal(sceneNode.sourceNode.sourceOwner, 'local');
  assert.equal(sceneNode.sourceNode.sourceLocalObjectId, 'same');
  assert.equal(sceneNode.sourceNode.parentId, 'same');
  assert.equal(sceneNode.sourceNode.parentOwner, 'document');
  assert.equal(sceneNode.sourceNode.parentSceneKey, 'document:same');
  assert.equal(sceneNode.sourceNode.parentPosition, 'idx:00000003');
});

test('preserves geometry, paints, radius, appearance, visibility, locking, and clipping', () => {
  const local = {
    id: 'rect', pageId: 'page', parentId: 'frame', parentOwner: 'local', parentPosition: 7,
    kind: 'rectangle', label: 'Rounded card', x: 12.5, y: -9, width: 120.25, height: 42.75,
    rotation: 15, fills: [fill], strokes: [stroke], strokeWeight: 3, strokeAlign: 'outside',
    strokeCap: 'ROUND', strokeJoin: 'BEVEL', cornerRadius: 8,
    cornerRadii: { topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: 4 },
    opacity: 0.35, blendMode: 'SCREEN', visible: false, locked: true, clipsContent: true,
    effects: [{ type: 'DROP_SHADOW', radius: 4 }],
  };
  const sceneNode = adaptCommittedLocalObjectToDocumentSceneNode(local, { sortOrder: 19 });
  const node = sceneNode.sourceNode;
  assert.deepEqual(sceneNode.worldBounds, { x: 12.5, y: -9, width: 120.25, height: 42.75 });
  assert.deepEqual(sceneNode.visibleWorldBounds, sceneNode.worldBounds);
  assert.equal(sceneNode.sortOrder, 19);
  assert.deepEqual([node.x, node.y, node.width, node.height, node.rotation], [12.5, -9, 120.25, 42.75, 15]);
  assert.deepEqual([node.localWidth, node.localHeight, node.vectorViewWidth, node.vectorViewHeight], [120.25, 42.75, 120.25, 42.75]);
  assert.deepEqual(node.fills, [fill]);
  assert.deepEqual(node.strokes, [stroke]);
  assert.notEqual(node.fills, local.fills);
  assert.notEqual(node.fills[0], local.fills[0]);
  assert.equal(node.strokeWeight, 3);
  assert.equal(node.strokeAlign, 'OUTSIDE');
  assert.equal(node.strokeCap, 'ROUND');
  assert.equal(node.strokeJoin, 'BEVEL');
  assert.equal(node.cornerRadius, 8);
  assert.deepEqual(node.cornerRadii, { topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: 4 });
  assert.deepEqual(node.rectangleCornerRadii, [1, 2, 3, 4]);
  assert.equal(node.opacity, 0.35);
  assert.equal(node.blendMode, 'SCREEN');
  assert.equal(node.visible, false);
  assert.equal(node.locked, true);
  assert.equal(node.clipsContent, true);
  assert.deepEqual(node.effects, [{ type: 'DROP_SHADOW', radius: 4 }]);
});

test('uses injected text bounds and carries the document text contract', () => {
  const sceneNode = adaptCommittedLocalObjectToDocumentSceneNode({
    id: 'text', pageId: 'page', kind: 'text', x: 4, y: 8, text: 'Hello', fills: [fill],
    fontFamily: 'Roboto', fontStyle: 'Bold Italic', fontWeight: 700, fontSize: 24,
    lineHeight: 120, lineHeightPx: 28.8, lineHeightUnit: 'PERCENT', lineHeightPercent: 120,
    letterSpacing: 1.5, letterSpacingUnit: 'PIXELS', textAlignHorizontal: 'CENTER',
    textAlignVertical: 'CENTER', textAutoResize: 'HEIGHT', textCase: 'UPPER', textDecoration: 'UNDERLINE',
  }, {
    resolveWorldBounds: () => ({ x: 4, y: 8, width: 73, height: 29 }),
  });
  const node = sceneNode.sourceNode;
  assert.deepEqual(sceneNode.worldBounds, { x: 4, y: 8, width: 73, height: 29 });
  assert.deepEqual([node.x, node.y, node.width, node.height], [4, 8, 73, 29]);
  assert.equal(node.text, 'Hello');
  assert.equal(node.characters, 'Hello');
  assert.equal(node.fontFamily, 'Roboto');
  assert.equal(node.fontStyle, 'Bold Italic');
  assert.equal(node.fontWeight, 700);
  assert.equal(node.fontSize, 24);
  assert.equal(node.lineHeightPx, 28.8);
  assert.equal(node.lineHeightUnit, 'PERCENT');
  assert.equal(node.lineHeightPercent, 120);
  assert.equal(node.letterSpacing, 1.5);
  assert.equal(node.textAlignHorizontal, 'CENTER');
  assert.equal(node.textAlignVertical, 'CENTER');
  assert.equal(node.textAutoResize, 'HEIGHT');
  assert.equal(node.textCase, 'UPPER');
  assert.equal(node.textDecoration, 'UNDERLINE');
});

test('batch adaptation filters unsupported records and follows the shared hierarchy sort owner', () => {
  const nodes = adaptCommittedLocalObjectsToDocumentSceneNodes([
    { id: 'rect', pageId: 'page', kind: 'rectangle', x: 0, y: 0, width: 10, height: 10 },
    { id: 'star', pageId: 'page', kind: 'star', x: 0, y: 0, width: 10, height: 10 },
    { id: 'frame', pageId: 'page', kind: 'frame', x: 0, y: 0, width: 20, height: 20 },
    { id: 'other-page', pageId: 'other', kind: 'ellipse', x: 0, y: 0, width: 10, height: 10 },
  ], {
    pageId: 'page',
    sortOrderBySceneKey: new Map([
      ['local:rect', 4],
      ['local:frame', 1],
    ]),
  });
  assert.deepEqual(nodes.map((node) => node.sceneKey), ['local:frame', 'local:rect']);
  assert.deepEqual(nodes.map((node) => node.sortOrder), [1, 4]);
});

test('does not adapt degenerate lines and does not mutate source records', () => {
  const source = {
    id: 'line', pageId: 'page', kind: 'line', x1: 10, y1: 10, x2: 10, y2: 10,
    strokes: [stroke],
  };
  const before = structuredClone(source);
  assert.equal(adaptCommittedLocalObjectToDocumentSceneNode(source), null);
  assert.deepEqual(source, before);
});
