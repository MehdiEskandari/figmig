import { parseWorkspaceOverview } from '../admin/workspace-overview';
import { responseObject as object, responseString as string, responseRows as rows } from '../admin/response';
import { parsePlanLimits } from '../admin/plan-limits';
import type { BillingHost, BillingInvoice, BillingOverview } from './types';
type Request = BillingHost['request'];
export class BillingAccessError extends Error {}
function integer(value: unknown, nonnegative = false) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || (nonnegative && value < 0)) throw new Error('Invalid billing amount or count');
  return value;
}
function currency(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) throw new Error('Invalid billing currency');
  return value;
}
function date(value: unknown): string { const result = string(value); if (!Number.isFinite(Date.parse(result))) throw new Error('Invalid billing date'); return result; }
const optionalDate = (value: unknown) => value == null ? null : date(value);
async function read(request: Request, id: string, endpoint: string, signal: AbortSignal, optional = false): Promise<unknown> {
  const response = await request(`/v1/workspaces/${encodeURIComponent(id)}/admin/${endpoint}`, { method: 'GET', signal });
  if (optional && response.status === 404) return null;
  if (response.status === 403 || response.status === 404) throw new BillingAccessError('Admin access required');
  if (!response.ok) throw new Error(`Could not load billing ${endpoint}`);
  return response.json();
}
export async function fetchBillingOverview(request: Request, id: string, signal: AbortSignal): Promise<BillingOverview> {
  return parseWorkspaceOverview(await read(request, id, 'overview', signal), id);
}

export async function fetchBillingLimits(request: Request, id: string, signal: AbortSignal) {
  const value = await read(request, id, 'plan-limits', signal, true); return value === null ? null : parsePlanLimits(value);
}
export async function fetchBillingInvoices(request: Request, id: string, signal: AbortSignal): Promise<BillingInvoice[]> {
  const data = object(await read(request, id, 'invoices', signal));
  return rows(data.invoices, row => {
    if (!['paid', 'open', 'void', 'uncollectible'].includes(String(row.status))) throw new Error('Invalid invoice status');
    const result: BillingInvoice = { id: string(row.id), number: string(row.number), period_start: date(row.period_start), period_end: date(row.period_end), issued_at: date(row.issued_at), paid_at: optionalDate(row.paid_at), amount_cents: integer(row.amount_cents), currency: currency(row.currency), status: row.status as BillingInvoice['status'] };
    if (Date.parse(result.period_end) < Date.parse(result.period_start)) throw new Error('Invalid invoice period');
    return result;
  });
}
export function portalUrl(value: unknown) {
  let url: URL;
  if (typeof value !== 'string') throw new Error('Stripe portal response missing URL');
  try { url = new URL(value); } catch { throw new Error('Stripe portal response contains an invalid URL'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Stripe portal response contains an unsafe URL');
  return url.href;
}
export async function createBillingPortal(request: Request, id: string, origin: string, signal: AbortSignal) {
  const response = await request('/v1/billing/customer-portal', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace_id: id, return_url: `${origin}/files/?billing=managed#admin/billing` }) });
  if (response.status === 503) throw new Error('Billing not configured on this server.');
  if (response.status === 403) throw new Error('Admin access required.');
  if (response.status === 400) throw new Error('No active Stripe subscription — upgrade first.');
  if (!response.ok) {
    let message = '';
    try { const body = object(await response.json()); message = typeof body.message === 'string' ? body.message : typeof body.error === 'string' ? body.error : ''; } catch { /* use fallback */ }
    throw new Error(message || `Could not open Stripe portal (${response.status})`);
  }
  return portalUrl(object(await response.json()).portal_url);
}
