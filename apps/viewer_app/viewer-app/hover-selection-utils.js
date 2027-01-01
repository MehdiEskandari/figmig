export function directHoveredChildIdForSelectedChain(chain, selectedId) {
  if (!Array.isArray(chain) || !chain.length || !selectedId) {
    return null;
  }
  const selectedIndex = chain.findIndex((node) => node?.id === selectedId);
  if (selectedIndex <= 0) {
    return null;
  }
  return chain[selectedIndex - 1]?.id || null;
}

export function shouldUpdateOverlayForChromeTransition({
  previousSelection = false,
  nextSelection = false,
  previousHover = false,
  nextHover = false,
} = {}) {
  return !!(previousSelection || nextSelection || previousHover || nextHover);
}

export function hoverStructureWorldRectHasArea(rect, minimumArea = 0.01) {
  const width = Math.max(Number(rect?.width ?? rect?.w) || 0, 0);
  const height = Math.max(Number(rect?.height ?? rect?.h) || 0, 0);
  return (width * height) > Math.max(Number(minimumArea) || 0, 0);
}
