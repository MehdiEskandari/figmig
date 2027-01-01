(function (root) {
  'use strict';

  const TABS = ['general', 'sms', 'billing'];

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function icon(name) {
    return root.AdminIcons ? root.AdminIcons.svg(name) : '';
  }

  function formatDate(value) {
    if (!value) return 'Not saved yet';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Not saved yet' : date.toLocaleString();
  }

  function bool(value) {
    return Boolean(value);
  }

  function create(options) {
    const container = document.getElementById(options.containerId);
    const request = options.request;
    const notify = options.notify || (() => {});
    const setStatus = options.setStatus || (() => {});
    const apiBase = String(options.apiBase || '').replace(/\/+$/, '');
    const state = {
      activeTab: TABS.includes(window.location.search.match(/[?&]settings=([^&]+)/)?.[1])
        ? window.location.search.match(/[?&]settings=([^&]+)/)[1]
        : 'general',
      data: null,
      loaded: false,
      loading: false,
      busy: false,
    };

    function sourceBadge(source) {
      if (source === 'environment') {
        return '<span class="settings-source is-env">Environment override</span>';
      }
      if (source === 'database') {
        return '<span class="settings-source is-saved">Encrypted &amp; saved</span>';
      }
      return '<span class="settings-source">Not configured</span>';
    }

    function statusPill(ready, enabled, label) {
      const tone = ready ? 'is-ready' : enabled ? 'is-warning' : 'is-off';
      const copy = ready ? `${label} ready` : enabled ? `${label} incomplete` : `${label} off`;
      return `<span class="settings-health ${tone}"><i aria-hidden="true"></i>${escapeHtml(copy)}</span>`;
    }

    function lockFor(section, envName) {
      return bool(state.data?.locks?.[section]?.[envName]);
    }

    function lockNote(section, envName) {
      return lockFor(section, envName)
        ? `<span class="settings-field-lock">${icon('key')}Managed by <code>${escapeHtml(envName)}</code></span>`
        : '';
    }

    function disabled(section, envName) {
      return lockFor(section, envName) ? ' disabled data-env-locked="true"' : '';
    }

    function field({ label, name, value = '', type = 'text', hint = '', section, env, required = false, min, max, autocomplete = 'off', placeholder = '' }) {
      const limits = `${min !== undefined ? ` min="${min}"` : ''}${max !== undefined ? ` max="${max}"` : ''}`;
      return `
        <label class="settings-field">
          <span class="settings-label-row"><strong>${escapeHtml(label)}</strong>${section && env ? lockNote(section, env) : ''}</span>
          <input class="admin-input" name="${escapeHtml(name)}" type="${escapeHtml(type)}" value="${escapeHtml(value)}"
            placeholder="${escapeHtml(placeholder)}" autocomplete="${escapeHtml(autocomplete)}"${limits}${required ? ' required' : ''}${section && env ? disabled(section, env) : ''} />
          ${hint ? `<small>${hint}</small>` : ''}
        </label>`;
    }

    function toggle({ name, checked, title, description, section, env }) {
      return `
        <label class="settings-toggle-row${section && env && lockFor(section, env) ? ' is-locked' : ''}">
          <span><strong>${escapeHtml(title)}</strong><small>${escapeHtml(description)}</small>${section && env ? lockNote(section, env) : ''}</span>
          <span class="settings-switch">
            <input name="${escapeHtml(name)}" type="checkbox"${checked ? ' checked' : ''}${section && env ? disabled(section, env) : ''} />
            <i aria-hidden="true"></i>
          </span>
        </label>`;
    }

    function shell(content) {
      const sms = state.data.sms;
      const billing = state.data.billing;
      const readyCount = Number(sms.ready) + Number(billing.ready) + 1;
      return `
        <section class="settings-summary">
          <div class="settings-summary-copy">
            <span class="settings-kicker">Owner-controlled runtime</span>
            <h2>Configure the product without editing source files.</h2>
            <p>Secrets stay encrypted and hidden. Deployment environment variables keep priority when present.</p>
          </div>
          <div class="settings-summary-state">
            <strong>${readyCount}/3</strong>
            <span>areas operational</span>
            <small>Updated ${escapeHtml(formatDate(state.data.updated_at))}</small>
          </div>
        </section>
        ${!state.data.secret_storage_ready ? `
          <section class="settings-notice is-warning" role="status">
            ${icon('warning')}
            <div><strong>Secret storage needs a master key</strong><span>Set <code>FIGMA_SETTINGS_MASTER_KEY</code> (24+ random characters) before saving SMS.ir or Stripe credentials.</span></div>
          </section>` : ''}
        <div class="settings-tabbar" role="tablist" aria-label="Settings sections">
          ${[
            ['general', 'settings', 'General', 'Identity & access'],
            ['sms', 'phone', 'SMS', 'SMS.ir login'],
            ['billing', 'card', 'Billing', 'Stripe plans'],
          ].map(([key, iconName, label, caption]) => `
            <button type="button" role="tab" class="settings-tab${state.activeTab === key ? ' is-active' : ''}"
              aria-selected="${state.activeTab === key}" data-settings-tab="${key}">
              <span class="settings-tab-icon">${icon(iconName)}</span>
              <span><strong>${label}</strong><small>${caption}</small></span>
            </button>`).join('')}
        </div>
        <div class="settings-panel" role="tabpanel" data-settings-panel="${escapeHtml(state.activeTab)}">${content}</div>`;
    }

    function generalPanel() {
      const value = state.data.general;
      return `
        <form class="settings-form" data-settings-form="general">
          <div class="settings-grid">
            <section class="admin-panel settings-card">
              <div class="settings-card-header"><span class="settings-card-icon">${icon('settings')}</span><div><h3>Product identity</h3><p>Defaults used across public and operational surfaces.</p></div></div>
              <div class="settings-fields settings-fields--two">
                ${field({ label: 'Product name', name: 'product_name', value: value.product_name, section: 'general', env: 'FIGMA_PRODUCT_NAME', required: true, hint: 'Shown as the product identity in owner-managed surfaces.' })}
                ${field({ label: 'Support email', name: 'support_email', value: value.support_email, type: 'email', section: 'general', env: 'SUPPORT_EMAIL', placeholder: 'support@example.com', hint: 'Customer-facing contact for login and billing help.' })}
                ${field({ label: 'Public base URL', name: 'public_base_url', value: value.public_base_url, type: 'url', section: 'general', env: 'PUBLIC_BASE_URL', placeholder: 'https://app.example.com', hint: 'Canonical origin for links sent outside the application.' })}
                ${field({ label: 'Default locale', name: 'default_locale', value: value.default_locale, section: 'general', env: 'DEFAULT_LOCALE', placeholder: 'en', hint: 'BCP 47 language code, for example en or fa-IR.' })}
                ${field({ label: 'Default timezone', name: 'default_timezone', value: value.default_timezone, section: 'general', env: 'DEFAULT_TIMEZONE', placeholder: 'Asia/Tehran', hint: 'IANA timezone used for new accounts and operator dates.' })}
              </div>
            </section>
            <aside class="settings-side-stack">
              <section class="admin-panel settings-card">
                <div class="settings-card-header"><span class="settings-card-icon is-green">${icon('user')}</span><div><h3>Account creation</h3><p>Product-wide registration policy.</p></div></div>
                ${toggle({ name: 'public_signup_enabled', checked: value.public_signup_enabled, title: 'Allow public signup', description: 'New users can create an account with email and password.', section: 'general', env: 'PUBLIC_SIGNUP_ENABLED' })}
                <div class="settings-impact"><strong>Immediate effect</strong><p>When off, <code>/v1/auth/signup</code> rejects new registration. Existing users and owner login still work.</p></div>
              </section>
              <section class="settings-principle"><span>${icon('shield')}</span><div><strong>Owner scope</strong><p>Every change is written to the product-owner audit log. Workspace admins cannot read or change these values.</p></div></section>
            </aside>
          </div>
          <footer class="settings-actions"><span>Changes apply to the next request.</span><button class="admin-button admin-button--primary" type="submit">Save general settings</button></footer>
        </form>`;
    }

    function smsPanel() {
      const value = state.data.sms;
      return `
        <form class="settings-form" data-settings-form="sms">
          <section class="settings-provider-head admin-panel">
            <div class="settings-provider-brand"><span class="settings-provider-logo is-sms">SMS</span><div><h3>SMS.ir verification login</h3><p>Pattern-based OTP delivery for Iranian mobile numbers.</p></div></div>
            <div class="settings-provider-actions">${statusPill(value.ready, value.enabled, 'SMS login')}<a href="${escapeHtml(value.docs_url)}" target="_blank" rel="noreferrer">Official API docs ${icon('external-link')}</a></div>
          </section>
          <div class="settings-grid">
            <section class="admin-panel settings-card">
              <div class="settings-card-header"><span class="settings-card-icon is-purple">${icon('key')}</span><div><h3>Provider connection</h3><p>Use the API key and verification template from your SMS.ir panel.</p></div></div>
              ${toggle({ name: 'enabled', checked: value.enabled, title: 'Enable phone login', description: 'Send real login codes through SMS.ir.', section: 'sms', env: 'SMSIR_ENABLED' })}
              <div class="settings-fields settings-fields--two">
                <label class="settings-field settings-field--wide">
                  <span class="settings-label-row"><strong>API key</strong>${lockNote('sms', 'SMSIR_API_KEY')}${sourceBadge(value.api_key_source)}</span>
                  <input class="admin-input" name="api_key" type="password" autocomplete="new-password" placeholder="${value.api_key_configured ? 'Saved — enter a new key to replace it' : 'Paste the x-api-key from SMS.ir'}"${disabled('sms', 'SMSIR_API_KEY')} />
                  <small>The key is encrypted at rest and is never returned to this browser.</small>
                </label>
                ${field({ label: 'Template ID', name: 'template_id', value: value.template_id || '', type: 'number', min: 1, section: 'sms', env: 'SMSIR_TEMPLATE_ID', placeholder: '123456', hint: 'The numeric ID of your approved verification pattern.' })}
                ${field({ label: 'Code parameter', name: 'code_parameter', value: value.code_parameter, section: 'sms', env: 'SMSIR_CODE_PARAMETER', hint: 'Must exactly match the variable name in the SMS.ir pattern.' })}
                ${field({ label: 'API base URL', name: 'base_url', value: value.base_url, type: 'url', section: 'sms', env: 'SMSIR_BASE_URL', hint: 'Keep the official endpoint unless using a controlled proxy.' })}
                ${field({ label: 'Request timeout (ms)', name: 'timeout_ms', value: value.timeout_ms, type: 'number', min: 1000, max: 30000, section: 'sms', env: 'SMSIR_TIMEOUT_MS' })}
              </div>
              ${value.api_key_configured && value.api_key_source !== 'environment' ? '<label class="settings-clear-secret"><input type="checkbox" name="clear_api_key" /> Remove the saved API key</label>' : ''}
            </section>
            <aside class="settings-side-stack">
              <section class="admin-panel settings-card">
                <div class="settings-card-header"><span class="settings-card-icon is-amber">${icon('shield')}</span><div><h3>OTP security</h3><p>Short-lived challenges backed by Redis.</p></div></div>
                <div class="settings-fields settings-fields--three">
                  ${field({ label: 'Expires', name: 'otp_ttl_seconds', value: value.otp_ttl_seconds, type: 'number', min: 60, max: 600, section: 'sms', env: 'PHONE_OTP_TTL_SECONDS', hint: 'seconds' })}
                  ${field({ label: 'Resend after', name: 'resend_after_seconds', value: value.resend_after_seconds, type: 'number', min: 15, max: 300, section: 'sms', env: 'PHONE_OTP_RESEND_SECONDS', hint: 'seconds' })}
                  ${field({ label: 'Max tries', name: 'max_attempts', value: value.max_attempts, type: 'number', min: 3, max: 10, section: 'sms', env: 'PHONE_OTP_MAX_ATTEMPTS' })}
                </div>
                <div class="settings-impact"><strong>Built-in safeguards</strong><p>Six-digit OTPs, hashed Redis challenges, Iranian number normalization, per-IP and per-phone rate limits.</p></div>
              </section>
              <section class="admin-panel settings-card settings-test-card">
                <div><h3>Test before enabling</h3><p>Credential test is free. Delivery test sends one real verification SMS.</p></div>
                <button class="admin-button admin-button--secondary" type="button" data-settings-action="sms-credentials">Test credentials</button>
                <div class="settings-inline-test"><input class="admin-input" name="test_phone" type="tel" inputmode="tel" placeholder="09123456789" /><button class="admin-button admin-button--ghost" type="button" data-settings-action="sms-delivery">Send test</button></div>
                <div class="settings-test-result" data-settings-result="sms" hidden></div>
              </section>
            </aside>
          </div>
          <footer class="settings-actions"><span>Save before running a connection test.</span><button class="admin-button admin-button--primary" type="submit">Save SMS settings</button></footer>
        </form>`;
    }

    function billingPanel() {
      const value = state.data.billing;
      const webhookUrl = `${apiBase}${value.webhook_path}`;
      return `
        <form class="settings-form" data-settings-form="billing">
          <section class="settings-provider-head admin-panel">
            <div class="settings-provider-brand"><span class="settings-provider-logo is-stripe">S</span><div><h3>Stripe subscriptions</h3><p>Checkout, customer portal, price mapping, and signed lifecycle webhooks.</p></div></div>
            <div class="settings-provider-actions">${statusPill(value.ready, value.enabled, 'Billing')}<a href="${escapeHtml(value.docs_url)}" target="_blank" rel="noreferrer">Stripe key docs ${icon('external-link')}</a></div>
          </section>
          <div class="settings-grid">
            <section class="admin-panel settings-card">
              <div class="settings-card-header"><span class="settings-card-icon is-indigo">${icon('card')}</span><div><h3>Stripe connection</h3><p>Use test-mode keys until checkout and webhooks are verified end to end.</p></div></div>
              ${toggle({ name: 'enabled', checked: value.enabled, title: 'Enable paid billing', description: 'Allow workspaces to start and manage subscriptions.', section: 'billing', env: 'STRIPE_ENABLED' })}
              <div class="settings-fields">
                <label class="settings-field"><span class="settings-label-row"><strong>Secret key</strong>${lockNote('billing', 'STRIPE_SECRET_KEY')}${sourceBadge(value.secret_key_source)}</span><input class="admin-input" name="secret_key" type="password" autocomplete="new-password" placeholder="${value.secret_key_configured ? 'Saved — enter a new sk_ key to replace it' : 'sk_test_…'}"${disabled('billing', 'STRIPE_SECRET_KEY')} /><small>Server-side only. Never use a publishable <code>pk_</code> key here.</small></label>
                <label class="settings-field"><span class="settings-label-row"><strong>Webhook signing secret</strong>${lockNote('billing', 'STRIPE_WEBHOOK_SECRET')}${sourceBadge(value.webhook_secret_source)}</span><input class="admin-input" name="webhook_secret" type="password" autocomplete="new-password" placeholder="${value.webhook_secret_configured ? 'Saved — enter a new secret to replace it' : 'whsec_…'}"${disabled('billing', 'STRIPE_WEBHOOK_SECRET')} /><small>Copy the signing secret from the Stripe webhook endpoint, not the webhook ID.</small></label>
              </div>
              <div class="settings-secret-clears">
                ${value.secret_key_configured && value.secret_key_source !== 'environment' ? '<label><input type="checkbox" name="clear_secret_key" /> Remove secret key</label>' : ''}
                ${value.webhook_secret_configured && value.webhook_secret_source !== 'environment' ? '<label><input type="checkbox" name="clear_webhook_secret" /> Remove webhook secret</label>' : ''}
              </div>
            </section>
            <aside class="settings-side-stack">
              <section class="admin-panel settings-card">
                <div class="settings-card-header"><span class="settings-card-icon is-blue">${icon('external-link')}</span><div><h3>Webhook endpoint</h3><p>Add this HTTPS endpoint in Stripe Workbench.</p></div></div>
                <div class="settings-copy-row"><code>${escapeHtml(webhookUrl)}</code><button class="admin-icon-button" type="button" data-settings-copy="${escapeHtml(webhookUrl)}" aria-label="Copy webhook URL">${icon('copy')}</button></div>
                <div class="settings-event-list"><span>checkout.session.completed</span><span>customer.subscription.updated</span><span>customer.subscription.deleted</span></div>
              </section>
              <section class="admin-panel settings-card settings-test-card">
                <div><h3>Connection health</h3><p>Checks the configured key against the Stripe account endpoint. No charge is created.</p></div>
                <button class="admin-button admin-button--secondary" type="button" data-settings-action="billing-test">Test Stripe connection</button>
                <div class="settings-test-result" data-settings-result="billing" hidden></div>
              </section>
            </aside>
          </div>
          <section class="admin-panel settings-card settings-prices-card">
            <div class="settings-card-header"><span class="settings-card-icon is-green">${icon('chart')}</span><div><h3>Recurring price mapping</h3><p>Map each application plan to a recurring Stripe Price. Free remains internal and needs no Stripe price.</p></div></div>
            <div class="settings-fields settings-fields--three">
              ${field({ label: 'Professional', name: 'professional_price_id', value: value.professional_price_id, section: 'billing', env: 'STRIPE_PRICE_PROFESSIONAL', placeholder: 'price_…' })}
              ${field({ label: 'Team', name: 'team_price_id', value: value.team_price_id, section: 'billing', env: 'STRIPE_PRICE_TEAM', placeholder: 'price_…' })}
              ${field({ label: 'Enterprise', name: 'enterprise_price_id', value: value.enterprise_price_id, section: 'billing', env: 'STRIPE_PRICE_ENTERPRISE', placeholder: 'price_…' })}
            </div>
          </section>
          <footer class="settings-actions"><span>Stripe keys and webhook secrets are encrypted separately.</span><button class="admin-button admin-button--primary" type="submit">Save billing settings</button></footer>
        </form>`;
    }

    function render() {
      if (!state.data) {
        container.innerHTML = '<section class="admin-panel admin-loading-panel">Loading product settings…</section>';
        return;
      }
      const content = state.activeTab === 'sms' ? smsPanel() : state.activeTab === 'billing' ? billingPanel() : generalPanel();
      container.innerHTML = shell(content);
    }

    function formValue(form, name) {
      const input = form.elements.namedItem(name);
      return input ? input.value : '';
    }

    function formBool(form, name) {
      const input = form.elements.namedItem(name);
      return input ? input.checked : false;
    }

    async function save(form) {
      if (state.busy) return;
      const section = form.dataset.settingsForm;
      let body;
      if (section === 'general') {
        body = {
          product_name: formValue(form, 'product_name'),
          support_email: formValue(form, 'support_email'),
          public_base_url: formValue(form, 'public_base_url'),
          default_locale: formValue(form, 'default_locale'),
          default_timezone: formValue(form, 'default_timezone'),
          public_signup_enabled: formBool(form, 'public_signup_enabled'),
        };
      } else if (section === 'sms') {
        body = {
          enabled: formBool(form, 'enabled'),
          api_key: formValue(form, 'api_key') || null,
          clear_api_key: formBool(form, 'clear_api_key'),
          template_id: Number(formValue(form, 'template_id') || 0),
          code_parameter: formValue(form, 'code_parameter'),
          base_url: formValue(form, 'base_url'),
          timeout_ms: Number(formValue(form, 'timeout_ms')),
          otp_ttl_seconds: Number(formValue(form, 'otp_ttl_seconds')),
          resend_after_seconds: Number(formValue(form, 'resend_after_seconds')),
          max_attempts: Number(formValue(form, 'max_attempts')),
        };
      } else {
        body = {
          enabled: formBool(form, 'enabled'),
          secret_key: formValue(form, 'secret_key') || null,
          webhook_secret: formValue(form, 'webhook_secret') || null,
          clear_secret_key: formBool(form, 'clear_secret_key'),
          clear_webhook_secret: formBool(form, 'clear_webhook_secret'),
          professional_price_id: formValue(form, 'professional_price_id'),
          team_price_id: formValue(form, 'team_price_id'),
          enterprise_price_id: formValue(form, 'enterprise_price_id'),
        };
      }
      state.busy = true;
      form.classList.add('is-busy');
      try {
        const result = await request(`/v1/app-admin/settings/${section}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }, `Could not save ${section} settings.`);
        notify(result.message || 'Settings saved.', 'success');
        state.loaded = false;
        await load(true);
      } catch (error) {
        setStatus(error.message || 'Could not save settings.', 'error');
        notify(error.message || 'Could not save settings.', 'error');
      } finally {
        state.busy = false;
        form.classList.remove('is-busy');
      }
    }

    function showResult(section, message, tone) {
      const result = container.querySelector(`[data-settings-result="${section}"]`);
      if (!result) return;
      result.hidden = false;
      result.className = `settings-test-result is-${tone}`;
      result.textContent = message;
    }

    async function runTest(action, form) {
      if (state.busy) return;
      state.busy = true;
      try {
        if (action === 'billing-test') {
          showResult('billing', 'Checking Stripe…', 'loading');
          const result = await request('/v1/app-admin/settings/billing/test', { method: 'POST' }, 'Stripe test failed.');
          showResult('billing', `${result.message}${result.account_id ? ` Account ${result.account_id}.` : ''}`, 'success');
        } else {
          const mode = action === 'sms-delivery' ? 'delivery' : 'credentials';
          showResult('sms', mode === 'delivery' ? 'Sending a verification message…' : 'Checking SMS.ir credentials…', 'loading');
          const result = await request('/v1/app-admin/settings/sms/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode, phone: mode === 'delivery' ? formValue(form, 'test_phone') : null }),
          }, 'SMS.ir test failed.');
          const credit = result.credit !== undefined && result.credit !== null ? ` Credit: ${result.credit}.` : '';
          showResult('sms', `${result.message}${credit}`, 'success');
        }
      } catch (error) {
        showResult(action === 'billing-test' ? 'billing' : 'sms', error.message || 'Connection test failed.', 'error');
      } finally {
        state.busy = false;
      }
    }

    async function load(force = false) {
      if (state.loading || (state.loaded && !force)) return;
      state.loading = true;
      if (!state.data) render();
      try {
        state.data = await request('/v1/app-admin/settings', {}, 'Could not load product settings.');
        state.loaded = true;
        render();
      } catch (error) {
        container.innerHTML = `<section class="admin-panel settings-load-error">${icon('alert-circle')}<div><strong>Could not load settings</strong><p>${escapeHtml(error.message || 'The settings service is unavailable.')}</p><button class="admin-button admin-button--secondary" type="button" data-settings-retry>Try again</button></div></section>`;
        throw error;
      } finally {
        state.loading = false;
      }
    }

    container.addEventListener('click', async (event) => {
      const tab = event.target.closest('[data-settings-tab]');
      if (tab) {
        state.activeTab = tab.dataset.settingsTab;
        const url = new URL(window.location.href);
        url.searchParams.set('settings', state.activeTab);
        window.history.replaceState(null, '', url);
        render();
        return;
      }
      const retry = event.target.closest('[data-settings-retry]');
      if (retry) {
        state.loaded = false;
        await load(true);
        return;
      }
      const copy = event.target.closest('[data-settings-copy]');
      if (copy) {
        try {
          await navigator.clipboard.writeText(copy.dataset.settingsCopy);
          notify('Webhook URL copied.', 'success');
        } catch {
          notify('Clipboard access was unavailable.', 'error');
        }
        return;
      }
      const action = event.target.closest('[data-settings-action]');
      if (action) {
        await runTest(action.dataset.settingsAction, action.closest('form'));
      }
    });

    container.addEventListener('submit', (event) => {
      const form = event.target.closest('[data-settings-form]');
      if (!form) return;
      event.preventDefault();
      save(form);
    });

    return Object.freeze({ load });
  }

  root.AdminSettingsDashboard = Object.freeze({ create });
})(typeof window !== 'undefined' ? window : globalThis);
