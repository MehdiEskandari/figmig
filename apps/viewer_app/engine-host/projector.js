import { normalizeCommandClipRect, zeroColor } from './batches.js';

export function rotatedRectScreenAabb(x, y, w, h, rotationDegrees = 0) {
  const radians = (Number(rotationDegrees) || 0) * Math.PI / 180;
  if (!(Math.abs(radians) > 0.0001)) {
    return { x, y, w, h };
  }
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const points = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ].map(([localX, localY]) => ({
    x: x + localX * cos - localY * sin,
    y: y + localX * sin + localY * cos,
  }));
  const minX = Math.min(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxX = Math.max(...points.map((point) => point.x));
  const maxY = Math.max(...points.map((point) => point.y));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function projectCommand(command, camera, bounds = null) {
  if (!command) {
    return null;
  }
  const zoom = Math.max(Number(camera?.zoom) || 0, 0.001);
  const panX = Number(camera?.panX) || 0;
  const panY = Number(camera?.panY) || 0;
  const boundsX = Number(bounds?.x) || 0;
  const boundsY = Number(bounds?.y) || 0;
  const viewportWidth = Math.max(Number(camera?.viewportWidth) || 0, 1);
  const viewportHeight = Math.max(Number(camera?.viewportHeight) || 0, 1);
  const projectClipRect = (clipRect) => {
    const normalized = normalizeCommandClipRect(clipRect);
    if (!normalized) {
      return null;
    }
    return {
      x: (normalized.x - boundsX) * zoom + panX,
      y: (normalized.y - boundsY) * zoom + panY,
      w: normalized.w * zoom,
      h: normalized.h * zoom,
    };
  };
  if (command.kind === 'fillRect' || command.kind === 'strokeRect') {
    const x = (command.x - boundsX) * zoom + panX;
    const y = (command.y - boundsY) * zoom + panY;
    const w = command.w * zoom;
    const h = command.h * zoom;
    if (x + w < 0 || y + h < 0 || x > viewportWidth || y > viewportHeight) {
      return null;
    }
    return {
      ...command,
      x,
      y,
      w,
      h,
      lineWidth: Math.max(command.lineWidth || 1, 1),
      clipRect: projectClipRect(command.clipRect),
    };
  }
  if (command.kind === 'fillRoundRect' || command.kind === 'strokeRoundRect') {
    const x = (command.x - boundsX) * zoom + panX;
    const y = (command.y - boundsY) * zoom + panY;
    const w = command.w * zoom;
    const h = command.h * zoom;
    if (x + w < 0 || y + h < 0 || x > viewportWidth || y > viewportHeight) {
      return null;
    }
    return {
      ...command,
      x,
      y,
      w,
      h,
      lineWidth: Math.max((command.lineWidth || 0) * zoom, command.kind === 'strokeRoundRect' ? 1 : 0),
      cornerRadius: Math.max((command.cornerRadius || 0) * zoom, 0),
      clipRect: projectClipRect(command.clipRect),
    };
  }
  if (command.kind === 'imageRect' || command.kind === 'linearGradientRect' || command.kind === 'textGlyph') {
    if (command.screenSpace === true) {
      const x = Number(command.x) || 0;
      const y = Number(command.y) || 0;
      const w = Math.max(Number(command.w) || 0, 0);
      const h = Math.max(Number(command.h) || 0, 0);
      if (x + w < 0 || y + h < 0 || x > viewportWidth || y > viewportHeight) {
        return null;
      }
      return {
        ...command,
        x,
        y,
        w,
        h,
        cornerRadius: Math.max(Number(command.cornerRadius) || 0, 0),
        clipRect: normalizeCommandClipRect(command.clipRect),
      };
    }
    const x = (command.x - boundsX) * zoom + panX;
    const y = (command.y - boundsY) * zoom + panY;
    const w = command.w * zoom;
    const h = command.h * zoom;
    const cullRect = command.kind === 'imageRect'
      ? rotatedRectScreenAabb(x, y, w, h, command.rotation || 0)
      : { x, y, w, h };
    if (
      cullRect.x + cullRect.w < 0 ||
      cullRect.y + cullRect.h < 0 ||
      cullRect.x > viewportWidth ||
      cullRect.y > viewportHeight
    ) {
      return null;
    }
    return {
      ...command,
      x,
      y,
      w,
      h,
      cornerRadius: Math.max((command.cornerRadius || 0) * zoom, 0),
      clipRect: projectClipRect(command.clipRect),
    };
  }
  if (command.kind === 'dropShadowRect') {
    const x = (command.x - boundsX) * zoom + panX;
    const y = (command.y - boundsY) * zoom + panY;
    const w = command.w * zoom;
    const h = command.h * zoom;
    if (x + w < 0 || y + h < 0 || x > viewportWidth || y > viewportHeight) {
      return null;
    }
    const s = command.shadow || {};
    return {
      ...command,
      x,
      y,
      w,
      h,
      shadow: {
        inner: Array.isArray(s.inner)
          ? [s.inner[0] * zoom, s.inner[1] * zoom, s.inner[2] * zoom, s.inner[3] * zoom]
          : [0, 0, w, h],
        sigma: (Number(s.sigma) || 1) * zoom,
        corner: (Number(s.corner) || 0) * zoom,
        color: s.color || zeroColor(),
      },
      clipRect: projectClipRect(command.clipRect),
    };
  }
  if (command.kind === 'backgroundBlurRect') {
    const x = (command.x - boundsX) * zoom + panX;
    const y = (command.y - boundsY) * zoom + panY;
    const w = command.w * zoom;
    const h = command.h * zoom;
    if (x + w < 0 || y + h < 0 || x > viewportWidth || y > viewportHeight) {
      return null;
    }
    return {
      ...command,
      x,
      y,
      w,
      h,
      blurRadius: Math.max((Number(command.blurRadius) || 0) * zoom, 0),
      cornerRadius: Math.max((Number(command.cornerRadius) || 0) * zoom, 0),
      clipRect: projectClipRect(command.clipRect),
    };
  }
  if (command.kind === 'innerShadowRect') {
    const x = (command.x - boundsX) * zoom + panX;
    const y = (command.y - boundsY) * zoom + panY;
    const w = command.w * zoom;
    const h = command.h * zoom;
    if (x + w < 0 || y + h < 0 || x > viewportWidth || y > viewportHeight) {
      return null;
    }
    const s = command.shadow || {};
    return {
      ...command,
      x,
      y,
      w,
      h,
      shadow: {
        sigma: (Number(s.sigma) || 1) * zoom,
        corner: (Number(s.corner) || 0) * zoom,
        offset: Array.isArray(s.offset)
          ? [(Number(s.offset[0]) || 0) * zoom, (Number(s.offset[1]) || 0) * zoom]
          : [0, 0],
        color: s.color || zeroColor(),
      },
      clipRect: projectClipRect(command.clipRect),
    };
  }
  if (command.kind === 'line') {
    const x1 = (command.x1 - boundsX) * zoom + panX;
    const y1 = (command.y1 - boundsY) * zoom + panY;
    const x2 = (command.x2 - boundsX) * zoom + panX;
    const y2 = (command.y2 - boundsY) * zoom + panY;
    if ((x1 < 0 && x2 < 0) || (y1 < 0 && y2 < 0) || (x1 > viewportWidth && x2 > viewportWidth) || (y1 > viewportHeight && y2 > viewportHeight)) {
      return null;
    }
    return {
      ...command,
      x1,
      y1,
      x2,
      y2,
      lineWidth: Math.max(command.lineWidth || 1, 1),
      clipRect: projectClipRect(command.clipRect),
    };
  }
  if (command.kind === 'fillTriangle') {
    const x0 = (command.x0 - boundsX) * zoom + panX;
    const y0 = (command.y0 - boundsY) * zoom + panY;
    const x1 = (command.x1 - boundsX) * zoom + panX;
    const y1 = (command.y1 - boundsY) * zoom + panY;
    const x2 = (command.x2 - boundsX) * zoom + panX;
    const y2 = (command.y2 - boundsY) * zoom + panY;
    const minX = Math.min(x0, x1, x2);
    const minY = Math.min(y0, y1, y2);
    const maxX = Math.max(x0, x1, x2);
    const maxY = Math.max(y0, y1, y2);
    if (maxX < 0 || maxY < 0 || minX > viewportWidth || minY > viewportHeight) {
      return null;
    }
    return {
      ...command,
      x0,
      y0,
      x1,
      y1,
      x2,
      y2,
      clipRect: projectClipRect(command.clipRect),
    };
  }
  return null;
}
