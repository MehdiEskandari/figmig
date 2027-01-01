import type { OwnerSession, ProductSettings, SettingsDraft, SettingsTab } from './types';
export const SETTINGS_TABS = ['general', 'sms', 'billing'] as const;
export const OWNER_SESSION_KEY = 'figma.admin_session';
export const ACTIVE_TAB_KEY = 'figma.viewer.product-settings-tab';
export function isSettingsTab(value: unknown): value is SettingsTab { return typeof value === 'string' && SETTINGS_TABS.some(tab => tab === value); }
export function readStoredOwnerSession(storage: Pick<Storage, 'getItem'> | null, now = Date.now()): OwnerSession | null {
  try {
    const raw = storage?.getItem(OWNER_SESSION_KEY), parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed.access_token !== 'string' || !parsed.access_token.trim() || /[\r\n\0]/.test(parsed.access_token)) return null;
    if (parsed.expires_at !== undefined && (!Number.isFinite(parsed.expires_at) || parsed.expires_at <= now)) return null;
    return { access_token: parsed.access_token, ...(parsed.expires_at === undefined ? {} : { expires_at: parsed.expires_at }) };
  } catch { return null; }
}
export function smsSandboxPreset() { return Object.freeze({ template_id: '123456', code_parameter: 'CODE', base_url: 'https://api.sms.ir', timeout_ms: '5000' }); }
export function nextSettingsTab(current: SettingsTab, key: string): SettingsTab {
  const index = Math.max(0, SETTINGS_TABS.indexOf(current));
  return key === 'Home' ? 'general' : key === 'End' ? 'billing' : key === 'ArrowRight' ? SETTINGS_TABS[(index + 1) % SETTINGS_TABS.length]! : key === 'ArrowLeft' ? SETTINGS_TABS[(index + SETTINGS_TABS.length - 1) % SETTINGS_TABS.length]! : current;
}
export const settingsFieldLocks: Readonly<Record<SettingsTab, Readonly<Record<string, string>>>> = {
  general: { product_name: 'FIGMA_PRODUCT_NAME', support_email: 'SUPPORT_EMAIL', public_base_url: 'PUBLIC_BASE_URL', default_locale: 'DEFAULT_LOCALE', default_timezone: 'DEFAULT_TIMEZONE', public_signup_enabled: 'PUBLIC_SIGNUP_ENABLED' },
  sms: { enabled: 'SMSIR_ENABLED', api_key: 'SMSIR_API_KEY', clear_api_key: 'SMSIR_API_KEY', template_id: 'SMSIR_TEMPLATE_ID', code_parameter: 'SMSIR_CODE_PARAMETER', base_url: 'SMSIR_BASE_URL', timeout_ms: 'SMSIR_TIMEOUT_MS', otp_ttl_seconds: 'PHONE_OTP_TTL_SECONDS', resend_after_seconds: 'PHONE_OTP_RESEND_SECONDS', max_attempts: 'PHONE_OTP_MAX_ATTEMPTS' },
  billing: { enabled: 'STRIPE_ENABLED', secret_key: 'STRIPE_SECRET_KEY', clear_secret_key: 'STRIPE_SECRET_KEY', webhook_secret: 'STRIPE_WEBHOOK_SECRET', clear_webhook_secret: 'STRIPE_WEBHOOK_SECRET', professional_price_id: 'STRIPE_PRICE_PROFESSIONAL', team_price_id: 'STRIPE_PRICE_TEAM', enterprise_price_id: 'STRIPE_PRICE_ENTERPRISE' },
};
export function fieldLocked(data: ProductSettings | null, section: SettingsTab, name: string) {
  const fields = settingsFieldLocks[section], env = Object.hasOwn(fields, name) ? fields[name] : undefined;
  return !!(env && data?.locks[section][env]);
}
export function settingsDraft(data: ProductSettings, tab: SettingsTab): SettingsDraft {
  if (tab === 'general') return { ...data.general };
  if (tab === 'sms') return { enabled: data.sms.enabled, api_key: '', clear_api_key: false, template_id: data.sms.template_id ? String(data.sms.template_id) : '', code_parameter: data.sms.code_parameter, base_url: data.sms.base_url, timeout_ms: String(data.sms.timeout_ms), otp_ttl_seconds: String(data.sms.otp_ttl_seconds), resend_after_seconds: String(data.sms.resend_after_seconds), max_attempts: String(data.sms.max_attempts), test_phone: '' };
  return { enabled: data.billing.enabled, secret_key: '', webhook_secret: '', clear_secret_key: false, clear_webhook_secret: false, professional_price_id: data.billing.professional_price_id, team_price_id: data.billing.team_price_id, enterprise_price_id: data.billing.enterprise_price_id };
}
export function settingsPayload(tab: SettingsTab, draft: SettingsDraft, data: ProductSettings) {
  const values = { ...draft }, baseline = settingsDraft(data, tab);
  for (const name of Object.keys(values)) if (fieldLocked(data, tab, name)) values[name] = baseline[name] ?? '';
  const text = (name: string) => typeof values[name] === 'string' ? values[name] as string : '';
  const bool = (name: string) => values[name] === true;
  if (tab === 'general') return { product_name: text('product_name'), support_email: text('support_email'), public_base_url: text('public_base_url'), default_locale: text('default_locale'), default_timezone: text('default_timezone'), public_signup_enabled: bool('public_signup_enabled') };
  if (tab === 'sms') return { enabled: bool('enabled'), api_key: text('api_key') || null, clear_api_key: bool('clear_api_key'), template_id: Number(text('template_id') || 0), code_parameter: text('code_parameter'), base_url: text('base_url'), timeout_ms: Number(text('timeout_ms')), otp_ttl_seconds: Number(text('otp_ttl_seconds')), resend_after_seconds: Number(text('resend_after_seconds')), max_attempts: Number(text('max_attempts')) };
  return { enabled: bool('enabled'), secret_key: text('secret_key') || null, webhook_secret: text('webhook_secret') || null, clear_secret_key: bool('clear_secret_key'), clear_webhook_secret: bool('clear_webhook_secret'), professional_price_id: text('professional_price_id'), team_price_id: text('team_price_id'), enterprise_price_id: text('enterprise_price_id') };
}
