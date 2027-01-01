import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import { AdminIcon } from '../atoms/AdminIcon';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { billingDate, billingPrice, invoiceLabels } from '../../features/workspace-billing/presentation';
import type { createBillingStore } from '../../features/workspace-billing/store';
export function BillingInvoices({ store, open }: { store: ReturnType<typeof createBillingStore>; open(id: string, trigger: HTMLButtonElement): void }) {
  const s = useStore(store), upcoming = s.overview.data?.billing.next_invoice_due_at;
  if (!s.invoices.data) return <div role="tabpanel" id="billing-panel-invoices" aria-labelledby="billing-tab-invoices"><AdminPageStatus scope="workspace" subject="invoices" retryMarker="billing-invoices" error={s.invoices.error} retry={() => void s.loadInvoices(true)} /></div>;
  return <div className="admin-billing-invoices" role="tabpanel" id="billing-panel-invoices" aria-labelledby="billing-tab-invoices" aria-busy={s.invoices.loading}>
    <div className="billing-table-scroll" tabIndex={0} aria-label="Scrollable invoices"><div className="admin-billing-invoice-table" role="table" aria-label="Invoices">
      <div className="admin-billing-invoice-head" role="row">{['Date','Description','Status','Invoice total','View invoice'].map((title,index) => <div key={title} className={`admin-billing-invoice-cell admin-billing-invoice-cell--${['date','description','status','total','action'][index]}`} role="columnheader"><span className={index === 4 ? 'admin-sr-only' : undefined}>{title}</span></div>)}</div>
      <div role="rowgroup">
        {upcoming && <div className="admin-billing-invoice-row" role="row" data-billing-upcoming=""><div className="admin-billing-invoice-cell admin-billing-invoice-cell--date" role="cell">{billingDate(upcoming,true)}</div><div className="admin-billing-invoice-cell admin-billing-invoice-cell--description" role="cell"><span className="admin-billing-invoice-description"><AdminIcon name="invoiceMonthly" /><span>Upcoming invoice</span></span></div><div className="admin-billing-invoice-cell admin-billing-invoice-cell--status" role="cell"><strong className="admin-billing-invoice-status admin-billing-invoice-status--upcoming"><span>Upcoming</span></strong></div><div className="admin-billing-invoice-cell admin-billing-invoice-cell--total" role="cell">–</div><div className="admin-billing-invoice-cell admin-billing-invoice-cell--action" role="cell" /></div>}
        {s.invoices.data.map(invoice => <div className="admin-billing-invoice-row" role="row" key={invoice.id} data-billing-invoice={invoice.id}>
          <div className="admin-billing-invoice-cell admin-billing-invoice-cell--date" role="cell">{billingDate(invoice.issued_at,true)}</div><div className="admin-billing-invoice-cell admin-billing-invoice-cell--description" role="cell"><span className="admin-billing-invoice-description"><AdminIcon name="invoicePlanCalendar" /><span>Workspace invoice</span></span></div>
          <div className="admin-billing-invoice-cell admin-billing-invoice-cell--status" role="cell"><strong className={`admin-billing-invoice-status admin-billing-invoice-status--${invoice.status}`}><span>{invoiceLabels[invoice.status]}</span></strong></div><div className="admin-billing-invoice-cell admin-billing-invoice-cell--total" role="cell">{billingPrice(invoice.amount_cents,invoice.currency)}</div>
          <div className="admin-billing-invoice-cell admin-billing-invoice-cell--action" role="cell"><Button className="admin-billing-invoice-action" aria-label={`View invoice ${invoice.number}`} data-billing-open-invoice={invoice.id} onClick={event => open(invoice.id,event.currentTarget)}><AdminIcon name="invoiceChevron" /></Button></div>
        </div>)}
      </div>
    </div></div>{s.invoices.data.length === 0 && <p className="billing-resource-note" role="status">No recorded invoices yet.</p>}
  </div>;
}
