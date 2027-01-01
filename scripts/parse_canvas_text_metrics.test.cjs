const assert = require('node:assert/strict');
const test = require('node:test');

const {
  collectDerivedTextGlyphPaths,
  normalizedTextLineHeight,
  summarizeDerivedTextDecorationRects,
  summarizeDerivedTextGlyphs,
  summarizeDerivedTextLineSegments,
  summarizeDerivedTextStyleSegments,
  summarizeInstanceDerived,
  summarizeOptionalSizeAxis,
  summarizeVariableDataValue,
  uniformDerivedTextFontMeta,
} = require('../parse_canvas.cjs');

function encodedGlyphPath(points = []) {
  const bytes = [0];
  for (const [index, point] of points.entries()) {
    const pair = Buffer.alloc(8);
    pair.writeFloatLE(point[0], 0);
    pair.writeFloatLE(point[1], 4);
    bytes.push(index === 0 ? 1 : 2, ...pair);
  }
  bytes.push(0);
  return { bytes };
}

function textSource(overrides = {}) {
  return {
    fontSize: 67,
    lineHeight: { value: 100, units: 'PERCENT' },
    textAutoResize: 'WIDTH_AND_HEIGHT',
    size: { x: 200, y: 81 },
    derivedTextData: {
      layoutSize: { x: 200, y: 81 },
      baselines: [{ lineHeight: 81.085, lineAscent: 64, width: 199.82, position: { x: 0, y: 64.86 } }],
    },
    ...overrides,
  };
}

test('intrinsic 100% single-line metrics preserve Figma Auto line height', () => {
  assert.deepEqual(normalizedTextLineHeight(textSource()), { value: 81, unit: 'AUTO' });
});

test('explicit 100% line height remains percent when layout matches the raw metric', () => {
  assert.deepEqual(normalizedTextLineHeight(textSource({
    size: { x: 200, y: 67 },
    derivedTextData: {
      layoutSize: { x: 200, y: 67 },
      baselines: [{ lineHeight: 67, lineAscent: 53, width: 190, position: { x: 0, y: 53 } }],
    },
  })), { value: 100, unit: 'PERCENT' });
});

test('explicit pixel line height remains pixel-owned', () => {
  assert.deepEqual(normalizedTextLineHeight(textSource({
    lineHeight: { value: 81, units: 'PIXELS' },
  })), { value: 81, unit: 'PIXELS' });
});

test('multi-line derived baselines preserve Figma character ranges and positions', () => {
  const text = 'First line \nSecond line';
  assert.deepEqual(summarizeDerivedTextLineSegments({
    textData: { characters: text },
    derivedTextData: {
      baselines: [
        {
          position: { x: 12.345, y: 31.604 },
          width: 180.126,
          lineY: 0,
          lineHeight: 44,
          lineAscent: 25,
          firstCharacter: 0,
          endCharacter: 12,
        },
        {
          position: { x: 20, y: 75.6 },
          width: 160,
          lineY: 44,
          lineHeight: 44,
          lineAscent: 25,
          firstCharacter: 12,
          endCharacter: text.length,
        },
      ],
    },
  }), [
    {
      startCharacter: 0,
      endCharacter: 12,
      baselineX: 12.35,
      baselineY: 31.6,
      lineY: 0,
      lineWidth: 180.13,
      lineHeight: 44,
      lineAscent: 25,
      lineTop: 6.6,
    },
    {
      startCharacter: 12,
      endCharacter: text.length,
      baselineX: 20,
      baselineY: 75.6,
      lineY: 44,
      lineWidth: 160,
      lineHeight: 44,
      lineAscent: 25,
      lineTop: 50.6,
    },
  ]);
});

test('derived line segments fail closed on partial or non-contiguous character coverage', () => {
  assert.deepEqual(summarizeDerivedTextLineSegments({
    textData: { characters: 'abc' },
    derivedTextData: {
      baselines: [{
        position: { x: 0, y: 10 },
        width: 20,
        lineHeight: 12,
        lineAscent: 9,
        firstCharacter: 1,
        endCharacter: 3,
      }],
    },
  }), []);
});

test('uniform derived font metadata preserves Figma numeric weight', () => {
  assert.deepEqual(uniformDerivedTextFontMeta({
    derivedTextData: {
      fontMetaData: [
        { key: { family: 'Gotham', style: 'Medium' }, fontWeight: 350 },
        { key: { family: 'Gotham', style: 'Medium' }, fontWeight: 350 },
      ],
    },
  }), {
    family: 'Gotham',
    style: 'Medium',
    weight: 350,
  });
});

test('mixed derived text styles preserve exact run positions, weights, and decoration geometry', () => {
  const source = {
    fontName: { family: 'Gotham', style: 'Medium' },
    fontSize: 20,
    textData: {
      characters: 'ab cd',
      characterStyleIDs: [0, 1, 1, 0, 0],
      styleOverrideTable: [{
        styleID: 1,
        fontName: { family: 'Gotham', style: 'Bold' },
        textDecoration: 'UNDERLINE',
      }],
    },
    derivedTextData: {
      baselines: [{
        position: { x: 0, y: 16 },
        width: 50,
        firstCharacter: 0,
        endCharacter: 5,
      }],
      glyphs: [0, 1, 2, 3, 4].map((firstCharacter) => ({
        firstCharacter,
        position: { x: firstCharacter * 10, y: 16 },
        fontSize: 20,
      })),
      fontMetaData: [
        { key: { family: 'Gotham', style: 'Medium' }, fontWeight: 350 },
        { key: { family: 'Gotham', style: 'Bold' }, fontWeight: 400 },
      ],
      decorations: [{ styleID: 1, rects: [{ x: 10, y: 18, w: 20, h: 1 }] }],
    },
  };
  const segments = summarizeDerivedTextStyleSegments(source);
  assert.deepEqual(segments.map((segment) => ({
    range: [segment.startCharacter, segment.endCharacter],
    x: segment.baselineX,
    width: segment.advanceWidth,
    style: segment.fontStyle,
    weight: segment.fontWeight,
    decoration: segment.textDecoration || null,
  })), [
    { range: [0, 1], x: 0, width: 10, style: 'Medium', weight: 350, decoration: null },
    { range: [1, 3], x: 10, width: 20, style: 'Bold', weight: 400, decoration: 'UNDERLINE' },
    { range: [3, 5], x: 30, width: 20, style: 'Medium', weight: 350, decoration: null },
  ]);
  assert.deepEqual(summarizeDerivedTextDecorationRects(source), [
    { x: 10, y: 18, width: 20, height: 1, styleId: 1 },
  ]);
});

test('derived glyph placements and reusable outline blobs preserve decoded Figma geometry', () => {
  const source = {
    textData: {
      characters: 'A ',
      characterStyleIDs: [0, 2],
    },
    derivedTextData: {
      glyphs: [
        {
          commandsBlob: 0,
          firstCharacter: 0,
          position: { x: 12.345, y: 31.604 },
          fontSize: 32,
          advance: 0.67,
          rotation: 0,
        },
        {
          commandsBlob: 1,
          firstCharacter: 1,
          position: { x: 33.785, y: 31.604 },
          fontSize: 32,
          advance: 0.25,
          rotation: 0,
        },
      ],
    },
  };
  assert.deepEqual(summarizeDerivedTextGlyphs(source), [
    { pathId: 0, firstCharacter: 0, x: 12.345, y: 31.604, fontSize: 32, advance: 0.67, rotation: 0, styleId: 0 },
    { pathId: 1, firstCharacter: 1, x: 33.785, y: 31.604, fontSize: 32, advance: 0.25, rotation: 0, styleId: 2 },
  ]);
  assert.deepEqual(collectDerivedTextGlyphPaths([source], [
    encodedGlyphPath([[0.1, 0.2], [0.3, 0.4]]),
    { bytes: [0] },
  ]), {
    0: 'M 0.1 0.2 L 0.3 0.4 Z',
    1: '',
  });
});

test('instance-derived glyph outlines survive records that omit duplicate text data', () => {
  const derivedEntry = {
    guidPath: {
      guids: [
        { sessionID: 8, localID: 891 },
        { sessionID: 1149, localID: 8681 },
      ],
    },
    derivedTextData: {
      baselines: [{ firstCharacter: 0, endCharacter: 1 }],
      glyphs: [{
        commandsBlob: 2,
        firstCharacter: 0,
        position: { x: 6.95703125, y: 28.53125 },
        fontSize: 24,
        advance: 1.08642578125,
        rotation: 0,
      }],
    },
  };
  const expectedGlyphs = [{
    pathId: 2,
    firstCharacter: 0,
    x: 6.957031,
    y: 28.53125,
    fontSize: 24,
    advance: 1.086426,
    rotation: 0,
    styleId: 0,
  }];

  assert.deepEqual(summarizeDerivedTextGlyphs(derivedEntry), []);
  assert.deepEqual(
    summarizeDerivedTextGlyphs(derivedEntry, { allowMissingText: true }),
    expectedGlyphs,
  );
  assert.deepEqual(summarizeInstanceDerived(derivedEntry, []), {
    path: ['8:891', '1149:8681'],
    pathKey: '8:891/1149:8681',
    fontSize: 24,
    textGlyphs: expectedGlyphs,
  });
  assert.deepEqual(summarizeInstanceDerived(derivedEntry, [], {
    textByPath: new Map([['8:891/1149:8681', '􀩽']]),
  }), {
    path: ['8:891', '1149:8681'],
    pathKey: '8:891/1149:8681',
    fontSize: 24,
    textGlyphs: expectedGlyphs,
    textGlyphSourceText: '􀩽',
  });
  assert.deepEqual(collectDerivedTextGlyphPaths([{ derivedSymbolData: [derivedEntry] }], [
    { bytes: [0] },
    { bytes: [0] },
    encodedGlyphPath([[0.1, 0.2], [0.3, 0.4]]),
  ]), {
    2: 'M 0.1 0.2 L 0.3 0.4 Z',
  });
});

test('derived glyph placements fail closed when any placement is corrupt', () => {
  assert.deepEqual(summarizeDerivedTextGlyphs({
    textData: { characters: 'A' },
    derivedTextData: {
      glyphs: [{ commandsBlob: 0, firstCharacter: 0, position: { x: 0 }, fontSize: 32 }],
    },
  }), []);
});

test('optional min and max size axes preserve wrapped fig-kiwi values', () => {
  assert.equal(summarizeOptionalSizeAxis({ value: { x: 170, y: 0 } }, 'x'), 170);
  assert.equal(summarizeOptionalSizeAxis({ value: { x: 170, y: 0 } }, 'y'), 0);
});

test('optional size axes also accept direct decoded vectors and omit missing axes', () => {
  assert.equal(summarizeOptionalSizeAxis({ x: 40.126, y: 56 }, 'x'), 40.13);
  assert.equal(summarizeOptionalSizeAxis(null, 'x'), null);
});

test('variable string values preserve fig-kiwi textValue payloads', () => {
  assert.deepEqual(summarizeVariableDataValue({
    dataType: 'STRING',
    value: { textValue: 'Find your favorite' },
  }), {
    type: 'STRING',
    stringValue: 'Find your favorite',
  });
});

test('variable string normalization retains legacy stringValue payloads', () => {
  assert.deepEqual(summarizeVariableDataValue({
    dataType: 'STRING',
    value: { stringValue: 'Home' },
  }), {
    type: 'STRING',
    stringValue: 'Home',
  });
});
