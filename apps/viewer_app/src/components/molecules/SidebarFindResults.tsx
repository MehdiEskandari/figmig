import type { Ref } from 'react';
import type { SidebarFindResult as Result } from '../../features/sidebar-find/types';
import { FIND_WINDOW_SIZE, type FindDirection } from '../../features/sidebar-find/policy';
import type { FindFilter } from '../../features/sidebar-find/store';
import { SidebarFindIcon } from '../atoms/SidebarFindIcon';
import { SidebarFindResult } from './SidebarFindResult';

interface Props {
  listRef: Ref<HTMLDivElement>;
  total: number;
  pageCount: number;
  results: readonly Result[];
  index: number;
  pageName: string;
  filter: FindFilter;
  collapsed: Readonly<Record<Result['kind'], boolean>>;
  onMove(direction: FindDirection): void;
  onFilter(filter: FindFilter): void;
  onToggle(kind: Result['kind']): void;
  onActivate(result: Result): void;
}

export function SidebarFindResults({ listRef, total, pageCount, results, index, pageName, filter, collapsed, onMove, onFilter, onToggle, onActivate }: Props) {
  const start = Math.floor(index / FIND_WINDOW_SIZE) * FIND_WINDOW_SIZE;
  const end = Math.min(start + FIND_WINDOW_SIZE, results.length);
  const windowRows = results.slice(start, end);
  const group = (kind: Result['kind'], name: string) => {
    const count = kind === 'page' ? pageCount : total - pageCount;
    const rows = windowRows.filter(row => row.kind === kind);
    if (!count || (!rows.length && !collapsed[kind])) return null;
    return <>
      <button className="sidebar-search-group" type="button" aria-expanded={!collapsed[kind]} onClick={() => onToggle(kind)}>
        <span className="sidebar-search-group-caret" aria-hidden="true"><SidebarFindIcon name="caret"/></span>
        <span className="sidebar-search-group-name">{name}</span>
        <span className="sidebar-search-group-count">{count.toLocaleString()}</span>
      </button>
      {!collapsed[kind] && rows.map(result => {
        const rowIndex = start + windowRows.indexOf(result);
        return <SidebarFindResult key={result.id} result={result} index={rowIndex} selected={rowIndex === index} onActivate={() => onActivate(result)}/>;
      })}
    </>;
  };
  return <>
    <div className="sidebar-search-status">
      <div className="sidebar-search-status-copy">
        <span>{total.toLocaleString()} {total === 1 ? 'result' : 'results'}</span>
        <span className="sidebar-search-status-dot">·</span>
        <select className="sidebar-search-scope" aria-label="Filter results" value={filter}
          onChange={event => onFilter(event.currentTarget.value as FindFilter)}>
          <option value="all">All results</option>
          <option value="layer">Layers</option>
          <option value="page">Pages</option>
        </select>
      </div>
      <div className="sidebar-search-nav">
        <button type="button" aria-label="Previous result" disabled={!results.length} onClick={() => onMove('previous')}><SidebarFindIcon name="previous"/></button>
        <button type="button" aria-label="Next result" disabled={!results.length} onClick={() => onMove('next')}><SidebarFindIcon name="next"/></button>
      </div>
    </div>
    <div ref={listRef} className="sidebar-search-results" id="sidebar-search-results" role="listbox">
      {total === 0 && <div className="sidebar-search-empty">No results found</div>}
      {group('page', 'Pages')}
      {group('layer', pageName || 'Layers')}
    </div>
    {results.length > FIND_WINDOW_SIZE && <div className="sidebar-search-status">
      <span>{start + 1}–{end} of {results.length.toLocaleString()}</span>
      <div className="sidebar-search-nav">
        <button type="button" aria-label="Previous results page" disabled={start === 0} onClick={() => onMove('previousPage')}><SidebarFindIcon name="previous"/></button>
        <button type="button" aria-label="Next results page" disabled={end === results.length} onClick={() => onMove('nextPage')}><SidebarFindIcon name="next"/></button>
      </div>
    </div>}
  </>;
}
