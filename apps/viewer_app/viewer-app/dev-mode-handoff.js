function normalizedRevision(value) {
  if (value == null || String(value).trim() === '') return null;
  const revision = Number(value);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : null;
}

function locationId(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.startsWith('local-node-') ? raw : raw.replace(/:/g, '-');
}

export function buildDevModeHandoffLink({
  href,
  nodeId = '',
  pageId = '',
  documentRevision = null,
  versionId = '',
} = {}) {
  const url = new URL(String(href || 'http://localhost/'));
  const hash = new URLSearchParams();
  const normalizedPageId = locationId(pageId);
  const normalizedNodeId = locationId(nodeId);
  if (normalizedPageId) hash.set('page', normalizedPageId);
  if (normalizedNodeId) hash.set('selection', normalizedNodeId);
  hash.set('mode', 'handoff');
  url.hash = hash.toString();

  const revision = normalizedRevision(documentRevision);
  if (revision === null) {
    url.searchParams.delete('handoff-revision');
  } else {
    url.searchParams.set('handoff-revision', String(revision));
  }
  const normalizedVersionId = String(versionId || '').trim();
  if (normalizedVersionId) {
    url.searchParams.set('version-id', normalizedVersionId);
  } else {
    url.searchParams.delete('version-id');
  }
  return url.toString();
}

export function devModeHandoffRevisionInfo(href, currentRevision = null) {
  let requestedRevision = null;
  let versionId = '';
  try {
    const url = new URL(String(href || 'http://localhost/'));
    requestedRevision = normalizedRevision(url.searchParams.get('handoff-revision'));
    versionId = String(url.searchParams.get('version-id') || '');
  } catch (_error) {
  }
  const current = normalizedRevision(currentRevision);
  const status = requestedRevision === null
    ? 'unpinned'
    : current === null
      ? 'unavailable'
      : requestedRevision === current
        ? 'current'
        : 'stale';
  return {
    requestedRevision,
    currentRevision: current,
    versionId,
    status,
    pinned: requestedRevision !== null || !!versionId,
  };
}
