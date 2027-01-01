import { captureAccountFixture, restoreAccountFixture } from './files-react-account-fixture.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
export function createWorkspaceLifecycleFixture() {
  const state = { enabled: false, fail: '', status: 503, hold: '', pending: new Set(), serial: 0 }, requests = [];
  return { state, requests, release() { for (const resolve of state.pending) resolve(); state.pending.clear(); state.hold = ''; },
    async response(url, method, body) {
      if (!state.enabled) return null;
      const create = url.pathname === '/v1/workspaces' && method === 'POST';
      const leave = /^\/v1\/workspaces\/[^/]+\/membership$/.test(url.pathname) && method === 'DELETE';
      const document = url.pathname === '/v1/documents' && method === 'POST' && body.workspace_id?.startsWith('lifecycle-');
      if (create || leave || document) {
        const key = create ? 'create' : leave ? 'leave' : 'document', fail = state.fail === key, status = state.status;
        if (fail) state.fail = ''; requests.push({ key, path: url.pathname, body });
        if (state.hold === key) await new Promise(resolve => state.pending.add(resolve));
        if (fail) return { status, data: { message: 'Workspace lifecycle fixture failure' } };
        if (create) return { status: 201, data: { id: `lifecycle-${++state.serial}`, name: `Canonical ${body.name}`, plan: 'free', your_role: 'owner', logo_url: null } };
        return leave ? { status: 204, data: null } : { status: 201, data: { id: 'lifecycle-design', name: body.name, workspace_id: body.workspace_id, project_id: null } };
      }
      if (/^\/v1\/workspaces\/lifecycle-[^/]+\/projects$/.test(url.pathname)) return { data: { projects: [] } };
      if (/^\/v1\/workspaces\/lifecycle-[^/]+\/tags$/.test(url.pathname)) return { data: { tags: [] } };
      if (/^\/v1\/workspaces\/lifecycle-[^/]+\/admin\//.test(url.pathname)) return { status: 403, data: {} };
      return null;
    },
  };
}
export async function checkWorkspaceLifecycle({ page, fixture, artifactDir, record }) {
  fixture.state.enabled = true;
  const originalURL = page.url(), original = await page.evaluate(() => ({ workspaces: apiWorkspaces, workspace: apiWorkspaceId }));
  const calls = key => fixture.requests.filter(row => row.key === key);
  const create = page.getByRole('dialog', { name: 'Create workspace', exact: true }), leave = page.getByRole('dialog', { name: 'Leave team?', exact: true });
  const name = page.locator('#workspace-lifecycle-name'), submit = page.locator('[data-workspace-lifecycle-submit]');
  const openCreate = async () => { await page.locator('[data-floating-panel="workspace"]').click(); await page.locator('[data-workspace-action="create"]').click(); await create.waitFor(); };
  const openLeave = async () => { await page.locator('[data-all-projects-title-menu]').click(); await page.locator('[data-team-title-action="leave-team"]').click(); await leave.waitFor(); };
  await openCreate(); await name.fill(' '); await name.press('Enter'); await create.getByRole('alert').waitFor(); assert.equal(calls('create').length, 0);
  await name.fill('New team'); await page.evaluate(() => { window.__lifecycleInput = document.activeElement; renderCards(); syncWorkspaceRow(); });
  assert.equal(await name.inputValue(), 'New team'); assert.equal(await page.evaluate(() => document.activeElement === window.__lifecycleInput), true);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    await create.screenshot({ path: path.join(artifactDir, `workspace-create-${theme}.png`), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 360, height: 800 }); await page.evaluate(() => applyThemeMode('dark'));
  const box = await create.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 360);
  await create.screenshot({ path: path.join(artifactDir, 'workspace-create-narrow.png'), animations: 'disabled' }); await page.setViewportSize({ width: 1280, height: 900 });
  fixture.state.fail = 'create'; await name.press('Enter'); await create.getByRole('alert').waitFor(); assert.equal(await name.inputValue(), 'New team');
  fixture.state.hold = 'create'; const creating = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/v1/workspaces');
  await name.press('Enter'); await creating; const count = calls('create').length; await submit.evaluate(node => node.click()); assert.equal(calls('create').length, count);
  fixture.release(); await create.waitFor({ state: 'hidden' }); await page.waitForFunction(() => apiWorkspaceId.startsWith('lifecycle-') && !filesRouteLoading);
  assert.equal(await page.evaluate(() => apiWorkspaces.find(row => row.id === apiWorkspaceId).name), 'Canonical New team'); assert.equal(calls('create').at(-1).body.name, 'New team');
  record('Workspace creation opens from the actual menu, keeps validated drafts/focus through refresh and failure, serializes requests and publishes the canonical owner workspace');

  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click(); await page.waitForFunction(() => !filesRouteLoading); await openLeave();
  assert.equal(await submit.isDisabled(), true); await leave.getByText('Transfer ownership before leaving this team.', { exact: true }).waitFor(); assert.equal(calls('leave').length, 0);
  await page.keyboard.press('Escape'); assert.equal(await page.locator('[data-all-projects-title-menu]').evaluate(node => node === document.activeElement), true);
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row => row.id === apiWorkspaceId).id, your_role: 'editor' }); syncWorkspaceRow(); });
  await openLeave(); await page.keyboard.press('Escape'); assert.equal(calls('leave').length, 0); await openLeave();
  fixture.state.fail = 'leave'; fixture.state.status = 403; await submit.click(); await leave.getByRole('alert').waitFor(); assert.equal(await page.evaluate(() => apiWorkspaceId.startsWith('lifecycle-')), true);
  fixture.state.hold = 'leave'; const leaving = page.waitForRequest(req => req.method() === 'DELETE' && req.url().endsWith('/membership')); await submit.click(); await leaving;
  assert.equal(await page.evaluate(() => apiWorkspaceId.startsWith('lifecycle-')), true); const leavingCount = calls('leave').length; await submit.evaluate(node => node.click()); assert.equal(calls('leave').length, leavingCount);
  fixture.release(); await leave.waitFor({ state: 'hidden' }); await page.waitForFunction(() => apiWorkspaceId === 'react-workspace' && !filesRouteLoading);
  assert.equal(await page.evaluate(() => apiWorkspaces.some(row => row.id.startsWith('lifecycle-'))), false);
  record('Leaving protects owners, requires explicit confirmation, retains membership after failure and selects the remaining workspace only after settled success');

  await openCreate(); await name.fill('Cancelled create'); fixture.state.hold = 'create';
  let requested = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/v1/workspaces'); await name.press('Enter'); await requested;
  await page.keyboard.press('Escape'); await openCreate(); await name.fill('Replacement draft'); fixture.release(); await page.waitForLoadState('networkidle');
  assert.equal(await name.inputValue(), 'Replacement draft'); assert.equal(await page.evaluate(() => apiWorkspaces.some(row => row.id.startsWith('lifecycle-'))), false); await page.keyboard.press('Escape');
  await openCreate(); await name.fill('Old account create'); fixture.state.hold = 'create'; requested = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/v1/workspaces'); await name.press('Enter'); await requested;
  const accountFixture = await captureAccountFixture(page);
  await page.evaluate(() => { saveAccounts([{ user_id: 'lifecycle-other', active: true, access_token: 'react-fixture-token', expires_at: Date.now() + 3600000 }]); syncWorkspaceRow(); });
  await create.waitFor({ state: 'hidden' }); fixture.release(); await page.waitForLoadState('networkidle'); assert.equal(await page.evaluate(() => apiWorkspaces.some(row => row.id.startsWith('lifecycle-'))), false);
  await restoreAccountFixture(page, accountFixture);
  record('Dismissal and account replacement abort pending creation and fence late success from a new draft or account');

  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row => row.id === apiWorkspaceId).id, your_role: 'viewer' }); syncWorkspaceRow(); }); await openLeave();
  fixture.state.hold = 'leave'; requested = page.waitForRequest(req => req.method() === 'DELETE' && req.url().endsWith('/membership')); await submit.click(); await requested;
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row => row.id === apiWorkspaceId).id, your_role: 'owner' }); syncWorkspaceRow(); }); await leave.waitFor({ state: 'hidden' }); fixture.release(); await page.waitForLoadState('networkidle');
  assert.equal(await page.evaluate(() => apiWorkspaces.some(row => row.id === 'react-workspace')), true);
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(row => row.id === apiWorkspaceId).id, your_role: 'viewer' }); syncWorkspaceRow(); }); await openLeave(); await submit.click(); await leave.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !apiWorkspaceId && apiWorkspaces.length === 0 && !filesRouteLoading);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  record('Role changes fence a delayed leave response, and leaving the last workspace clears its documents, tags and selection without stranding modal isolation');

  await page.evaluate(() => setPageRoute('drafts'));
  const editorRoute = '**/design/**'; await page.route(editorRoute, route => route.fulfill({ contentType: 'text/html', body: '<title>Workspace handoff fixture</title>' }));
  await page.locator('[data-new-design-file]').click(); await create.waitFor(); await name.fill('First workspace'); await name.press('Enter');
  await page.waitForURL('**/design/?doc=lifecycle-design'); assert.equal(calls('document').length, 1); assert.equal(calls('document')[0].body.workspace_id, `lifecycle-${fixture.state.serial}`); assert.equal(calls('document')[0].body.draft, true);
  await page.unroute(editorRoute); fixture.state.enabled = false; await page.goto(originalURL); await page.waitForFunction(() => !filesRouteLoading && apiWorkspaceId === 'react-workspace');
  await page.evaluate(data => { window.FigmigFilesReact.replaceFilesWorkspaces(data.workspaces); window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: data.workspace }); saveUiPref('workspaceId', data.workspace); rebuildWorkspaceMenuFromApi(); syncWorkspaceRow(); setPageRoute('recents'); }, original);
  await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
  record('An account with no workspace can use New Design to create its first workspace, then creates one draft in that confirmed workspace and reaches the editor URL');
}
