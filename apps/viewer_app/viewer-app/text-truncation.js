export function textTruncationEnabled(node) {
  const token = String(node?.textTruncation || '').trim().toUpperCase();
  return node?.textTruncateEnabled === true || token === 'ENDING' || token === 'TRUNCATE';
}

export function nodeWithTextTruncationChoice(node, value) {
  const enabled = String(value || '').trim().toUpperCase() === 'TRUNCATE';
  return {
    ...(node || {}),
    textTruncation: enabled ? 'ENDING' : 'NONE',
    textTruncateEnabled: enabled,
  };
}

export function truncateTextLineToWidth(
  text,
  maxWidth,
  measureText,
  { forceEllipsis = false } = {},
) {
  const value = String(text || '');
  const width = Math.max(Number(maxWidth) || 0, 0);
  if (!value || typeof measureText !== 'function' || width <= 0) {
    return value;
  }
  if (!forceEllipsis && measureText(value) <= width) {
    return value;
  }
  const ellipsis = '…';
  if (measureText(ellipsis) > width) {
    return '';
  }
  const characters = Array.from(value.trimEnd());
  let low = 0;
  let high = characters.length;
  let best = ellipsis;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = `${characters.slice(0, middle).join('').trimEnd()}${ellipsis}`;
    if (measureText(candidate) <= width) {
      best = candidate;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return best;
}

export function visibleTruncatedTextLines(
  node,
  lines,
  {
    lineHeight,
    maxWidth,
    measureText,
  } = {},
) {
  const sourceLines = Array.isArray(lines) && lines.length ? lines.map(String) : [''];
  if (!textTruncationEnabled(node) || typeof measureText !== 'function') {
    return sourceLines;
  }
  const safeLineHeight = Math.max(Number(lineHeight) || 1, 1);
  const decodedTruncatedHeight = Number(node?.textTruncatedHeight);
  const nodeHeight = Math.max(
    Number.isFinite(decodedTruncatedHeight) && decodedTruncatedHeight > 0
      ? decodedTruncatedHeight
      : Number(node?.height) || safeLineHeight,
    safeLineHeight,
  );
  const maxLines = Math.max(Math.floor((nodeHeight + 0.01) / safeLineHeight), 1);
  const visibleLines = sourceLines.slice(0, maxLines);
  const lastIndex = visibleLines.length - 1;
  const lastLine = visibleLines[lastIndex] || '';
  const omittedLines = sourceLines.length > visibleLines.length;
  visibleLines[lastIndex] = truncateTextLineToWidth(lastLine, maxWidth, measureText, {
    forceEllipsis: omittedLines || measureText(lastLine) > maxWidth,
  });
  return visibleLines;
}

export function visibleTruncatedDecodedLineEntries(
  node,
  lines,
  {
    lineHeight,
    maxWidth,
    measureText,
  } = {},
) {
  const sourceLines = Array.isArray(lines) ? lines : [];
  if (!sourceLines.length) {
    return {
      adjusted: false,
      lines: [],
    };
  }
  const visibleTexts = visibleTruncatedTextLines(
    node,
    sourceLines.map((line) => String(line?.text || '')),
    {
      lineHeight,
      maxWidth,
      measureText,
    },
  );
  const adjusted = (
    visibleTexts.length !== sourceLines.length
    || visibleTexts.some((text, index) => text !== String(sourceLines[index]?.text || ''))
  );
  if (!adjusted) {
    return {
      adjusted: false,
      lines: sourceLines,
    };
  }
  return {
    adjusted: true,
    lines: sourceLines.slice(0, visibleTexts.length).map((line, index) => {
      const text = visibleTexts[index];
      if (text === String(line?.text || '')) {
        return line;
      }
      const measuredWidth = typeof measureText === 'function'
        ? Number(measureText(text))
        : Number.NaN;
      return {
        ...line,
        text,
        rawText: text,
        lineWidth: Number.isFinite(measuredWidth) && measuredWidth >= 0
          ? measuredWidth
          : Number(line?.lineWidth) || 0,
        truncationAdjusted: text !== String(line?.text || ''),
      };
    }),
  };
}
