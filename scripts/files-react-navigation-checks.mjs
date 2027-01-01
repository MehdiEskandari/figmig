import assert from 'node:assert/strict';

export async function checkNavigation({ page, record, documentQueries }) {
  const base = `${new URL(page.url()).origin}/files/`;
  const settled = () => page.waitForFunction(() => !filesRouteLoading);
  const flushPreferences = () => page.evaluate(async () => {
    // If a prior PATCH is already running, first await it, then drain the
    // latest queued page choice before proving persistence across a reload.
    await window.FigmigFilesReact.flushFilesUiPreferences();
    await window.FigmigFilesReact.flushFilesUiPreferences();
  });
  const loadWithoutHash = async () => {
    // Removing only the hash navigates the current store to Recents. These
    // assertions exercise startup preference restore in a fresh document.
    await page.evaluate(url => history.replaceState(null, '', url), base);
    await page.reload();
  };
  await page.goto(`${base}#recently-viewed`);
  await page.locator('article.file-card[data-card-id="react-card-a"]').waitFor();
  await page.locator('article.file-card[data-card-id="react-card-a"]').click({ modifiers: ['Meta'] });
  const before = documentQueries.length;
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
  await page.locator('[data-project-id="react-project"]').waitFor(); await settled();
  assert.ok(documentQueries.length > before);
  assert.equal(await page.locator('#files-bulk-action-bar').count(), 0);
  await page.locator('[data-project-id="react-project"]').click();
  await page.locator('.project-detail-file-card[data-card-id="react-card-a"]').waitFor(); await settled();
  assert.equal(new URL(page.url()).hash, '#project/react-project');
  assert.ok(documentQueries.some(query => new URLSearchParams(query).get('project') === 'react-project'));
  record('Sidebar and project actions use the Zustand route owner, clear old selection and refresh project metadata and previews');

  await page.goto(`${base}#project/react%2Dproject`);
  await page.locator('.project-detail-file-card[data-card-id="react-card-a"]').waitFor(); await settled();
  assert.equal(await page.evaluate(() => activeProjectDetailId), 'react-project');
  await page.reload(); await page.locator('.project-detail-file-card[data-card-id="react-card-a"]').waitFor();
  assert.equal(await page.evaluate(() => activeProjectFilterId), 'react-project');
  record('Encoded project deep links and reload resolve the same project identity and document collection');

  await page.goto(`${base}#drafts`); await settled();
  const prior = documentQueries.length;
  await page.evaluate(() => { location.hash = '#all-projects'; });
  await page.locator('[data-project-id="react-project"]').waitFor(); await settled();
  assert.ok(documentQueries.length > prior);
  await page.goBack(); await page.waitForFunction(() => activePageRoute === 'drafts' && !filesRouteLoading);
  await page.goForward(); await page.waitForFunction(() => activePageRoute === 'all-projects' && !filesRouteLoading);
  assert.equal(await page.locator('[data-project-id="react-project"]').count(), 1);
  record('Hash navigation and browser Back/Forward share the same refresh path, including All projects document previews');

  await page.locator('[data-sidebar-route="trash"]').click();
  await page.locator('[data-trash-tab="projects"]').click();
  await page.waitForFunction(() => activeTrashTab === 'projects' && !trashProjectsLoading);
  await flushPreferences();
  await page.reload(); await page.waitForFunction(() => activePageRoute === 'trash' && activeTrashTab === 'projects' && !trashProjectsLoading);
  await flushPreferences();
  await loadWithoutHash(); await page.waitForFunction(() => activePageRoute === 'trash' && activeTrashTab === 'files' && !filesRouteLoading);
  record('Trash project links survive reload while a URL without a hash restores only the allowed persisted page default');

  await page.goto(`${base}#project/%E0%A4%A`);
  await page.locator('[data-project-id="react-project"]').waitFor();
  assert.equal(await page.evaluate(() => activePageRoute), 'all-projects');
  await page.evaluate(() => { saveUiPref('pageRoute', 'admin'); });
  await flushPreferences();
  await loadWithoutHash(); await page.locator('article.file-card[data-card-id="react-card-a"]').waitFor();
  assert.equal(await page.evaluate(() => activePageRoute), 'recents');
  await flushPreferences();
  await page.evaluate(() => {
    if (saveUiPref('pageRoute', ['trash']) !== false) throw new Error('Malformed preference write must be rejected');
    const prefs = JSON.parse(localStorage.getItem('figma.ui_prefs') || '{}');
    localStorage.setItem('figma.ui_prefs', JSON.stringify({ ...prefs, pageRoute: ['trash'] }));
    localStorage.setItem('figma.ui_prefs.owner', accessTokenSubject(readStoredAuthRaw()?.access_token) || accountIdentityKey(activeAccount()));
  });
  await loadWithoutHash(); await page.locator('article.file-card[data-card-id="react-card-a"]').waitFor();
  assert.equal(await page.evaluate(() => activePageRoute), 'recents');
  assert.equal(await page.evaluate(() => Object.getOwnPropertyDescriptor(window, 'activePageRoute').set === undefined), true);
  record('Malformed hashes recover without a bootstrap crash; stored administrative routes cannot replace explicit navigation and classic route aliases are read-only');

  await page.goto(`${base}#recently-viewed`);
  await page.locator('article.file-card[data-card-id="react-card-a"]').waitFor(); await settled();
}
