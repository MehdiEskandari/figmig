const finite = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

export function normalizedPrototypeConnectionRect(rect) {
  const x = finite(rect?.x);
  const y = finite(rect?.y);
  const width = Math.max(finite(rect?.width ?? rect?.w, 0), 0);
  const height = Math.max(finite(rect?.height ?? rect?.h, 0), 0);
  return {
    x,
    y,
    width,
    height,
    right: x + width,
    bottom: y + height,
    centerX: x + (width / 2),
    centerY: y + (height / 2),
  };
}

function horizontalAnchors(source, target) {
  if (target.centerX < source.centerX) {
    return {
      axis: 'horizontal',
      source: { x: source.x, y: source.centerY, side: 'left', normalX: -1, normalY: 0 },
      target: { x: target.right, y: target.centerY, side: 'right', normalX: 1, normalY: 0 },
    };
  }
  return {
    axis: 'horizontal',
    source: { x: source.right, y: source.centerY, side: 'right', normalX: 1, normalY: 0 },
    target: { x: target.x, y: target.centerY, side: 'left', normalX: -1, normalY: 0 },
  };
}

function verticalAnchors(source, target) {
  if (target.centerY < source.centerY) {
    return {
      axis: 'vertical',
      source: { x: source.centerX, y: source.y, side: 'top', normalX: 0, normalY: -1 },
      target: { x: target.centerX, y: target.bottom, side: 'bottom', normalX: 0, normalY: 1 },
    };
  }
  return {
    axis: 'vertical',
    source: { x: source.centerX, y: source.bottom, side: 'bottom', normalX: 0, normalY: 1 },
    target: { x: target.centerX, y: target.y, side: 'top', normalX: 0, normalY: -1 },
  };
}

export function prototypeConnectionAnchors(sourceRect, targetRect) {
  const source = normalizedPrototypeConnectionRect(sourceRect);
  const target = normalizedPrototypeConnectionRect(targetRect);
  const horizontalGap = Math.max(
    target.x - source.right,
    source.x - target.right,
    0,
  );
  const verticalGap = Math.max(
    target.y - source.bottom,
    source.y - target.bottom,
    0,
  );

  if (horizontalGap || verticalGap) {
    return horizontalGap >= verticalGap
      ? horizontalAnchors(source, target)
      : verticalAnchors(source, target);
  }

  const centerDeltaX = Math.abs(target.centerX - source.centerX);
  const centerDeltaY = Math.abs(target.centerY - source.centerY);
  return centerDeltaX >= centerDeltaY
    ? horizontalAnchors(source, target)
    : verticalAnchors(source, target);
}

export function prototypeConnectionGeometryWithReciprocalLane(connection, options = {}) {
  if (!connection || options.reciprocal !== true || connection.axis !== 'horizontal') {
    return connection;
  }
  const laneOffset = Math.max(finite(options.laneOffset, 14), 0);
  return {
    ...connection,
    source: {
      ...connection.source,
      y: finite(connection.source?.y) + laneOffset,
    },
    target: { ...connection.target },
  };
}

const rounded = (value) => Math.round(finite(value) * 1000) / 1000;

export function prototypeConnectionPathData(connection, options = {}) {
  const source = connection?.source;
  const target = connection?.target;
  if (!source || !target) return '';
  const sx = finite(source.x);
  const sy = finite(source.y);
  const tx = finite(target.x);
  const ty = finite(target.y);
  const dx = tx - sx;
  const dy = ty - sy;
  const straightTolerance = Math.max(finite(options.straightTolerance, 0.5), 0);
  const axis = connection.axis === 'vertical' ? 'vertical' : 'horizontal';
  if (
    (axis === 'horizontal' && Math.abs(dy) <= straightTolerance)
    || (axis === 'vertical' && Math.abs(dx) <= straightTolerance)
  ) {
    return `M ${rounded(sx)} ${rounded(sy)} L ${rounded(tx)} ${rounded(ty)}`;
  }
  const distance = axis === 'horizontal' ? Math.abs(dx) : Math.abs(dy);
  const bend = Math.min(Math.max(distance * 0.5, 24), 120);
  const c1x = sx + (finite(source.normalX) * bend);
  const c1y = sy + (finite(source.normalY) * bend);
  const c2x = tx + (finite(target.normalX) * bend);
  const c2y = ty + (finite(target.normalY) * bend);
  return [
    `M ${rounded(sx)} ${rounded(sy)}`,
    `C ${rounded(c1x)} ${rounded(c1y)}`,
    `${rounded(c2x)} ${rounded(c2y)}`,
    `${rounded(tx)} ${rounded(ty)}`,
  ].join(' ');
}

export function prototypeConnectionArrowPathData(targetAnchor, size = 8) {
  if (!targetAnchor) return '';
  const x = finite(targetAnchor.x);
  const y = finite(targetAnchor.y);
  const nx = finite(targetAnchor.normalX);
  const ny = finite(targetAnchor.normalY);
  const safeSize = Math.max(finite(size, 8), 1);
  const tailX = x + (nx * safeSize);
  const tailY = y + (ny * safeSize);
  const perpendicularX = -ny * safeSize * 0.62;
  const perpendicularY = nx * safeSize * 0.62;
  return [
    `M ${rounded(tailX + perpendicularX)} ${rounded(tailY + perpendicularY)}`,
    `L ${rounded(x)} ${rounded(y)}`,
    `L ${rounded(tailX - perpendicularX)} ${rounded(tailY - perpendicularY)}`,
  ].join(' ');
}

export function prototypeConnectionBoundaryArrowAnchor(connection, boundaryRect, options = {}) {
  const source = connection?.source;
  const target = connection?.target;
  if (!source || !target || !boundaryRect) return null;
  const boundary = normalizedPrototypeConnectionRect(boundaryRect);
  const sx = finite(source.x);
  const sy = finite(source.y);
  const tx = finite(target.x);
  const ty = finite(target.y);
  const tolerance = Math.max(finite(options.straightTolerance, 0.5), 0);
  const sourceInside = (
    sx >= boundary.x - tolerance
    && sx <= boundary.right + tolerance
    && sy >= boundary.y - tolerance
    && sy <= boundary.bottom + tolerance
  );
  if (!sourceInside) return null;

  if (connection.axis === 'horizontal' && Math.abs(ty - sy) <= tolerance) {
    if (tx < boundary.x - tolerance && sx >= boundary.x - tolerance) {
      return {
        x: boundary.x,
        y: sy,
        side: 'left',
        normalX: 1,
        normalY: 0,
      };
    }
    if (tx > boundary.right + tolerance && sx <= boundary.right + tolerance) {
      return {
        x: boundary.right,
        y: sy,
        side: 'right',
        normalX: -1,
        normalY: 0,
      };
    }
  }

  if (connection.axis === 'vertical' && Math.abs(tx - sx) <= tolerance) {
    if (ty < boundary.y - tolerance && sy >= boundary.y - tolerance) {
      return {
        x: sx,
        y: boundary.y,
        side: 'top',
        normalX: 0,
        normalY: 1,
      };
    }
    if (ty > boundary.bottom + tolerance && sy <= boundary.bottom + tolerance) {
      return {
        x: sx,
        y: boundary.bottom,
        side: 'bottom',
        normalX: 0,
        normalY: -1,
      };
    }
  }

  return null;
}

export function prototypeConnectionActionPaintsOnCanvas(sourceNode, action) {
  const sourceType = String(sourceNode?.type || '').toUpperCase();
  const navigationType = String(action?.navigationType || '').toUpperCase();
  return !(sourceType === 'INSTANCE' && navigationType === 'SWAP_STATE');
}

export function prototypeIncidentConnectionEntries(
  connections,
  selectedRootId,
  selectedNodeIds,
) {
  const rootId = String(selectedRootId || '');
  const selectedIds = new Set(
    Array.from(selectedNodeIds || [], (nodeId) => String(nodeId || '')).filter(Boolean),
  );
  if (rootId) {
    selectedIds.add(rootId);
  }
  const seen = new Set();
  const ordered = [];
  for (const connection of Array.isArray(connections) ? connections : []) {
    const sourceId = String(connection?.sourceId || '');
    const destinationId = String(connection?.destinationId || '');
    const interactionId = String(connection?.interactionId || '');
    const actionIndex = Number(connection?.actionIndex);
    const sourceSelected = selectedIds.has(sourceId);
    const destinationSelected = selectedIds.has(destinationId);
    if (!sourceId || !destinationId || (!sourceSelected && !destinationSelected)) {
      continue;
    }
    const key = `${sourceId}\u0000${interactionId}\u0000${actionIndex}\u0000${destinationId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const entry = {
      ...connection,
      relationship: sourceSelected
        ? sourceId === rootId
          ? 'selected-source'
          : 'descendant-source'
        : 'incoming',
    };
    ordered.push(entry);
  }
  // Figma resolves overlapping incident noodles from the first source in
  // document order. SVG resolves pointer hits from the last painted element,
  // so paint the stable source sequence in reverse.
  return ordered.reverse();
}

export function prototypeConnectionDraft(sourceAnchor, pointer) {
  const targetX = finite(pointer?.x, finite(sourceAnchor?.x));
  const targetY = finite(pointer?.y, finite(sourceAnchor?.y));
  const dx = targetX - finite(sourceAnchor?.x);
  const dy = targetY - finite(sourceAnchor?.y);
  const axis = Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
  const target = axis === 'horizontal'
    ? {
        x: targetX,
        y: targetY,
        side: dx < 0 ? 'right' : 'left',
        normalX: dx < 0 ? 1 : -1,
        normalY: 0,
      }
    : {
        x: targetX,
        y: targetY,
        side: dy < 0 ? 'bottom' : 'top',
        normalX: 0,
        normalY: dy < 0 ? 1 : -1,
      };
  return { axis, source: sourceAnchor, target };
}
