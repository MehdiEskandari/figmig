export type SettingsTab = 'general' | 'sms' | 'billing';
export type SecretSource = 'environment' | 'database' | 'none';
export interface GeneralSettings { product_name: string; support_email: string; public_base_url: string; default_locale: string; default_timezone: string; public_signup_enabled: boolean }
export interface SmsSettings { enabled: boolean; template_id: number; code_parameter: string; base_url: string; timeout_ms: number; otp_ttl_seconds: number; resend_after_seconds: number; max_attempts: number; api_key_configured: boolean; api_key_source: SecretSource; ready: boolean; docs_url: string }
export interface BillingSettings { enabled: boolean; professional_price_id: string; team_price_id: string; enterprise_price_id: string; secret_key_configured: boolean; webhook_secret_configured: boolean; secret_key_source: SecretSource; webhook_secret_source: SecretSource; ready: boolean; webhook_path: string; docs_url: string }
export interface ProductSettings { general: GeneralSettings; sms: SmsSettings; billing: BillingSettings; locks: Record<SettingsTab, Readonly<Record<string, boolean>>>; updated_at: string | null; secret_storage_ready: boolean }
export type SettingsDraft = Readonly<Record<string, string | boolean>>;
export interface SettingsResult { message?: string; credit?: number; account_id?: string }
export interface OwnerSession { access_token: string; expires_at?: number }
export interface EditorSettingsConfiguration {
  apiBase: string;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  fetchFn: typeof fetch;
  notify(message: string): void;
  copyText(value: string): Promise<void>;
}
export type SettingsErrorCode = 'owner_session_required' | 'session_changed' | 'network' | 'request' | 'invalid_response' | 'cancelled';
export interface SettingsFailure { code: SettingsErrorCode; message: string }
