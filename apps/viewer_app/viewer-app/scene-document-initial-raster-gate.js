export function uniqueSceneDocumentRasterAssetHrefs(template) {
  const hrefs = new Set();
  for (const entry of template?.imageEntries || []) {
    const href = String(entry?.sourceHref || '');
    if (href) {
      hrefs.add(href);
    }
  }
  return Array.from(hrefs);
}

export function shouldWaitForInitialDocumentRasterResources({
  viewerReady = false,
  hasRasterImage = false,
  fontReady = false,
  pendingAssets = 0,
} = {}) {
  return !!(
    !viewerReady
    && !hasRasterImage
    && (
      !fontReady
      || Math.max(Number(pendingAssets) || 0, 0) > 0
    )
  );
}
