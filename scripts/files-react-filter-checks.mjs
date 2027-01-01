import assert from 'node:assert/strict';
import path from 'node:path';

export async function checkCollectionFilters({ page, record, documentQueries, artifactDir }) {
  const base = `${new URL(page.url()).origin}/files/`;
  const settled = () => page.waitForFunction(() => !filesRouteLoading);
  const choose = async (kind, value, group = kind) => {
    await page.locator(`[data-filter-menu="${kind}"]`).click();
    await page.locator(`[data-floating-kind="${group}"][data-floating-value="${value}"]`).click();
    await settled();
  };
  await page.goto(`${base}#recently-viewed`);
  await page.locator('article.file-card').first().waitFor(); await settled();
  await choose('sort', 'alphabetical'); await choose('sort', 'ascending', 'order');
  const names = await page.locator('article.file-card .file-title').allTextContents();
  // The fixture may have edited a title in an earlier workflow; compare current
  // visible records rather than relying on the original seed strings.
  assert.ok(names.length > 1);
  assert.deepEqual(names, [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
  await page.locator('[data-sidebar-route="drafts"]').click(); await settled();
  await choose('sort', 'alphabetical'); await choose('sort', 'z-a', 'order');
  await page.locator('[data-sidebar-route="recents"]').click(); await settled();
  assert.equal(await page.locator('#filter-sort-label').textContent(), 'Alphabetical');
  await page.locator('[data-filter-menu="sort"]').click();
  assert.equal(await page.locator('[data-floating-kind="order"][data-floating-value="ascending"]').getAttribute('aria-checked'), 'true');
  await page.keyboard.press('Escape');
  await page.reload(); await page.locator('article.file-card').first().waitFor(); await settled();
  assert.deepEqual(await page.evaluate(() => ({ sort: filterState.sort, order: filterState.order, drafts: draftsSortState })), { sort:'Alphabetical', order:'Ascending', drafts:{sort:'Alphabetical',order:'Z-A'} });
  record('Typed filter commands preserve independent Recents and Drafts ordering, persistence and visible ordering after reload');

  await choose('files', 'figjam');
  assert.equal(await page.locator('article.file-card').count(), 0);
  assert.equal(await page.locator('.files-search-filter-chip').textContent(), 'Type: Figjam');
  assert.equal(await page.locator('#filter-files-label').textContent(), 'FigJam');
  await page.locator('.files-search-filter-dismiss').click(); await page.locator('article.file-card').first().waitFor();
  assert.equal(await page.locator('#filter-files-label').textContent(), 'All files');
  const search = page.getByRole('combobox', { name:'Search', exact:true });
  await search.fill('latest collection query'); await page.waitForFunction(() => activeSearchQuery === 'latest collection query');
  await search.fill('obsolete pending query');
  await search.fill('Type: des');
  await page.locator('[data-search-suggestion-index="0"]').click();
  await page.waitForFunction(() => activeSearchQuery === '' && activeFilesKindFilter === 'design');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => activeSearchQuery), '');
  assert.equal(documentQueries.some(query => query.includes('obsolete+pending') || query.includes('obsolete%20pending')), false);
  await page.locator('.files-search-filter-dismiss').click();
  assert.equal(await page.evaluate(() => loadUiPrefs().files), undefined);
  record('Toolbar and sidebar share one resource type; choosing a type cancels pending text search and transient filters are not persisted');

  await page.evaluate(() => window.FigmigFilesReact.replaceCollectionOrganizations([{ id:'filter-org-a',name:'Same name' },{ id:'filter-org-b',name:'Same name' }]));
  await choose('organizations', 'filter-org-b');
  assert.ok(documentQueries.some(query => new URLSearchParams(query).get('organization') === 'filter-org-b'));
  await page.locator('[data-filter-menu="organizations"]').click();
  assert.equal(await page.locator('[data-floating-value="filter-org-b"]').getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('[data-floating-value="filter-org-a"]').getAttribute('aria-selected'), 'false');
  await page.screenshot({ path:path.join(artifactDir,'filter-organization-identity.png'), animations:'disabled' });
  await page.keyboard.press('Escape'); await choose('organizations','all-organizations');
  record('Organization filter selection and cross-workspace document queries use the exact id when display names are identical');

  const tagPattern = '**/v1/workspaces/react-workspace/tags';
  let releaseOld, didStart;
  const oldStarted = new Promise(resolve => { didStart = resolve; });
  const oldReleased = new Promise(resolve => { releaseOld = resolve; });
  let requests = 0;
  await page.route(tagPattern, async route => {
    requests++;
    if (requests === 1) { didStart(); await oldReleased; await route.fulfill({ json:{tags:[{tag:'obsolete',doc_count:9}]} }).catch(() => {}); }
    else await route.fulfill({ json:{tags:[{tag:'confirmed',doc_count:2}]} });
  });
  try {
    await page.evaluate(() => window.FigmigFilesReact.invalidateCollectionTags());
    await page.locator('[data-filter-menu="tag-filter"]').click(); await oldStarted;
    await page.evaluate(() => window.FigmigFilesReact.invalidateCollectionTags());
    await page.locator('[data-tag-filter-value="confirmed"]').waitFor(); releaseOld();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('[data-tag-filter-value="obsolete"]').count(),0);
    await page.locator('[data-tag-filter-value="confirmed"]').click(); await settled();
    assert.ok(documentQueries.some(query => new URLSearchParams(query).get('tag') === 'confirmed'));
    assert.equal(await page.locator('#filter-tag-filter-label').textContent(),'Tag: confirmed');
    await page.locator('[data-filter-menu="tag-filter"]').click(); await page.locator('[data-tag-filter-value=""]').click(); await settled();
    record('Invalidating an open tag catalog replaces its request; a late prior response cannot change visible options or the selected document query');
  } finally { releaseOld(); await page.unroute(tagPattern); }

  assert.equal(await page.evaluate(() => ['filterState','projectSortState','draftsSortState','activeTagFilter','activeOrgFilterId','activeFilesKindFilter','activeSearchQuery','workspaceTagsState','apiOrganizations'].every(name => Object.getOwnPropertyDescriptor(window,name)?.set === undefined)),true);
  assert.equal(await page.evaluate(() => Object.isFrozen(filterState) && Object.isFrozen(projectSortState) && Object.isFrozen(workspaceTagsState)),true);
  record('Classic compatibility filter and catalog reads expose no mutable state owner');

  // Leave the shared integration fixture ready for later workflows.
  await page.evaluate(() => { window.FigmigFilesReact.replaceCollectionOrganizations([]); window.FigmigFilesReact.invalidateCollectionTags(); });
  await choose('sort','last-viewed'); await choose('sort','descending','order');
  await page.locator('[data-sidebar-route="drafts"]').click(); await settled();
  await choose('sort','last-modified');
  await page.locator('[data-sidebar-route="recents"]').click(); await settled();
}
