import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

export function createOrganizationFixture() {
  const requests = []; const state = { enabled: false, mode: 'populated', fail: '', hold: '', pending: new Map() };
  const date = new Date(Date.now() - 86400000 * 3).toISOString();
  return { requests, state,
    release() { for (const resume of state.pending.values()) resume(); state.pending.clear(); state.hold = ''; },
    async response(url, method) {
      const match = /^\/v1\/organizations\/(react-org[^/]*)\/admin\/(overview|workspaces|audit-log)$/.exec(url.pathname);
      if (!state.enabled || method !== 'GET' || !match) return null;
      const [, id, tab] = match; requests.push({ id, tab }); const mode = state.mode;
      if (state.hold === `${id}/${tab}`) await new Promise(resolve => state.pending.set(`${id}/${tab}`, resolve));
      if (state.fail === tab || mode === 'denied') { state.fail = ''; return { status: mode === 'denied' ? 403 : 503, data: { message: 'Fixture unavailable' } }; }
      if (tab === 'overview') return { data: { organization_id: id, organization_name: 'Fixture organization', workspace_count: 2, member_count: 12, admin_count: 2, document_count: 24, storage_bytes: 5120, storage_bytes_human: '5.0 KB' } };
      if (tab === 'workspaces') return { data: { workspaces: mode === 'empty' ? [] : [{ id: 'org-workspace-a', name: mode === 'hostile' ? '<img src=x> Product design' : 'Product design', plan: 'professional', member_count: 8, document_count: 18, created_at: date }, { id: 'org-workspace-b', name: 'Research', plan: 'starter', member_count: 4, document_count: 6, created_at: date }] } };
      return { data: { entries: mode === 'empty' ? [] : [{ id: 'org-event-a', action: 'document.created', actor_display_name: mode === 'hostile' ? '<img src=x> Mina' : 'Mina', actor_user_id: 'actor-a', target_type: 'document', target_id: 'abcdef-123', created_at: date }, { id: 'org-event-b', action: 'workspace.updated', target_type: 'workspace', note: 'Workspace renamed', created_at: date }] } };
    },
  };
}

export async function checkOrganization({ page, context, origin, fixture, record, artifactDir }) {
  fixture.state.enabled = true; fixture.state.mode = 'hostile';
  const grid = page.locator('#files-grid');
  const settled = () => grid.locator('.admin-content-loading').waitFor({ state: 'hidden' });
  await page.evaluate(() => { window.FigmigFilesReact.replaceCollectionOrganizations([{ id: 'react-org-check', name: 'Fixture organization', your_role: 'owner' }]); });
  await page.locator('.workspace-team-button').click(); await page.locator('[data-org-admin-id="react-org-check"]').click();
  await grid.locator('.admin-metric-row').first().waitFor();
  assert.equal(await grid.getAttribute('data-renderer'), 'react'); assert.equal(await grid.getAttribute('data-surface'), 'organization');
  assert.equal(await grid.locator('.admin-metric-row').count(), 5); assert.equal(await grid.locator('h1').textContent(), 'Fixture organization · Overview');
  assert.equal(fixture.requests.filter(item => item.id === 'react-org-check' && item.tab === 'overview').length, 1);
  assert.equal(await page.evaluate(() => typeof orgAdminState), 'undefined'); assert.equal(await page.evaluate(() => typeof renderOrgAdminOverview), 'undefined');
  record('Organization menu entry mounts real React usage metrics with one typed, cached request and no legacy state or renderer');

  await page.locator('[data-org-admin-tab="workspaces"]').click(); await grid.locator('[data-org-workspace-id]').first().waitFor();
  assert.equal(await grid.locator('[data-org-workspace-id="org-workspace-a"] strong').textContent(), '<img src=x> Product design'); assert.equal(await grid.locator('img').count(), 0);
  const columns = await grid.locator('[role="columnheader"]').evaluateAll(nodes => nodes.map(node => ({ x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y, opacity: getComputedStyle(node).opacity })));
  const cells = await grid.locator('[data-org-workspace-id="org-workspace-a"] [role="cell"]').evaluateAll(nodes => nodes.map(node => ({ x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y })));
  assert.equal(columns.length, 5);
  assert.ok(columns.every(column => column.y === columns[0].y && column.opacity === '1'));
  assert.ok(cells.every((cell, index) => cell.y === cells[0].y && Math.abs(cell.x - columns[index].x) < 1));
  assert.equal(await page.locator('[data-org-admin-tab="workspaces"]').getAttribute('aria-current'), 'page');
  const viewport = page.viewportSize(); await page.setViewportSize({ width: 400, height: 800 });
  const scroll = grid.locator('.admin-data-table-scroll'); await scroll.focus();
  await scroll.evaluate(node => { node.scrollLeft = node.scrollWidth; });
  assert.equal(await scroll.evaluate(node => node.scrollLeft > 0 && node.clientWidth >= innerWidth - 80 && node.getBoundingClientRect().right <= innerWidth), true);
  await page.screenshot({ path: path.join(artifactDir, 'org-workspaces-narrow.png'), animations: 'disabled' });
  await page.setViewportSize(viewport);
  await page.locator('[data-org-admin-tab="audit-log"]').click(); await grid.locator('[data-org-audit-id]').first().waitFor();
  assert.equal(await grid.locator('.admin-person-avatar--removed').count(), 1); assert.ok((await grid.textContent()).includes('Created a document'));
  assert.equal(await grid.locator('img').count(), 0);
  await grid.locator('[data-org-audit-id="org-event-a"]').evaluate(node => { window.__organizationRow = node; });
  await page.evaluate(() => renderCards()); assert.equal(await grid.locator('[data-org-audit-id="org-event-a"]').evaluate(node => node === window.__organizationRow), true);
  assert.equal(await page.locator('[data-org-admin-tab="audit-log"]').evaluate(node => node === document.activeElement), true);
  await page.locator('[data-org-admin-tab="overview"]').click(); await grid.locator('.admin-metric-row').first().waitFor();
  assert.equal(fixture.requests.filter(item => item.id === 'react-org-check' && item.tab === 'overview').length, 1);
  record('Organization tables align every visible header, scroll in narrow windows, and keep safe text, removed-member fallbacks, keyed DOM and tab focus');

  fixture.state.fail = 'workspaces'; fixture.state.mode = 'populated';
  await page.evaluate(() => enterOrgAdmin('react-org-retry', 'workspaces')); await grid.locator('[data-org-admin-retry]').waitFor();
  await grid.locator('[data-org-admin-retry]').click(); await grid.locator('[data-org-workspace-id]').first().waitFor();
  assert.equal(fixture.requests.filter(item => item.id === 'react-org-retry' && item.tab === 'workspaces').length, 2);
  fixture.state.mode = 'denied'; await page.evaluate(() => enterOrgAdmin('react-org-denied', 'overview')); await settled();
  assert.ok((await grid.textContent()).includes('You don’t have access')); assert.equal(await grid.locator('.admin-metric-row').count(), 0);
  await page.locator('[data-org-admin-back]').click(); await grid.locator('article').first().waitFor();
  record('Organization load failures offer a real retry; permission denial hides data and Back to files returns to the React collection');

  fixture.state.mode = 'populated'; fixture.state.hold = 'react-org-slow/audit-log';
  const slow = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/organizations/react-org-slow/admin/audit-log');
  await page.evaluate(() => enterOrgAdmin('react-org-slow', 'audit-log')); await slow;
  await grid.locator('.admin-content-loading').waitFor();
  fixture.state.mode = 'empty'; await page.evaluate(() => enterOrgAdmin('react-org-next', 'workspaces')); await settled();
  assert.ok((await grid.textContent()).includes('No workspaces yet')); fixture.release(); await page.waitForLoadState('networkidle');
  assert.equal(await page.evaluate(() => orgAdminRoute().id), 'react-org-next'); assert.equal(await grid.locator('[data-org-audit-id]').count(), 0);
  await page.locator('[data-org-admin-back]').click(); await grid.locator('article').first().waitFor();
  record('Switching organization during a pending read aborts the old scope and prevents stale audit data from replacing the next page');

  fixture.state.mode = 'populated'; fixture.state.hold = 'react-org-identity/overview';
  const pending = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/organizations/react-org-identity/admin/overview');
  await page.evaluate(() => enterOrgAdmin('react-org-identity', 'overview')); await pending;
  const accountFixture = await captureAccountFixture(page);
  // The replacement actor rechecks this persistent organization route. Deny
  // that fresh read while the original actor's successful response stays held.
  fixture.state.mode = 'denied'; fixture.state.hold = '';
  await page.evaluate(() => { saveAccounts([{ user_id: 'organization-other', active: true, access_token: 'react-fixture-token', expires_at: Date.now() + 3600000 }]); });
  assert.equal(await grid.locator('.admin-metric-row').count(), 0);
  await grid.getByText('You don’t have access', { exact: true }).waitFor();
  fixture.release(); await page.waitForLoadState('networkidle');
  assert.equal(await grid.locator('.admin-metric-row').count(), 0);
  assert.equal(fixture.requests.filter(row => row.id === 'react-org-identity').length, 2);
  fixture.state.mode = 'populated';
  await restoreAccountFixture(page, accountFixture);
  await page.evaluate(() => setPageRoute('recents'));
  await grid.locator('article').first().waitFor();
  record('A late organization response cannot publish private metrics after the selected account changes');

  const deep = await context.newPage(); deep.setDefaultTimeout(10000); const errors = []; deep.on('pageerror', error => errors.push(error.message));
  await deep.goto(`${origin}/files/#org-admin/react-org-deep/overview`);
  await deep.locator('#files-grid .admin-metric-row').first().waitFor();
  assert.equal(await deep.locator('#files-grid').getAttribute('data-surface'), 'organization');
  await deep.locator('[data-org-admin-tab="workspaces"]').click(); await deep.locator('[data-org-workspace-id]').first().waitFor();
  // Existing tab clicks replace the current hash. A separate hash navigation
  // creates the history entry whose Back/restore behavior we need to preserve.
  await deep.evaluate(() => { location.hash = '#org-admin/react-org-deep/overview'; });
  await deep.locator('.admin-metric-row').first().waitFor();
  await deep.goBack(); await deep.locator('[data-org-workspace-id]').first().waitFor();
  await deep.reload(); await deep.locator('[data-org-workspace-id]').first().waitFor();
  assert.deepEqual(errors, []);
  await deep.screenshot({ path: path.join(artifactDir, 'org-direct-link.png'), animations: 'disabled' }); await deep.close();
  fixture.state.enabled = false; fixture.state.mode = 'populated'; await page.evaluate(() => { window.FigmigFilesReact.replaceCollectionOrganizations([]); });
  record('Direct organization hashes, browser Back and reload bootstrap correctly without declaration-order failures');
}
export async function captureOrganization({ page, fixture, artifactDir }) {
  fixture.state.enabled = true;
  for (const theme of ['dark', 'light']) {
    for (const mode of ['populated', 'empty']) {
      fixture.state.mode = mode;
      await page.evaluate(({ theme, mode }) => { applyThemeMode(theme); window.FigmigFilesReact.replaceCollectionOrganizations([{ id: `react-org-${theme}-${mode}`, name: 'Fixture organization', your_role: 'owner' }]); enterOrgAdmin(apiOrganizations[0].id, mode === 'empty' ? 'workspaces' : 'overview'); }, { theme, mode });
      for (const tab of mode === 'empty' ? ['workspaces', 'audit-log'] : ['overview', 'workspaces', 'audit-log']) {
        await page.locator(`[data-org-admin-tab="${tab}"]`).click();
        await page.locator('#files-grid .admin-content-loading').waitFor({ state: 'hidden' });
        await page.waitForLoadState('networkidle');
        await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `org-${tab}-${mode}-${theme}.png`), animations: 'disabled' });
      }
    }
  }
  await page.locator('[data-org-admin-back]').click();
  fixture.state.enabled = false; fixture.state.mode = 'populated';
  await page.evaluate(() => { window.FigmigFilesReact.replaceCollectionOrganizations([]); applyThemeMode('dark'); });
}
