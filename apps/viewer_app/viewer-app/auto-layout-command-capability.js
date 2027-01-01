import { planDocumentGroupSelection } from './group-selection-utils.js';

const AUTO_LAYOUT_IN_PLACE_TYPES = new Set([
  'FRAME',
  'SYMBOL',
  'COMPONENT',
  'COMPONENT_SET',
]);
const AUTO_LAYOUT_LOOSE_UNSUPPORTED_TYPES = new Set([
  'CANVAS',
  'DOCUMENT',
  'PAGE',
  'SECTION',
]);
const AUTO_LAYOUT_GEOMETRY_EPSILON = 0.001;

function token(value) {
  return String(value || '').trim().toUpperCase();
}

function numericMetric(value) {
  const metric = Number(value);
  return Number.isFinite(metric) ? metric : null;
}

function looseSelectionFailure(reason, extras = {}) {
  return {
    valid: false,
    reason,
    parentId: '',
    memberIds: [],
    ...extras,
  };
}

function nodeHasAutoLayout(node) {
  return ['HORIZONTAL', 'VERTICAL', 'GRID', 'ROW', 'COLUMN', 'WRAP']
    .includes(token(node?.layoutMode || node?.stackMode));
}

function hasNonTranslationAffineOwner(node) {
  if (node?.affineTransformOwned !== true) return false;
  const matrix = node.absoluteTransform;
  if (!matrix || typeof matrix !== 'object' || Array.isArray(matrix)) return true;
  return [['m00', 1], ['m01', 0], ['m10', 0], ['m11', 1]].some(([key, expected]) => (
    numericMetric(matrix[key]) === null
    || Math.abs(Number(matrix[key]) - expected) > AUTO_LAYOUT_GEOMETRY_EPSILON
  ));
}

/**
 * Plans the bounded structural form of Add Auto Layout: one selection under
 * one selection under a freeform parent becomes a zero-padding packed frame.
 * Cross-axis offsets are aligned and unequal non-overlapping gaps are averaged,
 * matching Add Auto Layout rather than requiring an already packed selection.
 * Structural partitions, overlapping layouts and non-translation bases still
 * require separate geometry policies.
 */
export function autoLayoutLooseSelectionPlan({
  nodeById,
  childrenById,
  selectedIds = [],
  isLocked = () => false,
} = {}) {
  if (!nodeById?.get || !childrenById?.get) {
    return looseSelectionFailure('missing-selection');
  }
  const uniqueIds = [...new Set((selectedIds || []).map(String).filter((id) => nodeById.has(id)))];
  if (!uniqueIds.length) {
    return looseSelectionFailure('missing-selection');
  }
  const groupPlan = planDocumentGroupSelection({ nodeById, childrenById, selectedIds: uniqueIds });
  if (!groupPlan.valid) {
    return looseSelectionFailure('unsupported-structure');
  }
  if (groupPlan.rootIds.length !== uniqueIds.length) {
    return looseSelectionFailure('nested-selection');
  }
  if (groupPlan.partitions.length !== 1) {
    return looseSelectionFailure('mixed-parents');
  }
  const partition = groupPlan.partitions[0];
  const members = partition.memberIds.map((id) => nodeById.get(id)).filter(Boolean);
  if (members.length !== partition.memberIds.length) {
    return looseSelectionFailure('missing-selection');
  }
  const parent = nodeById.get(partition.parentId) || null;
  if (!parent && members.some((node) => String(node?.pageId || '') !== partition.parentId)) {
    return looseSelectionFailure('unsupported-parent');
  }
  if (token(parent?.type) === 'INSTANCE') {
    return looseSelectionFailure('instance-parent');
  }
  if (nodeHasAutoLayout(parent)) {
    return looseSelectionFailure('auto-layout-parent');
  }
  if (
    Math.abs(numericMetric(parent?.rotation) || 0) > AUTO_LAYOUT_GEOMETRY_EPSILON
    || hasNonTranslationAffineOwner(parent)
  ) {
    return looseSelectionFailure('unsupported-parent-transform');
  }
  if (members.some((node) => isLocked(node) === true)) {
    return looseSelectionFailure('locked');
  }
  if (members.some((node) => (
    node?.visible === false
    || node?.isMask === true
    || node?.isMaskOutline === true
    || AUTO_LAYOUT_LOOSE_UNSUPPORTED_TYPES.has(token(node?.type || node?.kind))
  ))) {
    return looseSelectionFailure('unsupported-selection');
  }

  const geometries = members.map((node, sourceIndex) => {
    const x = numericMetric(node.x);
    const y = numericMetric(node.y);
    const width = numericMetric(node.width);
    const height = numericMetric(node.height);
    const rotation = numericMetric(node.rotation) || 0;
    return {
      id: node.id,
      sourceIndex,
      x,
      y,
      width,
      height,
      rotation,
      centerX: x === null || width === null ? null : x + (width / 2),
      centerY: y === null || height === null ? null : y + (height / 2),
    };
  });
  if (geometries.some((entry) => (
    entry.x === null
    || entry.y === null
    || entry.width === null
    || entry.height === null
    || entry.width <= 0
    || entry.height <= 0
  ))) {
    return looseSelectionFailure('invalid-geometry');
  }
  if (
    geometries.some((entry) => Math.abs(entry.rotation) > AUTO_LAYOUT_GEOMETRY_EPSILON)
    || members.some(hasNonTranslationAffineOwner)
  ) {
    return looseSelectionFailure('rotated-selection');
  }

  const xSpread = Math.max(...geometries.map((entry) => entry.centerX))
    - Math.min(...geometries.map((entry) => entry.centerX));
  const ySpread = Math.max(...geometries.map((entry) => entry.centerY))
    - Math.min(...geometries.map((entry) => entry.centerY));
  const layoutMode = xSpread >= ySpread ? 'HORIZONTAL' : 'VERTICAL';
  const axisStart = (entry) => layoutMode === 'HORIZONTAL' ? entry.x : entry.y;
  const axisSize = (entry) => layoutMode === 'HORIZONTAL' ? entry.width : entry.height;
  const crossStart = (entry) => layoutMode === 'HORIZONTAL' ? entry.y : entry.x;
  const ordered = geometries.slice().sort((left, right) => (
    axisStart(left) - axisStart(right)
    || crossStart(left) - crossStart(right)
    || left.sourceIndex - right.sourceIndex
  ));
  const gaps = ordered.slice(1).map((entry, index) => (
    axisStart(entry) - (axisStart(ordered[index]) + axisSize(ordered[index]))
  ));
  if (gaps.some((gap) => gap < -AUTO_LAYOUT_GEOMETRY_EPSILON)) {
    return looseSelectionFailure('non-representable-geometry');
  }
  const itemSpacing = gaps.length
    ? gaps.reduce((sum, gap) => sum + Math.max(gap, 0), 0) / gaps.length
    : 0;

  const minX = Math.min(...geometries.map((entry) => entry.x));
  const minY = Math.min(...geometries.map((entry) => entry.y));
  const vertical = layoutMode === 'VERTICAL';
  const crossSize = (entry) => vertical ? entry.width : entry.height;
  const crossExtent = Math.max(...geometries.map(crossSize));
  const primaryExtent = ordered.reduce((sum, entry) => sum + axisSize(entry), 0)
    + itemSpacing * Math.max(ordered.length - 1, 0);
  return {
    valid: true,
    reason: '',
    parentId: partition.parentId,
    memberIds: ordered.map((entry) => entry.id),
    sourceMemberIds: partition.memberIds.slice(),
    siblingIds: partition.siblingIds.slice(),
    remainingSiblingIds: partition.remainingSiblingIds.slice(),
    insertionIndex: partition.insertionIndex,
    pageId: members[0]?.pageId || '',
    layoutMode,
    itemSpacing,
    crossAxisFillIds: ordered.filter((entry) => (
      Math.abs(crossSize(entry) - crossExtent) <= AUTO_LAYOUT_GEOMETRY_EPSILON
    )).map((entry) => entry.id),
    bounds: {
      x: minX,
      y: minY,
      width: vertical ? crossExtent : primaryExtent,
      height: vertical ? primaryExtent : crossExtent,
    },
  };
}

export function autoLayoutInPlaceContainer(node) {
  return AUTO_LAYOUT_IN_PLACE_TYPES.has(token(node?.type));
}

export function autoLayoutCommandCapability(node, intent, options = {}) {
  const operation = token(intent).toLowerCase();
  const active = options.active === true;
  if (!node) {
    return { allowed: false, reason: 'missing-selection' };
  }
  if (options.locked === true) {
    return { allowed: false, reason: 'locked' };
  }
  if (operation === 'remove') {
    if (!active) {
      return { allowed: false, reason: 'not-enabled' };
    }
    if (token(node.type) === 'INSTANCE') {
      return { allowed: false, reason: 'instance-remove' };
    }
    return { allowed: true, reason: '' };
  }
  if (operation === 'set') {
    return active
      ? { allowed: true, reason: '' }
      : autoLayoutCommandCapability(node, 'add', options);
  }
  if (operation !== 'add') {
    return { allowed: false, reason: 'unsupported-intent' };
  }
  if (active) {
    return { allowed: false, reason: 'already-enabled' };
  }
  if (token(node.type) === 'INSTANCE') {
    return { allowed: false, reason: 'instance-add' };
  }
  if (!autoLayoutInPlaceContainer(node)) {
    return { allowed: false, reason: 'structural-wrap-required' };
  }
  return { allowed: true, reason: '' };
}
