import type { EditorSettingsConfiguration, ProductSettings, SecretSource, SettingsErrorCode, SettingsResult, SettingsTab } from './types';
import { OWNER_SESSION_KEY, readStoredOwnerSession } from './policy';
export class SettingsRequestError extends Error {
  constructor(message: string, public readonly code: SettingsErrorCode) { super(message); }
}
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0;
const source = (value: unknown): SecretSource => value === 'environment' || value === 'database' ? value : 'none';
const https = (value: unknown, fallback: string) => { try { const url = new URL(text(value)); return url.protocol === 'https:' ? url.href : fallback; } catch { return fallback; } };
function parseResult(value: unknown): SettingsResult {
  const result = record(value) || {};
  return { ...(typeof result.message === 'string' ? { message: result.message } : {}), ...(typeof result.credit === 'number' && Number.isFinite(result.credit) ? { credit: result.credit } : {}), ...(typeof result.account_id === 'string' ? { account_id: result.account_id } : {}) };
}
export function parseProductSettings(value: unknown): ProductSettings {
  const root = record(value), general = record(root?.general), sms = record(root?.sms), billing = record(root?.billing);
  if (!root || !general || !sms || !billing) throw new SettingsRequestError('The settings API returned an invalid response.', 'invalid_response');
  const locks = record(root.locks);
  const sectionLocks = (section: string) => Object.freeze(Object.assign(Object.create(null), Object.fromEntries(Object.entries(record(locks?.[section]) || {}).filter(([, value]) => value === true))));
  return {
    general: { product_name: text(general.product_name), support_email: text(general.support_email), public_base_url: text(general.public_base_url), default_locale: text(general.default_locale), default_timezone: text(general.default_timezone), public_signup_enabled: general.public_signup_enabled === true },
    sms: { enabled: sms.enabled === true, template_id: number(sms.template_id), code_parameter: text(sms.code_parameter), base_url: text(sms.base_url), timeout_ms: number(sms.timeout_ms), otp_ttl_seconds: number(sms.otp_ttl_seconds), resend_after_seconds: number(sms.resend_after_seconds), max_attempts: number(sms.max_attempts), api_key_configured: sms.api_key_configured === true, api_key_source: source(sms.api_key_source), ready: sms.ready === true, docs_url: https(sms.docs_url, 'https://sms.ir/rest-api/') },
    billing: { enabled: billing.enabled === true, professional_price_id: text(billing.professional_price_id), team_price_id: text(billing.team_price_id), enterprise_price_id: text(billing.enterprise_price_id), secret_key_configured: billing.secret_key_configured === true, webhook_secret_configured: billing.webhook_secret_configured === true, secret_key_source: source(billing.secret_key_source), webhook_secret_source: source(billing.webhook_secret_source), ready: billing.ready === true, webhook_path: text(billing.webhook_path).startsWith('/v1/billing/') ? text(billing.webhook_path) : '/v1/billing/webhook', docs_url: https(billing.docs_url, 'https://docs.stripe.com/keys') },
    locks: { general: sectionLocks('general'), sms: sectionLocks('sms'), billing: sectionLocks('billing') }, updated_at: typeof root.updated_at === 'string' ? root.updated_at : null, secret_storage_ready: root.secret_storage_ready === true,
  };
}
export function createEditorSettingsRepository(configuration: EditorSettingsConfiguration) {
  const apiBase = configuration.apiBase.replace(/\/+$/, '');
  function ownerRaw() { try { return configuration.storage?.getItem(OWNER_SESSION_KEY) || null; } catch { return null; } }
  async function request(path: string, signal: AbortSignal, init: RequestInit = {}): Promise<unknown> {
    const raw = ownerRaw(), session = readStoredOwnerSession(configuration.storage);
    if (!session) throw new SettingsRequestError('Product-owner login is required.', 'owner_session_required');
    const assertCurrent = () => {
      if (signal.aborted) throw new SettingsRequestError('Settings request was cancelled.', 'cancelled');
      if (ownerRaw() !== raw) throw new SettingsRequestError('The product-owner session changed. Retry to load its settings.', 'session_changed');
    };
    const headers = new Headers(init.headers); headers.set('X-Figma-Admin-Session', session.access_token);
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    let response: Response;
    try { assertCurrent(); response = await configuration.fetchFn(`${apiBase}${path}`, { ...init, signal, headers }); }
    catch (error) { assertCurrent(); if (error instanceof SettingsRequestError) throw error; throw new SettingsRequestError(error instanceof Error ? error.message : 'Could not reach the settings API.', 'network'); }
    assertCurrent();
    let payload: unknown = null;
    try { const body = await response.text(); payload = body ? JSON.parse(body) : null; } catch { assertCurrent(); }
    assertCurrent();
    if (response.status === 401 || response.status === 403) {
      try { if (ownerRaw() === raw) configuration.storage?.removeItem(OWNER_SESSION_KEY); } catch { /* Storage may be blocked. */ }
      throw new SettingsRequestError('The product-owner session expired.', 'owner_session_required');
    }
    if (!response.ok) throw new SettingsRequestError(text(record(payload)?.message, `Settings request failed (${response.status}).`), 'request');
    if (!record(payload)) throw new SettingsRequestError('The settings API returned an invalid response.', 'invalid_response');
    return payload;
  }
  return {
    apiBase,
    async load(signal: AbortSignal) { return parseProductSettings(await request('/v1/app-admin/settings', signal)); },
    async save(section: SettingsTab, payload: object, signal: AbortSignal) { return parseResult(await request(`/v1/app-admin/settings/${section}`, signal, { method: 'PUT', body: JSON.stringify(payload) })); },
    async test(action: 'sms-credentials' | 'sms-delivery' | 'billing-test', phone: string, signal: AbortSignal) {
      const billing = action === 'billing-test';
      return parseResult(await request(`/v1/app-admin/settings/${billing ? 'billing' : 'sms'}/test`, signal, { method: 'POST', ...(billing ? {} : { body: JSON.stringify({ mode: action === 'sms-delivery' ? 'delivery' : 'credentials', phone: action === 'sms-delivery' ? phone : null }) }) }));
    },
  };
}
