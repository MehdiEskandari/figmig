import type { PeopleContext, PeopleFilter, PeopleSortKey, WorkspacePerson } from './types';
export const personName = (row: WorkspacePerson) => row.name || row.email || 'Member';
export const editablePerson = (row: WorkspacePerson, context: PeopleContext) => ['owner','admin'].includes(context.role) && row.role !== 'owner' && row.id !== context.userId;
export function personOnline(row: WorkspacePerson, now: number) { const age = now - Date.parse(row.seen || ''); return age >= 0 && age < 60_000; }
const normalized = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase();
export function visiblePeople(rows: WorkspacePerson[], filter: PeopleFilter, sort: { key: PeopleSortKey; direction: 'ascending' | 'descending' }, now: number) {
  const query = normalized(filter.query);
  return rows.filter(row => (!query || normalized(`${row.name} ${row.email}`).includes(query)) && (!filter.seat || row.seat === filter.seat) && (!filter.role || row.role === filter.role) && (!filter.activity || (filter.activity === 'online' ? personOnline(row, now) : row.seen && now - Date.parse(row.seen) >= 0 && now - Date.parse(row.seen) <= Number(filter.activity) * 86400_000)))
    .sort((a,b) => {
      let value = 0;
      if (sort.key === 'activity') { if (!a.seen) return b.seen ? 1 : a.id.localeCompare(b.id); if (!b.seen) return -1; value = Date.parse(a.seen) - Date.parse(b.seen); }
      else { const first = sort.key === 'name' ? personName(a) : a[sort.key] || '', second = sort.key === 'name' ? personName(b) : b[sort.key] || ''; value = first.localeCompare(second, 'en', { numeric: true, sensitivity: 'base' }); }
      return (sort.direction === 'ascending' ? value : -value) || a.id.localeCompare(b.id);
    });
}
