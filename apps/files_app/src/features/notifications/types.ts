export type NotificationTab = 'all' | 'unread' | 'requests';
export type NotificationConnection = 'stopped' | 'connecting' | 'connected' | 'degraded';
export interface NotificationRecord {
  readonly id: string; readonly kind: string; readonly title: string; readonly body: string; readonly link: string;
  readonly actor_user_id: string; readonly actor_display_name: string; readonly actor_email: string; readonly actor_avatar_url: string;
  readonly document_id: string; readonly document_name: string; readonly workspace_id: string; readonly workspace_name: string;
  readonly created_at: string; readonly read_at: string | null; readonly is_request?: boolean;
}
export interface NotificationSource { readonly id: string; readonly label: string }
export interface NotificationScope { workspace?: string; request?: boolean }
export interface NotificationPage { rows: readonly NotificationRecord[]; cursor: string | null; unreadCount: number | null }
export interface NotificationApi {
  list(scope: NotificationScope, cursor: string | null, signal: AbortSignal): Promise<NotificationPage>;
  count(signal: AbortSignal): Promise<number>;
  read(id: string, signal: AbortSignal): Promise<void>;
  readAll(scope: NotificationScope, signal: AbortSignal): Promise<void>;
  decide(row: NotificationRecord, action: 'approve' | 'deny', signal: AbortSignal): Promise<void>;
  decline(row: NotificationRecord, userId: string, signal: AbortSignal): Promise<void>;
  view(documentId: string, signal: AbortSignal): Promise<void>;
  verify(documentId: string, signal: AbortSignal): Promise<void>;
  ticket(signal: AbortSignal): Promise<string>;
}
export interface NotificationsHost {
  identity(): string;
  userId(): string;
  sources(): readonly NotificationSource[];
  readSource(identity: string): string | null;
  saveSource(source: string, identity: string): void;
  now(): number;
  confirmReadAll(scope: NotificationScope, label: string): Promise<boolean>;
  toast(message: string): void;
  dismiss(): void;
  navigate(url: string, external: boolean): void;
  viewerPath: string;
  documentsChanged(workspaceId: string, reload: boolean): void;
  workspaceLeft(workspaceId: string): void;
  refreshAccount(): Promise<void>;
}
export interface NotificationSocket {
  readonly readyState: number;
  addEventListener(type: 'open' | 'close' | 'error' | 'message', listener: (event: { data?: unknown }) => void): void;
  close(): void;
}
export interface NotificationsRuntime {
  online(): boolean;
  visible(): boolean;
  listenOnline(callback: () => void): () => void;
  listenVisibility(callback: () => void): () => void;
  socket(url: string): NotificationSocket;
  ticketUrl(ticket: string): string;
  timeout(callback: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  interval(callback: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}
