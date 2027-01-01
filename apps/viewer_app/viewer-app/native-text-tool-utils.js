export const NATIVE_TEXT_TOOL_DEFAULTS = Object.freeze({
  fontFamily: 'Inter',
  fontSize: 12,
  fontWeight: 400,
  fontStyle: 'Regular',
  lineHeightUnit: 'AUTO',
  lineHeightPercent: 125,
  lineHeightPx: 15,
  letterSpacing: 0,
  letterSpacingUnit: 'PERCENT',
  textAlignHorizontal: 'CENTER',
  textAlignVertical: 'TOP',
  textDecorationSkipInk: true,
});

const TEXT_TOOL_COPY_FIELDS = Object.freeze([
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'lineHeight',
  'lineHeightPx',
  'lineHeightUnit',
  'lineHeightPercent',
  'letterSpacing',
  'letterSpacingUnit',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textCase',
  'textDecoration',
  'textDecorationStyle',
  'textDecorationThickness',
  'textDecorationOffset',
  'textDecorationSkipInk',
  'textDecorationColor',
  'textListStyle',
  'textVerticalTrim',
  'textTruncateEnabled',
  'textDirection',
  'paragraphDirection',
  'paragraphIndent',
  'paragraphSpacing',
  'textStyleName',
  'styleName',
]);

function clonePortableValue(value) {
  if (Array.isArray(value)) {
    return value.map(clonePortableValue);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clonePortableValue(entry)]));
  }
  return value;
}

export function captureNativeTextToolTypography(node = {}) {
  const snapshot = {};
  for (const field of TEXT_TOOL_COPY_FIELDS) {
    if (node[field] !== undefined) {
      snapshot[field] = clonePortableValue(node[field]);
    }
  }
  if (node.textStyleRef) {
    snapshot.textStyleRef = clonePortableValue(node.textStyleRef);
  }
  if (Array.isArray(node.fills)) {
    snapshot.fills = clonePortableValue(node.fills);
  }
  return snapshot;
}

export function nativeTextToolTypographyPatch(snapshot = {}, options = {}) {
  const resolvedStyle = options.resolveStyleRef instanceof Function && snapshot.textStyleRef
    ? options.resolveStyleRef(snapshot.textStyleRef)
    : null;
  const resolvedStyleSnapshot = resolvedStyle && typeof resolvedStyle === 'object'
    ? captureNativeTextToolTypography(resolvedStyle)
    : null;
  const effectiveSnapshot = resolvedStyleSnapshot
    ? {
        ...snapshot,
        ...resolvedStyleSnapshot,
        textStyleRef: clonePortableValue(snapshot.textStyleRef),
        textStyleName: String(resolvedStyle.name || snapshot.textStyleName || snapshot.styleName || '').trim(),
        styleName: String(resolvedStyle.name || snapshot.styleName || snapshot.textStyleName || '').trim(),
      }
    : snapshot;
  const fontSize = Math.max(Number(effectiveSnapshot.fontSize) || NATIVE_TEXT_TOOL_DEFAULTS.fontSize, 1);
  const unit = String(effectiveSnapshot.lineHeightUnit || NATIVE_TEXT_TOOL_DEFAULTS.lineHeightUnit).trim().toUpperCase();
  const lineHeightPercent = unit === 'PERCENT'
    ? Math.max(Number(effectiveSnapshot.lineHeightPercent ?? effectiveSnapshot.lineHeight) || NATIVE_TEXT_TOOL_DEFAULTS.lineHeightPercent, 1)
    : undefined;
  const lineHeightPx = unit === 'PIXELS'
    ? Math.max(Number(effectiveSnapshot.lineHeightPx ?? effectiveSnapshot.lineHeight) || fontSize, 1)
    : unit === 'AUTO'
      ? fontSize * (NATIVE_TEXT_TOOL_DEFAULTS.lineHeightPx / NATIVE_TEXT_TOOL_DEFAULTS.fontSize)
      : nativeTextLineHeightPx(fontSize, lineHeightPercent);
  const keepStyleRef = options.resolveStyleRef instanceof Function
    ? !!resolvedStyle
    : options.keepStyleRef === true;
  const patch = {
    fontFamily: String(effectiveSnapshot.fontFamily || NATIVE_TEXT_TOOL_DEFAULTS.fontFamily).trim() || NATIVE_TEXT_TOOL_DEFAULTS.fontFamily,
    fontSize,
    fontWeight: Math.max(Number(effectiveSnapshot.fontWeight) || NATIVE_TEXT_TOOL_DEFAULTS.fontWeight, 1),
    fontStyle: String(effectiveSnapshot.fontStyle || NATIVE_TEXT_TOOL_DEFAULTS.fontStyle).trim() || NATIVE_TEXT_TOOL_DEFAULTS.fontStyle,
    lineHeightPx,
    lineHeightUnit: unit === 'PIXELS' || unit === 'AUTO' ? unit : 'PERCENT',
    letterSpacing: Number.isFinite(Number(effectiveSnapshot.letterSpacing)) ? Number(effectiveSnapshot.letterSpacing) : NATIVE_TEXT_TOOL_DEFAULTS.letterSpacing,
    letterSpacingUnit: String(effectiveSnapshot.letterSpacingUnit || NATIVE_TEXT_TOOL_DEFAULTS.letterSpacingUnit).trim().toUpperCase() || NATIVE_TEXT_TOOL_DEFAULTS.letterSpacingUnit,
    textAlignHorizontal: String(effectiveSnapshot.textAlignHorizontal || NATIVE_TEXT_TOOL_DEFAULTS.textAlignHorizontal).trim().toUpperCase() || NATIVE_TEXT_TOOL_DEFAULTS.textAlignHorizontal,
    textAlignVertical: String(effectiveSnapshot.textAlignVertical || NATIVE_TEXT_TOOL_DEFAULTS.textAlignVertical).trim().toUpperCase() || NATIVE_TEXT_TOOL_DEFAULTS.textAlignVertical,
    textAutoResize: String(effectiveSnapshot.textAutoResize || 'WIDTH_AND_HEIGHT').trim().toUpperCase() || 'WIDTH_AND_HEIGHT',
    textCase: String(effectiveSnapshot.textCase || 'ORIGINAL').trim().toUpperCase() || 'ORIGINAL',
    textDecoration: String(effectiveSnapshot.textDecoration || 'NONE').trim().toUpperCase() || 'NONE',
    textDecorationStyle: String(effectiveSnapshot.textDecorationStyle || 'SOLID').trim().toUpperCase() || 'SOLID',
    textDecorationThickness: Number.isFinite(Number(effectiveSnapshot.textDecorationThickness)) ? Math.max(Number(effectiveSnapshot.textDecorationThickness), 0) : undefined,
    textDecorationOffset: Number.isFinite(Number(effectiveSnapshot.textDecorationOffset)) ? Math.max(Number(effectiveSnapshot.textDecorationOffset), 0) : undefined,
    textDecorationSkipInk: effectiveSnapshot.textDecorationSkipInk !== false,
    textDecorationColor: String(effectiveSnapshot.textDecorationColor || '').trim() || undefined,
    textListStyle: String(effectiveSnapshot.textListStyle || 'NONE').trim().toUpperCase() || 'NONE',
    textVerticalTrim: String(effectiveSnapshot.textVerticalTrim || 'OFF').trim().toUpperCase() || 'OFF',
    textTruncateEnabled: effectiveSnapshot.textTruncateEnabled === true,
    // Leave uncategorized text automatic. A fabricated LTR value would
    // suppress first-strong detection as soon as the user starts typing.
    paragraphDirection: String(effectiveSnapshot.paragraphDirection || effectiveSnapshot.textDirection || 'AUTO').trim().toUpperCase() || 'AUTO',
    paragraphIndent: Number.isFinite(Number(effectiveSnapshot.paragraphIndent)) ? Number(effectiveSnapshot.paragraphIndent) : 0,
    paragraphSpacing: Number.isFinite(Number(effectiveSnapshot.paragraphSpacing)) ? Number(effectiveSnapshot.paragraphSpacing) : 0,
    fills: Array.isArray(effectiveSnapshot.fills)
      ? clonePortableValue(effectiveSnapshot.fills)
      : clonePortableValue(options.fallbackFills || []),
  };
  if (patch.lineHeightUnit === 'PERCENT') {
    patch.lineHeightPercent = lineHeightPercent;
  } else if (patch.lineHeightUnit === 'PIXELS') {
    patch.lineHeight = lineHeightPx;
  }
  if (keepStyleRef && effectiveSnapshot.textStyleRef) {
    patch.textStyleRef = clonePortableValue(effectiveSnapshot.textStyleRef);
    patch.textStyleName = String(effectiveSnapshot.textStyleName || effectiveSnapshot.styleName || '').trim();
    patch.styleName = patch.textStyleName;
  } else {
    patch.textStyleRef = null;
    patch.textStyleName = '';
    patch.styleName = '';
  }
  return patch;
}

export function nativeTextLineHeightPx(fontSize = NATIVE_TEXT_TOOL_DEFAULTS.fontSize, lineHeightPercent = NATIVE_TEXT_TOOL_DEFAULTS.lineHeightPercent) {
  const safeFontSize = Math.max(Number(fontSize) || NATIVE_TEXT_TOOL_DEFAULTS.fontSize, 1);
  const safePercent = Math.max(Number(lineHeightPercent) || NATIVE_TEXT_TOOL_DEFAULTS.lineHeightPercent, 1);
  return (safeFontSize * safePercent) / 100;
}

const textHardBreak = /\r\n|[\n\r\u2028\u2029]/;
const textSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

function textGraphemes(text) {
  if (!textSegmenter || /^[\x00-\x7f]*$/.test(text)) return Array.from(text);
  return Array.from(textSegmenter.segment(text), entry => entry.segment);
}

function textTracking(text, spacing) {
  if (!spacing) return 0;
  return Math.max(textGraphemes(text).length - 1, 0) * spacing;
}

export function nativeTextAutoSizeMetrics(options = {}) {
  const text = String(options.text || '');
  const fontSize = Math.max(Number(options.fontSize) || NATIVE_TEXT_TOOL_DEFAULTS.fontSize, 1);
  const lineHeightPx = Math.max(
    Number(options.lineHeightPx) || nativeTextLineHeightPx(fontSize),
    1,
  );
  const letterSpacingPx = Number(options.letterSpacingPx) || 0;
  const lines = text.split(textHardBreak);
  const measureLine = typeof options.measureLine === 'function'
    ? options.measureLine
    : (line) => Math.max(String(line || ' ').length, 1) * fontSize * 0.5;
  const measuredWidth = lines.reduce((widest, line) => {
    const label = line || ' ';
    const baseWidth = Math.max(Number(measureLine(label)) || 0, 0);
    return Math.max(widest, baseWidth + textTracking(label, letterSpacingPx));
  }, 0);
  return {
    width: Math.max(measuredWidth, 1),
    height: Math.max(lines.length, 1) * lineHeightPx,
    lineHeightPx,
    lineCount: Math.max(lines.length, 1),
  };
}

export function nativeTextCalibratedAutoWidth(options = {}) {
  const text = String(options.text || '');
  const measuredWidth = Math.max(Number(options.measuredWidth) || 0, 1);
  const sourceText = typeof options.sourceText === 'string' ? options.sourceText : null;
  const sourceWidth = Number(options.sourceWidth);
  const sourceLineWidth = Number(options.sourceLineWidth);
  const sourceMeasuredWidth = Number(options.sourceMeasuredWidth);
  if (options.nativeCreated === true) {
    return Math.max(Math.round(measuredWidth), 1);
  }
  if (!sourceText || !Number.isFinite(sourceWidth) || sourceWidth <= 0) {
    return options.applyFigmaGuardWithoutBaseline === true
      ? Math.ceil(measuredWidth + 1)
      : measuredWidth;
  }
  // A hard break or a shorter second line changes height only. The
  // imported line already includes any shaping guard it needs.
  if (text === sourceText || (
    Math.abs(measuredWidth - sourceMeasuredWidth) < 0.001
    && text.split(textHardBreak).includes(sourceText)
  )) {
    return sourceWidth;
  }

  const calibratedSourceWidth = Number.isFinite(sourceLineWidth) && sourceLineWidth > 0
    ? sourceLineWidth
    : sourceWidth;
  const calibration = Number.isFinite(sourceMeasuredWidth) && sourceMeasuredWidth > 0
    ? Math.min(Math.max(calibratedSourceWidth / sourceMeasuredWidth, 0.92), 1.08)
    : 1;
  // Direct text edits keep the one-pixel shaping guard that prevents a final
  // glyph from clipping. Decoded variable-mode siblings use ordinary integer
  // line-box rounding, while restoring the decoded source remains exact.
  return Math.ceil(
    (measuredWidth * calibration)
    + (options.decodedModeChange === true ? 0 : 1),
  );
}

const TEXT_WIDTH_METRIC_FIELDS = Object.freeze([
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'letterSpacing',
  'letterSpacingUnit',
  'textCase',
  'textAutoResize',
  'fontVariationSettings',
]);

function portableMetricValue(value) {
  if (value === undefined) {
    return null;
  }
  if (value && typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch (error) {
      return String(value);
    }
  }
  return value;
}

function normalizedTextMetricBaseline(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const sourceWidth = Number(value.sourceWidth);
  if (!Number.isFinite(sourceWidth) || sourceWidth <= 0) {
    return null;
  }
  return {
    sourceText: String(value.sourceText || ''),
    sourceWidth,
    sourceLineWidth: Number(value.sourceLineWidth) || 0,
  };
}

export function nativeTextMetricMutationPlan(sourceNode = {}, draftNode = {}) {
  const metricChanged = TEXT_WIDTH_METRIC_FIELDS.some((field) => (
    portableMetricValue(sourceNode?.[field]) !== portableMetricValue(draftNode?.[field])
  ));
  if (metricChanged) {
    return {
      metricBaseline: null,
      resetBaseline: true,
    };
  }
  const existingBaseline = normalizedTextMetricBaseline(sourceNode?.textMetricBaseline);
  const sourceText = typeof sourceNode?.text === 'string'
    ? sourceNode.text
    : String(sourceNode?.characters || '');
  return {
    metricBaseline: existingBaseline || {
      sourceText,
      sourceWidth: Number(sourceNode?.width) || Number(sourceNode?.localWidth) || 0,
      sourceLineWidth: sourceText.includes('\n') ? 0 : (Number(sourceNode?.textLineWidth) || 0),
    },
    resetBaseline: false,
  };
}

export function nativeTextInspectorMutationResult(sourceNode = {}, draftNode = {}, options = {}) {
  let metricSourceNode = sourceNode;
  if (!normalizedTextMetricBaseline(sourceNode?.textMetricBaseline) && options.fallbackSourceNode) {
    const fallbackPlan = nativeTextMetricMutationPlan(options.fallbackSourceNode, sourceNode);
    if (!fallbackPlan.resetBaseline && fallbackPlan.metricBaseline) {
      metricSourceNode = {
        ...sourceNode,
        textMetricBaseline: fallbackPlan.metricBaseline,
      };
    }
  }
  const plan = nativeTextMetricMutationPlan(metricSourceNode, draftNode);
  const resizeNode = typeof options.resizeNode === 'function'
    ? options.resizeNode
    : (node) => node;
  const resized = resizeNode(draftNode, {
    metricBaseline: plan.metricBaseline,
    applyFigmaGuardWithoutBaseline: plan.resetBaseline,
  }) || draftNode;
  const textContent = typeof options.textContent === 'function'
    ? options.textContent(resized)
    : (typeof resized?.text === 'string' ? resized.text : String(resized?.characters || ''));
  const metricBaseline = plan.resetBaseline
    ? {
        sourceText: String(textContent || ''),
        sourceWidth: Number(resized?.width) || Number(resized?.localWidth) || 0,
        sourceLineWidth: 0,
      }
    : plan.metricBaseline;
  return {
    ...resized,
    textMetricBaseline: metricBaseline,
  };
}

export function normalizeTextAutoResizeMode(value, fallback = 'WIDTH_AND_HEIGHT') {
  const normalized = String(value || '').trim().toUpperCase();
  if (normalized === 'AUTO_HEIGHT') {
    return 'HEIGHT';
  }
  return ['WIDTH_AND_HEIGHT', 'HEIGHT', 'NONE'].includes(normalized)
    ? normalized
    : fallback;
}

function nativeTextMeasuredWidth(label, options) {
  const text = String(label || ' ');
  const fontSize = Math.max(Number(options.fontSize) || NATIVE_TEXT_TOOL_DEFAULTS.fontSize, 1);
  const letterSpacingPx = Number(options.letterSpacingPx) || 0;
  const measureLine = typeof options.measureLine === 'function'
    ? options.measureLine
    : (line) => Math.max(String(line || ' ').length, 1) * fontSize * 0.5;
  return Math.max(Number(measureLine(text)) || 0, 0)
    + textTracking(text, letterSpacingPx);
}

// Use the same break opportunities for sizing, canvas paint and the inline
// preview. The caller supplies its calibrated measurement in world pixels.
export function nativeTextWrappedLines(text, width, measureWidth) {
  const maxWidth = Math.max(Number(width) || 1, 1);
  const lines = [];
  for (const paragraph of String(text || '').split(textHardBreak)) {
    const tokens = paragraph.split(/(\s+)|(?<=-)/).filter(Boolean);
    let current = '';
    for (const token of tokens) {
      const candidate = current + token;
      // pre-wrap hangs trailing spaces. Wait for the next word before
      // deciding whether to advance, including at the end of a paragraph.
      if (/^\s+$/.test(token) || measureWidth(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current.trimEnd());
        current = token;
        if (measureWidth(token) <= maxWidth) continue;
      }
      // A pasted URL may span thousands of graphemes. Bracket each
      // break by doubling, then refine without measuring every prefix.
      const offsets = [0];
      for (const glyph of textGraphemes(token)) {
        offsets.push(offsets[offsets.length - 1] + glyph.length);
      }
      const count = offsets.length - 1;
      for (let start = 0; start < count;) {
        const fragment = end => token.slice(offsets[start], offsets[end]);
        // Even when a single glyph is too wide, keep the cluster intact.
        let end = start + 1;
        let upper = Math.min(start + 2, count);
        while (end < upper && measureWidth(fragment(upper)) <= maxWidth) {
          end = upper;
          upper = Math.min(start + 2 * (end - start), count);
        }
        while (upper - end > 1) {
          const mid = Math.floor((upper + end) / 2);
          if (measureWidth(fragment(mid)) <= maxWidth) end = mid;
          else upper = mid;
        }
        current = fragment(end);
        if (end < count) lines.push(current);
        start = end;
      }
    }
    lines.push(current.trimEnd());
  }
  return lines;
}

export function nativeTextResizeMetrics(options = {}) {
  const mode = normalizeTextAutoResizeMode(options.mode);
  const autoMetrics = nativeTextAutoSizeMetrics(options);
  if (mode === 'WIDTH_AND_HEIGHT') {
    return {
      ...autoMetrics,
      mode,
    };
  }
  const width = Math.max(Number(options.width) || 1, 1);
  const height = Math.max(Number(options.height) || autoMetrics.lineHeightPx, 1);
  const lineCount = nativeTextWrappedLines(options.text, width, line => nativeTextMeasuredWidth(line, options)).length;
  return {
    width,
    height: mode === 'HEIGHT'
      ? Math.max(lineCount * autoMetrics.lineHeightPx, autoMetrics.lineHeightPx)
      : height,
    lineHeightPx: autoMetrics.lineHeightPx,
    lineCount,
    mode,
  };
}

export function nativeTextCreationSpecFromGesture(options = {}) {
  const startX = Number(options.startX) || 0;
  const startY = Number(options.startY) || 0;
  const endX = Number.isFinite(Number(options.endX)) ? Number(options.endX) : startX;
  const endY = Number.isFinite(Number(options.endY)) ? Number(options.endY) : startY;
  const x = Math.min(startX, endX);
  const y = Math.min(startY, endY);
  const width = Math.abs(endX - startX);
  const height = Math.abs(endY - startY);
  const clientDistance = Math.hypot(
    (Number(options.endClientX) || 0) - (Number(options.startClientX) || 0),
    (Number(options.endClientY) || 0) - (Number(options.startClientY) || 0),
  );
  const threshold = Math.max(Number(options.dragThreshold) || 0, 0);
  const dragCreated = clientDistance >= threshold && width >= 1 && height >= 1;
  return dragCreated
    ? {
        dragCreated: true,
        worldX: x,
        worldY: y,
        width,
        height,
        textAutoResize: 'NONE',
        initialText: '',
        selectAllOnOpen: false,
      }
    : {
        dragCreated: false,
        worldX: startX,
      worldY: startY,
      textAutoResize: 'WIDTH_AND_HEIGHT',
      initialText: '',
      selectAllOnOpen: false,
      };
}

// A Persian keyboard emits ظ for KeyZ. Use the physical key for
// non-Latin layouts while keeping letter mappings on QWERTZ and Dvorak.
export function nativeTextEditorShortcutKey(event = {}) {
  const key = String(event.key || '').toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && /^Key[A-Z]$/.test(event.code)
      && (key === 'unidentified' || !key || /^[^\x00-\x7F]$/u.test(key))) {
    return event.code.slice(3).toLowerCase();
  }
  return key;
}

export function nativeTextEditorTerminalAction(event = {}) {
  // During IME composition, Escape belongs to the candidate window and
  // primary+Enter can be part of the composition confirmation sequence.
  // Keep both away from the editor's commit/exit lifecycle until composition
  // has ended. Some browser/IME pairs expose only the legacy 229 keyCode.
  if (event.isComposing === true || Number(event.keyCode) === 229) {
    return '';
  }
  if (String(event.key || '') === 'Escape') {
    return 'escape';
  }
  if (
    (event.metaKey === true || event.ctrlKey === true)
    && String(event.key || '') === 'Enter'
  ) {
    return 'commit';
  }
  return '';
}

export function nativeTextPointerTarget(options = {}) {
  const domLocalObject = options.domLocalObject;
  const hitLocalObject = options.hitLocalObject;
  const topLocalObject = domLocalObject?.id ? domLocalObject : hitLocalObject?.id ? hitLocalObject : null;
  if (topLocalObject) {
    if (String(topLocalObject.kind || '').toLowerCase() === 'text') {
      return {
        kind: 'local',
        id: topLocalObject.id,
        object: topLocalObject,
      };
    }
    // A painted local object is above the imported document scene. Do not
    // tunnel through that owner to edit an imported Text node underneath.
    return { kind: 'create' };
  }

  const documentTextNode = options.documentTextNode;
  if (documentTextNode?.id && String(documentTextNode.type || '').toUpperCase() === 'TEXT') {
    return {
      kind: 'document',
      id: documentTextNode.id,
      node: documentTextNode,
    };
  }

  return { kind: 'create' };
}
