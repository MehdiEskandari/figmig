import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

export function createActivityFixture() {
  const requests = []; const state = { enabled: false, mode: 'populated', fail: false, hold: '', pending: new Map() };
  const date = new Date(Date.now() - 86400000 * 3).toISOString();
  return { requests, state,
    release() { for (const resume of state.pending.values()) resume(); state.pending.clear(); state.hold = ''; },
    async response(url, method) {
      const match = /^\/v1\/workspaces\/(react-(?:activity[^/]*|workspace))\/admin\/audit-log$/.exec(url.pathname);
      if (!state.enabled || method !== 'GET' || !match) return null;
      const id = match[1]; requests.push({ id, search: url.search }); const mode = state.mode;
      if (state.hold === id) await new Promise(resolve => state.pending.set(id, resolve));
      if (state.fail || mode === 'denied') { state.fail = false; return { status: mode === 'denied' ? 403 : 503, data: { message: 'Fixture unavailable' } }; }
      return { data: { entries: mode === 'empty' ? [] : [
        { id: 'activity-a', action: 'document.created', actor_display_name: mode === 'hostile' ? '<img src=x> Mina' : 'Mina', actor_user_id: 'actor-a', target_type: 'document', target_id: 'abcdef-123', created_at: date },
        { id: 'activity-b', action: 'member.added', actor_user_id: 'actor-b', target_type: 'member', note: 'New teammate', created_at: date },
        { id: 'activity-c', action: 'workspace.updated', target_type: 'workspace', note: 'Workspace renamed', created_at: date },
        { id: 'activity-d', action: 'future.new_action', actor_display_name: 'Sam', target_type: 'document', created_at: date },
      ] } };
    },
  };
}

export async function captureActivity({ page, fixture, artifactDir }) {
  fixture.state.enabled = true;
  const originalWorkspace = await page.evaluate(() => apiWorkspaceId);
  for (const theme of ['dark', 'light']) {
    for (const mode of ['populated', 'empty']) {
      fixture.state.mode = mode;
      await page.evaluate(({ theme, mode }) => { applyThemeMode(theme); window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: `react-activity-${theme}-${mode}` }); setAdminPage('activity'); }, { theme, mode });
      await page.locator('#files-grid .admin-content-loading').waitFor({ state: 'hidden' });
      for (const filter of mode === 'empty' ? [''] : ['', 'member', 'share']) {
        await page.locator(`[data-admin-activity-filter="${filter}"]`).click();
        await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `activity-${mode}-${filter || 'all'}-${theme}.png`), animations: 'disabled' });
      }
    }
  }
  await page.evaluate(id => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id }); setPageRoute('recents'); applyThemeMode('dark'); }, originalWorkspace);
  fixture.state.enabled = false; fixture.state.mode = 'populated';
}

export async function checkActivity({ page, context, origin, fixture, artifactDir, record }) {
  fixture.state.enabled = true; fixture.state.mode = 'hostile';
  const grid = page.locator('#files-grid'), originalWorkspace = await page.evaluate(() => apiWorkspaceId);
  await page.evaluate(() => setAdminPage('dashboard')); await page.locator('[data-admin-page="activity"]').click();
  await grid.locator('[data-admin-audit-id="activity-a"]').waitFor();
  assert.equal(await grid.getAttribute('data-surface'), 'workspace-activity');
  assert.equal(await grid.locator('[data-admin-audit-id]').count(), 4); assert.equal(await grid.locator('img').count(), 0);
  assert.ok((await grid.textContent()).includes('<img src=x> Mina')); assert.ok((await grid.textContent()).includes('Removed member'));
  assert.ok((await grid.textContent()).includes('New action (future)'));
  assert.equal(await page.evaluate(() => typeof adminActivityState), 'undefined'); assert.equal(await page.evaluate(() => typeof renderAdminActivity), 'undefined');
  assert.equal(fixture.requests.filter(item => item.id === originalWorkspace).length, 1);
  record('Workspace Activity opens from the real sidebar with typed React audit rows, safe text and member fallbacks, without a legacy renderer or cache');

  await page.locator('[data-admin-activity-filter=""]').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await grid.locator('[data-admin-audit-id]').count(), 1); assert.ok((await grid.textContent()).includes('Workspace member'));
  assert.equal(await page.locator('[data-admin-activity-filter="member"]').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('End'); assert.equal(await grid.locator('[data-admin-audit-id="activity-c"]').count(), 1);
  await page.keyboard.press('ArrowLeft'); assert.ok((await grid.textContent()).includes('No activity yet'));
  await page.keyboard.press('Home'); await grid.locator('[data-admin-audit-id="activity-a"]').waitFor();
  await grid.locator('[data-admin-audit-id="activity-a"]').evaluate(node => { window.__activityRow = node; });
  await page.evaluate(() => renderCards()); assert.equal(await grid.locator('[data-admin-audit-id="activity-a"]').evaluate(node => node === window.__activityRow), true);
  assert.equal(await page.locator('[data-admin-activity-filter=""]').evaluate(node => node === document.activeElement), true);
  await page.locator('[data-admin-back]').click(); await grid.locator('article').first().waitFor();
  await page.evaluate(() => setAdminPage('activity')); await grid.locator('[data-admin-audit-id="activity-a"]').waitFor();
  assert.equal(fixture.requests.filter(item => item.id === originalWorkspace).length, 1); assert.ok(fixture.requests.every(item => item.search === ''));
  record('Activity tabs support arrows/Home/End, filter exact action namespaces without refetching, preserve keyed rows/focus, and reuse same-workspace cache after returning');

  fixture.state.mode = 'populated'; fixture.state.fail = true;
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-activity-retry' }); setAdminPage('activity'); });
  await grid.locator('[data-activity-retry]').waitFor(); assert.equal(await grid.locator('.admin-content-loading').count(), 0);
  await grid.locator('[data-activity-retry]').click(); await grid.locator('[data-admin-audit-id="activity-a"]').waitFor();
  assert.equal(fixture.requests.filter(item => item.id === 'react-activity-retry').length, 2);
  fixture.state.mode = 'denied'; await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-activity-denied' }); setAdminPage('activity'); });
  await grid.getByText('You don’t have access', { exact: true }).waitFor(); assert.equal(await grid.locator('[data-admin-audit-id]').count(), 0);
  record('Activity failures stop the spinner and retry through the API; permission denial never presents an empty successful audit');

  fixture.state.mode = 'populated'; fixture.state.hold = 'react-activity-slow';
  const slow = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/workspaces/react-activity-slow/admin/audit-log');
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-activity-slow' }); setAdminPage('activity'); }); await slow;
  fixture.state.mode = 'empty'; await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-activity-next' }); setAdminPage('activity'); });
  await grid.getByText('No activity yet', { exact: true }).waitFor(); fixture.release(); await page.waitForLoadState('networkidle');
  assert.equal(await grid.locator('[data-admin-audit-id]').count(), 0); assert.equal(await page.evaluate(() => apiWorkspaceId), 'react-activity-next');
  record('A late audit response from a previous workspace cannot replace the next workspace activity');

  fixture.state.mode = 'populated'; fixture.state.hold = 'react-activity-identity';
  const pending = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/workspaces/react-activity-identity/admin/audit-log');
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-activity-identity' }); setAdminPage('activity'); }); await pending;
  const accountFixture = await captureAccountFixture(page);
  await page.evaluate(() => { saveAccounts([{ user_id: 'activity-other', active: true, access_token: 'react-fixture-token', expires_at: Date.now() + 3600000 }]); });
  fixture.release(); await grid.getByText('Your workspace or account changed', { exact: true }).waitFor(); assert.equal(await grid.locator('[data-admin-audit-id]').count(), 0);
  await restoreAccountFixture(page, accountFixture, { workspaceId: originalWorkspace });
  await page.evaluate(() => setPageRoute('recents'));
  await grid.locator('article').first().waitFor();
  record('Activity checks account identity again when a delayed response resolves and does not publish another account’s audit data');

  const deep = await context.newPage(); deep.setDefaultTimeout(10000); const errors = []; deep.on('pageerror', error => errors.push(error.message));
  await deep.goto(`${origin}/files/#admin/activity`); await deep.locator('[data-admin-audit-id="activity-a"]').waitFor();
  await deep.reload(); await deep.locator('[data-admin-audit-id="activity-a"]').waitFor();
  await deep.setViewportSize({ width: 400, height: 800 });
  const scroll = deep.locator('.admin-data-table-scroll'); await scroll.focus(); await deep.keyboard.press('ArrowRight');
  await deep.waitForFunction(() => document.querySelector('.admin-data-table-scroll').scrollLeft > 0);
  await scroll.evaluate(node => { node.scrollLeft = node.scrollWidth; });
  assert.equal(await scroll.evaluate(node => node.clientWidth >= innerWidth - 80 && node.getBoundingClientRect().right <= innerWidth), true);
  assert.deepEqual(errors, []); await deep.screenshot({ path: path.join(artifactDir, 'activity-narrow.png'), animations: 'disabled' }); await deep.close();
  fixture.state.enabled = false; fixture.state.mode = 'populated';
  record('Activity deep links and reload load the correct workspace; narrow layouts retain keyboard-scrollable audit columns');
}
