export function createSceneDocumentTransformUtils({
  hasVectorData,
  nodeHasVisibleFill,
  vectorPathTokens,
  vectorPathBoundsCache,
  roundMetric,
  normalizedCornerRadiiForSize,
  escapeHtml,
}) {
  if (typeof hasVectorData !== 'function') {
    throw new TypeError('createSceneDocumentTransformUtils requires hasVectorData');
  }
  if (typeof nodeHasVisibleFill !== 'function') {
    throw new TypeError('createSceneDocumentTransformUtils requires nodeHasVisibleFill');
  }
  if (typeof vectorPathTokens !== 'function') {
    throw new TypeError('createSceneDocumentTransformUtils requires vectorPathTokens');
  }
  if (!vectorPathBoundsCache || typeof vectorPathBoundsCache.get !== 'function' || typeof vectorPathBoundsCache.set !== 'function') {
    throw new TypeError('createSceneDocumentTransformUtils requires vectorPathBoundsCache map');
  }
  if (typeof roundMetric !== 'function') {
    throw new TypeError('createSceneDocumentTransformUtils requires roundMetric');
  }
  if (typeof normalizedCornerRadiiForSize !== 'function') {
    throw new TypeError('createSceneDocumentTransformUtils requires normalizedCornerRadiiForSize');
  }
  if (typeof escapeHtml !== 'function') {
    throw new TypeError('createSceneDocumentTransformUtils requires escapeHtml');
  }

  function sceneDocumentDecodedLocalSize(node) {
    if (!node) {
      return null;
    }
    const localWidth = Number(node.localWidth);
    const localHeight = Number(node.localHeight);
    const affineMatrix = node.affineTransformOwned === true ? node.absoluteTransform : null;
    const affineMatrixValues = affineMatrix
      ? [affineMatrix.m00, affineMatrix.m01, affineMatrix.m02, affineMatrix.m10, affineMatrix.m11, affineMatrix.m12].map(Number)
      : [];
    if (
      affineMatrixValues.length === 6
      && affineMatrixValues.every(Number.isFinite)
      && Number.isFinite(localWidth)
      && Number.isFinite(localHeight)
      && localWidth > 0
      && localHeight > 0
    ) {
      return { width: localWidth, height: localHeight };
    }
    if (Math.abs(Number(node.rotation) || 0) <= 0.01) {
      return null;
    }
    const hasImageFill = (node.fills || []).some((paint) => (
      paint
      && paint.visible !== false
      && (paint.type === 'IMAGE' || paint.type === 'VIDEO')
    ));
    if (
      Number.isFinite(localWidth) &&
      Number.isFinite(localHeight) &&
      localWidth > 0 &&
      localHeight > 0 &&
      (hasImageFill || hasVectorData(node))
    ) {
      return { width: localWidth, height: localHeight };
    }
    const pathBounds = svgPathsApproxBounds(node.vectorPaths || []);
    if (!pathBounds) {
      return null;
    }
    const pathX = Number(pathBounds.x) || 0;
    const pathY = Number(pathBounds.y) || 0;
    const pathWidth = Number(pathBounds.width) || 0;
    const pathHeight = Number(pathBounds.height) || 0;
    if (
      Math.abs(pathX) > 0.5 ||
      Math.abs(pathY) > 0.5 ||
      !(Number.isFinite(pathWidth) && Number.isFinite(pathHeight) && pathWidth > 0 && pathHeight > 0)
    ) {
      return null;
    }
    return { width: pathWidth, height: pathHeight };
  }

  function sceneDocumentNodeUsesDecodedLocalSize(node) {
    const decodedLocalSize = sceneDocumentDecodedLocalSize(node);
    if (!decodedLocalSize) {
      return false;
    }
    if (node?.affineTransformOwned === true) {
      return true;
    }
    const worldWidth = Number(node.width);
    const worldHeight = Number(node.height);
    if (!(Number.isFinite(worldWidth) && Number.isFinite(worldHeight) && worldWidth >= 0 && worldHeight >= 0)) {
      return true;
    }
    const radians = (Number(node.rotation) || 0) * Math.PI / 180;
    const expectedWidth = Math.abs(Math.cos(radians)) * decodedLocalSize.width + Math.abs(Math.sin(radians)) * decodedLocalSize.height;
    const expectedHeight = Math.abs(Math.sin(radians)) * decodedLocalSize.width + Math.abs(Math.cos(radians)) * decodedLocalSize.height;
    const tolerance = Math.max(Math.max(worldWidth, worldHeight, decodedLocalSize.width, decodedLocalSize.height) * 0.01, 0.75);
    return Math.abs(expectedWidth - worldWidth) <= tolerance && Math.abs(expectedHeight - worldHeight) <= tolerance;
  }

  function sceneDocumentNodeLocalWidth(node) {
    if (!sceneDocumentNodeUsesDecodedLocalSize(node)) {
      return Math.max(Number(node?.width) || 0, 1);
    }
    const decodedLocalSize = sceneDocumentDecodedLocalSize(node);
    if (decodedLocalSize) {
      return decodedLocalSize.width;
    }
    return Math.max(Number(node?.width) || 0, 1);
  }

  function sceneDocumentNodeLocalHeight(node) {
    if (!sceneDocumentNodeUsesDecodedLocalSize(node)) {
      return Math.max(Number(node?.height) || 0, 1);
    }
    const decodedLocalSize = sceneDocumentDecodedLocalSize(node);
    if (decodedLocalSize) {
      return decodedLocalSize.height;
    }
    return Math.max(Number(node?.height) || 0, 1);
  }

  function sceneDocumentNodeRenderOrigin(node) {
    const x = Number(node?.x) || 0;
    const y = Number(node?.y) || 0;
    const rotation = Number(node?.rotation) || 0;
    if (node?.affineTransformOwned === true) {
      const matrix = node.absoluteTransform;
      const matrixX = Number(matrix?.m02);
      const matrixY = Number(matrix?.m12);
      if (Number.isFinite(matrixX) && Number.isFinite(matrixY)) {
        return { x: matrixX, y: matrixY };
      }
    }
    if (!sceneDocumentNodeUsesDecodedLocalSize(node)) {
      return { x, y };
    }
    const width = sceneDocumentNodeLocalWidth(node);
    const height = sceneDocumentNodeLocalHeight(node);
    const radians = (rotation * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const halfWidth = width * 0.5;
    const halfHeight = height * 0.5;
    const corners = [
      { x: -halfWidth, y: -halfHeight },
      { x: halfWidth, y: -halfHeight },
      { x: -halfWidth, y: halfHeight },
      { x: halfWidth, y: halfHeight },
    ].map((point) => ({
      x: halfWidth + (cos * point.x) - (sin * point.y),
      y: halfHeight + (sin * point.x) + (cos * point.y),
    }));
    const minX = Math.min(...corners.map((point) => point.x));
    const minY = Math.min(...corners.map((point) => point.y));
    return {
      x: roundMetric(x - minX),
      y: roundMetric(y - minY),
    };
  }

  function sceneDocumentNodeDecodedTextAffineTransform(node) {
    if (
      Math.abs(Number(node?.rotation) || 0) <= 0.01
      || String(node?.type || node?.kind || '').trim().toUpperCase() !== 'TEXT'
    ) {
      return null;
    }
    const matrix = node?.absoluteTransform;
    const m00 = Number(matrix?.m00);
    const m01 = Number(matrix?.m01);
    const m10 = Number(matrix?.m10);
    const m11 = Number(matrix?.m11);
    const matrixX = Number(matrix?.m02);
    const matrixY = Number(matrix?.m12);
    if (![m00, m01, m10, m11, matrixX, matrixY].every(Number.isFinite)) {
      return null;
    }
    const rotation = Number(node.rotation) || 0;
    const matrixRotation = Math.atan2(m10, m00) * 180 / Math.PI;
    const rotationDelta = (((matrixRotation - rotation) % 360) + 540) % 360 - 180;
    if (Math.abs(rotationDelta) > 0.1) {
      return null;
    }
    // node.x/y describe the visible ink box for rotated decoded text, while
    // its glyph paths remain in the local coordinate space owned by this
    // matrix. Rotating a box-origin nested SVG moved quarter-turn Braille
    // labels by their full 41px width. Preserve all six decoded coefficients
    // and apply them directly to the local glyph group instead.
    return {
      m00,
      m01,
      m02: matrixX,
      m10,
      m11,
      m12: matrixY,
    };
  }

  function sceneDocumentNodeRotationCenter(node, origin, width, height) {
    const authoredWidth = Number(node?.width);
    const authoredHeight = Number(node?.height);
    if (
      Math.abs(Number(node?.rotation) || 0) > 0.01
      && (
        (Number.isFinite(authoredWidth) && Math.abs(authoredWidth) <= 0.01)
        || (Number.isFinite(authoredHeight) && Math.abs(authoredHeight) <= 0.01)
      )
    ) {
      // Figma's decoded zero-width/zero-height lines store their path along
      // the local positive axis and rotate from the authored origin. Using
      // the degenerate world box's center shifts opposite 90° arrows to
      // opposite sides instead of keeping their shared centerline.
      const negativeQuarterTurnPivotOffset = (Number(node?.rotation) || 0) < 0
        ? height * 0.5
        : 0;
      return {
        x: (origin?.x ?? (Number(node?.x) || 0))
          + negativeQuarterTurnPivotOffset,
        y: (origin?.y ?? (Number(node?.y) || 0))
          + negativeQuarterTurnPivotOffset,
      };
    }
    if (!sceneDocumentNodeUsesDecodedLocalSize(node)) {
      return {
        x: (node?.x || 0) + (width * 0.5),
        y: (node?.y || 0) + (height * 0.5),
      };
    }
    return {
      x: (origin?.x || 0) + (width * 0.5),
      y: (origin?.y || 0) + (height * 0.5),
    };
  }

  function sceneDocumentNodeCenter(node) {
    if (!node) {
      return null;
    }
    const origin = sceneDocumentNodeRenderOrigin(node);
    const width = sceneDocumentNodeLocalWidth(node);
    const height = sceneDocumentNodeLocalHeight(node);
    if (node.affineTransformOwned === true) {
      const matrix = node.absoluteTransform;
      const values = [matrix?.m00, matrix?.m01, matrix?.m02, matrix?.m10, matrix?.m11, matrix?.m12].map(Number);
      if (values.every(Number.isFinite)) {
        return {
          x: roundMetric((values[0] * width * 0.5) + (values[1] * height * 0.5) + values[2]),
          y: roundMetric((values[3] * width * 0.5) + (values[4] * height * 0.5) + values[5]),
        };
      }
    }
    return sceneDocumentNodeRotationCenter(node, origin, width, height);
  }

  function sceneDocumentVisualRotation(rotation) {
    return roundMetric(-(Number(rotation) || 0));
  }

  function sceneDocumentNodeHasFlip(node) {
    return !!(node?.flipHorizontal === true || node?.flipVertical === true);
  }

  function sceneDocumentNodeFlipTransformAttr(node, width, height) {
    if (!sceneDocumentNodeHasFlip(node)) {
      return '';
    }
    const scaleX = node?.flipHorizontal === true ? -1 : 1;
    const scaleY = node?.flipVertical === true ? -1 : 1;
    const translateX = node?.flipHorizontal === true ? Math.max(Number(width) || 0, 0) : 0;
    const translateY = node?.flipVertical === true ? Math.max(Number(height) || 0, 0) : 0;
    return `translate(${roundMetric(translateX)} ${roundMetric(translateY)}) scale(${scaleX} ${scaleY})`;
  }

  function applySceneDocumentCanvasFlip(ctx, node, width, height) {
    if (!ctx || !sceneDocumentNodeHasFlip(node)) {
      return;
    }
    ctx.translate(node?.flipHorizontal === true ? Math.max(Number(width) || 0, 0) : 0, node?.flipVertical === true ? Math.max(Number(height) || 0, 0) : 0);
    ctx.scale(node?.flipHorizontal === true ? -1 : 1, node?.flipVertical === true ? -1 : 1);
  }

  function sceneDocumentCssTransformForNode(node, width, height, options = {}) {
    const parts = [];
    if (Math.abs(Number(node?.rotation) || 0) > 0.01) {
      parts.push(`rotate(${sceneDocumentVisualRotation(node.rotation)}deg)`);
    }
    if (sceneDocumentNodeHasFlip(node)) {
      if (options.compensateFlip === true) {
        const translateX = node?.flipHorizontal === true
          ? Math.max(Number(width) || 0, 0)
          : 0;
        const translateY = node?.flipVertical === true
          ? Math.max(Number(height) || 0, 0)
          : 0;
        parts.push(`translate(${roundMetric(translateX)}px, ${roundMetric(translateY)}px)`);
      }
      parts.push(`scale(${node.flipHorizontal === true ? -1 : 1}, ${node.flipVertical === true ? -1 : 1})`);
    }
    return parts.length ? `transform:${parts.join(' ')};` : '';
  }

  function sceneDocumentCssFlipInsets(node, insets) {
    if (!insets || !sceneDocumentNodeHasFlip(node)) {
      return insets;
    }
    return {
      top: node?.flipVertical === true ? insets.bottom : insets.top,
      right: node?.flipHorizontal === true ? insets.left : insets.right,
      bottom: node?.flipVertical === true ? insets.top : insets.bottom,
      left: node?.flipHorizontal === true ? insets.right : insets.left,
    };
  }

  function sceneDocumentCssFlipCornerRadii(node, radii) {
    if (!radii || !sceneDocumentNodeHasFlip(node)) {
      return radii;
    }
    let topLeft = radii.topLeft;
    let topRight = radii.topRight;
    let bottomRight = radii.bottomRight;
    let bottomLeft = radii.bottomLeft;
    if (node?.flipHorizontal === true) {
      [topLeft, topRight] = [topRight, topLeft];
      [bottomLeft, bottomRight] = [bottomRight, bottomLeft];
    }
    if (node?.flipVertical === true) {
      [topLeft, bottomLeft] = [bottomLeft, topLeft];
      [topRight, bottomRight] = [bottomRight, topRight];
    }
    return { topLeft, topRight, bottomRight, bottomLeft };
  }

  function normalizedStrokeAlign(node) {
    const align = String(node?.strokeAlign || 'CENTER').trim().toUpperCase();
    if (align === 'INSIDE' || align === 'OUTSIDE') {
      return align;
    }
    return 'CENTER';
  }

  function decodedOutsideStrokeNeedsInteriorMask(
    node,
    strokePaths = node?.strokeVectorPaths || [],
  ) {
    return !!(
      normalizedStrokeAlign(node) === 'OUTSIDE'
      && Array.isArray(strokePaths)
      && strokePaths.some((path) => path?.svgPath)
      && Array.isArray(node?.vectorPaths)
      && node.vectorPaths.some((path) => path?.svgPath)
    );
  }

  function visibleShadowEffects(node) {
    return (node?.effects || []).filter((effect) =>
      effect &&
      effect.visible !== false &&
      effect.color &&
      (effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW')
    );
  }

  function visibleBackgroundBlurEffects(node) {
    return (node?.effects || []).filter((effect) => {
      const type = String(effect?.type || '').trim().toUpperCase();
      const radius = Math.max(Number(effect?.radius) || 0, 0);
      return effect && effect.visible !== false && type === 'BACKGROUND_BLUR' && radius > 0.01;
    });
  }

  function visibleLayerBlurEffects(node) {
    return (node?.effects || []).filter((effect) => {
      const type = String(effect?.type || '').trim().toUpperCase();
      const radius = Math.max(Number(effect?.radius) || 0, 0);
      return (
        effect
        && effect.visible !== false
        && (type === 'LAYER_BLUR' || type === 'FOREGROUND_BLUR')
        && radius > 0.01
      );
    });
  }

  function sceneDocumentBackdropBorderRadiusCss(shapeKind, width, height, cornerRadiusOrRadii) {
    if (shapeKind === 'ellipse') {
      return '50%';
    }
    const radii = cornerRadiusOrRadii && typeof cornerRadiusOrRadii === 'object'
      ? normalizedCornerRadiiForSize(width, height, cornerRadiusOrRadii)
      : {
          topLeft: Math.max(Number(cornerRadiusOrRadii) || 0, 0),
          topRight: Math.max(Number(cornerRadiusOrRadii) || 0, 0),
          bottomRight: Math.max(Number(cornerRadiusOrRadii) || 0, 0),
          bottomLeft: Math.max(Number(cornerRadiusOrRadii) || 0, 0),
        };
    return [
      `${roundMetric(radii.topLeft)}px`,
      `${roundMetric(radii.topRight)}px`,
      `${roundMetric(radii.bottomRight)}px`,
      `${roundMetric(radii.bottomLeft)}px`,
    ].join(' ');
  }

  function sceneDocumentBackgroundBlurMarkup(node, shapeKind, width, height, cornerGeometry) {
    const effects = visibleBackgroundBlurEffects(node);
    if (!effects.length) {
      return '';
    }
    // Chromium's backdrop-filter inside a rasterized SVG image does not use
    // Figma's decoded radius scale directly. Live radius-80 circles and
    // notifications register at a 20px CSS blur; keep that conversion shared
    // so every full-page/tile SVG raster owner agrees.
    const blurRadius = Math.max(...effects.map((effect) => Math.max(Number(effect.radius) || 0, 0))) * 0.25;
    const borderRadius = sceneDocumentBackdropBorderRadiusCss(shapeKind, width, height, cornerGeometry);
    // Chrome only applies backdrop-filter while rasterizing SVG images when the
    // XHTML element paints at least one alpha step; the real Figma fill is
    // still drawn by SVG paint layers above this nearly transparent trigger.
    const style = [
      'display:block',
      `width:${roundMetric(Math.max(width, 0.01))}px`,
      `height:${roundMetric(Math.max(height, 0.01))}px`,
      `border-radius:${escapeHtml(borderRadius)}`,
      'overflow:hidden',
      'background:rgba(255,255,255,0.005)',
      `backdrop-filter:blur(${roundMetric(blurRadius)}px)`,
      `-webkit-backdrop-filter:blur(${roundMetric(blurRadius)}px)`,
    ].join(';');
    return `\
        <foreignObject x="0" y="0" width="${roundMetric(Math.max(width, 0.01))}" height="${roundMetric(Math.max(height, 0.01))}">\
          <div xmlns="http://www.w3.org/1999/xhtml" style="${style};"></div>\
        </foreignObject>\
      `;
  }

  function nodeHasVisibleBackdropSurface(node) {
    const hasFill = (node?.fills || []).some((paint) =>
      paint &&
      paint.visible !== false &&
      (
        paint.type === 'SOLID' ||
        paint.type === 'GRADIENT_LINEAR' ||
        paint.type === 'GRADIENT_RADIAL' ||
        paint.type === 'IMAGE'
      )
    );
    const hasStroke = (node?.strokes || []).some((paint) => paint && paint.visible !== false);
    return !!(node && (hasFill || hasStroke));
  }

  function combinedOutsets(...outsetEntries) {
    return outsetEntries.reduce((combined, entry) => {
      if (!entry) {
        return combined;
      }
      return {
        top: Math.max(combined.top, Math.max(Number(entry.top) || 0, 0)),
        right: Math.max(combined.right, Math.max(Number(entry.right) || 0, 0)),
        bottom: Math.max(combined.bottom, Math.max(Number(entry.bottom) || 0, 0)),
        left: Math.max(combined.left, Math.max(Number(entry.left) || 0, 0)),
      };
    }, {
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });
  }

  function strokeAlignmentOutsets(node, sides) {
    const align = normalizedStrokeAlign(node);
    if (align === 'INSIDE') {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
    if (align === 'OUTSIDE') {
      return {
        top: Math.max(sides.top || 0, 0),
        right: Math.max(sides.right || 0, 0),
        bottom: Math.max(sides.bottom || 0, 0),
        left: Math.max(sides.left || 0, 0),
      };
    }
    return {
      top: Math.max((sides.top || 0) * 0.5, 0),
      right: Math.max((sides.right || 0) * 0.5, 0),
      bottom: Math.max((sides.bottom || 0) * 0.5, 0),
      left: Math.max((sides.left || 0) * 0.5, 0),
    };
  }

  function dropShadowEffectOutsets(effect) {
    if (!effect || effect.type !== 'DROP_SHADOW') {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
    const blurRadius = Math.max(Number(effect.radius) || 0, 0);
    const spread = Number(effect.spread) || 0;
    const dx = Number(effect.offset?.x) || 0;
    const dy = Number(effect.offset?.y) || 0;
    // Approximate the shadow extents so the rasterized SVG does not clip soft shadows.
    const reach = Math.max((blurRadius * 2) + spread, 0);
    return {
      top: Math.max(reach - dy, 0),
      right: Math.max(reach + dx, 0),
      bottom: Math.max(reach + dy, 0),
      left: Math.max(reach - dx, 0),
    };
  }

  function shadowEffectOutsets(node) {
    return combinedOutsets(...visibleShadowEffects(node).map((effect) => dropShadowEffectOutsets(effect)));
  }

  function layerBlurEffectOutsets(node) {
    const reach = visibleLayerBlurEffects(node).reduce(
      (current, effect) => Math.max(current, (Number(effect.radius) || 0) * 2),
      0,
    );
    return {
      top: reach,
      right: reach,
      bottom: reach,
      left: reach,
    };
  }

  function expandedLocalBounds(baseWidth, baseHeight, candidateBounds = null, extraInsets = null) {
    let minX = 0;
    let minY = 0;
    let maxX = Math.max(baseWidth || 0, 0.01);
    let maxY = Math.max(baseHeight || 0, 0.01);
    if (candidateBounds) {
      minX = Math.min(minX, Number(candidateBounds.x) || 0);
      minY = Math.min(minY, Number(candidateBounds.y) || 0);
      maxX = Math.max(maxX, (Number(candidateBounds.x) || 0) + Math.max(Number(candidateBounds.width) || 0, 0.01));
      maxY = Math.max(maxY, (Number(candidateBounds.y) || 0) + Math.max(Number(candidateBounds.height) || 0, 0.01));
    }
    if (extraInsets) {
      minX -= Math.max(Number(extraInsets.left) || 0, 0);
      minY -= Math.max(Number(extraInsets.top) || 0, 0);
      maxX += Math.max(Number(extraInsets.right) || 0, 0);
      maxY += Math.max(Number(extraInsets.bottom) || 0, 0);
    }
    return {
      x: roundMetric(minX),
      y: roundMetric(minY),
      width: roundMetric(Math.max(maxX - minX, 0.01)),
      height: roundMetric(Math.max(maxY - minY, 0.01)),
    };
  }

  function vectorPathApproxBounds(svgPath, auditTimings = null) {
    const auditPhaseStartedAt = auditTimings ? performance.now() : 0;
    const cacheKey = String(svgPath || '').trim();
    if (!cacheKey) {
      return null;
    }
    const cached = vectorPathBoundsCache.get(cacheKey);
    if (cached) {
      if (auditTimings) {
        auditTimings.vectorInflationPathBoundsCacheHitDuration += performance.now() - auditPhaseStartedAt;
        auditTimings.vectorInflationPathBoundsCacheHitCount += 1;
      }
      return cached;
    }
    const tokenPattern = /[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g;
    let command = '';
    let pendingX = null;
    let parsedTokenCount = 0;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    // This hot path needs only the approximate M/L/C control-point hull. Scan
    // the same token grammar in place so large decoded paths do not allocate a
    // second full token array before their bounds enter the shared cache.
    for (let match = tokenPattern.exec(cacheKey); match; match = tokenPattern.exec(cacheKey)) {
      const token = match[0];
      parsedTokenCount += 1;
      const firstCode = token.charCodeAt(0);
      const isCommand = token.length === 1 && (
        (firstCode >= 65 && firstCode <= 90)
        || (firstCode >= 97 && firstCode <= 122)
      );
      if (isCommand) {
        command = token.toUpperCase();
        pendingX = null;
        continue;
      }
      if (command !== 'M' && command !== 'L' && command !== 'C') {
        pendingX = null;
        continue;
      }
      const value = Number(token);
      if (pendingX === null) {
        pendingX = value;
        continue;
      }
      const x = pendingX;
      const y = value;
      pendingX = null;
      if (Number.isFinite(x) && Number.isFinite(y)) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    const bounds = Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY)
      ? {
          x: roundMetric(minX),
          y: roundMetric(minY),
          width: roundMetric(Math.max(maxX - minX, 0.01)),
          height: roundMetric(Math.max(maxY - minY, 0.01)),
        }
      : null;
    vectorPathBoundsCache.set(cacheKey, bounds);
    if (auditTimings) {
      auditTimings.vectorInflationPathBoundsCacheMissDuration += performance.now() - auditPhaseStartedAt;
      auditTimings.vectorInflationPathBoundsCacheMissCount += 1;
      auditTimings.vectorInflationPathBoundsTokenCount += parsedTokenCount;
    }
    return bounds;
  }

  function svgPathsApproxBounds(paths, auditTimings = null) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const path of paths || []) {
      const bounds = vectorPathApproxBounds(path?.svgPath, auditTimings);
      if (!bounds) {
        continue;
      }
      minX = Math.min(minX, bounds.x || 0);
      minY = Math.min(minY, bounds.y || 0);
      maxX = Math.max(maxX, (bounds.x || 0) + (bounds.width || 0));
      maxY = Math.max(maxY, (bounds.y || 0) + (bounds.height || 0));
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      return null;
    }
    return {
      x: roundMetric(minX),
      y: roundMetric(minY),
      width: roundMetric(Math.max(maxX - minX, 0.01)),
      height: roundMetric(Math.max(maxY - minY, 0.01)),
    };
  }

  function strokeVectorPathsAreInflated(
    node,
    strokePaths = node?.strokeVectorPaths || [],
    auditTimings = null,
  ) {
    if (auditTimings) {
      let auditPhaseStartedAt = performance.now();
      const hasClosedGeometryBoundary = (node?.vectorPaths || []).some(
        (path) => /z/i.test(String(path?.svgPath || '')),
      );
      let auditPhaseReturnedAt = performance.now();
      auditTimings.vectorInflationClosedBoundary += auditPhaseReturnedAt - auditPhaseStartedAt;

      auditPhaseStartedAt = auditPhaseReturnedAt;
      const eligible = !!(
        node
        && strokePaths?.length
        && node?.vectorPaths?.length
        && (nodeHasVisibleFill(node) || hasClosedGeometryBoundary)
        && normalizedStrokeAlign(node) === 'INSIDE'
      );
      auditPhaseReturnedAt = performance.now();
      auditTimings.vectorInflationEligibility += auditPhaseReturnedAt - auditPhaseStartedAt;
      if (!eligible) {
        return false;
      }
      auditTimings.vectorInflationEligibleCount += 1;

      auditPhaseStartedAt = auditPhaseReturnedAt;
      const fillBounds = svgPathsApproxBounds(node.vectorPaths || []);
      auditPhaseReturnedAt = performance.now();
      auditTimings.vectorInflationFillBounds += auditPhaseReturnedAt - auditPhaseStartedAt;

      auditTimings.vectorInflationStrokePathCount += strokePaths.length;
      auditTimings.vectorInflationStrokePathMaxCount = Math.max(
        auditTimings.vectorInflationStrokePathMaxCount,
        strokePaths.length,
      );
      if (!auditTimings.vectorInflationStrokeArrayIdentities.has(strokePaths)) {
        auditTimings.vectorInflationStrokeArrayIdentities.add(strokePaths);
        auditTimings.vectorInflationStrokeUniqueArrayCount += 1;
      }
      for (const path of strokePaths) {
        if (path && !auditTimings.vectorInflationStrokePathIdentities.has(path)) {
          auditTimings.vectorInflationStrokePathIdentities.add(path);
          auditTimings.vectorInflationStrokeUniquePathObjectCount += 1;
        }
        const svgPath = String(path?.svgPath || '');
        if (svgPath && !auditTimings.vectorInflationStrokeSvgPaths.has(svgPath)) {
          auditTimings.vectorInflationStrokeSvgPaths.add(svgPath);
          auditTimings.vectorInflationStrokeUniqueSvgPathCount += 1;
        }
      }
      auditPhaseStartedAt = performance.now();
      const strokeBounds = svgPathsApproxBounds(strokePaths, auditTimings);
      auditPhaseReturnedAt = performance.now();
      auditTimings.vectorInflationStrokeBounds += auditPhaseReturnedAt - auditPhaseStartedAt;
      if (!fillBounds || !strokeBounds) {
        return false;
      }

      auditPhaseStartedAt = auditPhaseReturnedAt;
      const strokeWeight = Math.max(Number(node.strokeWeight) || 0, 0);
      const leftOutset = (fillBounds.x || 0) - (strokeBounds.x || 0);
      const topOutset = (fillBounds.y || 0) - (strokeBounds.y || 0);
      const rightOutset = ((strokeBounds.x || 0) + (strokeBounds.width || 0)) - ((fillBounds.x || 0) + (fillBounds.width || 0));
      const bottomOutset = ((strokeBounds.y || 0) + (strokeBounds.height || 0)) - ((fillBounds.y || 0) + (fillBounds.height || 0));
      const maxOutset = Math.max(leftOutset, topOutset, rightOutset, bottomOutset, 0);
      const tolerance = Math.max(0.25, Math.min(2, strokeWeight * 0.15));
      let inflated = false;
      if (maxOutset > tolerance) {
        const expectedInsideOutset = strokeWeight * 0.5;
        inflated = maxOutset > expectedInsideOutset + tolerance;
      }
      auditPhaseReturnedAt = performance.now();
      auditTimings.vectorInflationOutsetMath += auditPhaseReturnedAt - auditPhaseStartedAt;
      return inflated;
    }
    const hasClosedGeometryBoundary = (node?.vectorPaths || []).some(
      (path) => /z/i.test(String(path?.svgPath || '')),
    );
    if (
      !node ||
      !strokePaths?.length ||
      !node?.vectorPaths?.length ||
      (!nodeHasVisibleFill(node) && !hasClosedGeometryBoundary) ||
      normalizedStrokeAlign(node) !== 'INSIDE'
    ) {
      return false;
    }
    const fillBounds = svgPathsApproxBounds(node.vectorPaths || []);
    const strokeBounds = svgPathsApproxBounds(strokePaths);
    if (!fillBounds || !strokeBounds) {
      return false;
    }
    const strokeWeight = Math.max(Number(node.strokeWeight) || 0, 0);
    const leftOutset = (fillBounds.x || 0) - (strokeBounds.x || 0);
    const topOutset = (fillBounds.y || 0) - (strokeBounds.y || 0);
    const rightOutset = ((strokeBounds.x || 0) + (strokeBounds.width || 0)) - ((fillBounds.x || 0) + (fillBounds.width || 0));
    const bottomOutset = ((strokeBounds.y || 0) + (strokeBounds.height || 0)) - ((fillBounds.y || 0) + (fillBounds.height || 0));
    const maxOutset = Math.max(leftOutset, topOutset, rightOutset, bottomOutset, 0);
    const tolerance = Math.max(0.25, Math.min(2, strokeWeight * 0.15));
    if (maxOutset <= tolerance) {
      return false;
    }
    const expectedInsideOutset = strokeWeight * 0.5;
    if (maxOutset <= expectedInsideOutset + tolerance) {
      return false;
    }
    return true;
  }

  return {
    sceneDocumentDecodedLocalSize,
    sceneDocumentNodeUsesDecodedLocalSize,
    sceneDocumentNodeLocalWidth,
    sceneDocumentNodeLocalHeight,
    sceneDocumentNodeRenderOrigin,
    sceneDocumentNodeDecodedTextAffineTransform,
    sceneDocumentNodeRotationCenter,
    sceneDocumentNodeCenter,
    sceneDocumentVisualRotation,
    sceneDocumentNodeHasFlip,
    sceneDocumentNodeFlipTransformAttr,
    applySceneDocumentCanvasFlip,
    sceneDocumentCssTransformForNode,
    sceneDocumentCssFlipInsets,
    sceneDocumentCssFlipCornerRadii,
    normalizedStrokeAlign,
    decodedOutsideStrokeNeedsInteriorMask,
    visibleShadowEffects,
    visibleBackgroundBlurEffects,
    visibleLayerBlurEffects,
    sceneDocumentBackdropBorderRadiusCss,
    sceneDocumentBackgroundBlurMarkup,
    nodeHasVisibleBackdropSurface,
    combinedOutsets,
    strokeAlignmentOutsets,
    dropShadowEffectOutsets,
    shadowEffectOutsets,
    layerBlurEffectOutsets,
    expandedLocalBounds,
    vectorPathApproxBounds,
    svgPathsApproxBounds,
    strokeVectorPathsAreInflated,
  };
}
