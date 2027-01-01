import assert from 'node:assert/strict';
import path from 'node:path';

export const notificationRows = [
  { id: 'request-approve', kind: 'document_edit_requested', is_request: true, read_at: null, document_id: 'react-card-a', link: '/design/?doc=react-card-a&edit-request=approve', body: '' },
  { id: 'request-deny', kind: 'document_edit_requested', is_request: true, read_at: null, document_id: 'react-card-a', link: '/design/?doc=react-card-a&edit-request=deny', body: '' },
  { id: 'request-done', kind: 'seat_request_approved', is_request: true, read_at: '2026-09-20T00:00:00Z', body: 'Seat approved' },
  ...Array.from({ length: 18 }, (_, index) => ({ id: `comment-${index}`, kind: 'comment_reaction', is_request: false, read_at: index % 2 ? '2026-09-20T00:00:00Z' : null, title: index ? `Comment ${index}` : 'Reacted <img src=x onerror=alert(1)>', body: '' })),
].map((item) => ({ ...item, actor_display_name: 'Menu fixture', actor_user_id: 'menu-actor', document_name: 'Design system', created_at: '2026-09-20T00:00:00Z', workspace_id: 'react-workspace' }));

export function createMenuFixture() {
  const state = { rows: notificationRows.map(row => ({ ...row })), badge: null, enabled: false, failInitial: false, failMore: false, failDecision: false, queries: [], project: null, failProjectRename: false };
  function response(url, method) {
    if (url.pathname === '/v1/notifications/unread-count') return { data: { unread_count: state.badge ?? (state.enabled ? state.rows.filter(row => !row.read_at).length : 0) } };
    if (url.pathname === '/v1/notifications' && state.enabled) {
      state.queries.push(url.search);
      if (url.searchParams.has('cursor')) {
        if (state.failMore) { state.failMore = false; return { status: 503, data: {} }; }
        return { data: { notifications: [{ ...notificationRows.at(-1), id: 'older-comment', title: 'Older comment' }], next_cursor: null } };
      }
      if (state.failInitial) { state.failInitial = false; return { status: 503, data: {} }; }
      return { data: { notifications: state.rows.filter(row => !url.searchParams.has('workspace') || row.workspace_id === url.searchParams.get('workspace')), unread_count: state.rows.filter(row => !row.read_at).length, next_cursor: 'older' } };
    }
    if (method === 'POST' && /^\/v1\/notifications\/[^/]+\/read$/.test(url.pathname)) {
      const row = state.rows.find(row => row.id === decodeURIComponent(url.pathname.split('/')[3])); if (row) row.read_at = new Date().toISOString(); return { data: {} };
    }
    if (method === 'PATCH' && /^\/v1\/documents\/react-card-a\/edit-requests\/(approve|deny)$/.test(url.pathname)) {
      if (state.failDecision) { state.failDecision = false; return { status: 503, data: { message: 'Fixture decision failure' } }; }
      return { data: {} };
    }
    if (state.project && url.pathname === '/v1/workspaces/react-workspace/projects') return { data: { projects: [state.project] } };
    if (state.project && method === 'PATCH' && url.pathname === '/v1/projects/react-project') {
      if (state.failProjectRename) { state.failProjectRename = false; return { status: 503, data: {} }; }
      return { data: state.project };
    }
    return null;
  }
  return { state, response };
}

export async function capturePopulatedMenus(page, artifactDir, fixture) {
  fixture.state.enabled = true;
  await page.locator('[data-floating-panel="notifications"]').click();
  await page.waitForFunction(() => { const state = window.FigmigFilesReact.notificationSnapshot(); return state.loaded && !state.loading; });
  await page.evaluate(() => window.FigmigFilesReact.selectNotificationTab('requests'));
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    await page.locator('#files-floating-menu').screenshot({ path: path.join(artifactDir, `menu-requests-${theme}.png`), animations: 'disabled' });
  }
  await page.keyboard.press('Escape');
  fixture.state.enabled = false;
  await page.evaluate(async () => { window.FigmigFilesReact.selectNotificationTab('all'); await window.FigmigFilesReact.loadNotifications(); await window.FigmigFilesReact.refreshNotificationCount(); applyThemeMode('dark'); });
}

export async function checkAccountAndNotifications({ page, fixture, mutations, record, artifactDir }) {
  const previousLightSaves = mutations.filter(item => item.key === 'PATCH /v1/me' && item.body.theme === 'light').length;
  await page.locator('.profile-button').click();
  const theme = page.locator('[data-account-submenu="theme"]');
  await theme.focus(); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-theme-mode') === 'dark');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await theme.getAttribute('aria-expanded'), 'false');
  assert.equal(await theme.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-theme-mode') === 'dark');
  // Account refresh from another tab must keep the submenu mounted and focus intact.
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'figma.theme', newValue: 'light' })));
  assert.equal(await theme.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('[data-theme-mode="light"]').getAttribute('aria-checked'), 'true');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.resolvedTheme === 'light');
  await page.waitForFunction(() => document.querySelector('#files-floating-menu').hidden);
  assert.equal(await page.locator('.profile-button').evaluate(node => node === document.activeElement), true);
  assert.equal(await page.evaluate(() => localStorage.getItem('figma.theme')), 'light');
  await page.evaluate(() => window.FigmigFilesReact.flushSettingsPreferences());
  assert.equal(mutations.filter(item => item.key === 'PATCH /v1/me' && item.body.theme === 'light').length, previousLightSaves + 1);
  await page.locator('.profile-button').click();
  await theme.focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('End'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.resolvedTheme === 'dark');
  await page.evaluate(() => window.FigmigFilesReact.flushSettingsPreferences());
  assert.equal(await page.locator('#files-floating-menu').isHidden(), true);
  record('Account keyboard submenu, cross-tab theme refresh, persistence and focus return retain one owner');

  await page.locator('.workspace-team-button').click();
  await page.keyboard.press('End');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-workspace-action')), 'settings');
  await page.keyboard.press('Home');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-workspace-id')), 'react-workspace');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !filesRouteLoading && document.querySelector('#files-floating-menu').hidden);
  record('Workspace menu keyboard selection routes through the workspace controller');

  fixture.state.enabled = true; fixture.state.failInitial = true;
  await page.locator('[data-floating-panel="notifications"]').click();
  await page.locator('[data-notification-retry]').waitFor();
  await page.locator('[data-notification-retry]').click();
  await page.waitForFunction(() => { const state = window.FigmigFilesReact.notificationSnapshot(); return !state.loading && state.list.length === 21; });
  assert.equal(await page.locator('.notifications-item-subtitle img').count(), 0);
  assert.ok((await page.locator('[data-notification-id="comment-0"] .notifications-item-subtitle').textContent()).includes('<img src=x onerror=alert(1)>'));
  const requestTab = page.locator('[data-notification-tab="requests"]');
  await requestTab.click();
  assert.equal(await page.locator('.notifications-request-section[aria-label="Pending"] .notifications-item').count(), 2);
  assert.equal(await page.locator('.notifications-request-section[aria-label="Done"] .notifications-item').count(), 1);
  await requestTab.focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('[data-notification-tab="unread"]').getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('.notifications-item:not(.is-unread)').count(), 0);
  await page.keyboard.press('Home');
  assert.equal(await page.locator('[data-notification-tab="all"]').getAttribute('aria-selected'), 'true');
  record('Notification loading failure retries and request/unread tabs preserve safe text and keyboard navigation');

  // Use a real scroll plus a real controller refresh, as a realtime insertion would.
  await page.locator('[data-notification-click="comment-8"]').focus();
  const before = await page.evaluate(() => {
    const body = document.querySelector('.notifications-popover-body'); body.scrollTop = 420;
    const top = body.getBoundingClientRect().top;
    const anchor = [...body.querySelectorAll('[data-notification-id]')].find(row => row.getBoundingClientRect().bottom > top);
    window.__notificationAnchor = anchor;
    return { id: anchor.dataset.notificationId, offset: anchor.getBoundingClientRect().top - top, focused: document.activeElement?.dataset.notificationClick };
  });
  const pushed = { ...notificationRows[3], id: 'realtime-row' }; fixture.state.rows.unshift(pushed);
  await page.evaluate(row => window.FigmigFilesReact.receiveNotification(row), pushed);
  const after = await page.evaluate(id => {
    const body = document.querySelector('.notifications-popover-body');
    const anchor = [...body.querySelectorAll('[data-notification-id]')].find(row => row.dataset.notificationId === id);
    return { sameNode: anchor === window.__notificationAnchor, offset: anchor.getBoundingClientRect().top - body.getBoundingClientRect().top, focused: document.activeElement?.dataset.notificationClick };
  }, before.id);
  assert.equal(after.sameNode, true); assert.ok(Math.abs(after.offset - before.offset) < 1); assert.equal(after.focused, before.focused);
  fixture.state.failMore = true;
  await page.locator('[data-notification-load-more]').click();
  await page.locator('[data-notification-retry]').waitFor();
  assert.equal(await page.locator('[data-notification-id="realtime-row"]').count(), 1);
  await page.locator('[data-notification-retry]').click();
  await page.locator('[data-notification-id="older-comment"]').waitFor();
  assert.equal(await page.locator('[data-notification-load-more]').count(), 0);
  record('Notification refresh preserves keyed rows, reading position and focus; failed pagination retries without losing rows');

  await requestTab.click(); fixture.state.failDecision = true;
  await page.locator('[data-notification-accept="request-approve"]').click();
  await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent.includes('Fixture decision failure'));
  assert.equal(await page.locator('[data-notification-accept="request-approve"]').count(), 1);
  await page.locator('[data-notification-accept="request-approve"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-notification-accept="request-approve"]'));
  assert.equal(await page.locator('.notifications-request-section[aria-label="Done"] [data-notification-id="request-approve"]').count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-notification-click')), 'request-approve');
  await page.locator('[data-notification-decline="request-deny"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-notification-decline="request-deny"]'));
  assert.equal(mutations.filter(item => item.key.endsWith('/edit-requests/approve')).length, 2);
  assert.deepEqual(mutations.find(item => item.key.endsWith('/edit-requests/deny')).body, { action: 'deny' });
  assert.equal(await page.locator('.notifications-request-section[aria-label="Pending"]').count(), 0);
  await page.locator('#files-floating-menu').screenshot({ path: path.join(artifactDir, 'notifications-decisions.png'), animations: 'disabled' });
  record('Notification approve failure retains actions; successful approve/deny dispatch once and move requests to Done');

  // Add a fixture-only source option to exercise the real source selector.
  await page.evaluate(() => { window.FigmigFilesReact.replaceFilesWorkspaces([...apiWorkspaces, { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'Second fixture workspace' }]); window.FigmigFilesReact.syncNotificationSources(); });
  await page.locator('[data-notif-kind-filter-toggle]').focus(); await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-notif-kind-filter') === 'all');
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const state = window.FigmigFilesReact.notificationSnapshot(); return !state.loading && state.source === 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'; });
  assert.ok(fixture.state.queries.some(query => query.includes('workspace=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')));
  assert.equal(await page.locator('[data-notif-kind-filter-toggle]').getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('.notifications-popover-body').evaluate(node => node.scrollTop), 0);
  await page.locator('[data-notif-kind-filter-toggle]').click(); await page.keyboard.press('Escape');
  assert.equal(await page.locator('#files-floating-menu').isVisible(), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-floating-panel="notifications"]').evaluate(node => node === document.activeElement), true);
  fixture.state.enabled = false;
  await page.evaluate(async () => { window.FigmigFilesReact.removeFilesWorkspace('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'); window.FigmigFilesReact.syncNotificationSources(); window.FigmigFilesReact.selectNotificationTab('all'); window.FigmigFilesReact.selectNotificationSource('all'); await window.FigmigFilesReact.refreshNotificationCount(); });
  await page.waitForFunction(() => !window.FigmigFilesReact.notificationSnapshot().loading);
  record('Notification source selector fetches the chosen workspace, resets scrolling and closes nested menus in order');
}

export async function checkContextMenus({ page, fixture, mutations, record }) {
  const card = page.locator('article[data-card-id="react-card-a"]');
  await card.click({ button: 'right' });
  assert.equal(await page.locator('#files-context-menu').getAttribute('data-renderer'), 'react');
  await page.keyboard.press('End');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-menu-action')), 'delete');
  await page.keyboard.press('Home');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-menu-action')), 'open');
  await page.keyboard.press('Escape');
  assert.equal(await card.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('#files-context-menu').getAttribute('data-renderer'), null);
  await card.locator('[data-card-menu]').focus(); await page.keyboard.press('Enter');
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-menu-action')), 'rename');
  await page.keyboard.press('Enter');
  await page.locator('[data-card-rename-input="react-card-a"]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await card.locator('.file-title').textContent(), 'Design system');
  record('Document context menu mounts one React owner and supports right click, keyboard entry, rename and focus return');

  fixture.state.project = { id: 'react-project', name: 'Product', workspace_id: 'react-workspace', updated_at: new Date(Date.now() - 3600_000).toISOString(), your_role: 'owner' };
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
  const menuButton = page.locator('[data-project-menu="react-project"]');
  await menuButton.click();
  await page.keyboard.press('End');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-project-menu-action')), 'delete');
  await page.keyboard.press('Escape');
  assert.equal(await menuButton.evaluate(node => node === document.activeElement), true);
  await menuButton.click(); await page.keyboard.press('Home'); await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: 'Rename project' }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await menuButton.evaluate(node => node === document.activeElement), true);
  fixture.state.failProjectRename = true;
  await menuButton.click(); await page.locator('[data-project-menu-action="rename"]').click();
  await page.locator('#files-app-dialog-input').fill('Rejected project rename'); await page.locator('[data-app-dialog-confirm]').click();
  await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent.includes('Rename failed'));
  assert.equal(await page.evaluate(() => apiProjects.find(p => p.id === 'react-project').name), 'Product');
  fixture.state.project.name = 'Renamed project';
  await menuButton.click(); await page.locator('[data-project-menu-action="rename"]').click();
  await page.locator('#files-app-dialog-input').fill('Renamed project'); await page.locator('[data-app-dialog-confirm]').click();
  await page.waitForFunction(() => apiProjects.find(p => p.id === 'react-project')?.name === 'Renamed project');
  assert.deepEqual(mutations.filter(item => item.key === 'PATCH /v1/projects/react-project').map(item => item.body), [{ name: 'Rejected project rename' }, { name: 'Renamed project' }]);
  fixture.state.project.name = 'Product';
  await page.evaluate(() => refreshProjectsForActiveWorkspace());
  fixture.state.project = null;
  await page.locator('[data-sidebar-route="recents"]').click();
  await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
  record('Project context menu keyboard, prompt cancel/focus and rename success/error execute their controller once');
}
