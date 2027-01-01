import type { AdminAuditEntry } from './types';

export function responseObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid admin response');
  return value as Record<string, unknown>;
}
export function responseString(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid admin response');
  return value;
}
function optionalString(value: unknown) { return value == null ? null : responseString(value); }
export function responseRows<T extends { id: string }>(value: unknown, parse: (row: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(value)) throw new Error('Invalid admin list');
  const result = value.map(item => parse(responseObject(item))); const ids = new Set<string>();
  for (const item of result) {
    if (!item.id || ids.has(item.id)) throw new Error('Invalid admin row identity');
    ids.add(item.id);
  }
  return result;
}
export function parseAuditEntries(value: unknown): AdminAuditEntry[] {
  return responseRows(responseObject(value).entries, row => ({
    id: responseString(row.id), action: responseString(row.action), target_type: responseString(row.target_type),
    target_id: optionalString(row.target_id), actor_user_id: optionalString(row.actor_user_id),
    actor_display_name: optionalString(row.actor_display_name), note: optionalString(row.note), created_at: responseString(row.created_at),
  }));
}
