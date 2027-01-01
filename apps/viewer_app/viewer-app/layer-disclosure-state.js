export const LAYER_DISCLOSURE_STATE_VERSION = 1;

function normalizedId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function sanitizedLayerDisclosureIds(pageId, candidateIds, validLayerIds) {
  const normalizedPageId = normalizedId(pageId);
  if (!normalizedPageId) {
    return new Set();
  }
  const valid = validLayerIds instanceof Set
    ? validLayerIds
    : new Set(Array.from(validLayerIds || []).map(normalizedId).filter(Boolean));
  const sanitized = new Set([normalizedPageId]);
  for (const candidateId of candidateIds || []) {
    const id = normalizedId(candidateId);
    if (id && valid.has(id)) {
      sanitized.add(id);
    }
  }
  return sanitized;
}

export function readLayerDisclosureState(value, validPageIds) {
  const pages = new Map();
  if (
    !value
    || typeof value !== 'object'
    || Number(value.version) !== LAYER_DISCLOSURE_STATE_VERSION
    || !value.pages
    || typeof value.pages !== 'object'
  ) {
    return pages;
  }
  const validPages = validPageIds instanceof Set
    ? validPageIds
    : new Set(Array.from(validPageIds || []).map(normalizedId).filter(Boolean));
  for (const [rawPageId, rawIds] of Object.entries(value.pages)) {
    const pageId = normalizedId(rawPageId);
    if (!pageId || !validPages.has(pageId) || !Array.isArray(rawIds)) {
      continue;
    }
    pages.set(
      pageId,
      new Set(rawIds.map(normalizedId).filter(Boolean)),
    );
  }
  return pages;
}

export function layerDisclosureStateForStorage(disclosureByPageId, validPageIds) {
  const validPages = validPageIds instanceof Set
    ? validPageIds
    : new Set(Array.from(validPageIds || []).map(normalizedId).filter(Boolean));
  const pages = {};
  const pageEntries = disclosureByPageId instanceof Map
    ? Array.from(disclosureByPageId.entries())
    : [];
  pageEntries
    .filter(([pageId]) => validPages.has(normalizedId(pageId)))
    .sort(([left], [right]) => String(left).localeCompare(String(right)))
    .forEach(([rawPageId, rawIds]) => {
      const pageId = normalizedId(rawPageId);
      pages[pageId] = Array.from(rawIds || [])
        .map(normalizedId)
        .filter(Boolean)
        .sort((left, right) => left.localeCompare(right));
    });
  return {
    version: LAYER_DISCLOSURE_STATE_VERSION,
    pages,
  };
}
