function finiteMetric(value, fallback = 0) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function rounded(value, roundMetric) {
  return typeof roundMetric === 'function' ? roundMetric(value) : value;
}

function roundedTransform(value) {
  return Number.isFinite(Number(value))
    ? Math.round(Number(value) * 1000000) / 1000000
    : value;
}

function normalizedDegrees(value) {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return 0;
  const normalized = numberValue % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

export function rotationHandleForScreenQuad(point, quad, options = {}) {
  const pointX = Number(point?.x);
  const pointY = Number(point?.y);
  const corners = Array.isArray(quad)
    ? quad.slice(0, 4).map((corner) => ({ x: Number(corner?.x), y: Number(corner?.y) }))
    : [];
  if (
    !Number.isFinite(pointX)
    || !Number.isFinite(pointY)
    || corners.length !== 4
    || corners.some((corner) => !Number.isFinite(corner.x) || !Number.isFinite(corner.y))
  ) {
    return null;
  }
  // A projected selection can be rotated or sheared. Its corner hit zones
  // belong to that visible quad, not the empty corners of its axis-aligned
  // bounding box. Suppress rotation anywhere inside the painted carrier.
  let inside = false;
  for (let index = 0, previous = corners.length - 1; index < corners.length; previous = index, index += 1) {
    const current = corners[index];
    const prior = corners[previous];
    if (
      (current.y > pointY) !== (prior.y > pointY)
      && pointX < ((prior.x - current.x) * (pointY - current.y) / ((prior.y - current.y) || Number.EPSILON)) + current.x
    ) {
      inside = !inside;
    }
  }
  if (inside) {
    return null;
  }
  const minDistance = Math.max(Number(options.minDistance) || 0, 0);
  const hitRadius = Math.max(Number(options.hitRadius) || 0, minDistance);
  const handles = ['nw', 'ne', 'se', 'sw'];
  let bestHandle = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  corners.forEach((corner, index) => {
    const distance = Math.hypot(pointX - corner.x, pointY - corner.y);
    if (distance > minDistance && distance <= hitRadius && distance < bestDistance) {
      bestHandle = handles[index];
      bestDistance = distance;
    }
  });
  return bestHandle;
}

function finiteAffineMatrix(matrix) {
  if (!matrix || typeof matrix !== 'object') return null;
  const values = {
    m00: Number(matrix.m00),
    m01: Number(matrix.m01),
    m02: Number(matrix.m02),
    m10: Number(matrix.m10),
    m11: Number(matrix.m11),
    m12: Number(matrix.m12),
  };
  return Object.values(values).every(Number.isFinite) ? values : null;
}

export function affineSelectionLabelDirections(transform) {
  const matrix = finiteAffineMatrix(transform);
  if (!matrix) return { x: 1, y: 1 };
  const determinant = (matrix.m00 * matrix.m11) - (matrix.m01 * matrix.m10);
  if (Math.abs(determinant) <= 0.000001) return { x: 1, y: 1 };
  // The geometry may be mirrored after a handle crosses its opposite edge.
  // Labels still read toward the right, with a positive screen-space normal.
  const x = matrix.m00 < -0.000001
    || (Math.abs(matrix.m00) <= 0.000001 && matrix.m10 > 0) ? -1 : 1;
  return { x, y: (determinant < 0 ? -1 : 1) * x };
}

function centeredRotationMatrix(record) {
  const width = Math.max(finiteMetric(record?.width, 0.01), 0.01);
  const height = Math.max(finiteMetric(record?.height, 0.01), 0.01);
  // Non-line document rotation is stored with the opposite sign from the
  // inspector value. Use the stored angle directly for world-space affine
  // construction: an internal 330° record is Figma's visible +30° (the long
  // axis rises to the right in a downward-Y canvas).
  const radians = (finiteMetric(record?.rotation) * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const centerX = finiteMetric(record?.x) + (width / 2);
  const centerY = finiteMetric(record?.y) + (height / 2);
  return {
    m00: cos,
    m01: -sin,
    m02: centerX - (cos * width / 2) + (sin * height / 2),
    m10: sin,
    m11: cos,
    m12: centerY - (sin * width / 2) - (cos * height / 2),
  };
}

function affineBounds(matrix, width, height) {
  const points = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ].map(([x, y]) => ({
    x: (matrix.m00 * x) + (matrix.m01 * y) + matrix.m02,
    y: (matrix.m10 * x) + (matrix.m11 * y) + matrix.m12,
  }));
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const right = Math.max(...points.map((point) => point.x));
  const bottom = Math.max(...points.map((point) => point.y));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function affineGeometryRecord(source, matrix, width, height, options = {}) {
  const minSize = Math.max(Number(options.minSize) || 0.01, 0.01);
  const nextWidth = Math.max(finiteMetric(width, minSize), minSize);
  const nextHeight = Math.max(finiteMetric(height, minSize), minSize);
  const bounds = affineBounds(matrix, nextWidth, nextHeight);
  // Preserve the decoded/internal sign convention. The inspector negates this
  // value for ordinary document nodes, so a -16.1° matrix axis remains +16.1°
  // in the Figma-facing field.
  const rotation = normalizedDegrees((Math.atan2(matrix.m10, matrix.m00) * 180) / Math.PI);
  return {
    ...source,
    x: rounded(bounds.x, options.roundMetric),
    y: rounded(bounds.y, options.roundMetric),
    width: rounded(nextWidth, options.roundMetric),
    height: rounded(nextHeight, options.roundMetric),
    localWidth: rounded(nextWidth, options.roundMetric),
    localHeight: rounded(nextHeight, options.roundMetric),
    rotation: rounded(rotation, options.roundMetric),
    affineTransformOwned: true,
    affineWorldWidth: rounded(bounds.width, options.roundMetric),
    affineWorldHeight: rounded(bounds.height, options.roundMetric),
    absoluteTransform: Object.fromEntries(
      Object.entries(matrix).map(([key, value]) => [key, roundedTransform(value)]),
    ),
    localTransform: null,
  };
}

function affineMatrixWithBakedLocalFlips(record, matrix, width, height) {
  const baked = { ...matrix };
  if (record?.flipHorizontal === true) {
    baked.m02 += baked.m00 * width;
    baked.m12 += baked.m10 * width;
    baked.m00 = -baked.m00;
    baked.m10 = -baked.m10;
  }
  if (record?.flipVertical === true) {
    baked.m02 += baked.m01 * height;
    baked.m12 += baked.m11 * height;
    baked.m01 = -baked.m01;
    baked.m11 = -baked.m11;
  }
  return baked;
}

export function materializeAxisAlignedResizeFlips(record, options = {}) {
  if (!record || record.affineTransformOwned === true
    || String(record.type || '').toUpperCase() === 'LINE'
    || (record.flipHorizontal !== true && record.flipVertical !== true)) return record;
  const rotation = Number(record.rotation ?? 0);
  const x = Number(record.x);
  const y = Number(record.y);
  const width = Number(record.width);
  const height = Number(record.height);
  if (![rotation, x, y, width, height].every(Number.isFinite)
    || !(width > 0) || !(height > 0)
    || Math.abs(rotation % 360) > 0.000001) return record;

  // The legacy unrotated owner paints these flags around its box. Bake that
  // exact mapping once so Inspector, paint and the next handle share its axes.
  // Do not reinterpret rotated decoded records through this axis-aligned path.
  const matrix = affineMatrixWithBakedLocalFlips(record, {
    m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y,
  }, width, height);
  return affineGeometryRecord(
    { ...record, flipHorizontal: false, flipVertical: false },
    matrix, width, height, options,
  );
}

export function flipAffineRecord(record, direction, options = {}) {
  const geometry = editableAffineGeometry(record);
  const sourceMatrix = geometry?.matrix || null;
  if (!sourceMatrix || !['horizontal', 'vertical'].includes(direction)) {
    return null;
  }
  const width = Math.max(finiteMetric(geometry.width, record.width), 0.01);
  const height = Math.max(finiteMetric(geometry.height, record.height), 0.01);
  const matrix = affineMatrixWithBakedLocalFlips(record, sourceMatrix, width, height);
  const centerX = matrix.m02 + (matrix.m00 * width * 0.5) + (matrix.m01 * height * 0.5);
  const centerY = matrix.m12 + (matrix.m10 * width * 0.5) + (matrix.m11 * height * 0.5);
  const reflected = direction === 'horizontal'
    ? {
        m00: -matrix.m00,
        m01: -matrix.m01,
        m02: (2 * centerX) - matrix.m02,
        m10: matrix.m10,
        m11: matrix.m11,
        m12: matrix.m12,
      }
    : {
        m00: matrix.m00,
        m01: matrix.m01,
        m02: matrix.m02,
        m10: -matrix.m10,
        m11: -matrix.m11,
        m12: (2 * centerY) - matrix.m12,
      };
  return affineGeometryRecord(
    { ...record, flipHorizontal: false, flipVertical: false },
    reflected,
    width,
    height,
    options,
  );
}

export function flipOrthogonalRecord(record, direction, options = {}) {
  if (!record || !['horizontal', 'vertical'].includes(direction)) {
    return null;
  }
  const visualRadians = (-finiteMetric(record.rotation) * Math.PI) / 180;
  const cos = Math.cos(visualRadians);
  const sin = Math.sin(visualRadians);
  const scaleX = record.flipHorizontal === true ? -1 : 1;
  const scaleY = record.flipVertical === true ? -1 : 1;
  let m00 = cos * scaleX;
  let m01 = -sin * scaleY;
  let m10 = sin * scaleX;
  let m11 = cos * scaleY;
  if (direction === 'horizontal') {
    m00 = -m00;
    m01 = -m01;
  } else {
    m10 = -m10;
    m11 = -m11;
  }
  const visualRotation = (Math.atan2(m10, m00) * 180) / Math.PI;
  const determinant = (m00 * m11) - (m01 * m10);
  return {
    ...record,
    rotation: rounded(normalizedDegrees(-visualRotation), options.roundMetric),
    flipHorizontal: false,
    flipVertical: determinant < 0,
  };
}

export function flipSelectionRootRecords(snapshotById, recordIds, selectionBounds, direction, options = {}) {
  if (
    !(snapshotById instanceof Map)
    || !Array.isArray(recordIds)
    || !recordIds.length
    || !['horizontal', 'vertical'].includes(direction)
  ) {
    return [];
  }
  const bounds = usableRect(selectionBounds, Math.max(Number(options.minSize) || 0.01, 0.01));
  if (!bounds) {
    return [];
  }
  const selectionCenterX = bounds.x + (bounds.width * 0.5);
  const selectionCenterY = bounds.y + (bounds.height * 0.5);
  const centerForRecord = typeof options.centerForRecord === 'function'
    ? options.centerForRecord
    : null;
  const flipRecord = typeof options.flipRecord === 'function'
    ? options.flipRecord
    : (source, axis) => (
        flipAffineRecord(source, axis, options)
        || flipOrthogonalRecord(source, axis, options)
      );

  return recordIds.flatMap((nodeId) => {
    const source = snapshotById.get(nodeId);
    if (!source) return [];
    const sourceGeometry = editableAffineGeometry(source);
    const sourceMatrix = sourceGeometry?.matrix || null;
    const width = Math.max(finiteMetric(sourceGeometry?.width, source.width), 0.01);
    const height = Math.max(finiteMetric(sourceGeometry?.height, source.height), 0.01);
    const customCenter = centerForRecord?.(source) || null;
    const sourceCenterX = Number.isFinite(Number(customCenter?.x))
      ? Number(customCenter.x)
      : sourceMatrix
      ? sourceMatrix.m02 + (sourceMatrix.m00 * width * 0.5) + (sourceMatrix.m01 * height * 0.5)
      : finiteMetric(source.x) + (Math.max(finiteMetric(source.width, width), 0.01) * 0.5);
    const sourceCenterY = Number.isFinite(Number(customCenter?.y))
      ? Number(customCenter.y)
      : sourceMatrix
      ? sourceMatrix.m12 + (sourceMatrix.m10 * width * 0.5) + (sourceMatrix.m11 * height * 0.5)
      : finiteMetric(source.y) + (Math.max(finiteMetric(source.height, height), 0.01) * 0.5);
    const targetCenterX = direction === 'horizontal'
      ? (2 * selectionCenterX) - sourceCenterX
      : sourceCenterX;
    const targetCenterY = direction === 'vertical'
      ? (2 * selectionCenterY) - sourceCenterY
      : sourceCenterY;
    const oriented = flipRecord(source, direction);
    if (!oriented) return [];
    const orientedMatrix = oriented.affineTransformOwned === true
      ? finiteAffineMatrix(oriented.absoluteTransform)
      : null;
    if (orientedMatrix) {
      const orientedWidth = Math.max(finiteMetric(oriented.localWidth, oriented.width), 0.01);
      const orientedHeight = Math.max(finiteMetric(oriented.localHeight, oriented.height), 0.01);
      const orientedCenterX = orientedMatrix.m02
        + (orientedMatrix.m00 * orientedWidth * 0.5)
        + (orientedMatrix.m01 * orientedHeight * 0.5);
      const orientedCenterY = orientedMatrix.m12
        + (orientedMatrix.m10 * orientedWidth * 0.5)
        + (orientedMatrix.m11 * orientedHeight * 0.5);
      return [{
        nodeId,
        node: affineGeometryRecord(
          oriented,
          {
            ...orientedMatrix,
            m02: orientedMatrix.m02 + (targetCenterX - orientedCenterX),
            m12: orientedMatrix.m12 + (targetCenterY - orientedCenterY),
          },
          orientedWidth,
          orientedHeight,
          options,
        ),
      }];
    }
    const dx = targetCenterX - sourceCenterX;
    const dy = targetCenterY - sourceCenterY;
    const next = {
      ...oriented,
      x: rounded(finiteMetric(oriented.x, source.x) + dx, options.roundMetric),
      y: rounded(finiteMetric(oriented.y, source.y) + dy, options.roundMetric),
    };
    if (
      Number.isFinite(Number(oriented.x1))
      && Number.isFinite(Number(oriented.y1))
      && Number.isFinite(Number(oriented.x2))
      && Number.isFinite(Number(oriented.y2))
    ) {
      next.x1 = rounded(Number(oriented.x1) + dx, options.roundMetric);
      next.y1 = rounded(Number(oriented.y1) + dy, options.roundMetric);
      next.x2 = rounded(Number(oriented.x2) + dx, options.roundMetric);
      next.y2 = rounded(Number(oriented.y2) + dy, options.roundMetric);
    }
    if (oriented.absoluteTransform && typeof oriented.absoluteTransform === 'object') {
      next.absoluteTransform = {
        ...oriented.absoluteTransform,
        m02: rounded(finiteMetric(oriented.absoluteTransform.m02, oriented.x) + dx, options.roundMetric),
        m12: rounded(finiteMetric(oriented.absoluteTransform.m12, oriented.y) + dy, options.roundMetric),
      };
    }
    return [{ nodeId, node: next }];
  });
}

function recordNeedsAffineGroupResize(record) {
  if (!record || String(record.type || '').toUpperCase() === 'LINE') return false;
  if (record.affineTransformOwned === true && finiteAffineMatrix(record.absoluteTransform)) return true;
  const rotation = normalizedDegrees(record.rotation);
  return Math.min(rotation, Math.abs(360 - rotation)) > 0.001;
}

function decodedAffineResizeGeometry(record) {
  const matrix = finiteAffineMatrix(record?.absoluteTransform);
  const width = Number(record?.localWidth);
  const height = Number(record?.localHeight);
  if (!matrix || !(width > 0) || !(height > 0)) return null;
  const bounds = affineBounds(matrix, width, height);
  const expected = usableRect(record);
  if (!expected) return null;
  const tolerance = Math.max(0.05, Math.max(expected.width, expected.height) * 0.0001);
  if (
    Math.abs(bounds.x - expected.x) > tolerance
    || Math.abs(bounds.y - expected.y) > tolerance
    || Math.abs(bounds.width - expected.width) > tolerance
    || Math.abs(bounds.height - expected.height) > tolerance
  ) {
    return null;
  }
  return { matrix, width, height };
}

export function editableAffineGeometry(record) {
  const ownedMatrix = record?.affineTransformOwned === true
    ? finiteAffineMatrix(record.absoluteTransform)
    : null;
  if (ownedMatrix) {
    return {
      matrix: ownedMatrix,
      width: Math.max(finiteMetric(record.localWidth, record.width), 0.01),
      height: Math.max(finiteMetric(record.localHeight, record.height), 0.01),
    };
  }
  return decodedAffineResizeGeometry(record);
}

function affineGroupResizedRecord(source, before, after, scaleX, scaleY, options = {}) {
  const ownedMatrix = source.affineTransformOwned === true
    ? finiteAffineMatrix(source.absoluteTransform)
    : null;
  const decodedGeometry = source.affineTransformOwned === true
    ? null
    : decodedAffineResizeGeometry(source);
  const sourceMatrix = ownedMatrix || decodedGeometry?.matrix || centeredRotationMatrix(source);
  if (!sourceMatrix) return null;
  const transformed = {
    m00: sourceMatrix.m00 * scaleX,
    m01: sourceMatrix.m01 * scaleX,
    m02: after.x + ((sourceMatrix.m02 - before.x) * scaleX),
    m10: sourceMatrix.m10 * scaleY,
    m11: sourceMatrix.m11 * scaleY,
    m12: after.y + ((sourceMatrix.m12 - before.y) * scaleY),
  };
  const axisScaleX = Math.hypot(transformed.m00, transformed.m10);
  const axisScaleY = Math.hypot(transformed.m01, transformed.m11);
  if (!(axisScaleX > 0.000001 && axisScaleY > 0.000001)) return null;
  const sourceLocalWidth = Math.max(
    finiteMetric(
      ownedMatrix ? source.localWidth : decodedGeometry?.width ?? source.width,
      source.width,
    ),
    options.minSize || 0.01,
  );
  const sourceLocalHeight = Math.max(
    finiteMetric(
      ownedMatrix ? source.localHeight : decodedGeometry?.height ?? source.height,
      source.height,
    ),
    options.minSize || 0.01,
  );
  const width = Math.max(sourceLocalWidth * axisScaleX, options.minSize || 0.01);
  const height = Math.max(sourceLocalHeight * axisScaleY, options.minSize || 0.01);
  const normalizedMatrix = {
    m00: transformed.m00 / axisScaleX,
    m01: transformed.m01 / axisScaleY,
    m02: transformed.m02,
    m10: transformed.m10 / axisScaleX,
    m11: transformed.m11 / axisScaleY,
    m12: transformed.m12,
  };
  return affineGeometryRecord(source, normalizedMatrix, width, height, options);
}

function usableRect(rect, minimum = 0.01) {
  if (!rect) return null;
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width ?? rect.w);
  const height = Number(rect.height ?? rect.h);
  if (![x, y, width, height].every(Number.isFinite) || width < minimum || height < minimum) {
    return null;
  }
  return { x, y, width, height };
}

export function storedRotationDeltaFromPointerAngles(startAngle, currentAngle) {
  const start = Number(startAngle);
  const current = Number(currentAngle);
  if (![start, current].every(Number.isFinite)) {
    return 0;
  }
  let visualDelta = current - start;
  while (visualDelta > 180) visualDelta -= 360;
  while (visualDelta < -180) visualDelta += 360;
  // World Y grows downward, while decoded document rotation is stored in the
  // opposite direction from the visible canvas rotation.
  return -visualDelta;
}

export function resizeAffineRecordDimensions(record, dimensions = {}, options = {}) {
  const matrix = record?.affineTransformOwned === true
    ? finiteAffineMatrix(record.absoluteTransform)
    : null;
  if (!matrix) return null;
  const width = dimensions.width ?? record.localWidth ?? record.width;
  const height = dimensions.height ?? record.localHeight ?? record.height;
  return affineGeometryRecord(record, matrix, width, height, options);
}

export function rotateAffineRecord(record, rotation, options = {}) {
  const geometry = editableAffineGeometry(record);
  const matrix = geometry?.matrix || null;
  if (!matrix) return null;
  const minSize = Math.max(Number(options.minSize) || 0.01, 0.01);
  const width = Math.max(finiteMetric(geometry.width, record.width), minSize);
  const height = Math.max(finiteMetric(geometry.height, record.height), minSize);
  const targetRadians = (normalizedDegrees(rotation) * Math.PI) / 180;
  const currentRadians = Math.atan2(matrix.m10, matrix.m00);
  const deltaRadians = targetRadians - currentRadians;
  const cos = Math.cos(deltaRadians);
  const sin = Math.sin(deltaRadians);
  const rotateAxis = (x, y) => ({
    x: (cos * x) - (sin * y),
    y: (sin * x) + (cos * y),
  });
  const axisX = rotateAxis(matrix.m00, matrix.m10);
  const axisY = rotateAxis(matrix.m01, matrix.m11);
  const centerX = matrix.m02 + (matrix.m00 * width * 0.5) + (matrix.m01 * height * 0.5);
  const centerY = matrix.m12 + (matrix.m10 * width * 0.5) + (matrix.m11 * height * 0.5);
  const nextMatrix = {
    m00: axisX.x,
    m01: axisY.x,
    m02: centerX - (axisX.x * width * 0.5) - (axisY.x * height * 0.5),
    m10: axisX.y,
    m11: axisY.y,
    m12: centerY - (axisX.y * width * 0.5) - (axisY.y * height * 0.5),
  };
  return affineGeometryRecord(record, nextMatrix, width, height, {
    ...options,
    minSize,
  });
}

export function resizeAffineRecordFromWorldPoint(record, handle, point, options = {}) {
  const matrix = record?.affineTransformOwned === true
    ? finiteAffineMatrix(record.absoluteTransform)
    : null;
  const worldX = Number(point?.worldX ?? point?.x);
  const worldY = Number(point?.worldY ?? point?.y);
  if (!matrix || !Number.isFinite(worldX) || !Number.isFinite(worldY)) return null;
  const determinant = (matrix.m00 * matrix.m11) - (matrix.m01 * matrix.m10);
  if (Math.abs(determinant) <= 0.000001) return null;

  const minSize = Math.max(Number(options.minSize) || 0.01, 0.01);
  const sourceWidth = Math.max(finiteMetric(record.localWidth, record.width), minSize);
  const sourceHeight = Math.max(finiteMetric(record.localHeight, record.height), minSize);
  const dx = worldX - matrix.m02;
  const dy = worldY - matrix.m12;
  const localX = ((matrix.m11 * dx) - (matrix.m01 * dy)) / determinant;
  const localY = ((-matrix.m10 * dx) + (matrix.m00 * dy)) / determinant;
  const normalizedHandle = String(handle || '').toLowerCase();
  let left = 0;
  let top = 0;
  let right = sourceWidth;
  let bottom = sourceHeight;

  if (options.fromCenter) {
    const centerX = sourceWidth * 0.5;
    const centerY = sourceHeight * 0.5;
    if (normalizedHandle.includes('w') || normalizedHandle.includes('e')) {
      const halfWidth = Math.max(Math.abs(localX - centerX), minSize * 0.5);
      left = centerX - halfWidth;
      right = centerX + halfWidth;
    }
    if (normalizedHandle.includes('n') || normalizedHandle.includes('s')) {
      const halfHeight = Math.max(Math.abs(localY - centerY), minSize * 0.5);
      top = centerY - halfHeight;
      bottom = centerY + halfHeight;
    }
  } else {
    if (normalizedHandle.includes('w')) left = localX;
    if (normalizedHandle.includes('e')) right = localX;
    if (normalizedHandle.includes('n')) top = localY;
    if (normalizedHandle.includes('s')) bottom = localY;
    if (options.flipObjectsWhileResizing === false) {
      if (normalizedHandle.includes('w')) left = Math.min(left, right - minSize);
      if (normalizedHandle.includes('e')) right = Math.max(right, left + minSize);
      if (normalizedHandle.includes('n')) top = Math.min(top, bottom - minSize);
      if (normalizedHandle.includes('s')) bottom = Math.max(bottom, top + minSize);
    }
  }

  // A handle can cross its opposite edge. Keep dimensions positive and carry
  // the signed span in the affine basis, preserving the opposite world anchor.
  const directionX = right < left ? -1 : 1;
  const directionY = bottom < top ? -1 : 1;
  const horizontal = normalizedHandle.includes('w') || normalizedHandle.includes('e');
  const vertical = normalizedHandle.includes('n') || normalizedHandle.includes('s');
  let width = Math.max(Math.abs(right - left), minSize);
  let height = Math.max(Math.abs(bottom - top), minSize);
  if (options.keepAspect) {
    const aspect = sourceWidth / Math.max(sourceHeight, minSize);
    if (horizontal && vertical) {
      // Cover both requested spans. Comparing distance from the starting scale
      // chooses the smaller span during an inward drag and makes it jump.
      width = Math.max(width, height * aspect);
      height = Math.max(width / aspect, minSize);
    } else if (horizontal) {
      height = Math.max(width / aspect, minSize);
    } else if (vertical) {
      width = Math.max(height * aspect, minSize);
    }
  }
  if (options.fromCenter) {
    left = (sourceWidth - width) * 0.5;
    top = (sourceHeight - height) * 0.5;
  } else {
    if (normalizedHandle.includes('w')) left = right - (directionX * width);
    if (normalizedHandle.includes('n')) top = bottom - (directionY * height);
    if (options.keepAspect && horizontal && !vertical) top = (sourceHeight - height) * 0.5;
    if (options.keepAspect && vertical && !horizontal) left = (sourceWidth - width) * 0.5;
  }

  const nextMatrix = {
    ...matrix,
    m00: matrix.m00 * directionX,
    m10: matrix.m10 * directionX,
    m01: matrix.m01 * directionY,
    m11: matrix.m11 * directionY,
    m02: matrix.m02 + (matrix.m00 * left) + (matrix.m01 * top),
    m12: matrix.m12 + (matrix.m10 * left) + (matrix.m11 * top),
  };
  return affineGeometryRecord(record, nextMatrix, width, height, {
    ...options,
    minSize,
  });
}

export function snapAspectResizeRecordToPixelGrid(before, after, handle, options = {}) {
  if (!options.enabled || options.fromCenter || !/^(nw|ne|se|sw)$/.test(handle) || !after) return after;
  const matrix = after.affineTransformOwned === true ? finiteAffineMatrix(after.absoluteTransform) : null;
  // Pixel-grid rounding belongs to an axis-aligned corner gesture. Preserve
  // exact local dimensions for rotated/scaled/sheared geometry and numeric edits.
  if (matrix) {
    if (Math.abs(matrix.m01) > 0.000001 || Math.abs(matrix.m10) > 0.000001
      || Math.abs(Math.abs(matrix.m00) - 1) > 0.000001
      || Math.abs(Math.abs(matrix.m11) - 1) > 0.000001) return after;
  } else if (after.affineTransformOwned === true
    || Math.abs(Math.sin(finiteMetric(after.rotation) * Math.PI / 180)) > 0.000001) return after;
  const priorWidth = finiteMetric(matrix ? after.localWidth : after.width, after.width);
  const priorHeight = finiteMetric(matrix ? after.localHeight : after.height, after.height);
  const minSize = Math.max(Number(options.minSize) || 0.01, 0.01);
  const width = Math.max(Math.round(priorWidth), minSize);
  const height = Math.max(Math.round(priorHeight), minSize);
  if (matrix) {
    const dx = handle.includes('w') ? priorWidth - width : 0;
    const dy = handle.includes('n') ? priorHeight - height : 0;
    return affineGeometryRecord(after, {
      ...matrix,
      m02: matrix.m02 + matrix.m00 * dx + matrix.m01 * dy,
      m12: matrix.m12 + matrix.m10 * dx + matrix.m11 * dy,
    }, width, height, options);
  }
  const crossedX = (before?.flipHorizontal === true) !== (after.flipHorizontal === true);
  const crossedY = (before?.flipVertical === true) !== (after.flipVertical === true);
  return {
    ...after,
    x: rounded(after.x + ((handle.includes('w') !== crossedX) ? priorWidth - width : 0), options.roundMetric),
    y: rounded(after.y + ((handle.includes('n') !== crossedY) ? priorHeight - height : 0), options.roundMetric),
    width,
    height,
  };
}

export function resizeSelectionRootRecords(snapshotById, rootIds, selectionBefore, selectionAfter, options = {}) {
  if (!(snapshotById instanceof Map) || !Array.isArray(rootIds) || !rootIds.length) {
    return [];
  }
  const minSize = Math.max(Number(options.minSize) || 0.01, 0.01);
  const before = usableRect(selectionBefore, minSize);
  const after = usableRect(selectionAfter, minSize);
  if (!before || !after) {
    return [];
  }
  const scaleX = after.width / before.width;
  const scaleY = after.height / before.height;
  return rootIds.flatMap((nodeId) => {
    const source = snapshotById.get(nodeId);
    if (!source) return [];
    if (recordNeedsAffineGroupResize(source)) {
      const affineNode = affineGroupResizedRecord(source, before, after, scaleX, scaleY, {
        ...options,
        minSize,
      });
      if (affineNode) {
        return [{ nodeId, node: affineNode }];
      }
    }
    const width = Math.max(finiteMetric(source.width, minSize), minSize);
    const height = Math.max(finiteMetric(source.height, minSize), minSize);
    return [{
      nodeId,
      node: {
        ...source,
        x: rounded(after.x + ((finiteMetric(source.x) - before.x) * scaleX), options.roundMetric),
        y: rounded(after.y + ((finiteMetric(source.y) - before.y) * scaleY), options.roundMetric),
        width: rounded(Math.max(width * scaleX, minSize), options.roundMetric),
        height: rounded(Math.max(height * scaleY, minSize), options.roundMetric),
      },
    }];
  });
}

export function resizeDocumentBranchRecords(snapshotById, rootBefore, rootAfter, options = {}) {
  if (!(snapshotById instanceof Map) || !snapshotById.size || !rootBefore?.id || !rootAfter) {
    return [];
  }
  const minSize = Math.max(Number(options.minSize) || 0.01, 0.01);
  const before = usableRect(rootBefore, minSize);
  const after = usableRect(rootAfter, minSize);
  if (!before || !after || !snapshotById.has(rootBefore.id)) {
    return [];
  }
  const scaleX = after.width / before.width;
  const scaleY = after.height / before.height;
  const transformX = (value) => after.x + (finiteMetric(value) - before.x) * scaleX;
  const transformY = (value) => after.y + (finiteMetric(value) - before.y) * scaleY;
  const entries = [];
  snapshotById.forEach((source, nodeId) => {
    if (!source || !nodeId) return;
    if (nodeId === rootBefore.id) {
      entries.push({ nodeId, node: { ...source, ...rootAfter } });
      return;
    }
    if (recordNeedsAffineGroupResize(source)) {
      const affineNode = affineGroupResizedRecord(source, before, after, scaleX, scaleY, {
        minSize,
        roundMetric: options.roundMetric,
      });
      if (affineNode) {
        entries.push({ nodeId, node: affineNode });
        return;
      }
    }
    const next = {
      ...source,
      x: rounded(transformX(source.x), options.roundMetric),
      y: rounded(transformY(source.y), options.roundMetric),
    };
    if (Number.isFinite(Number(source.width))) {
      const sourceWidth = Number(source.width);
      next.width = rounded(
        sourceWidth === 0 ? 0 : Math.max(sourceWidth * scaleX, minSize),
        options.roundMetric,
      );
    }
    if (Number.isFinite(Number(source.height))) {
      const sourceHeight = Number(source.height);
      next.height = rounded(
        sourceHeight === 0 ? 0 : Math.max(sourceHeight * scaleY, minSize),
        options.roundMetric,
      );
    }
    if (
      Number.isFinite(Number(source.x1))
      && Number.isFinite(Number(source.y1))
      && Number.isFinite(Number(source.x2))
      && Number.isFinite(Number(source.y2))
    ) {
      next.x1 = rounded(transformX(source.x1), options.roundMetric);
      next.y1 = rounded(transformY(source.y1), options.roundMetric);
      next.x2 = rounded(transformX(source.x2), options.roundMetric);
      next.y2 = rounded(transformY(source.y2), options.roundMetric);
    }
    if (source.absoluteTransform && typeof source.absoluteTransform === 'object') {
      const matrix = source.absoluteTransform;
      next.absoluteTransform = {
        ...matrix,
        m00: rounded(finiteMetric(matrix.m00, 1) * scaleX, options.roundMetric),
        m01: rounded(finiteMetric(matrix.m01) * scaleX, options.roundMetric),
        m02: rounded(transformX(matrix.m02), options.roundMetric),
        m10: rounded(finiteMetric(matrix.m10) * scaleY, options.roundMetric),
        m11: rounded(finiteMetric(matrix.m11, 1) * scaleY, options.roundMetric),
        m12: rounded(transformY(matrix.m12), options.roundMetric),
      };
    }
    entries.push({ nodeId, node: next });
  });
  return entries;
}

export function rotateSelectionRootRecords(snapshotById, rootIds, center, rotationDelta, options = {}) {
  if (!(snapshotById instanceof Map) || !Array.isArray(rootIds) || !rootIds.length || !center) {
    return [];
  }
  const centerX = Number(center.x);
  const centerY = Number(center.y);
  const delta = Number(rotationDelta);
  if (![centerX, centerY, delta].every(Number.isFinite)) {
    return [];
  }
  // Figma stores positive rotation counterclockwise while browser/world Y grows
  // downward. Negating the stored delta yields the visual screen-space angle.
  const radians = (-delta * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const normalizeRotation = typeof options.normalizeRotation === 'function'
    ? options.normalizeRotation
    : (value) => value;
  const nextRotationForRecord = typeof options.nextRotationForRecord === 'function'
    ? options.nextRotationForRecord
    : (source, value) => normalizeRotation(finiteMetric(source?.rotation) + value);
  const centerForRecord = typeof options.centerForRecord === 'function'
    ? options.centerForRecord
    : null;
  const rotateRecord = typeof options.rotateRecord === 'function'
    ? options.rotateRecord
    : null;
  return rootIds.flatMap((nodeId) => {
    const source = snapshotById.get(nodeId);
    if (!source) return [];
    const width = Math.max(finiteMetric(source.width, 0.01), 0.01);
    const height = Math.max(finiteMetric(source.height, 0.01), 0.01);
    const sourceAffineGeometry = editableAffineGeometry(source);
    const sourceAffineMatrix = sourceAffineGeometry?.matrix || null;
    const sourceLocalWidth = sourceAffineMatrix
      ? Math.max(finiteMetric(sourceAffineGeometry.width, width), 0.01)
      : width;
    const sourceLocalHeight = sourceAffineMatrix
      ? Math.max(finiteMetric(sourceAffineGeometry.height, height), 0.01)
      : height;
    const customSourceCenter = centerForRecord?.(source) || null;
    const sourceCenterX = Number.isFinite(Number(customSourceCenter?.x))
      ? Number(customSourceCenter.x)
      : sourceAffineMatrix
      ? sourceAffineMatrix.m02
        + (sourceAffineMatrix.m00 * sourceLocalWidth * 0.5)
        + (sourceAffineMatrix.m01 * sourceLocalHeight * 0.5)
      : finiteMetric(source.x) + (width / 2);
    const sourceCenterY = Number.isFinite(Number(customSourceCenter?.y))
      ? Number(customSourceCenter.y)
      : sourceAffineMatrix
      ? sourceAffineMatrix.m12
        + (sourceAffineMatrix.m10 * sourceLocalWidth * 0.5)
        + (sourceAffineMatrix.m11 * sourceLocalHeight * 0.5)
      : finiteMetric(source.y) + (height / 2);
    const dx = sourceCenterX - centerX;
    const dy = sourceCenterY - centerY;
    const nextCenterX = centerX + (dx * cos) - (dy * sin);
    const nextCenterY = centerY + (dx * sin) + (dy * cos);
    if (sourceAffineMatrix) {
      const rotatedAffine = rotateAffineRecord(
        source,
        nextRotationForRecord(source, delta),
        options,
      );
      if (rotatedAffine) {
        const rotatedWidth = Math.max(finiteMetric(rotatedAffine.localWidth, rotatedAffine.width), 0.01);
        const rotatedHeight = Math.max(finiteMetric(rotatedAffine.localHeight, rotatedAffine.height), 0.01);
        const rotatedMatrix = finiteAffineMatrix(rotatedAffine.absoluteTransform);
        const rotatedCenterX = rotatedMatrix.m02
          + (rotatedMatrix.m00 * rotatedWidth * 0.5)
          + (rotatedMatrix.m01 * rotatedHeight * 0.5);
        const rotatedCenterY = rotatedMatrix.m12
          + (rotatedMatrix.m10 * rotatedWidth * 0.5)
          + (rotatedMatrix.m11 * rotatedHeight * 0.5);
        return [{
          nodeId,
          node: affineGeometryRecord(
            rotatedAffine,
            {
              ...rotatedMatrix,
              m02: rotatedMatrix.m02 + (nextCenterX - rotatedCenterX),
              m12: rotatedMatrix.m12 + (nextCenterY - rotatedCenterY),
            },
            rotatedWidth,
            rotatedHeight,
            options,
          ),
        }];
      }
    }
    const nextRotation = nextRotationForRecord(source, delta);
    const customRotated = rotateRecord?.(source, nextRotation) || null;
    if (customRotated) {
      const customRotatedCenter = centerForRecord?.(customRotated) || null;
      const rotatedCenterX = Number.isFinite(Number(customRotatedCenter?.x))
        ? Number(customRotatedCenter.x)
        : finiteMetric(customRotated.x) + (Math.max(finiteMetric(customRotated.width, width), 0.01) * 0.5);
      const rotatedCenterY = Number.isFinite(Number(customRotatedCenter?.y))
        ? Number(customRotatedCenter.y)
        : finiteMetric(customRotated.y) + (Math.max(finiteMetric(customRotated.height, height), 0.01) * 0.5);
      const translateX = nextCenterX - rotatedCenterX;
      const translateY = nextCenterY - rotatedCenterY;
      const next = {
        ...customRotated,
        x: rounded(finiteMetric(customRotated.x) + translateX, options.roundMetric),
        y: rounded(finiteMetric(customRotated.y) + translateY, options.roundMetric),
      };
      if (customRotated.absoluteTransform && typeof customRotated.absoluteTransform === 'object') {
        next.absoluteTransform = {
          ...customRotated.absoluteTransform,
          m02: rounded(finiteMetric(customRotated.absoluteTransform.m02, customRotated.x) + translateX, options.roundMetric),
          m12: rounded(finiteMetric(customRotated.absoluteTransform.m12, customRotated.y) + translateY, options.roundMetric),
        };
      }
      return [{ nodeId, node: next }];
    }
    return [{
      nodeId,
      node: {
        ...source,
        x: rounded(nextCenterX - (width / 2), options.roundMetric),
        y: rounded(nextCenterY - (height / 2), options.roundMetric),
        rotation: nextRotation,
      },
    }];
  });
}
