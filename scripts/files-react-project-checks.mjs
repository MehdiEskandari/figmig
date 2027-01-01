import assert from 'node:assert/strict';
import path from 'node:path';
export function createProjectFixture() {
  return {
    enabled: false, failTrash: false, failStar: false, failRestore: false, failPurge: false,
    archivedQueries: 0, failSettings: 0, failDelete: 0, holdMutation: null,
    projects: [
      { id: 'react-project', workspace_id: 'react-workspace', name: 'Product', document_count: 1, your_role: 'owner', updated_at: '2026-09-20T00:00:00Z' },
      { id: 'react-archived', workspace_id: 'react-workspace', name: 'Archived work', archived: true, document_count: 0, updated_at: '2026-09-19T00:00:00Z' },
    ],
    trash: [
      { id: 'react-trash-project-a', workspace_id: 'react-workspace', name: 'Deleted product', deleted_at: '2026-09-20T00:00:00Z' },
      { id: 'react-trash-project-b', workspace_id: 'react-workspace', name: 'Old experiments', deleted_at: '2026-09-19T00:00:00Z' },
    ],
    response(url, method, body) {
      if (!this.enabled) return null;
      if (url.pathname === '/v1/workspaces/react-workspace/projects' && method === 'GET') {
        if (url.searchParams.has('trash')) {
          if (this.failTrash) { this.failTrash = false; return { status: 503, data: {} }; }
          return { data: { projects: this.trash } };
        }
        if (url.searchParams.has('include_archived')) this.archivedQueries++;
        return { data: { projects: this.projects } };
      }
      if (url.pathname === '/v1/projects/react-project' && ['PATCH', 'DELETE'].includes(method)) {
        const respond = () => {
          const failure = method === 'PATCH' ? this.failSettings : this.failDelete;
          this.failSettings = 0; this.failDelete = 0;
          if (failure) return { status: failure, data: {} };
          const project = this.projects.find(project => project.id === 'react-project');
          if (method === 'PATCH') { Object.assign(project, body); return { data: { ...project } }; }
          this.projects = this.projects.filter(project => project.id !== 'react-project');
          this.trash.push({ ...project, deleted_at: '2026-09-24T00:00:00Z' }); return { data: {} };
        };
        if (this.holdMutation) return this.holdMutation.then(respond);
        return respond();
      }
      if (/^\/v1\/projects\/react-project\/star$/.test(url.pathname)) {
        if (this.failStar) { this.failStar = false; return { status: 503, data: {} }; }
        return { data: {} };
      }
      if (/^\/v1\/projects\/react-trash-project-[ab]\/restore$/.test(url.pathname)) {
        if (this.failRestore) { this.failRestore = false; return { status: 403, data: {} }; }
        const id = url.pathname.split('/')[3], project = this.trash.find(row => row.id === id); this.trash = this.trash.filter(project => project.id !== id);
        return { data: { ...project, deleted_at: null } };
      }
      if (/^\/v1\/projects\/react-trash-project-[ab]$/.test(url.pathname) && method === 'DELETE' && url.searchParams.get('purge') === 'true') {
        if (this.failPurge) { this.failPurge = false; return { status: 403, data: {} }; }
        const id = url.pathname.split('/')[3]; this.trash = this.trash.filter(project => project.id !== id);
        return { data: {} };
      }
      return null;
    },
  };
}

export async function captureProjects({ page, artifactDir, fixture }) {
  fixture.enabled = true;
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
  await page.waitForFunction(() => !filesRouteLoading && apiProjects.some(project => project.id === 'react-archived'));
  await page.locator('[data-archived-toggle]').click();
  await page.waitForFunction(() => archivedSectionHasBeenFetched);
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `projects-list-${theme}.png`), animations: 'disabled' });
  }
  await page.locator('[data-project-id="react-project"]').click();
  await page.waitForFunction(() => !filesRouteLoading && !!document.querySelector('.project-detail-file-card'));
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.querySelectorAll('.project-detail-file-thumb img')].map(img => img.decode().catch(() => {}))); });
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `projects-detail-${theme}.png`), animations: 'disabled' });
  }
  await page.locator('[data-sidebar-route="trash"]').click();
  await page.locator('[data-trash-tab="projects"]').click();
  await page.waitForFunction(() => !trashProjectsLoading && trashedProjects.length === 2);
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => { applyThemeMode(theme); window.FigmigFilesReact.clearProjectCommandFeedback(); projectTrashFixtureRole = ''; renderCards(); }, theme);
    await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `projects-trash-${theme}.png`), animations: 'disabled' });
    fixture.failRestore = true; await page.locator('[data-project-trash-restore="react-trash-project-a"]').click();
    await page.locator('[data-trashed-project-id="react-trash-project-a"] .project-trash-error').waitFor();
    await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `projects-trash-error-${theme}.png`), animations: 'disabled' });
    await page.evaluate(() => { window.FigmigFilesReact.clearProjectCommandFeedback(); projectTrashFixtureRole = 'viewer'; renderCards(); });
    await page.locator('#files-grid').screenshot({ path: path.join(artifactDir, `projects-trash-viewer-${theme}.png`), animations: 'disabled' });
  }
  await page.evaluate(() => { projectTrashFixtureRole = ''; window.FigmigFilesReact.clearProjectCommandFeedback(); window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), trashTab: 'files' }); applyThemeMode('dark'); });
  fixture.enabled = false;
  await page.locator('[data-sidebar-route="recents"]').click();
  await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
}

export async function checkProjects({ page, fixture, record, mutations }) {
  fixture.enabled = true;
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
  await page.waitForFunction(() => !filesRouteLoading && apiProjects.some(project => project.id === 'react-archived'));
  assert.equal(await page.locator('#files-grid').getAttribute('data-surface'), 'projects');
  const star = page.locator('[data-project-tile-star="react-project"]');
  await page.evaluate(async () => { if (starredProjectIds.has('react-project')) await toggleProjectStar('react-project'); renderCards(); window.__projectCard = document.querySelector('[data-project-tile-id="react-project"]'); });
  const beforeStars = mutations.filter(item => item.key.endsWith('/react-project/star')).length;
  fixture.failStar = true; await star.focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#files-toast').textContent === 'Could not update star');
  assert.equal(await star.getAttribute('aria-pressed'), 'false');
  assert.equal(await star.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.evaluate(() => document.querySelector('[data-project-tile-id="react-project"]') === window.__projectCard), true);
  await star.click(); await page.waitForFunction(() => starredProjectIds.has('react-project'));
  assert.equal(await star.getAttribute('aria-pressed'), 'true');
  assert.equal(mutations.filter(item => item.key.endsWith('/react-project/star')).length, beforeStars + 2);
  await star.click(); await page.waitForFunction(() => !starredProjectIds.has('react-project'));
  const openProject = page.locator('[data-project-id="react-project"]');
  await openProject.focus(); await page.keyboard.press('Shift+F10');
  await page.locator('#files-context-menu [role="menu"]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await openProject.evaluate(node => node === document.activeElement), true);
  record('React project cards preserve keyed DOM and focus during star success/rollback and own keyboard context menus');

  const archiveToggle = page.locator('[data-archived-toggle]');
  if (await archiveToggle.getAttribute('aria-expanded') === 'true') await archiveToggle.click();
  await page.evaluate(() => { window.FigmigFilesReact.resetProjectArchive(); });
  const beforeArchive = fixture.archivedQueries;
  await archiveToggle.click(); await page.waitForFunction(() => archivedSectionHasBeenFetched);
  assert.ok(fixture.archivedQueries > beforeArchive);
  await page.evaluate(() => renderCards());
  assert.equal(await archiveToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('#sidebar-archived-list').isVisible(), true);
  await archiveToggle.click(); assert.equal(await page.locator('#sidebar-archived-list').isHidden(), true);
  await page.locator('[data-open-upgrade-modal].all-projects-upgrade-card').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-open-upgrade-modal].all-projects-upgrade-card').evaluate(node => node === document.activeElement), true);
  record('Zustand owns project archive expansion across refresh and the project upgrade card restores focus');

  await openProject.click();
  await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('.project-detail-file-card').length > 0);
  await page.evaluate(() => { setFilesRouteLoading(true); renderCards(); });
  assert.equal(await page.locator('.project-detail-files-grid .files-skeleton-card').count(), 8);
  const skeleton = await page.locator('.project-detail-files-grid .files-skeleton-card').evaluateAll(nodes => nodes.slice(0, 2).map(node => node.getBoundingClientRect().x));
  assert.ok(skeleton[1] > skeleton[0]);
  await page.evaluate(() => { setFilesRouteLoading(false); renderCards(); });
  const card = page.locator('.project-detail-file-card[data-card-id="react-card-a"]');
  await card.focus(); await page.keyboard.press('Shift+F10');
  await page.locator('[data-menu-action="rename"]').click();
  const rename = page.locator('[data-card-rename-input="react-card-a"]');
  await rename.fill('Project editor draft');
  await page.evaluate(() => { window.__projectRenameInput = document.activeElement; renderCards(); });
  assert.equal(await rename.inputValue(), 'Project editor draft');
  assert.equal(await page.evaluate(() => document.activeElement === window.__projectRenameInput), true);
  await rename.press('Escape');
  assert.equal(await card.evaluate(node => node === document.activeElement), true);
  await card.press('Shift+F10'); await page.locator('[data-menu-action="rename"]').click();
  const beforeRename = mutations.filter(item => item.key === 'PATCH /v1/documents/react-card-a').length;
  const renamedResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/documents/react-card-a');
  await rename.fill('Renamed inside project'); await rename.press('Enter'); await renamedResponse;
  await page.waitForFunction(() => document.querySelector('.project-detail-file-card[data-card-id="react-card-a"] .project-detail-file-title').textContent === 'Renamed inside project');
  assert.equal(mutations.filter(item => item.key === 'PATCH /v1/documents/react-card-a').length, beforeRename + 1);
  const beforeDocumentStar = mutations.filter(item => item.key.endsWith('/react-card-a/star')).length;
  const starredResponse = page.waitForResponse('**/v1/documents/react-card-a/star');
  await card.locator('[data-card-star]').click(); await starredResponse;
  assert.equal(mutations.filter(item => item.key.endsWith('/react-card-a/star')).length, beforeDocumentStar + 1);
  await page.evaluate(() => { window.FigmigFilesReact.replaceCollectionCards(fileCards.map(card => card.id === 'react-card-a' ? { ...card, tags: ['design'] } : card)); renderCards(); });
  const beforeTag = mutations.filter(item => item.key === 'DELETE /v1/documents/react-card-a/tags/design').length;
  const taggedResponse = page.waitForResponse('**/v1/documents/react-card-a/tags/design');
  await card.locator('[data-card-tag-remove="design"]').click();
  await page.locator('[data-app-dialog-confirm]').click(); await taggedResponse;
  await page.waitForFunction(() => !findCard('react-card-a').tags.includes('design'));
  assert.equal(mutations.filter(item => item.key === 'DELETE /v1/documents/react-card-a/tags/design').length, beforeTag + 1);
  await card.click({ modifiers: ['Meta'] });
  assert.equal(await card.getAttribute('aria-pressed'), 'true');
  assert.equal(await card.evaluate(node => node.classList.contains('is-selected')), true);
  await page.keyboard.press('Escape');
  record('Project file cards reuse React rename/tags/star actions with one command per event, preserved drafts and visible modifier selection');

  // Keep API fixtures authoritative for lists and test actual retry and mutation commands.
  await page.locator('[data-sidebar-route="trash"]').click(); await page.locator('[data-trash-tab="projects"]').click();
  await page.waitForFunction(() => !trashProjectsLoading);
  fixture.failTrash = true; await page.evaluate(() => loadTrashedProjectsForActiveWorkspace());
  await page.locator('[data-project-trash-retry]').waitFor();
  await page.locator('[data-project-trash-retry]').click();
  await page.waitForFunction(() => !trashProjectsLoading && trashedProjects.length === 2);
  const restore = page.locator('[data-project-trash-restore="react-trash-project-a"]');
  await page.evaluate(() => { projectTrashFixtureRole = 'viewer'; renderCards(); });
  assert.equal(await restore.isDisabled(), true);
  assert.equal(await page.locator('[data-project-trash-purge="react-trash-project-a"]').isDisabled(), true);
  const geometry = await page.locator('.project-trash-list').evaluate(node => {
    const grid = document.querySelector('#files-grid').getBoundingClientRect();
    const row = node.querySelector('.project-trash-row');
    const copy = row.querySelector('.project-trash-copy').getBoundingClientRect();
    const actions = row.querySelector('.project-trash-actions').getBoundingClientRect();
    return { width: node.getBoundingClientRect().width, available: grid.width, textRight: copy.right, actionsLeft: actions.left };
  });
  assert.ok(Math.abs(geometry.width - Math.min(geometry.available, 920)) <= 1);
  assert.ok(geometry.textRight < geometry.actionsLeft, 'permission copy must not overlap the action buttons');
  record('Project Trash spans the collection width and keeps permission copy clear of restore/delete buttons');
  await page.evaluate(() => { projectTrashFixtureRole = ''; renderCards(); });
  const beforeRestore = mutations.filter(item => item.key === 'POST /v1/projects/react-trash-project-a/restore').length;
  fixture.failRestore = true; await restore.click();
  await page.locator('[data-trashed-project-id="react-trash-project-a"] .project-trash-error').waitFor();
  assert.equal(await restore.evaluate(node => node === document.activeElement), true);
  assert.match(await page.locator('[data-trashed-project-id="react-trash-project-a"] .project-trash-error').textContent(), /admin permission/);
  await restore.click(); await page.locator('[data-trashed-project-id="react-trash-project-a"]').waitFor({ state: 'detached' });
  assert.equal(mutations.filter(item => item.key === 'POST /v1/projects/react-trash-project-a/restore').length, beforeRestore + 2);
  record('React project Trash retries failed loads, blocks viewer mutations and retains an actionable row after restore permission failure');

  const purge = page.locator('[data-project-trash-purge="react-trash-project-b"]');
  let beforePurge = mutations.filter(item => item.key === 'DELETE /v1/projects/react-trash-project-b').length;
  await purge.click(); await page.keyboard.press('Escape');
  assert.equal(await purge.evaluate(node => node === document.activeElement), true);
  assert.equal(mutations.filter(item => item.key === 'DELETE /v1/projects/react-trash-project-b').length, beforePurge);
  fixture.failPurge = true; await purge.click(); await page.locator('[data-app-dialog-confirm]').click();
  await page.locator('[data-trashed-project-id="react-trash-project-b"] .project-trash-error').waitFor();
  assert.equal(await purge.evaluate(node => node === document.activeElement), true);
  await purge.click(); await page.locator('[data-app-dialog-confirm]').click();
  await page.locator('.project-trash-list').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.project-trash-state').textContent(), 'No trashed projects.');
  assert.equal(mutations.filter(item => item.key === 'DELETE /v1/projects/react-trash-project-b').length, beforePurge + 2);
  record('Permanent project deletion preserves confirm/cancel focus, permission errors and successful empty-state completion');

  fixture.enabled = false;
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), trashTab: 'files' }); });
  await page.locator('[data-sidebar-route="recents"]').click();
  await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
}
