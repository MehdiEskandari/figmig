import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { AdminIcon } from '../atoms/AdminIcon';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { BillingTabs } from '../molecules/BillingTabs';
import { BillingOverview } from '../organisms/BillingOverview';
import { BillingInvoices } from '../organisms/BillingInvoices';
import { BillingCredits } from '../organisms/BillingCredits';
import { BillingInvoiceDialog } from '../organisms/BillingInvoiceDialog';
import type { createBillingStore } from '../../features/workspace-billing/store';
import type { BillingCommands } from '../../features/workspace-billing/types';
import './workspace-billing.css';
export function WorkspaceBillingPage({ store, commands }: { store: ReturnType<typeof createBillingStore>; commands: BillingCommands }) {
  const s = useStore(store), root = useRef<HTMLDivElement>(null), previousView = useRef(s.view), returnFocus = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (s.view !== previousView.current) root.current?.querySelector<HTMLElement>(s.view === 'ai-credits' ? '[data-admin-billing-subpage=""]' : `[data-admin-billing-tab="${s.view}"]`)?.focus({ preventScroll: true });
    previousView.current = s.view;
  }, [s.view]);
  useLayoutEffect(() => { if (!s.invoiceId && returnFocus.current) { const target = returnFocus.current; returnFocus.current = null; if (target.isConnected) target.focus({ preventScroll: true }); else root.current?.querySelector<HTMLElement>('[data-admin-billing-tab="invoices"]')?.focus({ preventScroll: true }); } }, [s.invoiceId]);
  const invoice = s.invoices.data?.find(row => row.id === s.invoiceId), dialogHost = document.getElementById('files-billing-dialog-root');
  const loading = s.overview.loading || s.limits.loading || s.invoices.loading;
  const actions = <div className="billing-header-actions"><Button className="admin-icon-button" aria-label="Refresh billing" data-billing-refresh="" aria-disabled={loading} onClick={() => { if (!loading) s.refresh(); }}><AdminIcon name="activity" /></Button><Button className="admin-console-button admin-console-button--secondary" data-admin-open-customer-portal="" aria-disabled={s.portalBusy} onClick={() => void s.openPortal()}><span>{s.portalBusy ? 'Opening portal…' : 'Manage billing on Stripe'}</span></Button></div>;
  return <div className="workspace-billing-page" ref={root} onClick={event => event.stopPropagation()}>
    {s.view === 'ai-credits' ? <header className="admin-billing-usage-header"><Button className="admin-billing-usage-crumb" data-admin-billing-subpage="" onClick={() => s.selectView('overview')}>Billing</Button><div className="admin-billing-usage-title-row"><h1>AI credits</h1>{actions}</div></header>
      : <header className="admin-console-header"><div className="admin-console-header-inner"><h1>Billing</h1>{actions}</div></header>}
    {s.portalError && <p className="billing-portal-error" role="alert">{s.portalError}</p>}
    {!s.context.id ? <p className="billing-resource-note">Select a workspace to view billing.</p> : !s.overview.data ? <AdminPageStatus scope="workspace" subject="billing" retryMarker="billing-overview" error={s.overview.error} retry={() => s.refresh()} />
      : s.view === 'ai-credits' ? <BillingCredits data={s.overview.data.ai_credits} /> : <div className="admin-console-body admin-console-body--billing" aria-busy={loading}>
        <BillingTabs view={s.view} select={s.selectView} />{s.view === 'overview' ? <BillingOverview store={store} commands={commands} /> : <BillingInvoices store={store} open={(id,trigger) => { returnFocus.current = trigger; s.selectInvoice(id); }} />}
      </div>}
    {invoice && dialogHost && createPortal(<BillingInvoiceDialog invoice={invoice} close={() => s.selectInvoice(null)} portal={() => void s.openPortal()} busy={s.portalBusy} error={s.portalError} />, dialogHost)}
  </div>;
}
