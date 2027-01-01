import { Button } from '@figmig/ui';
import type { PeopleTab } from '../../features/workspace-people/types';
export function PeopleTabs({ selected, disabled, select }: { selected: PeopleTab; disabled: boolean; select(value: PeopleTab): void }) {
  const tabs = [{id:'people',label:'People'},{id:'groups',label:'User groups'}] as const;
  return <div className="admin-console-tabs" role="tablist" aria-label="Workspace people" onKeyDown={event => {
    if(disabled || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault(); const next = event.key==='Home'?'people':event.key==='End'?'groups':selected==='people'?'groups':'people';select(next);document.getElementById(`people-tab-${next}`)?.focus();
  }}>{tabs.map(tab=><Button key={tab.id} id={`people-tab-${tab.id}`} data-admin-people-tab={tab.id} className={`admin-console-tab${selected===tab.id?' is-active':''}`} role="tab" aria-selected={selected===tab.id} aria-controls={`people-panel-${tab.id}`} tabIndex={selected===tab.id?0:-1} disabled={disabled} onClick={()=>select(tab.id)}><span aria-hidden="true">{tab.label}</span><span>{tab.label}</span></Button>)}</div>;
}
