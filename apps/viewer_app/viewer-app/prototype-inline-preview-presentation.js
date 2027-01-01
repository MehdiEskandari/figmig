import { prototypeInlinePreviewGeometry } from './prototype-inline-preview-geometry.js';
import { playerScalarText, playerScalarNumber, playerSafeHref, playerSafeAssetHref, freezePlayerPresentation, copyPlayerScalarShape } from './prototype-player-presentation.js';

function rect(value) {
  if (!value) return null;
  return { x: playerScalarNumber(value.x), y: playerScalarNumber(value.y),
    width: Math.max(playerScalarNumber(value.width), 0), height: Math.max(playerScalarNumber(value.height), 0) };
}
const text = 'string', number = 'number', bool = 'boolean';
export function copyPrototypeInlinePreviewSnapshot(value) {
  try {
    const result = copyPlayerScalarShape(value, {
      version: number, scopeKey: text, openingKey: text, childKey: text, available: bool, open: bool,
      nodeId: text, pageId: text, name: text, previewHref: text, presentHref: text,
      load: { phase: ['idle', 'loading', 'ready', 'error'], message: text },
      navigation: { frameId: text, previousEnabled: bool, nextEnabled: bool },
      geometry: geometry => geometry === null ? null : copyPlayerScalarShape(geometry, {
        mode: ['preset', 'presentation', 'custom'], dialogWidth: number, dialogHeight: number,
        deviceRect: rect, contentRect: rect, sourceImageRect: rect,
        frameHref: text, presetId: text, styleName: text, frameTransform: text,
      }),
      controls: { previous: bool, next: bool, restart: bool, retry: bool, present: bool, close: bool },
    });
    if (!Number.isSafeInteger(result.version) || result.version < 0) return null;
    return freezePlayerPresentation(result);
  } catch { return null; }
}
export function readPrototypeInlinePreviewPresentation(input = {}) {
  try {
    const session = input.session || null, open = !!session;
    const available = input.available === true;
    if (open && (!input.scopeKey || !input.openingKey || !input.childKey)) return null;
    const phase = ['idle', 'loading', 'ready', 'error'].includes(input.load?.phase) ? input.load.phase : 'idle';
    const geometry = input.geometry ?? (session ? prototypeInlinePreviewGeometry({ page: input.page, frame: input.frame,
      viewportWidth: playerScalarNumber(input.viewportWidth), viewportHeight: playerScalarNumber(input.viewportHeight) }) : null);
    if (geometry && !['preset', 'presentation', 'custom'].includes(geometry.mode)) return null;
    const navigation = input.navigation || {}, capabilities = input.capabilities || {};
    const previewHref = playerSafeHref(session?.previewHref, { hash: false });
    const presentHref = playerSafeHref(session?.presentHref, { hash: false });
    if (open && (!previewHref || !playerScalarText(session.nodeId))) return null;
    const result = {
      version: playerScalarNumber(input.version), scopeKey: playerScalarText(input.scopeKey),
      openingKey: playerScalarText(input.openingKey), childKey: playerScalarText(input.childKey), available, open,
      nodeId: playerScalarText(session?.nodeId), pageId: playerScalarText(session?.pageId), name: playerScalarText(session?.name),
      previewHref, presentHref, load: { phase, message: playerScalarText(input.load?.message,
        phase === 'error' ? 'Couldn’t load prototype. Use Restart to try again.' : phase === 'loading' ? 'Loading prototype…' : '') },
      navigation: { frameId: playerScalarText(navigation.frameId), previousEnabled: navigation.previousEnabled === true,
        nextEnabled: navigation.nextEnabled === true },
      geometry: geometry ? { mode: geometry.mode, dialogWidth: Math.max(playerScalarNumber(geometry.dialogWidth), 0),
        dialogHeight: Math.max(playerScalarNumber(geometry.dialogHeight), 0), deviceRect: rect(geometry.deviceRect),
        contentRect: rect(geometry.contentRect), sourceImageRect: rect(geometry.sourceImageRect),
        frameHref: playerSafeAssetHref(geometry.frameUrl), presetId: playerScalarText(geometry.presetIdentifier),
        styleName: playerScalarText(geometry.styleName), frameTransform: playerScalarText(geometry.frameTransform, 'none') } : null,
      controls: { previous: open && available && phase === 'ready' && navigation.previousEnabled === true,
        next: open && available && phase === 'ready' && navigation.nextEnabled === true,
        restart: open && available && phase === 'ready' && capabilities.restart === true,
        retry: open && available && phase !== 'ready' && capabilities.retry === true,
        present: open && available && !!presentHref && capabilities.present === true,
        close: open && available && capabilities.close === true },
    };
    if (!Number.isSafeInteger(result.version) || result.version < 0) return null;
    return freezePlayerPresentation(result);
  } catch { return null; }
}
