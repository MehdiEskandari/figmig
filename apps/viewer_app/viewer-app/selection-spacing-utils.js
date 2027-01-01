const SPACING_EPSILON = 0.001;
const crossAxisFor = axis => axis === 'x' ? 'y' : 'x';
const sizeFor = axis => axis === 'x' ? 'width' : 'height';

function spacingRects(entries) {
  if (!Array.isArray(entries) || entries.length < 2) return null;
  const rects = entries.map((entry, index) => ({
    key: entry?.key,
    order: Number.isFinite(entry?.record?.index) ? entry.record.index : index,
    x: Number(entry?.worldRect?.x), y: Number(entry?.worldRect?.y),
    width: Number(entry?.worldRect?.width ?? entry?.worldRect?.w),
    height: Number(entry?.worldRect?.height ?? entry?.worldRect?.h),
  }));
  return rects.every(rect => [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
    && rect.width >= 0 && rect.height >= 0) ? rects : null;
}

function orderedGaps(items, axis) {
  const size = sizeFor(axis);
  return items.slice(1).map((item, index) => item[axis] - items[index][axis] - items[index][size]);
}

function spacingValue(axis, gaps) {
  const value = gaps[0];
  return { axis, value, mixed: gaps.some(gap => Math.abs(gap - value) >= SPACING_EPSILON) };
}

function gapVariance(gaps) {
  let mean = 0, variance = 0, count = 0;
  for (const gap of gaps) {
    count++;
    const delta = gap - mean;
    mean += delta / count;
    variance += delta * (gap - mean);
  }
  return variance / Math.max(count, 1);
}

function suggestedGap(gaps) {
  const frequencies = new Map();
  let total = 0;
  for (const gap of gaps) {
    total += gap;
    const key = Math.round(gap / SPACING_EPSILON);
    const bucket = frequencies.get(key) || { value: gap, count: 0 };
    bucket.count++;
    frequencies.set(key, bucket);
  }
  let winner = null, tied = false;
  for (const bucket of frequencies.values()) {
    if (!winner || bucket.count > winner.count) { winner = bucket; tied = false; }
    else if (bucket.count === winner.count) tied = true;
  }
  // A repeated gap remains authoritative. With no unique mode, native Tidy
  // proposes the integer part of the average (22.5 -> 22, 23.5 -> 23).
  return winner && winner.count > 1 && !tied ? winner.value : Math.trunc(total / gaps.length);
}

function geometryOrder(axis) {
  return (a, b) => a[axis] - b[axis] || a.order - b.order;
}

function trackGeometry(items, axis) {
  const cross = crossAxisFor(axis), crossSize = sizeFor(cross);
  let low = Infinity, high = -Infinity, size = 0;
  for (const item of items) {
    low = Math.min(low, item[cross]);
    high = Math.max(high, item[cross] + item[crossSize]);
    size = Math.max(size, item[crossSize]);
  }
  return { items: items.slice().sort(geometryOrder(axis)), center: (low + high) / 2, size,
    low: (low + high - size) / 2 };
}

function centeredTracks(rects, axis) {
  const cross = crossAxisFor(axis), crossSize = sizeFor(cross);
  const center = item => item[cross] + item[crossSize] / 2;
  const groups = [];
  for (const item of rects.slice().sort((a, b) => center(a) - center(b) || a[axis] - b[axis] || a.order - b.order)) {
    let group = groups.at(-1);
    if (!group || Math.abs(group.center - center(item)) >= SPACING_EPSILON) {
      group = { center: center(item), items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups.map(group => trackGeometry(group.items, axis));
}

// Interval partitioning keeps inference O(n log n), including a large
// selection whose projected intervals all overlap. No all-pairs scan is used.
function inferredTracks(rects, axis) {
  const cross = crossAxisFor(axis), size = sizeFor(axis), crossSize = sizeFor(cross);
  const components = [];
  for (const item of rects.slice().sort(geometryOrder(cross))) {
    let component = components.at(-1);
    if (!component || item[cross] >= component.end - SPACING_EPSILON) {
      component = { end: item[cross] + item[crossSize], items: [] };
      components.push(component);
    }
    component.end = Math.max(component.end, item[cross] + item[crossSize]);
    component.items.push(item);
  }
  const groups = [];
  const earlier = (a, b) => a.end < b.end || (a.end === b.end && a.index < b.index);
  for (const component of components) {
    const heap = [];
    const push = value => {
      heap.push(value);
      let index = heap.length - 1;
      while (index > 0) {
        const parent = (index - 1) >> 1;
        if (!earlier(heap[index], heap[parent])) break;
        [heap[index], heap[parent]] = [heap[parent], heap[index]];
        index = parent;
      }
    };
    const pop = () => {
      const first = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let index = 0;
        for (;;) {
          const left = index * 2 + 1, right = left + 1;
          let next = index;
          if (left < heap.length && earlier(heap[left], heap[next])) next = left;
          if (right < heap.length && earlier(heap[right], heap[next])) next = right;
          if (next === index) break;
          [heap[index], heap[next]] = [heap[next], heap[index]];
          index = next;
        }
      }
      return first;
    };
    for (const item of component.items.sort(geometryOrder(axis))) {
      const track = heap[0]?.end <= item[axis] + SPACING_EPSILON ? pop()
        : { index: groups.length, items: [], end: 0 };
      if (!track.items.length) groups.push(track.items);
      track.items.push(item);
      track.end = item[axis] + item[size];
      push(track);
    }
  }
  return groups.map(items => trackGeometry(items, axis));
}

function smartLayout(groups, axis) {
  if (groups.length < 2 || !groups.some(group => group.items.length > 1)) return null;
  if (groups.some(group => group.items.some((item, index) => index > 0
    && item[axis] - group.items[index - 1][axis] < SPACING_EPSILON))) return null;
  const cross = crossAxisFor(axis), size = sizeFor(axis), crossSize = sizeFor(cross);
  groups.sort((a, b) => a.center - b.center || a.items[0].order - b.items[0].order);
  const gaps = groups.flatMap(group => orderedGaps(group.items, axis));
  const crossGaps = groups.slice(1).map((group, index) => group.low - groups[index].low - groups[index].size);
  const primary = spacingValue(axis, gaps), secondary = spacingValue(cross, crossGaps);
  const anchor = groups.reduce((value, group) => Math.min(value, group.items[0][axis]), Infinity);
  const settled = !primary.mixed && !secondary.mixed && groups.every(group => (
    Math.abs(group.items[0][axis] - anchor) < SPACING_EPSILON
    && group.items.every(item => Math.abs(item[cross] + item[crossSize] / 2 - group.center) < SPACING_EPSILON)
  ));
  let primaryMinimum = -Infinity, crossMinimum = -Infinity;
  for (const group of groups) {
    for (let i = 1; i < group.items.length; i++) {
      primaryMinimum = Math.max(primaryMinimum, 1 - Math.min(group.items[i - 1][size], group.items[i][size]) / 2);
    }
  }
  for (let i = 1; i < groups.length; i++) {
    crossMinimum = Math.max(crossMinimum, 1 - Math.min(groups[i - 1].size, groups[i].size) / 2);
  }
  const defaults = settled ? { [axis]: primary.value, [cross]: secondary.value } : {
    [axis]: Math.max(suggestedGap(gaps), primaryMinimum),
    [cross]: Math.max(suggestedGap(crossGaps), crossMinimum),
  };
  return { kind: 'smart', axis, groups, anchor, settled, variance: gapVariance(gaps), defaults,
    spacings: ['x', 'y'].map(coordinate => ({ axis: coordinate, value: defaults[coordinate], mixed: !settled })) };
}

function selectionSpacingLayout(entries) {
  const rects = spacingRects(entries);
  if (!rects) return null;
  const ordered = { x: rects.slice().sort(geometryOrder('x')), y: rects.slice().sort(geometryOrder('y')) };
  const gaps = { x: orderedGaps(ordered.x, 'x'), y: orderedGaps(ordered.y, 'y') };
  const horizontal = gaps.x.every(gap => gap >= -SPACING_EPSILON);
  const vertical = gaps.y.every(gap => gap >= -SPACING_EPSILON);
  const minimum = values => values.reduce((result, value) => Math.min(result, value), Infinity);
  let axis = horizontal && (!vertical || minimum(gaps.x) <= minimum(gaps.y)) ? 'x' : vertical ? 'y' : null;
  if (!axis) {
    const same = coordinate => rects.every(rect => Math.abs(rect[coordinate] - rects[0][coordinate]) < SPACING_EPSILON);
    if (same('y') && !same('x')) axis = 'x';
    else if (same('x') && !same('y')) axis = 'y';
  }
  if (axis) return { kind: 'list', axis, items: ordered[axis], gaps: gaps[axis], spacings: [spacingValue(axis, gaps[axis])] };
  const candidates = ['x', 'y'].map(coordinate => {
    const centered = smartLayout(centeredTracks(rects, coordinate), coordinate);
    if (centered?.settled) return centered;
    // Exact-center fragments can split one irregular row into several singleton
    // tracks. Prefer the complete spatial inference until the layout settles.
    return smartLayout(inferredTracks(rects, coordinate), coordinate) || centered;
  }).filter(Boolean);
  // Native experiments choose the direction with more consistent member gaps.
  // Equal variation prefers vertical lists, including after transposition.
  candidates.sort((a, b) => Number(b.settled) - Number(a.settled) || a.variance - b.variance
    || (a.axis === b.axis ? 0 : a.axis === 'y' ? -1 : 1));
  return candidates[0] || null;
}

export function selectionSpacingValues(entries) {
  return selectionSpacingLayout(entries)?.spacings || [];
}

function movableSelection(entries) {
  return Array.isArray(entries) && entries.length >= 2
    && entries.every(entry => entry?.key && entry.movable === true)
    && new Set(entries.map(entry => entry.key)).size === entries.length;
}

function planForLayout(layout, axis) {
  if (layout.kind === 'smart') return { axis, layout, items: layout.groups.flatMap(group => group.items) };
  if (layout.axis !== axis) return null;
  return { axis, items: layout.items.map(item => ({ key: item.key, start: item[axis], size: item[sizeFor(axis)] })) };
}

// A gesture owns the initial topology and anchors, including when negative
// gaps cross members. Replanning from the current preview would swap peers.
export function createSelectionSpacingPlan(entries, axis) {
  if (!['x', 'y'].includes(axis) || !movableSelection(entries)) return null;
  const layout = selectionSpacingLayout(entries);
  return layout ? planForLayout(layout, axis) : null;
}

export function selectionSpacingTranslations(plan, entries, gap) {
  if (!plan || !Number.isFinite(gap) || !movableSelection(entries) || entries.length !== plan.items.length) return null;
  const current = new Map(entries.map(entry => [entry.key, entry]));
  if (plan.items.some(item => !current.has(item.key))) return null;
  const translations = new Map();
  if (plan.layout) {
    const { layout } = plan, axis = layout.axis, cross = crossAxisFor(axis);
    const primarySize = sizeFor(axis), crossSize = sizeFor(cross);
    const spacing = { ...layout.defaults, [plan.axis]: gap };
    let crossCursor = layout.groups[0].low;
    for (const group of layout.groups) {
      let cursor = layout.anchor;
      for (const item of group.items) {
        const entry = current.get(item.key), x = Number(entry.worldRect?.x), y = Number(entry.worldRect?.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        const desired = { [axis]: cursor, [cross]: crossCursor + (group.size - item[crossSize]) / 2 };
        translations.set(item.key, { dx: desired.x - x, dy: desired.y - y });
        cursor += item[primarySize] + spacing[axis];
      }
      crossCursor += group.size + spacing[cross];
    }
    return translations;
  }
  let cursor = plan.items[0].start;
  for (const item of plan.items) {
    const entry = current.get(item.key), start = Number(entry.worldRect?.[plan.axis]);
    if (!Number.isFinite(start)) return null;
    const delta = cursor - start;
    translations.set(item.key, { dx: plan.axis === 'x' ? delta : 0, dy: plan.axis === 'y' ? delta : 0 });
    cursor += item.size + gap;
  }
  return translations;
}

export function selectionTidyTranslations(entries) {
  if (!movableSelection(entries)) return null;
  const layout = selectionSpacingLayout(entries);
  if (!layout) return null;
  const gap = layout.kind === 'smart' ? layout.defaults[layout.axis]
    : layout.spacings[0].mixed ? suggestedGap(layout.gaps) : layout.spacings[0].value;
  return selectionSpacingTranslations(planForLayout(layout, layout.axis), entries, gap);
}
