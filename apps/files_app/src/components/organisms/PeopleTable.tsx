import { Button } from '@figmig/ui';
import { AdminIcon } from '../atoms/AdminIcon';
import { editablePerson, personName, personOnline } from '../../features/workspace-people/presentation';
import { adminAvatarTone, formatAdminLastActive } from '../../features/admin/presentation';
import type { createPeopleStore } from '../../features/workspace-people/store';
import type { WorkspacePerson } from '../../features/workspace-people/types';
type State = ReturnType<ReturnType<typeof createPeopleStore>['getState']>;
export function PeopleTable({ rows, state: s }: { rows: WorkspacePerson[]; state: State }) {
  const eligible = rows.filter(row=>editablePerson(row,s.context)), checked = !!eligible.length && eligible.every(row=>s.selected.includes(row.id));
  return <div className="people-table-scroll" tabIndex={0} role="region" aria-label="Workspace people table"><div className="admin-table admin-table--people" role="table" aria-label="People">
    <div className="admin-table-head" role="row"><div role="columnheader" aria-sort={s.sort.key==='name'?s.sort.direction:'none'}><Button role="checkbox" aria-label="Select visible people" aria-checked={checked?'true':eligible.some(row=>s.selected.includes(row.id))?'mixed':'false'} disabled={!eligible.length||!!s.busy} onClick={s.selectVisible} className={`admin-checkbox${checked?' is-checked':''}`}>{checked?'✓':''}</Button><Button onClick={()=>s.sortBy('name')}>Name <AdminIcon name="sortDown" /></Button></div>
      {(['seat','cycle','activity'] as const).map((key,index)=><div key={key} role="columnheader" aria-sort={s.sort.key===key?s.sort.direction:'none'}><Button onClick={()=>s.sortBy(key)}>{['Seat type','Billing cycle','Last active'][index]}</Button></div>)}<div role="columnheader">Actions</div></div>
    {rows.map(row=><div key={row.id} role="row" className={`admin-table-row${s.selected.includes(row.id)?' is-bulk-selected':''}`} data-people-id={row.id}>
      <div className="admin-person-cell" role="cell"><Button className={`admin-checkbox${s.selected.includes(row.id)?' is-checked':''}`} role="checkbox" aria-label={`Select ${personName(row)}`} aria-checked={s.selected.includes(row.id)} disabled={!editablePerson(row,s.context)||!!s.busy} onClick={event=>s.select(row.id,event.shiftKey)}>{s.selected.includes(row.id)?'✓':''}</Button><span className={`admin-person-avatar admin-person-avatar--${adminAvatarTone(personName(row))}`}>{personName(row).trim().charAt(0).toUpperCase()}</span><span className="admin-person-copy"><strong>{personName(row)}{personOnline(row,s.now)&&<span className="member-online-pulse" aria-label="Online" title="Online now" />}{row.id===s.context.userId&&<span> (You)</span>}{['owner','admin'].includes(row.role)&&<em>{row.role==='owner'?'Owner':'Admin'}</em>}</strong><span>{row.email}</span></span></div>
      <div role="cell">{row.seat?<span className={`admin-seat-type-badge admin-seat-type-badge--${row.seat}`}><AdminIcon name={row.seat==='view'?'seatViewRow':'seatFullRow'} />{row.seat==='view'?'View':'Full'}</span>:'—'}</div><div role="cell">{row.seat==='view'||!row.cycle?'—':row.cycle==='monthly'?'Monthly':'Annual'}</div><div role="cell">{personOnline(row,s.now)?'Online':(row.seen && Date.parse(row.seen) > s.now ? new Date(row.seen).toLocaleDateString('en-US') : formatAdminLastActive(row.seen,s.now))}</div>
      <div role="cell" className="admin-row-actions">{s.context.role==='owner'&&editablePerson(row,s.context)&&['admin','editor'].includes(row.role)&&<Button className="admin-icon-button" data-people-mutation="" aria-label={`Transfer ownership to ${personName(row)}`} disabled={!!s.busy} onClick={()=>void s.transfer(row.id)}><AdminIcon name="more" /></Button>}</div>
    </div>)}
    {!rows.length&&<p className="people-empty">No people match these filters.</p>}
  </div></div>;
}
