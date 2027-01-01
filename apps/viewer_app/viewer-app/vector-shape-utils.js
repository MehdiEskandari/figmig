export function createVectorShapeMetadataUtils({
  nearlyEqualMetric = defaultNearlyEqualMetric,
} = {}) {
  function hasVectorData(node) {
    return !!((node?.vectorPaths || []).length || (node?.strokeVectorPaths || []).length);
  }

  function nodeHasExplicitCornerGeometry(node) {
    if (!node) {
      return false;
    }
    if (typeof node.cornerRadius === 'number' && Number.isFinite(node.cornerRadius)) {
      return true;
    }
    const cornerRadii = node.cornerRadii || {};
    return ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].some((key) =>
      typeof cornerRadii[key] === 'number' && Number.isFinite(cornerRadii[key])
    );
  }

  function vectorPathTokens(svgPath) {
    return String(svgPath || '').match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
  }

  function vectorShapeTolerance(width, height) {
    return Math.max(0.1, Math.min(Math.max(width || 0, 0), Math.max(height || 0, 0)) * 0.03);
  }

  function cornerGeometryLooksLikeEllipse(width, height, cornerRadii = {}) {
    const safeWidth = Math.max(Number(width) || 0, 0);
    const safeHeight = Math.max(Number(height) || 0, 0);
    if (!(safeWidth > 0 && safeHeight > 0)) {
      return false;
    }
    const tolerance = vectorShapeTolerance(safeWidth, safeHeight);
    if (!nearlyEqualMetric(safeWidth, safeHeight, tolerance)) {
      return false;
    }
    const minSide = Math.min(safeWidth, safeHeight);
    return ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].every((key) =>
      Math.max(Number(cornerRadii?.[key]) || 0, 0) >= minSide * 0.49
    );
  }

  function vectorPathLooksLikeLiteralRect(svgPath, width, height) {
    const tokens = vectorPathTokens(svgPath);
    if (tokens.length !== 14) {
      return false;
    }
    const signature = tokens.filter((token) => /^[A-Za-z]$/.test(token)).join(' ');
    if (signature !== 'M L L L L Z') {
      return false;
    }
    const values = tokens.filter((token) => !/^[A-Za-z]$/.test(token)).map(Number);
    if (values.length !== 10) {
      return false;
    }
    const tolerance = vectorShapeTolerance(width, height);
    return (
      nearlyEqualMetric(values[0], 0, tolerance) &&
      nearlyEqualMetric(values[1], 0, tolerance) &&
      nearlyEqualMetric(values[2], width, tolerance) &&
      nearlyEqualMetric(values[3], 0, tolerance) &&
      nearlyEqualMetric(values[4], width, tolerance) &&
      nearlyEqualMetric(values[5], height, tolerance) &&
      nearlyEqualMetric(values[6], 0, tolerance) &&
      nearlyEqualMetric(values[7], height, tolerance) &&
      nearlyEqualMetric(values[8], 0, tolerance) &&
      nearlyEqualMetric(values[9], 0, tolerance)
    );
  }

  function vectorPathLooksLikeEllipse(svgPath, width, height) {
    const tokens = vectorPathTokens(svgPath);
    if (tokens.length !== 28) {
      return false;
    }
    const signature = tokens.filter((token) => /^[A-Za-z]$/.test(token)).join(' ');
    if (signature !== 'M C C C C Z') {
      return false;
    }
    const values = tokens.filter((token) => !/^[A-Za-z]$/.test(token)).map(Number);
    if (values.length !== 22) {
      return false;
    }
    const tolerance = vectorShapeTolerance(width, height);
    const midX = width * 0.5;
    const midY = height * 0.5;
    return (
      nearlyEqualMetric(values[0], 0, tolerance) &&
      nearlyEqualMetric(values[1], midY, tolerance) &&
      nearlyEqualMetric(values[6], midX, tolerance) &&
      nearlyEqualMetric(values[7], 0, tolerance) &&
      nearlyEqualMetric(values[12], width, tolerance) &&
      nearlyEqualMetric(values[13], midY, tolerance) &&
      nearlyEqualMetric(values[18], midX, tolerance) &&
      nearlyEqualMetric(values[19], height, tolerance) &&
      nearlyEqualMetric(values[20], 0, tolerance) &&
      nearlyEqualMetric(values[21], midY, tolerance)
    );
  }

  function vectorPathLooksLikeRoundedRect(svgPath, width, height) {
    const tokens = vectorPathTokens(svgPath);
    if (tokens.length !== 44) {
      return false;
    }
    const signature = tokens.filter((token) => /^[A-Za-z]$/.test(token)).join(' ');
    if (signature !== 'M C L C L C L C L Z') {
      return false;
    }
    const values = tokens.filter((token) => !/^[A-Za-z]$/.test(token)).map(Number);
    if (values.length !== 34) {
      return false;
    }
    const tolerance = vectorShapeTolerance(width, height);
    const radius = values[1];
    return (
      nearlyEqualMetric(values[0], 0, tolerance) &&
      nearlyEqualMetric(values[1], radius, tolerance) &&
      nearlyEqualMetric(values[2], 0, tolerance) &&
      nearlyEqualMetric(values[6], radius, tolerance) &&
      nearlyEqualMetric(values[7], 0, tolerance) &&
      nearlyEqualMetric(values[8], width - radius, tolerance) &&
      nearlyEqualMetric(values[9], 0, tolerance) &&
      nearlyEqualMetric(values[14], width, tolerance) &&
      nearlyEqualMetric(values[15], radius, tolerance) &&
      nearlyEqualMetric(values[16], width, tolerance) &&
      nearlyEqualMetric(values[17], height - radius, tolerance) &&
      nearlyEqualMetric(values[22], width - radius, tolerance) &&
      nearlyEqualMetric(values[23], height, tolerance) &&
      nearlyEqualMetric(values[24], width - radius, tolerance) &&
      nearlyEqualMetric(values[25], height, tolerance) &&
      nearlyEqualMetric(values[30], 0, tolerance) &&
      nearlyEqualMetric(values[31], height - radius, tolerance) &&
      nearlyEqualMetric(values[32], 0, tolerance) &&
      nearlyEqualMetric(values[33], radius, tolerance)
    );
  }

  return {
    hasVectorData,
    nodeHasExplicitCornerGeometry,
    vectorPathTokens,
    vectorShapeTolerance,
    cornerGeometryLooksLikeEllipse,
    vectorPathLooksLikeLiteralRect,
    vectorPathLooksLikeEllipse,
    vectorPathLooksLikeRoundedRect,
  };
}

function defaultNearlyEqualMetric(left, right, tolerance = 0.25) {
  return Math.abs((Number(left) || 0) - (Number(right) || 0)) <= tolerance;
}
