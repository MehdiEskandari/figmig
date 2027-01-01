import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { Button, Input } from '@figmig/ui';
import { collectionFiltersStore } from '../../features/collection-filters/controller';
import { sidebarStore } from '../../features/sidebar/sidebar-store';
import { nextSuggestionIndex, suggestionsForValue, type SearchSuggestion } from '../../features/sidebar/search-policy';
import { SidebarIcon } from '../atoms/SidebarIcon';

export function SidebarSearch() {
  const { searchValue: value, searchOpen, searchActiveIndex: activeIndex, setSearch, openSearch, closeSearch, setSearchActiveIndex, selectSearchType } = useStore(sidebarStore, useShallow((s) => ({
    searchValue: s.searchValue, searchOpen: s.searchOpen, searchActiveIndex: s.searchActiveIndex,
    setSearch: s.setSearch, openSearch: s.openSearch, closeSearch: s.closeSearch, setSearchActiveIndex: s.setSearchActiveIndex, selectSearchType: s.selectSearchType,
  })));
  const kind = useStore(collectionFiltersStore, state => state.values.kind);
  const searchType = kind === 'all-files' ? '' : kind;
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const suggestions = searchOpen && !(searchType && !value.trim()) ? suggestionsForValue(value) : [];
  const expanded = suggestions.length > 0;
  const typeLabel = searchType ? `Type: ${searchType.charAt(0).toUpperCase()}${searchType.slice(1)}` : '';

  const scheduleQuery = (query: string) => sidebarStore.getState().commands?.search(query);
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || field.current?.contains(event.target) || list.current?.contains(event.target)) return;
      closeSearch();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      collectionFiltersStore.getState().cancelQuery();
    };
  }, [closeSearch]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);
  const select = (suggestion: SearchSuggestion) => {
    if (suggestion.filterValue) {
      selectSearchType(suggestion.filterValue);
    } else setSearch(suggestion.prefix);
    input.current?.focus({ preventScroll: true });
  };
  return <>
    <div ref={field} className={`search-field${searchType ? ' has-search-filter' : ''}`}>
      <SidebarIcon name="search" />
      <span className="files-search-active-filter" hidden={!searchType}>
        <Button className="files-search-filter-chip" aria-label={typeLabel || undefined} onClick={() => { setSearch('Type:'); input.current?.focus({ preventScroll: true }); }}>{typeLabel}</Button>
        <Button className="files-search-filter-dismiss" aria-label="Dismiss" onClick={() => { selectSearchType(''); input.current?.focus({ preventScroll: true }); }}>×</Button>
      </span>
      <Input ref={input} type="search" role="combobox" aria-expanded={expanded} aria-autocomplete="list"
        aria-controls="files-search-suggestions" aria-activedescendant={expanded && activeIndex >= 0 ? `files-search-suggestion-${activeIndex}` : undefined}
        placeholder="Search" aria-label="Search" aria-keyshortcuts="Meta+/ Control+/" value={value}
        onFocus={openSearch} onChange={(event) => { setSearch(event.target.value); scheduleQuery(event.target.value); }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && expanded) { event.preventDefault(); event.stopPropagation(); closeSearch(); return; }
          if (!expanded) return;
          if (event.key === 'Enter') {
            const suggestion = suggestions[activeIndex];
            if (suggestion) { event.preventDefault(); select(suggestion); }
          } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault(); setSearchActiveIndex(nextSuggestionIndex(event.key, activeIndex, suggestions.length));
          }
        }} />
    </div>
    <div ref={list} id="files-search-suggestions" className="files-search-suggestions" role="listbox" aria-label="Search filters" hidden={!expanded}>
      {suggestions.map((suggestion, index) => <Button key={suggestion.id} className="files-search-suggestion" role="option"
        id={`files-search-suggestion-${index}`} data-search-suggestion-index={index} aria-selected={activeIndex === index}
        onClick={(event) => { event.preventDefault(); select(suggestion); }}><strong>{suggestion.prefix}</strong><span>{suggestion.label}</span></Button>)}
    </div>
  </>;
}
