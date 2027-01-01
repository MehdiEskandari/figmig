import type { NotificationPage, NotificationRecord, NotificationScope, NotificationSource } from './types';

export const NOTIFICATIONS_PAGE_SIZE = 10;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const string = (value: unknown) => typeof value === 'string' ? value : '';
export function decodeNotification(value: unknown): NotificationRecord | null {
  if (!object(value) || !string(value.id).trim() || !string(value.kind).trim()) return null;
  return Object.freeze({ id: string(value.id), kind: string(value.kind), title: string(value.title), body: string(value.body), link: string(value.link),
    actor_user_id: string(value.actor_user_id), actor_display_name: string(value.actor_display_name), actor_email: string(value.actor_email), actor_avatar_url: string(value.actor_avatar_url),
    document_id: string(value.document_id), document_name: string(value.document_name), workspace_id: string(value.workspace_id), workspace_name: string(value.workspace_name),
    created_at: string(value.created_at), read_at: string(value.read_at) || null, ...(typeof value.is_request === 'boolean' ? { is_request: value.is_request } : {}) });
}
export function decodeCount(value: unknown): number {
  if (!object(value) || typeof value.unread_count !== 'number' || !Number.isSafeInteger(value.unread_count) || value.unread_count < 0) throw new Error('Could not read the notification count.');
  return value.unread_count;
}
export function decodePage(value: unknown): NotificationPage {
  if (!object(value) || !Array.isArray(value.notifications)) throw new Error('Could not read notifications. Try again.');
  const rows: NotificationRecord[] = []; const seen = new Set<string>();
  for (const raw of value.notifications) {
    const row = decodeNotification(raw); if (!row) throw new Error('Could not read a notification. Try again.');
    if (!seen.has(row.id)) { seen.add(row.id); rows.push(row); }
  }
  if (value.next_cursor != null && typeof value.next_cursor !== 'string') throw new Error('Could not read the next notifications page.');
  return { rows: Object.freeze(rows), cursor: string(value.next_cursor) || null, unreadCount: value.unread_count === undefined ? null : decodeCount(value) };
}
const requestKinds = new Set(['document_shared', 'document_edit_requested', 'document_edit_request_approved', 'document_edit_request_denied', 'workspace_member_added', 'seat_request_approved', 'seat_request_denied']);
const resolvedKinds = new Set(['document_edit_request_approved', 'document_edit_request_denied', 'seat_request_approved', 'seat_request_denied']);
export function isNotificationRequest(row: NotificationRecord) { return row.is_request ?? requestKinds.has(row.kind); }
export function isNotificationActionable(row: NotificationRecord) { return isNotificationRequest(row) && !resolvedKinds.has(row.kind); }
export const legacySources = new Set(['mentions', 'comments', 'shares', 'workspace']);
export function notificationScope(source: string): NotificationScope { return source === 'all' || legacySources.has(source) ? {} : { workspace: source }; }
export function matchesNotificationSource(row: NotificationRecord, source: string) {
  if (source === 'all') return true;
  if (source === 'mentions') return row.kind === 'comment_mention' || row.kind.startsWith('comment.mention');
  if (source === 'comments') return row.kind.startsWith('comment.') || row.kind === 'comment_mention' || row.kind === 'comment_reply';
  if (source === 'shares') return row.kind.startsWith('share.') || row.kind === 'document_shared';
  if (source === 'workspace') return row.kind.startsWith('workspace.') || row.kind === 'workspace_member_added';
  return row.workspace_id === source;
}
export function matchesNotificationScope(row: NotificationRecord, scope: NotificationScope) { return (!scope.workspace || row.workspace_id === scope.workspace) && (!scope.request || isNotificationRequest(row)); }
export function notificationSources(input: readonly NotificationSource[]) {
  const result: NotificationSource[] = [{ id: 'all', label: 'All notifications' }]; const seen = new Set(['all']);
  for (const row of input) if (row && typeof row.id === 'string' && row.id && !seen.has(row.id)) { seen.add(row.id); result.push(Object.freeze({ id: row.id, label: row.label || 'Workspace' })); }
  return Object.freeze(result);
}
export function notificationDate(iso: string) { const date = new Date(iso); return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
