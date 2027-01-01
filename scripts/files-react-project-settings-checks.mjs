import assert from 'node:assert/strict';
import path from 'node:path';

export async function captureProjectSettings({ page, artifactDir, fixture }) {
  fixture.enabled = true;
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
  await page.waitForFunction(() => !filesRouteLoading && apiProjects.some(project => project.id === 'react-project'));
  await page.locator('[data-project-id="react-project"]').click();
  await page.waitForFunction(() => !filesRouteLoading && activePageRoute === 'project');
  // Use a stored description so comparison doesn't bake the old placeholder-as-value bug into the new editor.
  await page.evaluate(() => { apiProjects.find(project => project.id === 'react-project').description = 'Product design and shared libraries'; });
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    await page.locator('[data-project-settings]').click();
    for (const subpage of ['overview', 'name', 'description', 'trash']) {
      if (subpage === 'trash') await page.locator('[data-project-settings-trash]').click();
      else if (subpage !== 'overview') await page.locator(`[data-project-settings-subpage="${subpage}"]`).click();
      await page.locator('.project-settings-modal').screenshot({ path: path.join(artifactDir, `project-settings-${subpage}-${theme}.png`), animations: 'disabled' });
      if (subpage !== 'overview') await page.locator('.project-settings-back').click();
    }
    await page.locator('[data-close-project-settings]').click();
  }
  fixture.enabled = false;
  await page.evaluate(() => applyThemeMode('dark'));
  await page.locator('[data-sidebar-route="recents"]').click();
  await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
}

export async function checkProjectSettings({ page, fixture, record, mutations }) {
  const originalProjects = fixture.projects.map(project => ({ ...project }));
  fixture.enabled = true;
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
  await page.waitForFunction(() => !filesRouteLoading && apiProjects.some(project => project.id === 'react-project'));
  await page.locator('[data-project-id="react-project"]').click();
  await page.waitForFunction(() => !filesRouteLoading && activePageRoute === 'project');
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(w => w.id === apiWorkspaceId).id, your_role: 'owner' }); apiProjects.find(p => p.id === 'react-project').description = null; });
  const opener = page.locator('[data-project-settings]');
  const close = page.locator('[data-close-project-settings]');
  const namePage = page.locator('[data-project-settings-subpage="name"]');
  const descriptionPage = page.locator('[data-project-settings-subpage="description"]');
  const save = page.locator('[data-project-settings-save]');
  const name = page.locator('[data-project-settings-input="name"]');
  const description = page.locator('[data-project-settings-input="description"]');
  const error = page.locator('#project-settings-error');
  const patchCount = () => mutations.filter(item => item.key === 'PATCH /v1/projects/react-project').length;
  await opener.click();
  assert.equal(await page.locator('.project-settings-layer').getAttribute('data-renderer'), 'react');
  assert.equal(await close.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator('[data-project-settings-trash]').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Tab'); assert.equal(await close.evaluate(node => node === document.activeElement), true);
  await descriptionPage.click(); assert.equal(await description.inputValue(), '');
  await description.fill('Unsaved description');
  await page.evaluate(() => { window.__settingsInput = document.activeElement; renderCards(); syncPageChrome(); });
  assert.equal(await description.inputValue(), 'Unsaved description');
  assert.equal(await page.evaluate(() => document.activeElement === window.__settingsInput), true);
  await page.keyboard.press('Escape');
  assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  record('React project settings isolate keyboard focus, preserve drafts across collection refresh and keep description hints out of stored text');

  await opener.click(); await namePage.click();
  let before = patchCount(); await name.fill('   '); await name.press('Enter');
  await error.waitFor(); assert.match(await error.textContent(), /empty/); assert.equal(patchCount(), before);
  fixture.failSettings = 403; await name.fill('Product renamed'); await name.press('Enter');
  await page.waitForFunction(() => document.querySelector('#project-settings-error')?.textContent.includes('permission'));
  assert.equal(await name.inputValue(), 'Product renamed');
  assert.equal(await page.evaluate(() => currentProjectName()), 'Product');
  assert.equal(await name.evaluate(node => node === document.activeElement), true);
  let release; fixture.holdMutation = new Promise(resolve => { release = resolve; });
  await name.press('Enter'); await page.waitForFunction(() => document.querySelector('.project-settings-modal').getAttribute('aria-busy') === 'true');
  assert.equal(await save.isDisabled(), true); assert.equal(await name.getAttribute('readonly'), '');
  await name.press('Enter'); assert.equal(patchCount(), before + 2);
  release(); fixture.holdMutation = null;
  await namePage.waitFor();
  assert.equal(await page.evaluate(() => currentProjectName()), 'Product renamed');
  assert.match(await page.locator('.files-toolbar').textContent(), /Product renamed/);
  await descriptionPage.click(); await description.fill(' Shared design context '); await save.click(); await descriptionPage.waitFor();
  assert.equal(await descriptionPage.locator('.project-settings-option-description').textContent(), 'Shared design context');
  await descriptionPage.click(); await description.fill(' '); await save.click(); await descriptionPage.waitFor();
  assert.equal(mutations.filter(item => item.key === 'PATCH /v1/projects/react-project').at(-1).body.description, null);
  await descriptionPage.click(); assert.equal(await description.inputValue(), ''); await close.click();
  record('Project settings validate blank names, retain failed drafts, prevent duplicate requests and publish canonical name/description only after success');

  for (const role of ['viewer', 'editor']) {
    await page.evaluate(role => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(w => w.id === apiWorkspaceId).id, your_role: role }); }, role);
    await opener.click();
    assert.equal(await namePage.isDisabled(), role === 'viewer');
    assert.equal(await descriptionPage.isDisabled(), role === 'viewer');
    assert.equal(await page.locator('[data-project-settings-trash]').isDisabled(), true);
    await close.click();
  }
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(w => w.id === apiWorkspaceId).id, your_role: 'owner' }); });
  record('Project settings reflect backend workspace roles: viewers cannot edit and editors cannot trash projects');

  await opener.click(); await namePage.click(); await name.fill('Pending role change');
  fixture.failSettings = 503; fixture.holdMutation = new Promise(resolve => { release = resolve; });
  const roleRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/projects/react-project' && request.method() === 'PATCH');
  await name.press('Enter'); await roleRequest;
  const sharedLockCount = patchCount();
  await page.evaluate(async () => { await archiveProjectById('react-project', true); });
  assert.equal(patchCount(), sharedLockCount);
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(w => w.id === apiWorkspaceId).id, your_role: 'viewer' }); syncWorkspaceRow(); });
  await page.waitForFunction(() => document.querySelector('#project-settings-error')?.textContent.includes('permissions changed'));
  assert.equal(await save.isDisabled(), true); assert.equal(await name.inputValue(), 'Pending role change');
  release(); fixture.holdMutation = null; await page.waitForLoadState('networkidle');
  assert.equal(await name.inputValue(), 'Pending role change'); assert.equal(await page.evaluate(() => currentProjectName()), 'Product renamed');
  await page.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces.find(w => w.id === apiWorkspaceId).id, your_role: 'owner' }); syncWorkspaceRow(); });
  await close.click();
  record('Project settings and context actions share one write lock, and live permission loss aborts the pending write while preserving the draft');

  // An old dialog's pending failure cannot reset a new dialog's draft or focus.
  await opener.click(); await namePage.click(); await name.fill('Late rename');
  fixture.failSettings = 503; fixture.holdMutation = new Promise(resolve => { release = resolve; });
  const lateRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/projects/react-project' && request.method() === 'PATCH');
  await name.press('Enter'); await page.waitForFunction(() => document.querySelector('.project-settings-modal').getAttribute('aria-busy') === 'true');
  await lateRequest; await close.click(); await opener.click(); await descriptionPage.click(); await description.fill('New draft');
  release(); fixture.holdMutation = null; await page.waitForLoadState('networkidle');
  assert.equal(await description.inputValue(), 'New draft'); assert.equal(await error.count(), 0);
  assert.equal(await description.evaluate(node => node === document.activeElement), true);
  await close.click();
  record('Closing and reopening project settings fences delayed failures from the new dialog session');

  // A scope change closes the dialog and fences a response even if the server completes the abandoned write.
  await opener.click(); await namePage.click(); await name.fill('Original workspace saved');
  fixture.holdMutation = new Promise(resolve => { release = resolve; });
  const scopedRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/projects/react-project' && request.method() === 'PATCH');
  await name.press('Enter'); await page.waitForFunction(() => document.querySelector('.project-settings-modal').getAttribute('aria-busy') === 'true');
  await scopedRequest;
  await page.evaluate(() => { window.__settingsProjects = apiProjects; window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'different-workspace' }); syncWorkspaceRow(); window.FigmigFilesReact.replaceProjectCollection([{ id: 'react-project', workspace_id: apiWorkspaceId, name: 'Other workspace record' }]); renderCards(); });
  await page.locator('.project-settings-modal').waitFor({ state: 'detached' });
  release(); fixture.holdMutation = null; await page.waitForLoadState('networkidle');
  assert.equal(await page.evaluate(() => apiProjects[0].name), 'Other workspace record');
  await page.evaluate(() => { window.FigmigFilesReact.restoreFilesWorkspaceContext({ workspaceId: 'react-workspace' }); syncWorkspaceRow(); window.FigmigFilesReact.replaceProjectCollection(window.__settingsProjects); renderCards(); });
  record('Delayed project settings success cannot merge into another workspace after navigation');

  await opener.click(); await page.locator('[data-project-settings-trash]').click();
  const trash = page.locator('[data-project-settings-confirm-trash]');
  const beforeDelete = mutations.filter(item => item.key === 'DELETE /v1/projects/react-project').length;
  await page.keyboard.press('Escape'); assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  assert.equal(mutations.filter(item => item.key === 'DELETE /v1/projects/react-project').length, beforeDelete);
  await opener.click(); await page.locator('[data-project-settings-trash]').click();
  fixture.failDelete = 403; await trash.click(); await error.waitFor();
  assert.match(await error.textContent(), /admin permission/);
  assert.equal(await page.evaluate(() => activePageRoute), 'project'); assert.equal(await trash.isEnabled(), true);
  assert.equal(await trash.evaluate(node => node === document.activeElement), true);
  await trash.click(); await page.locator('.project-settings-modal').waitFor({ state: 'detached' });
  await page.waitForFunction(() => activePageRoute === 'all-projects' && !filesRouteLoading);
  assert.equal(await page.locator('[data-project-id="react-project"]').count(), 0);
  assert.equal(mutations.filter(item => item.key === 'DELETE /v1/projects/react-project').length, beforeDelete + 2);
  assert.equal(await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').evaluate(node => node === document.activeElement), true);
  record('Project deletion requires explicit confirmation, preserves the route on failure and moves to the refreshed list only after success');
  fixture.projects = originalProjects; fixture.enabled = false;
  await page.evaluate(projects => { window.FigmigFilesReact.replaceProjectCollection(projects); }, originalProjects);
  await page.locator('[data-sidebar-route="recents"]').click();
  await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
}
