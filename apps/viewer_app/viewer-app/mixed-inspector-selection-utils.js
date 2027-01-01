import { decodedCornerRadiiValues } from './corner-smoothing-geometry.js';
import { parseColorString } from '../core/utils.js';

const DEFAULT_EPSILON = 0.001;
const CORNER_KEYS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];

function cloneValue(value) {
  if (Array.isArray(value)) {
    return value.map(cloneValue);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)]));
  }
  return value;
}

function valuesEqual(left, right, epsilon) {
  if (typeof left === 'number' || typeof right === 'number') {
    return Number.isFinite(left)
      && Number.isFinite(right)
      && Math.abs(left - right) <= epsilon;
  }
  if (left === right) {
    return true;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => valuesEqual(value, right[index], epsilon));
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key, index) => (
        key === rightKeys[index] && valuesEqual(left[key], right[key], epsilon)
      ));
  }
  return false;
}

function unsupportedState(reason = 'unsupported') {
  return { kind: 'unsupported', reason };
}

/**
 * Reduces already-resolved values into the common inspector value contract.
 * Undefined values are unsupported by default; callers should materialize any
 * semantic defaults before aggregation.
 */
export function mixedInspectorScalar(values, options = {}) {
  const source = Array.isArray(values) ? values : [];
  if (!source.length) {
    return unsupportedState('empty-selection');
  }
  const normalize = typeof options.normalize === 'function' ? options.normalize : (value) => value;
  const isSupported = typeof options.isSupported === 'function'
    ? options.isSupported
    : (value) => value !== undefined;
  const normalized = source.map((value, index) => normalize(value, index));
  if (normalized.some((value, index) => !isSupported(value, index))) {
    return unsupportedState('missing-value');
  }
  const epsilon = Number.isFinite(options.epsilon)
    ? Math.max(Number(options.epsilon), 0)
    : DEFAULT_EPSILON;
  const first = normalized[0];
  if (normalized.slice(1).every((value) => valuesEqual(first, value, epsilon))) {
    return { kind: 'shared', value: cloneValue(first) };
  }
  return { kind: 'mixed' };
}

function normalizedPaintType(paint) {
  return String(paint?.type || '').trim().toUpperCase();
}

function paintCompatibilityDescriptor(paint) {
  const type = normalizedPaintType(paint);
  if (!paint || typeof paint !== 'object' || !type) {
    return null;
  }
  const descriptor = { type };
  if (type.includes('GRADIENT')) {
    descriptor.gradientStopCount = Array.isArray(paint.gradientStops) ? paint.gradientStops.length : 0;
    descriptor.gradientHandleCount = Array.isArray(paint.gradientHandlePositions)
      ? paint.gradientHandlePositions.length
      : 0;
  }
  return descriptor;
}

function comparablePaintStack(paints) {
  return paints.map((paint) => ({
    ...cloneValue(paint),
    type: normalizedPaintType(paint),
    ...(normalizedPaintType(paint) === 'SOLID'
      ? { color: comparableSolidColor(paint.color) } : {}),
  }));
}

function comparableSolidColor(color) {
  // Hex imports and color-picker RGBA edits can describe the same paint.
  // Normalize only the comparison value; the editing carrier stays lossless.
  const parsed = parseColorString(color, '');
  const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(parsed);
  if (!match) return color;
  const parts = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] ?? 1)];
  return parts.every(Number.isFinite) ? parts : color;
}

/** Returns a stable row-compatibility signature, or null for malformed stacks. */
export function paintStackSignature(paints) {
  if (!Array.isArray(paints)) {
    return null;
  }
  const descriptors = paints.map(paintCompatibilityDescriptor);
  return descriptors.some((descriptor) => descriptor === null)
    ? null
    : JSON.stringify(descriptors);
}

/**
 * Aggregates paint stacks by indexed row compatibility. A mixed compatible
 * result carries the first stack only as a rendering/editing template; an
 * incompatible or missing stack never borrows paints from the primary node.
 */
export function mixedInspectorPaintStack(stacks, options = {}) {
  const source = Array.isArray(stacks) ? stacks.map((stack) => Array.isArray(stack) ? stack : []) : [];
  if (!source.length) {
    return unsupportedState('empty-selection');
  }
  const carrierIndex = Number.isInteger(options.carrierIndex)
    ? Math.min(Math.max(options.carrierIndex, 0), source.length - 1)
    : 0;
  const signatures = source.map(paintStackSignature);
  if (signatures.some((signature) => signature === null)) {
    return unsupportedState('malformed-paint-stack');
  }
  const epsilon = Number.isFinite(options.epsilon)
    ? Math.max(Number(options.epsilon), 0)
    : DEFAULT_EPSILON;
  const carrier = source[carrierIndex];
  const value = cloneValue(carrier);
  const signaturesMatch = signatures.every((signature) => signature === signatures[carrierIndex]);
  const comparableCarrier = comparablePaintStack(carrier);
  if (signaturesMatch && source.every((stack) => valuesEqual(comparableCarrier, comparablePaintStack(stack), epsilon))) {
    return { kind: 'shared', compatible: true, signature: signatures[carrierIndex], value };
  }
  return {
    kind: 'mixed',
    compatible: true,
    signature: signatures[carrierIndex],
    carrierIndex,
    materializesMissing: signatures.some((signature) => signature !== signatures[carrierIndex]),
    value,
  };
}

export function inspectorNodeFromSelectionEntry(entry) {
  return entry?.inspectorNode || entry?.node || entry?.record || entry || null;
}

function finiteMetric(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function normalizedBlendMode(node, entry, options) {
  if (typeof options.blendModeForNode === 'function') {
    const resolved = options.blendModeForNode(node, entry);
    if (resolved != null && String(resolved).trim()) {
      return String(resolved).trim().toUpperCase();
    }
  }
  return String(node?.blendMode || options.defaultBlendMode || 'NORMAL').trim().toUpperCase() || 'NORMAL';
}

function aggregateCornerRadius(nodes, epsilon) {
  const radii = nodes.map(decodedCornerRadiiValues);
  const flattened = radii.flatMap((entry) => CORNER_KEYS.map((key) => entry[key]));
  const radius = mixedInspectorScalar(flattened, { epsilon, isSupported: Number.isFinite });
  const cornerRadii = mixedInspectorScalar(radii, { epsilon });
  const individual = Object.fromEntries(CORNER_KEYS.map((key) => [
    key,
    mixedInspectorScalar(radii.map((entry) => entry[key]), { epsilon, isSupported: Number.isFinite }),
  ]));
  return { radius, cornerRadii, individual };
}

function safeAggregateValue(state) {
  return state?.kind === 'shared' ? cloneValue(state.value) : undefined;
}

/**
 * Builds one inspector-facing node plus per-field mixed metadata from document
 * and/or local selection entries. The source records are never mutated.
 */
export function buildMixedInspectorSelectionAggregate(entries, options = {}) {
  const selectionEntries = (Array.isArray(entries) ? entries : []).filter(Boolean);
  const nodes = selectionEntries.map(inspectorNodeFromSelectionEntry).filter(Boolean);
  if (!nodes.length || nodes.length !== selectionEntries.length) {
    return null;
  }
  const epsilon = Number.isFinite(options.epsilon)
    ? Math.max(Number(options.epsilon), 0)
    : DEFAULT_EPSILON;
  const field = (name, config = {}) => mixedInspectorScalar(
    nodes.map((node, index) => config.value
      ? config.value(node, selectionEntries[index])
      : node?.[name]),
    { epsilon, ...config },
  );
  const corner = aggregateCornerRadius(nodes, epsilon);
  const values = {
    x: field('x', { normalize: finiteMetric, isSupported: Number.isFinite }),
    y: field('y', { normalize: finiteMetric, isSupported: Number.isFinite }),
    width: field('width', { normalize: finiteMetric, isSupported: Number.isFinite }),
    height: field('height', { normalize: finiteMetric, isSupported: Number.isFinite }),
    rotation: field('rotation', {
      value: (node) => finiteMetric(node?.rotation) ?? 0,
      isSupported: Number.isFinite,
    }),
    opacity: field('opacity', {
      value: (node) => finiteMetric(node?.opacity) ?? 1,
      isSupported: Number.isFinite,
    }),
    visible: field('visible', { value: (node) => node?.visible !== false }),
    blendMode: field('blendMode', {
      value: (node, entry) => normalizedBlendMode(node, entry, options),
    }),
    clipsContent: field('clipsContent', { value: (node) => node?.clipsContent === true }),
    devModeReady: field('devModeReady', {
      value: (node) => node?.devModeReady === true || node?.readyForDevelopment === true,
    }),
    mask: field('mask', { value: (node) => node?.mask === true || node?.isMask === true }),
    booleanOperation: field('booleanOperation', {
      value: (node) => String(node?.booleanOperation || node?.booleanOperationType || '').trim().toUpperCase(),
    }),
    cornerRadius: corner.radius,
    cornerRadii: corner.cornerRadii,
    ...corner.individual,
  };
  values.radius = values.cornerRadius;
  values.blend = values.blendMode;
  values.clip = values.clipsContent;

  const primaryEntry = selectionEntries.find((entry) => entry?.primary) || selectionEntries[0];
  const primaryNode = inspectorNodeFromSelectionEntry(primaryEntry);
  const primaryIndex = Math.max(selectionEntries.indexOf(primaryEntry), 0);
  values.fills = mixedInspectorPaintStack(nodes.map((node) => node?.fills), { epsilon, carrierIndex: primaryIndex });
  values.strokes = mixedInspectorPaintStack(nodes.map((node) => node?.strokes), { epsilon, carrierIndex: primaryIndex });
  const aggregate = {
    ...cloneValue(primaryNode),
    id: options.id || '__mixed-inspector-selection__',
    name: options.name || '',
    __mixedSelection: true,
    __mixedSelectionCount: nodes.length,
    __mixedSelectionEntries: selectionEntries.slice(),
    __mixedSelectionValues: values,
  };

  for (const name of ['x', 'y', 'width', 'height', 'rotation', 'opacity', 'visible', 'blendMode', 'clipsContent', 'cornerRadius', 'cornerRadii']) {
    const value = safeAggregateValue(values[name]);
    if (value === undefined) {
      delete aggregate[name];
    } else {
      aggregate[name] = value;
    }
  }
  for (const collection of ['fills', 'strokes']) {
    const state = values[collection];
    if (state.compatible === true) {
      aggregate[collection] = cloneValue(state.value);
    } else {
      delete aggregate[collection];
    }
  }
  return aggregate;
}
