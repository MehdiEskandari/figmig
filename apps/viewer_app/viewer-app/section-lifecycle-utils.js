function finiteRect(record) {
  const x = Number(record?.x);
  const y = Number(record?.y);
  const width = Number(record?.width ?? record?.w);
  const height = Number(record?.height ?? record?.h);
  if (
    !Number.isFinite(x)
    || !Number.isFinite(y)
    || !Number.isFinite(width)
    || !Number.isFinite(height)
    || width < 0
    || height < 0
  ) {
    return null;
  }
  return { x, y, width, height };
}

function lookupRecord(records, id) {
  if (!id) return null;
  if (typeof records === 'function') return records(id) || null;
  return records?.get?.(id) || null;
}

export function sectionParentAcceptsSection(parentId, pageId, records) {
  if (!parentId || !pageId) return false;
  if (parentId === pageId) return true;
  return String(lookupRecord(records, parentId)?.type || '').toUpperCase() === 'SECTION';
}

export function sectionWrapSelectionEligible(options = {}) {
  const nodes = Array.isArray(options.nodes) ? options.nodes.filter(Boolean) : [];
  if (!nodes.length) return false;
  return nodes.every((node) => (
    node?.id
    && node.id !== options.pageId
    && node.pageId === options.pageId
    && String(node.type || '').toUpperCase() !== 'SECTION'
    && sectionParentAcceptsSection(node.parentId, options.pageId, options.records)
    && !(typeof options.isEffectivelyLocked === 'function' && options.isEffectivelyLocked(node))
  ));
}

export function sectionEnclosedSiblingIds(options = {}) {
  const section = options.section;
  if (
    !section?.id
    || String(section.type || '').toUpperCase() !== 'SECTION'
    || !sectionParentAcceptsSection(section.parentId, section.pageId, options.records)
  ) {
    return [];
  }
  const sectionRect = finiteRect(
    typeof options.rectForNode === 'function'
      ? options.rectForNode(section)
      : section,
  );
  if (!sectionRect) return [];
  const tolerance = Math.max(Number(options.tolerance) || 0, 0);
  const sectionRight = sectionRect.x + sectionRect.width;
  const sectionBottom = sectionRect.y + sectionRect.height;
  return (Array.isArray(options.siblingIds) ? options.siblingIds : []).filter((id) => {
    if (!id || id === section.id) return false;
    const node = lookupRecord(options.records, id);
    if (
      !node
      || node.parentId !== section.parentId
      || node.pageId !== section.pageId
      || (typeof options.isEffectivelyLocked === 'function' && options.isEffectivelyLocked(node))
    ) {
      return false;
    }
    const rect = finiteRect(
      typeof options.rectForNode === 'function'
        ? options.rectForNode(node)
        : node,
    );
    if (!rect) return false;
    return (
      rect.x >= sectionRect.x - tolerance
      && rect.y >= sectionRect.y - tolerance
      && rect.x + rect.width <= sectionRight + tolerance
      && rect.y + rect.height <= sectionBottom + tolerance
    );
  });
}
