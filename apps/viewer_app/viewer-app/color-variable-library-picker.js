export const COLOR_VARIABLE_LIBRARY_FILTER_ALL = 'all';
export const COLOR_VARIABLE_LIBRARY_FILTER_LOCAL = 'local';

const COLOR_VARIABLE_LIBRARY_PROVIDER_CONTROL_WIDTHS = Object.freeze({
  'iOS and iPadOS 27': 156.90625,
  'Material 3 Design Kit': 167.875,
  'Simple Design System': 175.546875,
});

export function colorVariableLibraryFilterOptions(libraries = []) {
  const seen = new Set();
  const external = [];
  for (const library of libraries || []) {
    const key = String(library?.key || '').trim();
    const label = String(library?.name || '').trim();
    if (!key || !label || seen.has(key)) continue;
    seen.add(key);
    external.push({ value: key, label });
  }
  return [
    { value: COLOR_VARIABLE_LIBRARY_FILTER_ALL, label: 'All libraries' },
    { value: COLOR_VARIABLE_LIBRARY_FILTER_LOCAL, label: 'Created in this file', separatorBefore: true },
    ...external.map((option, index) => ({ ...option, ...(index === 0 ? { separatorBefore: true } : {}) })),
  ];
}

export function normalizeColorVariableLibraryFilter(filter, options = []) {
  const value = String(filter || '').trim();
  return options.some((option) => option.value === value)
    ? value
    : COLOR_VARIABLE_LIBRARY_FILTER_ALL;
}

export function colorVariableCollectionsForFilter(rows = [], filter = COLOR_VARIABLE_LIBRARY_FILTER_ALL) {
  if (filter === COLOR_VARIABLE_LIBRARY_FILTER_ALL) return [...rows];
  if (filter === COLOR_VARIABLE_LIBRARY_FILTER_LOCAL) {
    return rows.filter((collection) => (
      collection?.catalogOnly !== true
      && collection?.remote !== true
      && !String(collection?.sourceLibraryKey || '').trim()
    ));
  }
  return rows.filter((collection) => String(collection?.sourceLibraryKey || '').trim() === filter);
}

export function canonicalColorVariableId(variableById, variableId) {
  const rawId = String(variableId || '').trim();
  return String(variableById?.get?.(rawId)?.id || rawId).trim();
}

export function colorVariableLibraryGridToggleLabel(gridActive) {
  return gridActive ? 'Show as list' : 'Show as grid';
}

export function colorVariableLibraryProviderControlWidth(label) {
  const width = COLOR_VARIABLE_LIBRARY_PROVIDER_CONTROL_WIDTHS[String(label || '').trim()];
  return Number.isFinite(width) ? width : null;
}

export function colorVariableLibraryMenuSelectedOffset(options = [], activeValue = COLOR_VARIABLE_LIBRARY_FILTER_ALL) {
  const activeIndex = Math.max(0, options.findIndex((option) => option.value === activeValue));
  return options.slice(0, activeIndex + 1).reduce((offset, option, index) => (
    offset
    + (index < activeIndex ? 24 : 0)
    + (option.separatorBefore ? 15 : 0)
  ), 0);
}
