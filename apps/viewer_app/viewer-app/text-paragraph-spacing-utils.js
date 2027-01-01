export const TEXT_DERIVED_LINE_LAYOUT_FIELDS = Object.freeze([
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
  'paragraphSpacing',
]);

function equivalentMetric(left, right) {
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return Math.abs(leftNumber - rightNumber) <= 0.01;
  }
  return (left ?? null) === (right ?? null);
}

function roundDerivedMetric(value) {
  return Math.round(Number(value) * 1_000_000) / 1_000_000;
}

function textContentForNode(node) {
  return typeof node?.text === 'string'
    ? node.text
    : String(node?.characters || '');
}

function paragraphBreakCharacterIndices(text) {
  const source = String(text || '');
  const indices = [];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\n') {
      indices.push(index);
    } else if (
      source[index] === '\r'
      && source[index + 1] !== '\n'
    ) {
      indices.push(index);
    }
  }
  return indices;
}

function paragraphBreaksBeforeCharacter(indices, characterIndex) {
  const limit = Math.max(Number(characterIndex) || 0, 0);
  let count = 0;
  for (const index of indices) {
    if (index >= limit) {
      break;
    }
    count += 1;
  }
  return count;
}

function shiftedMetric(value, shift) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && shift
    ? roundDerivedMetric(numeric + shift)
    : value;
}

function lineShiftForDecorationRect(rect, lines, paragraphBreaks, spacingDelta) {
  const rectY = Number(rect?.y);
  const rectHeight = Number(rect?.height);
  if (!Number.isFinite(rectY) || !lines.length || !spacingDelta) {
    return 0;
  }
  const centerY = rectY + (Number.isFinite(rectHeight) ? rectHeight * 0.5 : 0);
  let nearestLine = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    const lineTop = Number(line?.lineTop);
    const baselineY = Number(line?.baselineY);
    const lineHeight = Number(line?.lineHeight);
    const anchor = Number.isFinite(lineTop)
      ? lineTop + (Number.isFinite(lineHeight) ? lineHeight * 0.5 : 0)
      : baselineY;
    if (!Number.isFinite(anchor)) {
      continue;
    }
    const distance = Math.abs(centerY - anchor);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestLine = line;
    }
  }
  return nearestLine
    ? spacingDelta * paragraphBreaksBeforeCharacter(
        paragraphBreaks,
        nearestLine.startCharacter,
      )
    : 0;
}

export function textDerivedLineLayoutSnapshot(node) {
  const snapshot = {
    sourceText: textContentForNode(node),
  };
  for (const field of TEXT_DERIVED_LINE_LAYOUT_FIELDS) {
    snapshot[field] = node?.[field];
  }
  return snapshot;
}

export function textDerivedLineLayoutSnapshotMatches(node, sourceText = textContentForNode(node)) {
  const snapshot = node?.textDerivedLineLayoutSnapshot;
  if (!snapshot || typeof snapshot !== 'object' || String(snapshot.sourceText ?? '') !== String(sourceText)) {
    return false;
  }
  return TEXT_DERIVED_LINE_LAYOUT_FIELDS.every((field) => (
    equivalentMetric(node?.[field], snapshot[field])
  ));
}

export function nodeWithParagraphSpacing(node, value) {
  if (!node || typeof node !== 'object') {
    return node;
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return node;
  }
  const nextSpacing = Math.max(numeric, 0);
  const previousSpacing = Math.max(Number(node.paragraphSpacing) || 0, 0);
  const spacingDelta = nextSpacing - previousSpacing;
  if (Math.abs(spacingDelta) <= 0.000001) {
    return {
      ...node,
      paragraphSpacing: nextSpacing,
    };
  }

  const sourceText = textContentForNode(node);
  const paragraphBreaks = paragraphBreakCharacterIndices(sourceText);
  const shiftForCharacter = (characterIndex) => (
    spacingDelta * paragraphBreaksBeforeCharacter(paragraphBreaks, characterIndex)
  );
  const textLineSegments = Array.isArray(node.textLineSegments)
    ? node.textLineSegments.map((line) => {
        const shift = shiftForCharacter(line?.startCharacter);
        return {
          ...line,
          baselineY: shiftedMetric(line?.baselineY, shift),
          lineY: shiftedMetric(line?.lineY, shift),
          lineTop: shiftedMetric(line?.lineTop, shift),
        };
      })
    : node.textLineSegments;
  const textStyledLineSegments = Array.isArray(node.textStyledLineSegments)
    ? node.textStyledLineSegments.map((segment) => ({
        ...segment,
        baselineY: shiftedMetric(
          segment?.baselineY,
          shiftForCharacter(segment?.startCharacter),
        ),
      }))
    : node.textStyledLineSegments;
  const textGlyphs = Array.isArray(node.textGlyphs)
    ? node.textGlyphs.map((glyph) => ({
        ...glyph,
        y: shiftedMetric(glyph?.y, shiftForCharacter(glyph?.firstCharacter)),
      }))
    : node.textGlyphs;
  const textDecorationRects = Array.isArray(node.textDecorationRects)
    ? node.textDecorationRects.map((rect) => ({
        ...rect,
        y: shiftedMetric(
          rect?.y,
          lineShiftForDecorationRect(
            rect,
            Array.isArray(node.textLineSegments) ? node.textLineSegments : [],
            paragraphBreaks,
            spacingDelta,
          ),
        ),
      }))
    : node.textDecorationRects;

  const autoResize = String(node.textAutoResize || '').trim().toUpperCase();
  const autoHeight = autoResize === 'HEIGHT' || autoResize === 'WIDTH_AND_HEIGHT';
  const heightDelta = autoHeight ? spacingDelta * paragraphBreaks.length : 0;
  const next = {
    ...node,
    paragraphSpacing: nextSpacing,
    textLineSegments,
    textStyledLineSegments,
    textGlyphs,
    textDecorationRects,
  };
  if (heightDelta) {
    if (Number.isFinite(Number(node.height))) {
      next.height = roundDerivedMetric(Math.max(Number(node.height) + heightDelta, 1));
    }
    if (Number.isFinite(Number(node.localHeight))) {
      next.localHeight = roundDerivedMetric(Math.max(Number(node.localHeight) + heightDelta, 1));
    }
  }
  next.textDerivedLineLayoutSnapshot = textDerivedLineLayoutSnapshot(next);
  return next;
}
