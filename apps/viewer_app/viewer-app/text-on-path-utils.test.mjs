import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ellipseTextPathData,
  isTextOnPathNode,
  textOnPathData,
  textPathAnchorOffset,
  textPathBaselineOffset,
  textOnPathSourceEligible,
  textOnPathSourceSnapshot,
} from './text-on-path-utils.js';

test('text-on-path eligibility accepts editable vector geometry only', () => {
  assert.equal(textOnPathSourceEligible({ type: 'ELLIPSE' }), true);
  assert.equal(textOnPathSourceEligible({ type: 'VECTOR' }), true);
  assert.equal(textOnPathSourceEligible({ type: 'FRAME' }), false);
  assert.equal(textOnPathSourceEligible({ type: 'ELLIPSE', locked: true }), false);
  assert.equal(textOnPathSourceEligible({ type: 'TEXT', textOnPath: true }), false);
});

test('ellipse path starts at the probed point and closes with two clockwise arcs', () => {
  const source = { type: 'ELLIPSE', x: 100, y: 200, width: 80, height: 40 };
  const snapshot = textOnPathSourceSnapshot(source, { x: 140, y: 200 });
  const node = { ...source, type: 'TEXT', textOnPath: true, ...snapshot };
  const path = textOnPathData(node);
  assert.match(path, /^M 40 0 A 40 20 0 1 1 40 40 A 40 20 0 1 1 40 0$/);
  assert.equal(isTextOnPathNode(node), true);
});

test('stored vector path is preserved for non-ellipse sources', () => {
  const source = {
    type: 'VECTOR',
    vectorPaths: [{ svgPath: 'M 0 10 C 20 0 40 20 60 10', windingRule: 'NONZERO' }],
  };
  const snapshot = textOnPathSourceSnapshot(source);
  assert.equal(textOnPathData({ type: 'TEXT', textOnPath: true, ...snapshot }), 'M 0 10 C 20 0 40 20 60 10');
});

test('ellipse path helper keeps exact requested box geometry', () => {
  assert.equal(
    ellipseTextPathData(100, 60, 0),
    'M 100 30 A 50 30 0 1 1 0 30 A 50 30 0 1 1 100 30',
  );
});

test('flipped ellipse path keeps the start point and reverses both arc sweeps', () => {
  assert.equal(
    textOnPathData({
      type: 'TEXT',
      textOnPath: true,
      textPathSourceType: 'ELLIPSE',
      textPathFlipped: true,
      width: 100,
      height: 60,
      textPathStartAngle: 0,
    }),
    'M 100 30 A 50 30 0 1 0 0 30 A 50 30 0 1 0 100 30',
  );
});

test('path vertical alignment maps to stable em offsets without changing geometry', () => {
  assert.equal(textPathBaselineOffset({ textAlignVertical: 'TOP' }), '0em');
  assert.equal(textPathBaselineOffset({ textAlignVertical: 'CENTER' }), '0.425em');
  assert.equal(textPathBaselineOffset({ textAlignVertical: 'BOTTOM' }), '0.85em');
});

test('path alignment shares one anchor across SVG, editor and drag handles until manually positioned', () => {
  for (const [align, percent, px] of [['LEFT', '0%', 0], ['CENTER', '50%', 120], ['RIGHT', '100%', 240]]) {
    const node = { textAlignHorizontal: align, textPathStartOffset: 0 };
    assert.equal(textPathAnchorOffset(node), percent);
    assert.equal(textPathAnchorOffset(node, 240), px);
    assert.equal(textPathAnchorOffset({ ...node, textPathStartOffset: 13.25 }, 240), 13.25);
    assert.equal(textPathAnchorOffset({ ...node, textPathStartManual: true }, 240), 0);
  }
});
