export const PAGE_PANEL_SCROLL_PADDING: number;
export function shouldRevealActivePageRow(activePageId: string, lastRevealedPageId: string): boolean;
export function revealActivePageRow(pageTabs: HTMLElement | null, options?: { scrollPadding?: number; target?: HTMLElement }): boolean;
