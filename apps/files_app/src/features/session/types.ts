export interface Credential { access_token: string; expires_at: number | null }
export interface AccountSession extends Credential {
  user_id: string | null; email: string; display_name: string; avatar_url: string | null; added_at: number; active: boolean;
}
export type PublicAccount = Readonly<Pick<AccountSession, 'user_id' | 'email' | 'display_name' | 'avatar_url'>>;
export interface SessionCapture { readonly epoch: number; readonly identity: string }
export interface SessionSnapshot extends SessionCapture { readonly authenticated: boolean; readonly account: PublicAccount | null }
export type SessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface FilesSessionHost {
  storage: SessionStorage; persistent: SessionStorage; apiBase: string; fetch: typeof fetch;
  clearPendingInvite(): void; redirect(reason?: string): void; planLimit(message: string): void;
  now?(): number; schedule?(callback: () => void, delay: number): unknown; cancel?(handle: unknown): void;
  warn?(message: string, error: unknown): void;
}
export interface RequestPolicy { handlePlanLimit?: boolean }
