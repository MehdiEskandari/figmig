import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  materializeDecodedTextGlyphPaths,
  materializeDecodedTextPaths,
  materializeFlattenedPaths,
} from './flatten-path-geometry.js';

const require = createRequire(import.meta.url);
const paper = require('paper');
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const iosNodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));

function rectangle(x, y, width, height, options = {}) {
  return {
    matrix: options.matrix || [1, 0, 0, 1, 0, 0],
    opacity: options.opacity ?? 1,
    paints: options.paints || [],
    vectorPaths: [{
      svgPath: `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height} L ${x} ${y + height} Z`,
      windingRule: options.windingRule || 'NONZERO',
      ...(options.paint ? { paint: options.paint } : {}),
    }],
  };
}

test('materializes ordered Frame descendants into one normalized editable path stack', () => {
  const background = { type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 1 };
  const icon = { type: 'SOLID', color: 'rgba(0, 0, 0, 1)', opacity: 1 };
  const geometry = materializeFlattenedPaths(paper, {
    layers: [
      rectangle(0, 0, 100, 40, { paints: [background], matrix: [1, 0, 0, 1, 20, 10] }),
      rectangle(0, 0, 10, 10, { paints: [icon], matrix: [1, 0, 0, 1, 30, 20] }),
    ],
    precision: 6,
  });

  assert.deepEqual([geometry.x, geometry.y, geometry.width, geometry.height], [20, 10, 100, 40]);
  assert.equal(geometry.vectorPaths.length, 2);
  assert.equal(geometry.contourCount, 2);
  assert.deepEqual(geometry.vectorPaths.map((path) => path.paint?.color), [background.color, icon.color]);
  assert.match(geometry.vectorPaths[0].svgPath, /^M 0 0 L 100 0 L 100 40 L 0 40(?: L 0 0)? Z$/);
  assert.match(geometry.vectorPaths[1].svgPath, /^M 10 10 L 20 10 L 20 20 L 10 20(?: L 10 10)? Z$/);
});

test('preserves full affine transforms, winding rules, path paint overrides, and ancestor opacity', () => {
  const fallback = { type: 'SOLID', color: 'rgba(255, 0, 0, 1)', opacity: 0.8 };
  const override = { type: 'SOLID', color: 'rgba(0, 0, 255, 1)', opacity: 0.5 };
  const geometry = materializeFlattenedPaths(paper, {
    layers: [rectangle(0, 0, 20, 10, {
      matrix: [1, 0.25, 0.5, 1, -4.125, 8.75],
      opacity: 0.5,
      paints: [fallback],
      paint: override,
      windingRule: 'ODD',
    })],
    precision: 6,
  });

  assert.ok(geometry);
  assert.equal(geometry.vectorPaths.length, 1);
  assert.equal(geometry.vectorPaths[0].windingRule, 'ODD');
  assert.equal(geometry.vectorPaths[0].paint.color, override.color);
  assert.equal(geometry.vectorPaths[0].paint.opacity, 0.25);
  assert.match(geometry.vectorPaths[0].svgPath, /L 20 5/);
  assert.ok(geometry.width > 20);
  assert.ok(geometry.height > 10);
});

test('materializes the real Header + Icon Frame background and nested icon without clipping either path', () => {
  const root = iosNodeById.get('1006:6924');
  const header = iosNodeById.get('1006:6925');
  const icon = iosNodeById.get('1015:6566');
  const geometry = materializeFlattenedPaths(paper, {
    layers: [
      {
        vectorPaths: header.vectorPaths,
        paints: header.fills,
        matrix: [1, 0, 0, 1, header.x - root.x, header.y - root.y],
      },
      {
        vectorPaths: icon.vectorPaths,
        paints: icon.fills,
        matrix: [1, 0, 0, 1, icon.x - root.x, icon.y - root.y],
      },
    ],
    precision: 6,
  });

  assert.deepEqual([geometry.x, geometry.y, geometry.width, geometry.height], [0, 0, 2776, 148]);
  assert.equal(geometry.vectorPaths.length, 2);
  assert.deepEqual(
    geometry.vectorPaths.map((path) => path.paint?.color),
    ['rgba(251, 251, 253, 1)', 'rgba(0, 0, 0, 1)'],
  );
  assert.match(geometry.vectorPaths[1].svgPath, /^M 60\.36 68\.12/);
});

test('materializes the real SF Mono decoded glyph outlines without requiring a font file', () => {
  const text = iosNodeById.get('5:23');
  const glyphs = text.textGlyphs.map((glyph) => ({
    ...glyph,
    path: iosManifest.glyphPaths[String(glyph.pathId)],
  }));
  const paint = text.fills[0];
  const geometry = materializeDecodedTextPaths(paper, {
    glyphs,
    paint,
    originX: text.x,
    originY: text.y,
    precision: 6,
  });

  assert.ok(geometry);
  assert.equal(geometry.vectorPaths.length, 30, 'spaces remain advances, not fake contours');
  assert.equal(geometry.vectorPaths[0].paint.color, paint.color);
  assert.ok(geometry.x >= text.x && geometry.x < text.x + 2);
  assert.ok(geometry.y > text.y && geometry.y < text.y + text.height);
  assert.ok(geometry.width > 290 && geometry.width < 300);
  assert.ok(geometry.height > 10 && geometry.height < 16);
  assert.match(geometry.vectorPaths[0].svgPath, /^M /);
});

test('materializes one editable SF Mono geometry per visible decoded glyph', () => {
  const text = iosNodeById.get('5:23');
  const glyphs = text.textGlyphs.map((glyph) => ({
    ...glyph,
    path: iosManifest.glyphPaths[String(glyph.pathId)],
  }));
  const geometries = materializeDecodedTextGlyphPaths(paper, {
    glyphs,
    sourceText: text.text,
    paint: text.fills[0],
    originX: text.x,
    originY: text.y,
    precision: 6,
  });

  assert.equal(geometries.length, 30, 'spaces remain advances, not empty Vector children');
  assert.equal(geometries[0].character, 'H');
  assert.equal(geometries[0].sourceIndex, 0);
  assert.equal(geometries[0].kind, 'glyph');
  assert.equal(geometries[0].vectorPaths.length, 1);
  assert.equal(geometries[0].vectorPaths[0].paint.color, text.fills[0].color);
  assert.ok(geometries.every((geometry) => geometry.width > 0 && geometry.height > 0));
  assert.ok(geometries.at(-1).x > geometries[0].x);
});

test('returns null instead of creating an empty or paint-only Vector node', () => {
  assert.equal(materializeFlattenedPaths(paper, { layers: [] }), null);
  assert.equal(materializeFlattenedPaths(paper, {
    layers: [{ paints: [{ type: 'SOLID', color: '#fff' }], vectorPaths: [] }],
  }), null);
});
