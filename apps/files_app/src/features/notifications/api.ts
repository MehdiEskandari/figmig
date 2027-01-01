import { decodeCount, decodePage, NOTIFICATIONS_PAGE_SIZE } from './policy';
import type { NotificationApi, NotificationRecord, NotificationScope } from './types';

export function createNotificationApi(request: (url: string, init?: RequestInit) => Promise<Response>, origin: string): NotificationApi {
  function query(scope: NotificationScope, cursor?: string | null, page = false) {
    const params = new URLSearchParams();
    if (page) params.set('limit', String(NOTIFICATIONS_PAGE_SIZE));
    if (scope.workspace) params.set('workspace', scope.workspace);
    if (scope.request) params.set('request', 'true');
    if (cursor) params.set('cursor', cursor);
    return params.size ? `?${params}` : '';
  }
  async function checked(url: string, init: RequestInit, missingOk = false) {
    const response = await request(url, init);
    if (!response.ok && !(missingOk && response.status === 404)) {
      const body: unknown = await response.json().catch(() => null);
      const detail = body && typeof body === 'object' && 'message' in body && typeof body.message === 'string' ? body.message : '';
      throw new Error(detail || `Notification request failed (${response.status}). Try again.`);
    }
    return response;
  }
  const documentPath = (id: string) => `/v1/documents/${encodeURIComponent(id)}`;
  return {
    async list(scope, cursor, signal) { return decodePage(await (await checked(`/v1/notifications${query(scope, cursor, true)}`, { signal })).json()); },
    async count(signal) { return decodeCount(await (await checked('/v1/notifications/unread-count', { signal })).json()); },
    async read(id, signal) { await checked(`/v1/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', signal }, true); },
    async readAll(scope, signal) { await checked(`/v1/notifications/read-all${query(scope)}`, { method: 'POST', signal }); },
    async decide(row, action, signal) {
      let requestId = ''; try { requestId = new URL(row.link, origin).searchParams.get('edit-request') || ''; } catch { /* malformed link */ }
      if (!row.document_id || !requestId) throw new Error('This edit request is missing its document or request id');
      await checked(`${documentPath(row.document_id)}/edit-requests/${encodeURIComponent(requestId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }), signal });
    },
    async decline(row: NotificationRecord, userId, signal) {
      if (row.kind === 'document_edit_requested') return this.decide(row, 'deny', signal);
      if (row.kind === 'document_shared' && row.document_id) await checked(`${documentPath(row.document_id)}/share/${encodeURIComponent(userId)}`, { method: 'DELETE', signal }, true);
      else if (row.kind === 'workspace_member_added' && row.workspace_id) await checked(`/v1/workspaces/${encodeURIComponent(row.workspace_id)}/membership`, { method: 'DELETE', signal }, true);
    },
    async view(id, signal) { await checked(`${documentPath(id)}/viewed`, { method: 'POST', keepalive: true, signal }); },
    async verify(id, signal) { await checked(documentPath(id), { signal }); },
    async ticket(signal) {
      const body: unknown = await (await checked('/v1/realtime/user-events-ticket', { method: 'POST', signal })).json();
      if (!body || typeof body !== 'object' || !('ticket' in body) || typeof body.ticket !== 'string' || !body.ticket.trim()) throw new Error('Notification ticket unavailable.');
      return body.ticket.trim();
    },
  };
}
