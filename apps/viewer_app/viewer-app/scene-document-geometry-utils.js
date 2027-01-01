export function createSceneDocumentGeometryUtils({
  nodeById,
  sceneDocumentNodeCenter,
  sceneDocumentVisualRotation,
  sceneDocumentNodeRenderOrigin,
  roundMetric,
  sceneOffsetX,
  sceneOffsetY,
  clipRectFromNode,
  visibleRectForNode,
  effectiveClipRects,
  intersectRects,
  normalizedCornerRadiiForSize,
  figmaCornerRadiiValues,
  roundedRectPathData,
  roundedRectPathDataForNode,
  authoredVectorPathMatchesCurrentBox,
  escapeHtml,
  svgFillRule,
  visibleBackgroundBlurEffects,
}) {
  if (!nodeById || typeof nodeById.get !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires nodeById map');
  }
  if (typeof sceneDocumentNodeCenter !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires sceneDocumentNodeCenter');
  }
  if (typeof sceneDocumentVisualRotation !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires sceneDocumentVisualRotation');
  }
  if (typeof sceneDocumentNodeRenderOrigin !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires sceneDocumentNodeRenderOrigin');
  }
  if (typeof roundMetric !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires roundMetric');
  }
  if (typeof sceneOffsetX !== 'function' || typeof sceneOffsetY !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires sceneOffsetX and sceneOffsetY');
  }
  if (typeof clipRectFromNode !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires clipRectFromNode');
  }
  if (typeof visibleRectForNode !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires visibleRectForNode');
  }
  if (typeof effectiveClipRects !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires effectiveClipRects');
  }
  if (typeof intersectRects !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires intersectRects');
  }
  if (typeof normalizedCornerRadiiForSize !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires normalizedCornerRadiiForSize');
  }
  if (typeof figmaCornerRadiiValues !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires figmaCornerRadiiValues');
  }
  if (typeof roundedRectPathData !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires roundedRectPathData');
  }
  if (typeof escapeHtml !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires escapeHtml');
  }
  if (typeof svgFillRule !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires svgFillRule');
  }
  if (typeof visibleBackgroundBlurEffects !== 'function') {
    throw new TypeError('createSceneDocumentGeometryUtils requires visibleBackgroundBlurEffects');
  }

  function sceneDocumentNodeOwnsAbsolutePlacement(node) {
    const matrix = node?.absoluteTransform;
    return !!(
      matrix
      && [matrix.m00, matrix.m01, matrix.m02, matrix.m10, matrix.m11, matrix.m12]
        .map(Number)
        .every(Number.isFinite)
    );
  }

  function sceneDocumentPlainWorldBounds(node) {
    if (!node || !node.width || !node.height) {
      return null;
    }
    return {
      x: roundMetric(node.x || 0),
      y: roundMetric(node.y || 0),
      width: roundMetric(Math.max(node.width || 0, 0.01)),
      height: roundMetric(Math.max(node.height || 0, 0.01)),
    };
  }

  function sceneDocumentTransformedAncestorChain(node, lookup = nodeById) {
    // Decoded Figma records carry an absolute transform whose rotation and
    // translation already include every ancestor. Reapplying a rotated
    // wrapper turns flattened children a second time (for example a
    // horizontal prototype noodle becomes vertical).
    if (sceneDocumentNodeOwnsAbsolutePlacement(node)) {
      return [];
    }
    const chain = [];
    const seen = new Set();
    let cursor = node?.parentId ? lookup.get(node.parentId) : null;
    let guard = 0;
    while (cursor && guard++ < 128) {
      if (seen.has(cursor.id)) {
        break;
      }
      seen.add(cursor.id);
      const rotation = Number(cursor.rotation) || 0;
      const flipHorizontal = cursor.flipHorizontal === true;
      const flipVertical = cursor.flipVertical === true;
      if (Math.abs(rotation) > 0.01 || flipHorizontal || flipVertical) {
        const center = sceneDocumentNodeCenter(cursor);
        if (center) {
          chain.unshift({
            node: cursor,
            rotation,
            flipHorizontal,
            flipVertical,
            center,
          });
        }
      }
      cursor = cursor.parentId ? lookup.get(cursor.parentId) : null;
    }
    return chain;
  }

  function sceneDocumentRotatedAncestorChain(node) {
    return sceneDocumentTransformedAncestorChain(node).filter((entry) => Math.abs(entry.rotation) > 0.01);
  }

  function sceneDocumentNodeHasRotatedAncestor(node) {
    return sceneDocumentRotatedAncestorChain(node).length > 0;
  }

  function sceneDocumentFlippedAncestorChain(node) {
    return sceneDocumentTransformedAncestorChain(node).filter((entry) => entry.flipHorizontal || entry.flipVertical);
  }

  function sceneDocumentNodeHasFlippedAncestor(node) {
    return sceneDocumentFlippedAncestorChain(node).length > 0;
  }

  function rotateSceneDocumentPoint(point, rotation, center, round = roundMetric) {
    if (!point || !center || Math.abs(Number(rotation) || 0) <= 0.01) {
      return point ? { x: point.x, y: point.y } : null;
    }
    const radians = sceneDocumentVisualRotation(rotation) * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const dx = (Number(point.x) || 0) - (Number(center.x) || 0);
    const dy = (Number(point.y) || 0) - (Number(center.y) || 0);
    return {
      x: round((Number(center.x) || 0) + (dx * cos) - (dy * sin)),
      y: round((Number(center.y) || 0) + (dx * sin) + (dy * cos)),
    };
  }

  function applySceneDocumentAncestorRotationToPoint(point, node) {
    return sceneDocumentRotatedAncestorChain(node).slice().reverse().reduce((nextPoint, entry) => (
      rotateSceneDocumentPoint(nextPoint, entry.rotation, entry.center)
    ), point);
  }

  function sceneDocumentNodeHasTransformedAncestor(node) {
    return sceneDocumentTransformedAncestorChain(node).length > 0;
  }

  function applySceneDocumentAncestorTransformToPoint(point, node) {
    return applySceneDocumentTransformChain(point, sceneDocumentTransformedAncestorChain(node));
  }

  function applySceneDocumentTransformChain(point, chain, round = roundMetric) {
    if (!chain.length || !point) {
      return point ? { x: point.x, y: point.y } : null;
    }
    return chain.slice().reverse().reduce((nextPoint, entry) => {
      let next = nextPoint;
      if (entry.flipHorizontal || entry.flipVertical) {
        const cx = Number(entry.center?.x) || 0;
        const cy = Number(entry.center?.y) || 0;
        next = {
          x: round(entry.flipHorizontal ? 2 * cx - (Number(next?.x) || 0) : (Number(next?.x) || 0)),
          y: round(entry.flipVertical ? 2 * cy - (Number(next?.y) || 0) : (Number(next?.y) || 0)),
        };
      }
      if (Math.abs(entry.rotation) > 0.01) {
        next = rotateSceneDocumentPoint(next, entry.rotation, entry.center, round);
      }
      return next;
    }, { x: Number(point.x) || 0, y: Number(point.y) || 0 });
  }

  // Records without a world matrix inherit rotations and reflections from
  // their parents. Re-express their pose in the destination's coordinate
  // system before committing a hierarchy change.
  function sceneDocumentReparentedPlacement(node, nextNode, nextLookup) {
    if (sceneDocumentNodeOwnsAbsolutePlacement(node)) return null;
    const source = sceneDocumentTransformedAncestorChain(node);
    const target = sceneDocumentTransformedAncestorChain(nextNode, nextLookup);
    if (!source.length && !target.length) return null;
    const center = sceneDocumentNodeCenter(node);
    // Round only the final displacement, not each intermediate rotation.
    const exact = value => value;
    let point = applySceneDocumentTransformChain(center, source, exact);
    let rotation = Number(node.rotation) || 0;
    let flipHorizontal = node.flipHorizontal === true;
    let flipVertical = node.flipVertical === true;
    for (let i = source.length - 1; i >= 0; i--) {
      const entry = source[i];
      rotation = entry.rotation + (entry.flipHorizontal !== entry.flipVertical ? -rotation : rotation);
      flipHorizontal = flipHorizontal !== entry.flipHorizontal;
      flipVertical = flipVertical !== entry.flipVertical;
    }
    for (const entry of target) {
      point = rotateSceneDocumentPoint(point, -entry.rotation, entry.center, exact);
      if (entry.flipHorizontal) point.x = 2 * entry.center.x - point.x;
      if (entry.flipVertical) point.y = 2 * entry.center.y - point.y;
      rotation = (rotation - entry.rotation) * (entry.flipHorizontal !== entry.flipVertical ? -1 : 1);
      flipHorizontal = flipHorizontal !== entry.flipHorizontal;
      flipVertical = flipVertical !== entry.flipVertical;
    }
    const dx = roundMetric(point.x - center.x);
    const dy = roundMetric(point.y - center.y);
    rotation = roundMetric(rotation);
    if (!dx && !dy && rotation === (Number(node.rotation) || 0)
      && flipHorizontal === (node.flipHorizontal === true)
      && flipVertical === (node.flipVertical === true)) return null;
    return { dx, dy, rotation, flipHorizontal, flipVertical };
  }

  function sceneDocumentRectCorners(rect) {
    if (!rect) {
      return [];
    }
    const x = Number(rect.x) || 0;
    const y = Number(rect.y) || 0;
    const width = Math.max(Number(rect.width ?? rect.w) || 0, 0);
    const height = Math.max(Number(rect.height ?? rect.h) || 0, 0);
    return [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ];
  }

  function sceneDocumentPointsBounds(points = []) {
    const finitePoints = (points || []).filter((point) => (
      Number.isFinite(Number(point?.x)) &&
      Number.isFinite(Number(point?.y))
    ));
    if (!finitePoints.length) {
      return null;
    }
    const left = Math.min(...finitePoints.map((point) => Number(point.x) || 0));
    const top = Math.min(...finitePoints.map((point) => Number(point.y) || 0));
    const right = Math.max(...finitePoints.map((point) => Number(point.x) || 0));
    const bottom = Math.max(...finitePoints.map((point) => Number(point.y) || 0));
    return {
      x: roundMetric(left),
      y: roundMetric(top),
      width: roundMetric(Math.max(right - left, 0.01)),
      height: roundMetric(Math.max(bottom - top, 0.01)),
    };
  }

  function sceneDocumentAffineRectWorldBounds(matrix, rect) {
    const values = [
      matrix?.m00,
      matrix?.m01,
      matrix?.m02,
      matrix?.m10,
      matrix?.m11,
      matrix?.m12,
    ].map(Number);
    if (!rect || values.length !== 6 || !values.every(Number.isFinite)) {
      return null;
    }
    return sceneDocumentPointsBounds(
      sceneDocumentRectCorners(rect).map((point) => ({
        x: roundMetric((values[0] * point.x) + (values[1] * point.y) + values[2]),
        y: roundMetric((values[3] * point.x) + (values[4] * point.y) + values[5]),
      })),
    );
  }

  function sceneDocumentInheritedWorldRect(node, rect) {
    if (!node || !rect || !sceneDocumentNodeHasTransformedAncestor(node)) {
      return rect || null;
    }
    return sceneDocumentPointsBounds(
      sceneDocumentRectCorners(rect).map((point) => applySceneDocumentAncestorTransformToPoint(point, node)),
    );
  }

  function sceneDocumentProjectedWorldPoints(node, rect, options = {}) {
    if (!node || !rect) {
      return [];
    }
    const applyOwnTransform = options.applyOwnTransform !== false;
    const applyAncestorTransform = options.applyAncestorTransform !== false;
    const affineMatrix = applyOwnTransform && node.affineTransformOwned === true
      ? node.absoluteTransform
      : null;
    const affineValues = affineMatrix
      ? [affineMatrix.m00, affineMatrix.m01, affineMatrix.m02, affineMatrix.m10, affineMatrix.m11, affineMatrix.m12].map(Number)
      : [];
    if (affineValues.length === 6 && affineValues.every(Number.isFinite)) {
      const localWidth = Math.max(Number(node.localWidth) || Number(node.width) || 0.01, 0.01);
      const localHeight = Math.max(Number(node.localHeight) || Number(node.height) || 0.01, 0.01);
      return [
        { x: 0, y: 0 },
        { x: localWidth, y: 0 },
        { x: localWidth, y: localHeight },
        { x: 0, y: localHeight },
      ].map((point) => ({
        x: roundMetric((affineValues[0] * point.x) + (affineValues[1] * point.y) + affineValues[2]),
        y: roundMetric((affineValues[3] * point.x) + (affineValues[4] * point.y) + affineValues[5]),
      }));
    }
    const center = applyOwnTransform ? sceneDocumentNodeCenter(node) : null;
    const rotation = applyOwnTransform ? Number(node.rotation) || 0 : 0;
    const flipHorizontal = applyOwnTransform && node.flipHorizontal === true;
    const flipVertical = applyOwnTransform && node.flipVertical === true;
    return sceneDocumentRectCorners(rect).map((point) => {
      let transformed = { x: Number(point.x) || 0, y: Number(point.y) || 0 };
      if (center && (flipHorizontal || flipVertical)) {
        transformed = {
          x: flipHorizontal
            ? roundMetric((2 * (Number(center.x) || 0)) - transformed.x)
            : transformed.x,
          y: flipVertical
            ? roundMetric((2 * (Number(center.y) || 0)) - transformed.y)
            : transformed.y,
        };
      }
      if (center && Math.abs(rotation) > 0.01) {
        transformed = rotateSceneDocumentPoint(transformed, rotation, center) || transformed;
      }
      return applyAncestorTransform
        ? (applySceneDocumentAncestorTransformToPoint(transformed, node) || transformed)
        : transformed;
    });
  }

  function sceneDocumentProjectedWorldRect(node, rect, options = {}) {
    if (!node || !rect) {
      return rect || null;
    }
    return sceneDocumentPointsBounds(sceneDocumentProjectedWorldPoints(node, rect, options));
  }

  function sceneDocumentInheritedTransformBundle(node, sceneBounds) {
    if (!node || !sceneBounds) {
      return { open: '', close: '' };
    }
    const chain = sceneDocumentTransformedAncestorChain(node);
    if (!chain.length) {
      return { open: '', close: '' };
    }
    const openParts = [];
    let closeCount = 0;
    chain.forEach((entry) => {
      const cx = roundMetric(sceneOffsetX(entry.center.x, sceneBounds));
      const cy = roundMetric(sceneOffsetY(entry.center.y, sceneBounds));
      if (Math.abs(entry.rotation) > 0.01) {
        openParts.push(`<g transform="rotate(${sceneDocumentVisualRotation(entry.rotation)} ${cx} ${cy})">`);
        closeCount += 1;
      }
      if (entry.flipHorizontal || entry.flipVertical) {
        const tx = entry.flipHorizontal ? roundMetric(2 * cx) : 0;
        const ty = entry.flipVertical ? roundMetric(2 * cy) : 0;
        const sx = entry.flipHorizontal ? -1 : 1;
        const sy = entry.flipVertical ? -1 : 1;
        openParts.push(`<g transform="translate(${tx} ${ty}) scale(${sx} ${sy})">`);
        closeCount += 1;
      }
    });
    return {
      open: openParts.join(''),
      close: '</g>'.repeat(closeCount),
    };
  }

  function sceneDocumentMatrixRelativeToBounds(matrix, sceneBounds) {
    if (!matrix) {
      return null;
    }
    const m00 = Number(matrix.m00);
    const m01 = Number(matrix.m01);
    const m02 = Number(matrix.m02);
    const m10 = Number(matrix.m10);
    const m11 = Number(matrix.m11);
    const m12 = Number(matrix.m12);
    if (![m00, m01, m02, m10, m11, m12].every(Number.isFinite)) {
      return null;
    }
    return {
      m00,
      m01,
      m02: m02 - (Number(sceneBounds?.x) || 0),
      m10,
      m11,
      m12: m12 - (Number(sceneBounds?.y) || 0),
    };
  }

  function sceneDocumentMatrixTransformAttr(matrix, sceneBounds) {
    const relative = sceneDocumentMatrixRelativeToBounds(matrix, sceneBounds);
    if (!relative) {
      return '';
    }
    const precise = (value) => Math.round(Number(value) * 1000000) / 1000000;
    return `matrix(${precise(relative.m00)} ${precise(relative.m10)} ${precise(relative.m01)} ${precise(relative.m11)} ${roundMetric(relative.m02)} ${roundMetric(relative.m12)})`;
  }

  function sceneDocumentLocalClipRect(node) {
    if (sceneDocumentUsesSceneSpaceAncestorClip(node)) {
      return null;
    }
    if (
      node?.affineTransformOwned === true
      && sceneDocumentNodeOwnsAbsolutePlacement(node)
      && !effectiveClipRects(node).length
    ) {
      // The SVG already applies this node's matrix to its local path. Its
      // visible/full rectangles are projected world AABBs, whose dimensions
      // cannot clip that path in local space (a rotated wide box gets cut).
      // With no inherited clip, the authored path owns its complete outline.
      return null;
    }
    const fullRect = clipRectFromNode(node);
    const visibleRect = visibleRectForNode(node);
    if (!fullRect || !visibleRect) {
      return null;
    }
    return {
      x: roundMetric((visibleRect.x || 0) - (fullRect.x || 0)),
      y: roundMetric((visibleRect.y || 0) - (fullRect.y || 0)),
      width: roundMetric(Math.max(visibleRect.width || 0, 0.01)),
      height: roundMetric(Math.max(visibleRect.height || 0, 0.01)),
    };
  }

  function sceneDocumentUsesSceneSpaceAncestorClip(node) {
    return !!(
      node &&
      Math.abs(Number(node.rotation) || 0) > 0.01 &&
      effectiveClipRects(node).length
    );
  }

  function clipRectHasCustomShape(rect) {
    if (!rect) {
      return false;
    }
    if (rect.pathData) {
      return true;
    }
    if (rect.shapeKind === 'ellipse') {
      return true;
    }
    const cornerRadii = rect.cornerRadii || {};
    return ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].some((key) =>
      Math.max(Number(cornerRadii[key]) || 0, 0) > 0.01
    );
  }

  function scaledClipCornerRadii(rect, scaleX = 1, scaleY = 1) {
    const cornerRadii = rect?.cornerRadii || {};
    const scale = Math.min(Math.abs(scaleX || 1), Math.abs(scaleY || 1));
    return {
      topLeft: roundMetric(Math.max(Number(cornerRadii.topLeft) || 0, 0) * scale),
      topRight: roundMetric(Math.max(Number(cornerRadii.topRight) || 0, 0) * scale),
      bottomRight: roundMetric(Math.max(Number(cornerRadii.bottomRight) || 0, 0) * scale),
      bottomLeft: roundMetric(Math.max(Number(cornerRadii.bottomLeft) || 0, 0) * scale),
    };
  }

  function sceneDocumentAncestorClipShape(node, viewScaleX = 1, viewScaleY = 1, options = {}) {
    if (!node) {
      return null;
    }
    const ancestorClips = effectiveClipRects(node);
    // Materialized instance clips are stored root-first. The nearest shaped
    // clip owns a descendant's visible corners; choosing the outer component
    // clip leaves nested media frames square when both ancestors are rounded.
    let ancestorCustomClip = null;
    for (let index = ancestorClips.length - 1; index >= 0; index -= 1) {
      if (clipRectHasCustomShape(ancestorClips[index])) {
        ancestorCustomClip = ancestorClips[index];
        break;
      }
    }
    let ancestorClip = ancestorCustomClip || null;
    if (
      !ancestorClip &&
      options.includeRectangularAncestorClip === true &&
      Math.abs(Number(node.rotation) || 0) > 0.01
    ) {
      for (const clipRect of ancestorClips) {
        ancestorClip = ancestorClip ? intersectRects(ancestorClip, clipRect) : clipRect;
        if (!ancestorClip) {
          return null;
        }
      }
    }
    if (!ancestorClip) {
      return null;
    }
    const origin = sceneDocumentNodeRenderOrigin(node);
    return {
      shapeKind: ancestorClip.shapeKind === 'ellipse' ? 'ellipse' : 'rect',
      x: roundMetric(((ancestorClip.x || 0) - (origin.x || 0)) * viewScaleX),
      y: roundMetric(((ancestorClip.y || 0) - (origin.y || 0)) * viewScaleY),
      width: roundMetric(Math.max((ancestorClip.width || 0.01) * viewScaleX, 0.01)),
      height: roundMetric(Math.max((ancestorClip.height || 0.01) * viewScaleY, 0.01)),
      cornerRadii: scaledClipCornerRadii(ancestorClip, viewScaleX, viewScaleY),
      pathData: ancestorClip.pathData || '',
      pathWindingRule: ancestorClip.pathWindingRule || 'NONZERO',
      pathMatrix: ancestorClip.pathData
        ? {
            a: roundMetric(viewScaleX),
            d: roundMetric(viewScaleY),
            e: roundMetric(((ancestorClip.x || 0) - (origin.x || 0)) * viewScaleX),
            f: roundMetric(((ancestorClip.y || 0) - (origin.y || 0)) * viewScaleY),
          }
        : null,
    };
  }

  function sceneDocumentClipPathMarkup(clipId, clipShape) {
    if (!clipId || !clipShape) {
      return '';
    }
    if (clipShape.pathData) {
      const matrix = clipShape.pathMatrix || null;
      const transformAttr = matrix
        ? ` transform="matrix(${roundMetric(matrix.a ?? 1)} 0 0 ${roundMetric(matrix.d ?? 1)} ${roundMetric(matrix.e ?? 0)} ${roundMetric(matrix.f ?? 0)})"`
        : '';
      return `<clipPath id="${clipId}"><path d="${escapeHtml(clipShape.pathData)}" clip-rule="${svgFillRule(clipShape.pathWindingRule)}"${transformAttr}></path></clipPath>`;
    }
    if (clipShape.shapeKind === 'ellipse') {
      return `<clipPath id="${clipId}">${sceneDocumentShapeMarkupAt('ellipse', clipShape.x, clipShape.y, clipShape.width, clipShape.height, 0)}</clipPath>`;
    }
    const cornerRadii = clipShape.cornerRadii || {};
    const hasCornerRadii = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].some((key) =>
      Math.max(Number(cornerRadii[key]) || 0, 0) > 0.01
    );
    if (hasCornerRadii) {
      return `<clipPath id="${clipId}"><path d="${roundedRectPathData(clipShape.x, clipShape.y, clipShape.width, clipShape.height, cornerRadii)}"></path></clipPath>`;
    }
    return `<clipPath id="${clipId}"><rect x="${roundMetric(clipShape.x || 0)}" y="${roundMetric(clipShape.y || 0)}" width="${roundMetric(Math.max(clipShape.width || 0.01, 0.01))}" height="${roundMetric(Math.max(clipShape.height || 0.01, 0.01))}"></rect></clipPath>`;
  }

  function sceneDocumentOwnRoundedClipShape(node, shapeKind, width, height, cornerGeometry) {
    if (!visibleBackgroundBlurEffects(node).length) {
      return null;
    }
    if (shapeKind === 'ellipse') {
      return {
        shapeKind: 'ellipse',
        x: 0,
        y: 0,
        width: roundMetric(Math.max(width || 0.01, 0.01)),
        height: roundMetric(Math.max(height || 0.01, 0.01)),
      };
    }
    const cornerRadii = cornerGeometry && typeof cornerGeometry === 'object'
      ? cornerGeometry
      : figmaCornerRadiiValues(node);
    const hasCornerRadii = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].some((key) =>
      Math.max(Number(cornerRadii[key]) || 0, 0) > 0.01
    );
    if (!hasCornerRadii) {
      return null;
    }
    const exactPath = Number(node?.cornerSmoothing) > 0
      ? (
          (node?.vectorPaths || []).length === 1
          && (
            typeof authoredVectorPathMatchesCurrentBox !== 'function'
            || authoredVectorPathMatchesCurrentBox(node, width, height)
          )
          && String(node.vectorPaths[0]?.svgPath || '').trim()
        ) || (
          typeof roundedRectPathDataForNode === 'function'
            ? roundedRectPathDataForNode(node, 0, 0, width, height, cornerRadii)
            : ''
        )
      : '';
    return {
      shapeKind: 'rect',
      x: 0,
      y: 0,
      width: roundMetric(Math.max(width || 0.01, 0.01)),
      height: roundMetric(Math.max(height || 0.01, 0.01)),
      cornerRadii,
      pathData: exactPath,
      pathWindingRule: node?.vectorPaths?.[0]?.windingRule || 'NONZERO',
    };
  }

  function sceneDocumentCanvasClipShape(ctx, clipShape, offsetX = 0, offsetY = 0) {
    if (!ctx || !clipShape) {
      return false;
    }
    if (clipShape.pathData) {
      try {
        const sourcePath = new Path2D(clipShape.pathData);
        const matrix = clipShape.pathMatrix || null;
        if (typeof DOMMatrix === 'function' && sourcePath?.addPath) {
          const transformedPath = new Path2D();
          transformedPath.addPath(sourcePath, new DOMMatrix([
            roundMetric(matrix?.a ?? 1),
            0,
            0,
            roundMetric(matrix?.d ?? 1),
            roundMetric((matrix?.e ?? 0) + offsetX),
            roundMetric((matrix?.f ?? 0) + offsetY),
          ]));
          ctx.clip(transformedPath, svgFillRule(clipShape.pathWindingRule));
          return true;
        }
      } catch (error) {
        return false;
      }
    }
    const x = roundMetric((clipShape.x || 0) + offsetX);
    const y = roundMetric((clipShape.y || 0) + offsetY);
    const width = Math.max(clipShape.width || 0.01, 0.01);
    const height = Math.max(clipShape.height || 0.01, 0.01);
    ctx.beginPath();
    if (clipShape.shapeKind === 'ellipse') {
      ctx.ellipse(
        x + width * 0.5,
        y + height * 0.5,
        width * 0.5,
        height * 0.5,
        0,
        0,
        Math.PI * 2,
      );
      ctx.clip();
      return true;
    }
    ctx.clip(new Path2D(roundedRectPathData(
      x,
      y,
      width,
      height,
      clipShape.cornerRadii || {},
    )));
    return true;
  }

  function sceneDocumentAncestorClipBundle(node, sceneBounds, scopeId) {
    const clipShape = sceneDocumentAncestorClipShape(node, 1, 1, {
      includeRectangularAncestorClip: true,
    });
    if (!clipShape || !scopeId) {
      return { defsMarkup: '', open: '', close: '' };
    }
    const clipId = `${scopeId}-ancestor-shape-clip`;
    const origin = sceneDocumentNodeRenderOrigin(node);
    const offsetX = sceneOffsetX(origin.x || 0, sceneBounds);
    const offsetY = sceneOffsetY(origin.y || 0, sceneBounds);
    return {
      defsMarkup: sceneDocumentClipPathMarkup(clipId, clipShape),
      open: `<g transform="translate(${roundMetric(offsetX)} ${roundMetric(offsetY)})" clip-path="url(#${clipId})"><g transform="translate(${roundMetric(-offsetX)} ${roundMetric(-offsetY)})">`,
      close: '</g></g>',
    };
  }

  function wrapSceneDocumentNodeWithAncestorClip(node, sceneBounds, markup, scopeId) {
    if (!markup) {
      return '';
    }
    const clipBundle = sceneDocumentAncestorClipBundle(node, sceneBounds, scopeId);
    const transformBundle = sceneDocumentInheritedTransformBundle(node, sceneBounds);
    if (!clipBundle.defsMarkup && !transformBundle.open) {
      return markup;
    }
    if (!clipBundle.defsMarkup) {
      return `${transformBundle.open}${markup}${transformBundle.close}`;
    }
    if (!transformBundle.open) {
      return `<defs>${clipBundle.defsMarkup}</defs>${clipBundle.open}${markup}${clipBundle.close}`;
    }
    return `${transformBundle.open}<defs>${clipBundle.defsMarkup}</defs>${clipBundle.open}${markup}${clipBundle.close}${transformBundle.close}`;
  }

  function sceneDocumentShapeMarkupAt(shapeKind, x, y, width, height, cornerRadiusOrRadii, attrs = '') {
    if (shapeKind === 'ellipse') {
      return `<ellipse cx="${roundMetric(x + (width * 0.5))}" cy="${roundMetric(y + (height * 0.5))}" rx="${roundMetric(Math.max(width * 0.5, 0.01))}" ry="${roundMetric(Math.max(height * 0.5, 0.01))}"${attrs}></ellipse>`;
    }
    const radii = cornerRadiusOrRadii && typeof cornerRadiusOrRadii === 'object'
      ? normalizedCornerRadiiForSize(width, height, cornerRadiusOrRadii)
      : null;
    const radiusValues = radii
      ? [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft]
      : null;
    if (radiusValues && radiusValues.some((value) => Math.abs(value - radiusValues[0]) >= 0.01)) {
      return `<path d="${roundedRectPathData(x, y, width, height, radii)}"${attrs}></path>`;
    }
    const radiusValue = radii ? radiusValues[0] : cornerRadiusOrRadii;
    const radius = roundMetric(Math.max(Math.min(radiusValue || 0, width * 0.5, height * 0.5), 0));
    return `<rect x="${roundMetric(x)}" y="${roundMetric(y)}" width="${roundMetric(Math.max(width, 0.01))}" height="${roundMetric(Math.max(height, 0.01))}" rx="${radius}" ry="${radius}"${attrs}></rect>`;
  }

  function sceneDocumentShapeMarkup(shapeKind, width, height, cornerRadiusOrRadii, attrs = '') {
    return sceneDocumentShapeMarkupAt(shapeKind, 0, 0, width, height, cornerRadiusOrRadii, attrs);
  }

  return {
    sceneDocumentNodeOwnsAbsolutePlacement,
    sceneDocumentPlainWorldBounds,
    sceneDocumentTransformedAncestorChain,
    sceneDocumentReparentedPlacement,
    sceneDocumentRotatedAncestorChain,
    sceneDocumentNodeHasRotatedAncestor,
    sceneDocumentFlippedAncestorChain,
    sceneDocumentNodeHasFlippedAncestor,
    rotateSceneDocumentPoint,
    applySceneDocumentAncestorRotationToPoint,
    sceneDocumentNodeHasTransformedAncestor,
    applySceneDocumentAncestorTransformToPoint,
    sceneDocumentRectCorners,
    sceneDocumentPointsBounds,
    sceneDocumentAffineRectWorldBounds,
    sceneDocumentInheritedWorldRect,
    sceneDocumentProjectedWorldPoints,
    sceneDocumentProjectedWorldRect,
    sceneDocumentInheritedTransformBundle,
    sceneDocumentMatrixRelativeToBounds,
    sceneDocumentMatrixTransformAttr,
    sceneDocumentLocalClipRect,
    sceneDocumentUsesSceneSpaceAncestorClip,
    clipRectHasCustomShape,
    scaledClipCornerRadii,
    sceneDocumentAncestorClipShape,
    sceneDocumentClipPathMarkup,
    sceneDocumentOwnRoundedClipShape,
    sceneDocumentCanvasClipShape,
    sceneDocumentAncestorClipBundle,
    wrapSceneDocumentNodeWithAncestorClip,
    sceneDocumentShapeMarkupAt,
    sceneDocumentShapeMarkup,
  };
}
