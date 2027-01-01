import assert from 'node:assert/strict';
export function createEditorSettingsFixture() {
  return { updated_at: null, secret_storage_ready: true, locks: { general: { SUPPORT_EMAIL: true }, sms: {}, billing: {} },
    general: { product_name: 'Figmig', support_email: 'support@example.test', public_base_url: 'https://example.test', default_locale: 'en', default_timezone: 'UTC', public_signup_enabled: true },
    sms: { enabled: false, ready: false, docs_url: 'https://sms.ir', api_key_configured: false, api_key_source: 'unset', template_id: 123456, code_parameter: 'CODE', base_url: 'https://api.sms.ir', timeout_ms: 5000, otp_ttl_seconds: 180, resend_after_seconds: 60, max_attempts: 5 },
    billing: { enabled: false, ready: false, docs_url: 'https://docs.stripe.com/keys', secret_key_configured: false, secret_key_source: 'unset', webhook_secret_configured: false, webhook_secret_source: 'unset', webhook_path: '/v1/billing/webhook', professional_price_id: '', team_price_id: '', enterprise_price_id: '' }
  };
}
export async function checkEditorSettings({ page, checks, shot }) {
  const pattern = '**/v1/app-admin/settings{,/**}', requests = [], fixture = createEditorSettingsFixture();
  let failNext = 0, pendingResponse = null, holdNext = false;
  const respond = async route => {
    const request = route.request(), method = request.method(), path = new URL(request.url()).pathname;
    assert.equal(request.headers()['x-figma-admin-session'], 'isolated-settings-fixture');
    const body = request.postDataJSON(); requests.push({ method, path, body });
    if (holdNext) { holdNext = false; await new Promise(resolve => { pendingResponse = resolve; }); }
    if (failNext) { const status = failNext; failNext = 0; await route.fulfill({ status, json: { message: 'Isolated settings fixture error.' } }); return; }
    if (method === 'GET') { await route.fulfill({ status: 200, json: fixture }); return; }
    if (path.endsWith('/test')) { await route.fulfill({ status: 200, json: path.includes('/sms/') ? { message: 'Fixture SMS check passed.', credit: 42 } : { message: 'Fixture Stripe check passed.', account_id: 'acct_fixture' } }); return; }
    const section = path.split('/').at(-1);
    for (const [name, value] of Object.entries(body)) {
      if (['api_key', 'secret_key', 'webhook_secret'].includes(name)) { if (value) { fixture[section][`${name}_configured`] = true; fixture[section][`${name}_source`] = 'database'; } }
      else if (name.startsWith('clear_')) { if (value) { const key = name.slice(6); fixture[section][`${key}_configured`] = false; fixture[section][`${key}_source`] = 'unset'; } }
      else fixture[section][name] = value;
    }
    await route.fulfill({ status: 200, json: { message: 'Fixture settings saved.' } });
  };
  const open = async () => {
    await page.locator('#sidebar-menu-trigger:visible, #sidebar-left-rail-main-menu-trigger:visible').first().click();
    await page.locator('[data-sidebar-main-menu-action="help-account"]').hover();
    await page.locator('[data-sidebar-main-item-action="app.open-product-settings"]').click();
    await page.locator('[data-editor-settings-dialog]').waitFor();
  };
  const panel = tab => page.locator(`[data-editor-settings-form="${tab}"]`);
  const assertDialogFocus = async () => assert.equal(await page.evaluate(() => {
    const active = document.activeElement;
    return !!document.querySelector('[data-editor-settings-dialog]')?.contains(active) && !active.matches(':disabled');
  }), true, 'Settings keeps keyboard focus inside the active dialog');
  const waitForHeldResponse = async () => {
    for (let tries = 0; !pendingResponse && tries < 100; tries++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(pendingResponse);
  };
  const owner = () => page.evaluate(() => localStorage.setItem('figma.admin_session', JSON.stringify({ access_token: 'isolated-settings-fixture', expires_at: Date.now() + 3600000 })));
  await page.route(pattern, respond);
  try {
    await page.evaluate(() => { localStorage.removeItem('figma.admin_session'); localStorage.removeItem('figma.viewer.product-settings-tab'); });
    await open(); await page.locator('.editor-settings-gate').waitFor();
    assert.equal(requests.length, 0);
    const login = page.locator('.editor-settings-gate a'); assert.equal(await login.getAttribute('href'), '/admin/login/'); assert.equal(await login.getAttribute('rel'), 'noopener');
    await shot('settings-owner-required');
    await page.locator('[data-editor-settings-retry]').focus(); await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close product settings');
    checks.push('Settings owner gate avoids unauthenticated requests, preserves owner-login link and traps modal tab focus');
    await owner(); await page.locator('[data-editor-settings-retry]').click(); await panel('general').waitFor();
    assert.equal(await panel('general').locator('[name=support_email]').isDisabled(), true);
    await shot('settings-general');
    await panel('general').locator('[name=product_name]').fill('Fixture renamed product');
    await panel('general').locator('[type=submit]').click();
    await page.waitForFunction(() => !document.querySelector('[data-editor-settings-form]')?.classList.contains('is-busy'));
    await assertDialogFocus();
    const general = requests.find(request => request.method === 'PUT' && request.path.endsWith('/general'));
    assert.equal(general.body.product_name, 'Fixture renamed product'); assert.equal(general.body.support_email, 'support@example.test');
    await page.locator('#editor-settings-tab-general').focus(); await page.keyboard.press('ArrowRight'); await panel('sms').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'editor-settings-tab-sms');
    checks.push('Settings General persists explicit fields with environment-locked value intact; tabs own ArrowRight focus');
    await shot('settings-sms');
    await page.locator('[data-editor-settings-action=sms-sandbox]').click();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('name')), 'api_key');
    await panel('sms').locator('[name=api_key]').fill('fixture-private-key');
    await panel('sms').locator('[type=submit]').click();
    await page.waitForFunction(() => !document.querySelector('[data-editor-settings-form]')?.classList.contains('is-busy'));
    await assertDialogFocus();
    assert.equal(await panel('sms').locator('[name=api_key]').inputValue(), '');
    await page.locator('[data-editor-settings-action=sms-credentials]').click();
    await page.waitForFunction(() => document.querySelector('[data-editor-settings-result=sms]')?.textContent.includes('Credit: 42.'));
    await assertDialogFocus();
    await panel('sms').locator('[name=test_phone]').fill('09123456789'); await page.locator('[data-editor-settings-action=sms-delivery]').click();
    await page.waitForFunction(() => document.querySelector('[data-editor-settings-result=sms]')?.dataset.tone === 'success');
    await assertDialogFocus();
    const smsTests = requests.filter(request => request.path.endsWith('/sms/test'));
    assert.deepEqual(smsTests.map(request => request.body), [{ mode: 'credentials', phone: null }, { mode: 'delivery', phone: '09123456789' }]);
    checks.push('Settings SMS sandbox focus, secret replacement/reset and credential/delivery commands use isolated fixture contracts');
    await page.locator('#editor-settings-tab-billing').click(); await shot('settings-billing');
    await panel('billing').locator('[name=secret_key]').fill('sk_test_fixture'); await panel('billing').locator('[name=webhook_secret]').fill('whsec_fixture');
    await panel('billing').locator('[name=team_price_id]').fill('price_fixture_team'); await panel('billing').locator('[type=submit]').click();
    await page.waitForFunction(() => !document.querySelector('[data-editor-settings-form]')?.classList.contains('is-busy'));
    await assertDialogFocus();
    assert.equal(await panel('billing').locator('[name=secret_key]').inputValue(), ''); assert.equal(await panel('billing').locator('[name=webhook_secret]').inputValue(), '');
    holdNext = true; await page.locator('[data-editor-settings-action=billing-test]').click();
    await waitForHeldResponse();
    assert.equal(await page.locator('[data-editor-settings-action=billing-test]').isDisabled(), true);
    await assertDialogFocus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close product settings');
    pendingResponse(); pendingResponse = null;
    await page.waitForFunction(() => document.querySelector('[data-editor-settings-result=billing]')?.textContent.includes('Account acct_fixture.'));
    await assertDialogFocus();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Close product settings');
    assert.equal(requests.find(request => request.path.endsWith('/billing/test')).body, null);
    checks.push('Settings Billing saves explicit price/secret fields, clears private drafts and renders fixture connection result');
    await page.keyboard.press('Escape'); await page.locator('#editor-settings-modal-root').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => ['sidebar-menu-trigger', 'sidebar-left-rail-main-menu-trigger'].includes(document.activeElement?.id)), true);
    holdNext = true; await open(); await page.locator('.editor-settings-loading').waitFor();
    await page.waitForFunction(() => !!document.querySelector('.editor-settings-loading'));
    await assertDialogFocus();
    // Wait for interception rather than timing the transport; close then release the obsolete response.
    await waitForHeldResponse(); await page.keyboard.press('Escape'); pendingResponse(); pendingResponse = null;
    await page.locator('#editor-settings-modal-root').waitFor({ state: 'hidden' });
    await open(); await panel('billing').waitFor();
    checks.push('Settings close restores the visible menu trigger; aborted late loads cannot reopen the modal or overwrite a fresh session');
    await page.keyboard.press('Escape'); failNext = 500; await open(); await page.locator('.editor-settings-error').waitFor();
    await page.locator('[data-editor-settings-retry]').click(); await panel('billing').waitFor();
    failNext = 401; await page.locator('[data-editor-settings-action=billing-test]').click(); await page.locator('.editor-settings-gate').waitFor();
    await assertDialogFocus();
    assert.equal(await page.evaluate(() => localStorage.getItem('figma.admin_session')), null);
    checks.push('Settings load failures retry in place and expired-owner test responses retire data/secrets and return to owner gate');
    await page.keyboard.press('Escape');
  } finally {
    pendingResponse?.();
    await page.unroute(pattern, respond);
    await page.evaluate(() => { localStorage.removeItem('figma.admin_session'); localStorage.removeItem('figma.viewer.product-settings-tab'); });
  }
}
