export async function captureHistorySettings({ page, shot, checks }) {
  await page.keyboard.press('Escape');
  await shot('file-header');
  await page.locator('#sidebar-title-menu-trigger').click();
  await page.locator('[data-sidebar-project-menu-action="rename-file"]').click();
  await page.waitForFunction(() => document.activeElement?.id === 'sidebar-file-title-input');
  await shot('file-header-rename'); await page.keyboard.press('Escape');
  await page.locator('.viewer-canvas-focus-target').focus(); await page.keyboard.press('Meta+Backslash');
  await page.waitForFunction(() => document.body.classList.contains('ui-minimized')); await shot('file-header-minimized');
  await page.keyboard.press('Meta+Backslash');
  await page.waitForFunction(() => !document.body.classList.contains('ui-minimized'));
  await page.locator('#sidebar-title-menu-trigger').click();
  await page.locator('[data-sidebar-project-menu-action="show-version-history"]').click();
  await page.locator('#version-history-view').waitFor(); await shot('history-current');
  await page.locator('#version-history-filter-trigger').click(); await shot('history-filter');
  await page.locator('[data-version-history-filter="all"]').click();
  await page.locator('[data-version-history-autosaves-toggle]').click(); await shot('history-collapsed');
  await page.locator('[data-version-history-autosaves-toggle]').click();
  await page.locator('#version-history-add-trigger').click();
  await page.locator('#version-history-title-input').fill('Migration fixture checkpoint');
  await page.locator('#version-history-description-input').fill('Local snapshot for UI migration.');
  await shot('history-add-dialog');
  await page.locator('#version-history-modal-save').click();
  await page.locator('#version-history-modal-root').waitFor({state:'hidden'});
  await shot('history-named');
  await page.locator('[data-version-history-entry-kind="named"] [data-version-history-row-menu]').first().click();
  await shot('history-row-menu');
  await page.locator('[data-version-history-action="name"]').click(); await shot('history-edit-dialog');
  await page.locator('#version-history-modal-cancel').click(); await page.locator('#version-history-close').click();
  const openSettings = async () => {
    await page.locator('#sidebar-menu-trigger:visible, #sidebar-left-rail-main-menu-trigger:visible').first().click();
    await page.locator('[data-sidebar-main-menu-action="help-account"]').hover();
    await page.locator('[data-sidebar-main-item-action="app.open-product-settings"]').click();
    await page.locator('[data-editor-settings-dialog]').waitFor();
  };
  await openSettings(); await page.locator('[data-editor-settings-retry]').waitFor(); await shot('settings-owner-required');
  const settings = { updated_at:null, locks:{general:{SUPPORT_EMAIL:true},sms:{},billing:{}},
    general:{product_name:'Figmig',support_email:'support@example.test',public_base_url:'https://example.test',default_locale:'en',default_timezone:'UTC',public_signup_enabled:true},
    sms:{enabled:false,ready:false,docs_url:'https://sms.ir',api_key_configured:false,api_key_source:'unset',template_id:123456,code_parameter:'CODE',base_url:'https://api.sms.ir',timeout_ms:5000,otp_ttl_seconds:180,resend_after_seconds:60,max_attempts:5},
    billing:{enabled:false,ready:false,docs_url:'https://docs.stripe.com/keys',secret_key_configured:false,secret_key_source:'unset',webhook_secret_configured:false,webhook_secret_source:'unset',webhook_path:'/v1/billing/webhook',professional_price_id:'',team_price_id:'',enterprise_price_id:''}
  };
  const pattern = `${new URL(page.url()).origin}/v1/app-admin/settings`;
  const respond = route => route.fulfill({status:200,json:settings});
  await page.route(pattern,respond);
  await page.evaluate(() => localStorage.setItem('figma.admin_session',JSON.stringify({access_token:'isolated-settings-fixture',expires_at:Date.now()+3600000})));
  await page.locator('[data-editor-settings-retry]').click();
  await page.locator('[data-editor-settings-form="general"]').waitFor();
  for (const tab of ['general','sms','billing']) {
    await page.locator(`[data-editor-settings-tab="${tab}"]`).click();
    await shot(`settings-${tab}`);
  }
  await page.keyboard.press('Escape');
  await page.unroute(pattern,respond);
  await page.evaluate(() => {localStorage.removeItem('figma.admin_session');localStorage.removeItem('figma.viewer.product-settings-tab');});
  checks.push('next native baselines: title/rename/minimized header, current/named history with menus and drafts, owner-required and three fixture settings tabs');
}
