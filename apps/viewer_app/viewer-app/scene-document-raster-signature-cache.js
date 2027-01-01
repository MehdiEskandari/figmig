export function createSceneDocumentRasterSignatureCache(hashMarkup) {
  if (typeof hashMarkup !== 'function') {
    throw new TypeError('hashMarkup must be a function');
  }

  let hasCachedRawMarkup = false;
  let cachedRawMarkup = '';
  let cachedRawSignature = '';

  return {
    signatureFor(rawMarkup, revisions = {}) {
      const normalizedMarkup = String(rawMarkup || '');
      const cacheHit = hasCachedRawMarkup && cachedRawMarkup === normalizedMarkup;
      if (!cacheHit) {
        cachedRawMarkup = normalizedMarkup;
        cachedRawSignature = String(hashMarkup(normalizedMarkup) || '');
        hasCachedRawMarkup = true;
      }
      return {
        cacheHit,
        rawSignature: cachedRawSignature,
        signature: `${revisions.fontRevision ?? 0}:${revisions.assetRevision ?? 0}:${cachedRawSignature}`,
      };
    },
  };
}
