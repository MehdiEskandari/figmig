export interface SearchSuggestion { id: string; prefix: string; label: string; filterValue?: string }
const starters: readonly SearchSuggestion[] = [
  { id: 'type', prefix: 'Type:', label: 'Filter by resource type' },
  { id: 'by', prefix: 'By:', label: 'Filter by file creator' },
  { id: 'in', prefix: 'In:', label: 'Filter by folder, team, or organization' },
];
const types: readonly SearchSuggestion[] = ['Design', 'FigJam', 'Make', 'Slides', 'Buzz', 'Site'].map((label) => ({
  id: `type-${label.toLowerCase()}`, prefix: 'Type:', label, filterValue: label.toLowerCase(),
}));
export function suggestionsForValue(value: string): readonly SearchSuggestion[] {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return starters;
  if (normalized.startsWith('type:')) {
    const query = normalized.slice(5).trim();
    return query ? types.filter((item) => item.label.toLowerCase().startsWith(query)) : types;
  }
  if (normalized === 'by:') return starters.filter((item) => item.id === 'by');
  if (normalized === 'in:') return starters.filter((item) => item.id === 'in');
  return [];
}
export function nextSuggestionIndex(key: string, activeIndex: number, itemCount: number) {
  const count = Number.isFinite(itemCount) ? Math.max(0, Math.floor(itemCount)) : 0;
  if (!count) return -1;
  const current = Number.isFinite(activeIndex) ? Math.floor(activeIndex) : -1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowDown') return current < 0 ? 0 : (current + 1) % count;
  if (key === 'ArrowUp') return current < 0 ? count - 1 : (current - 1 + count) % count;
  return current;
}
export function isFocusShortcut(event: { key?: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}) {
  return (event.metaKey === true || event.ctrlKey === true) && event.altKey !== true && event.key === '/';
}
export function shouldMoveFocus(current: unknown, input: unknown) { return Boolean(input && current !== input); }
