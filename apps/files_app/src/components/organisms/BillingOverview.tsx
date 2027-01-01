import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import { AdminIcon } from '../atoms/AdminIcon';
import { PlanLimitBadge } from '../atoms/PlanLimitBadge';
import { BillingSeats } from '../molecules/BillingSeats';
import { billingDate, billingPrice } from '../../features/workspace-billing/presentation';
import { documentCapacity } from '../../features/workspace-dashboard/presentation';
import type { createBillingStore } from '../../features/workspace-billing/store';
import type { BillingCommands } from '../../features/workspace-billing/types';
export function BillingOverview({ store, commands }: { store: ReturnType<typeof createBillingStore>; commands: BillingCommands }) {
  const s = useStore(store), data = s.overview.data;
  if (!data) return null;
  const { seats, billing, ai_credits: ai } = data, limits = s.limits.data, cap = documentCapacity(limits), isBilledOpen = s.panels.includes('billed');
  return <div className="admin-billing-overview" role="tabpanel" id="billing-panel-overview" aria-labelledby="billing-tab-overview">
    <section className="admin-billing-plan-card"><div className="admin-billing-plan-strip">
      <h2>Your Figmig {billing.plan_label} plan</h2><p>{billing.renews_at ? `Renews ${billingDate(billing.renews_at, true)}` : 'Renewal date not available'} · <Button className="admin-billing-plan-link" data-open-upgrade-modal="" onClick={event => commands.upgrade(event.currentTarget)}>View plans</Button></p>
      {limits && <div className="admin-billing-plan-badges"><PlanLimitBadge current={limits.current_member_count} max={limits.max_workspace_members} label="members" /><PlanLimitBadge current={limits.current_project_count} max={limits.max_projects_per_workspace} label="projects" />{cap !== null && <PlanLimitBadge current={limits.current_document_count} max={cap} label="documents" />}</div>}
      {s.limits.error === 'failed' && <p className="billing-resource-note" role="status">Plan usage could not be loaded. <Button className="files-settings-link" data-billing-limits-retry="" onClick={() => void s.loadLimits(true)}>Try again</Button></p>}
    </div><div className="admin-billing-sections">
      {(['annual','monthly'] as const).map(type => <BillingSeats key={type} type={type} seats={seats} open={s.panels.includes(type)} toggle={s.togglePanel} manage={commands.people} />)}
      <section className="admin-billing-section admin-billing-section--credits"><div className="admin-billing-section-summary"><span className="admin-billing-icon-spacer" aria-hidden="true"><AdminIcon name="sparkle24" /></span><div className="admin-billing-section-copy"><h3>AI credits</h3><small>{ai.paid_credits_purchased ? 'Paid credits purchased' : 'No paid credits purchased'}</small></div><Button className="admin-console-button admin-console-button--secondary" aria-label="View AI credits usage" data-admin-billing-subpage="ai-credits" onClick={() => s.selectView('ai-credits')}><span>View usage</span></Button></div></section>
    </div></section>
    <section className="admin-billing-invoice-card"><div className="admin-billing-invoice-summary"><strong>{billingPrice(billing.next_invoice_amount_cents, billing.next_invoice_currency)}</strong><h2>{billing.next_invoice_due_at ? `Next invoice due ${billingDate(billing.next_invoice_due_at)}` : 'Next invoice date not available'}</h2></div><div className="admin-billing-invoice-action-row"><Button className="admin-console-button admin-console-button--secondary" data-admin-billing-tab="invoices" onClick={() => s.selectView('invoices')}><span>View all invoices</span></Button></div>
      <div className={`admin-billing-help-row${isBilledOpen ? ' is-open' : ''}`}><div className="admin-billing-help-heading"><h3>How am I billed?</h3><Button className="admin-billing-help-toggle" aria-label="How am I billed?" aria-expanded={isBilledOpen} aria-controls="admin-billing-billed-panel" data-admin-billing-panel="billed" onClick={() => s.togglePanel('billed')}><AdminIcon name={isBilledOpen ? 'chevronUp16' : 'chevronDown16'} /></Button></div>{isBilledOpen && <p id="admin-billing-billed-panel">Review your subscription, payment method and billing history in the billing portal.</p>}</div>
    </section>
  </div>;
}
