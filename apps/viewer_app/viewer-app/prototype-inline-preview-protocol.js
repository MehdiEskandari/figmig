/** Private parent/child protocol helpers. A matching message is an observation,
 * never an acknowledgement that a navigation, paint or browser effect succeeded.
 * Main must supply the current native opening, exact WindowProxy and load nonce. */
export const PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM = 'prototype-flow-preview-nonce';
const LOAD_TYPE = 'figmig:prototype-flow-preview-load-state';
const STATE_TYPE = 'figmig:prototype-flow-preview-state';
const COMMAND_TYPE = 'figmig:prototype-flow-preview-command';
const COMMANDS = new Set(['previous', 'next', 'restart']);
const nonceValid = value => typeof value === 'string'
  && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const text = value => typeof value === 'string' ? value : '';

export function prototypeInlinePreviewNonceHref(href, nonce) {
  if (!nonceValid(nonce)) return '';
  try {
    const url = new URL(href);
    if (url.searchParams.get('prototype-flow-session-mode') !== 'preview'
      || !url.searchParams.get('prototype-flow-session')) return '';
    url.searchParams.set(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM, nonce);
    return url.toString();
  } catch { return ''; }
}

export function prototypeInlinePreviewNonceFromHref(href) {
  try {
    const value = new URL(href).searchParams.get(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM);
    return nonceValid(value) ? value : '';
  } catch { return ''; }
}

export function prototypeInlinePreviewWithoutNonceHref(href) {
  try {
    const url = new URL(href);
    url.searchParams.delete(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM);
    return url.toString();
  } catch { return ''; }
}

function matches(event, source) {
  return !!(source && source.window && source.origin && source.nodeId
    && nonceValid(source.nonce) && event && event.source === source.window
    && event.origin === source.origin && event.data
    && typeof event.data === 'object'
    && event.data.nodeId === source.nodeId && event.data.nonce === source.nonce);
}

/** Validates the current exact child window, origin, starting node and load.
 * Same iframe WindowProxy + same node after retry still rejects an old nonce.
 * Native opening/access/generation currency must be checked by the caller. */
export function readPrototypeInlinePreviewChildMessage(event, source) {
  try {
    if (!matches(event, source)) return null;
    const data = event.data;
    if (data.type === LOAD_TYPE && ['ready', 'error'].includes(data.status)) {
      return Object.freeze({kind:'load',status:data.status,nodeId:source.nodeId,
        nonce:source.nonce,pageId:text(data.pageId),frameId:text(data.frameId),error:text(data.error)});
    }
    if (data.type === STATE_TYPE) {
      return Object.freeze({kind:'state',nodeId:source.nodeId,nonce:source.nonce,
        frameId:text(data.frameId),previousEnabled:data.previousEnabled === true,
        nextEnabled:data.nextEnabled === true});
    }
    return null;
  } catch { return null; }
}

export function readPrototypeInlinePreviewParentCommand(event, source) {
  try {
    if (!matches(event, source) || event.data.type !== COMMAND_TYPE
      || !COMMANDS.has(event.data.command)) return null;
    return Object.freeze({kind:'command',nodeId:source.nodeId,nonce:source.nonce,
      command:event.data.command});
  } catch { return null; }
}

export function prototypeInlinePreviewCommandMessage(nodeId, nonce, command) {
  if (!text(nodeId) || !nonceValid(nonce) || !COMMANDS.has(command)) return null;
  return Object.freeze({type:COMMAND_TYPE,nodeId,nonce,command});
}
