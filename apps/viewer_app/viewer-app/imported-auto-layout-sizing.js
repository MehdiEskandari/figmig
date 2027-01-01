function directInstanceEntryMap(entries) {
  const byPath = new Map();
  for (const entry of entries || []) {
    const path = Array.isArray(entry?.path)
      ? entry.path.filter(Boolean)
      : String(entry?.pathKey || '').split('/').filter(Boolean);
    if (path.length === 1) {
      byPath.set(path[0], entry);
    }
  }
  return byPath;
}

function firstDefined(...values) {
  return values.find((value) => value !== null && typeof value !== 'undefined');
}

function finiteNumber(...values) {
  const value = firstDefined(...values);
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function pathSegmentForNode(node) {
  return String(node?.overrideKey || node?.id || '');
}

function effectiveChildField(child, overrideEntry, derivedEntry, field) {
  return firstDefined(overrideEntry?.[field], derivedEntry?.[field], child?.[field]);
}

function effectiveLayoutNumber(node, master, field, fallback = 0) {
  return finiteNumber(node?.[field], master?.[field], fallback) ?? fallback;
}

/**
 * Infer a missing imported INSTANCE Hug token only when its decoded direct
 * children prove an exact primary-axis content size. Counter-axis sizing,
 * wrapping, grids, and space-distribution remain explicit-only because an
 * equal outer size is not sufficient evidence for those contracts.
 */
export function importedInstancePrimaryAxisMatchesHugSize({
  node,
  axis,
  master,
  masterChildren,
  tolerance = 0.001,
} = {}) {
  if (
    String(node?.type || '').toUpperCase() !== 'INSTANCE'
    || !master
    || node?.symbolId !== master?.id
  ) {
    return false;
  }

  const layoutMode = String(node?.layoutMode || master?.layoutMode || '').toUpperCase();
  if (!['HORIZONTAL', 'VERTICAL'].includes(layoutMode)) {
    return false;
  }
  const primaryAxis = layoutMode === 'VERTICAL' ? 'height' : 'width';
  if (axis !== primaryAxis) {
    return false;
  }
  const distribution = String(
    node?.primaryAxisAlignItems
    || node?.primaryAxisAlignment
    || master?.primaryAxisAlignItems
    || master?.primaryAxisAlignment
    || '',
  ).toUpperCase();
  if (distribution === 'SPACE_BETWEEN') {
    return false;
  }

  const overrideByPath = directInstanceEntryMap(node.instanceOverrides);
  const derivedByPath = directInstanceEntryMap(node.instanceDerived);
  const sizes = [];
  for (const child of masterChildren || []) {
    const pathSegment = pathSegmentForNode(child);
    if (!pathSegment) {
      return false;
    }
    const overrideEntry = overrideByPath.get(pathSegment);
    const derivedEntry = derivedByPath.get(pathSegment);
    const visible = effectiveChildField(child, overrideEntry, derivedEntry, 'visible');
    if (visible === false) {
      continue;
    }
    const positioning = String(
      effectiveChildField(child, overrideEntry, derivedEntry, 'layoutPositioning')
      || effectiveChildField(child, overrideEntry, derivedEntry, 'positioning')
      || '',
    ).toUpperCase();
    if (positioning === 'ABSOLUTE') {
      continue;
    }
    const primarySizing = String(
      primaryAxis === 'height'
        ? effectiveChildField(child, overrideEntry, derivedEntry, 'layoutSizingVertical')
        : effectiveChildField(child, overrideEntry, derivedEntry, 'layoutSizingHorizontal'),
    ).toUpperCase();
    if (primarySizing === 'FILL' || primarySizing === 'FILL_CONTAINER' || primarySizing === 'STRETCH') {
      return false;
    }
    const size = finiteNumber(overrideEntry?.[primaryAxis], derivedEntry?.[primaryAxis], child?.[primaryAxis]);
    if (size === null || size < 0) {
      return false;
    }
    sizes.push(size);
  }
  if (!sizes.length) {
    return false;
  }

  const leadingPaddingField = primaryAxis === 'height' ? 'paddingTop' : 'paddingLeft';
  const trailingPaddingField = primaryAxis === 'height' ? 'paddingBottom' : 'paddingRight';
  const spacing = effectiveLayoutNumber(node, master, 'itemSpacing');
  const expectedSize = (
    sizes.reduce((sum, size) => sum + size, 0)
    + spacing * Math.max(sizes.length - 1, 0)
    + effectiveLayoutNumber(node, master, leadingPaddingField)
    + effectiveLayoutNumber(node, master, trailingPaddingField)
  );
  const actualSize = Number(node?.[primaryAxis]);
  return Number.isFinite(actualSize) && Math.abs(actualSize - expectedSize) <= tolerance;
}
