function id(value) {
  return String(value || '').trim();
}

function normalizedHistory(history, frameIds) {
  const allowed = new Set((frameIds || []).map(id).filter(Boolean));
  return (Array.isArray(history) ? history : [])
    .map(id)
    .filter((frameId) => frameId && (!allowed.size || allowed.has(frameId)));
}

export function prototypePresentationHistoryCursor({
  history = [],
  historyIndex = null,
  currentFrameId = '',
  frameIds = [],
} = {}) {
  const entries = normalizedHistory(history, frameIds);
  if (!entries.length) {
    return -1;
  }
  const numericIndex = Number(historyIndex);
  if (
    Number.isInteger(numericIndex)
    && numericIndex >= 0
    && numericIndex < entries.length
    && (!currentFrameId || entries[numericIndex] === id(currentFrameId))
  ) {
    return numericIndex;
  }
  const currentIndex = entries.lastIndexOf(id(currentFrameId));
  return currentIndex >= 0 ? currentIndex : entries.length - 1;
}

export function prototypePresentationAppendHistory({
  history = [],
  historyIndex = null,
  currentFrameId = '',
  destinationFrameId = '',
  frameIds = [],
} = {}) {
  const destinationId = id(destinationFrameId);
  const entries = normalizedHistory(history, frameIds);
  if (!destinationId) {
    return {
      history: entries,
      historyIndex: prototypePresentationHistoryCursor({
        history: entries,
        historyIndex,
        currentFrameId,
        frameIds,
      }),
    };
  }
  const cursor = prototypePresentationHistoryCursor({
    history: entries,
    historyIndex,
    currentFrameId,
    frameIds,
  });
  const nextHistory = entries.slice(0, Math.max(cursor + 1, 0));
  if (nextHistory.at(-1) !== destinationId) {
    nextHistory.push(destinationId);
  }
  return {
    history: nextHistory,
    historyIndex: nextHistory.length - 1,
  };
}

export function prototypePresentationNavigation({
  direction = 0,
  hasFlow = false,
  history = [],
  historyIndex = null,
  currentFrameId = '',
  frameIds = [],
} = {}) {
  const step = Math.sign(Number(direction) || 0);
  const orderedFrameIds = (frameIds || []).map(id).filter(Boolean);
  const currentId = id(currentFrameId);
  if (!step || !currentId || !orderedFrameIds.includes(currentId)) {
    return null;
  }
  if (!hasFlow) {
    const adjacentIndex = orderedFrameIds.indexOf(currentId) + step;
    if (adjacentIndex < 0 || adjacentIndex >= orderedFrameIds.length) {
      return null;
    }
    return {
      frameId: orderedFrameIds[adjacentIndex],
      historyIndex: null,
      source: 'canvas-order',
    };
  }

  const entries = normalizedHistory(history, orderedFrameIds);
  const cursor = prototypePresentationHistoryCursor({
    history: entries,
    historyIndex,
    currentFrameId: currentId,
    frameIds: orderedFrameIds,
  });
  if (step < 0) {
    return cursor > 0
      ? {
          frameId: entries[cursor - 1],
          historyIndex: cursor - 1,
          source: 'history-back',
        }
      : null;
  }
  if (cursor >= 0 && cursor < entries.length - 1) {
    return {
      frameId: entries[cursor + 1],
      historyIndex: cursor + 1,
      source: 'history-forward',
    };
  }

  const visited = new Set(entries);
  const currentOrderIndex = orderedFrameIds.indexOf(currentId);
  const adjacentUnvisited = orderedFrameIds
    .slice(currentOrderIndex + 1)
    .find((frameId) => !visited.has(frameId));
  if (adjacentUnvisited) {
    return {
      frameId: adjacentUnvisited,
      historyIndex: null,
      source: 'unvisited-adjacent',
    };
  }
  return orderedFrameIds.length > 1
    ? {
        frameId: orderedFrameIds[0],
        historyIndex: 0,
        source: 'flow-restart',
      }
    : null;
}

export function prototypePresentationFrameOrder(frames = [], { hasFlow: _hasFlow = false } = {}) {
  const entries = (Array.isArray(frames) ? frames : [])
    .map((frame, index) => ({ frame, index }));
  return entries
    .sort((left, right) => (
      (Number(left.frame?.y) || 0) - (Number(right.frame?.y) || 0)
      || (Number(left.frame?.x) || 0) - (Number(right.frame?.x) || 0)
      || left.index - right.index
    ))
    .map(({ frame }) => frame);
}
