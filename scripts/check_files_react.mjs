import { createPreferencesFixture, checkPreferences } from './files-react-preferences-checks.mjs';
import { installFilesHostFixture } from './files-host-fixture.mjs';
import { checkCollectionFilters } from './files-react-filter-checks.mjs';
import { checkNavigation } from './files-react-navigation-checks.mjs';
import { createProjectCollectionFixture, checkProjectCollection } from './files-react-project-collection-checks.mjs';
import { createCollectionFixture, checkCollection } from './files-react-collection-checks.mjs';
import { checkSelection } from './files-react-selection-checks.mjs';
import { createPublicLinksFixture, checkPublicLinks } from './files-react-public-links-checks.mjs';
import { createCreationFixture, checkCreation } from './files-react-creation-checks.mjs';
import { createDocumentCommandsFixture, checkDocumentCommands } from './files-react-document-commands-checks.mjs';
import { createMetadataFixture, checkMetadata } from './files-react-metadata-checks.mjs';
import { createWorkspaceLifecycleFixture, checkWorkspaceLifecycle } from './files-react-workspace-lifecycle-checks.mjs';
import { createProjectCommandsFixture, checkProjectCommands } from './files-react-project-commands-checks.mjs';
import { createWorkspaceDialogFixture, captureWorkspaceDialog, checkWorkspaceDialog } from './files-react-workspace-dialog-checks.mjs';
import { createProjectActionsFixture, captureProjectActions, checkProjectActions } from './files-react-project-actions-checks.mjs';
import { createUpgradeFixture, captureUpgrade, checkUpgrade } from './files-react-upgrade-checks.mjs';
import { createPeopleFixture, capturePeople, checkPeople } from './files-react-people-checks.mjs';
import { createWorkspaceSettingsFixture, captureWorkspaceSettings, checkWorkspaceSettings } from './files-react-workspace-settings-checks.mjs';
import { createContentFixture, captureContent, checkContent } from './files-react-content-checks.mjs';
import { createRegistryFixture, captureRegistry, checkRegistry } from './files-react-registry-checks.mjs';
import { createBillingFixture, captureBilling, checkBilling } from './files-react-billing-checks.mjs';
import { createSeatDialogFixture, captureSeatDialogs, checkSeatDialogs } from './files-react-seat-dialog-checks.mjs';
import { createDashboardFixture, captureDashboard, checkDashboard } from './files-react-dashboard-checks.mjs';
import { createActivityFixture, captureActivity, checkActivity } from './files-react-activity-checks.mjs';
import { captureSettingsPanel, checkSettingsPanel } from './files-react-settings-panel-checks.mjs';
import { captureAvatar, checkAvatar } from './files-react-avatar-checks.mjs';
import { createOrganizationFixture, captureOrganization, checkOrganization } from './files-react-org-admin-checks.mjs';
import { captureSettingsForms, createSettingsFixture, checkSettingsForms } from './files-react-settings-checks.mjs';
import { createSharingFixture, checkSharing } from './files-react-sharing-checks.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureProjectSettings, checkProjectSettings } from './files-react-project-settings-checks.mjs';
import { captureProjects, createProjectFixture, checkProjects } from './files-react-project-checks.mjs';
import { captureActions, createActionFixture, checkActions } from './files-react-actions-checks.mjs';
import { captureDialogs, checkDialogs } from './files-react-dialog-checks.mjs';
import { createMenuFixture, capturePopulatedMenus, checkAccountAndNotifications, checkContextMenus } from './files-react-menu-checks.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseline = process.env.FIGMIG_FILES_BASELINE_ROOT;
const webRoot = process.env.FIGMIG_FILES_WEB_ROOT;
const artifactDir = path.resolve(repo, process.env.FIGMIG_FILES_REACT_ARTIFACTS || 'trash/files-react-migration/after');
const captureOnly = process.argv.includes('--capture-only');
await mkdir(artifactDir, { recursive: true });

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/convert' && creationFixture.state.enabled) {
    // Let XHR actually transmit its multipart body, then hold conversion on the
    // server. Holding a CDP-intercepted request also holds upload completion.
    for await (const chunk of req) { /* consume fixture bytes without persistence */ }
    const reply = await creationFixture.response(new URL(req.url, origin), req.method, null);
    if (!res.destroyed) res.writeHead(reply.status || 200, { 'Content-Type': 'application/json' }).end(JSON.stringify(reply.data));
    return;
  }
  const relative = webRoot ? `${webRoot}${url.pathname}${url.pathname.endsWith('/') ? 'index.html' : ''}` : url.pathname.startsWith('/files/')
    ? `apps/files_app/${url.pathname.slice(7) || 'index.html'}`
    : url.pathname.startsWith('/fonts/') ? `apps/fonts/${url.pathname.slice(7)}` : null;
  if (!relative || relative.includes('..')) { res.writeHead(404).end(); return; }
  try {
    let contents;
    if (baseline) {
      try { contents = await readFile(path.resolve(repo, baseline, relative)); } catch { /* use untouched source */ }
    }
    contents ??= await readFile(path.join(repo, relative));
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png' };
    res.writeHead(200, { 'Content-Type': mime[path.extname(relative)] || 'application/octet-stream' }).end(contents);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, ...(process.env.FIGMIG_QA_BROWSER_CHANNEL ? { channel: process.env.FIGMIG_QA_BROWSER_CHANNEL } : {}) });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
await installFilesHostFixture(context);
const runtimeErrors = [];
const unexpectedRequests = [];
const mutations = [];
const documentQueries = [];
const checks = [];
const menuFixture = createMenuFixture();
const actionFixture = createActionFixture();
const projectFixture = createProjectFixture();
const sharingFixture = createSharingFixture();
const settingsFixture = createSettingsFixture();
const organizationFixture = createOrganizationFixture();
const activityFixture = createActivityFixture();
const dashboardFixture = createDashboardFixture();
const seatDialogFixture = createSeatDialogFixture();
const billingFixture = createBillingFixture();
const registryFixture = createRegistryFixture();
const contentFixture = createContentFixture();
const workspaceSettingsFixture = createWorkspaceSettingsFixture();
const peopleFixture = createPeopleFixture();
const upgradeFixture = createUpgradeFixture();
const projectActionsFixture = createProjectActionsFixture();
const workspaceDialogFixture = createWorkspaceDialogFixture();
const projectCommandsFixture = createProjectCommandsFixture();
const workspaceLifecycleFixture = createWorkspaceLifecycleFixture();
const metadataFixture = createMetadataFixture();
const documentCommandsFixture = createDocumentCommandsFixture();
const creationFixture = createCreationFixture();
const publicLinksFixture = createPublicLinksFixture();
const collectionFixture = createCollectionFixture();
const projectCollectionFixture = createProjectCollectionFixture();
const preferencesFixture = createPreferencesFixture();
let failNextRename = false;
let releaseDocuments;
const documentsReady = new Promise(resolve => { releaseDocuments = resolve; });
let releaseConversion;
const conversionReady = new Promise(resolve => { releaseConversion = resolve; });
let conversionCount = 0;
const updatedAt = new Date(Date.now() - 3600_000).toISOString();
const documents = [
  { id: 'react-card-a', name: 'Design system', tags: ['design', 'review'], your_role: 'owner', project_id: 'react-project' },
  { id: 'react-card-b', name: 'Launch screens', tags: [], your_role: 'editor' },
  { id: 'react-card-c', name: 'Read-only reference', tags: ['reference'], your_role: 'viewer' },
].map(doc => ({ ...doc, workspace_id: 'react-workspace', updated_at: updatedAt, created_at: updatedAt, last_viewed_at: updatedAt }));

await context.addInitScript(() => {
  window.FIGMA_API_BASE = location.origin;
  sessionStorage.setItem('figma.auth', JSON.stringify({ access_token: 'react-fixture-token', expires_at: Date.now() + 3600_000 }));
  // Keep the opaque fixture token for existing security/account-switch checks,
  // but provide the stable account identity before preference initialization.
  if (!sessionStorage.getItem('figma.accounts')) sessionStorage.setItem('figma.accounts', JSON.stringify([{
    user_id: 'react-user', email: 'react@example.test', display_name: 'React migration', avatar_url: null,
    access_token: 'react-fixture-token', expires_at: Date.now() + 3600_000, added_at: Date.now(), active: true,
  }]));
  localStorage.setItem('figma.theme', 'dark');
});
await context.routeWebSocket('**/*', () => {});
await context.route('**/*', async route => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin) {
    unexpectedRequests.push(`external ${url.origin}${url.pathname}`);
    await route.abort();
    return;
  }
  if (url.pathname === '/api/convert') {
    if (creationFixture.state.enabled) { await route.continue(); return; }
    conversionCount++;
    if (conversionCount === 1) await conversionReady;
    await route.fulfill({ status: 503, contentType: 'text/plain', body: 'Fixture converter failure' }).catch(() => {});
    return;
  }
  if (!url.pathname.startsWith('/v1/')) { await route.continue(); return; }
  const method = request.method();
  const key = `${method} ${url.pathname}`;
  const requestBody = request.headers()['content-type']?.startsWith('multipart/form-data') ? { multipart: true } : request.postDataJSON();
  if (method !== 'GET') mutations.push({ key, body: requestBody });
  assert.equal(request.headers().authorization, 'Bearer react-fixture-token');
  let data;
  let status = 200;
  const menuResponse = await preferencesFixture.response(url, method, requestBody) || await projectCollectionFixture.response(url, method) || await collectionFixture.response(url, method) || await publicLinksFixture.response(url, method, requestBody) || await creationFixture.response(url, method, requestBody) || await documentCommandsFixture.response(url, method, requestBody) || await metadataFixture.response(url, method, requestBody) || await workspaceLifecycleFixture.response(url, method, requestBody) || await projectCommandsFixture.response(url, method, requestBody) || await workspaceDialogFixture.response(url, method, requestBody) || await projectActionsFixture.response(url, method, requestBody) || await upgradeFixture.response(url, method, requestBody) || await peopleFixture.response(url, method, requestBody) || await workspaceSettingsFixture.response(url, method, requestBody) || await contentFixture.response(url, method) || await registryFixture.response(url, method, requestBody) || await billingFixture.response(url, method, requestBody) || await seatDialogFixture.response(url, method, requestBody) || await dashboardFixture.response(url, method, requestBody) || await activityFixture.response(url, method) || await organizationFixture.response(url, method) || await settingsFixture.response(url, method, requestBody) || await sharingFixture.response(url, method, requestBody) || await projectFixture.response(url, method, requestBody) || menuFixture.response(url, method) || actionFixture.response(url, method, requestBody);
  if (menuResponse) { status = menuResponse.status || 200; data = menuResponse.data; }
  else if (url.pathname === '/v1/me') data = { id: 'react-user', email: 'react@example.test', display_name: 'React migration', theme: 'dark', settings: {} };
  else if (url.pathname === '/v1/me/stats') data = { document_count: 3 };
  else if (url.pathname === '/v1/me/feature-flags') data = { flags: { public_share: false } };
  else if (url.pathname === '/v1/auth/job-assets/session') data = {};
  else if (url.pathname === '/v1/me/stars') data = { document_ids: [] };
  else if (url.pathname === '/v1/me/project-stars') data = { project_ids: [] };
  else if (url.pathname === '/v1/workspaces') data = { workspaces: [{ id: 'react-workspace', name: 'Migration workspace', your_role: 'owner', plan: 'starter' }] };
  else if (url.pathname === '/v1/workspaces/react-workspace/projects') data = { projects: [{ id: 'react-project', name: 'Product', workspace_id: 'react-workspace', updated_at: updatedAt, your_role: 'owner' }] };
  else if (url.pathname === '/v1/workspaces/react-workspace/tags') data = { tags: [{ tag: 'design', doc_count: 2 }, { tag: 'review', doc_count: 1 }] };
  else if (url.pathname === '/v1/organizations') data = { organizations: [] };
  else if (url.pathname === '/v1/notifications') data = { notifications: [], next_cursor: null };
  else if (url.pathname === '/v1/notifications/unread-count') data = { unread_count: 0 };
  else if (url.pathname === '/v1/realtime/user-events-ticket') data = { ticket: 'fixture-ticket' };
  else if (/^\/v1\/workspaces\/react-workspace\/admin\/(dashboard|overview|invoices|plan-limits)$/.test(url.pathname)
    || /^\/v1\/organizations\/react-org\/admin\/(overview|workspaces|audit-log)$/.test(url.pathname)) {
    status = 403; data = { message: 'Fixture access denied' };
  }
  else if (url.pathname === '/v1/documents' && method === 'GET') {
    documentQueries.push(url.search);
    await documentsReady;
    data = { documents: url.searchParams.has('trash') ? [] : documents, next_offset: null };
  } else if (/^\/v1\/documents\/react-card-[abc]\/star$/.test(url.pathname)) data = {};
  else if (/^\/v1\/documents\/react-card-[abc]\/tags\//.test(url.pathname) && method === 'DELETE') {
    const id = url.pathname.split('/')[3];
    const tag = decodeURIComponent(url.pathname.split('/')[5]);
    const doc = documents.find(item => item.id === id);
    doc.tags = doc.tags.filter(item => item !== tag);
    data = {};
  } else if (/^\/v1\/documents\/react-card-[abc]$/.test(url.pathname) && method === 'PATCH') {
    const doc = documents.find(item => item.id === url.pathname.split('/').at(-1));
    if (failNextRename) { status = 503; data = { message: 'fixture failure' }; failNextRename = false; }
    else { Object.assign(doc, request.postDataJSON()); data = doc; }
  } else if (url.pathname === '/v1/documents/reorder') data = {};
  else { unexpectedRequests.push(key); status = 501; data = { message: 'Unconfigured fixture endpoint' }; }
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
});

const page = await context.newPage();
page.setDefaultTimeout(10_000);
page.on('pageerror', error => runtimeErrors.push(error.message));
const waitFor = condition => page.waitForFunction(condition);
const card = id => page.locator(`article.file-card[data-card-id="${id}"]`);
const record = name => { checks.push(name); process.stdout.write(`PASS ${name}\n`); };

async function capture(name) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.querySelectorAll('.file-thumb img')).map(img => img.decode().catch(() => {})));
  });
  await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `${name}.png`), animations: 'disabled' });
  await page.locator('.files-sidebar').screenshot({ path: path.join(artifactDir, `sidebar-${name}.png`), animations: 'disabled' });
  await page.locator('.page-header-row').screenshot({ path: path.join(artifactDir, `controls-${name}.png`), animations: 'disabled' });
  await page.locator('.files-toolbar').screenshot({ path: path.join(artifactDir, `toolbar-${name}.png`), animations: 'disabled' });
}

try {
  await page.goto(`${origin}/files/`);
  await waitFor(() => typeof renderCards === 'function' && document.querySelectorAll('.files-skeleton-card').length === 8);
  if (!baseline) assert.equal(await page.locator('#files-grid').getAttribute('data-renderer'), 'react');
  record('parser/bootstrap reaches the collection loading state');
  releaseDocuments();
  await waitFor(() => document.querySelectorAll('article.file-card').length === 3);
  if (process.argv.includes('--settings-only')) {
    await checkSettingsForms({ page, fixture: settingsFixture, record, artifactDir });
    await checkSettingsPanel({ page, fixture: settingsFixture, mutations, artifactDir, record });
    await checkAvatar({ page, fixture: settingsFixture, mutations, artifactDir, record });

  } else if (process.argv.includes('--menus-only')) {
    await checkAccountAndNotifications({ page, fixture: menuFixture, mutations, record, artifactDir });
    await checkContextMenus({ page, fixture: menuFixture, mutations, record });
  } else if (process.argv.includes('--preferences-only')) {
    await checkPreferences({ page, fixture: preferencesFixture, record });
  } else if (process.argv.includes('--filters-only')) {
    await checkCollectionFilters({ page, record, documentQueries, artifactDir });
  } else if (process.argv.includes('--navigation-only')) {
    await checkNavigation({ page, record, documentQueries });
  } else if (process.argv.includes('--project-collection-only')) {
    await checkProjectCollection({ page, fixture: projectCollectionFixture, artifactDir, record });
  } else if (process.argv.includes('--projects-only')) {
    await captureProjects({ page, artifactDir, fixture: projectFixture });
    await checkProjects({ page, fixture: projectFixture, record, mutations });
    await checkProjectCommands({ page, fixture: projectCommandsFixture, artifactDir, record });
  } else if (process.argv.includes('--metadata-only')) {
    await checkMetadata({ page, fixture: metadataFixture, artifactDir, record });
  } else if (process.argv.includes('--collection-only')) {
    await checkCollection({ page, fixture: collectionFixture, artifactDir, record });
  } else if (process.argv.includes('--selection-only')) {
    await checkSelection({ page, artifactDir, record });
  } else if (process.argv.includes('--public-links-only')) {
    await checkPublicLinks({ page, fixture: publicLinksFixture, artifactDir, record });
  } else if (process.argv.includes('--creation-only')) {
    await checkCreation({ page, fixture: creationFixture, artifactDir, record });
  } else {
  await capture('grid-dark');
  await page.locator('[data-view-mode="list"]').check();
  await capture('list-dark');
  await page.evaluate(() => applyThemeMode('light'));
  await capture('list-light');
  await page.locator('[data-view-mode="grid"]').check();
  await capture('grid-light');
  await page.evaluate(() => applyThemeMode('dark'));
  record('grid/list and light/dark screenshots captured');

  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    for (const kind of ['sort', 'files', 'tag-filter']) {
      await page.locator(`[data-filter-menu="${kind}"]`).click();
      if (kind === 'tag-filter') await page.waitForSelector('[data-tag-filter-value="design"]');
      await page.locator('#files-floating-menu').screenshot({ path: path.join(artifactDir, `menu-${kind}-${theme}.png`), animations: 'disabled' });
      await page.keyboard.press('Escape');
    }
    for (const kind of ['product-more', 'draft-create']) {
      await page.locator(`[data-floating-panel="${kind}"]`).click();
      await page.locator('#files-floating-menu').screenshot({ path: path.join(artifactDir, `menu-${kind}-${theme}.png`), animations: 'disabled' });
      await page.keyboard.press('Escape');
    }
  }
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    for (const kind of ['workspace', 'profile', 'notifications', 'help']) {
      await page.locator(`[data-floating-panel="${kind}"]`).click();
      if (kind === 'notifications') await waitFor(() => { const state = window.FigmigFilesReact.notificationSnapshot(); return state.loaded && !state.loading; });
      await page.locator('#files-floating-menu').screenshot({ path: path.join(artifactDir, `menu-${kind}-${theme}.png`), animations: 'disabled' });
      if (kind === 'profile') {
        await page.locator('[data-account-submenu="theme"]').hover();
        await page.locator('#files-floating-menu').screenshot({ path: path.join(artifactDir, `menu-theme-${theme}.png`), animations: 'disabled' });
        await page.keyboard.press('Escape');
      }
      await page.keyboard.press('Escape');
    }
  }
  await page.evaluate(() => applyThemeMode('dark'));
  record('sort, file-type and tag menu screenshots captured in both themes');

  await capturePopulatedMenus(page, artifactDir, menuFixture);
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    await card('react-card-a').click({ button: 'right' });
    await page.locator('#files-context-menu').screenshot({ path: path.join(artifactDir, `context-file-${theme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await page.evaluate(() => setPageRoute('all-projects'));
    await page.locator('[data-project-menu="react-project"]').click();
    await page.locator('#files-context-menu').screenshot({ path: path.join(artifactDir, `context-project-${theme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await page.evaluate(() => setPageRoute('recents'));
    await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
  }
  await page.evaluate(() => applyThemeMode('dark'));


  await captureSettingsPanel(page, artifactDir);
  await captureOrganization({ page, fixture: organizationFixture, artifactDir });
  await captureActivity({ page, fixture: activityFixture, artifactDir });
  await captureDashboard({ page, fixture: dashboardFixture, artifactDir });
  await captureSeatDialogs({ page, fixture: seatDialogFixture, artifactDir });
  await captureBilling({ page, fixture: billingFixture, artifactDir });
  await captureRegistry({ page, fixture: registryFixture, artifactDir });
  await captureContent({ page, fixture: contentFixture, artifactDir });
  await captureWorkspaceSettings({ page, fixture: workspaceSettingsFixture, artifactDir });
  await capturePeople({ page, fixture: peopleFixture, artifactDir });
  await captureUpgrade({ page, artifactDir });
  await captureProjectActions({ page, fixture: projectActionsFixture, artifactDir });
  await captureWorkspaceDialog({ page, fixture: workspaceDialogFixture, artifactDir });
  await captureAvatar(page, artifactDir);
  await captureSettingsForms(page, artifactDir);
  await captureDialogs(page, artifactDir);
  await captureActions(page, artifactDir);
  await captureProjects({ page, artifactDir, fixture: projectFixture });
  await captureProjectSettings({ page, artifactDir, fixture: projectFixture });

  if (!captureOnly) {
    await checkSettingsForms({ page, fixture: settingsFixture, record, artifactDir });
    await checkSettingsPanel({ page, fixture: settingsFixture, mutations, artifactDir, record });
    await checkAvatar({ page, fixture: settingsFixture, mutations, artifactDir, record });
    await checkOrganization({ page, context, origin, fixture: organizationFixture, artifactDir, record });
    await checkActivity({ page, context, origin, fixture: activityFixture, artifactDir, record });
    await checkDashboard({ page, context, origin, fixture: dashboardFixture, artifactDir, record });
    await checkSeatDialogs({ page, context, origin, fixture: seatDialogFixture, artifactDir, record });
    await checkBilling({ page, context, origin, fixture: billingFixture, artifactDir, record });
    await checkRegistry({ page, context, origin, fixture: registryFixture, artifactDir, record });
    await checkContent({ page, context, origin, fixture: contentFixture, artifactDir, record });
    await checkWorkspaceSettings({ page, context, origin, fixture: workspaceSettingsFixture, artifactDir, record });
    await checkPeople({ page, context, origin, fixture: peopleFixture, artifactDir, record });
    await checkUpgrade({ page, context, origin, fixture: upgradeFixture, artifactDir, record });
    await checkProjectActions({ page, fixture: projectActionsFixture, artifactDir, record });
    await checkWorkspaceDialog({ page, fixture: workspaceDialogFixture, artifactDir, record });
    await checkProjectCommands({ page, fixture: projectCommandsFixture, artifactDir, record });
    await checkWorkspaceLifecycle({ page, fixture: workspaceLifecycleFixture, artifactDir, record });
    await checkMetadata({ page, fixture: metadataFixture, artifactDir, record });
    await checkDocumentCommands({ page, fixture: documentCommandsFixture, artifactDir, record });
    await checkCreation({ page, fixture: creationFixture, artifactDir, record });
    await checkPublicLinks({ page, fixture: publicLinksFixture, artifactDir, record });
    await checkCollection({ page, fixture: collectionFixture, artifactDir, record });
    await checkProjectCollection({ page, fixture: projectCollectionFixture, artifactDir, record });
    await checkNavigation({ page, record, documentQueries });
    await checkCollectionFilters({ page, record, documentQueries, artifactDir });
    await checkPreferences({ page, fixture: preferencesFixture, record });
    await checkSelection({ page, artifactDir, record });
    await checkDialogs({ page, record });
    await page.locator('[data-filter-menu="files"]').click();
    assert.equal(await page.locator('#files-floating-menu').getAttribute('data-renderer'), 'react');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-floating-value')), 'make');
    await page.keyboard.press('Home');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-floating-value')), 'all-files');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-filter-menu="files"]').evaluate(node => node === document.activeElement), true);
    assert.equal(await page.locator('#files-floating-menu').getAttribute('data-renderer'), null);
    await page.locator('[data-filter-menu="tag-filter"]').click();
    await page.locator('[data-tag-filter-value="design"]').click();
    await page.waitForFunction(() => !filesRouteLoading);
    assert.equal(await page.locator('#filter-tag-filter-label').textContent(), 'Tag: design');
    await page.locator('[data-filter-menu="tag-filter"]').click();
    await page.locator('[data-tag-filter-value=""]').click();
    await page.waitForFunction(() => !filesRouteLoading);
    assert.equal(await page.locator('#filter-tag-filter-label').textContent(), 'All tags');
    await page.locator('.profile-button').click();
    assert.equal(await page.locator('#files-floating-menu').getAttribute('data-renderer'), 'react');
    await page.keyboard.press('Escape');
    record('React filter menus support keyboard focus return, tag selection, and account menu ownership');

    assert.equal(await page.locator('.files-toolbar').getAttribute('data-renderer'), 'react');
    await page.locator('[data-floating-panel="product-more"]').click();
    assert.equal(await page.locator('#files-floating-menu').getAttribute('data-renderer'), 'react');
    assert.equal(await page.locator('[data-floating-panel="product-more"]').getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces[0].id, your_role: 'viewer' }); syncDesignPillState(); });
    assert.equal(await page.locator('[data-new-design-file]').getAttribute('aria-disabled'), 'true');
    const beforeCreateRequests = mutations.filter(item => item.key === 'POST /v1/documents').length;
    // This existing aria-disabled control deliberately remains clickable to
    // explain the role gate; it has no native disabled attribute.
    await page.locator('[data-new-design-file]').click({ force: true });
    await page.getByRole('dialog').waitFor();
    assert.equal(mutations.filter(item => item.key === 'POST /v1/documents').length, beforeCreateRequests);
    await page.getByRole('button', { name: 'Got it', exact: true }).click();
    assert.equal(await page.locator('#files-plan-gate-layer').isVisible(), false);
    await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces[0].id, your_role: 'owner' }); syncDesignPillState(); });
    const importInput = page.locator('.toolbar-actions input[type="file"]');
    const importButton = page.locator('.toolbar-actions button[aria-label="Import"]');
    await page.locator('[data-floating-panel="product-more"]').click();
    const chooserReady = page.waitForEvent('filechooser');
    // Disabled products are skipped; the first enabled item is Import.
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-project-create-action')), 'import');
    await page.keyboard.press('Enter');
    const chooser = await chooserReady;
    const conversionRequest = page.waitForRequest('**/api/convert');
    await chooser.setFiles({ name: 'migration.fig', mimeType: 'application/octet-stream', buffer: Buffer.from('mock conversion fixture') });
    await conversionRequest;
    await page.waitForFunction(() => document.querySelector('[aria-label="Import"]').disabled);
    await page.getByRole('button', { name: 'Cancel import', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Import"]').disabled);
    assert.equal(await importButton.getAttribute('aria-busy'), null);
    releaseConversion();
    await importInput.setInputFiles({ name: 'migration.fig', mimeType: 'application/octet-stream', buffer: Buffer.from('mock conversion fixture') });
    await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent.includes('Import failed'));
    assert.equal(await importButton.isDisabled(), false);
    assert.equal(await importInput.inputValue(), '');
    record('Toolbar role gate, More menu, import cancellation and retry failure retain state and event wiring');

    assert.equal(await page.locator('.page-header-row').getAttribute('data-renderer'), 'react');
    await page.locator('[data-files-tab="shared-files"]').click();
    await page.waitForFunction(() => activeFilesTab === 'shared-files' && !filesRouteLoading);
    assert.equal(await page.locator('[data-files-tab="shared-files"]').getAttribute('aria-selected'), 'true');
    await page.locator('[data-files-tab="recently-viewed"]').click();
    await page.waitForFunction(() => activeFilesTab === 'recently-viewed' && !filesRouteLoading);
    await page.locator('[data-filter-menu="sort"]').click();
    assert.equal(await page.locator('[data-filter-menu="sort"]').getAttribute('aria-expanded'), 'true');
    await page.locator('[data-floating-value="alphabetical"]').click();
    assert.equal(await page.locator('#filter-sort-label').textContent(), 'Alphabetical');
    assert.equal(await page.locator('[data-filter-menu="sort"]').getAttribute('aria-expanded'), 'false');
    await page.locator('[data-filter-menu="sort"]').click();
    await page.locator('[data-floating-value="last-viewed"]').click();
    await page.locator('[data-view-mode="list"]').check();
    await page.evaluate(() => { syncFilterLabels(); syncTabButtons(); renderCards(); });
    assert.equal(await page.locator('input[data-view-mode="list"]').isChecked(), true);
    assert.equal(await page.locator('#files-grid').getAttribute('data-view-mode'), 'list');
    await page.locator('[data-view-mode="grid"]').check();
    record('React tabs and filters route correctly and Zustand owns the selected view mode');

    assert.equal(await page.locator('.files-sidebar').getAttribute('data-renderer'), 'react');
    await page.locator('.workspace-team-button').click();
    assert.equal(await page.locator('.workspace-team-button').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('.workspace-team-button').evaluate(node => {
      const sample = document.createElement('span'); sample.style.backgroundColor = 'var(--files-bg-strong)'; document.body.append(sample);
      const matches = getComputedStyle(node).backgroundColor === getComputedStyle(sample).backgroundColor; sample.remove(); return matches;
    }), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.workspace-team-button').getAttribute('aria-expanded'), 'false');
    await page.locator('.profile-button').click();
    assert.equal(await page.locator('#files-floating-menu').getAttribute('data-floating-kind'), 'profile');
    await page.keyboard.press('Escape');
    await page.locator('[data-floating-panel="notifications"]').click();
    assert.equal(await page.locator('[data-floating-panel="notifications"]').getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    record('React menu anchors synchronize open/close state with the existing controller');
    await checkAccountAndNotifications({ page, fixture: menuFixture, mutations, record, artifactDir });
    await checkContextMenus({ page, fixture: menuFixture, mutations, record });

    const search = page.getByRole('combobox', { name: 'Search', exact: true });
    await page.keyboard.press('Meta+/');
    assert.equal(await search.evaluate(node => node === document.activeElement), true);
    assert.equal(await page.getByRole('option').count(), 3);
    await search.press('ArrowDown');
    await search.press('Enter');
    assert.equal(await search.inputValue(), 'Type:');
    assert.equal(await page.getByRole('option').count(), 6);
    await search.press('ArrowDown');
    await search.press('Enter');
    assert.equal(await page.locator('.files-search-filter-chip').textContent(), 'Type: Design');
    assert.equal(await search.inputValue(), '');
    assert.equal(await search.getAttribute('aria-expanded'), 'false');
    await page.locator('.files-search-filter-dismiss').click();
    assert.equal(await page.locator('.files-search-active-filter').isHidden(), true);
    await search.fill('obsolete search');
    await search.fill('current search');
    await page.waitForFunction(() => activeSearchQuery === 'current search');
    assert.equal(documentQueries.some(query => query.includes('obsolete')), false);
    await search.fill('');
    await page.waitForFunction(() => activeSearchQuery === '');
    await search.press('Escape');
    assert.equal(await search.getAttribute('aria-expanded'), 'false');
    record('Zustand search supports keyboard selection, filter clearing, and debounced latest query');

    menuFixture.state.badge = 120;
    await page.evaluate(async () => {
      await window.FigmigFilesReact.refreshNotificationCount();
      window.FigmigFilesReact.acceptSettingsAccountProfile({ avatar_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }); syncProfileChrome();
    });
    assert.equal(await page.locator('.notifications-badge').textContent(), '99+');
    await page.waitForSelector('.profile-avatar[data-avatar-fallback="true"]');
    menuFixture.state.badge = 0;
    await page.evaluate(async () => { await window.FigmigFilesReact.refreshNotificationCount(); window.FigmigFilesReact.acceptSettingsAccountProfile({ avatar_url: '' }); syncProfileChrome(); });
    menuFixture.state.badge = null;
    assert.equal(await page.locator('.notifications-badge').count(), 0);
    record('React badge and tiny-avatar fallback update without replacing owned DOM externally');

    await card('react-card-a').hover();
    await page.locator('[data-card-star="react-card-a"]').click();
    await waitFor(() => document.querySelector('[data-card-star="react-card-a"]').classList.contains('is-active'));
    assert.ok(mutations.some(item => item.key === 'POST /v1/documents/react-card-a/star'));
    record('star action reaches the existing API controller');
    assert.equal(await page.locator('.starred-list a').textContent(), 'Design system');
    await page.locator('.starred-toggle').click();
    await page.evaluate(() => { renderStarredSidebarList(); syncProfileChrome(); syncWorkspaceRow(); });
    assert.equal(await page.locator('.starred-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.starred-list').isHidden(), true);
    await page.locator('.starred-toggle').click();
    record('Zustand keeps collapsed Starred state across controller updates');

    await page.evaluate(() => { window.retainedCard = document.querySelector('article[data-card-id="react-card-a"]'); });
    await card('react-card-a').click({ modifiers: ['Meta'] });
    assert.equal(await page.locator('[data-card-checkbox="react-card-a"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => retainedCard === document.querySelector('article[data-card-id="react-card-a"]')), true);
    await page.keyboard.press('Escape');
    record('selection updates retain keyed card DOM and Escape clears selection');

    await card('react-card-a').click({ button: 'right' });
    await page.locator('[data-menu-action="rename"]').click();
    const input = page.locator('[data-card-rename-input="react-card-a"]');
    await input.fill('Renamed with React');
    await page.evaluate(() => { window.retainedInput = document.activeElement; renderCards(); });
    assert.equal(await input.inputValue(), 'Renamed with React');
    assert.equal(await page.evaluate(() => document.activeElement === retainedInput), true);
    await input.press('Enter');
    await waitFor(() => document.querySelector('article[data-card-id="react-card-a"] .file-title')?.textContent === 'Renamed with React');
    assert.equal(await card('react-card-a').evaluate(node => node === document.activeElement), true);
    record('rename preserves draft/focus across rerenders, commits, and returns focus');

    await card('react-card-a').click({ button: 'right' });
    await page.locator('[data-menu-action="rename"]').click();
    await input.fill('Cancelled name');
    await input.press('Escape');
    assert.equal(await card('react-card-a').locator('.file-title').textContent(), 'Renamed with React');
    failNextRename = true;
    await card('react-card-a').click({ button: 'right' });
    await page.locator('[data-menu-action="rename"]').click();
    await input.fill('Rejected name');
    await input.press('Enter');
    await waitFor(() => document.querySelector('#files-toast')?.textContent.includes('Rename failed'));
    assert.equal(await page.evaluate(() => findCard('react-card-a').title), 'Renamed with React');
    assert.equal(await input.inputValue(), 'Rejected name');
    await input.press('Escape');
    record('rename cancel preserves the confirmed title and server failure retains the draft for retry');

    await card('react-card-a').hover();
    await page.locator('[data-card-tag-remove="review"]').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove tag', exact: true }).click();
    await waitFor(() => !document.querySelector('[data-card-tag="review"]'));
    record('tag removal still reaches its controller');

    assert.equal(await card('react-card-a').getAttribute('draggable'), 'true');
    assert.equal(await card('react-card-c').getAttribute('draggable'), 'false');
    const reorderedResponse = page.waitForResponse(response => response.url().endsWith('/v1/documents/reorder'));
    await page.evaluate(() => {
      const source = document.querySelector('article[data-card-id="react-card-a"]');
      const target = document.querySelector('article[data-card-id="react-card-b"]');
      const transfer = new DataTransfer();
      source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer, clientX: target.getBoundingClientRect().right - 2 }));
      source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: transfer }));
    });
    await waitFor(() => !document.querySelector('.file-card.dragging'));
    await reorderedResponse;
    assert.ok(mutations.some(item => item.key === 'POST /v1/documents/reorder'));
    record('drag controller keeps role eligibility and posts the reordered IDs');

    for (let index = 0; index < 3; index++) {
      await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
      await waitFor(() => document.querySelector('#files-grid .all-projects-grid-shell'));
      assert.equal(await page.locator('#files-grid').getAttribute('data-renderer'), 'react');
      assert.equal(await page.locator('#files-grid').getAttribute('data-surface'), 'projects');
      if (index === 0) {
        await page.locator('[data-all-projects-title-menu]').click();
        assert.equal(await page.locator('[data-all-projects-title-menu]').getAttribute('aria-expanded'), 'true');
        await page.keyboard.press('Escape');
        await page.locator('[data-all-projects-new-project]').click();
        await page.getByRole('dialog').waitFor();
        await page.keyboard.press('Escape');
      }
      await page.locator('[data-sidebar-route="recents"]').click();
      await waitFor(() => document.querySelector('#files-grid[data-renderer="react"] article.file-card'));
    }
    record('repeated project-to-document navigation keeps one React collection owner');

    await page.locator('[data-sidebar-route="trash"]').click();
    await waitFor(() => document.querySelector('#files-grid[data-renderer="react"] .files-empty-state'));
    assert.ok(await page.locator('.files-empty-state').textContent());
    await page.locator('[data-trash-tab="projects"]').click();
    await page.waitForFunction(() => activeTrashTab === 'projects' && !trashProjectsLoading);
    assert.equal(await page.locator('[data-trash-tab="projects"]').getAttribute('aria-selected'), 'true');
    await page.locator('[data-trash-tab="files"]').click();
    await page.waitForSelector('#files-grid[data-renderer="react"] .files-empty-state');
    await page.locator('[data-sidebar-route="recents"]').click();
    await waitFor(() => document.querySelectorAll('article.file-card').length === 3);
    record('empty Trash and return to Recents render correctly');

    await page.locator('.sidebar-upgrade-button').click();
    assert.equal(await page.locator('.sidebar-upgrade-button').getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.sidebar-upgrade-button').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.sidebar-upgrade-button').evaluate(node => node === document.activeElement), true);
    await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces[0].id, plan: 'professional' }); syncWorkspaceRow(); });
    assert.equal(await page.locator('.sidebar-upgrade-button').isHidden(), true);
    await page.locator('[data-sidebar-route="admin"]').click();
    await page.waitForSelector('.admin-sidebar-shell');
    assert.equal(await page.locator('.admin-sidebar-link').count(), 7);
    await page.locator('.admin-sidebar-link[data-admin-page="billing"]').click();
    await page.waitForFunction(() => activeAdminPage === 'billing' && window.FigmigFilesReact.getBillingView() === 'overview');
    assert.equal(await page.locator('.admin-sidebar-link[data-admin-page="billing"]').evaluate(node => node.classList.contains('is-active')), true);
    await page.locator('[data-admin-back]').click();
    await page.waitForSelector('#files-grid[data-renderer="react"] article');
    await page.evaluate(() => {
      window.FigmigFilesReact.replaceCollectionOrganizations([{ id: 'react-org', name: 'Fixture organization', your_role: 'owner' }]);
      enterOrgAdmin('react-org', 'overview');
    });
    assert.equal(await page.locator('.admin-sidebar-title').textContent(), 'Fixture organization');
    await page.locator('[data-org-admin-tab="workspaces"]').click();
    await page.waitForFunction(() => orgAdminRoute().tab === 'workspaces');
    assert.equal(await page.locator('[data-org-admin-tab="workspaces"]').evaluate(node => node.classList.contains('is-active')), true);
    await page.locator('[data-org-admin-back]').click();
    await page.waitForSelector('#files-grid[data-renderer="react"] article');
    await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces[0].id, plan: 'starter' }); syncWorkspaceRow(); });
    record('plan visibility, upgrade focus return, workspace/org admin tabs and back navigation survive migration');

    await checkProjects({ page, fixture: projectFixture, record, mutations });
    await checkProjectSettings({ page, fixture: projectFixture, record, mutations });
    await checkActions({ page, record, fixture: actionFixture, mutations, origin });
    await checkSharing({ page, fixture: sharingFixture, record, mutations, artifactDir });

    await page.evaluate(() => {
      const hostile = '<img src=x onerror=window.__injected=true>';
      window.FigmigFilesReact.replaceCollectionCards(fileCards.map((card, index) => index === 0 ? { ...card, title: hostile, tags: [hostile] } : card));
      renderCards();
    });
    assert.equal(await page.locator('.file-title img').count(), 0);
    assert.equal(await page.locator('.file-card-tag-label img').count(), 0);
    assert.equal(await page.evaluate(() => window.__injected), undefined);
    record('titles and tags remain text instead of executable markup');

    const missingBundlePage = await context.newPage();
    await missingBundlePage.route(/\/react-dist\/files-react(?:\.[a-f0-9]+)?\.js(?:\?|$)/, route => route.abort());
    await missingBundlePage.goto(`${origin}/files/`);
    await missingBundlePage.waitForSelector('#files-grid[role="alert"]');
    assert.match(await missingBundlePage.locator('#files-grid').textContent(), /could not load/);
    assert.equal(await missingBundlePage.evaluate(() => typeof renderCards), 'undefined');
    await missingBundlePage.close();
    record('missing required renderer shows an error and stops partial bootstrap');
  }
  }
  assert.deepEqual(runtimeErrors, [], 'uncaught browser errors');
  assert.deepEqual(unexpectedRequests, [], 'unconfigured or external requests');
  await writeFile(path.join(artifactDir, 'result.json'), JSON.stringify({ checks, runtimeErrors, unexpectedRequests, mutations }, null, 2));
  await Promise.all(['failure.json', 'failure.png'].map(name => rm(path.join(artifactDir, name), { force: true })));
} catch (error) {
  await page.screenshot({ path: path.join(artifactDir, 'failure.png') }).catch(() => {});
  await writeFile(path.join(artifactDir, 'failure.json'), JSON.stringify({ error: error.stack, checks, runtimeErrors, unexpectedRequests, mutations }, null, 2));
  throw error;
} finally {
  releaseDocuments();
  releaseConversion();
  settingsFixture.release();
  organizationFixture.release();
  activityFixture.release();
  dashboardFixture.release();
  seatDialogFixture.release();
  billingFixture.release();
  registryFixture.release();
  contentFixture.release();
  workspaceSettingsFixture.release();
  peopleFixture.release();
  upgradeFixture.release();
  projectActionsFixture.release();
  workspaceDialogFixture.release();
  projectCommandsFixture.release();
  workspaceLifecycleFixture.release();
  metadataFixture.release();
  documentCommandsFixture.release();
  creationFixture.release();
  publicLinksFixture.release();
  preferencesFixture.release();
  const cleanup = [];
  async function closeResource(name, close) {
    let timer;
    try {
      await Promise.race([close(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${name} did not close within 30 seconds`)), 30_000); })]);
      cleanup.push({ resource: name, status: 'closed' });
    } catch (error) { cleanup.push({ resource: name, status: 'failed', error: String(error) }); }
    finally { clearTimeout(timer); }
  }
  await closeResource('context', () => context.close());
  await closeResource('browser', () => browser.close());
  await closeResource('server', () => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  await writeFile(path.join(artifactDir, 'cleanup.json'), JSON.stringify(cleanup, null, 2));
  assert.equal(cleanup.filter(item => item.status === 'failed').length, 0, 'all fixture resources must close');
}
