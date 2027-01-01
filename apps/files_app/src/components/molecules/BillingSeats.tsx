import { Button } from '@figmig/ui';
import { AdminIcon } from '../atoms/AdminIcon';
import type { BillingOverview, BillingPanel } from '../../features/workspace-billing/types';
export function BillingSeats({ type, seats, open, toggle, manage }: { type: 'annual' | 'monthly'; seats: BillingOverview['seats']; open: boolean; toggle(panel: BillingPanel): void; manage(): void }) {
  const title = type === 'annual' ? 'Annual seats' : 'Monthly seats', count = type === 'annual' ? seats.annual_assigned : seats.monthly_assigned;
  return <section className={`admin-billing-section admin-billing-section--seat${open ? ' is-open' : ''}`}>
    <div className="admin-billing-section-summary">
      <Button className="admin-billing-toggle" aria-label={title} aria-expanded={open} aria-controls={`admin-billing-${type}-seats-panel`} data-admin-billing-panel={type} onClick={() => toggle(type)}><AdminIcon name={open ? 'chevronDown24' : 'chevron'} /></Button>
      <div className="admin-billing-section-copy"><div className="admin-billing-seat-title-row"><h3>{title}</h3><strong>{count}</strong></div><small>{type === 'annual' ? `${seats.available === 2147483647 ? 'Unlimited' : seats.available} available across your workspace` : 'Monthly assigned seats'}</small></div>
      <Button className="admin-console-button admin-console-button--secondary" aria-label={`Manage ${title.toLowerCase()}`} data-admin-billing-destination="people" onClick={manage}><span>Manage</span></Button>
    </div>
    {open && <div className="admin-billing-seat-breakdown" id={`admin-billing-${type}-seats-panel`}>
      <div className="admin-billing-seat-grid" role="table" aria-label={`${type === 'annual' ? 'Annual' : 'Monthly'} seat breakdown`}>
        <div className="admin-billing-seat-grid-head" role="row"><span role="columnheader">Seat type</span><span role="columnheader">Assigned</span><span role="columnheader">Availability</span></div>
        <div className="admin-billing-seat-grid-row" role="row"><span role="cell">Full</span><span role="cell">{count}</span><span role="cell">Shared workspace pool</span></div>
      </div>
      <p>{type === 'annual' ? 'Editors, admins and owners use full seats. Available seats are shared across the workspace.' : 'Monthly seats are included in the workspace seat total. Manage people to review their access.'}</p>
    </div>}
  </section>;
}
