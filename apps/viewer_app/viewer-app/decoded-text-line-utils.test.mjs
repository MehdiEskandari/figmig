import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildDecodedTextGlyphCatalog,
  decodedTextDecorationRects,
  decodedTextGlyphInkBounds,
  decodedTextGlyphOutlineBounds,
  decodedTextGlyphOutlines,
  decodedTextLineHorizontalScale,
  decodedTextLineSegments,
  decodedTextLineSignature,
  decodedTextStyledLineSegments,
  synthesizedDecodedTextGlyphOutlines,
  svgPathExactBounds,
} from './decoded-text-line-utils.js';

const text = 'Email me at designer0000@example.com to request any product design work you are looking to create!\n\nView my services below.';

function decodedNode(overrides = {}) {
  return {
    id: '510:3472',
    text,
    width: 1080,
    height: 176,
    fontFamily: 'Gotham',
    fontStyle: 'Medium',
    fontSize: 32,
    lineHeight: 44,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 0,
    letterSpacingUnit: 'PERCENT',
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'CENTER',
    textAutoResize: 'HEIGHT',
    fontWeight: 350,
    textLineSegments: [
      { startCharacter: 0, endCharacter: 60, baselineX: 27.91, baselineY: 31.6, lineWidth: 1033.78, lineHeight: 44, lineAscent: 25 },
      { startCharacter: 60, endCharacter: 99, baselineX: 230.72, baselineY: 75.6, lineWidth: 618.56, lineHeight: 44, lineAscent: 25 },
      { startCharacter: 99, endCharacter: 100, baselineX: 540, baselineY: 119.6, lineWidth: 0, lineHeight: 44, lineAscent: 25 },
      { startCharacter: 100, endCharacter: 123, baselineX: 344.88, baselineY: 163.6, lineWidth: 390.25, lineHeight: 44, lineAscent: 25 },
    ],
    textStyledLineSegments: [
      { lineIndex: 0, startCharacter: 0, endCharacter: 12, baselineX: 27.91, baselineY: 31.6, advanceWidth: 199.18, fontFamily: 'Gotham', fontStyle: 'Medium', fontWeight: 350 },
      { lineIndex: 0, startCharacter: 12, endCharacter: 36, baselineX: 227.09, baselineY: 31.6, advanceWidth: 446.54, fontFamily: 'Gotham', fontStyle: 'Bold', fontWeight: 400, textDecoration: 'UNDERLINE' },
      { lineIndex: 0, startCharacter: 36, endCharacter: 60, baselineX: 673.63, baselineY: 31.6, advanceWidth: 388.06, fontFamily: 'Gotham', fontStyle: 'Medium', fontWeight: 350 },
      { lineIndex: 1, startCharacter: 60, endCharacter: 99, baselineX: 230.72, baselineY: 75.6, advanceWidth: 618.56, fontFamily: 'Gotham', fontStyle: 'Medium', fontWeight: 350 },
      { lineIndex: 3, startCharacter: 100, endCharacter: 123, baselineX: 344.88, baselineY: 163.6, advanceWidth: 390.25, fontFamily: 'Gotham', fontStyle: 'Medium', fontWeight: 350 },
    ],
    textDecorationRects: [
      { x: 227.09, y: 35.2, width: 446.53, height: 1.6, styleId: 21 },
    ],
    ...overrides,
  };
}

test('decoded segments preserve Figma line breaks including an empty paragraph', () => {
  const node = decodedNode();
  const lines = decodedTextLineSegments(node, {
    sourceText: node.text,
    renderedText: node.text,
    initialNode: { ...node },
    initialText: node.text,
  });
  assert.deepEqual(lines.map((line) => line.text), [
    'Email me at designer0000@example.com to request any product ',
    'design work you are looking to create!',
    '',
    'View my services below.',
  ]);
  assert.equal(lines[0].lineTop, 6.6);
  assert.match(decodedTextLineSignature(lines), /^0:60:27\.91:31\.6:1033\.78:44:25\|/);
});

test('decoded segments fail closed after text or layout mutation', () => {
  const initialNode = decodedNode();
  assert.deepEqual(decodedTextLineSegments(decodedNode({ width: 1000 }), {
    sourceText: text,
    renderedText: text,
    initialNode,
    initialText: text,
  }), []);
  assert.deepEqual(decodedTextLineSegments(decodedNode({ text: `${text}!` }), {
    sourceText: `${text}!`,
    renderedText: `${text}!`,
    initialNode,
    initialText: text,
  }), []);
});

test('decoded horizontal scaling follows line advance but rejects corrupt ratios', () => {
  assert.equal(decodedTextLineHorizontalScale(900, 990), 1.1);
  assert.equal(decodedTextLineHorizontalScale(0, 990), 1);
  assert.equal(decodedTextLineHorizontalScale(100, 1000), 1);
});

test('decoded mixed-style segments preserve exact run advances and decorations', () => {
  const node = decodedNode();
  const lines = decodedTextLineSegments(node, {
    sourceText: node.text,
    renderedText: node.text,
    initialNode: { ...node },
    initialText: node.text,
  });
  const segments = decodedTextStyledLineSegments(node, lines, {
    sourceText: node.text,
    renderedText: node.text,
    initialNode: { ...node },
    initialText: node.text,
  });
  assert.equal(segments[1].text, 'designer0000@example.com');
  assert.equal(segments[1].fontWeight, 400);
  assert.equal(segments[1].advanceWidth, 446.54);
  assert.deepEqual(decodedTextDecorationRects(node, {
    sourceText: node.text,
    initialNode: { ...node },
    initialText: node.text,
  }), node.textDecorationRects);
});

test('decoded mixed-style segments fail closed when coverage or source metrics drift', () => {
  const initialNode = decodedNode();
  const lines = decodedTextLineSegments(initialNode, {
    sourceText: text,
    renderedText: text,
    initialNode,
    initialText: text,
  });
  assert.deepEqual(decodedTextStyledLineSegments(decodedNode({
    textStyledLineSegments: initialNode.textStyledLineSegments.slice(1),
  }), lines, {
    sourceText: text,
    renderedText: text,
    initialNode,
    initialText: text,
  }), []);
  assert.deepEqual(decodedTextDecorationRects(decodedNode({ fontWeight: 500 }), {
    sourceText: text,
    initialNode,
    initialText: text,
  }), []);
});

test('decoded glyph outlines preserve exact placements while allowing empty whitespace paths', () => {
  const node = decodedNode({
    text: 'A B',
    textGlyphs: [
      { pathId: 10, firstCharacter: 0, x: 2.5, y: 30, fontSize: 32, advance: 0.6, rotation: 0, styleId: 0 },
      { pathId: 11, firstCharacter: 1, x: 21.7, y: 30, fontSize: 32, advance: 0.25, rotation: 0, styleId: 0 },
      { pathId: 12, firstCharacter: 2, x: 29.7, y: 30, fontSize: 32, advance: 0.61, rotation: 0, styleId: 1 },
    ],
  });
  const glyphs = decodedTextGlyphOutlines(node, {
    10: 'M 0 0 L 0.5 0 L 0.25 0.7 Z',
    11: '',
    12: 'M 0 0 L 0.5 0.7 L 0.5 0 Z',
  }, {
    sourceText: node.text,
    renderedText: node.text,
    initialNode: { ...node },
    initialText: node.text,
  });
  assert.equal(glyphs.length, 3);
  assert.equal(glyphs[0].pathId, 10);
  assert.equal(glyphs[1].path, '');
  assert.equal(glyphs[2].styleId, 1);
});

test('decoded normalized emoji boxes retain bounds and expose the color grapheme', () => {
  const placeholderPath = 'M 0 -0.07 L 1 -0.07 L 1 0.93 L 0 0.93 L 0 -0.07 Z';
  const emojiNode = decodedNode({
    text: '🤗',
    textGlyphs: [
      { pathId: 924, firstCharacter: 0, x: 12, y: 39.04, fontSize: 17, advance: 1, rotation: 0, styleId: 0 },
    ],
  });
  const emojiGlyphs = decodedTextGlyphOutlines(emojiNode, { 924: placeholderPath }, {
    sourceText: emojiNode.text,
    renderedText: emojiNode.text,
    initialNode: { ...emojiNode },
    initialText: emojiNode.text,
  });
  assert.equal(emojiGlyphs[0].colorEmoji, '🤗');
  assert.equal(emojiGlyphs[0].path, placeholderPath);

  const ordinaryNode = decodedNode({
    text: 'A',
    textGlyphs: [
      { pathId: 924, firstCharacter: 0, x: 0, y: 30, fontSize: 17, advance: 1, rotation: 0, styleId: 0 },
    ],
  });
  const ordinaryGlyphs = decodedTextGlyphOutlines(ordinaryNode, { 924: placeholderPath }, {
    sourceText: ordinaryNode.text,
    renderedText: ordinaryNode.text,
    initialNode: { ...ordinaryNode },
    initialText: ordinaryNode.text,
  });
  assert.equal(ordinaryGlyphs[0].colorEmoji, undefined);
});

test('decoded glyph outlines fail closed on missing paths, uncovered ink, or layout drift', () => {
  const node = decodedNode({
    text: 'AB',
    textGlyphs: [
      { pathId: 10, firstCharacter: 0, x: 0, y: 30, fontSize: 32 },
      { pathId: 12, firstCharacter: 1, x: 20, y: 30, fontSize: 32 },
    ],
  });
  const options = {
    sourceText: node.text,
    renderedText: node.text,
    initialNode: { ...node },
    initialText: node.text,
  };
  assert.deepEqual(decodedTextGlyphOutlines(node, { 10: 'M 0 0 L 1 0 Z' }, options), []);
  assert.deepEqual(decodedTextGlyphOutlines(node, { 10: '', 12: 'M 0 0 L 1 0 Z' }, options), []);
  assert.deepEqual(decodedTextGlyphOutlines({ ...node, width: 1000 }, {
    10: 'M 0 0 L 1 0 Z',
    12: 'M 0 0 L 1 0 Z',
  }, options), []);
});

test('instance-derived glyph provenance accepts the override outline but rejects later edits', () => {
  const master = decodedNode({
    text: 'A',
    width: 40,
    height: 40,
    fontSize: 24,
  });
  const derivedSnapshot = {
    ...master,
    sourceText: 'B',
    text: undefined,
  };
  const materialized = {
    ...master,
    text: 'B',
    textGlyphs: [
      { pathId: 20, firstCharacter: 0, x: 6.95, y: 28.53, fontSize: 24 },
    ],
  };
  const glyphPaths = { 20: 'M0 0 L1 0 L1 1 L0 1 Z' };

  assert.deepEqual(decodedTextGlyphOutlines(materialized, glyphPaths, {
    sourceText: 'B',
    renderedText: 'B',
    initialNode: master,
    initialText: 'A',
  }), []);
  assert.equal(decodedTextGlyphOutlines(materialized, glyphPaths, {
    sourceText: 'B',
    renderedText: 'B',
    initialNode: derivedSnapshot,
    initialText: derivedSnapshot.sourceText,
  })[0]?.pathId, 20);
  assert.deepEqual(decodedTextGlyphOutlines({ ...materialized, fontSize: 25 }, glyphPaths, {
    sourceText: 'B',
    renderedText: 'B',
    initialNode: derivedSnapshot,
    initialText: derivedSnapshot.sourceText,
  }), []);
});

test('exact SVG bounds include quadratic and cubic extrema rather than control-point bounds', () => {
  assert.deepEqual(svgPathExactBounds('M0 0 Q1 2 2 0'), {
    x: 0,
    y: 0,
    width: 2,
    height: 1,
  });
  assert.deepEqual(svgPathExactBounds('M0 0 C0 3 3 3 3 0'), {
    x: 0,
    y: 0,
    width: 3,
    height: 2.25,
  });
  assert.equal(svgPathExactBounds('M0 0 H2'), null);
});

test('decoded glyph ink bounds transform Figma normalized outlines and fail closed on rotation', () => {
  const node = decodedNode({
    text: 'A',
    textGlyphs: [
      { pathId: 20, firstCharacter: 0, x: 10, y: 30, fontSize: 20, rotation: 0 },
    ],
  });
  const options = {
    sourceText: node.text,
    renderedText: node.text,
    initialNode: { ...node },
    initialText: node.text,
  };
  assert.deepEqual(decodedTextGlyphInkBounds(node, {
    20: 'M0 0 Q.5 1 1 0 Z',
  }, options), {
    x: 10,
    y: 20,
    width: 20,
    height: 10,
  });
  assert.equal(decodedTextGlyphInkBounds({
    ...node,
    textGlyphs: [{ ...node.textGlyphs[0], rotation: 0.25 }],
  }, { 20: 'M0 0 L1 0 Z' }, {
    ...options,
    initialNode: null,
  }), null);
});

test('materialized instance text can reuse exact decoded glyphs from the same font face', () => {
  const sourceText = 'Video prototyping resources';
  const advances = new Map([
    [' ', 0.2],
    ...[...new Set([...sourceText].filter((character) => character !== ' '))]
      .map((character) => [character, 0.6]),
  ]);
  const glyphPaths = {};
  const pathIdByCharacter = new Map();
  let nextPathId = 100;
  for (const character of advances.keys()) {
    pathIdByCharacter.set(character, nextPathId);
    glyphPaths[nextPathId] = character === ' ' ? '' : 'M0 0 L0.5 0 L0.5 0.7 L0 0.7 Z';
    nextPathId += 1;
  }
  let x = 0;
  const textGlyphs = [...sourceText].map((character, firstCharacter) => {
    const advance = advances.get(character);
    const glyph = {
      pathId: pathIdByCharacter.get(character),
      firstCharacter,
      x,
      y: 8,
      fontSize: 10,
      advance,
      rotation: 0,
      styleId: 0,
    };
    x += advance * 10;
    return glyph;
  });
  const catalog = buildDecodedTextGlyphCatalog([{
    text: sourceText,
    fontFamily: 'ABC Whyte',
    fontStyle: 'Bold',
    fontWeight: 700,
    fontSize: 10,
    lineHeight: 10,
    textLineSegments: [{
      startCharacter: 0,
      endCharacter: sourceText.length,
      baselineY: 8,
      lineY: 0,
    }],
    textGlyphs,
  }], glyphPaths);
  const target = {
    text: sourceText,
    fontFamily: 'ABC Whyte',
    fontStyle: 'Bold',
    fontWeight: 700,
    fontSize: 10,
    lineHeight: 10,
    width: 70,
    height: 30,
    textAlignHorizontal: 'LEFT',
    textAlignVertical: 'CENTER',
  };
  const glyphs = synthesizedDecodedTextGlyphOutlines(target, glyphPaths, catalog, {
    renderedText: sourceText,
    lineHeightPx: 10,
  });

  assert.equal(glyphs.length, sourceText.length - 2);
  assert.deepEqual(
    [glyphs[0], glyphs.find((glyph) => glyph.firstCharacter === 6), glyphs.find((glyph) => glyph.firstCharacter === 18)]
      .map((glyph) => [glyph.firstCharacter, glyph.x, glyph.y]),
    [[0, 0, 8], [6, 0, 18], [18, 0, 28]],
  );
  assert.deepEqual(decodedTextGlyphOutlineBounds(glyphs), {
    x: 0,
    y: 1,
    width: 65,
    height: 27,
  });
  assert.deepEqual(synthesizedDecodedTextGlyphOutlines(
    { ...target, text: `${sourceText}!` },
    glyphPaths,
    catalog,
    { renderedText: `${sourceText}!`, lineHeightPx: 10 },
  ), []);
});

test('instance-derived line metrics prevent terminal advance from creating a false wrap', () => {
  const glyphPaths = {
    301: 'M0 0 L0.5 0 L0.5 0.7 L0 0.7 Z',
    302: '',
  };
  const catalog = buildDecodedTextGlyphCatalog([{
    text: 'AA AA',
    fontFamily: 'SF Pro Text',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 10,
    lineHeight: 10,
    textLineSegments: [{
      startCharacter: 0,
      endCharacter: 5,
      baselineY: 8,
      lineY: 0,
    }],
    textGlyphs: [
      { pathId: 301, firstCharacter: 0, x: 0, y: 8, fontSize: 10, advance: 0.6 },
      { pathId: 301, firstCharacter: 1, x: 6, y: 8, fontSize: 10, advance: 0.6 },
      { pathId: 302, firstCharacter: 2, x: 12, y: 8, fontSize: 10, advance: 0.2 },
      { pathId: 301, firstCharacter: 3, x: 14, y: 8, fontSize: 10, advance: 0.6 },
      { pathId: 301, firstCharacter: 4, x: 20, y: 8, fontSize: 10, advance: 0.6 },
    ],
  }], glyphPaths);
  const node = {
    text: 'AA AA',
    fontFamily: 'SF Pro Text',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 10,
    lineHeight: 10,
    width: 25,
    height: 20,
    textAlignHorizontal: 'LEFT',
    textAlignVertical: 'TOP',
  };
  const wrapped = synthesizedDecodedTextGlyphOutlines(node, glyphPaths, catalog, {
    renderedText: node.text,
    lineHeightPx: 10,
  });
  assert.deepEqual(
    wrapped.filter((glyph) => glyph.path).map((glyph) => [glyph.firstCharacter, glyph.x, glyph.y]),
    [[0, 0, 8], [1, 6, 8], [3, 0, 18], [4, 6, 18]],
  );

  const preserved = synthesizedDecodedTextGlyphOutlines(node, glyphPaths, catalog, {
    renderedText: node.text,
    lineHeightPx: 10,
    useDecodedSingleLinePlacement: true,
    decodedLineBaselineX: 0,
    decodedLineBaselineY: 8.25,
    decodedLineWidth: 24.5,
  });
  assert.deepEqual(
    preserved.filter((glyph) => glyph.path).map((glyph) => [glyph.firstCharacter, glyph.x, glyph.y]),
    [[0, 0, 8.25], [1, 6, 8.25], [3, 14, 8.25], [4, 20, 8.25]],
  );

  const stale = synthesizedDecodedTextGlyphOutlines(node, glyphPaths, catalog, {
    renderedText: node.text,
    lineHeightPx: 10,
    useDecodedSingleLinePlacement: true,
    decodedLineBaselineX: 0,
    decodedLineBaselineY: 8.25,
    decodedLineWidth: 18,
  });
  assert.deepEqual(
    stale.filter((glyph) => glyph.path).map((glyph) => [glyph.firstCharacter, glyph.x, glyph.y]),
    wrapped.filter((glyph) => glyph.path).map((glyph) => [glyph.firstCharacter, glyph.x, glyph.y]),
  );
});

test('glyph synthesis respects decoded style runs and permits one nearest-weight face fallback', () => {
  const glyphPaths = {
    201: 'M0 0 L0.5 0 L0.5 0.7 L0 0.7 Z',
    202: 'M0 0 L0.4 0 L0.4 0.7 L0 0.7 Z',
  };
  const catalog = buildDecodedTextGlyphCatalog([{
    text: 'Ab',
    fontFamily: 'ABC Whyte',
    fontStyle: 'Medium',
    fontWeight: 500,
    fontSize: 10,
    lineHeight: 10,
    textLineSegments: [{
      startCharacter: 0,
      endCharacter: 2,
      baselineY: 8,
      lineY: 0,
    }],
    textStyledLineSegments: [
      {
        startCharacter: 0,
        endCharacter: 1,
        fontFamily: 'ABC Whyte',
        fontStyle: 'Regular',
        fontWeight: 400,
        fontSize: 10,
      },
      {
        startCharacter: 1,
        endCharacter: 2,
        fontFamily: 'ABC Whyte',
        fontStyle: 'Medium',
        fontWeight: 500,
        fontSize: 10,
      },
    ],
    textGlyphs: [
      { pathId: 201, firstCharacter: 0, x: 0, y: 8, fontSize: 10, advance: 0.6 },
      { pathId: 202, firstCharacter: 1, x: 6, y: 8, fontSize: 10, advance: 0.5 },
    ],
  }], glyphPaths);
  const glyphs = synthesizedDecodedTextGlyphOutlines({
    text: 'Ab',
    fontFamily: 'ABC Whyte',
    fontStyle: 'Medium',
    fontWeight: 500,
    fontSize: 10,
    lineHeight: 10,
    width: 20,
    height: 10,
  }, glyphPaths, catalog);

  assert.deepEqual(glyphs.map((glyph) => [glyph.firstCharacter, glyph.pathId]), [
    [0, 201],
    [1, 202],
  ]);
  assert.deepEqual(synthesizedDecodedTextGlyphOutlines({
    text: 'Ab!',
    fontFamily: 'ABC Whyte',
    fontStyle: 'Medium',
    fontWeight: 500,
    fontSize: 10,
    lineHeight: 10,
    width: 20,
    height: 10,
  }, glyphPaths, catalog), []);
});

test('glyph synthesis reuses an exact catalog-record and font-size baseline', () => {
  const glyphPaths = {
    401: 'M0 0 L0.5 0 L0.5 0.7 L0 0.7 Z',
  };
  const catalog = buildDecodedTextGlyphCatalog([{
    text: 'AA',
    fontFamily: 'ABC Whyte',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 10,
    lineHeight: 10,
    textLineSegments: [{
      startCharacter: 0,
      endCharacter: 2,
      baselineY: 8,
      lineY: 0,
    }],
    textGlyphs: [
      { pathId: 401, firstCharacter: 0, x: 0, y: 8, fontSize: 10, advance: 0.6 },
      { pathId: 401, firstCharacter: 1, x: 6, y: 8, fontSize: 10, advance: 0.6 },
    ],
  }], glyphPaths);
  const target = {
    text: 'AA',
    fontFamily: 'ABC Whyte',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 10,
    lineHeight: 10,
    width: 20,
    height: 10,
  };
  const auditTimings = {
    textGlyphSynthesisBaselineCacheHitCount: 0,
    textGlyphSynthesisBaselineCacheMissCount: 0,
  };
  const first = synthesizedDecodedTextGlyphOutlines(target, glyphPaths, catalog, {
    auditTimings,
  });
  const second = synthesizedDecodedTextGlyphOutlines(target, glyphPaths, catalog, {
    auditTimings,
  });
  assert.deepEqual(second, first);
  assert.equal(auditTimings.textGlyphSynthesisBaselineCacheMissCount, 1);
  assert.equal(auditTimings.textGlyphSynthesisBaselineCacheHitCount, 1);
});
