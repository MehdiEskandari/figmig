import { Button } from '@figmig/ui';
import type { ContentTab } from '../../features/workspace-content/types';
const tabs = [{ id: 'drafts', label: 'Unassigned drafts' }, { id: 'projects', label: 'Connected projects' }] as const;
export function ContentTabs({ selected, select }: { selected: ContentTab; select(tab: ContentTab): void }) {
  return <div className="admin-console-tabs" role="tablist" aria-label="Workspace content" onKeyDown={event => {
    const next = event.key === 'Home' ? 'drafts' : event.key === 'End' ? 'projects' : ['ArrowLeft','ArrowRight'].includes(event.key) ? selected === 'drafts' ? 'projects' : 'drafts' : null;
    if (!next) return;
    event.preventDefault(); event.stopPropagation(); select(next); event.currentTarget.querySelector<HTMLButtonElement>(`[data-admin-content-tab="${next}"]`)?.focus();
  }}>{tabs.map(tab => <Button key={tab.id} className={`admin-console-tab${selected === tab.id ? ' is-active' : ''}`} role="tab" id={`content-tab-${tab.id}`} aria-selected={selected === tab.id} aria-controls={`content-panel-${tab.id}`} tabIndex={selected === tab.id ? 0 : -1} data-admin-content-tab={tab.id} onClick={() => select(tab.id)}><span aria-hidden="true">{tab.label}</span><span>{tab.label}</span></Button>)}</div>;
}
