import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  applyNativeNodeStableDefaults,
  NATIVE_NODE_DEFAULT_COLORS,
} from './native-node-default-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function poisonedNode() {
  return {
    visible: false,
    locked: true,
    opacity: 0.25,
    blendMode: 'MULTIPLY',
    mask: true,
    isMask: true,
    effects: [{ type: 'DROP_SHADOW' }],
    layoutMode: 'HORIZONTAL',
    stackMode: 'ROW',
    clipsContent: true,
    frameMaskDisabled: true,
    layoutSizingHorizontal: 'FILL',
    primaryAxisSizingMode: 'AUTO',
    layoutGrids: [{ pattern: 'GRID' }],
    exportSettings: [{ format: 'PNG' }],
    reactions: [{ action: 'NAVIGATE' }],
    cornerRadius: 6,
    cornerRadii: { topLeft: 6, topRight: 6, bottomRight: 6, bottomLeft: 6 },
    rectangleCornerRadii: [6, 6, 6, 6],
    fills: [{ type: 'SOLID', color: '#FF0000' }],
    strokes: [{ type: 'SOLID', color: '#00FF00' }],
    strokeWeight: 9,
  };
}

function assertSharedStableDefaults(node) {
  assert.equal(node.visible, true);
  assert.equal(node.locked, false);
  assert.equal(node.opacity, 1);
  assert.equal(node.blendMode, 'NORMAL');
  assert.equal(node.mask, false);
  assert.equal(node.isMask, false);
  assert.deepEqual(node.effects, []);
  assert.deepEqual(node.constraints, { horizontal: 'MIN', vertical: 'MIN' });
  assert.deepEqual(node.layoutGrids, []);
  assert.deepEqual(node.exportSettings, []);
  assert.deepEqual(node.reactions, []);
  assert.equal('layoutSizingHorizontal' in node, false);
  assert.equal('primaryAxisSizingMode' in node, false);
}

test('rectangle creation resets imported semantics and uses Figma defaults', () => {
  const node = applyNativeNodeStableDefaults(poisonedNode(), 'rectangle');
  assertSharedStableDefaults(node);
  assert.equal(node.type, 'RECTANGLE');
  assert.equal(node.shapeType, 'RECTANGLE');
  assert.equal(node.fills[0].color, NATIVE_NODE_DEFAULT_COLORS.shapeFill);
  assert.deepEqual(node.strokes, []);
  assert.equal(node.strokeWeight, 0);
  assert.equal(node.cornerRadius, 0);
  assert.deepEqual(Object.values(node.cornerRadii), [0, 0, 0, 0]);
  assert.equal(node.rectangleCornerRadii, undefined);
});

test('frame creation is white, square, clipped, and has no inherited auto layout', () => {
  const node = applyNativeNodeStableDefaults(poisonedNode(), 'frame');
  assertSharedStableDefaults(node);
  assert.equal(node.type, 'FRAME');
  assert.equal(node.kind, 'FRAME');
  assert.equal(node.shapeType, undefined);
  assert.equal(node.fills.length, 1);
  assert.equal(node.fills[0].color, NATIVE_NODE_DEFAULT_COLORS.frameFill);
  assert.equal(node.cornerRadius, 0);
  assert.equal(node.layoutMode, 'NONE');
  assert.equal(node.stackMode, null);
  assert.equal(node.clipsContent, true);
  assert.equal(node.frameMaskDisabled, false);
});

test('ellipse creation uses the shape fill without rectangle corner semantics', () => {
  const node = applyNativeNodeStableDefaults(poisonedNode(), 'ellipse');
  assertSharedStableDefaults(node);
  assert.equal(node.type, 'ELLIPSE');
  assert.equal(node.shapeType, 'ELLIPSE');
  assert.equal(node.fills[0].color, NATIVE_NODE_DEFAULT_COLORS.shapeFill);
  assert.equal(node.cornerRadius, undefined);
  assert.equal(node.cornerRadii, undefined);
  assert.equal(node.rectangleCornerRadii, undefined);
});

test('line creation uses a stable one-pixel Figma stroke and no fill', () => {
  const node = applyNativeNodeStableDefaults(poisonedNode(), 'line');
  assertSharedStableDefaults(node);
  assert.equal(node.type, 'LINE');
  assert.equal(node.shapeType, 'LINE');
  assert.deepEqual(node.fills, []);
  assert.equal(node.strokes[0].color, NATIVE_NODE_DEFAULT_COLORS.lineStroke);
  assert.equal(node.strokeWeight, 1);
  assert.equal(node.strokeAlign, 'CENTER');
  assert.equal(node.strokeCap, 'NONE');
  assert.equal(node.strokeJoin, 'MITER');
  assert.equal(node.cornerRadius, undefined);
});

test('line creation ignores surrounding paint and always starts with Figma black', () => {
  const node = applyNativeNodeStableDefaults(poisonedNode(), 'line');

  assert.equal(node.strokes[0].color, '#000000');
  assert.equal(node.strokeWeight, 1);
  assert.equal(node.strokeAlign, 'CENTER');
  assert.deepEqual(node.fills, []);
});

test('arrow creation uses Figma line-arrow defaults without imported paint or layout semantics', () => {
  const node = applyNativeNodeStableDefaults(poisonedNode(), 'arrow');

  assertSharedStableDefaults(node);
  assert.equal(node.type, 'LINE');
  assert.equal(node.kind, 'SHAPE');
  assert.equal(node.shapeType, 'ARROW');
  assert.equal(node.nativeToolKind, 'arrow');
  assert.deepEqual(node.fills, []);
  assert.equal(node.strokes[0].color, NATIVE_NODE_DEFAULT_COLORS.lineStroke);
  assert.equal(node.strokeWeight, 2);
  assert.equal(node.strokeAlign, 'INSIDE');
  assert.equal(node.strokeCap, 'NONE');
  assert.equal(node.strokeStartCap, 'NONE');
  assert.equal(node.strokeEndCap, 'ARROW_LINES');
  assert.equal(node.strokeJoin, 'MITER');
  assert.equal(node.cornerRadius, undefined);
});

test('native creation finalizes explicit defaults without scanning arbitrary imported nodes', () => {
  assert.match(
    viewerSource,
    /function applyImportedNodeSchemaTemplate\(node, kind, page = currentPage\(\)\)[\s\S]*?applyNativeNodeStableDefaults\(node, kind\)/,
  );
  assert.doesNotMatch(viewerSource, /lineStrokeColor:/);
  assert.doesNotMatch(viewerSource, /function importedNodeTemplateForNativeKind\(/);
  assert.doesNotMatch(viewerSource, /function copyDefinedTemplateFields\(/);
});
