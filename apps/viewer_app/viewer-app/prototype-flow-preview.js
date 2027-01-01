import {
  PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM,
  prototypeInlinePreviewNonceFromHref,
} from './prototype-inline-preview-protocol.js';

const FLOW_SESSION_PARAM = 'prototype-flow-session';
const FLOW_SESSION_MODE_PARAM = 'prototype-flow-session-mode';

function viewerSurfacePath(pathname, surface) {
  const nextSurface = surface === 'prototype' ? 'proto' : 'design';
  const current = String(pathname || '');
  if (current === '/design' || current === '/proto') {
    return `/${nextSurface}/`;
  }
  if (current.startsWith('/design/')) {
    return `/${nextSurface}/${current.slice('/design/'.length)}`;
  }
  if (current.startsWith('/proto/')) {
    return `/${nextSurface}/${current.slice('/proto/'.length)}`;
  }
  return current;
}

export function prototypeEditorHref(href) {
  let url;
  try {
    url = new URL(String(href || ''));
  } catch {
    return '';
  }
  url.pathname = viewerSurfacePath(url.pathname, 'design');
  url.searchParams.delete(FLOW_SESSION_PARAM);
  url.searchParams.delete(FLOW_SESSION_MODE_PARAM);
  url.searchParams.delete(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM);
  url.searchParams.delete('content-scaling');
  url.searchParams.delete('scaling');
  url.searchParams.delete('hide-ui');
  return url.toString();
}

function prototypeFlowEditorHref(href) {
  let url;
  try {
    url = new URL(String(href || ''));
  } catch {
    return '';
  }
  url.pathname = viewerSurfacePath(url.pathname, 'design');
  url.searchParams.delete(FLOW_SESSION_PARAM);
  url.searchParams.delete(FLOW_SESSION_MODE_PARAM);
  url.searchParams.delete(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM);
  return url.toString();
}

function normalizedLocationId(value) {
  return String(value || '').trim().replace(/:/g, '-');
}

function validFlowStartingPoint(node) {
  return !!(
    node?.id
    && node.pageId
    && node.prototypeStartingPoint
    && typeof node.prototypeStartingPoint === 'object'
  );
}

function validPrototypePresentStart(node) {
  return !!(
    node?.id
    && node.pageId
    && String(node.type || '').trim().toUpperCase() === 'FRAME'
  );
}

function flowSessionUrl(href, node, mode) {
  let url;
  try {
    url = new URL(String(href || ''));
  } catch {
    return '';
  }
  if (mode === 'preview') {
    url.searchParams.delete('hide-ui');
  } else {
    url.pathname = viewerSurfacePath(url.pathname, 'prototype');
  }
  url.searchParams.set(FLOW_SESSION_PARAM, String(node.id));
  url.searchParams.set(FLOW_SESSION_MODE_PARAM, mode);
  const hash = new URLSearchParams(String(url.hash || '').replace(/^#/, ''));
  hash.set('page', normalizedLocationId(node.pageId));
  hash.set('selection', normalizedLocationId(node.id));
  hash.set('mode', 'prototype');
  hash.set('flow', normalizedLocationId(node.id));
  url.hash = hash.toString();
  return url.toString();
}

export function prototypePresentFrameHref(href, node) {
  return validPrototypePresentStart(node)
    ? flowSessionUrl(prototypeFlowEditorHref(href), node, 'present')
    : '';
}

export function prototypeFlowPreviewSession(href, node) {
  if (!validFlowStartingPoint(node)) return null;
  const editorHref = prototypeFlowEditorHref(href);
  if (!editorHref) {
    return null;
  }
  return {
    nodeId: String(node.id),
    pageId: String(node.pageId),
    name: String(node.prototypeStartingPoint.name || 'Flow'),
    editorHref,
    previewHref: flowSessionUrl(editorHref, node, 'preview'),
    presentHref: prototypePresentFrameHref(editorHref, node),
  };
}

export function prototypeFlowPreviewStartup(href, getNodeById) {
  let url;
  try {
    url = new URL(String(href || ''));
  } catch {
    return null;
  }
  const nodeId = String(url.searchParams.get(FLOW_SESSION_PARAM) || '').trim();
  const mode = String(url.searchParams.get(FLOW_SESSION_MODE_PARAM) || '').trim();
  if (!nodeId || !['preview', 'present'].includes(mode) || typeof getNodeById !== 'function') {
    return null;
  }
  const nonce = mode === 'preview' ? prototypeInlinePreviewNonceFromHref(url.href) : '';
  if (mode === 'preview' && url.searchParams.has(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM)
    && (!nonce || url.searchParams.getAll(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM).length !== 1)) {
    return null;
  }
  const node = getNodeById(nodeId) || null;
  if (
    mode === 'preview'
      ? !validFlowStartingPoint(node)
      : !validPrototypePresentStart(node)
  ) {
    return null;
  }
  return {
    nodeId: String(node.id),
    pageId: String(node.pageId),
    mode,
    ...(nonce ? { nonce } : {}),
  };
}
