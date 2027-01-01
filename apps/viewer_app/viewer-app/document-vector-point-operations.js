function finitePoint(point, fallback = { x: 0, y: 0 }) {
  const x = Number(point?.x);
  const y = Number(point?.y);
  return {
    x: Number.isFinite(x) ? x : Number(fallback.x) || 0,
    y: Number.isFinite(y) ? y : Number(fallback.y) || 0,
  };
}

function clonePoint(point) {
  return point ? finitePoint(point) : null;
}

function cloneAnchor(anchor) {
  return anchor ? {
    ...anchor,
    controlIn: clonePoint(anchor.controlIn),
    controlOut: clonePoint(anchor.controlOut),
    anchorHandleIndices: Array.isArray(anchor.anchorHandleIndices)
      ? anchor.anchorHandleIndices.slice()
      : [],
  } : null;
}

function samePoint(left, right, epsilon = 0.001) {
  return !!(
    left && right &&
    Math.abs((Number(left.x) || 0) - (Number(right.x) || 0)) <= epsilon &&
    Math.abs((Number(left.y) || 0) - (Number(right.y) || 0)) <= epsilon
  );
}

function lerpPoint(left, right, amount) {
  const a = finitePoint(left);
  const b = finitePoint(right);
  const t = Math.max(0, Math.min(Number(amount) || 0, 1));
  return {
    x: a.x + ((b.x - a.x) * t),
    y: a.y + ((b.y - a.y) * t),
  };
}

function handleIndexFor(geometry, segmentIndex, pointKey) {
  return (geometry?.handles || []).findIndex((handle) => (
    handle?.segmentIndex === segmentIndex && handle?.pointKey === pointKey
  ));
}

export function editableVectorAnchorModel(geometry) {
  const segments = Array.isArray(geometry?.segments) ? geometry.segments : [];
  const anchors = [];
  const handleToAnchor = new Map();
  const segmentToAnchors = new Map();
  let currentAnchorIndex = -1;
  let currentSubpathStartAnchorIndex = -1;
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
    const segment = segments[segmentIndex];
    if (!segment) continue;
    if (segment.command === 'Z' && currentAnchorIndex >= 0 && currentSubpathStartAnchorIndex >= 0) {
      segmentToAnchors.set(segmentIndex, {
        startAnchorIndex: currentAnchorIndex,
        endAnchorIndex: currentSubpathStartAnchorIndex,
      });
      continue;
    }
    if (segment.command === 'M') {
      const handleIndex = handleIndexFor(geometry, segmentIndex, 'end');
      currentAnchorIndex = anchors.length;
      currentSubpathStartAnchorIndex = currentAnchorIndex;
      anchors.push({
        ...clonePoint(segment.end),
        controlIn: null,
        controlOut: null,
        anchorHandleIndices: handleIndex >= 0 ? [handleIndex] : [],
        controlInHandleIndex: -1,
        controlOutHandleIndex: -1,
      });
      if (handleIndex >= 0) handleToAnchor.set(handleIndex, currentAnchorIndex);
      continue;
    }
    if (!['L', 'C', 'Q'].includes(segment.command) || currentAnchorIndex < 0) continue;
    const startAnchorIndex = currentAnchorIndex;
    const startAnchor = anchors[startAnchorIndex];
    const endHandleIndex = handleIndexFor(geometry, segmentIndex, 'end');
    if (segment.command === 'C') {
      const controlOutHandleIndex = handleIndexFor(geometry, segmentIndex, 'control1');
      startAnchor.controlOut = clonePoint(segment.control1);
      startAnchor.controlOutHandleIndex = controlOutHandleIndex;
      if (controlOutHandleIndex >= 0) handleToAnchor.set(controlOutHandleIndex, startAnchorIndex);
    } else if (segment.command === 'Q') {
      const controlHandleIndex = handleIndexFor(geometry, segmentIndex, 'control');
      startAnchor.controlOut = lerpPoint(segment.start || startAnchor, segment.control, 2 / 3);
      startAnchor.controlOutHandleIndex = controlHandleIndex;
      if (controlHandleIndex >= 0) handleToAnchor.set(controlHandleIndex, startAnchorIndex);
    }
    currentAnchorIndex = anchors.length;
    const nextAnchor = {
      ...clonePoint(segment.end),
      controlIn: segment.command === 'C'
        ? clonePoint(segment.control2)
        : segment.command === 'Q'
          ? lerpPoint(segment.end, segment.control, 2 / 3)
          : null,
      controlOut: null,
      anchorHandleIndices: endHandleIndex >= 0 ? [endHandleIndex] : [],
      controlInHandleIndex: segment.command === 'C'
        ? handleIndexFor(geometry, segmentIndex, 'control2')
        : -1,
      controlOutHandleIndex: -1,
    };
    anchors.push(nextAnchor);
    if (endHandleIndex >= 0) handleToAnchor.set(endHandleIndex, currentAnchorIndex);
    if (nextAnchor.controlInHandleIndex >= 0) {
      handleToAnchor.set(nextAnchor.controlInHandleIndex, currentAnchorIndex);
    }
    segmentToAnchors.set(segmentIndex, {
      startAnchorIndex,
      endAnchorIndex: currentAnchorIndex,
    });
  }
  const closed = geometry?.closed === true;
  if (closed && geometry?.compound !== true && anchors.length > 1 && samePoint(anchors[0], anchors[anchors.length - 1])) {
    const duplicateIndex = anchors.length - 1;
    const duplicate = anchors[duplicateIndex];
    const first = anchors[0];
    first.controlIn = clonePoint(duplicate.controlIn);
    first.controlInHandleIndex = duplicate.controlInHandleIndex;
    first.anchorHandleIndices.push(...duplicate.anchorHandleIndices);
    [...duplicate.anchorHandleIndices, duplicate.controlInHandleIndex]
      .filter((index) => index >= 0)
      .forEach((index) => handleToAnchor.set(index, 0));
    anchors.pop();
    segmentToAnchors.forEach((value, segmentIndex) => {
      if (value.endAnchorIndex === duplicateIndex) {
        segmentToAnchors.set(segmentIndex, { ...value, endAnchorIndex: 0 });
      }
    });
  }
  return { anchors, closed, handleToAnchor, segmentToAnchors };
}

function pointToken(point) {
  const value = finitePoint(point);
  return `${Number(value.x.toFixed(4))} ${Number(value.y.toFixed(4))}`;
}

export function editableVectorPathFromAnchors(anchors, closed = false) {
  if (!Array.isArray(anchors) || anchors.length < 2) return '';
  const parts = [`M ${pointToken(anchors[0])}`];
  const appendSegment = (start, end) => {
    if (start?.controlOut || end?.controlIn) {
      parts.push(`C ${pointToken(start?.controlOut || start)} ${pointToken(end?.controlIn || end)} ${pointToken(end)}`);
    } else {
      parts.push(`L ${pointToken(end)}`);
    }
  };
  for (let index = 1; index < anchors.length; index += 1) {
    appendSegment(anchors[index - 1], anchors[index]);
  }
  if (closed) {
    const last = anchors[anchors.length - 1];
    const first = anchors[0];
    if (last?.controlOut || first?.controlIn) appendSegment(last, first);
    parts.push('Z');
  }
  return parts.join(' ');
}

export function editableVectorAnchorHandleIndices(geometry) {
  const model = editableVectorAnchorModel(geometry);
  return model.anchors.map((anchor) => anchor.anchorHandleIndices[0]).filter((index) => index >= 0);
}

export function visibleEditableVectorPointIndices(geometry, selectedHandleIndices = []) {
  const handles = Array.isArray(geometry?.handles) ? geometry.handles : [];
  const model = editableVectorAnchorModel(geometry);
  const selectedAnchorOrdinals = new Set();
  for (const rawIndex of selectedHandleIndices || []) {
    const ordinal = model.handleToAnchor.get(Number(rawIndex));
    if (Number.isInteger(ordinal)) selectedAnchorOrdinals.add(ordinal);
  }
  const visible = new Set();
  handles.forEach((handle, handleIndex) => {
    if (handle?.kind === 'anchor') {
      visible.add(handleIndex);
      return;
    }
    const ordinal = model.handleToAnchor.get(handleIndex);
    if (Number.isInteger(ordinal) && selectedAnchorOrdinals.has(ordinal)) {
      visible.add(handleIndex);
    }
  });
  return visible;
}

export function joinEditableVectorSelection(geometry, selectedHandleIndices, options = {}) {
  const model = editableVectorAnchorModel(geometry);
  if (model.closed || model.anchors.length < 2) return null;
  const selectedAnchors = new Set();
  for (const rawIndex of selectedHandleIndices || []) {
    const handleIndex = Number(rawIndex);
    const handle = geometry?.handles?.[handleIndex];
    const anchorIndex = model.handleToAnchor.get(handleIndex);
    if (handle?.kind === 'anchor' && Number.isInteger(anchorIndex)) {
      selectedAnchors.add(anchorIndex);
    }
  }
  const lastIndex = model.anchors.length - 1;
  if (selectedAnchors.size !== 2 || !selectedAnchors.has(0) || !selectedAnchors.has(lastIndex)) {
    return null;
  }
  const anchors = model.anchors.map(cloneAnchor);
  const first = anchors[0];
  const last = anchors[lastIndex];
  if (options.smooth === true && anchors.length >= 3) {
    const previous = anchors[lastIndex - 1];
    const next = anchors[1];
    const seamLength = Math.max(Math.hypot(first.x - last.x, first.y - last.y), 0.001);
    const lastTangentX = first.x - previous.x;
    const lastTangentY = first.y - previous.y;
    const lastTangentLength = Math.max(Math.hypot(lastTangentX, lastTangentY), 0.001);
    const firstTangentX = next.x - last.x;
    const firstTangentY = next.y - last.y;
    const firstTangentLength = Math.max(Math.hypot(firstTangentX, firstTangentY), 0.001);
    const lastHandleLength = Math.min(
      Math.hypot(last.x - previous.x, last.y - previous.y),
      seamLength,
    ) / 3;
    const firstHandleLength = Math.min(
      Math.hypot(next.x - first.x, next.y - first.y),
      seamLength,
    ) / 3;
    last.controlOut = {
      x: last.x + ((lastTangentX / lastTangentLength) * lastHandleLength),
      y: last.y + ((lastTangentY / lastTangentLength) * lastHandleLength),
    };
    first.controlIn = {
      x: first.x - ((firstTangentX / firstTangentLength) * firstHandleLength),
      y: first.y - ((firstTangentY / firstTangentLength) * firstHandleLength),
    };
  } else {
    last.controlOut = null;
    first.controlIn = null;
  }
  return {
    path: editableVectorPathFromAnchors(anchors, true),
    anchors,
  };
}

export function insertEditableVectorAnchor(geometry, segmentIndex, amount = 0.5) {
  const model = editableVectorAnchorModel(geometry);
  const relation = model.segmentToAnchors.get(Number(segmentIndex));
  if (!relation || model.anchors.length < 2) return null;
  const t = Math.max(0.001, Math.min(Number(amount) || 0.5, 0.999));
  const startIndex = relation.startAnchorIndex;
  const endIndex = relation.endAnchorIndex;
  const start = model.anchors[startIndex];
  const end = model.anchors[endIndex];
  if (!start || !end) return null;
  const p0 = finitePoint(start);
  const p1 = finitePoint(start.controlOut || start);
  const p2 = finitePoint(end.controlIn || end);
  const p3 = finitePoint(end);
  const curve = !!(start.controlOut || end.controlIn);
  const q0 = lerpPoint(p0, p1, t);
  const q1 = lerpPoint(p1, p2, t);
  const q2 = lerpPoint(p2, p3, t);
  const r0 = lerpPoint(q0, q1, t);
  const r1 = lerpPoint(q1, q2, t);
  const point = curve ? lerpPoint(r0, r1, t) : lerpPoint(p0, p3, t);
  const inserted = {
    ...point,
    controlIn: curve ? r0 : null,
    controlOut: curve ? r1 : null,
    anchorHandleIndices: [],
    controlInHandleIndex: -1,
    controlOutHandleIndex: -1,
  };
  if (curve) {
    start.controlOut = q0;
    end.controlIn = q2;
  }
  const insertIndex = endIndex === 0 ? model.anchors.length : endIndex;
  model.anchors.splice(insertIndex, 0, inserted);
  return {
    path: editableVectorPathFromAnchors(model.anchors, model.closed),
    selectedAnchorOrdinal: insertIndex,
    point: { x: point.x, y: point.y },
    anchors: model.anchors.map(cloneAnchor),
  };
}

export function bendEditableVectorSegment(geometry, segmentIndex, amount = 0.5, targetPoint = null) {
  const insertion = insertEditableVectorAnchor(geometry, segmentIndex, amount);
  const anchors = insertion?.anchors?.map(cloneAnchor) || [];
  const insertedIndex = Number(insertion?.selectedAnchorOrdinal);
  const inserted = anchors[insertedIndex];
  if (!inserted || anchors.length < 3) return null;

  const previousIndex = insertedIndex > 0
    ? insertedIndex - 1
    : (geometry?.closed === true ? anchors.length - 1 : -1);
  const nextIndex = insertedIndex < anchors.length - 1
    ? insertedIndex + 1
    : (geometry?.closed === true ? 0 : -1);
  const previous = previousIndex >= 0 ? anchors[previousIndex] : null;
  const next = nextIndex >= 0 ? anchors[nextIndex] : null;
  if (!previous || !next) return null;

  const original = finitePoint(inserted);
  const target = finitePoint(targetPoint, original);
  const deltaX = target.x - original.x;
  const deltaY = target.y - original.y;
  if (inserted.controlIn || inserted.controlOut) {
    if (inserted.controlIn) {
      inserted.controlIn = {
        x: inserted.controlIn.x + deltaX,
        y: inserted.controlIn.y + deltaY,
      };
    }
    if (inserted.controlOut) {
      inserted.controlOut = {
        x: inserted.controlOut.x + deltaX,
        y: inserted.controlOut.y + deltaY,
      };
    }
  } else {
    const tangentX = (Number(next.x) || 0) - (Number(previous.x) || 0);
    const tangentY = (Number(next.y) || 0) - (Number(previous.y) || 0);
    const tangentLength = Math.max(Math.hypot(tangentX, tangentY), 0.0001);
    const incomingLength = Math.hypot(original.x - (Number(previous.x) || 0), original.y - (Number(previous.y) || 0));
    const outgoingLength = Math.hypot((Number(next.x) || 0) - original.x, (Number(next.y) || 0) - original.y);
    const handleLength = Math.max(Math.min(incomingLength, outgoingLength) * 0.45, 0.01);
    const unitX = tangentX / tangentLength;
    const unitY = tangentY / tangentLength;
    inserted.controlIn = {
      x: target.x - (unitX * handleLength),
      y: target.y - (unitY * handleLength),
    };
    inserted.controlOut = {
      x: target.x + (unitX * handleLength),
      y: target.y + (unitY * handleLength),
    };
  }
  inserted.x = target.x;
  inserted.y = target.y;
  return {
    path: editableVectorPathFromAnchors(anchors, geometry?.closed === true),
    selectedAnchorOrdinal: insertedIndex,
    point: { x: target.x, y: target.y },
    anchors,
  };
}

export function cutEditableVectorSegment(geometry, segmentIndex, amount = 0.5) {
  const insertion = insertEditableVectorAnchor(geometry, segmentIndex, amount);
  const anchors = insertion?.anchors?.map(cloneAnchor) || [];
  const insertedIndex = Number(insertion?.selectedAnchorOrdinal);
  const inserted = anchors[insertedIndex];
  if (!inserted || anchors.length < 3) return null;

  if (geometry?.closed === true) {
    const start = { ...cloneAnchor(inserted), controlIn: null };
    const end = { ...cloneAnchor(inserted), controlOut: null };
    const opened = [
      start,
      ...anchors.slice(insertedIndex + 1).map(cloneAnchor),
      ...anchors.slice(0, insertedIndex).map(cloneAnchor),
      end,
    ];
    return {
      topology: 'open-closed-contour',
      paths: [editableVectorPathFromAnchors(opened, false)],
      selectedAnchorOrdinals: [0, opened.length - 1],
    };
  }

  const left = anchors.slice(0, insertedIndex + 1).map(cloneAnchor);
  const right = anchors.slice(insertedIndex).map(cloneAnchor);
  if (left.length < 2 || right.length < 2) return null;
  left[left.length - 1].controlOut = null;
  right[0].controlIn = null;
  return {
    topology: 'split-open-path',
    paths: [
      editableVectorPathFromAnchors(left, false),
      editableVectorPathFromAnchors(right, false),
    ],
    selectedAnchorOrdinals: [left.length - 1, 0],
  };
}

export function deleteEditableVectorAnchors(geometry, selectedHandleIndices, options = {}) {
  const model = editableVectorAnchorModel(geometry);
  const selectedAnchors = new Set();
  for (const rawIndex of selectedHandleIndices || []) {
    const handleIndex = Number(rawIndex);
    const handle = geometry?.handles?.[handleIndex];
    const anchorIndex = model.handleToAnchor.get(handleIndex);
    if (handle?.kind === 'anchor' && Number.isInteger(anchorIndex)) selectedAnchors.add(anchorIndex);
  }
  const minimum = model.closed ? 3 : 2;
  if (!selectedAnchors.size || model.anchors.length - selectedAnchors.size < minimum) return null;
  const mirrorModes = Array.isArray(options.mirrorModes)
    ? options.mirrorModes.slice(0, model.anchors.length)
    : Array(model.anchors.length).fill('NONE');
  [...selectedAnchors].sort((left, right) => right - left).forEach((index) => {
    const anchors = model.anchors;
    const removed = anchors[index];
    const previousIndex = index > 0 ? index - 1 : (model.closed ? anchors.length - 1 : -1);
    const nextIndex = index < anchors.length - 1 ? index + 1 : (model.closed ? 0 : -1);
    const previous = previousIndex >= 0 ? anchors[previousIndex] : null;
    const next = nextIndex >= 0 ? anchors[nextIndex] : null;
    if (previous && next) {
      if (options.heal === true) {
        previous.controlOut = previous.controlOut || lerpPoint(previous, removed, 2 / 3);
        next.controlIn = next.controlIn || lerpPoint(next, removed, 2 / 3);
      } else {
        previous.controlOut = null;
        next.controlIn = null;
      }
    } else if (!previous && next) {
      next.controlIn = null;
    } else if (previous && !next) {
      previous.controlOut = null;
    }
    anchors.splice(index, 1);
    mirrorModes.splice(index, 1);
  });
  return {
    path: editableVectorPathFromAnchors(model.anchors, model.closed),
    mirrorModes,
  };
}

export function mirroredEditableVectorHandleMoves(geometry, handleIndex, point, mirrorMode = 'NONE') {
  const targetIndex = Number(handleIndex);
  const target = geometry?.handles?.[targetIndex];
  const nextPoint = finitePoint(point, target);
  const moves = new Map([[targetIndex, { localX: nextPoint.x, localY: nextPoint.y }]]);
  const mode = String(mirrorMode || 'NONE').toUpperCase();
  if (!target || target.kind === 'anchor' || !['ANGLE', 'ANGLE_AND_LENGTH'].includes(mode)) return moves;
  const model = editableVectorAnchorModel(geometry);
  const anchorIndex = model.handleToAnchor.get(targetIndex);
  const anchor = model.anchors[anchorIndex];
  if (!anchor) return moves;
  const targetIsIn = anchor.controlInHandleIndex === targetIndex;
  const oppositeIndex = targetIsIn ? anchor.controlOutHandleIndex : anchor.controlInHandleIndex;
  const opposite = geometry?.handles?.[oppositeIndex];
  if (!opposite || oppositeIndex < 0) return moves;
  const dx = nextPoint.x - anchor.x;
  const dy = nextPoint.y - anchor.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.0001) return moves;
  const oppositeLength = mode === 'ANGLE_AND_LENGTH'
    ? length
    : Math.max(Math.hypot((Number(opposite.x) || 0) - anchor.x, (Number(opposite.y) || 0) - anchor.y), 0.0001);
  moves.set(oppositeIndex, {
    localX: anchor.x - ((dx / length) * oppositeLength),
    localY: anchor.y - ((dy / length) * oppositeLength),
  });
  return moves;
}

export function closestEditableVectorSegmentAmount(geometry, segmentIndex, point) {
  const model = editableVectorAnchorModel(geometry);
  const relation = model.segmentToAnchors.get(Number(segmentIndex));
  const start = relation ? model.anchors[relation.startAnchorIndex] : null;
  const end = relation ? model.anchors[relation.endAnchorIndex] : null;
  if (!start || !end) return 0.5;
  const target = finitePoint(point);
  const p0 = finitePoint(start);
  const p1 = finitePoint(start.controlOut || start);
  const p2 = finitePoint(end.controlIn || end);
  const p3 = finitePoint(end);
  const sample = (t) => {
    if (!start.controlOut && !end.controlIn) return lerpPoint(p0, p3, t);
    const q0 = lerpPoint(p0, p1, t);
    const q1 = lerpPoint(p1, p2, t);
    const q2 = lerpPoint(p2, p3, t);
    return lerpPoint(lerpPoint(q0, q1, t), lerpPoint(q1, q2, t), t);
  };
  let best = { amount: 0.5, distance: Infinity };
  for (let index = 1; index < 64; index += 1) {
    const amount = index / 64;
    const candidate = sample(amount);
    const distance = Math.hypot(candidate.x - target.x, candidate.y - target.y);
    if (distance < best.distance) best = { amount, distance };
  }
  return best.amount;
}
