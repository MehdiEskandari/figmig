/** Shared Guide policy and GRID catalog; retained React owns its interface. */
export function layoutGuideAlignmentOptionsForType(type, options = []) {
  const normalizedType = String(type || '').trim().toUpperCase();
  if (normalizedType !== 'ROWS') {
    return options;
  }
  return options.map((option) => {
    if (option.value === 'MIN') return { ...option, label: 'Top' };
    if (option.value === 'MAX') return { ...option, label: 'Bottom' };
    return option;
  });
}

export function layoutGuideSpacingLabelForAlignment(alignment) {
  return String(alignment || '').trim().toUpperCase() === 'STRETCH'
    ? 'Margin'
    : 'Offset';
}

export function gridStyleCatalogEntries(styles = []) {
  const stylesByName = new Map();
  styles
    .filter((style) => (
      String(style?.styleType || '').trim().toUpperCase() === 'GRID'
      && style?.isSoftDeleted !== true
      && String(style?.id || '').trim()
      && String(style?.name || '').trim()
    ))
    .forEach((style) => {
      const name = String(style.name).trim();
      const key = name.toLowerCase();
      const previous = stylesByName.get(key);
      const styleIsLocal = !style.sourceLibraryKey && style.remote !== true;
      const previousIsLocal = previous && !previous.sourceLibraryKey && previous.remote !== true;
      if (
        !previous
        || (!previousIsLocal && styleIsLocal)
        || (previous.isPublishable === false && style.isPublishable !== false)
      ) {
        stylesByName.set(key, style);
      }
    });
  return Array.from(stylesByName.values()).sort((left, right) => {
    const leftSort = String(left?.sortPosition || '');
    const rightSort = String(right?.sortPosition || '');
    if (leftSort !== rightSort && (leftSort || rightSort)) {
      return leftSort < rightSort ? -1 : 1;
    }
    return String(left?.name || '').localeCompare(String(right?.name || ''));
  });
}
