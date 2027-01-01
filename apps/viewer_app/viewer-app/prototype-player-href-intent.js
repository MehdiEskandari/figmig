/** Pure scalar href policy shared by native projection and React admission.
 * Keep this boundary free of native device assets and runtime services. */
export function playerSafeHref(value, { hash = true, tel = false } = {}) {
  const text = typeof value === 'string' ? value : '';
  if (!text) return '';
  if (hash && text.startsWith('#')) return text;
  try {
    const parsed = new URL(text, 'https://figmig.invalid/');
    return ['http:', 'https:', 'mailto:', ...(tel ? ['tel:'] : [])].includes(parsed.protocol) ? text : '';
  } catch { return ''; }
}

export function capturePlayerHrefIntent(value) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const kind = value.kind, href = value.href;
    if (typeof href !== 'string' || !href || playerSafeHref(href) !== href) return null;
    let intent = null;
    if (kind === 'files') intent = { kind, href };
    else if (kind === 'flow-description') {
      const entryKey = value.entryKey;
      if (typeof entryKey === 'string' && entryKey) intent = { kind, entryKey, href };
    }
    return intent && Object.keys(value).sort().join('|') === Object.keys(intent).sort().join('|')
      ? Object.freeze(intent) : null;
  } catch { return null; }
}
