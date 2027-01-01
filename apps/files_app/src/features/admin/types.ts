export interface AdminAuditEntry {
  id: string; action: string; target_type: string; target_id: string | null;
  actor_user_id: string | null; actor_display_name: string | null; note: string | null; created_at: string;
}
export type AdminLoadError = 'no_access' | 'failed' | 'identity' | '';
export interface AdminReadHost {
  request(url: string, init: RequestInit): Promise<Response>;
  identity(): string;
}
