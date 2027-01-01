import { PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM, prototypeInlinePreviewNonceFromHref } from './prototype-inline-preview-protocol.js';

/** Negative transport observation only. No manifest/node eligibility or achieved effect is inferred. */
export function prototypeInlinePreviewLoaderErrorStartup(href) {
  try {
    const url = new URL(href);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
      || url.searchParams.getAll('prototype-flow-session').length !== 1
      || url.searchParams.getAll('prototype-flow-session-mode').length !== 1
      || url.searchParams.get('prototype-flow-session-mode')?.trim() !== 'preview'
      || url.searchParams.getAll(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM).length !== 1) return null;
    const nodeId = url.searchParams.get('prototype-flow-session')?.trim(), nonce = prototypeInlinePreviewNonceFromHref(url.href);
    return nodeId && nonce ? Object.freeze({ href: url.href, origin: url.origin, nodeId, nonce }) : null;
  } catch { return null; }
}

/** Pins the actual requesting child Document/WindowProxy, parent and declared load before posting.
 * The caller retires on pagehide/request replacement and hands off before native bootstrap.
 * Legacy standalone nonce-less routes intentionally cannot use this authenticated parent protocol. */
export function createPrototypeInlinePreviewLoaderErrorReporter({ windowRef, documentRef, parentWindow, href, isCurrent }) {
  const startup = prototypeInlinePreviewLoaderErrorStartup(href);
  let consumed = false, retired = false;
  const physicalCurrent = () => !retired && !!startup
    && windowRef.document === documentRef && documentRef.defaultView === windowRef
    && windowRef.parent === parentWindow && parentWindow !== windowRef
    && windowRef.location.href === startup.href && windowRef.location.origin === startup.origin
    && typeof parentWindow?.postMessage === 'function';
  const current = () => {
    try {
      return typeof isCurrent === 'function' && isCurrent() === true && physicalCurrent()
        && isCurrent() === true && physicalCurrent();
    } catch { return false; }
  };
  if (!current()) return null;
  const postMessage = parentWindow.postMessage;
  return Object.freeze({
    report(error) {
      if (consumed || typeof error !== 'string' || !error || !current()) return false;
      consumed = true;
      try {
        if (parentWindow.postMessage !== postMessage || !current() || parentWindow.postMessage !== postMessage) return false;
        postMessage.call(parentWindow, Object.freeze({ type: 'figmig:prototype-flow-preview-load-state',
          status: 'error', nodeId: startup.nodeId, nonce: startup.nonce, pageId: '', frameId: '', error }), startup.origin);
        return current(); // A dispatch observation, never achieved child navigation/paint acknowledgement.
      } catch { return false; }
    },
    handoff() { retired = true; },
    retire() { retired = true; },
  });
}
