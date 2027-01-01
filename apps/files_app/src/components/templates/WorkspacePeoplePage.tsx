import { useEffect, useLayoutEffect, useRef } from 'react';
import { Button, Input } from '@figmig/ui';
import { useStore } from 'zustand';
import { PeopleTabs } from '../molecules/PeopleTabs';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { PeopleTable } from '../organisms/PeopleTable';
import { WorkspaceGroups } from '../organisms/WorkspaceGroups';
import { GroupRosterDialog } from '../organisms/GroupRosterDialog';
import { memberRoles } from '../../features/workspace-people/api';
import { visiblePeople } from '../../features/workspace-people/presentation';
import type { createPeopleStore } from '../../features/workspace-people/store';
import type { MemberRole, PeopleCommands, PeopleFilter } from '../../features/workspace-people/types';
import './workspace-people.css';
export function WorkspacePeoplePage({store,commands}:{store:ReturnType<typeof createPeopleStore>;commands:PeopleCommands}) {
  const s=useStore(store),opener=useRef<HTMLElement|null>(null),hadDialog=useRef(false),lastAction=useRef<HTMLButtonElement|null>(null),busy=s[s.tab].loading;
  useEffect(()=>{if(s.tab!=='people')return;const timer=setInterval(()=>store.getState().tick(),60000);return()=>clearInterval(timer);},[store,s.tab]);
  useLayoutEffect(()=>{if(!s.detail.id&&hadDialog.current){if(opener.current?.isConnected)opener.current.focus({preventScroll:true});opener.current=null;}hadDialog.current=!!s.detail.id;},[s.detail.id]);
  useLayoutEffect(()=>{if(!s.busy&&!s.confirming&&lastAction.current){const button=lastAction.current;lastAction.current=null;if(button.isConnected&&!button.disabled)button.focus({preventScroll:true});else (document.querySelector<HTMLElement>('[data-people-create]')||document.querySelector<HTMLElement>(`#people-tab-${s.tab}`))?.focus({preventScroll:true});}},[s.busy,s.confirming,s.tab]);
  const rows=visiblePeople(s.people.data||[],s.filter,s.sort,s.now),manage=['owner','admin'].includes(s.context.role)&&!['no_access','identity'].includes(s[s.tab].error);
  return <div className="workspace-people-page" onClickCapture={event=>{const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-people-mutation]');if(button)lastAction.current=button;}} onClick={event=>event.stopPropagation()} onKeyDown={event=>{if(event.key==='Escape'&&!s.detail.id&&!s.confirming&&!s.draft.open){event.stopPropagation();s.clearSelection();}}}>
    <header className="admin-console-header"><div className="admin-console-header-inner"><h1>People</h1><div className="admin-people-actions">{s.people.data&&<span>{s.people.data.filter(row=>row.seat==='view').length} View · {s.people.data.filter(row=>row.seat==='full').length} Full</span>}<Button className="admin-console-button" aria-disabled={busy||!!s.busy} onClick={()=>{if(!busy)s.refresh();}}>Refresh</Button>{manage&&<><Button className="admin-console-button" onClick={event=>commands.manage(event.currentTarget)}>Manage seats</Button><Button className="admin-console-button admin-console-button--primary" data-admin-invite-users="" onClick={event=>commands.invite(event.currentTarget)}>Invite users</Button></>}</div></div></header>
    {!s.context.id?<p>Select a workspace to view people.</p>:<div className="admin-console-body"><PeopleTabs selected={s.tab} disabled={!!s.busy} select={s.selectTab} />{s.actionError&&!s.detail.id&&<p role="alert" className="people-error">{s.actionError}</p>}<section role="tabpanel" id={`people-panel-${s.tab}`} aria-labelledby={`people-tab-${s.tab}`} aria-busy={busy}>
      {s.tab==='groups'?<WorkspaceGroups state={s} rememberFocus={()=>{opener.current=document.activeElement as HTMLElement;}} />:<><div className="admin-table-toolbar people-toolbar"><label className="admin-search-field"><Input type="search" aria-label="Search people" placeholder="Search people…" value={s.filter.query} onChange={event=>s.setFilter('query',event.currentTarget.value)} /></label><label>Seat type<select aria-label="Seat type" value={s.filter.seat} onChange={event=>s.setFilter('seat',event.currentTarget.value as PeopleFilter['seat'])}><option value="">All seat types</option><option value="view">View</option><option value="full">Full</option></select></label><label>Role<select aria-label="Member role filter" value={s.filter.role} onChange={event=>s.setFilter('role',event.currentTarget.value as PeopleFilter['role'])}><option value="">All roles</option>{['owner',...memberRoles].map(role=><option key={role} value={role}>{role}</option>)}</select></label><label>Last active<select aria-label="Last active" value={s.filter.activity} onChange={event=>s.setFilter('activity',event.currentTarget.value as PeopleFilter['activity'])}><option value="">All time</option><option value="online">Online</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select></label></div>
      {s.people.data===null?<AdminPageStatus scope="workspace" subject="people" error={s.people.error} retryMarker="people" retry={()=>void s.load('people',true)} />:<PeopleTable rows={rows} state={s} />}
      {!!s.selected.length&&<div className="people-bulk-bar" role="region" aria-label="Selected people"><span>{s.selected.length} selected</span><label>Role<select aria-label="Role for selected people" value={s.role} disabled={!!s.busy} onChange={event=>s.setRole(event.currentTarget.value as MemberRole)}>{memberRoles.map(role=><option key={role}>{role}</option>)}</select></label><Button data-people-mutation="" disabled={!!s.busy} onClick={()=>void s.applyRoles()}>{s.busy==='roles'?'Applying…':'Apply role'}</Button><Button disabled={!!s.busy} onClick={s.clearSelection}>Clear selection</Button></div>}
      </>}
    </section></div>}<GroupRosterDialog store={store} />
  </div>;
}
