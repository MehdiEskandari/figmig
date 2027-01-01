import {
  canonicalDocumentAssetUrl,
  collectDocumentAssetBindings,
} from './document-asset-resolver.js';

const PORTABLE_ASSET_NAME_RE = /^[a-f0-9]{64}\.(?:png|jpg|webp|gif|svg|mp4|mov|webm)$/i;

export function portableDocumentAssetCandidates({
  documentId,
  manifest,
  imageMap = {},
  renderUrlForAsset = () => '',
} = {}) {
  const grouped = new Map();
  const bindings = collectDocumentAssetBindings(documentId, manifest);
  for (const [assetRef, canonicalUrl] of bindings) {
    if (!grouped.has(canonicalUrl)) {
      grouped.set(canonicalUrl, {
        canonicalUrl,
        assetRefs: new Set(),
        sourceStrings: new Set([canonicalUrl]),
        renderUrl: '',
      });
    }
    const candidate = grouped.get(canonicalUrl);
    candidate.assetRefs.add(assetRef);
    const mappedUrl = typeof imageMap?.[assetRef] === 'string' ? imageMap[assetRef] : '';
    const resolvedUrl = renderUrlForAsset(assetRef, canonicalUrl) || mappedUrl;
    if (mappedUrl) candidate.sourceStrings.add(mappedUrl);
    if (resolvedUrl) {
      candidate.renderUrl = resolvedUrl;
      candidate.sourceStrings.add(resolvedUrl);
    }
  }
  return Array.from(grouped.values()).map((candidate) => ({
    canonicalUrl: candidate.canonicalUrl,
    assetRefs: Array.from(candidate.assetRefs),
    sourceStrings: Array.from(candidate.sourceStrings),
    renderUrl: candidate.renderUrl,
  }));
}

export function portableDocumentAssetPath(canonicalUrl, index = 0, contentType = '') {
  let basename = '';
  try {
    basename = decodeURIComponent(new URL(canonicalUrl).pathname.split('/').pop() || '');
  } catch {
    basename = '';
  }
  if (!PORTABLE_ASSET_NAME_RE.test(basename)) {
    const extensionByMime = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'image/svg+xml': 'svg',
      'video/mp4': 'mp4',
      'video/quicktime': 'mov',
      'video/webm': 'webm',
    };
    const extension = extensionByMime[String(contentType || '').toLowerCase()] || 'bin';
    basename = `asset-${String(Math.max(Number(index) || 0, 0)).padStart(4, '0')}.${extension}`;
  }
  return `document-assets/${basename}`;
}

export function rewritePortableDocumentAssetStrings(manifest, captures = []) {
  const replacements = new Map();
  for (const capture of captures) {
    const portableUrl = `assets/${String(capture?.path || '').replace(/^\/+/, '')}`;
    if (portableUrl === 'assets/') continue;
    for (const source of capture?.sourceStrings || []) {
      if (typeof source === 'string' && source) replacements.set(source, portableUrl);
    }
  }
  const visit = (value) => {
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(item)]));
    }
    if (typeof value === 'string') return replacements.get(value) || value;
    return value;
  };
  return visit(manifest);
}

export function isCanonicalPortableDocumentAsset(documentId, value) {
  return !!canonicalDocumentAssetUrl(documentId, value);
}
