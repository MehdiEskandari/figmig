import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyMotionClipboardPayload,
  applyNodePropertyClipboardPayload,
  buildMotionClipboardPayload,
  buildNodePropertyClipboardPayload,
} from './copy-paste-as-utils.js';

test('property clipboard copies appearance without identity or geometry', () => {
  const payload = buildNodePropertyClipboardPayload({
    id: 'source',
    name: 'Source',
    type: 'RECTANGLE',
    x: 12,
    y: 18,
    width: 200,
    height: 80,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }],
    strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }],
    strokeWeight: 2,
    opacity: 0.6,
    effects: [{ type: 'DROP_SHADOW', radius: 12 }],
    cornerRadius: 16,
  });

  assert.equal(payload.type, 'figma-viewer/properties');
  assert.equal(payload.properties.opacity, 0.6);
  assert.equal(payload.properties.cornerRadius, 16);
  assert.equal('id' in payload.properties, false);
  assert.equal('name' in payload.properties, false);
  assert.equal('x' in payload.properties, false);
  assert.equal('width' in payload.properties, false);
});

test('property paste preserves target identity, placement, and incompatible text fields', () => {
  const payload = buildNodePropertyClipboardPayload({
    id: 'source',
    type: 'TEXT',
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1 } }],
    fontFamily: 'Inter',
    fontSize: 24,
  });
  const target = {
    id: 'target',
    name: 'Target',
    type: 'RECTANGLE',
    x: 90,
    y: 120,
    width: 40,
    height: 30,
    fontFamily: 'Should remain',
  };
  const result = applyNodePropertyClipboardPayload(target, payload);

  assert.equal(result.id, 'target');
  assert.equal(result.name, 'Target');
  assert.equal(result.x, 90);
  assert.equal(result.width, 40);
  assert.equal(result.fontFamily, 'Should remain');
  assert.deepEqual(result.fills, payload.properties.fills);
});

test('property clipboard transfers typography between text layers', () => {
  const payload = buildNodePropertyClipboardPayload({
    type: 'TEXT',
    fontFamily: 'IBM Plex Sans',
    fontWeight: 600,
    fontSize: 18,
    lineHeightPx: 24,
    letterSpacing: 0.5,
  });
  const result = applyNodePropertyClipboardPayload({ type: 'TEXT', fontFamily: 'Inter' }, payload);
  assert.equal(result.fontFamily, 'IBM Plex Sans');
  assert.equal(result.fontWeight, 600);
  assert.equal(result.fontSize, 18);
  assert.equal(result.lineHeightPx, 24);
});

test('motion clipboard clones tracks and retargets them without aliasing', () => {
  const sourceState = {
    motionDurationMs: 2400,
    motionKeyframes: {
      source: { opacity: [{ time: 0, value: 0 }, { time: 600, value: 1 }] },
    },
    motionValuesByNode: { source: { opacity: 1 } },
  };
  const payload = buildMotionClipboardPayload(sourceState, 'source');
  const targetState = {
    motionCurrentTimeMs: 3000,
    motionKeyframes: {},
    motionValuesByNode: {},
  };

  assert.equal(applyMotionClipboardPayload(targetState, 'target', payload), true);
  assert.deepEqual(targetState.motionKeyframes.target, sourceState.motionKeyframes.source);
  assert.deepEqual(targetState.motionValuesByNode.target, { opacity: 1 });
  assert.equal(targetState.motionDurationMs, 2400);
  assert.equal(targetState.motionCurrentTimeMs, 2400);
  targetState.motionKeyframes.target.opacity[0].value = 0.5;
  assert.equal(sourceState.motionKeyframes.source.opacity[0].value, 0);
});

test('motion clipboard rejects layers without authored tracks', () => {
  assert.equal(buildMotionClipboardPayload({ motionKeyframes: {} }, 'source'), null);
});
