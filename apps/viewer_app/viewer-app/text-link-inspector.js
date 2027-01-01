function normalizedExternalUrl(value) {
  return String(value || '').trim();
}

function externalUrlCarriers(node) {
  return new Set([
    node?.hyperlinkUrl,
    node?.linkUrl,
    node?.hyperlink?.url,
  ].map(normalizedExternalUrl).filter(Boolean));
}

export function textNodeHasLink(node) {
  if (!node || typeof node !== 'object') {
    return false;
  }
  if (
    externalUrlCarriers(node).size > 0
    || normalizedExternalUrl(node.hyperlinkTargetId)
    || normalizedExternalUrl(node.hyperlink?.targetId)
  ) {
    return true;
  }
  return Array.isArray(node.hyperlinkBoxes) && node.hyperlinkBoxes.some((box) => (
    normalizedExternalUrl(box?.url) || normalizedExternalUrl(box?.targetId)
  ));
}

/**
 * Keep the node-level URL and decoded per-range URL carriers coherent.
 *
 * The Inspector edits the node-level external link. Decoded hyperlink boxes
 * still own their authored bounds, so only boxes that mirror the previous
 * node-level URL are updated. Mixed range links and internal target boxes are
 * intentionally preserved.
 */
export function textNodeWithExternalLinkUrl(node, value) {
  if (!node || typeof node !== 'object') {
    return node;
  }
  const url = normalizedExternalUrl(value);
  const previousUrls = externalUrlCarriers(node);
  const next = { ...node };
  if (url) {
    next.hyperlinkUrl = url;
  } else {
    delete next.hyperlinkUrl;
  }
  delete next.linkUrl;
  if (node.hyperlink && typeof node.hyperlink === 'object') {
    const hyperlink = { ...node.hyperlink };
    delete hyperlink.url;
    if (Object.keys(hyperlink).length) {
      next.hyperlink = hyperlink;
    } else {
      delete next.hyperlink;
    }
  }

  if (!Array.isArray(node.hyperlinkBoxes) || !previousUrls.size) {
    return next;
  }

  next.hyperlinkBoxes = node.hyperlinkBoxes.flatMap((box) => {
    if (!box || typeof box !== 'object') {
      return [box];
    }
    const boxUrl = normalizedExternalUrl(box.url);
    if (!boxUrl || !previousUrls.has(boxUrl)) {
      return [{ ...box }];
    }
    if (url) {
      return [{ ...box, url }];
    }
    const cleared = { ...box };
    delete cleared.url;
    return normalizedExternalUrl(cleared.targetId) ? [cleared] : [];
  });
  return next;
}
