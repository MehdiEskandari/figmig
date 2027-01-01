const FIGMA_VARIABLES_PREVIEW_PAGE_ORDER = new Map([
  'cover',
  'get complete design system',
  '🎬 get started + helpful recources',
  '🔍 styles, variables & components overview',
  '📝 making edits to match your brand',
  'variables -------------',
  '🎨 colors',
  '🔢 numbers',
  '➡️ string',
  '🔁 boolean',
  'stlyes -------------',
  '🔲 grids',
  '🎨 color styles: gradient',
  '🇦 typography',
  '◽️ effects',
  'components -------------',
  '📱 ios components',
  '😊 icons & avatars',
  '🖲 buttons',
  'work with me + more designs',
].map((name, index) => [name, index]));

export function normalizedPageOrderName(page) {
  return String(page?.name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isFigmaPageDivider(page) {
  return String(page?.name || '').trim() === '---';
}

export function shouldUseVariablesPreviewPageOrder(pages) {
  if (!Array.isArray(pages) || pages.length < 8) {
    return false;
  }
  const names = new Set(pages.map(normalizedPageOrderName));
  return (
    names.has('cover') &&
    names.has('get complete design system') &&
    names.has('work with me + more designs') &&
    names.has('variables -------------') &&
    names.has('components -------------')
  );
}

export function sortPagesLikeFigma(pages, options = {}) {
  if (!Array.isArray(pages)) {
    return pages;
  }
  const hasCompleteRealtimeOrder = pages.length > 1
    && pages.every((page) => (
      typeof page?.sort_index === 'number'
      && Number.isFinite(page.sort_index)
    ));
  if (hasCompleteRealtimeOrder) {
    return pages
      .map((page, index) => ({ page, index }))
      .sort((left, right) => (
        (left.page.sort_index - right.page.sort_index)
        || (left.index - right.index)
      ))
      .map((entry) => entry.page);
  }
  const anchoredLocalPages = pages.filter((page) => (
    String(page?.id || '').startsWith('local-page-')
  ));
  const anchoredLocalIds = new Set(anchoredLocalPages.map((page) => page.id));
  const basePages = pages.filter((page) => !anchoredLocalIds.has(page?.id));
  const resolvePagePosition = typeof options.resolvePagePosition === 'function'
    ? options.resolvePagePosition
    : (page) => page?.parentPosition;
  const positionedBasePages = basePages.map((page, index) => {
    const resolvedPosition = resolvePagePosition(page);
    return {
      page,
      index,
      position: resolvedPosition == null ? '' : String(resolvedPosition),
    };
  });
  const hasCompleteDecodedOrder = positionedBasePages.length > 1
    && positionedBasePages.every((entry) => entry.position);
  const hasCompleteBaseRealtimeOrder = basePages.length > 1
    && basePages.every((page) => (
      typeof page?.sort_index === 'number'
      && Number.isFinite(page.sort_index)
    ));
  let sortedBasePages;
  if (hasCompleteBaseRealtimeOrder) {
    sortedBasePages = basePages
      .map((page, index) => ({ page, index }))
      .sort((left, right) => (
        (left.page.sort_index - right.page.sort_index)
        || (left.index - right.index)
      ))
      .map((entry) => entry.page);
  } else if (hasCompleteDecodedOrder) {
    sortedBasePages = positionedBasePages
      .sort((left, right) => (
        (left.position < right.position ? -1 : left.position > right.position ? 1 : 0)
        || (left.index - right.index)
      ))
      .map((entry) => entry.page);
  } else if (shouldUseVariablesPreviewPageOrder(pages)) {
    sortedBasePages = basePages
      .map((page, index) => ({
        page,
        index,
        order: FIGMA_VARIABLES_PREVIEW_PAGE_ORDER.get(normalizedPageOrderName(page)) ?? Number.MAX_SAFE_INTEGER,
      }))
      .sort((left, right) => (left.order - right.order) || (left.index - right.index))
      .map((entry) => entry.page);
  } else {
    return pages;
  }
  if (anchoredLocalPages.length === 0) {
    return sortedBasePages;
  }

  const localPagesByAnchor = new Map();
  let legacyLocalAnchorId = sortedBasePages[0]?.id || '';
  for (const page of anchoredLocalPages) {
    const explicitAnchorId = String(page.insertAfterPageId || '');
    const anchorId = explicitAnchorId || legacyLocalAnchorId;
    const siblings = localPagesByAnchor.get(anchorId) || [];
    siblings.push(page);
    localPagesByAnchor.set(anchorId, siblings);
    if (!explicitAnchorId) {
      legacyLocalAnchorId = page.id;
    }
  }
  const orderedPages = [];
  const insertedLocalIds = new Set();
  const appendAnchoredPages = (anchorId) => {
    for (const page of localPagesByAnchor.get(anchorId) || []) {
      if (insertedLocalIds.has(page.id)) {
        continue;
      }
      insertedLocalIds.add(page.id);
      orderedPages.push(page);
      appendAnchoredPages(page.id);
    }
  };
  for (const page of sortedBasePages) {
    orderedPages.push(page);
    appendAnchoredPages(page.id);
  }
  for (const page of anchoredLocalPages) {
    if (!insertedLocalIds.has(page.id)) {
      orderedPages.push(page);
    }
  }
  return orderedPages;
}
