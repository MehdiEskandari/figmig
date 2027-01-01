import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
export function createPublicLinksFixture() {
  const state = { enabled: false, hold: '', fail: '', invalid: false, serial: 0, pending: new Set(), rows: [] }, requests = [];
  return { state, requests, release() { for (const done of state.pending) done(); state.pending.clear(); state.hold = ''; }, async response(url, method, body) {
    if (!state.enabled) return null;
    if (url.pathname === '/v1/me/feature-flags') return { data: { flags: { public_share: true } } };
    const match = /^\/v1\/documents\/([^/]+)\/share-tokens(?:\/([^/]+))?$/.exec(url.pathname);
    if (!match) return null;
    const key = method === 'POST' ? 'create' : method === 'GET' ? 'list' : 'delete';
    requests.push({ key, method, id: match[1], tokenId: match[2], body });
    const failure = state.fail === key || state.fail === match[2]; if (failure) state.fail = '';
    if (state.hold === key) await new Promise(done => state.pending.add(done));
    if (failure) return { status: 503, data: { message: 'Fixture unavailable' } };
    if (key === 'create') {
      const id = `public-token-${++state.serial}`, token = `fmshr_${String.fromCharCode(97 + state.serial % 26).repeat(43)}`;
      state.rows.push({ id, document: match[1], revoked: false });
      return { status: 201, data: { id, token, role: 'viewer', share_url: state.invalid ? `https://untrusted.invalid/share/#share=${token}` : `${url.origin}/share/#share=${token}` } };
    }
    if (key === 'list') return { data: { tokens: state.rows.filter(row => row.document === match[1] && !row.revoked).map(({ id, revoked }) => ({ id, revoked })) } };
    const row = state.rows.find(row => row.document === match[1] && row.id === match[2]); if (row) row.revoked = true;
    return { status: row ? 204 : 404, data: null };
  } };
}
export async function checkPublicLinks({ page, fixture, artifactDir, record }) {
  const menu = page.locator('#files-context-menu'), calls = key => fixture.requests.filter(row => row.key === key);
  const open = async (id = 'react-card-a') => { await page.locator(`article[data-card-id="${id}"]`).click({ button: 'right' }); await menu.waitFor({ state: 'visible' }); };
  const click = async (action, id) => { await open(id); await menu.locator(`[data-menu-action="${action}"]`).click(); };
  await open(); assert.equal(await menu.locator('[data-menu-action="public-link"]').count(), 0); await page.keyboard.press('Escape');
  fixture.state.enabled = true; await page.reload(); await page.waitForFunction(() => !filesRouteLoading && !!findCard('react-card-a'));
  await page.evaluate(() => {
    window.__publicCopies = []; window.__failPublicCopy = false;
    window.__originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard'); window.__originalExecCommand = document.execCommand;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { if (window.__failPublicCopy) throw Error('Fixture clipboard denial'); window.__publicCopies.push(text); } } });
    document.execCommand = () => false;
  });
  await open('react-card-c'); assert.equal(await menu.locator('[data-menu-action="public-link"],[data-menu-action="revoke-public-links"]').count(), 0); await page.keyboard.press('Escape');
  record('Public-link controls follow the authenticated feature flag and document-editor access; read-only file menus expose no bearer commands');

  fixture.state.hold = 'create'; const requested = page.waitForRequest('**/v1/documents/react-card-a/share-tokens'); await click('public-link'); await requested;
  await open(); assert.equal(await menu.locator('[data-menu-action="public-link"]').isDisabled(), true); assert.equal(await menu.locator('[data-menu-action="revoke-public-links"]').isDisabled(), true);
  await menu.screenshot({ path: path.join(artifactDir, 'public-link-pending-menu.png'), animations: 'disabled' });
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.menuAction), 'rename');
  await page.evaluate(() => { void copyPublicShareLink('react-card-a'); }); assert.equal(calls('create').length, 1); await page.keyboard.press('Escape'); fixture.release();
  await page.waitForFunction(() => window.__publicCopies.length === 1); assert.deepEqual(calls('create')[0].body, { role: 'viewer' });
  await open(); assert.equal(await menu.locator('[data-menu-action="public-link"]').innerText(), 'Copy public link'); await menu.locator('[data-menu-action="public-link"]').click();
  await page.waitForFunction(() => window.__publicCopies.length === 2); assert.equal(calls('create').length, 1);
  assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('fmshr_')), false);
  assert.match(await page.evaluate(() => window.__publicCopies[0]), /\/share\/#share=fmshr_[a-zA-Z0-9_-]{43}$/);
  record('Link creation requests viewer access once, shares file mutation locks and re-copies the verified fragment link from memory without persisting the bearer');

  await page.evaluate(() => { window.__failPublicCopy = true; }); await click('public-link');
  await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent.includes('Choose Copy public link'));
  assert.equal(calls('create').length, 1); assert.equal(await page.locator('textarea[aria-label="Copy link"]').count(), 0);
  await page.evaluate(() => { window.__failPublicCopy = false; }); await click('public-link'); await page.waitForFunction(() => window.__publicCopies.length === 3);
  fixture.state.invalid = true; await click('public-link', 'react-card-b'); await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent.includes('could not be verified'));
  assert.equal(await page.evaluate(() => window.__publicCopies.length), 3); fixture.state.invalid = false; await click('public-link', 'react-card-b'); await page.waitForFunction(() => window.__publicCopies.length === 4);
  await page.evaluate(() => { window.__failPublicCopy = true; document.execCommand = () => { window.__publicCopies.push(document.querySelector('textarea[aria-label="Copy link"]').value); return true; }; });
  await click('public-link', 'react-card-b'); await page.waitForFunction(() => window.__publicCopies.length === 5);
  assert.equal(await page.locator('textarea[aria-label="Copy link"]').count(), 0);
  await page.evaluate(() => { window.__failPublicCopy = false; document.execCommand = () => false; });
  record('Clipboard denial cleans its fallback and retries the existing link; an untrusted destination cannot reach the clipboard and a valid retry succeeds');

  await click('revoke-public-links'); const dialog = page.getByRole('dialog', { name: 'Revoke public links?' }); await dialog.waitFor();
  await dialog.screenshot({ path: path.join(artifactDir, 'public-link-revoke-confirm.png'), animations: 'disabled' });
  assert.equal(await dialog.getByRole('button', { name: 'Cancel', exact: true }).evaluate(node => node === document.activeElement), true);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); assert.equal(calls('list').length, 0);
  assert.equal(await page.locator('article[data-card-id="react-card-a"]').evaluate(node => node === document.activeElement), true);
  fixture.state.rows.push({ id: 'another-public-token', document: 'react-card-a', revoked: false }); fixture.state.fail = 'another-public-token';
  await click('revoke-public-links'); await dialog.getByRole('button', { name: 'Revoke links', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent.startsWith('1 link revoked.'));
  await open(); assert.equal(await menu.locator('[data-menu-action="public-link"]').innerText(), 'Create public link'); await page.keyboard.press('Escape');
  await click('revoke-public-links'); await dialog.getByRole('button', { name: 'Revoke links', exact: true }).click(); await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent === 'Public links revoked');
  assert.equal(calls('list').length, 2); assert.equal(fixture.state.rows.filter(row => row.document === 'react-card-a' && !row.revoked).length, 0);
  record('Revocation defaults to Cancel with focus restoration; partial deletion reports its actual progress, discards unsafe cached copies and re-lists the remaining rows on retry');

  fixture.state.hold = 'create'; const pending = page.waitForRequest('**/v1/documents/react-card-a/share-tokens'); await click('public-link'); await pending;
  const before = await page.evaluate(() => window.__publicCopies.length); await page.locator('[data-sidebar-route="drafts"]').click(); fixture.release(); await page.waitForLoadState('networkidle');
  assert.equal(await page.evaluate(() => window.__publicCopies.length), before);
  await page.evaluate(() => setPageRoute('recents')); await page.waitForFunction(() => !filesRouteLoading && !!findCard('react-card-a'));
  await click('public-link'); await page.waitForFunction(count => window.__publicCopies.length === count + 1, before);
  const accountFixture = await captureAccountFixture(page);
  await page.evaluate(() => saveAccounts([{ user_id: 'public-link-replacement', active: true, access_token: 'replacement-fixture-token', expires_at: Date.now() + 3600000 }]));
  await page.waitForFunction(() => document.querySelectorAll('article.file-card').length === 0);
  assert.equal(await page.locator('article.file-card').count(), 0, 'replacing the account retires its private collection');
  await restoreAccountFixture(page, accountFixture);
  await page.evaluate(() => loadDocsForActiveRoute());
  await open(); assert.equal(await menu.locator('[data-menu-action="public-link"]').innerText(), 'Create public link'); await page.keyboard.press('Escape');
  record('Route replacement fences a pending mint before any clipboard write, and account replacement retires bearer caches even when returning to the original account');

  fixture.state.enabled = false;
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ publicShare: false }); renderCards(); if (window.__originalClipboard) Object.defineProperty(navigator, 'clipboard', window.__originalClipboard); else delete navigator.clipboard; document.execCommand = window.__originalExecCommand; delete window.__publicCopies; });
}
