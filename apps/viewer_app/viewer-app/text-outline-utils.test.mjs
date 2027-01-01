import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildTextGlyphOutlineGeometries,
  buildTextOutlineGeometry,
  clearTextOutlineFontCache,
  fontFaceUrlFromSource,
  loadOpenTypeFont,
  selectFontFaceDescriptor,
  textOutlineAdvanceWidth,
} from './text-outline-utils.js';

test('font-face outline selection keeps exact family and nearest style/weight', () => {
  const descriptors = [
    { family: 'Inter', weight: '400', style: 'normal', src: 'url("/inter-400.ttf")' },
    { family: 'Inter', weight: '500', style: 'normal', src: 'url("/inter-500.ttf") format("truetype")' },
    { family: 'Inter', weight: '500', style: 'italic', src: 'url("/inter-500-italic.ttf")' },
  ];
  const selected = selectFontFaceDescriptor(descriptors, {
    family: 'Inter',
    weight: 500,
    style: 'normal',
  });

  assert.equal(selected, descriptors[1]);
  assert.equal(fontFaceUrlFromSource(selected.src), '/inter-500.ttf');
  assert.equal(selectFontFaceDescriptor(descriptors, { family: 'Missing', weight: 500 }), null);
});

test('OpenType fonts load lazily and share one request per source URL', async () => {
  clearTextOutlineFontCache();
  let moduleLoads = 0;
  let fetches = 0;
  let parses = 0;
  const parsedFont = { familyName: 'Inter' };
  const options = {
    moduleLoader: async () => {
      moduleLoads += 1;
      return { default: { parse: () => { parses += 1; return parsedFont; } } };
    },
    fetchImpl: async () => {
      fetches += 1;
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    },
  };

  const [first, second] = await Promise.all([
    loadOpenTypeFont('/inter-500.ttf', options),
    loadOpenTypeFont('/inter-500.ttf', options),
  ]);
  assert.equal(first, parsedFont);
  assert.equal(second, parsedFont);
  assert.equal(moduleLoads, 1);
  assert.equal(fetches, 1);
  assert.equal(parses, 1);
});

test('lazy outline code uses its release URL while document font URLs stay unchanged', async (t) => {
  clearTextOutlineFontCache();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'FigmigAssets');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'FigmigAssets', original);
    else delete globalThis.FigmigAssets;
    clearTextOutlineFontCache();
  });
  const moduleRequests = [];
  globalThis.FigmigAssets = { resolve(url) {
    moduleRequests.push(url);
    return 'data:text/javascript,export default {parse(bytes){return {byteLength:bytes.byteLength}}}';
  } };
  const fontRequests = [];
  const parsed = await loadOpenTypeFont('/jobs/private/font.ttf', { fetchImpl: async (url) => {
    fontRequests.push(url);
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
  } });
  assert.deepEqual(parsed, { byteLength: 8 });
  assert.deepEqual(moduleRequests, ['/vendor/opentype.js/dist/opentype.module.js']);
  assert.deepEqual(fontRequests, ['/jobs/private/font.ttf']);
});

function fakeFont() {
  return {
    getAdvanceWidth(text, size) {
      return String(text).length * size * 0.5;
    },
    getPath(text, x, baselineY, size) {
      const width = String(text).length * size * 0.5;
      const commands = [
        { type: 'M', x: x + 1, y: baselineY - size * 0.75 },
        { type: 'L', x: x + width, y: baselineY - size * 0.75 },
        { type: 'L', x: x + width, y: baselineY },
        { type: 'Z' },
      ];
      return {
        commands,
        getBoundingBox: () => ({
          x1: x + 1,
          y1: baselineY - size * 0.75,
          x2: x + width,
          y2: baselineY,
        }),
        toPathData: () => commands
          .map((command) => command.type === 'Z' ? 'Z' : `${command.type}${command.x},${command.y}`)
          .join(' '),
      };
    },
  };
}

test('text outlines union world ink bounds and rebase every path to local coordinates', () => {
  const font = fakeFont();
  const pink = { type: 'SOLID', color: 'rgba(255,0,128,1)' };
  const white = { type: 'SOLID', color: 'rgba(255,255,255,1)' };
  const geometry = buildTextOutlineGeometry([
    { font, text: 'One', x: 100, baselineY: 40, fontSize: 20, paint: pink },
    { font, text: 'Two', x: 180, baselineY: 40, fontSize: 20, paint: white },
  ]);

  assert.deepEqual(
    { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height },
    { x: 101, y: 25, width: 109, height: 15 },
  );
  assert.equal(geometry.vectorPaths.length, 2);
  assert.match(geometry.vectorPaths[0].svgPath, /^M0,0 /);
  assert.match(geometry.vectorPaths[1].svgPath, /^M80,0 /);
  assert.equal(geometry.vectorPaths[0].paint, pink);
  assert.equal(geometry.vectorPaths[1].paint, white);
  assert.equal(textOutlineAdvanceWidth(font, 'One', 20), 30);
});

test('text glyph outlines emit one locally rebased vector geometry per painted character', () => {
  const font = fakeFont();
  const pink = { type: 'SOLID', color: 'rgba(255,0,128,1)' };
  const geometries = buildTextGlyphOutlineGeometries([
    { font, text: 'A B', x: 100, baselineY: 40, fontSize: 20, paint: pink },
  ]);

  assert.equal(geometries.length, 2);
  assert.deepEqual(geometries.map((geometry) => geometry.character), ['A', 'B']);
  assert.deepEqual(
    geometries.map(({ x, y, width, height }) => ({ x, y, width, height })),
    [
      { x: 101, y: 25, width: 9, height: 15 },
      { x: 121, y: 25, width: 9, height: 15 },
    ],
  );
  assert.ok(geometries.every((geometry) => /^M0,0 /.test(geometry.vectorPaths[0].svgPath)));
  assert.ok(geometries.every((geometry) => geometry.vectorPaths[0].paint === pink));
});
