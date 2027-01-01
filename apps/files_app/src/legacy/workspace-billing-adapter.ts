import { createBillingStore } from '../features/workspace-billing/store';
import type { BillingCommands, BillingHost, BillingView } from '../features/workspace-billing/types';
let host: Omit<BillingHost, 'origin' | 'navigate'> | null = null;
export let billingCommands: BillingCommands | null = null;
export const billingStore = createBillingStore({
  request: (url, init) => { if (!host) throw new Error('Billing is not ready'); return host.request(url, init); },
  identity: () => host?.identity() || '', workspace: () => host?.workspace() || { id: '', label: 'Workspace' }, route: () => host?.route() || '', origin: window.location.origin,
  navigate: url => window.location.assign(url), notify: message => host?.notify(message), modalChanged: () => host?.modalChanged(),
});
export function connectWorkspaceBilling(next: NonNullable<typeof host>, commands: BillingCommands) { host = next; billingCommands = commands; }
export function leaveWorkspaceBilling() { billingStore.getState().leave(); }
export function invalidateWorkspaceBilling(id: string) { billingStore.getState().invalidate(id); }
export function setBillingView(view: BillingView) { billingStore.getState().selectView(view); }
export function getBillingView() { return billingStore.getState().view; }
export function resetBillingNavigation() { billingStore.getState().resetNavigation(); }
export function openBillingPortal() { return billingStore.getState().openPortal(); }
export function isBillingInvoiceOpen() { return billingStore.getState().invoiceId !== null; }
