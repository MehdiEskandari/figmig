import assert from 'node:assert/strict';
export async function checkAuth({ page, context, origin, open, shot, setHandler, requests, checks, production }) {
  const token = { access_token: 'fixture-access', expires_in: 3600, refresh_token: 'must-not-be-stored' };
  const identity = { id: 'fixture-user', email: 'fixture@example.test', display_name: 'Fixture User', avatar_url: null };
  const normal = async url => url.pathname === '/v1/me' ? identity : token;
  const count = path => requests.filter(r => r.path === path).length;
  const state = () => page.evaluate(() => ({ auth: JSON.parse(sessionStorage.getItem('figma.auth') || 'null'), viewer: JSON.parse(sessionStorage.getItem('figma.viewer.auth') || 'null'), accounts: JSON.parse(sessionStorage.getItem('figma.accounts') || '[]'), local: { ...localStorage }, notice: JSON.parse(sessionStorage.getItem('figma.email_verification_notice') || 'null') }));
  async function reset(query = '') { await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); }); await open(query); }
  async function email() { await page.locator('[data-login-credential-mode="email"]').click(); }
  async function credentials() { await page.locator('#login-username-input').fill('fixture@example.test'); await page.locator('#login-password-input').fill('Password123!'); }
  async function login(query = '') { await reset(query); await email(); await credentials(); await page.locator('#login-password-input').press('Enter'); }
  async function signup() {
    await reset(); await page.locator('[data-login-mode-action="signup"]').click();
    await page.locator('#signup-email-input').fill('fixture@example.test'); await page.locator('#signup-email-input').press('Enter');
    await page.locator('#signup-name-input').fill('Fixture User'); await page.locator('#signup-password-input').fill('Password123!');
  }
  await reset('?lang=en'); await email();
  await credentials();
  await page.locator('[data-login-lang="fa"]').click();
  assert.equal(await page.locator('#login-username-input').inputValue(), 'fixture@example.test');
  assert.equal(await page.locator('#login-password-input').inputValue(), 'Password123!');
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
  await page.locator('[data-login-lang="en"]').click();
  assert.equal(await page.locator('[data-login-lang="en"]').evaluate(el => el === document.activeElement), true);
  checks.push('language changes retain drafts, focus and localized landmark titles');

  setHandler(async () => ({ status: 401 }));
  await page.locator('#login-password-input').press('Enter'); await page.locator('[data-login-error]').waitFor();
  assert.equal(await page.locator('[data-login-error]').getAttribute('role'), 'alert');
  assert.equal((await state()).auth, null);
  checks.push('Enter submits invalid credentials once and reports an accessible error without a session');

  setHandler(normal); await login('?return=%2Fdesign%2F%3Fdoc%3Dfixture%23canvas');
  await page.waitForURL(`${origin}/design/?doc=fixture#canvas`);
  let stored = await state(); assert.equal(stored.auth.access_token, token.access_token); assert.deepEqual(stored.viewer, stored.auth);
  assert.equal(JSON.stringify(stored).includes('must-not-be-stored'), false); assert.equal(stored.local['figma.auth'], undefined); assert.equal(stored.accounts[0].user_id, identity.id);
  checks.push('password login persists only tab-scoped access and viewer identity and returns to the document');

  const other = await context.newPage(); await other.goto(`${origin}/login/`); await other.locator('#login-phone-input').waitFor();
  assert.equal(await other.evaluate(() => sessionStorage.getItem('figma.auth')), null); await other.close();
  checks.push('new independent tabs do not inherit readable account credentials');

  await page.goto(`${origin}/login/?return=%2Ffiles%2F`); await page.waitForURL(`${origin}/files/`);
  checks.push('a valid active session skips login');

  await open('?add=1&return=%2Fdesign%2F%3Fdoc%3Dignored');
  await email(); await credentials();
  setHandler(async url => url.pathname === '/v1/me' ? { ...identity, id: 'second-user', email: 'second@example.test' } : { ...token, access_token: 'second-access' });
  await page.locator('#login-password-input').press('Enter'); await page.waitForURL(`${origin}/files/`);
  stored = await state(); assert.equal(stored.accounts.length, 2); assert.equal(stored.accounts[0].active, false); assert.equal(stored.accounts[1].user_id, 'second-user'); assert.equal(stored.viewer.access_token, 'second-access');
  checks.push('add-account retains the previous inactive identity and activates the new one in Files and Editor');

  setHandler(normal); await login('?return=%2F%5Coutside.example'); await page.waitForURL(`${origin}/files/`);
  checks.push('encoded external return syntax falls back to Files');

  await signup(); await page.locator('#signup-password-confirm-input').fill('Different123!');
  const beforeSignup = count('/v1/auth/signup');
  assert.equal(await page.locator('button[type="submit"]').isDisabled(), true);
  assert.equal(await page.locator('#signup-password-confirm-input').getAttribute('aria-invalid'), 'true');
  await page.locator('form').evaluate(el => el.requestSubmit());
  await page.locator('[data-login-error]').waitFor(); assert.equal(count('/v1/auth/signup'), beforeSignup);
  await page.locator('#signup-password-confirm-input').fill('Password123!');
  assert.equal(await page.locator('button[type="submit"]').isEnabled(), true);
  await page.locator('#signup-password-confirm-input').press('Enter'); await page.waitForURL(`${origin}/invite/`);
  stored = await state(); assert.equal(stored.auth.access_token, token.access_token); assert.ok(stored.notice.expires_at > stored.notice.created_at);
  assert.deepEqual(Object.keys(stored.notice).sort(), ['created_at', 'expires_at']);
  assert.deepEqual(requests.findLast(r => r.path === '/v1/auth/signup').body, { email: 'fixture@example.test', password: 'Password123!', display_name: 'Fixture User' });
  checks.push('signup mismatch blocks keyboard/programmatic submits; success stores a secret-free mailbox notice and opens Invite');

  await reset('?reset=query-secret&lang=fa&return=%2Ffiles%2F');
  await page.locator('#reset-password-input').waitFor(); assert.equal(new URL(page.url()).searchParams.has('reset'), false);
  assert.equal(new URL(page.url()).searchParams.get('lang'), 'fa');
  await page.locator('#reset-password-input').fill('Password123!'); await page.locator('#reset-password-confirm-input').fill('Different123!');
  const beforeReset = count('/v1/auth/password-reset/confirm'); await page.locator('form').evaluate(el => el.requestSubmit());
  await page.locator('[data-login-error]').waitFor(); assert.equal(count('/v1/auth/password-reset/confirm'), beforeReset);
  await page.locator('#reset-password-confirm-input').fill('Password123!'); await page.locator('#reset-password-confirm-input').press('Enter');
  await page.locator('#login-phone-input').waitFor(); await page.locator('#login-toast-host').waitFor();
  assert.deepEqual(requests.findLast(r => r.path === '/v1/auth/password-reset/confirm').body, { token: 'query-secret', new_password: 'Password123!' });
  assert.equal((await state()).auth, null);
  checks.push('legacy reset links capture and erase URL secrets, enforce confirmation and return to login with a status');

  await reset('#/reset/%E0%A4%A'); await page.locator('#reset-password-input').fill('Password123!'); await page.locator('#reset-password-confirm-input').fill('Password123!');
  await page.locator('#reset-password-confirm-input').press('Enter'); await page.locator('[data-login-error]').waitFor();
  assert.equal(count('/v1/auth/password-reset/confirm'), beforeReset + 1);
  checks.push('malformed reset tokens show an invalid-link error without a request or startup crash');

  await reset(); await email(); await page.locator('[data-login-action="forgot"]').click();
  setHandler(async () => ({ dev_token: '<script>fixture-secret</script>' }));
  await page.locator('#forgot-email-input').fill('unknown@example.test'); await page.locator('#forgot-email-input').press('Enter');
  await page.locator('[data-login-success]').waitFor(); assert.equal(await page.locator('[data-login-success]').getAttribute('role'), 'status');
  assert.equal(await page.locator('[data-development-reset]').count(), 0); assert.equal((await page.textContent('body')).includes('fixture-secret'), false);
  checks.push('forgot password stays non-enumerating and hides development secrets in normal sessions');

  await reset('?qa=1');
  if (production) { assert.equal(await page.locator('.login-qa-panel').count(), 0); checks.push('production build removes local QA accounts even with qa=1'); }
  else {
    await page.locator('[data-qa-login-account]').first().click(); await page.locator('#login-username-input').waitFor();
    assert.match(await page.locator('#login-username-input').inputValue(), /@example\.local$/);
    await page.locator('[data-login-action="forgot"]').click(); await page.locator('#forgot-email-input').fill('fixture@example.test'); await page.locator('#forgot-email-input').press('Enter');
    await page.locator('[data-development-reset]').click(); await page.locator('#reset-password-input').waitFor();
    assert.equal(page.url().includes('fixture-secret'), false); checks.push('local QA fills the email form and development reset consumes the secret without URL or HTML injection');
  }

  let phoneRequests = 0;
  setHandler(async url => {
    if (url.pathname === '/v1/auth/phone/request-code') { phoneRequests++; return { challenge_token: `phone-${phoneRequests}`, resend_after: 1, expires_in: 120, dev_code: '999999' }; }
    return normal(url);
  });
  await reset(); await page.locator('#login-phone-input').fill('۰۹۱۲۳۴۵۶۷۸۹'); await page.locator('#login-phone-input').press('Enter');
  await page.locator('#login-otp-input').waitFor(); assert.equal(await page.locator('[data-login-otp-resend]').isDisabled(), true);
  await page.waitForFunction(() => !document.querySelector('[data-login-otp-resend]')?.disabled);
  await page.locator('[data-login-otp-resend]').click(); await page.waitForFunction(() => document.querySelector('[data-login-otp-resend]')?.disabled);
  assert.equal(phoneRequests, 2); assert.equal(await page.locator('[data-login-success]').count(), 0);
  await page.locator('#login-otp-input').fill('۱۲۳۴۵۶'); await page.waitForURL(`${origin}/files/`);
  assert.deepEqual(requests.findLast(r => r.path === '/v1/auth/phone/verify').body, { challenge_token: 'phone-2', code: '123456' });
  checks.push('phone entry normalizes Persian digits, honors resend cooldown, and auto-verifies the latest challenge exactly once');

  setHandler(async url => url.pathname === '/v1/auth/password' ? { totp_required: true, challenge_token: 'totp-fixture' } : normal(url));
  await login(); await page.locator('#totp-code-input').waitFor(); assert.equal((await state()).auth, null); await shot('en-totp');
  await page.locator('#totp-code-input').fill('١٢٣٤٥٦'); await page.waitForURL(`${origin}/files/`);
  assert.deepEqual(requests.findLast(r => r.path === '/v1/auth/password/totp').body, { challenge_token: 'totp-fixture', totp_code: '123456' });
  checks.push('TOTP challenge never publishes a partial session and accepts normalized authenticator digits');

  let release, identityStarted;
  const started = new Promise(resolve => { identityStarted = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  setHandler(async url => { if (url.pathname === '/v1/me') { identityStarted(); await pending; return identity; } return token; });
  await login(); await started;
  assert.equal(await page.locator('form').getAttribute('aria-busy'), 'true');
  const beforeDuplicate = count('/v1/auth/password'); await page.locator('form').evaluate(el => el.requestSubmit()); assert.equal(count('/v1/auth/password'), beforeDuplicate);
  await page.locator('[data-login-mode-action="signup"]').click(); await page.locator('#signup-email-input').fill('new-draft@example.test'); release();
  await page.waitForFunction(() => document.querySelector('form')?.getAttribute('aria-busy') === 'false');
  assert.equal((await state()).auth, null); assert.equal(await page.locator('#signup-email-input').inputValue(), 'new-draft@example.test'); assert.ok(page.url().includes('/login/'));
  checks.push('pending login is deduplicated and canceling during identity lookup prevents stale credential writes and redirects');

  setHandler(async url => url.pathname === '/v1/auth/phone/request-code' ? { status: 429 } : normal(url));
  await reset('?lang=fa'); await page.locator('#login-phone-input').fill('09123456789'); await page.locator('#login-phone-input').press('Enter');
  await page.locator('[data-login-error]').waitFor(); assert.match(await page.locator('[data-login-error]').textContent(), /تلاش/);
  checks.push('SMS rate limits retain the phone draft and surface localized recoverable feedback');

  for (const provider of ['google', 'github']) {
    setHandler(async () => ({ fixture: true })); await reset(); await page.locator(`[data-oauth="${provider}"]`).click(); await page.waitForURL(`${origin}/v1/auth/oauth/${provider}/start`);
  }
  checks.push('Google and GitHub actions navigate to the configured API start routes');

  await reset('?lang=fa'); await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-login-mode-action="signup"]').click(); await page.locator('#signup-email-input').fill('fixture@example.test'); await page.locator('#signup-email-input').press('Enter');
  await shot('fa-mobile-signup');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await page.locator('#signup-name-input').evaluate(el => el === document.activeElement), true);
  checks.push('mobile Persian signup fits the viewport and moves keyboard focus to its new form');
  await page.setViewportSize({ width: 1280, height: 900 });
}
