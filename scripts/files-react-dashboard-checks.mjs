import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

export function dashboardData(id, mode = 'populated') {
  const empty = mode === 'empty';
  return {
    overview: { workspace_id: id, workspace_name: 'Dashboard workspace', seats: { total: 12, assigned: 8, available: 4, view_only: 4, annual_assigned: 8, monthly_assigned: 0 }, billing: { plan: 'professional', plan_label: 'Professional', next_invoice_amount_cents: 0, next_invoice_currency: 'EUR' }, ai_credits: { people_using: 3, people_at_limit: 1, reset_at: '2030-01-15T12:00:00Z', paid_credits_purchased: false } },
    metrics: { document_count: 14, draft_count: 3, trashed_count: 2, project_count: 3, member_count: 12, admin_count: 2, comment_count: 40, storage_bytes: 5120, storage_bytes_human: '5.0 KB', top_contributors: empty ? [] : [{ user_id: 'contributor-a', display_name: mode === 'hostile' ? '<img src=x> Mina' : 'Mina', document_count: 9 }, { user_id: 'contributor-b', display_name: 'Sam', document_count: 1 }] },
    activity_stats: { days: [] },
    plan_limits: { plan: 'professional', plan_label: 'Professional', max_workspace_members: 20, max_projects_per_workspace: 3, max_documents_per_project: 5, max_workspaces_per_org: -1, current_member_count: 12, current_project_count: 3, current_document_count: 14 },
  };
}
export function createDashboardFixture() {
  const requests = []; const state = { enabled: false, mode: 'populated', fail: '', hold: '', fallback: false, pending: new Map(), decided: new Set() };
  return { state, requests,
    release() { for (const resolve of state.pending.values()) resolve(); state.pending.clear(); state.hold = ''; },
    async response(url, method, body) {
      const match = /^\/v1\/workspaces\/(react-(?:dashboard[^/]*|workspace))\/(admin\/(?:dashboard|overview|metrics|plan-limits|activity-stats|invoices)|seat-requests(?:\/[^/]+)?|members)$/.exec(url.pathname);
      if (!state.enabled || !match) return null;
      const [, id, endpoint] = match; requests.push({ id, endpoint, method, body, search: url.search }); const mode = state.mode;
      if (state.hold === `${id}/${endpoint}`) await new Promise(resolve => state.pending.set(`${id}/${endpoint}`, resolve));
      if (mode === 'denied' || state.fail === endpoint) { state.fail = ''; return { status: mode === 'denied' ? 403 : 503, data: { message: 'Fixture unavailable' } }; }
      if (endpoint === 'admin/dashboard' && state.fallback) return { status: 404, data: {} };
      if (endpoint === 'admin/invoices') return { data: { invoices: [] } };
      if (endpoint === 'members') return { data: { members: [{ workspace_id: id, user_id: 'dashboard-owner', display_name: 'Owner', email: 'owner@example.test', role: 'owner' }] } };
      if (method === 'PATCH') { state.decided.add(`${id}/${endpoint.split('/')[1]}`); return { data: { status: body.action === 'approve' ? 'approved' : 'denied' } }; }
      if (endpoint === 'seat-requests') return { data: { requests: mode === 'empty' ? [] : ['request-a', 'request-b'].filter(key => !state.decided.has(`${id}/${key}`)).map((key, index) => ({ id: key, workspace_id: id, user_id: `requester-${index}`, user_email: `requester${index}@example.test`, user_display_name: index ? 'Sam' : mode === 'hostile' ? '<img src=x> Mina' : 'Mina', current_role: 'viewer', requested_role: index ? 'admin' : 'editor', source: 'edit-access', note: index ? null : 'Design review', status: 'pending', created_at: '2030-01-01T12:00:00Z', expires_at: '2030-02-01T12:00:00Z' })) } };
      const data = dashboardData(id, mode); const keys = { 'admin/overview': 'overview', 'admin/metrics': 'metrics', 'admin/plan-limits': 'plan_limits', 'admin/activity-stats': 'activity_stats' };
      return { data: endpoint === 'admin/dashboard' ? data : data[keys[endpoint]] };
    },
  };
}
export async function captureDashboard({ page, fixture, artifactDir }) {
  fixture.state.enabled = true; const original = await page.evaluate(() => apiWorkspaceId);
  const viewport = page.viewportSize(); await page.setViewportSize({ width: 1280, height: 1800 });
  for (const theme of ['dark', 'light']) for (const mode of ['populated', 'empty']) {
    fixture.state.mode = mode;
    await page.evaluate(({ theme, mode }) => { applyThemeMode(theme); window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: `react-dashboard-${theme}-${mode}` }); setAdminPage('dashboard'); }, { theme, mode });
    await page.locator('.admin-console-dashboard').waitFor();
    if (mode === 'populated') await page.locator('[data-seat-request-approve]').first().waitFor();
    await page.waitForLoadState('networkidle');
    await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `dashboard-${mode}-${theme}.png`), animations: 'disabled' });
  }
  await page.evaluate(id => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: id }); setPageRoute('recents'); applyThemeMode('dark'); }, original);
  await page.setViewportSize(viewport);
  fixture.state.enabled = false; fixture.state.mode = 'populated';
}

export async function checkDashboard({ page, context, origin, fixture, artifactDir, record }) {
  fixture.state.enabled = true; fixture.state.mode = 'hostile';
  const original = await page.evaluate(() => apiWorkspaceId), grid = page.locator('#files-grid');
  const originalPlan = await page.evaluate(() => apiWorkspaces.find(row => row.id === apiWorkspaceId)?.plan);
  const requests = endpoint => fixture.requests.filter(row => row.id === original && row.endpoint === endpoint);
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row => row.id === apiWorkspaceId).id, plan: 'professional' }); window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), adminPage: 'dashboard' }); syncWorkspaceRow(); }); await page.locator('[data-sidebar-route="admin"]').click();
  await grid.locator('[data-seat-request-id="request-a"]').waitFor();
  assert.equal(await grid.getAttribute('data-surface'), 'workspace-dashboard'); assert.equal(await grid.locator('.admin-panel').count(), 5);
  assert.equal(await grid.locator('img').count(), 0); assert.ok((await grid.textContent()).includes('<img src=x> Mina'));
  assert.equal(requests('admin/dashboard').length, 1); assert.equal(requests('seat-requests').length, 1);
  assert.equal(await page.evaluate(() => typeof renderAdminDashboard), 'undefined'); assert.equal(await page.evaluate(() => typeof adminSeatRequestsState), 'undefined');
  assert.equal(await grid.locator('[data-plan-limit-tone="red"]').count(), 2);
  record('Dashboard opens through real navigation with React metrics, quota badges and pending requests, safe server text, and one request per resource');

  await grid.locator('[data-seat-request-id="request-a"]').evaluate(node => { window.__dashboardRequestRow = node; });
  fixture.state.hold = `${original}/admin/dashboard`;
  const refresh = page.waitForRequest(request => new URL(request.url()).pathname === `/v1/workspaces/${original}/admin/dashboard`);
  await grid.locator('[data-admin-dashboard-refresh]').click(); await refresh;
  assert.equal(await grid.locator('[data-admin-dashboard-refresh]').getAttribute('aria-disabled'), 'true');
  await page.evaluate(() => renderCards()); assert.equal(await grid.locator('[data-seat-request-id="request-a"]').evaluate(node => node === window.__dashboardRequestRow), true);
  assert.equal(await grid.locator('[data-admin-dashboard-refresh]').evaluate(node => node === document.activeElement), true);
  fixture.release(); await page.waitForFunction(() => document.querySelector('[data-admin-dashboard-refresh]')?.getAttribute('aria-disabled') === 'false');
  assert.equal(requests('admin/dashboard').length, 2); assert.equal(requests('seat-requests').length, 2);
  record('Dashboard refresh retains its header, keyed request rows and focus while deduplicating pending reads');

  fixture.state.fail = 'seat-requests/request-a';
  await grid.locator('[data-seat-request-approve="request-a"]').click(); await grid.locator('.admin-request-error').waitFor();
  assert.equal(await grid.locator('[data-seat-request-id="request-a"]').count(), 1);
  fixture.state.hold = `${original}/seat-requests/request-a`;
  const approval = page.waitForRequest(request => request.method() === 'PATCH' && request.url().includes('/seat-requests/request-a'));
  await grid.locator('[data-seat-request-approve="request-a"]').click(); await approval;
  assert.equal(await grid.locator('[data-seat-request-deny="request-b"]').isDisabled(), true);
  await grid.locator('[data-seat-request-approve="request-a"]').evaluate(node => node.click());
  assert.equal(requests('seat-requests/request-a').length, 2); fixture.release();
  await grid.locator('[data-seat-request-id="request-a"]').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('[data-seat-request-deny="request-b"]')?.disabled === false);
  await grid.locator('[data-seat-request-deny="request-b"]').click(); await grid.getByText('No requests to approve', { exact: true }).waitFor();
  assert.deepEqual(requests('seat-requests/request-a').map(row => row.body), [{ action: 'approve' }, { action: 'approve' }]);
  assert.deepEqual(requests('seat-requests/request-b')[0].body, { action: 'deny' });
  record('Seat decisions retain failed rows for retry, serialize writes, dispatch exact approve/deny payloads and remove only confirmed requests');

  await grid.locator('[data-admin-open-add-seats]').click(); await page.locator('.add-seats-layer').waitFor();
  assert.equal(await page.locator('[data-seats-count-input]').inputValue(), '1');
  await page.locator('.add-seats-layer [data-close-add-seats]').last().click();
  assert.equal(await grid.locator('[data-admin-open-add-seats]').evaluate(node => node === document.activeElement), true);
  await grid.locator('[data-admin-open-manage-seats]').click(); await page.locator('.manage-seats-layer').getByText('Owner', { exact: true }).waitFor();
  await page.locator('.manage-seats-layer [data-close-manage-seats]').last().click();
  assert.equal(await grid.locator('[data-admin-open-manage-seats]').evaluate(node => node === document.activeElement), true);
  const chooser = page.waitForEvent('filechooser'); await grid.locator('[data-admin-edit-team-avatar]').click(); await (await chooser).setFiles([]);
  await grid.locator('[data-dashboard-view-usage]').click(); await page.locator('.admin-billing-ai-credits').waitFor();
  assert.equal(await page.evaluate(() => window.FigmigFilesReact.getBillingView()), 'ai-credits');
  assert.equal(await page.evaluate(id => window.FigmigFilesReact.getDashboardPlanLimits(id)?.max_projects_per_workspace, original), 3);
  await page.locator('[data-admin-page="dashboard"]').click(); await grid.locator('.admin-console-dashboard').waitFor();
  record('Dashboard actions reach existing seat dialogs and avatar chooser with usable focus, and View usage opens the real AI credits page without losing cached limits');

  fixture.state.mode = 'populated'; fixture.state.fail = 'admin/dashboard';
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-dashboard-retry' }); setAdminPage('dashboard'); });
  await grid.locator('[data-admin-retry="dashboard"]').click(); await grid.locator('[data-seat-request-id="request-a"]').waitFor();
  fixture.state.fail = 'seat-requests'; await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-dashboard-queue-retry' }); setAdminPage('dashboard'); });
  await grid.locator('[data-admin-retry="seat-requests"]').waitFor(); assert.equal(await grid.getByRole('region', { name: 'Workspace usage', exact: true }).count(), 1);
  await grid.locator('[data-admin-retry="seat-requests"]').click(); await grid.locator('[data-seat-request-id="request-a"]').waitFor();
  fixture.state.mode = 'denied'; await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-dashboard-denied' }); setAdminPage('dashboard'); });
  await grid.getByText('You don’t have access', { exact: true }).waitFor(); assert.equal(await grid.locator('.admin-metric-list').count(), 0); assert.equal(await grid.locator('.admin-dashboard-loading').count(), 0);
  record('Dashboard and request-list failures offer independent retries; denied access never remains on a skeleton or displays fabricated zero metrics');

  fixture.state.mode = 'populated'; fixture.state.fallback = true;
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-dashboard-fallback' }); setAdminPage('dashboard'); }); await grid.locator('[data-seat-request-id="request-a"]').waitFor();
  const fallback = fixture.requests.filter(row => row.id === 'react-dashboard-fallback');
  for (const endpoint of ['admin/dashboard','admin/overview','admin/metrics','admin/plan-limits','seat-requests']) assert.equal(fallback.filter(row => row.endpoint === endpoint).length, 1);
  fixture.state.fallback = false;
  record('A 404 dashboard endpoint loads validated overview, metrics and optional limits through the supported old-server fallback');

  fixture.state.hold = 'react-dashboard-slow/admin/dashboard';
  const slow = page.waitForRequest(request => request.url().includes('/react-dashboard-slow/admin/dashboard'));
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-dashboard-slow' }); setAdminPage('dashboard'); }); await slow;
  fixture.state.mode = 'empty'; await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-dashboard-next' }); setAdminPage('dashboard'); });
  await grid.getByText('No contributors yet', { exact: true }).waitFor(); fixture.release(); await page.waitForLoadState('networkidle');
  assert.equal(await page.evaluate(() => window.FigmigFilesReact.getDashboardPlanLimits('react-dashboard-slow')), null);
  fixture.state.mode = 'populated'; fixture.state.hold = 'react-dashboard-identity/admin/dashboard';
  const pending = page.waitForRequest(request => request.url().includes('/react-dashboard-identity/admin/dashboard'));
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-dashboard-identity' }); setAdminPage('dashboard'); }); await pending;
  const accountFixture = await captureAccountFixture(page);
  await page.evaluate(() => { saveAccounts([{ user_id:'dashboard-other', active:true, access_token:'react-fixture-token', expires_at:Date.now()+3600000 }]); });
  fixture.release(); await grid.getByText('Your workspace or account changed', { exact: true }).waitFor(); assert.equal(await grid.locator('.admin-panel').count(), 0);
  await restoreAccountFixture(page, accountFixture, { workspaceId: original });
  await page.evaluate(() => setPageRoute('recents'));
  record('Workspace and account changes fence late dashboard results and cached plan-limit access');

  const deep = await context.newPage(); deep.setDefaultTimeout(10000); const errors=[]; deep.on('pageerror',error=>errors.push(error.message));
  await deep.goto(`${origin}/files/#admin/dashboard`); await deep.locator('.admin-console-dashboard').waitFor(); await deep.reload(); await deep.locator('.admin-console-dashboard').waitFor();
  await deep.setViewportSize({ width:400,height:900 });
  assert.equal(await deep.locator('.admin-console-dashboard').evaluate(node=>node.getBoundingClientRect().right<=innerWidth),true);
  await deep.locator('[data-dashboard-view-usage]').scrollIntoViewIfNeeded();
  assert.equal(await deep.locator('[data-dashboard-view-usage]').isVisible(),true);
  await deep.screenshot({path:path.join(artifactDir,'dashboard-narrow.png'),animations:'disabled',fullPage:true}); assert.deepEqual(errors,[]); await deep.close();
  fixture.state.enabled=false; fixture.state.mode='populated';
  await page.evaluate(({ id, plan }) => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row => row.id === id).id, plan: plan }); syncWorkspaceRow(); }, { id: original, plan: originalPlan });
  record('Dashboard deep links and reload bootstrap correctly and narrow layouts keep metrics and actions reachable');
}
