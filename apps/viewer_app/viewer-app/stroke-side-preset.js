import { nodeWithoutAppearanceVariableBindings } from '../inspector/appearance-variable-binding-utils.js';

const SIDE_PROPERTIES = Object.freeze({
  TOP: 'strokeTopWeight',
  RIGHT: 'strokeRightWeight',
  BOTTOM: 'strokeBottomWeight',
  LEFT: 'strokeLeftWeight',
});

const INDIVIDUAL_BINDING_FIELDS = new Set([
  'BORDER_TOP_WEIGHT',
  'BORDER_RIGHT_WEIGHT',
  'BORDER_BOTTOM_WEIGHT',
  'BORDER_LEFT_WEIGHT',
]);

function finiteWeight(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(value, 0)
    : fallback;
}

function resolvedSideWeights(node) {
  const baseWeight = finiteWeight(node?.strokeWeight);
  return {
    top: finiteWeight(node?.strokeTopWeight, baseWeight),
    right: finiteWeight(node?.strokeRightWeight, baseWeight),
    bottom: finiteWeight(node?.strokeBottomWeight, baseWeight),
    left: finiteWeight(node?.strokeLeftWeight, baseWeight),
  };
}

function normalizedPresetMode(value) {
  const mode = String(value || 'ALL').trim().toUpperCase();
  return ['TOP', 'BOTTOM', 'LEFT', 'RIGHT', 'CUSTOM'].includes(mode)
    ? mode
    : 'ALL';
}

function presetBaseWeight(node, resolvedNode, currentWeights) {
  const firstVisibleSide = [
    currentWeights.top,
    currentWeights.right,
    currentWeights.bottom,
    currentWeights.left,
  ].find((value) => Number.isFinite(value) && value > 0);
  if (Number.isFinite(firstVisibleSide)) {
    return firstVisibleSide;
  }
  const resolvedWeight = finiteWeight(resolvedNode?.strokeWeight);
  if (resolvedWeight > 0) {
    return resolvedWeight;
  }
  return Math.max(finiteWeight(node?.strokeWeight), 1);
}

/**
 * Apply Figma's Individual strokes preset to the durable raw node.
 *
 * `resolvedNode` must be materialized for the consumer's active modes. Presets
 * that disable sides detach those side bindings, while the still-active side
 * remains bound. All and Custom preserve the complete binding set.
 */
export function nodeWithStrokeSidePreset(node, value, resolvedNode = node) {
  if (!node) {
    return node;
  }
  const mode = normalizedPresetMode(value);
  const currentWeights = resolvedSideWeights(resolvedNode);
  const baseWeight = presetBaseWeight(node, resolvedNode, currentWeights);
  const hasIndividualBindings = (node.variableBindings || []).some(
    (binding) => INDIVIDUAL_BINDING_FIELDS.has(String(binding?.field || '').toUpperCase()),
  );

  if (mode === 'ALL') {
    return {
      ...node,
      strokeSideMode: 'ALL',
      strokeWeight: baseWeight,
      strokeTopWeight: undefined,
      strokeRightWeight: undefined,
      strokeBottomWeight: undefined,
      strokeLeftWeight: undefined,
    };
  }

  if (mode === 'CUSTOM') {
    return {
      ...node,
      strokeSideMode: 'CUSTOM',
      strokeAlign: 'CENTER',
      strokeWeight: baseWeight,
      strokeTopWeight: hasIndividualBindings ? currentWeights.top : undefined,
      strokeRightWeight: hasIndividualBindings ? currentWeights.right : undefined,
      strokeBottomWeight: hasIndividualBindings ? currentWeights.bottom : undefined,
      strokeLeftWeight: hasIndividualBindings ? currentWeights.left : undefined,
    };
  }

  let unboundNode = node;
  for (const [side, property] of Object.entries(SIDE_PROPERTIES)) {
    if (side !== mode) {
      unboundNode = nodeWithoutAppearanceVariableBindings(unboundNode, property);
    }
  }
  return {
    ...unboundNode,
    strokeSideMode: mode,
    strokeAlign: 'CENTER',
    strokeWeight: baseWeight,
    strokeTopWeight: mode === 'TOP' ? baseWeight : 0,
    strokeRightWeight: mode === 'RIGHT' ? baseWeight : 0,
    strokeBottomWeight: mode === 'BOTTOM' ? baseWeight : 0,
    strokeLeftWeight: mode === 'LEFT' ? baseWeight : 0,
  };
}
