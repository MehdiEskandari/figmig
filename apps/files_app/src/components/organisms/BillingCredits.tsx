import { billingDate, daysUntilReset } from '../../features/workspace-billing/presentation';
import type { BillingOverview } from '../../features/workspace-billing/types';
export function BillingCredits({ data }: { data: BillingOverview['ai_credits'] }) {
  const days = daysUntilReset(data.reset_at);
  return <div className="admin-billing-ai-credits" role="region" aria-label="AI credits">
    <h2>Current credit usage</h2>
    <section className="admin-ai-credit-card admin-ai-credit-card--wide"><h3>People using AI credits</h3><strong>{data.people_using}</strong><p>Credits are included with each seat</p></section>
    <div className="admin-ai-credit-card-grid"><section className="admin-ai-credit-card"><h3>People at seat credit limit</h3><strong>{data.people_at_limit}</strong><p>Seat credits reset each month</p></section><section className="admin-ai-credit-card"><h3>Days until credit reset</h3><strong>{days ?? '—'}</strong><p>Reset: {billingDate(data.reset_at)}</p></section></div>
    <div className="billing-resource-note" role="status">Detailed usage by person and purchasing additional AI credits are not available yet.</div>
  </div>;
}
