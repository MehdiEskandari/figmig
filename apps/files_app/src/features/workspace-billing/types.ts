import type { AdminReadHost } from '../admin/types';
export type BillingView = 'overview' | 'invoices' | 'ai-credits';
export type BillingPanel = 'annual' | 'monthly' | 'billed';
export type { WorkspaceOverview as BillingOverview } from '../admin/workspace-overview';
export interface BillingInvoice {
  id: string; number: string; period_start: string; period_end: string; issued_at: string; paid_at: string | null;
  amount_cents: number; currency: string; status: 'paid' | 'open' | 'void' | 'uncollectible';
}
export interface BillingContext { id: string; label: string }
export interface BillingHost extends AdminReadHost {
  workspace(): BillingContext;
  route(): string;
  origin: string;
  navigate(url: string): void;
  notify(message: string): void;
  modalChanged(): void;
}
export interface BillingCommands { upgrade(trigger: HTMLButtonElement): void; people(): void }
