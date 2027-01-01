import { Button } from '@figmig/ui';
import type { BillingView } from '../../features/workspace-billing/types';
export function BillingTabs({ view, select }: { view: BillingView; select(view: BillingView): void }) {
  const tabs = ['overview','invoices'] as const;
  return <div className="admin-console-tabs" role="tablist" aria-label="Billing" onKeyDown={event => {
    const index = tabs.indexOf(view as typeof tabs[number]);
    const next = event.key === 'ArrowRight' ? tabs[(index + 1) % 2] : event.key === 'ArrowLeft' ? tabs[(index + 1) % 2] : event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[1] : null;
    if (!next) return; event.preventDefault(); event.stopPropagation(); select(next); event.currentTarget.querySelector<HTMLButtonElement>(`[data-admin-billing-tab="${next}"]`)?.focus();
  }}>{tabs.map(tab => <Button key={tab} className={`admin-console-tab${view === tab ? ' is-active' : ''}`} role="tab" id={`billing-tab-${tab}`} aria-selected={view === tab} aria-controls={`billing-panel-${tab}`} tabIndex={view === tab ? 0 : -1} data-admin-billing-tab={tab} onClick={() => select(tab)}><span aria-hidden="true">{tab === 'overview' ? 'Overview' : 'Invoices'}</span><span>{tab === 'overview' ? 'Overview' : 'Invoices'}</span></Button>)}</div>;
}
