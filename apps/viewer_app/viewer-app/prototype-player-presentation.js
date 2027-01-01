import { normalizePrototypeAccessibilitySettings } from './prototype-accessibility-settings.js';
import { normalizePrototypePresentScaleMode, normalizePrototypePresentContentScaling,
  prototypePresentNextDeviceScaleMode } from './prototype-present-scaling.js';
import { playerSafeHref } from './prototype-player-href-intent.js';
export { playerSafeHref } from './prototype-player-href-intent.js';

export function playerScalarText(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}
export function playerScalarNumber(value, fallback = 0) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Non-finite Player scalar');
  return value;
}
export function freezePlayerPresentation(value) {
  if (Array.isArray(value)) value.forEach(freezePlayerPresentation);
  else if (value && typeof value === 'object') Object.values(value).forEach(freezePlayerPresentation);
  return value && typeof value === 'object' ? Object.freeze(value) : value;
}
/** Copy a declared scalar shape; extra native properties are intentionally never traversed. */
export function copyPlayerScalarShape(value, shape) {
  if (typeof shape === 'function') return shape(value);
  if (typeof shape === 'string') {
    if (typeof value !== shape || (shape === 'number' && !Number.isFinite(value))) throw new TypeError('Invalid scalar shape');
    return value;
  }
  if (Array.isArray(shape)) {
    if (!shape.includes(value)) throw new TypeError('Invalid scalar enum');
    return value;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid scalar object');
  return Object.fromEntries(Object.entries(shape).map(([key, child]) => [key, copyPlayerScalarShape(value[key], child)]));
}
const text = 'string', number = 'number', bool = 'boolean';
function readPlayerStartupUi(container) {
  // Compatibility for existing raw projectors only: an omitted startup contract is closed.
  // Supplied fields are explicit opening intent, never inferred from IDs or current native UI.
  if (!Object.prototype.hasOwnProperty.call(container, 'startupUi')) {
    return { flowSidebarOpen: false, chromeVisible: false };
  }
  const value = container.startupUi;
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join('|') !== 'chromeVisible|flowSidebarOpen'
    || typeof value.flowSidebarOpen !== 'boolean' || typeof value.chromeVisible !== 'boolean') {
    throw new TypeError('Invalid Player startup UI');
  }
  return { flowSidebarOpen: value.flowSidebarOpen, chromeVisible: value.chromeVisible };
}
const PLAYER_SNAPSHOT_SHAPE = {
  version: number, context: { scopeKey: text, sessionKey: text, surface: ['design', 'prototype'],
    mode: ['present', 'preview', null], embedded: bool, available: bool }, visible: bool,
  layout: { footerCenterOffset: number, commentsWidth: number },
  header: { title: text, filesHref: text, editorHref: text, editorAction: ['navigate', 'exit'], identityName: text, identityInitial: text },
  navigation: { frameKey: text, frameId: text, frameName: text, index: number, count: number, previousEnabled: bool,
    nextEnabled: bool, restartEnabled: bool, exitEnabled: bool, controlsVisible: bool, counterVisible: bool,
    leadingDividerVisible: bool, trailingDividerVisible: bool },
  flows: { available: bool, anonymousDeepLink: bool, catalogKey: text, activeNodeId: text,
    entries: value => {
      if (!Array.isArray(value)) throw new TypeError('Invalid flows');
      return value.map(entry => copyPlayerScalarShape(entry, { key: text, nodeId: text, name: text, active: bool }));
    }, description: readPlayerRichNodes },
  options: { scaleMode: ['fit', 'fill', 'actual', 'width', 'responsive'], contentScaling: ['fixed', 'responsive'],
    uiHidden: bool, shortcuts: bool, hints: bool },
  device: { available: bool, label: text, defaultLabel: text, presetId: text, width: number, height: number,
    frameAvailable: bool, frameShown: bool, nextScaleMode: ['fit', 'fill', 'actual'] },
  accessibility: { settings: { screenReaders: bool, underlineLinks: bool, simplifyActionsFocus: bool, enhancedContrast: bool,
    ignoreTextFieldShortcuts: bool, rotateLayersShortcut: bool, autoFollowSpotlight: bool }, enabled: bool,
    statusText: text, semanticKey: text, tree: readPlayerSemanticTree },
  fullscreen: { available: bool, enabled: bool }, offline: { available: bool, requestKey: text, phase: ['idle', 'preparing', 'ready', 'error'], error: text },
  shared: { shareAvailable: bool, commentsAvailable: bool, commentsOpen: bool },
  loading: { phase: ['idle', 'loading', 'error', 'revoked'], title: text, message: text },
};
export function copyPrototypePlayerSnapshot(value) {
  try {
    const result = copyPlayerScalarShape(value, PLAYER_SNAPSHOT_SHAPE);
    result.startupUi = readPlayerStartupUi(value);
    if (!Number.isSafeInteger(result.version) || result.version < 0) return null;
    return freezePlayerPresentation(result);
  } catch { return null; }
}
/** Shipped native asset modules resolve to file: in pure Node reads and http(s): in the browser. */
export function playerSafeAssetHref(value) {
  const text = playerScalarText(value);
  if (!text) return '';
  try {
    const parsed = new URL(text, 'https://figmig.invalid/');
    return ['http:', 'https:', 'file:'].includes(parsed.protocol) ? text : '';
  } catch { return ''; }
}

/** The caller supplies nodes from the shared native sanitized-description boundary, never HTML. */
export function readPlayerRichNodes(nodes = []) {
  if (!Array.isArray(nodes)) throw new TypeError('Invalid rich description');
  const keys = new Set(), ancestors = new Set();
  let count = 0;
  const copy = (node, depth) => {
    if (!node || typeof node !== 'object' || ancestors.has(node) || depth > 128 || ++count > 10000) {
      throw new TypeError('Invalid rich description node');
    }
    const key = playerScalarText(node.key);
    if (!key || keys.has(key)) throw new TypeError('Invalid rich description key');
    keys.add(key); ancestors.add(node);
    let result;
    if (node.kind === 'text') result = { key, kind: 'text', text: playerScalarText(node.text) };
    else {
      if (!['p', 'br', 'div', 'strong', 'b', 'ul', 'ol', 'li', 'a'].includes(node.kind)) {
        throw new TypeError('Invalid rich description kind');
      }
      const children = node.children ?? [];
      if (!Array.isArray(children)) throw new TypeError('Invalid rich description children');
      result = { key, kind: node.kind, href: node.kind === 'a' ? playerSafeHref(node.href) : '',
        children: children.map(child => copy(child, depth + 1)) };
    }
    ancestors.delete(node); return result;
  };
  return freezePlayerPresentation(nodes.map(node => copy(node, 0)));
}

/** Explicitly projects the actual native semantic model, excluding its node/actions/paint records. */
export function readPlayerSemanticTree(model) {
  if (!model) return null;
  const keys = new Set(), ancestors = new Set(); let count = 0;
  const copy = (entry, depth) => {
    if (!entry || typeof entry !== 'object' || ancestors.has(entry) || depth > 256 || ++count > 20000) {
      throw new TypeError('Invalid semantic tree');
    }
    if (!['article', 'paragraph', 'text', 'image', 'hyperlink', 'interaction'].includes(entry.kind)) {
      throw new TypeError('Invalid semantic kind');
    }
    const key = playerScalarText(entry.key);
    if (!key || keys.has(key)) throw new TypeError('Invalid semantic key');
    keys.add(key); ancestors.add(entry);
    const children = entry.children ?? [];
    if (!Array.isArray(children)) throw new TypeError('Invalid semantic children');
    const result = { key, kind: entry.kind, role: playerScalarText(entry.role),
      nodeId: playerScalarText(entry.node?.id ?? entry.nodeId), name: playerScalarText(entry.name),
      text: playerScalarText(entry.text), href: playerSafeHref(entry.href, { tel: true }),
      openInNewTab: entry.openInNewTab === true, children: children.map(child => copy(child, depth + 1)) };
    ancestors.delete(entry); return result;
  };
  return freezePlayerPresentation(copy(model, 0));
}

/**
 * Pure observation. The main owner supplies canonical native model/navigation/capabilities and
 * opaque generation keys. This projector neither derives identity nor samples/mutates playback.
 */
export function readPrototypePlayerPresentation(input = {}) {
  try {
    const state = input.state || {}, context = input.context || {}, capabilities = input.capabilities || {};
    const available = input.available === true, visible = state.prototypePlaybackActive === true;
    if (available && (!context.scopeKey || !context.sessionKey)) return null;
    const mode = ['present', 'preview'].includes(context.mode) ? context.mode : null;
    if (available && !mode) return null;
    const frame = input.frame || null, frames = input.frames || [], navigation = input.navigation || {};
    if (!Array.isArray(frames)) return null;
    const count = frames.length, found = frames.findIndex(candidate => candidate?.id === frame?.id);
    const index = count ? Math.max(found, 0) : 0;
    const settings = input.deviceSettings || {}, preset = settings.preset || null;
    const deviceAvailable = visible && available && mode === 'present' && settings.mode === 'PRESET' && !!preset;
    const deviceWidth = Math.max(playerScalarNumber(preset?.frameWidth), 0);
    const deviceHeight = Math.max(playerScalarNumber(preset?.frameHeight), 0);
    const flowModel = input.flowModel || { flows: [], active: null };
    if (!Array.isArray(flowModel.flows)) return null;
    const flowKeys = new Set();
    const entries = flowModel.flows.map(flow => {
      const nodeId = playerScalarText(flow?.nodeId), key = playerScalarText(flow?.key, nodeId);
      if (!nodeId || !key || flowKeys.has(key)) throw new TypeError('Invalid flow catalog');
      flowKeys.add(key);
      return { key, nodeId, name: playerScalarText(flow.name), active: flow.active === true };
    });
    const flowAvailable = visible && available && mode === 'present' && (entries.length > 0 || input.flowDeepLink === true);
    const accessibilitySettings = normalizePrototypeAccessibilitySettings(state.prototypePlaybackAccessibilitySettings);
    const screenReaders = visible && accessibilitySettings.screenReaders;
    const identityName = playerScalarText(input.identityName, 'You').trim() || 'You';
    const hasFlow = input.hasFlow === true;
    const controlsVisible = !deviceAvailable || hasFlow || navigation.previousEnabled === true || navigation.nextEnabled === true;
    const offlinePhase = ['idle', 'preparing', 'ready', 'error'].includes(input.offline?.phase) ? input.offline.phase : 'idle';
    const loadingPhase = ['idle', 'loading', 'error', 'revoked'].includes(input.loading?.phase) ? input.loading.phase : 'idle';
    const result = {
      version: playerScalarNumber(input.version),
      context: { scopeKey: playerScalarText(context.scopeKey), sessionKey: playerScalarText(context.sessionKey),
        surface: context.surface === 'prototype' ? 'prototype' : 'design', mode, embedded: context.embedded === true, available },
      visible,
      startupUi: readPlayerStartupUi(input),
      layout: { footerCenterOffset: playerScalarNumber(input.layout?.footerCenterOffset),
        commentsWidth: Math.max(playerScalarNumber(input.layout?.commentsWidth), 0) },
      header: { title: playerScalarText(input.title), filesHref: playerSafeHref(input.filesHref, { hash: false }),
        editorHref: playerSafeHref(input.editorHref, { hash: false }), editorAction: context.surface === 'prototype' ? 'navigate' : 'exit',
        identityName, identityInitial: Array.from(identityName)[0]?.toUpperCase() || 'Y' },
      navigation: { frameKey: playerScalarText(input.frameKey), frameId: playerScalarText(frame?.id), frameName: playerScalarText(frame?.name),
        index, count, previousEnabled: available && navigation.previousEnabled === true,
        nextEnabled: available && navigation.nextEnabled === true, restartEnabled: available && capabilities.restart === true,
        exitEnabled: available && capabilities.exit === true, controlsVisible,
        counterVisible: !deviceAvailable, leadingDividerVisible: controlsVisible, trailingDividerVisible: controlsVisible && !deviceAvailable },
      flows: { available: flowAvailable, anonymousDeepLink: input.flowDeepLink === true && entries.length === 0,
        catalogKey: playerScalarText(input.flowCatalogKey), entries, activeNodeId: playerScalarText(flowModel.active?.nodeId),
        description: readPlayerRichNodes(input.descriptionNodes || []) },
      options: { scaleMode: normalizePrototypePresentScaleMode(state.prototypePlaybackScaleMode),
        contentScaling: normalizePrototypePresentContentScaling(state.prototypePlaybackContentScaling),
        uiHidden: state.prototypePlaybackUiHidden === true, shortcuts: state.prototypePlaybackFigmaShortcuts !== false,
        hints: state.prototypePlaybackHintsOnClick !== false },
      device: { available: deviceAvailable, label: playerScalarText(preset?.deviceName, playerScalarText(settings.value, 'Device')),
        defaultLabel: preset ? `${playerScalarText(preset.deviceName)} ${deviceWidth}×${deviceHeight}` : '',
        presetId: playerScalarText(preset?.identifier ?? preset?.id), width: deviceWidth, height: deviceHeight,
        frameAvailable: deviceAvailable && capabilities.deviceFrame === true, frameShown: state.prototypePlaybackShowDeviceFrame !== false,
        nextScaleMode: prototypePresentNextDeviceScaleMode(state.prototypePlaybackScaleMode || 'fit') },
      accessibility: { settings: accessibilitySettings, enabled: screenReaders,
        statusText: screenReaders ? 'Screenreader support is currently enabled.'
          : 'Screenreader support is currently disabled. To enable it, use the Accessibility settings from the Options menu.',
        semanticKey: playerScalarText(input.semanticKey), tree: screenReaders ? readPlayerSemanticTree(input.semanticModel) : null },
      fullscreen: { available: available && capabilities.fullscreen === true, enabled: input.fullscreen === true },
      offline: { available: available && capabilities.offline === true, requestKey: playerScalarText(input.offline?.requestKey),
        phase: offlinePhase, error: playerScalarText(input.offline?.error) },
      shared: { shareAvailable: available && capabilities.share === true, commentsAvailable: available && capabilities.comments === true,
        commentsOpen: state.prototypePlaybackCommentsOpen === true },
      loading: { phase: loadingPhase, title: playerScalarText(input.loading?.title), message: playerScalarText(input.loading?.message) },
    };
    if (!Number.isSafeInteger(result.version) || result.version < 0) return null;
    return freezePlayerPresentation(result);
  } catch { return null; }
}
