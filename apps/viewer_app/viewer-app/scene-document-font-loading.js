export const SCENE_DOCUMENT_FONT_BLOCK_TIMEOUT_MS = 1500;

function normalizedFamily(value, normalizeFamily) {
  const primary = String(value || '')
    .split(',')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '');
  if (!primary) return '';
  return typeof normalizeFamily === 'function'
    ? String(normalizeFamily(primary) || '').trim()
    : primary.toLowerCase();
}

function addFamily(families, value, normalizeFamily) {
  const normalized = normalizedFamily(value, normalizeFamily);
  if (normalized) families.add(normalized);
}

function addTextStyleEntryFamilies(families, entries, normalizeFamily) {
  if (!Array.isArray(entries)) return;
  for (const entry of entries) {
    addFamily(families, entry?.fontFamily, normalizeFamily);
    addFamily(families, entry?.style?.fontFamily, normalizeFamily);
  }
}

/**
 * Build the font-family dependency set once per page. Loading every face in a
 * multi-page design before the first raster can turn one unrelated/missing
 * face into a global viewer deadlock.
 */
export function buildSceneDocumentPageFontFamilyIndex(
  nodes,
  { normalizeFamily } = {},
) {
  const index = new Map();
  for (const node of Array.isArray(nodes) ? nodes : []) {
    if (node?.type !== 'TEXT' || !node?.pageId) continue;
    let families = index.get(node.pageId);
    if (!families) {
      families = new Set();
      index.set(node.pageId, families);
    }
    addFamily(families, node.fontFamily, normalizeFamily);
    addTextStyleEntryFamilies(families, node.textStyleRuns, normalizeFamily);
    addTextStyleEntryFamilies(families, node.textStyledLineSegments, normalizeFamily);
  }
  return index;
}

export function sceneDocumentPageFontFamilies(index, pageId) {
  const families = index instanceof Map ? index.get(pageId) : null;
  return families instanceof Set ? new Set(families) : new Set();
}

export function sceneDocumentFontDescriptorMatchesFamilies(
  descriptor,
  families,
  { normalizeFamily } = {},
) {
  if (!(families instanceof Set) || families.size === 0) return false;
  return families.has(normalizedFamily(descriptor?.family, normalizeFamily));
}

/**
 * `FontFaceSet.load()` is allowed to remain pending (for example, a broken
 * local font source). Keep the exact load alive for a later atomic reraster,
 * but bound how long it can block the first usable document frame.
 */
export function boundedSceneDocumentFontLoad(
  exactLoad,
  {
    timeoutMs = SCENE_DOCUMENT_FONT_BLOCK_TIMEOUT_MS,
    setTimer = (callback, delay) => setTimeout(callback, delay),
    clearTimer = (timer) => clearTimeout(timer),
  } = {},
) {
  const startedAt = typeof performance !== 'undefined' && performance?.now
    ? performance.now()
    : Date.now();
  const exactPromise = Promise.resolve(exactLoad).then(
    () => ({ outcome: 'settled' }),
    () => ({ outcome: 'settled' }),
  );
  let timer = null;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimer(() => resolve({ outcome: 'timeout' }), Math.max(Number(timeoutMs) || 0, 0));
  });
  const blockingPromise = Promise.race([exactPromise, timeoutPromise]).then((result) => {
    if (result.outcome === 'settled' && timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    const endedAt = typeof performance !== 'undefined' && performance?.now
      ? performance.now()
      : Date.now();
    return {
      ...result,
      durationMs: Math.max(endedAt - startedAt, 0),
    };
  });
  return { blockingPromise, exactPromise };
}
