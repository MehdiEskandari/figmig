import type { FontPickerPosition, MissingFontsSnapshot, ReplacementFont } from './types';
export function filteredFontCatalog(snapshot: MissingFontsSnapshot) {
  const query = snapshot.query.trim().toLowerCase();
  return snapshot.catalog.filter(row => !query || row.searchText.toLowerCase().includes(query));
}
export function filteredReplacementFonts(options: readonly ReplacementFont[], excludedId: string, query: string) {
  const needle = query.trim().toLowerCase();
  return options.filter(option => option.id !== excludedId && (!needle || option.family.toLowerCase().includes(needle)));
}
export function fontPickerPosition(trigger: {left:number;top:number;width:number}, shell: {left:number;top:number;width:number}): FontPickerPosition {
  const preferredLeft = trigger.left - shell.left + Math.max(0, trigger.width - 240), maxLeft = Math.max(12, shell.width - 240 - 12);
  return {left: Math.min(Math.max(12, preferredLeft), maxLeft), top: Math.max(12, trigger.top - shell.top - 10)};
}
