import { Button } from '@figmig/ui';
import { ContentTableRow } from '../molecules/ContentTableRow';
import type { ContentRecord, ContentSort, ContentSortKey, ContentTab } from '../../features/workspace-content/types';
const columns = [{ key: 'name', label: 'Name' }, { key: 'files', label: 'Files' }, { key: 'activity', label: 'Last activity' }] as const;
export function ContentTable({ rows, tab, sort, sortBy, filtered }: { rows: ContentRecord[]; tab: ContentTab; sort: ContentSort; sortBy(key: ContentSortKey): void; filtered: boolean }) {
  return <><div className="content-table-scroll" role="region" aria-label={tab === 'drafts' ? 'Unassigned drafts table' : 'Connected projects table'} tabIndex={0}>
    <div className="content-data-table" role="table" aria-label={tab === 'drafts' ? 'Unassigned drafts' : 'Connected projects'}>
      <div className="content-data-head" role="row">{columns.map(column => <div role="columnheader" key={column.key} aria-sort={sort.key === column.key ? sort.direction : 'none'}><Button data-content-sort={column.key} onClick={() => sortBy(column.key)}>{column.label}{sort.key === column.key && <span aria-hidden="true">{sort.direction === 'ascending' ? ' ↑' : ' ↓'}</span>}</Button></div>)}</div>
      <div role="rowgroup">{rows.map(row => <ContentTableRow key={row.id} row={row} />)}</div>
    </div>
  </div>{!rows.length && <div className="admin-content-empty" role="status"><strong>{filtered ? 'No matching results' : tab === 'drafts' ? 'No unassigned drafts' : 'No projects in this workspace yet'}</strong><span>{filtered ? 'Try a different name or clear your search.' : tab === 'drafts' ? 'Drafts owned by former workspace members will appear here.' : 'Create a project to group related files.'}</span></div>}</>;
}
