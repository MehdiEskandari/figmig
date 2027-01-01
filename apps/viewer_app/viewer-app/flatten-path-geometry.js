function finiteMetric(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizedMatrix(matrix) {
  const source = Array.isArray(matrix)
    ? matrix
    : [matrix?.a, matrix?.b, matrix?.c, matrix?.d, matrix?.tx, matrix?.ty];
  if (source.length !== 6 || source.some((value) => !Number.isFinite(Number(value)))) {
    return [1, 0, 0, 1, 0, 0];
  }
  return source.map(Number);
}

function cloneValue(value) {
  return typeof value === 'undefined' ? undefined : JSON.parse(JSON.stringify(value));
}

function pathItems(item) {
  if (!item) return [];
  if (item.className === 'Path') return [item];
  return (item.children || []).flatMap((child) => pathItems(child));
}

function formattedMetric(value, precision) {
  const scale = 10 ** precision;
  const rounded = Math.round(finiteMetric(value) * scale) / scale;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function absoluteEditablePathData(item, precision = 6) {
  const contours = [];
  for (const path of pathItems(item)) {
    const segments = Array.from(path?.segments || []);
    if (segments.length < 2) continue;
    const pointToken = (point) => `${formattedMetric(point?.x, precision)} ${formattedMetric(point?.y, precision)}`;
    const commands = [`M ${pointToken(segments[0].point)}`];
    const segmentCount = path.closed ? segments.length : segments.length - 1;
    for (let index = 0; index < segmentCount; index += 1) {
      const start = segments[index];
      const end = segments[(index + 1) % segments.length];
      const control1 = start.point.add(start.handleOut);
      const control2 = end.point.add(end.handleIn);
      if (start.handleOut.isZero() && end.handleIn.isZero()) {
        commands.push(`L ${pointToken(end.point)}`);
      } else {
        commands.push(`C ${pointToken(control1)} ${pointToken(control2)} ${pointToken(end.point)}`);
      }
    }
    if (path.closed) commands.push('Z');
    contours.push(commands.join(' '));
  }
  return contours.join(' ');
}

function paintWithOpacity(paint, opacity) {
  const next = cloneValue(paint);
  if (!next) return next;
  const sourceOpacity = Number.isFinite(Number(next.opacity)) ? Number(next.opacity) : 1;
  next.opacity = Math.max(0, Math.min(sourceOpacity * opacity, 1));
  return next;
}

function pathPaintOverrides(record, layer) {
  const opacity = Math.max(0, Math.min(finiteMetric(layer?.opacity, 1), 1));
  if (Array.isArray(record?.paints)) {
    return { paints: record.paints.map((paint) => paintWithOpacity(paint, opacity)) };
  }
  if (record?.paint) {
    return { paint: paintWithOpacity(record.paint, opacity) };
  }
  const paints = Array.isArray(layer?.paints)
    ? layer.paints.filter(Boolean).map((paint) => paintWithOpacity(paint, opacity))
    : [];
  if (paints.length === 1) return { paint: paints[0] };
  if (paints.length > 1) return { paints };
  return {};
}

function pathItem(scope, record, matrix) {
  const svgPath = String(record?.svgPath || '').trim();
  if (!svgPath) return null;
  const item = new scope.CompoundPath({
    pathData: svgPath,
    fillRule: String(record?.windingRule || '').toUpperCase() === 'ODD' ? 'evenodd' : 'nonzero',
    insert: false,
  });
  if (!item?.children?.length) {
    item.remove();
    return null;
  }
  item.transform(new scope.Matrix(...normalizedMatrix(matrix)));
  return item;
}

/**
 * Materializes an ordered stack of already-renderable vector layers into one
 * editable vector-path collection. Paths are transformed into a shared space
 * but deliberately not boolean-unioned: Figma Flatten preserves overlapping
 * contours and their paint order inside the resulting Vector node.
 */
export function materializeFlattenedPaths(paperApi, options = {}) {
  if (typeof paperApi?.PaperScope !== 'function') {
    throw new TypeError('Flatten path materialization requires Paper.js.');
  }
  const layers = (Array.isArray(options.layers) ? options.layers : [])
    .filter((layer) => Array.isArray(layer?.vectorPaths) && layer.vectorPaths.length);
  if (!layers.length) return null;

  const scope = new paperApi.PaperScope();
  scope.setup(new scope.Size(1, 1));
  const entries = [];
  try {
    layers.forEach((layer) => {
      layer.vectorPaths.forEach((record) => {
        const item = pathItem(scope, record, layer.matrix);
        if (!item || item.isEmpty?.()) {
          item?.remove?.();
          return;
        }
        entries.push({ item, record, paintOverrides: pathPaintOverrides(record, layer) });
      });
    });
    if (!entries.length) return null;

    const bounds = entries.reduce((acc, entry) => {
      const itemBounds = entry.item.bounds;
      if (!itemBounds) return acc;
      if (!acc) {
        return {
          left: finiteMetric(itemBounds.left),
          top: finiteMetric(itemBounds.top),
          right: finiteMetric(itemBounds.right),
          bottom: finiteMetric(itemBounds.bottom),
        };
      }
      acc.left = Math.min(acc.left, finiteMetric(itemBounds.left));
      acc.top = Math.min(acc.top, finiteMetric(itemBounds.top));
      acc.right = Math.max(acc.right, finiteMetric(itemBounds.right));
      acc.bottom = Math.max(acc.bottom, finiteMetric(itemBounds.bottom));
      return acc;
    }, null);
    if (!bounds || !(bounds.right - bounds.left > 0.000001 && bounds.bottom - bounds.top > 0.000001)) {
      return null;
    }

    const precision = Math.max(0, Math.min(Number(options.precision) || 6, 12));
    const vectorPaths = [];
    entries.forEach(({ item, record, paintOverrides }) => {
      item.translate(new scope.Point(-bounds.left, -bounds.top));
      const svgPath = absoluteEditablePathData(item, precision);
      if (!svgPath) return;
      vectorPaths.push({
        svgPath,
        windingRule: String(record?.windingRule || '').toUpperCase() === 'ODD' ? 'ODD' : 'NONZERO',
        ...paintOverrides,
      });
    });
    if (!vectorPaths.length) return null;
    return {
      x: finiteMetric(bounds.left),
      y: finiteMetric(bounds.top),
      width: finiteMetric(bounds.right - bounds.left),
      height: finiteMetric(bounds.bottom - bounds.top),
      vectorPaths,
      contourCount: entries.reduce((count, entry) => count + pathItems(entry.item).length, 0),
    };
  } finally {
    entries.forEach((entry) => entry.item?.remove?.());
    scope.project?.remove?.();
  }
}

function decodedGlyphMatrix(glyph) {
  const fontSize = Math.max(finiteMetric(glyph?.fontSize, 1), 0.000001);
  const rotation = finiteMetric(glyph?.rotation, 0);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return [
    fontSize * cos,
    fontSize * sin,
    fontSize * sin,
    -fontSize * cos,
    finiteMetric(glyph?.x),
    finiteMetric(glyph?.y),
  ];
}

function decorationRectPath(rect) {
  const x = finiteMetric(rect?.x);
  const y = finiteMetric(rect?.y);
  const width = Math.max(finiteMetric(rect?.width), 0);
  const height = Math.max(finiteMetric(rect?.height), 0);
  if (!(width > 0 && height > 0)) return '';
  return `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height} L ${x} ${y + height} Z`;
}

/**
 * Converts fig-kiwi's decoded, normalized glyph outlines into the same ordered
 * editable path representation used by Flatten. This is the exact source used
 * by the canvas renderer, so imported text remains outlineable even when its
 * original font file is unavailable on the viewing machine.
 */
export function materializeDecodedTextPaths(paperApi, options = {}) {
  const paint = cloneValue(options.paint);
  const glyphLayers = (Array.isArray(options.glyphs) ? options.glyphs : [])
    .filter((glyph) => String(glyph?.path || '').trim() && !glyph?.colorEmoji)
    .map((glyph) => ({
      vectorPaths: [{
        svgPath: glyph.path,
        windingRule: 'NONZERO',
        ...(paint ? { paint: cloneValue(paint) } : {}),
      }],
      matrix: decodedGlyphMatrix(glyph),
    }));
  const decorationLayers = (Array.isArray(options.decorationRects) ? options.decorationRects : [])
    .map((rect) => decorationRectPath(rect))
    .filter(Boolean)
    .map((svgPath) => ({
      vectorPaths: [{
        svgPath,
        windingRule: 'NONZERO',
        ...(paint ? { paint: cloneValue(paint) } : {}),
      }],
      matrix: [1, 0, 0, 1, 0, 0],
    }));
  const geometry = materializeFlattenedPaths(paperApi, {
    layers: glyphLayers.concat(decorationLayers),
    precision: options.precision,
  });
  if (!geometry) return null;
  return {
    ...geometry,
    x: finiteMetric(options.originX) + geometry.x,
    y: finiteMetric(options.originY) + geometry.y,
  };
}

/**
 * Materializes decoded text as one editable geometry per rendered glyph. This
 * is the hierarchy Figma's Outline stroke command uses for text, while
 * materializeDecodedTextPaths remains the single-Vector Flatten owner.
 */
export function materializeDecodedTextGlyphPaths(paperApi, options = {}) {
  if (typeof paperApi?.PaperScope !== 'function') {
    throw new TypeError('Decoded glyph path materialization requires Paper.js.');
  }
  const glyphs = Array.isArray(options.glyphs) ? options.glyphs : [];
  const decorations = Array.isArray(options.decorationRects) ? options.decorationRects : [];
  const sourceText = String(options.sourceText || '');
  const paint = cloneValue(options.paint);
  const originX = finiteMetric(options.originX);
  const originY = finiteMetric(options.originY);
  const precision = Math.max(0, Math.min(Number(options.precision) || 6, 12));
  const scope = new paperApi.PaperScope();
  scope.setup(new scope.Size(1, 1));
  const geometries = [];
  const geometryForLayer = (layer, metadata) => {
    const record = layer.vectorPaths[0];
    const item = pathItem(scope, record, layer.matrix);
    if (!item || item.isEmpty?.()) {
      item?.remove?.();
      return null;
    }
    try {
      const bounds = item.bounds;
      if (!bounds || !(bounds.width > 0.000001 && bounds.height > 0.000001)) {
        return null;
      }
      const left = finiteMetric(bounds.left);
      const top = finiteMetric(bounds.top);
      item.translate(new scope.Point(-left, -top));
      const svgPath = absoluteEditablePathData(item, precision);
      if (!svgPath) return null;
      return {
        ...metadata,
        x: originX + left,
        y: originY + top,
        width: finiteMetric(bounds.width),
        height: finiteMetric(bounds.height),
        vectorPaths: [{
          svgPath,
          windingRule: 'NONZERO',
          ...pathPaintOverrides(record, layer),
        }],
      };
    } finally {
      item.remove?.();
    }
  };
  try {
    glyphs.forEach((glyph, glyphIndex) => {
      const svgPath = String(glyph?.path || '').trim();
      if (!svgPath || glyph?.colorEmoji) return;
      const firstCharacter = Math.max(0, Math.trunc(finiteMetric(glyph?.firstCharacter)));
      let nextCharacter = sourceText.length;
      for (let index = glyphIndex + 1; index < glyphs.length; index += 1) {
        const candidate = Math.trunc(finiteMetric(glyphs[index]?.firstCharacter, firstCharacter));
        if (candidate > firstCharacter) {
          nextCharacter = candidate;
          break;
        }
      }
      const geometry = geometryForLayer({
        vectorPaths: [{
          svgPath,
          windingRule: 'NONZERO',
          ...(paint ? { paint: cloneValue(paint) } : {}),
        }],
        matrix: decodedGlyphMatrix(glyph),
      }, {
        character: sourceText.slice(firstCharacter, nextCharacter),
        entryIndex: 0,
        glyphIndex,
        sourceIndex: firstCharacter,
        kind: 'glyph',
      });
      if (geometry) geometries.push(geometry);
    });
    decorations.forEach((rect, decorationIndex) => {
      const svgPath = decorationRectPath(rect);
      if (!svgPath) return;
      const geometry = geometryForLayer({
        vectorPaths: [{
          svgPath,
          windingRule: 'NONZERO',
          ...(paint ? { paint: cloneValue(paint) } : {}),
        }],
        matrix: [1, 0, 0, 1, 0, 0],
      }, {
        character: '',
        entryIndex: 0,
        glyphIndex: glyphs.length + decorationIndex,
        sourceIndex: sourceText.length,
        kind: 'decoration',
      });
      if (geometry) geometries.push(geometry);
    });
    return geometries;
  } finally {
    scope.project?.remove?.();
  }
}

export const flattenPathGeometryInternals = Object.freeze({
  absoluteEditablePathData,
  decodedGlyphMatrix,
  decorationRectPath,
  normalizedMatrix,
  paintWithOpacity,
});
