import type { AvatarProps } from '@figmig/ui';
import { createNotificationApi } from '../features/notifications/api';
import { createNotificationsController } from '../features/notifications/controller';
import { isNotificationActionable, isNotificationRequest, notificationDate } from '../features/notifications/policy';
import { visibleNotifications } from '../features/notifications/store';
import type { NotificationRecord, NotificationsHost, NotificationSocket } from '../features/notifications/types';
import type { NotificationsMenuModel } from '../features/menus/notification-model';

export interface NotificationsBridge extends NotificationsHost {
  request(url: string, init?: RequestInit): Promise<Response>;
  ticketUrl(ticket: string): string;
  avatar(row: NotificationRecord): AvatarProps;
  relativeTime(iso: string): string;
  changed(): void;
  badge(count: number): void;
}
let controller: ReturnType<typeof createNotificationsController> | null = null;
let bridge: NotificationsBridge | null = null;
let dispose: (() => void) | null = null;
export function connectNotifications(host: NotificationsBridge) {
  dispose?.(); bridge = host;
  const next = createNotificationsController(createNotificationApi(host.request, window.location.origin), host, {
    online: () => navigator.onLine !== false,
    visible: () => document.visibilityState !== 'hidden',
    listenOnline(callback) { window.addEventListener('online', callback); return () => window.removeEventListener('online', callback); },
    listenVisibility(callback) { document.addEventListener('visibilitychange', callback); return () => document.removeEventListener('visibilitychange', callback); },
    socket: url => new WebSocket(url) as NotificationSocket,
    ticketUrl: ticket => host.ticketUrl(ticket),
    timeout: (callback, ms) => window.setTimeout(callback, ms), clearTimeout: id => window.clearTimeout(id as number),
    interval: (callback, ms) => window.setInterval(callback, ms), clearInterval: id => window.clearInterval(id as number),
  });
  controller = next;
  const unsubscribe = next.store.subscribe(state => {
    document.documentElement.dataset.userEventsConnectionState = state.connection;
    host.badge(state.unreadCount); host.changed();
  });
  const onHide = (event: PageTransitionEvent) => { if (!event.persisted) cleanup(); };
  const cleanup = () => {
    unsubscribe(); next.stop(); window.removeEventListener('pagehide', onHide);
    if (controller === next) { controller = null; bridge = null; dispose = null; }
  };
  window.addEventListener('pagehide', onHide); dispose = cleanup;
  return cleanup;
}
export const startNotifications = () => controller?.start();
export const stopNotifications = () => controller?.stop();
export const disposeNotifications = () => dispose?.();
export const syncNotificationSources = () => controller?.store.getState().syncSources();
export const loadNotifications = () => controller?.store.getState().load() || Promise.resolve();
export const refreshNotificationCount = () => controller?.store.getState().refreshCount() || Promise.resolve();
export const selectNotificationSource = (source: string) => controller?.store.getState().selectSource(source);
export const selectNotificationTab = (tab: string) => controller?.store.getState().selectTab(tab);
export const receiveNotification = (row: unknown) => controller?.store.getState().push(row) || false;
export const markAllNotifications = () => controller?.store.getState().markAll() || Promise.resolve();
export function notificationCommand(action: string, id = '', link = '') {
  const state = controller?.store.getState(); if (!state) return;
  if (action === 'retry') return state.retry();
  if (action === 'more') return state.more();
  if (action === 'accept') return state.accept(id);
  if (action === 'decline') return state.decline(id);
  if (action === 'open') return state.open(id, link);
}
export function notificationSnapshot() {
  const state = controller?.store.getState();
  if (!state) return Object.freeze({ list: Object.freeze([]), unreadCount: 0, loaded: false, loading: false, loadingMore: false, error: null, nextCursor: null, source: 'all', tab: 'all' });
  const { list, unreadCount, loaded, loading, loadingMore, error, nextCursor, source, tab } = state;
  return Object.freeze({ list, unreadCount, loaded, loading, loadingMore, error, nextCursor, source, tab });
}
export function notificationsMenuModel(): NotificationsMenuModel {
  const state = controller?.store.getState(), host = bridge;
  if (!state || !host) return { type: 'notifications', source: 'all', sourceLabel: 'All notifications', sources: [{ id: 'all', label: 'All notifications' }], tab: 'all', unreadCount: 0, requestCount: 0, rows: [], loading: true, error: false, hasMore: false, loadingMore: false };
  const { rows, unreadCount, requestCount } = visibleNotifications(state);
  return { type: 'notifications', source: state.source, sourceLabel: state.sources.find(row => row.id === state.source)?.label || 'All notifications', sources: state.sources,
    tab: state.tab, unreadCount, requestCount, loading: state.loading && !state.loaded, error: !!state.error, hasMore: !!state.nextCursor, loadingMore: state.loadingMore,
    rows: rows.map(row => ({ id: row.id, link: row.link, kind: row.kind, body: row.body, title: row.title, documentName: row.document_name,
      sender: row.actor_display_name || row.actor_email || 'Someone', time: host.relativeTime(row.created_at).replace(/^Edited\s+/, ''), date: notificationDate(row.created_at),
      unread: !row.read_at, request: isNotificationRequest(row), actionable: isNotificationActionable(row) && !state.completed[row.id], pending: !!state.pending[row.id], avatar: host.avatar(row),
    })) };
}
