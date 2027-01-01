const ARROW_ENDPOINT_CAPS = new Set([
  'ARROW_LINES',
  'ARROW_EQUILATERAL',
  'TRIANGLE_FILLED',
  'DIAMOND_FILLED',
  'CIRCLE_FILLED',
]);

const VECTOR_PATH_ENDPOINT_CAPS = new Set([
  'ROUND',
  'SQUARE',
]);

function normalizedEndpointCap(value) {
  return String(value || 'NONE').trim().toUpperCase();
}

export function nativeLinePresentationKind(node) {
  const startCap = normalizedEndpointCap(node?.strokeStartCap || node?.strokeCap);
  const endCap = normalizedEndpointCap(node?.strokeEndCap || node?.strokeCap);
  if (ARROW_ENDPOINT_CAPS.has(startCap) || ARROW_ENDPOINT_CAPS.has(endCap)) {
    return 'arrow';
  }
  if (VECTOR_PATH_ENDPOINT_CAPS.has(startCap) || VECTOR_PATH_ENDPOINT_CAPS.has(endCap)) {
    return 'vector-path';
  }
  if (node?.strokeEndpointCustomized === true) {
    return 'vector-path';
  }
  return 'line';
}

export function nativeLineInspectorTitle(node) {
  const kind = nativeLinePresentationKind(node);
  if (kind === 'arrow') return 'Arrow';
  if (kind === 'vector-path') return 'Vector path';
  return 'Line';
}

export function nativeLineHeightIsEditable(node) {
  return nativeLinePresentationKind(node) !== 'line';
}
