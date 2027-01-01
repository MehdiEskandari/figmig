import { textDerivedLineLayoutSnapshotMatches } from './text-paragraph-spacing-utils.js';

const DECODED_TEXT_LINE_LAYOUT_FIELDS = [
  'width',
  'height',
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'lineHeight',
  'lineHeightUnit',
  'letterSpacing',
  'letterSpacingUnit',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textCase',
  'textDecoration',
];

function equivalentMetric(left, right) {
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return Math.abs(leftNumber - rightNumber) <= 0.01;
  }
  return (left ?? null) === (right ?? null);
}

function roundLineMetric(value) {
  return Math.round(Number(value) * 100) / 100;
}

const svgPathExactBoundsCache = new Map();

function svgPathCoordinateAt(start, control1, control2, end, t) {
  const inverse = 1 - t;
  return (
    inverse * inverse * inverse * start
    + 3 * inverse * inverse * t * control1
    + 3 * inverse * t * t * control2
    + t * t * t * end
  );
}

function svgQuadraticCoordinateAt(start, control, end, t) {
  const inverse = 1 - t;
  return inverse * inverse * start + 2 * inverse * t * control + t * t * end;
}

function svgCubicExtrema(start, control1, control2, end) {
  const a = -start + 3 * control1 - 3 * control2 + end;
  const b = 3 * start - 6 * control1 + 3 * control2;
  const c = -3 * start + 3 * control1;
  const quadratic = 3 * a;
  const linear = 2 * b;
  if (Math.abs(quadratic) < 1e-12) {
    if (Math.abs(linear) < 1e-12) {
      return [];
    }
    const t = -c / linear;
    return t > 0 && t < 1 ? [t] : [];
  }
  const discriminant = linear * linear - 4 * quadratic * c;
  if (discriminant < 0) {
    return [];
  }
  const root = Math.sqrt(Math.max(discriminant, 0));
  const roots = [
    (-linear + root) / (2 * quadratic),
    (-linear - root) / (2 * quadratic),
  ];
  return roots.filter((t, index) => (
    t > 0
    && t < 1
    && roots.findIndex((candidate) => Math.abs(candidate - t) < 1e-10) === index
  ));
}

function svgQuadraticExtrema(start, control, end) {
  const denominator = start - 2 * control + end;
  if (Math.abs(denominator) < 1e-12) {
    return [];
  }
  const t = (start - control) / denominator;
  return t > 0 && t < 1 ? [t] : [];
}

export function svgPathExactBounds(path) {
  const source = String(path || '').trim();
  if (!source) {
    return null;
  }
  if (svgPathExactBoundsCache.has(source)) {
    return svgPathExactBoundsCache.get(source);
  }
  const tokens = source.match(/[MLCQZ]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const residue = source.replace(/[MLCQZ]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g, '').replace(/[\s,]/g, '');
  if (!tokens.length || residue) {
    svgPathExactBoundsCache.set(source, null);
    return null;
  }

  let index = 0;
  let command = '';
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let hasPoint = false;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const addPoint = (nextX, nextY) => {
    if (![nextX, nextY].every(Number.isFinite)) {
      return false;
    }
    minX = Math.min(minX, nextX);
    minY = Math.min(minY, nextY);
    maxX = Math.max(maxX, nextX);
    maxY = Math.max(maxY, nextY);
    hasPoint = true;
    return true;
  };
  const takeNumbers = (count) => {
    if (index + count > tokens.length || tokens.slice(index, index + count).some((token) => /^[MLCQZ]$/.test(token))) {
      return null;
    }
    const values = tokens.slice(index, index + count).map(Number);
    index += count;
    return values.every(Number.isFinite) ? values : null;
  };

  while (index < tokens.length) {
    if (/^[MLCQZ]$/.test(tokens[index])) {
      command = tokens[index];
      index += 1;
      if (command === 'Z') {
        if (!hasPoint || !addPoint(startX, startY)) {
          svgPathExactBoundsCache.set(source, null);
          return null;
        }
        x = startX;
        y = startY;
        command = '';
        continue;
      }
    }
    if (!command) {
      svgPathExactBoundsCache.set(source, null);
      return null;
    }
    const coordinateCount = command === 'C' ? 6 : command === 'Q' ? 4 : 2;
    const values = takeNumbers(coordinateCount);
    if (!values) {
      svgPathExactBoundsCache.set(source, null);
      return null;
    }
    if (command === 'M') {
      [x, y] = values;
      startX = x;
      startY = y;
      if (!addPoint(x, y)) {
        svgPathExactBoundsCache.set(source, null);
        return null;
      }
      command = 'L';
      continue;
    }
    if (!hasPoint) {
      svgPathExactBoundsCache.set(source, null);
      return null;
    }
    if (command === 'L') {
      [x, y] = values;
      addPoint(x, y);
      continue;
    }
    if (command === 'Q') {
      const [controlX, controlY, endX, endY] = values;
      addPoint(x, y);
      addPoint(endX, endY);
      for (const t of svgQuadraticExtrema(x, controlX, endX)) {
        addPoint(svgQuadraticCoordinateAt(x, controlX, endX, t), svgQuadraticCoordinateAt(y, controlY, endY, t));
      }
      for (const t of svgQuadraticExtrema(y, controlY, endY)) {
        addPoint(svgQuadraticCoordinateAt(x, controlX, endX, t), svgQuadraticCoordinateAt(y, controlY, endY, t));
      }
      x = endX;
      y = endY;
      continue;
    }
    if (command === 'C') {
      const [control1X, control1Y, control2X, control2Y, endX, endY] = values;
      addPoint(x, y);
      addPoint(endX, endY);
      for (const t of svgCubicExtrema(x, control1X, control2X, endX)) {
        addPoint(
          svgPathCoordinateAt(x, control1X, control2X, endX, t),
          svgPathCoordinateAt(y, control1Y, control2Y, endY, t),
        );
      }
      for (const t of svgCubicExtrema(y, control1Y, control2Y, endY)) {
        addPoint(
          svgPathCoordinateAt(x, control1X, control2X, endX, t),
          svgPathCoordinateAt(y, control1Y, control2Y, endY, t),
        );
      }
      x = endX;
      y = endY;
    }
  }

  const bounds = hasPoint && [minX, minY, maxX, maxY].every(Number.isFinite)
    ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    : null;
  svgPathExactBoundsCache.set(source, bounds);
  return bounds;
}

function decodedLineMetricsStillMatch(node, initialNode, sourceText, initialText) {
  if (!initialNode) {
    return true;
  }
  if (String(initialText ?? initialNode.text ?? '') !== sourceText) {
    return false;
  }
  if (textDerivedLineLayoutSnapshotMatches(node, sourceText)) {
    return true;
  }
  return DECODED_TEXT_LINE_LAYOUT_FIELDS.every((field) => (
    equivalentMetric(node?.[field], initialNode?.[field])
  ));
}

export function decodedTextLineSegments(node, options = {}) {
  const encoded = Array.isArray(node?.textLineSegments) ? node.textLineSegments : [];
  if (!encoded.length) {
    return [];
  }
  const sourceText = String(options.sourceText ?? node?.text ?? '');
  const renderedText = String(options.renderedText ?? sourceText);
  if (
    renderedText.length !== sourceText.length ||
    !decodedLineMetricsStillMatch(
      node,
      options.initialNode || null,
      sourceText,
      options.initialText,
    )
  ) {
    return [];
  }

  const lines = [];
  let previousEnd = 0;
  for (const segment of encoded) {
    const startCharacter = Number(segment?.startCharacter);
    const endCharacter = Number(segment?.endCharacter);
    const baselineX = Number(segment?.baselineX);
    const baselineY = Number(segment?.baselineY);
    const lineWidth = Number(segment?.lineWidth);
    const lineHeight = Number(segment?.lineHeight);
    const lineAscent = Number(segment?.lineAscent);
    if (
      !Number.isInteger(startCharacter) ||
      !Number.isInteger(endCharacter) ||
      startCharacter !== previousEnd ||
      endCharacter < startCharacter ||
      endCharacter > sourceText.length ||
      ![baselineX, baselineY, lineWidth, lineHeight, lineAscent].every(Number.isFinite) ||
      lineWidth < 0 ||
      lineHeight <= 0 ||
      lineAscent < 0
    ) {
      return [];
    }
    const rawText = renderedText.slice(startCharacter, endCharacter);
    lines.push({
      startCharacter,
      endCharacter,
      text: rawText.replace(/[\r\n]+$/g, ''),
      rawText,
      baselineX,
      baselineY,
      lineWidth,
      lineHeight,
      lineAscent,
      lineTop: Number.isFinite(Number(segment?.lineTop))
        ? Number(segment.lineTop)
        : roundLineMetric(baselineY - lineAscent),
      lineY: Number.isFinite(Number(segment?.lineY))
        ? Number(segment.lineY)
        : roundLineMetric(baselineY - lineAscent),
    });
    previousEnd = endCharacter;
  }
  return previousEnd === sourceText.length ? lines : [];
}

export function decodedTextLineSignature(lines = []) {
  return (lines || []).map((line) => [
    line.startCharacter,
    line.endCharacter,
    line.baselineX,
    line.baselineY,
    line.lineWidth,
    line.lineHeight,
    line.lineAscent,
  ].join(':')).join('|');
}

export function decodedTextLineHorizontalScale(measuredWidth, targetWidth) {
  const measured = Number(measuredWidth);
  const target = Number(targetWidth);
  if (!(measured > 0) || !(target > 0)) {
    return 1;
  }
  const scale = target / measured;
  return scale >= 0.25 && scale <= 4 ? scale : 1;
}

export function decodedTextStyledLineSegments(node, lines = [], options = {}) {
  const encoded = Array.isArray(node?.textStyledLineSegments) ? node.textStyledLineSegments : [];
  if (!encoded.length || !Array.isArray(lines) || !lines.length) {
    return [];
  }
  const sourceText = String(options.sourceText ?? node?.text ?? '');
  const renderedText = String(options.renderedText ?? sourceText);
  if (
    renderedText.length !== sourceText.length ||
    !decodedLineMetricsStillMatch(
      node,
      options.initialNode || null,
      sourceText,
      options.initialText,
    )
  ) {
    return [];
  }
  const segments = [];
  let previousLineIndex = -1;
  let previousEnd = -1;
  for (const segment of encoded) {
    const lineIndex = Number(segment?.lineIndex);
    const startCharacter = Number(segment?.startCharacter);
    const endCharacter = Number(segment?.endCharacter);
    const baselineX = Number(segment?.baselineX);
    const baselineY = Number(segment?.baselineY);
    const advanceWidth = Number(segment?.advanceWidth);
    const line = lines[lineIndex] || null;
    if (
      !Number.isInteger(lineIndex) ||
      !Number.isInteger(startCharacter) ||
      !Number.isInteger(endCharacter) ||
      !line ||
      startCharacter < line.startCharacter ||
      endCharacter <= startCharacter ||
      endCharacter > line.endCharacter ||
      lineIndex < previousLineIndex ||
      (lineIndex === previousLineIndex && startCharacter !== previousEnd) ||
      ![baselineX, baselineY, advanceWidth].every(Number.isFinite) ||
      advanceWidth < 0 ||
      Math.abs(baselineY - line.baselineY) > 0.02
    ) {
      return [];
    }
    const rawText = renderedText.slice(startCharacter, endCharacter);
    segments.push({
      ...segment,
      lineIndex,
      startCharacter,
      endCharacter,
      baselineX,
      baselineY,
      advanceWidth,
      text: rawText.replace(/[\r\n]+$/g, ''),
      rawText,
    });
    previousLineIndex = lineIndex;
    previousEnd = endCharacter;
  }
  for (const [lineIndex, line] of lines.entries()) {
    if (!line.text) {
      continue;
    }
    const lineSegments = segments.filter((segment) => segment.lineIndex === lineIndex);
    if (
      !lineSegments.length ||
      lineSegments[0].startCharacter !== line.startCharacter ||
      lineSegments[lineSegments.length - 1].endCharacter !== line.endCharacter
    ) {
      return [];
    }
  }
  return segments;
}

export function decodedTextDecorationRects(node, options = {}) {
  const encoded = Array.isArray(node?.textDecorationRects) ? node.textDecorationRects : [];
  if (!encoded.length) {
    return [];
  }
  const sourceText = String(options.sourceText ?? node?.text ?? '');
  if (!decodedLineMetricsStillMatch(
    node,
    options.initialNode || null,
    sourceText,
    options.initialText,
  )) {
    return [];
  }
  const rects = [];
  for (const rect of encoded) {
    const x = Number(rect?.x);
    const y = Number(rect?.y);
    const width = Number(rect?.width);
    const height = Number(rect?.height);
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
      return [];
    }
    rects.push({ ...rect, x, y, width, height });
  }
  return rects;
}

function decodedColorEmojiPlaceholderValue(sourceSlice, glyphGroup) {
  if (
    !sourceSlice ||
    !/\p{Extended_Pictographic}/u.test(sourceSlice) ||
    !Array.isArray(glyphGroup) ||
    glyphGroup.length !== 1
  ) {
    return '';
  }
  const path = String(glyphGroup[0]?.path || '');
  const commands = path.match(/[A-Za-z]/g) || [];
  if (
    !path ||
    !commands.length ||
    commands.some((command) => !['M', 'L', 'H', 'V', 'Z'].includes(command.toUpperCase()))
  ) {
    return '';
  }
  const bounds = svgPathExactBounds(path);
  if (
    !bounds ||
    Math.abs(bounds.width - 1) > 0.02 ||
    Math.abs(bounds.height - 1) > 0.02 ||
    Math.abs(Number(glyphGroup[0]?.advance) - 1) > 0.02
  ) {
    return '';
  }
  // fig-kiwi represents a color-font emoji with a normalized one-em square
  // because it cannot encode the bitmap/COLR paint as a monochrome outline.
  // Preserve that box for bounds, but identify the original grapheme so each
  // paint owner can ask the platform color-emoji font to draw the real glyph.
  return sourceSlice;
}

export function decodedTextGlyphOutlines(node, glyphPaths = {}, options = {}) {
  const encoded = Array.isArray(node?.textGlyphs) ? node.textGlyphs : [];
  if (!encoded.length || !glyphPaths || typeof glyphPaths !== 'object') {
    return [];
  }
  const sourceText = String(options.sourceText ?? node?.text ?? '');
  const renderedText = String(options.renderedText ?? sourceText);
  if (
    !sourceText ||
    renderedText.length !== sourceText.length ||
    !decodedLineMetricsStillMatch(
      node,
      options.initialNode || null,
      sourceText,
      options.initialText,
    )
  ) {
    return [];
  }

  const glyphs = [];
  let previousFirstCharacter = -1;
  for (const glyph of encoded) {
    const pathId = Number(glyph?.pathId);
    const firstCharacter = Number(glyph?.firstCharacter);
    const x = Number(glyph?.x);
    const y = Number(glyph?.y);
    const fontSize = Number(glyph?.fontSize);
    const advance = glyph?.advance == null ? null : Number(glyph.advance);
    const rotation = glyph?.rotation == null ? 0 : Number(glyph.rotation);
    const pathKey = String(pathId);
    if (
      !Number.isInteger(pathId) ||
      pathId < 0 ||
      !Number.isInteger(firstCharacter) ||
      firstCharacter < 0 ||
      firstCharacter >= sourceText.length ||
      firstCharacter < previousFirstCharacter ||
      ![x, y, fontSize, rotation].every(Number.isFinite) ||
      fontSize <= 0 ||
      (advance !== null && !Number.isFinite(advance)) ||
      !Object.prototype.hasOwnProperty.call(glyphPaths, pathKey) ||
      typeof glyphPaths[pathKey] !== 'string'
    ) {
      return [];
    }
    glyphs.push({
      ...glyph,
      pathId,
      firstCharacter,
      x,
      y,
      fontSize,
      advance,
      rotation,
      path: glyphPaths[pathKey],
    });
    previousFirstCharacter = firstCharacter;
  }

  const firstGlyphCharacter = glyphs[0]?.firstCharacter ?? sourceText.length;
  if (/\S/.test(sourceText.slice(0, firstGlyphCharacter))) {
    return [];
  }
  for (let groupStart = 0; groupStart < glyphs.length;) {
    const firstCharacter = glyphs[groupStart].firstCharacter;
    let groupEnd = groupStart + 1;
    while (
      groupEnd < glyphs.length &&
      glyphs[groupEnd].firstCharacter === firstCharacter
    ) {
      groupEnd += 1;
    }
    const nextCharacter = groupEnd < glyphs.length
      ? glyphs[groupEnd].firstCharacter
      : sourceText.length;
    const sourceSlice = sourceText.slice(firstCharacter, nextCharacter);
    const glyphGroup = glyphs.slice(groupStart, groupEnd);
    if (/\S/.test(sourceSlice) && !glyphGroup.some((glyph) => glyph.path)) {
      return [];
    }
    const colorEmoji = decodedColorEmojiPlaceholderValue(sourceSlice, glyphGroup);
    if (colorEmoji) {
      for (const glyph of glyphGroup) {
        glyph.colorEmoji = colorEmoji;
      }
    }
    groupStart = groupEnd;
  }
  return glyphs;
}

function decodedGlyphCatalogFontKey(node) {
  const family = String(node?.fontFamily || '').trim().toLowerCase();
  const style = String(node?.fontStyle || 'Regular').trim().toLowerCase();
  const weight = Math.round(Number(node?.fontWeight) || 400);
  return family ? `${family}|${style}|${weight}` : '';
}

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (!sorted.length) {
    return null;
  }
  const middle = Math.floor(sorted.length * 0.5);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) * 0.5;
}

const synthesizedBaselineOffsetCacheByRecord = new WeakMap();

function synthesizedGlyphBaselineOffset(record, fontSize, auditTimings = null) {
  let cacheState = synthesizedBaselineOffsetCacheByRecord.get(record);
  if (!cacheState || cacheState.baselineOffsets !== record.baselineOffsets) {
    cacheState = {
      baselineOffsets: record.baselineOffsets,
      byFontSize: new Map(),
      fallbackRatio: null,
      fallbackRatioReady: false,
    };
    synthesizedBaselineOffsetCacheByRecord.set(record, cacheState);
  }
  if (cacheState.byFontSize.has(fontSize)) {
    if (auditTimings) {
      auditTimings.textGlyphSynthesisBaselineCacheHitCount += 1;
    }
    return cacheState.byFontSize.get(fontSize);
  }
  if (auditTimings) {
    auditTimings.textGlyphSynthesisBaselineCacheMissCount += 1;
  }
  const exactBaselineOffsets = record.baselineOffsets
    .filter((entry) => Math.abs(entry.fontSize - fontSize) <= 0.01)
    .map((entry) => entry.offset);
  let baselineOffset = median(exactBaselineOffsets);
  if (baselineOffset == null) {
    if (!cacheState.fallbackRatioReady) {
      cacheState.fallbackRatio = median(
        record.baselineOffsets.map((entry) => entry.offset / entry.fontSize),
      ) || 0.8;
      cacheState.fallbackRatioReady = true;
    }
    baselineOffset = cacheState.fallbackRatio * fontSize;
  }
  cacheState.byFontSize.set(fontSize, baselineOffset);
  return baselineOffset;
}

export function buildDecodedTextGlyphCatalog(nodes = [], glyphPaths = {}) {
  const working = new Map();
  for (const node of Array.isArray(nodes) ? nodes : []) {
    const text = String(node?.text || '');
    const encoded = Array.isArray(node?.textGlyphs) ? node.textGlyphs : [];
    if (
      !text ||
      !encoded.length ||
      !glyphPaths ||
      typeof glyphPaths !== 'object' ||
      (Array.isArray(node?.textStyleRuns) && node.textStyleRuns.length)
    ) {
      continue;
    }
    const decodedLines = Array.isArray(node?.textLineSegments) ? node.textLineSegments : [];
    const decodedStyleSegments = Array.isArray(node?.textStyledLineSegments)
      ? node.textStyledLineSegments
      : [];
    for (let groupStart = 0; groupStart < encoded.length;) {
      const firstCharacter = Number(encoded[groupStart]?.firstCharacter);
      let groupEnd = groupStart + 1;
      while (
        groupEnd < encoded.length &&
        Number(encoded[groupEnd]?.firstCharacter) === firstCharacter
      ) {
        groupEnd += 1;
      }
      const nextCharacter = groupEnd < encoded.length
        ? Number(encoded[groupEnd]?.firstCharacter)
        : text.length;
      const character = Number.isInteger(firstCharacter) && Number.isInteger(nextCharacter)
        ? text.slice(firstCharacter, nextCharacter)
        : '';
      const group = encoded.slice(groupStart, groupEnd);
      const line = decodedLines.find((entry) => (
        firstCharacter >= Number(entry?.startCharacter) &&
        firstCharacter < Number(entry?.endCharacter)
      ));
      const styleSegment = decodedStyleSegments.find((entry) => (
        firstCharacter >= Number(entry?.startCharacter) &&
        firstCharacter < Number(entry?.endCharacter)
      ));
      const styleNode = styleSegment
        ? {
            ...node,
            fontFamily: styleSegment.fontFamily || node.fontFamily,
            fontStyle: styleSegment.fontStyle || node.fontStyle,
            fontWeight: Number(styleSegment.fontWeight) || node.fontWeight,
          }
        : node;
      const key = decodedGlyphCatalogFontKey(styleNode);
      const fontSize = Number(styleSegment?.fontSize) || Number(group[0]?.fontSize) || Number(node?.fontSize);
      const baselineY = Number(line?.baselineY);
      const firstX = Number(group[0]?.x);
      const firstAdvance = Number(group[0]?.advance);
      const validGlyphs = (
        !!key &&
        fontSize > 0 &&
        [...character].length === 1 &&
        Number.isFinite(firstX) &&
        firstAdvance > 0 &&
        group.every((glyph) => {
          const pathId = Number(glyph?.pathId);
          return (
            Number.isInteger(pathId) &&
            pathId >= 0 &&
            Number(glyph?.fontSize) > 0 &&
            Math.abs(Number(glyph.fontSize) - fontSize) <= 0.01 &&
            Number.isFinite(Number(glyph?.x)) &&
            Number.isFinite(Number(glyph?.y)) &&
            Number.isFinite(Number(glyph?.rotation ?? 0)) &&
            Object.prototype.hasOwnProperty.call(glyphPaths, String(pathId)) &&
            typeof glyphPaths[String(pathId)] === 'string'
          );
        })
      );
      if (validGlyphs) {
        let record = working.get(key);
        if (!record) {
          record = {
            family: String(styleNode.fontFamily || '').trim().toLowerCase(),
            style: String(styleNode.fontStyle || 'Regular').trim().toLowerCase(),
            weight: Math.round(Number(styleNode.fontWeight) || 400),
            baselineOffsets: [],
            candidatesByCharacter: new Map(),
          };
          working.set(key, record);
        }
        const lineIndex = decodedLines.indexOf(line);
        const lineY = Number(line?.lineY);
        const lineHeight = Number(node?.lineHeight);
        const fallbackLineY = Number.isFinite(lineHeight) && lineIndex >= 0
          ? lineIndex * lineHeight
          : null;
        const effectiveLineY = Number.isFinite(lineY) ? lineY : fallbackLineY;
        if (Number.isFinite(baselineY) && Number.isFinite(effectiveLineY)) {
          record.baselineOffsets.push({
            fontSize,
            offset: baselineY - effectiveLineY,
          });
        }
        const candidate = {
          advance: firstAdvance,
          glyphs: group.map((glyph) => ({
            pathId: Number(glyph.pathId),
            xOffset: (Number(glyph.x) - firstX) / fontSize,
            yOffset: Number.isFinite(baselineY)
              ? (Number(glyph.y) - baselineY) / fontSize
              : 0,
            rotation: Number(glyph.rotation) || 0,
            styleId: Number(glyph.styleId) || 0,
          })),
        };
        const signature = JSON.stringify(candidate);
        let candidates = record.candidatesByCharacter.get(character);
        if (!candidates) {
          candidates = new Map();
          record.candidatesByCharacter.set(character, candidates);
        }
        const existing = candidates.get(signature);
        candidates.set(signature, {
          candidate,
          count: (existing?.count || 0) + 1,
        });
      }
      groupStart = groupEnd;
    }
  }

  const catalog = new Map();
  for (const [key, record] of working) {
    const glyphsByCharacter = new Map();
    for (const [character, candidates] of record.candidatesByCharacter) {
      const best = [...candidates.values()].sort((left, right) => right.count - left.count)[0];
      if (best) {
        glyphsByCharacter.set(character, best.candidate);
      }
    }
    if (glyphsByCharacter.size) {
      catalog.set(key, {
        family: record.family,
        style: record.style,
        weight: record.weight,
        baselineOffsets: record.baselineOffsets,
        glyphsByCharacter,
      });
    }
  }
  return catalog;
}

function synthesizedGlyphLineRanges(text, glyphsByCharacter, fontSize, letterSpacingPx, width) {
  const characterAdvance = (character) => {
    const candidate = glyphsByCharacter.get(character);
    return candidate ? candidate.advance * fontSize : null;
  };
  const measureRange = (start, end) => {
    let measured = 0;
    let count = 0;
    for (let index = start; index < end; index += 1) {
      const character = text[index];
      if (/[\r\n\u2028\u2029]/.test(character)) {
        continue;
      }
      const advance = characterAdvance(character);
      if (!Number.isFinite(advance)) {
        return null;
      }
      if (count > 0) {
        measured += letterSpacingPx;
      }
      measured += advance;
      count += 1;
    }
    return measured;
  };
  const ranges = [];
  let paragraphStart = 0;
  const pushParagraph = (paragraphEnd) => {
    if (paragraphEnd <= paragraphStart) {
      ranges.push({ start: paragraphStart, end: paragraphStart, width: 0 });
      return;
    }
    let cursor = paragraphStart;
    while (cursor < paragraphEnd) {
      while (cursor < paragraphEnd && /[ \t]/.test(text[cursor])) {
        cursor += 1;
      }
      if (cursor >= paragraphEnd) {
        break;
      }
      const lineStart = cursor;
      let lineEnd = cursor;
      while (cursor < paragraphEnd) {
        while (cursor < paragraphEnd && !/[ \t]/.test(text[cursor])) {
          cursor += 1;
        }
        const wordEnd = cursor;
        const candidateWidth = measureRange(lineStart, wordEnd);
        if (
          lineEnd > lineStart &&
          Number.isFinite(candidateWidth) &&
          width > 0 &&
          candidateWidth > width + 0.01
        ) {
          cursor = lineEnd;
          break;
        }
        lineEnd = wordEnd;
        while (cursor < paragraphEnd && /[ \t]/.test(text[cursor])) {
          cursor += 1;
        }
      }
      const lineWidth = measureRange(lineStart, lineEnd);
      if (!Number.isFinite(lineWidth)) {
        return false;
      }
      ranges.push({ start: lineStart, end: lineEnd, width: lineWidth });
      if (cursor <= lineStart) {
        return false;
      }
    }
    return true;
  };
  for (let index = 0; index <= text.length; index += 1) {
    if (index < text.length && !/[\r\n\u2028\u2029]/.test(text[index])) {
      continue;
    }
    if (pushParagraph(index) === false) {
      return [];
    }
    if (text[index] === '\r' && text[index + 1] === '\n') {
      index += 1;
    }
    paragraphStart = index + 1;
  }
  return ranges;
}

function synthesizedDecodedSingleLinePlacement(
  text,
  glyphsByCharacter,
  fontSize,
  letterSpacingPx,
  width,
  height,
  options,
) {
  if (
    options.useDecodedSingleLinePlacement !== true ||
    /[\r\n\u2028\u2029]/.test(text)
  ) {
    return null;
  }
  const baselineX = Number(options.decodedLineBaselineX);
  const baselineY = Number(options.decodedLineBaselineY);
  const lineWidth = Number(options.decodedLineWidth);
  if (
    !Number.isFinite(baselineX) ||
    !Number.isFinite(baselineY) ||
    !Number.isFinite(lineWidth) ||
    !(lineWidth > 0)
  ) {
    return null;
  }
  let measuredAdvance = 0;
  let characterCount = 0;
  for (const character of text) {
    const candidate = glyphsByCharacter.get(character);
    if (!candidate) {
      return null;
    }
    if (characterCount > 0) {
      measuredAdvance += letterSpacingPx;
    }
    measuredAdvance += candidate.advance * fontSize;
    characterCount += 1;
  }
  // Figma's decoded line width describes the visible run, while the catalog
  // advance includes the last glyph's terminal bearing. Accept that small
  // difference, but reject stale instance-derived metrics after a text edit.
  const placementTolerance = Math.max(fontSize * 0.12, 2);
  if (
    Math.abs(measuredAdvance - lineWidth) > placementTolerance ||
    baselineX < -placementTolerance ||
    baselineX + lineWidth > width + placementTolerance ||
    baselineY < -placementTolerance ||
    baselineY > height + placementTolerance
  ) {
    return null;
  }
  return {
    start: 0,
    end: text.length,
    width: lineWidth,
    baselineX,
    baselineY,
  };
}

export function synthesizedDecodedTextGlyphOutlines(node, glyphPaths = {}, catalog = new Map(), options = {}) {
  const auditTimings = options.auditTimings || null;
  const key = decodedGlyphCatalogFontKey(node);
  const record = key && catalog instanceof Map ? catalog.get(key) : null;
  const renderedText = String(options.renderedText ?? node?.text ?? '');
  const fontSize = Number(options.fontSize ?? node?.fontSize);
  const width = Number(options.width ?? node?.width);
  const height = Number(options.height ?? node?.height);
  const lineHeightPx = Number(options.lineHeightPx ?? node?.lineHeight);
  const letterSpacingPx = Number(options.letterSpacingPx) || 0;
  if (
    !record ||
    !renderedText ||
    !(fontSize > 0) ||
    !(width > 0) ||
    !(height > 0) ||
    !(lineHeightPx > 0) ||
    /[^\u0009\u000a\u000d\u0020-\u007e\u2028\u2029]/.test(renderedText)
  ) {
    return [];
  }
  let auditPhaseStartedAt = auditTimings ? performance.now() : 0;
  const glyphsByCharacter = record.glyphsByCharacter;
  const requiredCharacters = [...new Set([...renderedText].filter((character) => (
    !/[\r\n\u2028\u2029]/.test(character)
  )))];
  const missingCharacters = requiredCharacters.filter((character) => !glyphsByCharacter.has(character));
  if (auditTimings) {
    const auditPhaseReturnedAt = performance.now();
    auditTimings.textGlyphSynthesisRequiredCharacters += auditPhaseReturnedAt - auditPhaseStartedAt;
    auditPhaseStartedAt = auditPhaseReturnedAt;
    if (missingCharacters.length === 0) {
      auditTimings.textGlyphSynthesisZeroMissingCount += 1;
    } else if (missingCharacters.length === 1) {
      auditTimings.textGlyphSynthesisOneMissingCount += 1;
    } else {
      auditTimings.textGlyphSynthesisRejectedMissingCount += 1;
    }
  }
  if (missingCharacters.length > 1) {
    return [];
  }
  const resolvedGlyphsByCharacter = new Map(glyphsByCharacter);
  if (auditTimings) {
    const auditPhaseReturnedAt = performance.now();
    auditTimings.textGlyphSynthesisResolvedMapClone += auditPhaseReturnedAt - auditPhaseStartedAt;
    auditTimings.textGlyphSynthesisClonedMapEntryCount += glyphsByCharacter.size;
    auditPhaseStartedAt = auditPhaseReturnedAt;
  }
  if (missingCharacters.length === 1) {
    const [missingCharacter] = missingCharacters;
    const nearestFace = [...catalog.values()]
      .filter((candidateRecord) => (
        candidateRecord !== record &&
        candidateRecord.family === record.family &&
        Math.abs(candidateRecord.weight - record.weight) <= 100 &&
        candidateRecord.glyphsByCharacter.has(missingCharacter)
      ))
      .sort((left, right) => (
        Math.abs(left.weight - record.weight) - Math.abs(right.weight - record.weight)
        || (left.style === record.style ? -1 : 1)
      ))[0];
    if (!nearestFace) {
      return [];
    }
    resolvedGlyphsByCharacter.set(
      missingCharacter,
      nearestFace.glyphsByCharacter.get(missingCharacter),
    );
  }
  if (auditTimings) {
    const auditPhaseReturnedAt = performance.now();
    auditTimings.textGlyphSynthesisNearestFace += auditPhaseReturnedAt - auditPhaseStartedAt;
    auditPhaseStartedAt = auditPhaseReturnedAt;
  }
  const decodedSingleLinePlacement = synthesizedDecodedSingleLinePlacement(
    renderedText,
    resolvedGlyphsByCharacter,
    fontSize,
    letterSpacingPx,
    width,
    height,
    options,
  );
  const lines = decodedSingleLinePlacement
    ? [decodedSingleLinePlacement]
    : synthesizedGlyphLineRanges(
        renderedText,
        resolvedGlyphsByCharacter,
        fontSize,
        letterSpacingPx,
        width,
      );
  if (auditTimings) {
    const auditPhaseReturnedAt = performance.now();
    auditTimings.textGlyphSynthesisLineLayout += auditPhaseReturnedAt - auditPhaseStartedAt;
    auditPhaseStartedAt = auditPhaseReturnedAt;
  }
  if (!lines.length) {
    return [];
  }
  auditTimings?.textGlyphSynthesisBaselineKeys?.add(`${key}|${fontSize}`);
  const baselineOffset = synthesizedGlyphBaselineOffset(record, fontSize, auditTimings);
  const blockHeight = lines.length * lineHeightPx;
  const verticalAlign = String(options.verticalAlign ?? node?.textAlignVertical ?? 'TOP').trim().toUpperCase();
  const blockOffsetY = verticalAlign === 'CENTER'
    ? Math.max((height - blockHeight) * 0.5, 0)
    : (verticalAlign === 'BOTTOM' || verticalAlign === 'FLEX-END')
      ? Math.max(height - blockHeight, 0)
      : 0;
  const horizontalAlign = String(options.horizontalAlign ?? node?.textAlignHorizontal ?? 'LEFT').trim().toUpperCase();
  if (auditTimings) {
    const auditPhaseReturnedAt = performance.now();
    auditTimings.textGlyphSynthesisBaseline += auditPhaseReturnedAt - auditPhaseStartedAt;
    auditPhaseStartedAt = auditPhaseReturnedAt;
  }
  const output = [];
  for (const [lineIndex, line] of lines.entries()) {
    let x = decodedSingleLinePlacement
      ? decodedSingleLinePlacement.baselineX
      : horizontalAlign === 'CENTER'
        ? Math.max((width - line.width) * 0.5, 0)
        : (horizontalAlign === 'RIGHT' || horizontalAlign === 'END')
          ? Math.max(width - line.width, 0)
          : 0;
    const baselineY = decodedSingleLinePlacement
      ? decodedSingleLinePlacement.baselineY
      : blockOffsetY + baselineOffset + lineIndex * lineHeightPx;
    let lineCharacterCount = 0;
    for (let index = line.start; index < line.end; index += 1) {
      const character = renderedText[index];
      const candidate = resolvedGlyphsByCharacter.get(character);
      if (!candidate) {
        return [];
      }
      if (lineCharacterCount > 0) {
        x += letterSpacingPx;
      }
      for (const glyph of candidate.glyphs) {
        const pathKey = String(glyph.pathId);
        output.push({
          pathId: glyph.pathId,
          firstCharacter: index,
          x: roundLineMetric(x + glyph.xOffset * fontSize),
          y: roundLineMetric(baselineY + glyph.yOffset * fontSize),
          fontSize,
          advance: candidate.advance,
          rotation: glyph.rotation,
          styleId: glyph.styleId,
          path: glyphPaths[pathKey],
          synthesized: true,
        });
      }
      x += candidate.advance * fontSize;
      lineCharacterCount += 1;
    }
  }
  if (auditTimings) {
    auditTimings.textGlyphSynthesisOutput += performance.now() - auditPhaseStartedAt;
  }
  return output;
}

export function decodedTextGlyphOutlineBounds(glyphs = []) {
  if (!glyphs.length || glyphs.some((glyph) => Math.abs(Number(glyph.rotation) || 0) > 0.000001)) {
    return null;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let inkGlyphCount = 0;
  for (const glyph of glyphs) {
    if (!glyph.path) {
      continue;
    }
    const pathBounds = svgPathExactBounds(glyph.path);
    if (!pathBounds) {
      return null;
    }
    const glyphMinX = glyph.x + pathBounds.x * glyph.fontSize;
    const glyphMaxX = glyph.x + (pathBounds.x + pathBounds.width) * glyph.fontSize;
    const glyphMinY = glyph.y - (pathBounds.y + pathBounds.height) * glyph.fontSize;
    const glyphMaxY = glyph.y - pathBounds.y * glyph.fontSize;
    minX = Math.min(minX, glyphMinX);
    minY = Math.min(minY, glyphMinY);
    maxX = Math.max(maxX, glyphMaxX);
    maxY = Math.max(maxY, glyphMaxY);
    inkGlyphCount += 1;
  }
  if (!inkGlyphCount || ![minX, minY, maxX, maxY].every(Number.isFinite)) {
    return null;
  }
  return {
    x: roundLineMetric(minX),
    y: roundLineMetric(minY),
    width: roundLineMetric(maxX - minX),
    height: roundLineMetric(maxY - minY),
  };
}

export function decodedTextGlyphInkBounds(node, glyphPaths = {}, options = {}) {
  return decodedTextGlyphOutlineBounds(decodedTextGlyphOutlines(node, glyphPaths, options));
}
