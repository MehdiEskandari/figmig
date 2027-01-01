import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { documentRecordsEquivalent } from '../core/document-records.js';
import * as utils from '../core/utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function harness(paint, overrides = {}) {
  const page = { id: 'page', backgroundColor: '#FFFFFF' };
  const state = { activeToolbarMode: 'draw', activeDrawTool: 'pen', drawColor: '#123456',
    drawToolPaints: { pen: paint, brush: null, pencil: null }, ...overrides };
  const calls = [];
  const env = { state, utils, documentRecordsEquivalent, currentPage: () => page,
    renderQuickToolbar: () => calls.push('toolbar'), renderDesignFlyouts: () => calls.push('flyout'),
    renderCanvas: () => calls.push('canvas') };
  for (const name of ['clonePaint', 'rgbaParts', 'figmaColorChannelByte', 'rgbaToHex', 'rgbaFromParts',
    'rgbaFromPreciseParts', 'paintDisplayColor', 'gradientStopsForPaint', 'defaultGradientCompanionColor',
    'defaultPaintForType', 'normalizedDrawToolName', 'ensureDrawToolPaintStore', 'normalizeDrawPaintForTool',
    'mirrorActiveDrawPaint', 'syncActiveDrawToolPaintMirror', 'activeDrawPaint', 'activeDrawColor',
    'activeDrawOpacity', 'updateDrawPaint']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  }
  Object.assign(env, createLocalObjectRecordUtils({ state, currentPage: () => page,
    currentPageBackgroundColor: value => value.backgroundColor, rgbaParts: env.rgbaParts }));
  return { state, env, calls, read: () => env.activeDrawPaint(page) };
}

test('repeated paint/color/opacity reads and mirror sync retain the canonical tool record', () => {
  const h = harness({ type: 'SOLID', color: '#123456' });
  const normalized = h.read(), backing = h.state.drawToolPaints.pen;
  assert.deepEqual(backing, normalized);
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(h.read(), normalized);
    h.env.activeDrawColor();h.env.activeDrawOpacity();h.env.syncActiveDrawToolPaintMirror();
    assert.equal(h.state.drawToolPaints.pen, backing);
  }
  assert.deepEqual(h.calls, [], 'Presentation reads cannot publish or redraw');
});

for (const type of ['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']) {
  test(`${type} read retains backing identity and returns an isolated mutable draft`, () => {
    const h = harness({ type, opacity: .6, gradientStops: [
      { position: 0, color: 'rgba(10,20,30,0.5)' }, { position: 1, color: '#AABBCC' },
    ], gradientHandlePositions: [{ x: .2, y: .3 }, { x: .8, y: .6 }, { x: .1, y: .8 }] });
    h.read();const backing = h.state.drawToolPaints.pen, saved = structuredClone(backing);
    const draft = h.read();
    assert.equal(h.state.drawToolPaints.pen, backing);
    assert.notEqual(draft, backing);
    draft.gradientStops[0].color = '#FFFFFF';draft.gradientHandlePositions[0].x = 999;
    assert.deepEqual(backing, saved, 'A caller editing its returned paint must not change the source');
    assert.equal(h.read().gradientStops[0].color, saved.gradientStops[0].color);
    assert.equal(h.state.drawToolPaints.pen, backing);
  });
}

test('first normalization replaces an invalid stored record once and retains native normalized values', () => {
  const input = { type: 'SOLID', color: 'not-a-color', opacity: .2, ignoredNativeField: true };
  const h = harness(input);
  const expected = h.env.normalizeDrawPaintForTool(input);
  assert.deepEqual(h.read(), expected);
  const normalized = h.state.drawToolPaints.pen;
  assert.notEqual(normalized, input);
  h.read();assert.equal(h.state.drawToolPaints.pen, normalized);
  assert.deepEqual(input, { type: 'SOLID', color: 'not-a-color', opacity: .2, ignoredNativeField: true });
});

test('tool switching restores each distinct stored paint without replacing an unchanged owner', () => {
  const h = harness({ type: 'SOLID', color: '#123456' });
  h.read();const pen = h.state.drawToolPaints.pen;
  h.state.activeDrawTool = 'brush';h.read();const brush = h.state.drawToolPaints.brush;
  assert.notEqual(pen, brush);
  h.state.activeDrawTool = 'pen';h.env.syncActiveDrawToolPaintMirror();
  assert.equal(h.state.drawToolPaints.pen, pen);
  assert.equal(h.state.drawToolPaints.brush, brush);
  assert.equal(h.state.drawColor, '#123456');
});

test('an actual write still replaces the canonical tool record and retains native publication', () => {
  const h = harness({ type: 'SOLID', color: '#123456' });
  h.read();const prior = h.state.drawToolPaints.pen;
  h.env.updateDrawPaint(paint => ({ ...paint, color: '#ABCDEF' }));
  const next = h.state.drawToolPaints.pen;
  assert.notEqual(next, prior);
  assert.equal(next.color, '#ABCDEF');assert.equal(prior.color, '#123456');
  assert.deepEqual(h.calls, ['toolbar', 'flyout', 'canvas']);
  h.read();assert.equal(h.state.drawToolPaints.pen, next);
});
