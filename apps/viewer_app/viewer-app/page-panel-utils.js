export const PAGE_PANEL_SCROLL_PADDING = 24;

export function shouldRevealActivePageRow(activePageId, lastRevealedPageId) {
  const activeId = String(activePageId || '');
  return !!activeId && activeId !== String(lastRevealedPageId || '');
}

export function pagePanelRevealScrollTop({
  scrollTop,
  viewportHeight,
  rowTop,
  rowBottom,
  scrollPadding = PAGE_PANEL_SCROLL_PADDING,
} = {}) {
  const currentScrollTop = Math.max(0, Number(scrollTop) || 0);
  const height = Math.max(0, Number(viewportHeight) || 0);
  const top = Number(rowTop);
  const bottom = Number(rowBottom);
  const padding = Math.max(0, Number(scrollPadding) || 0);
  if (!height || !Number.isFinite(top) || !Number.isFinite(bottom) || bottom < top) {
    return currentScrollTop;
  }
  const visibleTop = currentScrollTop + padding;
  const visibleBottom = currentScrollTop + height - padding;
  if (top < visibleTop) {
    return Math.max(0, top - padding);
  }
  if (bottom > visibleBottom) {
    return Math.max(0, bottom - height + padding);
  }
  return currentScrollTop;
}

export function revealActivePageRow(pageTabs, options = {}) {
  if (!pageTabs || pageTabs.hidden || pageTabs.style?.display === 'none') {
    return false;
  }
  const activeButton = pageTabs.querySelector?.('.page-button.is-active');
  const activeRow = activeButton?.closest?.('.page-button-row') || activeButton;
  if (!activeRow || !pageTabs.clientHeight) {
    return false;
  }
  const listRect = pageTabs.getBoundingClientRect();
  const rowRect = activeRow.getBoundingClientRect();
  const currentScrollTop = Math.max(0, Number(pageTabs.scrollTop) || 0);
  const nextScrollTop = pagePanelRevealScrollTop({
    scrollTop: currentScrollTop,
    viewportHeight: pageTabs.clientHeight,
    rowTop: currentScrollTop + rowRect.top - listRect.top,
    rowBottom: currentScrollTop + rowRect.bottom - listRect.top,
    scrollPadding: options.scrollPadding,
  });
  if (Math.abs(nextScrollTop - currentScrollTop) > 0.5) {
    pageTabs.scrollTop = nextScrollTop;
  }
  return true;
}
