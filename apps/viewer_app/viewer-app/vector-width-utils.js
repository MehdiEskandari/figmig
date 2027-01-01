function clamp(value, min, max) {
  return Math.max(min, Math.min(Number(value) || 0, max));
}

function cubicPoint(start, control1, control2, end, t) {
  const inverse = 1 - t;
  return {
    x: (start.x * inverse ** 3)
      + (3 * control1.x * inverse ** 2 * t)
      + (3 * control2.x * inverse * t ** 2)
      + (end.x * t ** 3),
    y: (start.y * inverse ** 3)
      + (3 * control1.y * inverse ** 2 * t)
      + (3 * control2.y * inverse * t ** 2)
      + (end.y * t ** 3),
  };
}

function cubicTangent(start, control1, control2, end, t) {
  const inverse = 1 - t;
  return {
    x: (3 * inverse ** 2 * (control1.x - start.x))
      + (6 * inverse * t * (control2.x - control1.x))
      + (3 * t ** 2 * (end.x - control2.x)),
    y: (3 * inverse ** 2 * (control1.y - start.y))
      + (6 * inverse * t * (control2.y - control1.y))
      + (3 * t ** 2 * (end.y - control2.y)),
  };
}

export function vectorPointNormalAt(points, closed, segmentIndex, tValue) {
  if (!Array.isArray(points) || points.length < 2) {
    return null;
  }
  const segmentCount = closed ? points.length : points.length - 1;
  const index = Math.max(0, Math.min(Math.round(Number(segmentIndex) || 0), segmentCount - 1));
  const start = points[index];
  const end = points[(index + 1) % points.length];
  if (!start || !end) {
    return null;
  }
  const t = clamp(tValue, 0, 1);
  const curved = !!(start.controlOut || end.controlIn);
  const control1 = start.controlOut || start;
  const control2 = end.controlIn || end;
  const point = curved
    ? cubicPoint(start, control1, control2, end, t)
    : {
        x: start.x + ((end.x - start.x) * t),
        y: start.y + ((end.y - start.y) * t),
      };
  const tangent = curved
    ? cubicTangent(start, control1, control2, end, t)
    : { x: end.x - start.x, y: end.y - start.y };
  const length = Math.hypot(tangent.x, tangent.y) || 1;
  return {
    x: point.x,
    y: point.y,
    tangentX: tangent.x / length,
    tangentY: tangent.y / length,
    normalX: tangent.y === 0 ? 0 : -tangent.y / length,
    normalY: tangent.x / length,
  };
}

export function normalizeVectorWidthControls(controls, segmentCount) {
  return (Array.isArray(controls) ? controls : [])
    .filter((control) => Number.isInteger(Number(control?.segmentIndex)))
    .map((control) => ({
      segmentIndex: Math.max(0, Math.min(Number(control.segmentIndex), Math.max(segmentCount - 1, 0))),
      t: clamp(control.t, 0.001, 0.999),
      width: Math.max(Number(control.width) || 0, 0.1),
      side: Number(control.side) < 0 ? -1 : 1,
    }));
}

function sampledPath(points, closed, curveSamples = 24, controls = []) {
  const segmentCount = closed ? points.length : points.length - 1;
  const samples = [];
  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
    const start = points[segmentIndex];
    const end = points[(segmentIndex + 1) % points.length];
    const curved = !!(start?.controlOut || end?.controlIn);
    const steps = curved ? Math.max(Math.round(curveSamples), 8) : 1;
    const tValues = [...new Set([
      ...Array.from({ length: steps + 1 }, (_, step) => step / steps),
      ...controls
        .filter((control) => control.segmentIndex === segmentIndex)
        .map((control) => clamp(control.t, 0, 1)),
    ])].sort((left, right) => left - right);
    for (const t of tValues) {
      if (segmentIndex > 0 && t === 0) {
        continue;
      }
      if (closed && segmentIndex === segmentCount - 1 && t === 1) {
        continue;
      }
      const geometry = vectorPointNormalAt(points, closed, segmentIndex, t);
      if (geometry) {
        samples.push({ ...geometry, segmentIndex, t, distance: 0, progress: 0 });
      }
    }
  }
  if (samples.length < 2) {
    return samples;
  }
  let total = 0;
  for (let index = 1; index < samples.length; index += 1) {
    total += Math.hypot(samples[index].x - samples[index - 1].x, samples[index].y - samples[index - 1].y);
    samples[index].distance = total;
  }
  if (closed) {
    total += Math.hypot(samples[0].x - samples.at(-1).x, samples[0].y - samples.at(-1).y);
  }
  for (const sample of samples) {
    sample.progress = total > 0 ? sample.distance / total : 0;
  }
  return samples;
}

function controlProgress(control, samples) {
  let best = samples[0];
  let bestDelta = Infinity;
  for (const sample of samples) {
    const segmentPenalty = sample.segmentIndex === control.segmentIndex ? 0 : 10;
    const delta = segmentPenalty + Math.abs(sample.t - control.t);
    if (delta < bestDelta) {
      best = sample;
      bestDelta = delta;
    }
  }
  return best?.progress || 0;
}

function interpolatedWidth(progress, controls, samples, closed, baseWidth) {
  if (!controls.length) {
    return baseWidth;
  }
  const knots = controls
    .map((control) => ({ progress: controlProgress(control, samples), width: control.width }))
    .sort((left, right) => left.progress - right.progress);
  if (knots[0].progress > 0) knots.unshift({ progress: 0, width: baseWidth });
  if (knots.at(-1).progress < 1) knots.push({ progress: 1, width: baseWidth });
  for (let index = 0; index < knots.length - 1; index += 1) {
    const start = knots[index];
    const end = knots[index + 1];
    if (progress >= start.progress && progress <= end.progress) {
      const span = Math.max(end.progress - start.progress, Number.EPSILON);
      const t = (progress - start.progress) / span;
      const easedT = end.width > start.width
        ? 1 - ((1 - t) ** 2)
        : end.width < start.width
          ? t ** 2
          : t;
      return start.width + ((end.width - start.width) * easedT);
    }
  }
  return baseWidth;
}

export function variableWidthOutlinePoints(points, closed, baseWidth, rawControls, options = {}) {
  const contours = variableWidthOutlineContours(points, closed, baseWidth, rawControls, options);
  if (!contours.left.length || !contours.right.length) {
    return [];
  }
  return [...contours.left, ...contours.right.toReversed()];
}

function normalizedDirection(start, end) {
  const dx = (Number(end?.x) || 0) - (Number(start?.x) || 0);
  const dy = (Number(end?.y) || 0) - (Number(start?.y) || 0);
  const length = Math.hypot(dx, dy) || 1;
  return { x: dx / length, y: dy / length };
}

function offsetSamplePoint(samples, widths, index, closed, side, miterLimit) {
  const sample = samples[index];
  const previous = index > 0 ? samples[index - 1] : (closed ? samples.at(-1) : null);
  const next = index < samples.length - 1 ? samples[index + 1] : (closed ? samples[0] : null);
  const halfWidth = Math.max(Number(widths[index]) || 0.1, 0.1) / 2;
  if (!previous || !next) {
    const tangent = normalizedDirection(previous || sample, next || sample);
    return {
      x: sample.x + (-tangent.y * halfWidth * side),
      y: sample.y + (tangent.x * halfWidth * side),
    };
  }
  const incoming = normalizedDirection(previous, sample);
  const outgoing = normalizedDirection(sample, next);
  const incomingNormal = { x: -incoming.y, y: incoming.x };
  const outgoingNormal = { x: -outgoing.y, y: outgoing.x };
  const miterX = incomingNormal.x + outgoingNormal.x;
  const miterY = incomingNormal.y + outgoingNormal.y;
  const miterMagnitude = Math.hypot(miterX, miterY);
  if (miterMagnitude <= 0.0001) {
    return {
      x: sample.x + (outgoingNormal.x * halfWidth * side),
      y: sample.y + (outgoingNormal.y * halfWidth * side),
    };
  }
  const unitMiter = { x: miterX / miterMagnitude, y: miterY / miterMagnitude };
  const projection = (unitMiter.x * outgoingNormal.x) + (unitMiter.y * outgoingNormal.y);
  const unclampedLength = Math.abs(projection) > 0.0001 ? halfWidth / projection : halfWidth;
  const limit = halfWidth * Math.max(Number(miterLimit) || 4, 1);
  const miterLength = clamp(unclampedLength, -limit, limit) * side;
  return {
    x: sample.x + (unitMiter.x * miterLength),
    y: sample.y + (unitMiter.y * miterLength),
  };
}

export function variableWidthOutlineContours(points, closed, baseWidth, rawControls, options = {}) {
  if (!Array.isArray(points) || points.length < 2) {
    return { left: [], right: [], closed: closed === true };
  }
  const segmentCount = closed ? points.length : points.length - 1;
  const controls = normalizeVectorWidthControls(rawControls, segmentCount);
  if (!controls.length) {
    return { left: [], right: [], closed: closed === true };
  }
  const samples = sampledPath(points, closed, options.curveSamples || 24, controls);
  const widths = samples.map((sample) => interpolatedWidth(
    sample.progress,
    controls,
    samples,
    closed,
    Math.max(Number(baseWidth) || 0, 0.1),
  ));
  const miterLimit = options.miterLimit || 4;
  return {
    left: samples.map((sample, index) => offsetSamplePoint(samples, widths, index, closed, 1, miterLimit)),
    right: samples.map((sample, index) => offsetSamplePoint(samples, widths, index, closed, -1, miterLimit)),
    closed: closed === true,
  };
}

export function vectorPolygonPathData(points, round = (value) => Math.round(value * 1000) / 1000) {
  if (!Array.isArray(points) || points.length < 3) {
    return '';
  }
  return `${points.map((point, index) => `${index ? 'L' : 'M'} ${round(point.x)} ${round(point.y)}`).join(' ')} Z`;
}
