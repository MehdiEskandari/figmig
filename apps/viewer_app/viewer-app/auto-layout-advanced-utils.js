function token(value) {
  return String(value || '').trim().toUpperCase();
}

export function autoLayoutIsActive(record) {
  const mode = token(record?.layoutMode || record?.stackMode);
  return mode === 'HORIZONTAL' || mode === 'VERTICAL' || mode === 'WRAP' || mode === 'GRID';
}

export function autoLayoutCanvasStacking(record) {
  const value = token(record?.layoutCanvasStacking || record?.canvasStacking);
  if (value === 'FIRST_ON_TOP' || value === 'FIRST') return 'FIRST_ON_TOP';
  if (value === 'LAST_ON_TOP' || value === 'LAST') return 'LAST_ON_TOP';
  return record?.itemReverseZIndex === true ? 'FIRST_ON_TOP' : 'LAST_ON_TOP';
}

export function autoLayoutUsesFirstOnTop(record) {
  return autoLayoutIsActive(record) && autoLayoutCanvasStacking(record) === 'FIRST_ON_TOP';
}

export function autoLayoutStrokesIncluded(record) {
  return record?.layoutStrokesIncluded === true
    || record?.strokesIncludedInLayout === true
    || record?.includeStrokesInLayout === true;
}

export function autoLayoutTextBaselineEnabled(record) {
  return record?.layoutAlignTextBaseline === true
    || record?.alignTextBaseline === true
    || token(record?.textBaselineAlignment) === 'ENABLED';
}

export function autoLayoutStrokeOutsets(record) {
  const empty = { top: 0, right: 0, bottom: 0, left: 0 };
  const hasVisibleStroke = Array.isArray(record?.strokes) && record.strokes.some((paint) => (
    paint && paint.visible !== false && Number(paint.opacity ?? 1) > 0
  ));
  if (!hasVisibleStroke) return empty;
  const baseWeight = Math.max(Number(record?.strokeWeight) || 0, 0);
  const sideWeight = (side) => {
    const value = Number(record?.[`stroke${side}Weight`]);
    return Number.isFinite(value) ? Math.max(value, 0) : baseWeight;
  };
  const align = token(record?.strokeAlign || record?.strokeAlignment || 'CENTER');
  const factor = align === 'INSIDE' ? 0 : align === 'OUTSIDE' ? 1 : 0.5;
  const outsets = {
    top: sideWeight('Top') * factor,
    right: sideWeight('Right') * factor,
    bottom: sideWeight('Bottom') * factor,
    left: sideWeight('Left') * factor,
  };
  const recordType = token(record?.type || record?.kind);
  const strokeCap = token(record?.strokeCap || record?.strokeLineCap || 'NONE');
  const capExtendsPath = ['ROUND', 'SQUARE', 'TRIANGLE', 'ARROW_LINES', 'ARROW_EQUILATERAL'].includes(strokeCap);
  if ((recordType === 'LINE' || recordType === 'ARROW') && !capExtendsPath) {
    if (Number(record?.height) === 0 && Number(record?.width) !== 0) {
      outsets.left = 0;
      outsets.right = 0;
    } else if (Number(record?.width) === 0 && Number(record?.height) !== 0) {
      outsets.top = 0;
      outsets.bottom = 0;
    }
  }
  return outsets;
}

export function autoLayoutParentConsumesChildMutation(parentRecord, mutationKind) {
  if (!autoLayoutIsActive(parentRecord)) return false;
  if (mutationKind === 'stroke') return autoLayoutStrokesIncluded(parentRecord);
  const mode = token(parentRecord?.layoutMode || parentRecord?.stackMode);
  return mutationKind === 'typography'
    && (mode === 'HORIZONTAL' || mode === 'WRAP')
    && autoLayoutTextBaselineEnabled(parentRecord);
}

export function autoLayoutPaintChildKeys(record, childKeys) {
  const keys = Array.isArray(childKeys) ? childKeys : [];
  return autoLayoutUsesFirstOnTop(record) ? keys.slice().reverse() : keys;
}
