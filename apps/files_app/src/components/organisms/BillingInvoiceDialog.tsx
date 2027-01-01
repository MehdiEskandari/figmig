import { Button, DialogSurface } from '@figmig/ui';
import { BulkActionIcon } from '../atoms/BulkActionIcon';
import { billingDate, billingPrice, invoiceLabels } from '../../features/workspace-billing/presentation';
import type { BillingInvoice } from '../../features/workspace-billing/types';
export function BillingInvoiceDialog({ invoice, close, portal, busy, error }: { invoice: BillingInvoice; close(): void; portal(): void; busy: boolean; error: string }) {
  const details = [['Invoice number',invoice.number],['Status',invoiceLabels[invoice.status]],['Total',billingPrice(invoice.amount_cents,invoice.currency)],['Issued',billingDate(invoice.issued_at,true)],['Billing period',`${billingDate(invoice.period_start,true)} – ${billingDate(invoice.period_end,true)}`],['Paid',invoice.paid_at ? billingDate(invoice.paid_at,true) : 'Not recorded']];
  return <div className="project-settings-layer billing-invoice-dialog-layer" data-renderer="react" role="presentation" onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <DialogSurface className="project-settings-modal" aria-labelledby="billing-invoice-title" initialFocus="[data-close-billing-invoice]" onDismiss={close}><header className="project-settings-head"><h2 id="billing-invoice-title">Invoice details</h2><Button className="project-settings-close" aria-label="Close" data-close-billing-invoice="" onClick={close}><BulkActionIcon kind="close" /></Button></header>
      <div className="project-settings-body"><dl className="billing-invoice-details">{details.map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>{error && <p className="project-settings-error" role="alert">{error}</p>}<div className="project-settings-form-actions"><Button className="project-settings-button project-settings-button--secondary" onClick={close}>Close</Button><Button className="project-settings-button project-settings-button--primary" aria-disabled={busy} onClick={portal}>{busy ? 'Opening portal…' : 'Manage billing on Stripe'}</Button></div></div>
    </DialogSurface>
  </div>;
}
