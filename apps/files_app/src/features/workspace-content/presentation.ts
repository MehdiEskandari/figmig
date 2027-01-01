import type { ContentRecord, ContentSort } from './types';
export function contentName(row: ContentRecord) { return row.name.trim() || (row.kind === 'drafts' ? row.email || 'Unknown member' : 'Untitled project'); }
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('en').trim();
export function visibleContent<T extends ContentRecord>(records: T[], query: string, sort: ContentSort): T[] {
  const search = normalize(query);
  return records.filter(row => !search || normalize(`${contentName(row)} ${row.kind === 'drafts' ? row.email : ''}`).includes(search)).sort((a,b) => {
    let order: number;
    if (sort.key === 'activity') {
      // Missing activity always follows real dates, in either direction.
      if (a.updatedAt === null || b.updatedAt === null) return a.updatedAt === b.updatedAt ? a.id.localeCompare(b.id) : a.updatedAt === null ? 1 : -1;
      order = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
    } else if (sort.key === 'files') order = a.files - b.files;
    else order = contentName(a).localeCompare(contentName(b), 'en', { numeric: true, sensitivity: 'base' });
    return (sort.direction === 'descending' ? -order : order) || a.id.localeCompare(b.id);
  });
}
export function projectContentHref(id: string) { return `#project/${encodeURIComponent(id)}`; }
