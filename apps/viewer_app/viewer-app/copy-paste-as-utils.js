const COMMON_PROPERTY_KEYS = Object.freeze([
  'fills',
  'strokes',
  'strokeWeight',
  'strokeAlign',
  'strokeCap',
  'strokeJoin',
  'strokeDashes',
  'strokeMiterLimit',
  'strokeTopWeight',
  'strokeRightWeight',
  'strokeBottomWeight',
  'strokeLeftWeight',
  'opacity',
  'blendMode',
  'effects',
  'cornerRadius',
  'cornerRadii',
]);

const CONTAINER_PROPERTY_KEYS = Object.freeze([
  'clipsContent',
  'layoutMode',
  'layoutWrap',
  'itemSpacing',
  'counterAxisSpacing',
  'primaryAxisAlignItems',
  'counterAxisAlignItems',
  'primaryAxisSizingMode',
  'counterAxisSizingMode',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'layoutGrids',
  'gridRowCount',
  'gridColumnCount',
  'gridRowGap',
  'gridColumnGap',
]);

const TEXT_PROPERTY_KEYS = Object.freeze([
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'lineHeight',
  'lineHeightPx',
  'lineHeightPercent',
  'lineHeightUnit',
  'letterSpacing',
  'letterSpacingPercent',
  'letterSpacingUnit',
  'paragraphSpacing',
  'paragraphIndent',
  'listSpacing',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textCase',
  'textDecoration',
  'textTruncation',
  'maxLines',
  'hangingPunctuation',
  'hangingList',
  'textStyleId',
  'textStyleRef',
]);

const CONTAINER_TYPES = new Set(['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION', 'GROUP', 'COMPONENT_SET']);

function deepClone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function normalizedNodeType(node) {
  return String(node?.type || node?.kind || '').trim().toUpperCase();
}

function isContainerNode(node) {
  const type = normalizedNodeType(node);
  return CONTAINER_TYPES.has(type) || type === 'FRAME';
}

function isTextNode(node) {
  const type = normalizedNodeType(node);
  return type === 'TEXT' || String(node?.kind || '').toLowerCase() === 'text';
}

function copyPresentProperties(node, keys, target) {
  keys.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(node, key)) {
      target[key] = deepClone(node[key]);
    }
  });
}

export function buildNodePropertyClipboardPayload(node) {
  if (!node || normalizedNodeType(node) === 'PAGE') return null;
  const properties = {};
  copyPresentProperties(node, COMMON_PROPERTY_KEYS, properties);
  if (isContainerNode(node)) copyPresentProperties(node, CONTAINER_PROPERTY_KEYS, properties);
  if (isTextNode(node)) copyPresentProperties(node, TEXT_PROPERTY_KEYS, properties);
  if (!Object.keys(properties).length) return null;
  return {
    type: 'figma-viewer/properties',
    version: 1,
    sourceType: normalizedNodeType(node),
    properties,
  };
}

export function applyNodePropertyClipboardPayload(node, payload) {
  if (!node || !payload || payload.type !== 'figma-viewer/properties' || !payload.properties) {
    return node;
  }
  const next = { ...node };
  copyPresentProperties(payload.properties, COMMON_PROPERTY_KEYS, next);
  if (isContainerNode(node)) copyPresentProperties(payload.properties, CONTAINER_PROPERTY_KEYS, next);
  if (isTextNode(node)) copyPresentProperties(payload.properties, TEXT_PROPERTY_KEYS, next);
  return next;
}

export function buildMotionClipboardPayload(state, nodeId) {
  const id = String(nodeId || '');
  const tracks = state?.motionKeyframes?.[id];
  if (!id || !tracks || !Object.values(tracks).some((keyframes) => Array.isArray(keyframes) && keyframes.length)) {
    return null;
  }
  return {
    type: 'figma-viewer/animation',
    version: 1,
    sourceId: id,
    durationMs: Number(state?.motionDurationMs) || 2000,
    tracks: deepClone(tracks),
    values: deepClone(state?.motionValuesByNode?.[id] || {}),
  };
}

export function applyMotionClipboardPayload(state, nodeId, payload) {
  const id = String(nodeId || '');
  if (!state || !id || !payload || payload.type !== 'figma-viewer/animation' || !payload.tracks) {
    return false;
  }
  state.motionKeyframes = state.motionKeyframes && typeof state.motionKeyframes === 'object'
    ? state.motionKeyframes
    : {};
  state.motionValuesByNode = state.motionValuesByNode && typeof state.motionValuesByNode === 'object'
    ? state.motionValuesByNode
    : {};
  state.motionKeyframes[id] = deepClone(payload.tracks);
  state.motionValuesByNode[id] = deepClone(payload.values || {});
  if (Number.isFinite(Number(payload.durationMs))) {
    state.motionDurationMs = Math.max(100, Math.min(60000, Number(payload.durationMs)));
    state.motionCurrentTimeMs = Math.max(0, Math.min(state.motionDurationMs, Number(state.motionCurrentTimeMs) || 0));
  }
  return true;
}

export const COPY_PASTE_PROPERTY_KEYS = Object.freeze({
  common: COMMON_PROPERTY_KEYS,
  container: CONTAINER_PROPERTY_KEYS,
  text: TEXT_PROPERTY_KEYS,
});
