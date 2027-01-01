import assert from 'node:assert/strict';
export async function checkInvite({ page, origin, open, shot, setHandler, requests, checks, invite, verification, preview, jwt, accessToken }) {
  const count = path => requests.filter(r => r.path === path).length;
  const state = () => page.evaluate(() => ({ session: { ...sessionStorage }, local: { ...localStorage }, url: location.href }));
  const identity = { id: 'fixture-user', email: 'fixture@example.test', display_name: 'Fixture User' };
  let nextUser = identity, nextAccess = accessToken;
  const defaultHandler = async url => {
    if (url.pathname.endsWith('/inspect')) return preview;
    if (url.pathname === '/v1/me') return nextUser;
    if (url.pathname === '/v1/auth/password') return { access_token: nextAccess, expires_in: 3600 };
    if (url.pathname.endsWith('/accept') || url.pathname.endsWith('/confirm') || url.pathname.endsWith('/request')) return {};
    throw new Error(`Unexpected invitation request ${url.pathname}`);
  };
  async function login() {
    await page.locator('#login-phone-input').waitFor(); await page.locator('[data-login-credential-mode="email"]').click();
    await page.locator('#login-username-input').fill(nextUser.email); await page.locator('#login-password-input').fill('Password123!'); await page.locator('#login-password-input').press('Enter');
  }
  setHandler(defaultHandler);
  const beforeInspect = count('/v1/invites/inspect'); await open(`#invite=${invite}`, { loggedIn: false }); await page.locator('#login-phone-input').waitFor();
  let stored = await state(); assert.equal(new URL(stored.url).searchParams.get('return'), '/invite/'); assert.doesNotMatch(stored.url, /fmwi_|fmve_/);
  assert.equal(count('/v1/invites/inspect'), beforeInspect); assert.equal(JSON.parse(stored.session['figma.pending_invite']).token, invite); assert.equal(stored.local['figma.pending_invite'], undefined);
  await login(); await page.locator('[data-role="primary"]').waitFor(); assert.equal((await state()).session['figma.pending_invite'], undefined);
  await page.locator('[data-role="primary"]').click(); await page.waitForURL(`${origin}/files/`);
  assert.deepEqual(requests.findLast(r => r.path === '/v1/invites/accept').body, { token: invite });
  checks.push('anonymous invitation strips its fragment, signs in through the real React Auth app and accepts via a JSON-only capability');

  await open(`#verify-email=${verification}`, { loggedIn: false, pendingInvite: true }); await page.locator('#login-phone-input').waitFor();
  stored = await state(); assert.equal(JSON.parse(stored.session['figma.pending_email_verification']).token, verification); assert.doesNotMatch(stored.url, /fmve_/);
  await login(); await page.locator('[data-role="primary"]').waitFor(); stored = await state();
  assert.equal(stored.session['figma.pending_email_verification'], undefined); assert.equal(stored.session['figma.email_verification_notice'], undefined); assert.equal(new URL(stored.url).pathname, '/invite/');
  assert.deepEqual(requests.findLast(r => r.path === '/v1/auth/email-verification/confirm').body, { token: verification });
  checks.push('email confirmation survives login and resumes a pending invitation without a secret-bearing redirect');

  let inspectAttempts = 0;
  setHandler(async url => url.pathname.endsWith('/inspect') && ++inspectAttempts === 1 ? { status: 503 } : defaultHandler(url));
  await open(`#invite=${invite}`); await page.getByText('دسترسی به سرور ممکن نشد', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click(); await page.locator('[data-role="primary"]').waitFor(); assert.equal(inspectAttempts, 2);
  assert.deepEqual(requests.filter(r => r.path === '/v1/invites/inspect').slice(-2).map(r => r.body), [{ token: invite }, { token: invite }]);
  checks.push('preview retry repeats inspection using the same unexpired in-memory token');

  let acceptAttempts = 0, releaseAccept, announceAccept;
  const accepted = new Promise(resolve => { announceAccept = resolve; });
  const pendingAccept = new Promise(resolve => { releaseAccept = resolve; });
  setHandler(async url => { if (url.pathname.endsWith('/accept')) { acceptAttempts++; if (acceptAttempts === 1) { announceAccept(); await pendingAccept; return { status: 503, message: 'Temporary failure' }; } } return defaultHandler(url); });
  await page.locator('[data-role="primary"]').click(); await accepted;
  assert.equal(await page.locator('[data-role="primary"]').getAttribute('aria-disabled'), 'true');
  await page.locator('[data-role="primary"]').evaluate(el => el.click()); assert.equal(acceptAttempts, 1);
  releaseAccept(); await page.getByRole('alert').waitFor(); assert.equal(await page.locator('[data-role="primary"]').isEnabled(), true);
  await page.locator('[data-role="primary"]').click(); await page.waitForURL(`${origin}/files/`); assert.equal(acceptAttempts, 2);
  checks.push('acceptance deduplicates in-flight clicks and retains a usable explicit retry after a server failure');

  setHandler(async (url, request) => url.pathname.endsWith('/accept') && request.headers().authorization === `Bearer ${accessToken}` ? { status: 403 } : defaultHandler(url));
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').click(); await page.locator('[data-role="verification-resend"]').waitFor();
  const preserved = JSON.parse((await state()).session['figma.pending_invite']); assert.equal(preserved.token, invite);
  await page.getByRole('button', { name: 'ورود با حساب دیگر' }).click(); await page.locator('#login-phone-input').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('account-entry'), 'invite'); assert.doesNotMatch(page.url(), /fmwi_/);
  nextAccess = jwt('account-b'); nextUser = { id: 'account-b', email: 'target@example.test', display_name: 'Target User' };
  await login(); await page.locator('[data-role="primary"]').waitFor(); await page.locator('[data-role="primary"]').click(); await page.waitForURL(`${origin}/files/`);
  stored = await state(); const accounts = JSON.parse(stored.session['figma.accounts']); assert.equal(accounts.length, 2); assert.equal(accounts[0].active, false); assert.equal(accounts[1].user_id, 'account-b');
  assert.equal(requests.findLast(r => r.path === '/v1/invites/accept').authorization, `Bearer ${nextAccess}`);
  checks.push('generic invite denial offers verification or a real add-account handoff that returns to the invitation and uses the selected identity');
  nextAccess = accessToken; nextUser = identity;

  let confirmAttempts = 0;
  setHandler(async url => url.pathname.endsWith('/confirm') && ++confirmAttempts === 1 ? { status: 503 } : defaultHandler(url));
  await open(`#verify-email=${verification}`); await page.getByText('تأیید ایمیل فعلاً انجام نشد', { exact: true }).waitFor();
  assert.equal(JSON.parse((await state()).session['figma.pending_email_verification']).token, verification);
  await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click(); await page.waitForURL(`${origin}/files/`); assert.equal(confirmAttempts, 2);
  assert.equal((await state()).session['figma.pending_email_verification'], undefined);
  checks.push('verification network failure retains a bounded token for retry and consumes it only after success');

  setHandler(async () => ({ status: 503 })); await open(`#verify-email=${verification}`); await page.getByText('تأیید ایمیل فعلاً انجام نشد', { exact: true }).waitFor();
  const confirmsBeforeExpiry = count('/v1/auth/email-verification/confirm');
  await page.evaluate(() => { const key = 'figma.pending_email_verification'; const record = JSON.parse(sessionStorage.getItem(key)); record.created_at = Date.now() - 600001; record.expires_at = Date.now() - 1; sessionStorage.setItem(key, JSON.stringify(record)); });
  await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click(); await page.locator('[data-role="verification-resend"]').waitFor(); assert.equal(count('/v1/auth/email-verification/confirm'), confirmsBeforeExpiry);
  checks.push('expired verification handoffs become a resend view without sending the stale credential');

  let resendAttempts = 0;
  setHandler(async url => url.pathname.endsWith('/request') && ++resendAttempts === 1 ? { status: 429, message: '<img src=x onerror=bad> Try later' } : defaultHandler(url));
  await open('', { notice: true }); await page.locator('[data-role="verification-resend"]').click(); await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('#invite-msg img').count(), 0); assert.match(await page.locator('#invite-msg').textContent(), /<img/);
  await page.locator('[data-role="verification-resend"]').click(); await page.getByRole('status').waitFor();
  await page.getByRole('button', { name: 'فعلاً بعداً', exact: true }).click(); await page.waitForURL(`${origin}/files/`); assert.equal((await state()).session['figma.email_verification_notice'], undefined);
  checks.push('verification resend exposes accessible recoverable feedback, escapes server text, and cancel clears the mailbox notice');

  let reply, announced;
  const pending = new Promise(resolve => { reply = resolve; }); const started = new Promise(resolve => { announced = resolve; });
  setHandler(async url => { if (url.pathname.endsWith('/accept')) { announced(); await pending; return {}; } return defaultHandler(url); });
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').click(); await started;
  const switched = jwt('account-b'); await page.evaluate(value => { for (const key of ['figma.auth', 'figma.viewer.auth']) sessionStorage.setItem(key, JSON.stringify({ access_token: value, expires_at: Date.now() + 60000 })); }, switched);
  reply(); await page.getByText('حساب فعال تغییر کرده است', { exact: true }).waitFor(); assert.equal(JSON.parse((await state()).session['figma.auth']).access_token, switched);
  assert.equal(new URL(page.url()).pathname, '/invite/');
  checks.push('a late successful acceptance for account A cannot publish or navigate over account B');

  setHandler(async url => {
    if (url.pathname.endsWith('/accept')) return { status: 401 };
    if (url.pathname.endsWith('/refresh')) return { access_token: jwt('account-b'), expires_in: 900 };
    return defaultHandler(url);
  });
  const beforeExpiredAccept = count('/v1/invites/accept'); await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').click(); await page.locator('#login-phone-input').waitFor();
  stored = await state(); assert.equal(new URL(stored.url).searchParams.get('reason'), 'expired'); assert.equal(stored.session['figma.auth'], undefined); assert.equal(JSON.parse(stored.session['figma.pending_invite']).token, invite);
  assert.equal(count('/v1/invites/accept'), beforeExpiredAccept + 1);
  checks.push('refresh-cookie identity mismatch never retries acceptance under another account and preserves only the bounded login handoff');

  setHandler(async (url, request) => {
    if (url.pathname.endsWith('/refresh')) return { access_token: jwt('fixture-user', 'fresh'), expires_in: 900 };
    if (url.pathname.endsWith('/accept') && request.headers().authorization === `Bearer ${accessToken}`) return { status: 401 };
    return defaultHandler(url);
  });
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').click(); await page.waitForURL(`${origin}/files/`);
  stored = await state(); assert.equal(JSON.parse(stored.session['figma.auth']).access_token, jwt('fixture-user', 'fresh')); assert.equal(stored.session['figma.auth'], stored.session['figma.viewer.auth']);
  checks.push('same-account cookie refresh retries acceptance and updates both tab identity mirrors');

  setHandler(defaultHandler);
  for (const fragment of [`?invite=${invite}`, `#invite=${invite}&verify-email=${verification}`, `#verify-email=${verification}&verify-email=${verification}`]) {
    const before = requests.length; await open(fragment, { loggedIn: false }); await page.getByText('این دعوت در دسترس نیست', { exact: true }).waitFor();
    assert.doesNotMatch(page.url(), /fmwi_|fmve_/); assert.equal(requests.length, before); assert.equal((await state()).session['figma.pending_invite'], undefined);
  }
  checks.push('legacy, duplicate and mixed credentials fail closed before authentication or API traffic');

  setHandler(async url => url.pathname.endsWith('/inspect') ? { ...preview, kind: 'email', workspace_name: '<img src=x onerror=bad>', recipient_hint: 'f***@example.test', email: 'hidden-private@example.test', invited_by_display_name: '<script>bad</script>' } : defaultHandler(url));
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').waitFor();
  assert.equal(await page.locator('#invite-body img, #invite-body script').count(), 0); assert.equal((await page.textContent('body')).includes('hidden-private@example.test'), false); assert.equal(await page.locator('.public-notice').count(), 0);
  checks.push('React treats workspace, inviter and recipient hints as text and never renders legacy raw recipient emails');

  setHandler(async url => url.pathname.endsWith('/accept') ? { status: 409, workspace_id: 'ws/with?characters', workspace_name: 'Existing team' } : defaultHandler(url));
  await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').click(); await page.getByRole('button', { name: 'رفتن به فضای کاری' }).click(); await page.waitForURL(url => url.pathname === '/files/');
  assert.equal(new URL(page.url()).searchParams.get('workspace'), 'ws/with?characters');
  checks.push('already-member navigation encodes the workspace identifier inside the same-origin Files route');

  setHandler(defaultHandler); await page.clock.install(); await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').waitFor();
  const expiryRequests = requests.length; await page.clock.fastForward(600001); await page.getByText('این دعوت در دسترس نیست', { exact: true }).waitFor(); assert.equal(requests.length, expiryRequests);
  checks.push('an idle preview expires locally and removes acceptance without extending its lifetime');

  await open('', { notice: true }); setHandler(async () => ({ status: 403 }));
  await page.evaluate(value => { location.hash = `verify-email=${value}`; }, verification); await page.waitForFunction(() => location.hash === ''); await page.locator('[data-role="verification-resend"]').waitFor();
  assert.equal(new URL(page.url()).hash, ''); assert.equal((await state()).session['figma.pending_email_verification'], undefined);
  checks.push('new mailbox fragments in the open app are consumed by the same lifecycle and invalid links expose resend');

  setHandler(defaultHandler); await open(`#invite=${invite}`); await page.locator('[data-role="primary"]').waitFor(); await page.setViewportSize({ width: 390, height: 844 });
  await shot('mobile-public-invite'); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('[data-role="primary"]').focus(); await page.keyboard.press('Tab'); assert.equal(await page.getByRole('button', { name: 'انصراف', exact: true }).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Enter'); await page.waitForURL(`${origin}/files/`); assert.equal((await state()).session['figma.pending_invite'], undefined);
  checks.push('mobile invitation fits the viewport and keyboard cancel clears the capability');
  const unavailable = await page.context().newPage();
  const storageErrors = []; unavailable.on('pageerror', error => storageErrors.push(error.message));
  await unavailable.addInitScript(() => { for (const key of ['sessionStorage', 'localStorage']) Object.defineProperty(window, key, { get() { throw new DOMException('Unavailable', 'SecurityError'); } }); });
  await unavailable.goto(`${origin}/invite/#invite=${invite}`); await unavailable.getByText('این دعوت در دسترس نیست', { exact: true }).waitFor();
  assert.deepEqual(storageErrors, []); assert.equal(new URL(unavailable.url()).hash, ''); await unavailable.close();
  checks.push('unavailable browser storage strips the fragment and renders a closed state instead of crashing');

}
