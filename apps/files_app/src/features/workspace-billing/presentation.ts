export function billingPrice(cents: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
}
export function billingDate(value: string | null, year = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not available';
  return new Date(value).toLocaleDateString(undefined, { month: 'long', day: 'numeric', ...(year ? { year: 'numeric' as const } : {}) });
}
export function daysUntilReset(value: string | null, now = Date.now()) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return Math.max(0, Math.ceil((Date.parse(value) - now) / 86400000));
}
export const invoiceLabels = { paid: 'Paid', open: 'Open', void: 'Void', uncollectible: 'Uncollectible' } as const;
