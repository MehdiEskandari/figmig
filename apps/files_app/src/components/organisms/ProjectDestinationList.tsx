import { Button, Input } from '@figmig/ui';
import { useStore } from 'zustand';
import type { createProjectActionsStore } from '../../features/project-actions/store';
export function ProjectDestinationList({ store }: { store: ReturnType<typeof createProjectActionsStore> }) {
  const s = useStore(store), query = s.query.trim().toLocaleLowerCase();
  const rows = [...(s.document?.projectId ? [{id:null,name:'No project',archived:false}] : []), ...(s.projects || [])].filter(row => row.name.toLocaleLowerCase().includes(query));
  return <><Input id="project-picker-search" className="project-settings-input" type="search" aria-label="Search projects" placeholder="Search projects" value={s.query} readOnly={s.busy} onChange={event => s.setQuery(event.currentTarget.value)} />
    {s.loading && <p role="status">Loading projects…</p>}
    {!s.loading && s.projects === null && <Button className="project-settings-button project-settings-button--secondary" onClick={() => void s.load()}>Retry loading projects</Button>}
    <div className="project-destination-list" role="listbox" aria-label="Projects" onKeyDown={event => {
      if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key) || s.busy) return;
      const elements = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')];
      const index = elements.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? elements.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + elements.length) % elements.length;
      event.preventDefault(); const target = elements[next]; if (target) { target.focus(); target.click(); }
    }}>{rows.map((row,index) => <Button key={row.id || 'no-project'} role="option" aria-selected={s.selected === row.id} aria-disabled={s.busy} tabIndex={s.selected === row.id || (!rows.some(row => row.id === s.selected) && index === 0) ? 0 : -1} data-project-picker-option={row.id || ''} onClick={() => s.select(row.id)}><span>{row.name}</span>{row.archived && <small>Archived</small>}{row.id === s.document?.projectId && <small>Current project</small>}</Button>)}</div>
    {s.projects !== null && !s.loading && !rows.length && <p role="status">{query ? 'No matching projects.' : 'No projects yet in this workspace.'}</p>}
  </>;
}
