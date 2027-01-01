import type { Language, MessageKey } from './messages';
export type AuthMode = 'username' | 'signup' | 'signup_details' | 'forgot' | 'otp' | 'totp_challenge' | 'reset';
export type CredentialMode = 'phone' | 'email';
export type DraftField = 'phone' | 'otp' | 'username' | 'password' | 'signupEmail' | 'signupPassword' | 'signupDisplayName' | 'signupConfirmPassword' | 'forgotEmail' | 'totpCode' | 'resetPassword' | 'resetConfirmPassword';
export type Feedback = { key: MessageKey; params?: Record<string, string | number> } | { text: string };
export interface AccountSession {
  user_id: string | null; email: string; display_name: string; avatar_url: string | null;
  access_token: string; expires_at: number; added_at: number; active: boolean;
}
export type ApiResult = { status: number; ok: boolean; body: Record<string, unknown> };
export interface AuthDependencies {
  request(path: string, body: Record<string, string>, signal: AbortSignal): Promise<ApiResult>;
  prepareSession(token: Record<string, unknown>, signal: AbortSignal): Promise<AccountSession>;
  commitSession(session: AccountSession): void;
  storeVerificationNotice(): void;
  navigate(destination: string): void;
  clearResetLocation(): void;
  saveLanguage(lang: Language): void;
  now(): number;
  returnPath: string;
  allowDevelopmentCodes: boolean;
}
export interface AuthState extends Record<DraftField, string> {
  mode: AuthMode; credentialMode: CredentialMode; lang: Language; submitting: boolean;
  error: Feedback | null; success: Feedback | null; toast: Feedback | null;
  resetToken: string; challengeToken: string; phoneChallengeToken: string; forgotDevToken: string;
  resendAt: number; countdown: number;
  setField(field: DraftField, value: string): void;
  setMode(mode: AuthMode): void;
  setCredentialMode(mode: CredentialMode): void;
  setLanguage(lang: Language): void;
  submit(): Promise<void>;
  resend(): Promise<void>;
  continueDevelopmentReset(): void;
  fillDevelopmentAccount(email: string, password: string): void;
  tick(): void;
  clearToast(): void;
  dispose(): void;
}
