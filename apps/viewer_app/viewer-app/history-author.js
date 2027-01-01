function nonEmpty(value) {
  const normalized = String(value || '').trim();
  return normalized || '';
}

// Resolve the identity for history entries authored in this browser. The
// authenticated `/v1/me` payload is authoritative; decoded manifest metadata
// remains a compatibility fallback for standalone/offline exports.
export function currentHistoryAuthor({ me, meta } = {}) {
  return nonEmpty(me?.display_name)
    || nonEmpty(me?.email)
    || nonEmpty(meta?.user_name)
    || nonEmpty(meta?.author)
    || 'Unknown';
}

// Server history must never borrow the current viewer's identity. If the
// backend cannot attribute an older autosave, present that fact explicitly.
export function serverHistoryAuthor(version) {
  return nonEmpty(version?.created_by_display_name) || 'Unknown';
}
