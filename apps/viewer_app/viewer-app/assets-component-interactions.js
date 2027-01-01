export function assetComponentInsertionOffset(source, worldPoint) {
  if (!source || !worldPoint) {
    return null;
  }
  const width = Math.max(Number(source.width) || 160, 1);
  const height = Math.max(Number(source.height) || 80, 1);
  const worldX = Number(worldPoint.worldX);
  const worldY = Number(worldPoint.worldY);
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) {
    return null;
  }
  const round = (value) => Math.round(value * 100) / 100;
  return {
    x: round(worldX - width / 2 - (Number(source.x) || 0)),
    y: round(worldY - height / 2 - (Number(source.y) || 0)),
  };
}
