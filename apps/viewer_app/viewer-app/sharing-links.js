import { prototypePresentFrameHref } from './prototype-flow-preview.js';
import { prototypePresentContentScalingUrl, prototypePresentScaleModeUrl } from './prototype-present-scaling.js';

// Do not propagate session parameters, preview nonces, or diagnostic flags to
// pasted links. The recipient must already have access to the document.
export function sharingLink({ href, pageId, selectionId, mode, frame }) {
  const current = new URL(href);
  const target = new URL('/design/', current.origin);
  const doc = current.searchParams.get('doc');
  const manifest = current.searchParams.get('manifest');
  if (doc) {
    target.searchParams.set('doc', doc);
    for (const key of ['branch', 'branch-id', 'version-id']) {
      const value = current.searchParams.get(key);
      if (value) target.searchParams.set(key, value);
    }
  } else if (manifest) {
    // Local converter jobs are served on this deployment. Never re-publish
    // credentials or signed query strings from an imported manifest URL.
    try {
      const source = new URL(manifest, current);
      if (source.origin === current.origin) target.searchParams.set('manifest', source.pathname);
    } catch { /* Leave an invalid manifest out of the generated URL. */ }
  }
  const hash = new URLSearchParams();
  if (pageId) hash.set('page', pageId);
  if (selectionId) hash.set('selection', selectionId);
  if (mode) hash.set('mode', mode);
  target.hash = hash.toString();
  if (mode === 'prototype' && frame) {
    return prototypePresentFrameHref(target.href, frame) || target.href;
  }
  return target.href;
}

export function sharingEmbedSrc({ link, prototype, scaleMode, contentScaling }) {
  const target = new URL(link);
  target.searchParams.set('embed-host', 'share');
  if (!prototype) return target.href;
  return prototypePresentContentScalingUrl(prototypePresentScaleModeUrl(target.href, scaleMode), contentScaling);
}
