import { normalizeGridTracksForNode } from './grid-track-utils.js';
import {
  autoLayoutStrokeOutsets,
  autoLayoutStrokesIncluded,
  autoLayoutTextBaselineEnabled,
} from './auto-layout-advanced-utils.js';

const EPSILON = 0.001;

function number(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function positive(value, fallback = 1) {
  return Math.max(number(value, fallback), 1);
}

function token(value) {
  return String(value || '').trim().toUpperCase();
}

function normalizeMode(value) {
  const valueToken = token(value);
  if (valueToken === 'VERTICAL') return 'VERTICAL';
  if (valueToken === 'HORIZONTAL' || valueToken === 'WRAP' || valueToken === 'GRID') return 'HORIZONTAL';
  return '';
}

function normalizeAlign(value, fallback = 'MIN') {
  const valueToken = token(value);
  if (valueToken === 'START' || valueToken === 'TOP' || valueToken === 'LEFT') return 'MIN';
  if (valueToken === 'END' || valueToken === 'BOTTOM' || valueToken === 'RIGHT') return 'MAX';
  if (valueToken === 'MIDDLE') return 'CENTER';
  if (valueToken === 'SPACE_EVENLY') return 'SPACE_BETWEEN';
  if (valueToken === 'SPACE_BETWEEN' || valueToken === 'BASELINE' || valueToken === 'STRETCH') return valueToken;
  if (valueToken === 'MIN' || valueToken === 'CENTER' || valueToken === 'MAX') return valueToken;
  return fallback;
}

export function normalizeAutoLayoutSizing(value) {
  const valueToken = token(value);
  if (['HUG', 'HUG_CONTENT', 'HUG_CONTENTS', 'AUTO', 'MIN', 'RESIZE_TO_FIT', 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'].includes(valueToken)) {
    return 'HUG';
  }
  if (['FILL', 'FILL_CONTAINER', 'STRETCH', 'MAX'].includes(valueToken)) {
    return 'FILL';
  }
  return 'FIXED';
}

export function materializeInferredHugSizingForReflow(source, draft, inferredHug = {}) {
  if (!source || !draft) return draft;
  let next = draft;
  [
    ['width', 'layoutSizingHorizontal'],
    ['height', 'layoutSizingVertical'],
  ].forEach(([axis, property]) => {
    if (
      inferredHug[axis] !== true
      || draft[property] !== source[property]
      || token(draft[property])
    ) {
      return;
    }
    if (next === draft) next = { ...draft };
    next[property] = 'HUG';
  });
  return next;
}

export function resolveAutoLayoutSpec(record, override = null) {
  if (!record) return null;
  const source = override || record;
  const rawMode = token(source.layoutMode || source.stackMode || record.layoutMode || record.stackMode);
  const mode = normalizeMode(rawMode);
  const wrap = token(source.layoutWrap || source.layoutWrapMode || record.layoutWrap || record.layoutWrapMode || rawMode) === 'WRAP';
  if (!mode) return null;
  const vertical = mode === 'VERTICAL';
  const primarySizing = source.primarySizing || source.primaryAxisSizingMode || record.primaryAxisSizingMode;
  const counterSizing = source.counterSizing || source.counterAxisSizingMode || record.counterAxisSizingMode;
  const widthSizing = source.widthSizing || source.layoutSizingHorizontal || record.layoutSizingHorizontal || (vertical ? counterSizing : primarySizing);
  const heightSizing = source.heightSizing || source.layoutSizingVertical || record.layoutSizingVertical || (vertical ? primarySizing : counterSizing);
  const padding = source.padding || {};
  const itemSpacing = number(source.itemSpacing ?? source.primaryAxisSpacing ?? record.itemSpacing ?? record.primaryAxisSpacing);
  const rawCounterSpacing = source.counterSpacing ?? source.counterAxisSpacing ?? record.counterAxisSpacing;
  const gridRecord = { ...record, ...source };
  const gridColumnTrackSize = number(source.gridColumnTrackSize ?? record.gridColumnTrackSize, 0) > 0
    ? number(source.gridColumnTrackSize ?? record.gridColumnTrackSize)
    : null;
  const gridRowTrackSize = number(source.gridRowTrackSize ?? record.gridRowTrackSize, 0) > 0
    ? number(source.gridRowTrackSize ?? record.gridRowTrackSize)
    : null;
  return {
    mode,
    wrap,
    grid: rawMode === 'GRID',
    gridColumnCount: Math.max(number(source.gridColumnCount ?? record.gridColumnCount, 1), 1),
    gridRowCount: number(source.gridRowCount ?? record.gridRowCount, 0) > 0 ? number(source.gridRowCount ?? record.gridRowCount) : null,
    gridAutoPosition: token(source.gridItemsPositioning ?? record.gridItemsPositioning) === 'MANUAL'
      ? false
      : token(source.gridItemsPositioning ?? record.gridItemsPositioning) === 'ROW_AUTO_FLOW'
        ? true
        : (source.gridAutoPosition ?? record.gridAutoPosition) !== false,
    gridColumnTrackSize,
    gridRowTrackSize,
    ...(rawMode === 'GRID' ? {
      gridColumnTracks: normalizeGridTracksForNode(gridRecord, 'column', { resolvedSize: gridColumnTrackSize || 0 }),
      gridRowTracks: normalizeGridTracksForNode(gridRecord, 'row', { resolvedSize: gridRowTrackSize || 0 }),
    } : {}),
    widthSizing: normalizeAutoLayoutSizing(widthSizing),
    heightSizing: normalizeAutoLayoutSizing(heightSizing),
    primaryAlign: normalizeAlign(source.primaryAxisAlign || source.primaryAxisAlignItems || source.primaryAxisAlignment || source.stackPrimaryAlignItems || record.primaryAxisAlignItems || record.primaryAxisAlignment || record.stackPrimaryAlignItems, 'MIN'),
    counterAlign: normalizeAlign(source.counterAxisAlign || source.counterAxisAlignItems || source.counterAxisAlignment || source.stackCounterAlignItems || record.counterAxisAlignItems || record.counterAxisAlignment || record.stackCounterAlignItems, 'MIN'),
    alignContent: normalizeAlign(source.alignContent || source.counterAxisAlignContent || record.alignContent || record.counterAxisAlignContent, 'MIN'),
    strokesIncluded: autoLayoutStrokesIncluded({ ...record, ...source }),
    textBaseline: autoLayoutTextBaselineEnabled({ ...record, ...source }),
    itemSpacing,
    counterSpacing: rawCounterSpacing == null ? (wrap ? itemSpacing : 0) : number(rawCounterSpacing),
    padding: {
      left: Math.max(number(padding.left ?? source.paddingLeft ?? record.paddingLeft ?? source.padding ?? record.padding), 0),
      right: Math.max(number(padding.right ?? source.paddingRight ?? record.paddingRight ?? source.padding ?? record.padding), 0),
      top: Math.max(number(padding.top ?? source.paddingTop ?? record.paddingTop ?? source.padding ?? record.padding), 0),
      bottom: Math.max(number(padding.bottom ?? source.paddingBottom ?? record.paddingBottom ?? source.padding ?? record.padding), 0),
    },
  };
}

function childSizing(record, axis, primaryAxis) {
  if (axis === primaryAxis && number(record?.layoutGrow) > 0) return 'FILL';
  if (axis !== primaryAxis && token(record?.layoutAlign) === 'STRETCH') return 'FILL';
  return normalizeAutoLayoutSizing(axis === 'width' ? record?.layoutSizingHorizontal : record?.layoutSizingVertical);
}

function childLimit(record, axis, kind, fallback) {
  const suffix = axis === 'width' ? 'Width' : 'Height';
  const value = record?.[`${kind}${suffix}`];
  if (value == null || value === '') return fallback;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function childAxisMinimum(record, axis) {
  const recordType = token(record?.type || record?.kind);
  return (recordType === 'LINE' || recordType === 'ARROW') && number(record?.[axis]) === 0 ? 0 : 1;
}

function intrinsicChildSize(record, axis) {
  return Math.max(number(record?.[axis]), childAxisMinimum(record, axis));
}

function intrinsicAutoLayoutContentSize(context, key, axis, visited = new Set()) {
  const record = context.get(key);
  const fallback = intrinsicChildSize(record, axis);
  if (!record || visited.has(key)) return fallback;
  const spec = resolveAutoLayoutSpec(record, context.resolveLayout(record, key));
  if (!spec || spec.grid) return fallback;
  const nextVisited = new Set(visited);
  nextVisited.add(key);
  const childKeys = context.childKeys(key).filter((childKey) => {
    const child = context.get(childKey);
    return child
      && context.isVisible(child, childKey)
      && token(child.layoutPositioning || child.positioning) !== 'ABSOLUTE';
  });
  if (!childKeys.length) return fallback;
  const vertical = spec.mode === 'VERTICAL';
  const primaryAxis = vertical ? 'height' : 'width';
  const axisIsPrimary = axis === primaryAxis;
  const paddingStart = axis === 'width' ? spec.padding.left : spec.padding.top;
  const paddingEnd = axis === 'width' ? spec.padding.right : spec.padding.bottom;
  const childSizes = childKeys.map((childKey) => {
    const child = context.get(childKey);
    const outsets = spec.strokesIncluded ? autoLayoutStrokeOutsets(child) : { top: 0, right: 0, bottom: 0, left: 0 };
    const outset = axis === 'width'
      ? outsets.left + outsets.right
      : outsets.top + outsets.bottom;
    return intrinsicAutoLayoutContentSize(context, childKey, axis, nextVisited) + outset;
  });
  const contentSize = axisIsPrimary
    ? childSizes.reduce((sum, size) => sum + size, 0) + spec.itemSpacing * Math.max(childSizes.length - 1, 0)
    : Math.max(...childSizes, 0);
  return clampChildSize(record, axis, contentSize + paddingStart + paddingEnd);
}

function clampChildSize(record, axis, value) {
  return Math.max(
    childLimit(record, axis, 'min', childAxisMinimum(record, axis)),
    Math.min(value, childLimit(record, axis, 'max', Number.POSITIVE_INFINITY)),
  );
}

function occupiedOutset(metric, axis) {
  return axis === metric.primaryAxis
    ? metric.primaryOutsetStart + metric.primaryOutsetEnd
    : metric.counterOutsetStart + metric.counterOutsetEnd;
}

function textBaselineOffset(record) {
  if (token(record?.type || record?.kind) !== 'TEXT') {
    return positive(record?.height);
  }
  const direct = Number(record?.textLineBaselineY);
  if (Number.isFinite(direct)) return Math.max(direct, 0);
  const ascent = Number(record?.textLineAscent);
  const top = Number(record?.textLineTop);
  if (Number.isFinite(ascent)) return Math.max(ascent + (Number.isFinite(top) ? top : 0), 0);
  return null;
}

function clampOccupiedChildSize(metric, axis, value) {
  const outsets = occupiedOutset(metric, axis);
  return clampChildSize(
    metric.record,
    axis,
    Math.max(value - outsets, childAxisMinimum(metric.record, axis)),
  ) + outsets;
}

function distributeFill(metrics, available, gap) {
  const gapTotal = gap * Math.max(metrics.length - 1, 0);
  const fixedTotal = metrics.reduce((sum, metric) => sum + (metric.primarySizing === 'FILL' ? 0 : metric.primary), 0);
  const fill = metrics.filter((metric) => metric.primarySizing === 'FILL');
  if (!fill.length) return;
  let remaining = Math.max(available - fixedTotal - gapTotal, 0);
  let unresolved = fill;
  while (unresolved.length) {
    // All shares in a pass must use the same available size. If some
    // children hit minima and others hit maxima, only freeze the bounds
    // that remain binding after redistribution.
    const totalWeight = unresolved.reduce((sum, metric) => sum + metric.grow, 0);
    let used = 0;
    for (const metric of unresolved) {
      metric.share = remaining * metric.grow / totalWeight;
      metric.primary = clampOccupiedChildSize(metric, metric.primaryAxis, metric.share);
      used += metric.primary;
    }
    if (Math.abs(used - remaining) <= EPSILON) break;
    const over = used > remaining;
    const next = unresolved.filter(metric => {
      if (over ? metric.primary <= metric.share : metric.primary >= metric.share) return true;
      remaining = Math.max(remaining - metric.primary, 0);
      return false;
    });
    if (next.length === unresolved.length) break;
    unresolved = next;
  }
}

function makeRuns(metrics, availablePrimary, gap, wrap) {
  if (!wrap || !Number.isFinite(availablePrimary)) return [metrics.slice()];
  const runs = [];
  let run = [];
  let size = 0;
  metrics.forEach((metric) => {
    const nextSize = run.length ? size + gap + metric.primary : metric.primary;
    if (run.length && nextSize > availablePrimary + EPSILON) {
      runs.push(run);
      run = [metric];
      size = metric.primary;
    } else {
      run.push(metric);
      size = nextSize;
    }
  });
  if (run.length || !runs.length) runs.push(run);
  return runs;
}

function gridPositiveInteger(value, fallback = 1) {
  const numeric = Math.floor(number(value, fallback));
  return Math.max(numeric, 1);
}

function gridAnchorIndex(value) {
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric >= 0 ? numeric : null;
}

function buildGridPlacements(metrics, spec) {
  const columnCount = gridPositiveInteger(spec.gridColumnCount);
  const occupied = [];
  const placements = new Map();
  const canOccupy = (rowIndex, columnIndex, rowSpan, columnSpan) => {
    if (columnIndex < 0 || columnIndex + columnSpan > columnCount) return false;
    for (let row = rowIndex; row < rowIndex + rowSpan; row += 1) {
      for (let column = columnIndex; column < columnIndex + columnSpan; column += 1) {
        if (occupied[row]?.[column]) return false;
      }
    }
    return true;
  };
  const occupy = (placement) => {
    for (let row = placement.rowIndex; row < placement.rowIndex + placement.rowSpan; row += 1) {
      if (!occupied[row]) occupied[row] = [];
      for (let column = placement.columnIndex; column < placement.columnIndex + placement.columnSpan; column += 1) {
        occupied[row][column] = true;
      }
    }
  };
  const placementForMetric = (metric, rowIndex, columnIndex) => ({
    metric,
    rowIndex,
    columnIndex,
    rowSpan: gridPositiveInteger(metric.record?.gridRowSpan),
    columnSpan: Math.min(gridPositiveInteger(metric.record?.gridColumnSpan), columnCount),
  });

  if (!spec.gridAutoPosition) {
    metrics.forEach((metric) => {
      const rowIndex = gridAnchorIndex(metric.record?.gridRowAnchorIndex);
      const columnIndex = gridAnchorIndex(metric.record?.gridColumnAnchorIndex);
      if (rowIndex == null || columnIndex == null) return;
      const placement = placementForMetric(metric, rowIndex, Math.min(columnIndex, columnCount - 1));
      placement.columnSpan = Math.min(placement.columnSpan, columnCount - placement.columnIndex);
      placements.set(metric, placement);
      occupy(placement);
    });
  }

  let searchIndex = 0;
  metrics.forEach((metric) => {
    if (placements.has(metric)) return;
    const candidate = placementForMetric(metric, 0, 0);
    for (let index = spec.gridAutoPosition ? searchIndex : 0; ; index += 1) {
      const rowIndex = Math.floor(index / columnCount);
      const columnIndex = index % columnCount;
      if (!canOccupy(rowIndex, columnIndex, candidate.rowSpan, candidate.columnSpan)) continue;
      candidate.rowIndex = rowIndex;
      candidate.columnIndex = columnIndex;
      placements.set(metric, candidate);
      occupy(candidate);
      if (spec.gridAutoPosition) searchIndex = index + 1;
      break;
    }
  });

  return metrics.map((metric) => placements.get(metric));
}

function makeGridRuns(placements) {
  const rowCount = Math.max(
    ...placements.map((placement) => placement.rowIndex + placement.rowSpan),
    1,
  );
  const runs = Array.from({ length: rowCount }, () => []);
  placements.forEach((placement) => {
    runs[placement.rowIndex].push(placement.metric);
  });
  return runs;
}

function gridTrackAt(tracks, index, axis, fallbackResolvedSize = 0) {
  const track = tracks[index];
  if (track) return track;
  return {
    id: `grid-${axis}-${index + 1}`,
    axis,
    mode: axis === 'column' ? 'FILL' : 'HUG',
    value: axis === 'column' ? 1 : fallbackResolvedSize,
    resolvedSize: fallbackResolvedSize,
  };
}

function resolveGridTrackSizes(tracks, intrinsicSizes, available, gap, parentSizingMode, axis, fallbackResolvedSize = 0) {
  const count = intrinsicSizes.length;
  const normalizedTracks = Array.from({ length: count }, (_, index) => gridTrackAt(tracks, index, axis, fallbackResolvedSize));
  const sizes = normalizedTracks.map((track, index) => {
    const mode = token(track.mode);
    const intrinsic = Math.max(number(intrinsicSizes[index]), 0);
    if (mode === 'FIXED') return Math.max(number(track.value, track.resolvedSize), 1);
    if (mode === 'HUG') return Math.max(intrinsic, number(track.value ?? track.resolvedSize), 1);
    return 0;
  });
  const fillIndices = normalizedTracks
    .map((track, index) => token(track.mode) === 'FILL' ? index : -1)
    .filter((index) => index >= 0);
  if (fillIndices.length) {
    const fixedTotal = sizes.reduce((sum, size) => sum + size, 0);
    const gapTotal = gap * Math.max(count - 1, 0);
    const canFillAvailable = parentSizingMode !== 'HUG' && Number.isFinite(available);
    const remaining = canFillAvailable ? Math.max(available - fixedTotal - gapTotal, fillIndices.length) : null;
    const totalWeight = fillIndices.reduce((sum, index) => sum + Math.max(number(normalizedTracks[index].value, 1), 0.001), 0);
    fillIndices.forEach((index) => {
      const track = normalizedTracks[index];
      const intrinsic = Math.max(number(intrinsicSizes[index]), 1);
      const resolved = Math.max(number(track.resolvedSize, fallbackResolvedSize), intrinsic);
      sizes[index] = remaining == null
        ? resolved
        : Math.max(remaining * (Math.max(number(track.value, 1), 0.001) / totalWeight), 1);
    });
  }
  return { tracks: normalizedTracks, sizes };
}

function buildGridLayout(metrics, placements, runs, spec, availablePrimary, availableCounter, primaryMode, counterMode) {
  const columnCount = Math.max(Math.floor(number(spec.gridColumnCount, 1)), 1);
  const rowCount = Math.max(
    runs.length,
    ...placements.map((placement) => placement.rowIndex + placement.rowSpan),
    Math.floor(number(spec.gridRowCount, 0)),
    spec.gridRowTracks?.length || 0,
    1,
  );
  const columnIntrinsic = Array.from({ length: columnCount }, () => 0);
  const rowIntrinsic = Array.from({ length: rowCount }, () => 0);
  placements.forEach((placement) => {
    const primaryContribution = Math.max(
      (number(placement.metric.intrinsicPrimary ?? placement.metric.primary) - (spec.itemSpacing * Math.max(placement.columnSpan - 1, 0))) / placement.columnSpan,
      0,
    );
    const counterContribution = Math.max(
      (number(placement.metric.intrinsicCounter ?? placement.metric.counter) - (spec.counterSpacing * Math.max(placement.rowSpan - 1, 0))) / placement.rowSpan,
      0,
    );
    for (let column = placement.columnIndex; column < placement.columnIndex + placement.columnSpan; column += 1) {
      columnIntrinsic[column] = Math.max(columnIntrinsic[column], primaryContribution);
    }
    for (let row = placement.rowIndex; row < placement.rowIndex + placement.rowSpan; row += 1) {
      rowIntrinsic[row] = Math.max(rowIntrinsic[row], counterContribution);
    }
  });
  const columns = resolveGridTrackSizes(
    spec.gridColumnTracks || [],
    columnIntrinsic,
    availablePrimary,
    spec.itemSpacing,
    primaryMode,
    'column',
    spec.gridColumnTrackSize || 0,
  );
  const rows = resolveGridTrackSizes(
    spec.gridRowTracks || [],
    rowIntrinsic,
    availableCounter,
    spec.counterSpacing,
    counterMode,
    'row',
    spec.gridRowTrackSize || 0,
  );
  const columnOffsets = [];
  const rowOffsets = [];
  let cursor = 0;
  columns.sizes.forEach((size, index) => {
    columnOffsets.push(cursor);
    cursor += size + (index < columns.sizes.length - 1 ? spec.itemSpacing : 0);
  });
  const contentPrimary = cursor;
  cursor = 0;
  rows.sizes.forEach((size, index) => {
    rowOffsets.push(cursor);
    cursor += size + (index < rows.sizes.length - 1 ? spec.counterSpacing : 0);
  });
  const contentCounter = cursor;
  return {
    columnCount,
    rowCount,
    columnTracks: columns.tracks,
    rowTracks: rows.tracks,
    columnSizes: columns.sizes,
    rowSizes: rows.sizes,
    columnOffsets,
    rowOffsets,
    contentPrimary,
    contentCounter,
    placements,
  };
}

function runPrimarySize(run, gap) {
  return run.reduce((sum, metric) => sum + metric.primary, 0) + gap * Math.max(run.length - 1, 0);
}

function translatedMatrix(matrix, dx, dy) {
  if (!matrix || typeof matrix !== 'object' || Array.isArray(matrix)) return matrix;
  const next = { ...matrix };
  if (Number.isFinite(Number(next.m02))) next.m02 = number(next.m02) + dx;
  if (Number.isFinite(Number(next.m12))) next.m12 = number(next.m12) + dy;
  return next;
}

function translateBranch(context, key, dx, dy, visited = new Set(), branchRoot = true) {
  if ((!dx && !dy) || !key || visited.has(key)) return;
  visited.add(key);
  const record = context.ensure(key);
  if (!record) return;
  record.x = context.round(number(record.x) + dx);
  record.y = context.round(number(record.y) + dy);
  if (record.absoluteTransform) {
    record.absoluteTransform = translatedMatrix(record.absoluteTransform, dx, dy);
  }
  if (branchRoot && record.localTransform) {
    record.localTransform = translatedMatrix(record.localTransform, dx, dy);
  }
  if (branchRoot && record.transform) {
    record.transform = translatedMatrix(record.transform, dx, dy);
  }
  context.childKeys(key).forEach((childKey) => translateBranch(context, childKey, dx, dy, visited, false));
}

function reflowNode(context, key, depth = 0) {
  if (!key || depth > 32) return;
  let record = context.get(key);
  if (!record) return;
  let spec = resolveAutoLayoutSpec(record, context.resolveLayout(record, key));
  if (!spec) return;
  if (spec.grid && !context.hasGridDefinition(record, key)) {
    context.diagnostics.push({ key, code: 'grid-definition-missing' });
  }

  const participantKeys = context.childKeys(key).filter((childKey) => {
    const child = context.get(childKey);
    return child && context.isVisible(child, childKey) && token(child.layoutPositioning || child.positioning) !== 'ABSOLUTE';
  });
  if (context.reflowDescendants) {
    participantKeys.forEach((childKey) => reflowNode(context, childKey, depth + 1));
  }
  record = context.get(key);
  spec = resolveAutoLayoutSpec(record, context.resolveLayout(record, key));
  if (!record || !spec) return;

  const vertical = spec.mode === 'VERTICAL';
  const primaryAxis = vertical ? 'height' : 'width';
  const counterAxis = vertical ? 'width' : 'height';
  const primaryCoord = vertical ? 'y' : 'x';
  const counterCoord = vertical ? 'x' : 'y';
  const primaryPaddingStart = vertical ? spec.padding.top : spec.padding.left;
  const primaryPaddingEnd = vertical ? spec.padding.bottom : spec.padding.right;
  const counterPaddingStart = vertical ? spec.padding.left : spec.padding.top;
  const counterPaddingEnd = vertical ? spec.padding.right : spec.padding.bottom;
  // A nested frame can retain its intrinsic HUG metadata while its
  // parent owns that axis via grow or stretch. Don't undo the allocation
  // when laying out the nested frame's own children.
  const parent = record.parentId ? context.get(record.parentId) || context.getLayoutParent?.(record.parentId) : null;
  const parentLayout = parent && token(record.layoutPositioning || record.positioning) !== 'ABSOLUTE'
    ? resolveAutoLayoutSpec(parent, context.resolveLayout(parent, record.parentId)) : null;
  if (parentLayout) {
    const parentPrimaryAxis = parentLayout.mode === 'VERTICAL' ? 'height' : 'width';
    if (childSizing(record, 'width', parentPrimaryAxis) === 'FILL') spec.widthSizing = 'FILL';
    if (childSizing(record, 'height', parentPrimaryAxis) === 'FILL') spec.heightSizing = 'FILL';
  }
  const primaryMode = vertical ? spec.heightSizing : spec.widthSizing;
  const counterMode = vertical ? spec.widthSizing : spec.heightSizing;
  // Auto spacing replaces the stored packed gap. A previous manual gap
  // must not take space away from flexible items or force an early wrap.
  if (!spec.grid && spec.primaryAlign === 'SPACE_BETWEEN' && primaryMode !== 'HUG') spec.itemSpacing = 0;
  if (spec.wrap && !spec.grid && spec.alignContent === 'SPACE_BETWEEN' && counterMode !== 'HUG') spec.counterSpacing = 0;
  let parentPrimary = clampChildSize(record, primaryAxis, positive(record[primaryAxis]));
  let parentCounter = clampChildSize(record, counterAxis, positive(record[counterAxis]));
  let signedAvailableCounter = parentCounter - counterPaddingStart - counterPaddingEnd;
  let availablePrimary = Math.max(parentPrimary - primaryPaddingStart - primaryPaddingEnd, 0);
  let availableCounter = Math.max(signedAvailableCounter, 0);
  const metrics = participantKeys.map((childKey) => {
    const child = context.get(childKey);
    const outsets = spec.strokesIncluded ? autoLayoutStrokeOutsets(child) : { top: 0, right: 0, bottom: 0, left: 0 };
    const primaryOutsetStart = vertical ? outsets.top : outsets.left;
    const primaryOutsetEnd = vertical ? outsets.bottom : outsets.right;
    const counterOutsetStart = vertical ? outsets.left : outsets.top;
    const counterOutsetEnd = vertical ? outsets.right : outsets.bottom;
    const primarySizing = childSizing(child, primaryAxis, primaryAxis);
    const counterSizing = childSizing(child, counterAxis, primaryAxis);
    const primaryIntrinsic = clampChildSize(child, primaryAxis,
      primarySizing === 'FILL' && (primaryMode === 'HUG' || spec.grid || spec.wrap)
        ? intrinsicAutoLayoutContentSize(context, childKey, primaryAxis)
        : intrinsicChildSize(child, primaryAxis));
    const counterIntrinsic = clampChildSize(child, counterAxis,
      counterSizing === 'FILL' && (counterMode === 'HUG' || spec.grid || spec.wrap)
        ? intrinsicAutoLayoutContentSize(context, childKey, counterAxis)
        : intrinsicChildSize(child, counterAxis));
    return {
      key: childKey,
      record: child,
      primaryAxis,
      counterAxis,
      primary: primaryIntrinsic + primaryOutsetStart + primaryOutsetEnd,
      counter: counterIntrinsic + counterOutsetStart + counterOutsetEnd,
      intrinsicPrimary: primaryIntrinsic + primaryOutsetStart + primaryOutsetEnd,
      intrinsicCounter: counterIntrinsic + counterOutsetStart + counterOutsetEnd,
      primaryOutsetStart,
      primaryOutsetEnd,
      counterOutsetStart,
      counterOutsetEnd,
      primarySizing,
      counterSizing,
      grow: Math.max(number(child.layoutGrow, 1), 0) || 1,
      alignSelf: normalizeAlign(child.layoutAlign || child.stackChildAlignSelf, 'INHERIT'),
      gridPrimaryAlign: normalizeAlign(child.gridChildHorizontalAlign, 'INHERIT'),
      gridCounterAlign: normalizeAlign(child.gridChildVerticalAlign, 'INHERIT'),
      baselineOffset: vertical ? null : textBaselineOffset(child),
    };
  });

  const wrapAvailable = primaryMode === 'HUG'
    ? Math.max(childLimit(record, primaryAxis, 'max', Number.POSITIVE_INFINITY) - primaryPaddingStart - primaryPaddingEnd, 0)
    : availablePrimary;
  const gridPlacements = spec.grid ? buildGridPlacements(metrics, spec) : null;
  const runs = spec.grid
    ? makeGridRuns(gridPlacements)
    : makeRuns(metrics, wrapAvailable, spec.itemSpacing, spec.wrap);
  if (primaryMode !== 'HUG' && !spec.grid) {
    runs.forEach((run) => distributeFill(run, availablePrimary, spec.itemSpacing));
  }
  runs.forEach((run) => {
    run.primarySize = runPrimarySize(run, spec.itemSpacing);
    run.counterSize = run.length ? Math.max(...run.map((metric) => metric.counter)) : 0;
    const baselineMetrics = !vertical && !spec.grid && spec.textBaseline
      ? run.filter((metric) => Number.isFinite(metric.baselineOffset))
      : [];
    if (baselineMetrics.length > 1) {
      run.baseline = Math.max(...baselineMetrics.map((metric) => metric.counterOutsetStart + metric.baselineOffset));
      const baselineDescent = Math.max(...baselineMetrics.map((metric) => (
        metric.counter - metric.counterOutsetStart - metric.baselineOffset
      )));
      run.counterSize = Math.ceil(Math.max(run.counterSize, run.baseline + baselineDescent));
    } else {
      run.baseline = null;
    }
  });
  let contentPrimary = runs.length ? Math.max(...runs.map((run) => run.primarySize)) : 0;
  let contentCounter = runs.reduce((sum, run) => sum + run.counterSize, 0) + spec.counterSpacing * Math.max(runs.length - 1, 0);
  const gridLayout = spec.grid
    ? buildGridLayout(metrics, gridPlacements, runs, spec, availablePrimary, availableCounter, primaryMode, counterMode)
    : null;
  if (gridLayout) {
    contentPrimary = gridLayout.contentPrimary;
    contentCounter = gridLayout.contentCounter;
    runs.forEach((run, rowIndex) => {
      run.primarySize = contentPrimary;
      run.counterSize = gridLayout.rowSizes[rowIndex] || 0;
    });
  }
  if (primaryMode === 'HUG') parentPrimary = clampChildSize(record, primaryAxis, contentPrimary + primaryPaddingStart + primaryPaddingEnd);
  if (counterMode === 'HUG') parentCounter = clampChildSize(record, counterAxis, contentCounter + counterPaddingStart + counterPaddingEnd);
  record = context.ensure(key);
  record[primaryAxis] = context.round(Math.max(parentPrimary, 1));
  record[counterAxis] = context.round(Math.max(parentCounter, 1));
  if (gridLayout) {
    const explicitRowCount = number(spec.gridRowCount, 0) > 0
      ? Math.max(Math.floor(number(spec.gridRowCount, 0)), 1)
      : null;
    record.gridColumnTracks = gridLayout.columnTracks.map((track, index) => ({
      ...track,
      resolvedSize: context.round(gridLayout.columnSizes[index] || 0),
    }));
    const persistedRowTracks = explicitRowCount == null
      ? gridLayout.rowTracks
      : gridLayout.rowTracks.slice(0, explicitRowCount);
    record.gridRowTracks = persistedRowTracks.map((track, index) => ({
      ...track,
      resolvedSize: context.round(gridLayout.rowSizes[index] || 0),
    }));
    record.gridColumnTrackSize = record.gridColumnTracks[0]?.resolvedSize || 0;
    record.gridRowTrackSize = record.gridRowTracks[0]?.resolvedSize || 0;
  }
  availablePrimary = Math.max(parentPrimary - primaryPaddingStart - primaryPaddingEnd, 0);
  signedAvailableCounter = parentCounter - counterPaddingStart - counterPaddingEnd;
  availableCounter = Math.max(signedAvailableCounter, 0);

  if (!spec.grid && !spec.wrap && runs.length === 1) {
    runs[0].counterSize = availableCounter;
    contentCounter = availableCounter;
  }
  let runGap = spec.counterSpacing;
  let runCursor = counterPaddingStart;
  const remainingCounter = availableCounter - contentCounter;
  if (remainingCounter > EPSILON) {
    if (spec.alignContent === 'CENTER') runCursor += remainingCounter / 2;
    else if (spec.alignContent === 'MAX') runCursor += remainingCounter;
    else if (spec.alignContent === 'SPACE_BETWEEN' && runs.length > 1) {
      runGap = (availableCounter - runs.reduce((sum, run) => sum + run.counterSize, 0)) / (runs.length - 1);
    } else if (spec.alignContent === 'STRETCH' && runs.length) {
      const extra = remainingCounter / runs.length;
      runs.forEach((run) => { run.counterSize += extra; });
    }
  }

  const childLayouts = [];
  if (gridLayout) {
    gridLayout.placements.forEach((placement) => {
      const { metric, columnIndex, rowIndex, columnSpan, rowSpan } = placement;
      const columnSize = gridLayout.columnSizes
        .slice(columnIndex, columnIndex + columnSpan)
        .reduce((sum, value) => sum + value, 0)
        + (spec.itemSpacing * Math.max(columnSpan - 1, 0));
      const rowSize = gridLayout.rowSizes
        .slice(rowIndex, rowIndex + rowSpan)
        .reduce((sum, value) => sum + value, 0)
        + (spec.counterSpacing * Math.max(rowSpan - 1, 0));
      const effectivePrimaryAlign = metric.gridPrimaryAlign === 'INHERIT'
        ? spec.primaryAlign
        : metric.gridPrimaryAlign;
      if (metric.primarySizing === 'FILL' || effectivePrimaryAlign === 'STRETCH') {
        metric.primary = clampOccupiedChildSize(metric, primaryAxis, columnSize);
      }
      const effectiveAlign = metric.gridCounterAlign !== 'INHERIT'
        ? metric.gridCounterAlign
        : metric.alignSelf === 'INHERIT' ? spec.counterAlign : metric.alignSelf;
      if (metric.counterSizing === 'FILL' || effectiveAlign === 'STRETCH') {
        metric.counter = clampOccupiedChildSize(metric, counterAxis, rowSize);
      }
      const primaryRemainder = Math.max(columnSize - metric.primary, 0);
      const counterRemainder = Math.max(rowSize - metric.counter, 0);
      let childPrimaryOffset = 0;
      let childCounterOffset = 0;
      if (effectivePrimaryAlign === 'CENTER') childPrimaryOffset = primaryRemainder / 2;
      else if (effectivePrimaryAlign === 'MAX') childPrimaryOffset = primaryRemainder;
      if (effectiveAlign === 'CENTER' || effectiveAlign === 'BASELINE') childCounterOffset = counterRemainder / 2;
      else if (effectiveAlign === 'MAX') childCounterOffset = counterRemainder;
      childLayouts.push({
        metric,
        primary: primaryPaddingStart + (gridLayout.columnOffsets[columnIndex] || 0) + childPrimaryOffset,
        counter: counterPaddingStart + (gridLayout.rowOffsets[rowIndex] || 0) + childCounterOffset,
      });
    });
  } else {
    runs.forEach((run) => {
      let itemGap = spec.itemSpacing;
      let itemCursor = primaryPaddingStart;
      const remainingPrimary = availablePrimary - run.primarySize;
      if (remainingPrimary > EPSILON) {
        if (spec.primaryAlign === 'CENTER') itemCursor += remainingPrimary / 2;
        else if (spec.primaryAlign === 'MAX') itemCursor += remainingPrimary;
        else if (spec.primaryAlign === 'SPACE_BETWEEN' && run.length > 1) {
          itemGap = (availablePrimary - run.reduce((sum, metric) => sum + metric.primary, 0)) / (run.length - 1);
        }
      }
      run.forEach((metric) => {
        const effectiveAlign = metric.alignSelf === 'INHERIT' ? spec.counterAlign : metric.alignSelf;
        if (metric.counterSizing === 'FILL' || effectiveAlign === 'STRETCH') {
          metric.counter = clampOccupiedChildSize(metric, counterAxis, run.counterSize);
        }
        let childCounterOffset = 0;
        const counterSpan = runs.length === 1 && !spec.wrap
          ? signedAvailableCounter
          : run.counterSize;
        const counterRemainder = counterSpan - metric.counter;
        if (Number.isFinite(run.baseline) && Number.isFinite(metric.baselineOffset)) {
          childCounterOffset = run.baseline - metric.counterOutsetStart - metric.baselineOffset;
        } else if (effectiveAlign === 'CENTER' || effectiveAlign === 'BASELINE') childCounterOffset = counterRemainder / 2;
        else if (effectiveAlign === 'MAX') childCounterOffset = counterRemainder;
        childLayouts.push({ metric, primary: itemCursor, counter: runCursor + childCounterOffset });
        itemCursor += metric.primary + itemGap;
      });
      runCursor += run.counterSize + runGap;
    });
  }

  const resizedAutoLayoutChildren = [];
  childLayouts.forEach(({ metric, primary, counter }) => {
    const child = context.get(metric.key);
    if (!child) return;
    const nextPrimaryCoord = number(record[primaryCoord]) + primary + metric.primaryOutsetStart;
    const nextCounterCoord = number(record[counterCoord]) + counter + metric.counterOutsetStart;
    const nextX = vertical ? nextCounterCoord : nextPrimaryCoord;
    const nextY = vertical ? nextPrimaryCoord : nextCounterCoord;
    translateBranch(context, metric.key, nextX - number(child.x), nextY - number(child.y));
    const draft = context.ensure(metric.key);
    const previousWidth = positive(draft.width);
    const previousHeight = positive(draft.height);
    draft[primaryAxis] = context.round(Math.max(
      metric.primary - metric.primaryOutsetStart - metric.primaryOutsetEnd,
      childAxisMinimum(draft, primaryAxis),
    ));
    draft[counterAxis] = context.round(Math.max(
      metric.counter - metric.counterOutsetStart - metric.counterOutsetEnd,
      childAxisMinimum(draft, counterAxis),
    ));
    if ((Math.abs(previousWidth - draft.width) > EPSILON || Math.abs(previousHeight - draft.height) > EPSILON)
      && resolveAutoLayoutSpec(draft, context.resolveLayout(draft, metric.key))) {
      resizedAutoLayoutChildren.push(metric.key);
    }
  });
  resizedAutoLayoutChildren.forEach((childKey) => reflowNode(context, childKey, depth + 1));
  context.geometry.set(key, {
    mode: spec.mode,
    wrap: spec.wrap,
    runs: runs.map((run) => run.map((metric) => metric.key)),
    contentPrimary: context.round(contentPrimary),
    contentCounter: context.round(contentCounter),
    grid: gridLayout ? {
      columnSizes: gridLayout.columnSizes.map((value) => context.round(value)),
      rowSizes: gridLayout.rowSizes.map((value) => context.round(value)),
      placements: gridLayout.placements.map((placement) => ({
        key: placement.metric.key,
        columnIndex: placement.columnIndex,
        rowIndex: placement.rowIndex,
        columnSpan: placement.columnSpan,
        rowSpan: placement.rowSpan,
      })),
    } : null,
  });
}

export function computeAutoLayoutReflow(options = {}) {
  const drafts = new Map();
  const clone = options.clone || ((record) => ({ ...record }));
  const source = (key) => drafts.get(key) || options.getRecord?.(key) || null;
  const context = {
    diagnostics: [],
    geometry: new Map(),
    round: options.round || ((value) => Math.round(value * 100) / 100),
    childKeys: (key) => Array.from(options.getChildKeys?.(key) || []),
    isVisible: options.isVisible || ((record) => record?.visible !== false),
    resolveLayout: options.resolveLayout || (() => null),
    hasGridDefinition: options.hasGridDefinition || ((record) => !!(record?.gridColumnCount || record?.gridColumns || record?.gridRows || record?.gridTracks)),
    // Parent inspector edits should preserve decoded nested component geometry.
    // A child layout is still recomputed below when this pass actually resizes it.
    reflowDescendants: options.reflowDescendants !== false,
    get: source,
    getLayoutParent: options.getLayoutParent,
    ensure(key) {
      if (drafts.has(key)) return drafts.get(key);
      const record = options.getRecord?.(key);
      if (!record) return null;
      const draft = clone(record);
      drafts.set(key, draft);
      return draft;
    },
  };
  if (options.rootDraft && options.rootKey) drafts.set(options.rootKey, clone(options.rootDraft));
  reflowNode(context, options.rootKey);
  if (options.includeAncestors !== false) {
    let ancestorKey = source(options.rootKey)?.parentId || '';
    const visited = new Set();
    while (ancestorKey && !visited.has(ancestorKey)) {
      visited.add(ancestorKey);
      if (resolveAutoLayoutSpec(source(ancestorKey), context.resolveLayout(source(ancestorKey), ancestorKey))) {
        reflowNode(context, ancestorKey);
      }
      ancestorKey = source(ancestorKey)?.parentId || '';
    }
  }
  return {
    drafts,
    geometry: context.geometry,
    diagnostics: context.diagnostics,
  };
}
