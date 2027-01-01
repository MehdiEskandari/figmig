function normalizedRect(rect) {
  if (!rect) {
    return null;
  }
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width ?? rect.w);
  const height = Number(rect.height ?? rect.h);
  if (
    !Number.isFinite(x)
    || !Number.isFinite(y)
    || !Number.isFinite(width)
    || !Number.isFinite(height)
    || width <= 0
    || height <= 0
  ) {
    return null;
  }
  return { x, y, width, height };
}

function rectsIntersect(left, right) {
  return (
    left.x < right.x + right.width
    && left.y < right.y + right.height
    && left.x + left.width > right.x
    && left.y + left.height > right.y
  );
}

export function createSceneDocumentTileCurrentVisibilityTest(snapshot, viewportWorldRect) {
  const viewport = normalizedRect(viewportWorldRect);
  if (!snapshot?.pageBounds || !viewport) {
    return (tile) => tile?.visible !== false;
  }
  return (tile) => {
    const tileRect = normalizedRect(tile?.rect);
    return !!(tileRect && rectsIntersect(tileRect, viewport));
  };
}
