import { useStore } from 'zustand';
import { editorSettingsStore } from '../../features/editor-settings/store';
import { SettingsExternalIcon, SettingsHealth } from '../atoms/SettingsIndicators';
import { SettingsCardHeader, SettingsClearSecret, SettingsField, SettingsFooter, SettingsTestResult, SettingsToggle } from '../molecules/SettingsFormControls';
export function GeneralSettingsPanel() {
  return <><div className="editor-settings-grid">
    <section className="editor-settings-card"><SettingsCardHeader number="01" title="Product identity" subtitle="Canonical defaults used by public and operational surfaces."/>
      <div className="editor-settings-fields is-two">
        <SettingsField label="Product name" name="product_name" required/>
        <SettingsField label="Support email" name="support_email" type="email" placeholder="support@example.com"/>
        <SettingsField label="Public base URL" name="public_base_url" type="url" placeholder="https://app.example.com" wide/>
        <SettingsField label="Default locale" name="default_locale" placeholder="en or fa-IR"/>
        <SettingsField label="Default timezone" name="default_timezone" placeholder="Asia/Tehran"/>
      </div>
    </section>
    <aside className="editor-settings-stack"><section className="editor-settings-card">
      <SettingsCardHeader number="02" title="Account creation" subtitle="One product-wide registration policy."/>
      <SettingsToggle name="public_signup_enabled" title="Allow public signup" description="New users can create an account with email and password."/>
      <div className="editor-settings-callout"><strong>Immediate effect</strong><p>When disabled, <code>/v1/auth/signup</code> rejects new registration. Existing accounts keep working.</p></div>
    </section><section className="editor-settings-principle"><strong>Owner controlled</strong><p>Every change is audited. Workspace admins cannot read provider secrets or change these values.</p></section></aside>
  </div><SettingsFooter label="Save general settings"/></>;
}
export function SmsSettingsPanel() {
  const { data, busy, draft, change, runTest, applySandboxDefaults } = useStore(editorSettingsStore);
  if (!data) return null;
  const value = data.sms;
  return <><section className="editor-settings-provider">
    <div><span className="editor-settings-provider-mark is-sms">SMS</span><div><h3>SMS.ir verification login</h3><p>Pattern-based OTP delivery for Iranian mobile numbers.</p></div></div>
    <div><SettingsHealth ready={value.ready} enabled={value.enabled} label="SMS login"/><a href={value.docs_url} target="_blank" rel="noreferrer">Official REST API <SettingsExternalIcon/></a></div>
  </section><div className="editor-settings-grid">
    <section className="editor-settings-card"><SettingsCardHeader number="01" title="Provider connection" subtitle="Use an API key and an approved Verify template from the SMS.ir panel."/>
      <SettingsToggle name="enabled" title="Enable phone login" description="Send real sign-in codes through SMS.ir."/>
      <SettingsField label="API key" name="api_key" type="password" wide source={value.api_key_source} placeholder={value.api_key_configured ? 'Saved — enter a new key to replace it' : 'Paste your SMS.ir x-api-key'} hint="Encrypted at rest and never returned to this browser."/>
      <div className="editor-settings-fields is-two">
        <SettingsField label="Template ID" name="template_id" type="number" min={1} placeholder="123456"/>
        <SettingsField label="Code parameter" name="code_parameter" hint="Case-sensitive; omit the # characters."/>
        <SettingsField label="API base URL" name="base_url" type="url"/>
        <SettingsField label="Request timeout (ms)" name="timeout_ms" type="number" min={1000} max={30000}/>
      </div>
      {value.api_key_configured && value.api_key_source !== 'environment' && <SettingsClearSecret name="clear_api_key" label="Remove saved API key" className="editor-settings-remove-secret"/>}
    </section>
    <aside className="editor-settings-stack">
      <section className="editor-settings-card editor-settings-setup-card"><SettingsCardHeader number="02" title="Fast setup" subtitle="Use the provider’s Sandbox before enabling production login."/>
        <ol className="editor-settings-steps"><li>Create a Sandbox API key in <strong>Developers → API keys</strong>.</li><li>Apply the official template <code>123456</code> with parameter <code>CODE</code>.</li><li>Save, test credentials, then send a delivery test.</li></ol>
        <button className="editor-settings-button" type="button" data-editor-settings-action="sms-sandbox" disabled={busy} onClick={applySandboxDefaults}>Use sandbox defaults</button>
        <small>Sandbox responses are simulated: no SMS is sent and no credit is charged.</small>
      </section>
      <section className="editor-settings-card"><SettingsCardHeader number="03" title="OTP security" subtitle="Short-lived challenges backed by Redis."/>
        <div className="editor-settings-fields is-three">
          <SettingsField label="Expires" name="otp_ttl_seconds" type="number" min={60} max={600} hint="seconds"/>
          <SettingsField label="Resend" name="resend_after_seconds" type="number" min={15} max={300} hint="seconds"/>
          <SettingsField label="Max tries" name="max_attempts" type="number" min={3} max={10}/>
        </div>
      </section>
      <section className="editor-settings-card editor-settings-test-card"><SettingsCardHeader number="04" title="Connection test" subtitle="Credential checks are free. Delivery uses the configured template."/>
        <div className="editor-settings-test-actions"><button className="editor-settings-button" type="button" data-editor-settings-action="sms-credentials" disabled={busy} onClick={() => void runTest('sms-credentials')}>Test credentials</button><input name="test_phone" type="tel" inputMode="tel" placeholder="09123456789" aria-label="Test phone number" value={String(draft.test_phone || '')} disabled={busy} onChange={event => change('test_phone', event.target.value)}/><button className="editor-settings-button" type="button" data-editor-settings-action="sms-delivery" disabled={busy} onClick={() => void runTest('sms-delivery')}>Send test</button></div>
        <SettingsTestResult section="sms"/>
      </section>
    </aside>
  </div><SettingsFooter label="Save SMS settings" note="Save before running connection tests."/></>;
}
export function BillingSettingsPanel() {
  const { data, apiBase, busy, runTest, copyWebhookUrl } = useStore(editorSettingsStore);
  if (!data) return null;
  const value = data.billing, webhookUrl = `${apiBase}${value.webhook_path}`;
  return <><section className="editor-settings-provider">
    <div><span className="editor-settings-provider-mark is-stripe">S</span><div><h3>Stripe subscriptions</h3><p>Checkout, customer portal, price mapping, and signed webhooks.</p></div></div>
    <div><SettingsHealth ready={value.ready} enabled={value.enabled} label="Billing"/><a href={value.docs_url} target="_blank" rel="noreferrer">Stripe key docs <SettingsExternalIcon/></a></div>
  </section><div className="editor-settings-grid">
    <section className="editor-settings-card"><SettingsCardHeader number="01" title="Stripe connection" subtitle="Start with test-mode keys until checkout and webhook delivery pass end to end."/>
      <SettingsToggle name="enabled" title="Enable paid billing" description="Allow workspaces to start and manage subscriptions."/>
      <SettingsField label="Secret key" name="secret_key" type="password" wide source={value.secret_key_source} placeholder={value.secret_key_configured ? 'Saved — enter a new key to replace it' : 'sk_test_…'} hint={<>Server-side key only; never paste a publishable <code>pk_</code> key.</>}/>
      <SettingsField label="Webhook signing secret" name="webhook_secret" type="password" wide source={value.webhook_secret_source} placeholder={value.webhook_secret_configured ? 'Saved — enter a new secret to replace it' : 'whsec_…'}/>
      <div className="editor-settings-secret-clears">
        {value.secret_key_configured && value.secret_key_source !== 'environment' && <SettingsClearSecret name="clear_secret_key" label="Remove secret key"/>}
        {value.webhook_secret_configured && value.webhook_secret_source !== 'environment' && <SettingsClearSecret name="clear_webhook_secret" label="Remove webhook secret"/>}
      </div>
    </section><aside className="editor-settings-stack">
      <section className="editor-settings-card"><SettingsCardHeader number="02" title="Webhook endpoint" subtitle="Add this HTTPS endpoint in Stripe Workbench."/>
        <div className="editor-settings-copy-row"><code>{webhookUrl}</code><button className="editor-settings-icon-button" type="button" data-editor-settings-copy={webhookUrl} aria-label="Copy webhook URL" onClick={() => void copyWebhookUrl()}>Copy</button></div>
        <div className="editor-settings-events"><span>checkout.session.completed</span><span>customer.subscription.updated</span><span>customer.subscription.deleted</span></div>
      </section>
      <section className="editor-settings-card editor-settings-test-card"><SettingsCardHeader number="03" title="Connection health" subtitle="Checks the Stripe account endpoint without creating a charge."/>
        <button className="editor-settings-button" type="button" data-editor-settings-action="billing-test" disabled={busy} onClick={() => void runTest('billing-test')}>Test Stripe connection</button><SettingsTestResult section="billing"/>
      </section>
    </aside>
  </div><section className="editor-settings-card editor-settings-prices-card"><SettingsCardHeader number="04" title="Recurring price mapping" subtitle="Map application plans to recurring Stripe Price IDs. Free stays internal."/>
    <div className="editor-settings-fields is-three"><SettingsField label="Professional" name="professional_price_id" placeholder="price_…"/><SettingsField label="Team" name="team_price_id" placeholder="price_…"/><SettingsField label="Enterprise" name="enterprise_price_id" placeholder="price_…"/></div>
  </section><SettingsFooter label="Save billing settings"/></>;
}
