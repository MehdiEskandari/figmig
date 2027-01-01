function finiteNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function axisMetrics(layoutMode) {
  return String(layoutMode || '').trim().toUpperCase() === 'VERTICAL'
    ? {
        primaryCoord: 'y',
        primarySize: 'height',
        counterCoord: 'x',
        counterSize: 'width',
        primaryPaddingStart: 'top',
        primaryPaddingEnd: 'bottom',
        counterPaddingStart: 'left',
        counterPaddingEnd: 'right',
      }
    : {
        primaryCoord: 'x',
        primarySize: 'width',
        counterCoord: 'y',
        counterSize: 'height',
        primaryPaddingStart: 'left',
        primaryPaddingEnd: 'right',
        counterPaddingStart: 'top',
        counterPaddingEnd: 'bottom',
      };
}

function informativeChildren(children, axis, availableSize, tolerance) {
  return (Array.isArray(children) ? children : [])
    .filter((child) => {
      const positioning = String(child?.layoutPositioning || child?.positioning || '').trim().toUpperCase();
      return child && positioning !== 'ABSOLUTE';
    })
    .map((child) => ({
      child,
      coord: finiteNumber(child[axis.coord]),
      size: Math.max(finiteNumber(child[axis.size]), 0),
    }))
    .filter((entry) => entry.size > tolerance && entry.size < availableSize - tolerance);
}

function bestAlignmentCandidate(errors, tolerance) {
  const ranked = Object.entries(errors)
    .map(([value, error]) => ({ value, error }))
    .sort((left, right) => left.error - right.error);
  if (!ranked.length || ranked[0].error > tolerance) {
    return null;
  }
  if (ranked.length > 1 && ranked[1].error - ranked[0].error <= tolerance) {
    return null;
  }
  return ranked[0].value;
}

export function inferLegacyAutoLayoutAlignment(node, children, options = {}) {
  const layoutMode = String(options.layoutMode || node?.layoutMode || node?.stackMode || '').trim().toUpperCase();
  if (!node || (layoutMode !== 'HORIZONTAL' && layoutMode !== 'VERTICAL')) {
    return { primaryAxisAlign: null, counterAxisAlign: null };
  }

  const tolerance = Math.max(finiteNumber(options.tolerance, 1), 0.1);
  const padding = options.padding || {};
  const metrics = axisMetrics(layoutMode);
  const parentPrimarySize = Math.max(finiteNumber(node[metrics.primarySize]), 0);
  const parentCounterSize = Math.max(finiteNumber(node[metrics.counterSize]), 0);
  const primaryPaddingStart = Math.max(finiteNumber(padding[metrics.primaryPaddingStart]), 0);
  const primaryPaddingEnd = Math.max(finiteNumber(padding[metrics.primaryPaddingEnd]), 0);
  const counterPaddingStart = Math.max(finiteNumber(padding[metrics.counterPaddingStart]), 0);
  const counterPaddingEnd = Math.max(finiteNumber(padding[metrics.counterPaddingEnd]), 0);
  const primaryPaddingIsValid = primaryPaddingStart + primaryPaddingEnd < parentPrimarySize;
  const counterPaddingIsValid = counterPaddingStart + counterPaddingEnd < parentCounterSize;
  const effectivePrimaryPaddingStart = primaryPaddingIsValid ? primaryPaddingStart : 0;
  const effectivePrimaryPaddingEnd = primaryPaddingIsValid ? primaryPaddingEnd : 0;
  const effectiveCounterPaddingStart = counterPaddingIsValid ? counterPaddingStart : 0;
  const effectiveCounterPaddingEnd = counterPaddingIsValid ? counterPaddingEnd : 0;
  const availablePrimary = Math.max(parentPrimarySize - effectivePrimaryPaddingStart - effectivePrimaryPaddingEnd, 0);
  const availableCounter = Math.max(parentCounterSize - effectiveCounterPaddingStart - effectiveCounterPaddingEnd, 0);
  const parentPrimaryStart = finiteNumber(node[metrics.primaryCoord]) + effectivePrimaryPaddingStart;
  const parentCounterStart = finiteNumber(node[metrics.counterCoord]) + effectiveCounterPaddingStart;
  const participants = (Array.isArray(children) ? children : [])
    .filter((child) => child && String(child.layoutPositioning || child.positioning || '').trim().toUpperCase() !== 'ABSOLUTE')
    .map((child) => ({
      child,
      primaryCoord: finiteNumber(child[metrics.primaryCoord]),
      primarySize: Math.max(finiteNumber(child[metrics.primarySize]), 0),
    }))
    .filter((entry) => entry.primarySize > tolerance)
    .sort((left, right) => left.primaryCoord - right.primaryCoord);

  let primaryAxisAlign = null;
  if (participants.length) {
    const itemSpacing = finiteNumber(options.itemSpacing, 0);
    const contentSize = participants.reduce((sum, entry) => sum + entry.primarySize, 0)
      + itemSpacing * Math.max(participants.length - 1, 0);
    const leftover = Math.max(availablePrimary - contentSize, 0);
    if (leftover > tolerance) {
      const expectedStart = {
        MIN: parentPrimaryStart,
        CENTER: parentPrimaryStart + leftover / 2,
        MAX: parentPrimaryStart + leftover,
      };
      const firstStart = participants[0].primaryCoord;
      const errors = Object.fromEntries(Object.entries(expectedStart).map(([value, expected]) => [
        value,
        Math.abs(firstStart - expected),
      ]));
      if (participants.length > 1) {
        const distributedGap = Math.max(
          (availablePrimary - participants.reduce((sum, entry) => sum + entry.primarySize, 0)) / (participants.length - 1),
          0,
        );
        let cursor = parentPrimaryStart;
        let distributedError = 0;
        participants.forEach((entry) => {
          distributedError += Math.abs(entry.primaryCoord - cursor);
          cursor += entry.primarySize + distributedGap;
        });
        errors.SPACE_BETWEEN = distributedError / participants.length;
      }
      primaryAxisAlign = bestAlignmentCandidate(errors, tolerance);
    }
  }

  let counterAxisAlign = null;
  const counterEntries = informativeChildren(children, {
    coord: metrics.counterCoord,
    size: metrics.counterSize,
  }, availableCounter, tolerance);
  if (counterEntries.length) {
    const errors = { MIN: 0, CENTER: 0, MAX: 0 };
    counterEntries.forEach((entry) => {
      const remaining = Math.max(availableCounter - entry.size, 0);
      const observed = entry.coord - parentCounterStart;
      errors.MIN += Math.abs(observed);
      errors.CENTER += Math.abs(observed - remaining / 2);
      errors.MAX += Math.abs(observed - remaining);
    });
    Object.keys(errors).forEach((key) => {
      errors[key] /= counterEntries.length;
    });
    counterAxisAlign = bestAlignmentCandidate(errors, tolerance);
  }

  return { primaryAxisAlign, counterAxisAlign };
}

export function materializeResolvedAutoLayoutAlignment(draft, resolvedAlignment = {}) {
  if (!draft || typeof draft !== 'object') {
    return draft;
  }
  const primaryAxisAlign = draft.primaryAxisAlignItems
    || draft.primaryAxisAlignment
    || resolvedAlignment.primaryAxisAlign
    || null;
  const counterAxisAlign = draft.counterAxisAlignItems
    || draft.counterAxisAlignment
    || resolvedAlignment.counterAxisAlign
    || null;
  const patch = {};
  if (primaryAxisAlign && !draft.primaryAxisAlignItems) {
    patch.primaryAxisAlignItems = primaryAxisAlign;
  }
  if (primaryAxisAlign && !draft.primaryAxisAlignment) {
    patch.primaryAxisAlignment = primaryAxisAlign;
  }
  if (counterAxisAlign && !draft.counterAxisAlignItems) {
    patch.counterAxisAlignItems = counterAxisAlign;
  }
  if (counterAxisAlign && !draft.counterAxisAlignment) {
    patch.counterAxisAlignment = counterAxisAlign;
  }
  return Object.keys(patch).length ? { ...draft, ...patch } : draft;
}
