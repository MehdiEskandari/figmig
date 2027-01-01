import { Button } from '@figmig/ui';
import { activityFilters, type ActivityFilter } from '../../features/workspace-activity/store';

export function ActivityFilters({ selected, id, select }: { selected: ActivityFilter; id: string; select(value: ActivityFilter): void }) {
  return <div className="admin-console-tabs" role="tablist" aria-label="Activity filters">
    {activityFilters.map((filter, index) => <Button key={filter.id} className={`admin-console-tab${selected === filter.id ? ' is-active' : ''}`}
      id={`${id}-tab-${index}`} role="tab" aria-selected={selected === filter.id} aria-controls={`${id}-panel`} tabIndex={selected === filter.id ? 0 : -1}
      data-admin-activity-filter={filter.id} onClick={() => select(filter.id)} onKeyDown={event => {
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? activityFilters.length - 1
          : event.key === 'ArrowRight' ? (index + 1) % activityFilters.length
          : event.key === 'ArrowLeft' ? (index + activityFilters.length - 1) % activityFilters.length : -1;
        if (next < 0) return;
        event.preventDefault(); select(activityFilters[next]!.id);
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
      }}><span aria-hidden="true">{filter.label}</span><span>{filter.label}</span></Button>)}
  </div>;
}
