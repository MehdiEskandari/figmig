import { responseObject as object, responseString as string } from './response';
export interface WorkspaceOverview {
  workspace_id: string; workspace_name: string;
  seats: { total: number; assigned: number; available: number; view_only: number; annual_assigned: number; monthly_assigned: number };
  billing: { plan: string; plan_label: string; renews_at: string | null; next_invoice_amount_cents: number; next_invoice_currency: string; next_invoice_due_at: string | null };
  ai_credits: { people_using: number; people_at_limit: number; reset_at: string | null; paid_credits_purchased: boolean };
}
function integer(value: unknown, nonnegative = false) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || (nonnegative && value < 0)) throw new Error('Invalid workspace amount or count');
  return value;
}
function currency(value: unknown) { if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) throw new Error('Invalid workspace currency'); return value; }
function optionalDate(value: unknown) { if (value == null) return null; const result = string(value); if (!Number.isFinite(Date.parse(result))) throw new Error('Invalid workspace date'); return result; }
export function parseWorkspaceOverview(value: unknown, id: string): WorkspaceOverview {
  const row = object(value), seats = object(row.seats), bill = object(row.billing), ai = object(row.ai_credits);
  if (row.workspace_id !== id) throw new Error('Mismatched billing workspace');
  if (typeof ai.paid_credits_purchased !== 'boolean') throw new Error('Invalid AI credit response');
  return { workspace_id: id, workspace_name: string(row.workspace_name),
    seats: { total: integer(seats.total, true), assigned: integer(seats.assigned, true), available: integer(seats.available, true), view_only: integer(seats.view_only, true), annual_assigned: integer(seats.annual_assigned, true), monthly_assigned: integer(seats.monthly_assigned, true) },
    billing: { plan: string(bill.plan), plan_label: string(bill.plan_label), renews_at: optionalDate(bill.renews_at), next_invoice_amount_cents: integer(bill.next_invoice_amount_cents), next_invoice_currency: currency(bill.next_invoice_currency), next_invoice_due_at: optionalDate(bill.next_invoice_due_at) },
    ai_credits: { people_using: integer(ai.people_using, true), people_at_limit: integer(ai.people_at_limit, true), reset_at: optionalDate(ai.reset_at), paid_credits_purchased: ai.paid_credits_purchased } };
}