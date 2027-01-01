import assert from 'node:assert/strict';

/** Uses the real bootstrap and preference endpoint; no second navigation owner. */
export async function checkViewPreferences({ page, fixture, record }) {
  const base = `${new URL(page.url()).origin}/files/`;
  const { state } = fixture;
  const requests = [];
  const onRequest = request => {
    const url = new URL(request.url());
    if (url.pathname === '/v1/documents') requests.push(url.search);
  };
  page.on('request', onRequest);
  const seed = async (local, server) => {
    await page.evaluate(() => window.FigmigFilesReact.flushFilesUiPreferences());
    state.prefs = { ...server };
    await page.evaluate(prefs => {
      // Retain unrelated device keys to continue the outer fixture's isolation proof.
      const previous = JSON.parse(localStorage.getItem('figma.ui_prefs') || '{}');
      localStorage.setItem('figma.ui_prefs', JSON.stringify({ ...previous, ...prefs }));
      localStorage.setItem('figma.ui_prefs.owner', 'react-user');
    }, local);
  };
  const load = async (hash = '') => {
    await page.evaluate(url => history.replaceState(null, '', url), base + hash);
    const documents = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/documents');
    await page.reload(); await documents;
    await page.waitForFunction(() => !filesRouteLoading && document.querySelector('#files-grid[data-renderer="react"]'));
  };
  const view = async mode => {
    await page.locator(`#files-view-${mode}`).waitFor();
    assert.equal(await page.locator(`#files-view-${mode}`).isChecked(), true);
    assert.equal(await page.locator('#files-grid').getAttribute('data-view-mode'), mode);
    assert.match(await page.locator('#files-grid').getAttribute('aria-label'), new RegExp(` ${mode}$`));
  };
  try {
    await seed({ pageRoute: 'drafts', viewMode: 'list' }, { pageRoute: 'trash', viewMode: 'grid' });
    const beforeDocuments = requests.length, beforePreferences = state.requests.length;
    await load();
    await page.waitForFunction(() => document.querySelector('.files-main')?.getAttribute('data-page-route') === 'trash');
    assert.equal(await page.locator('[data-sidebar-route="trash"]').getAttribute('aria-current'), 'page');
    assert.equal((await page.locator('.page-title').textContent()).trim(), 'Trash');
    assert.equal(new URL(page.url()).hash, '');
    await view('grid');
    assert.equal(requests.length - beforeDocuments, 1);
    assert.equal(new URLSearchParams(requests.at(-1)).get('trash'), 'true');
    await page.evaluate(() => window.FigmigFilesReact.flushFilesUiPreferences());
    assert.equal(state.requests.slice(beforePreferences).filter(request => request.method === 'PATCH').some(request => 'pageRoute' in request.body.prefs || 'viewMode' in request.body.prefs), false);
    record('Saved server page/view update sidebar, title, radio, layout and grid ARIA without a history write, echo PATCH or duplicate document read');

    await seed({ pageRoute: 'drafts', viewMode: 'list' }, { pageRoute: 'trash', viewMode: 'grid' });
    await load('#drafts');
    assert.equal(await page.locator('.files-main').getAttribute('data-page-route'), 'drafts');
    assert.equal(new URL(page.url()).hash, '#drafts'); await view('grid');
    record('An explicit Files hash wins over saved page defaults while the independent saved view still hydrates');

    await seed({ pageRoute: 'drafts', viewMode: 'list' }, { pageRoute: 'trash', viewMode: 'grid' });
    state.failNextGet = true; await load(); await view('list');
    assert.equal(await page.locator('.files-main').getAttribute('data-page-route'), 'drafts');
    const held = fixture.holdNext('GET');
    const readStarted = page.waitForRequest(request => new URL(request.url()).pathname === '/v1/me/ui-preferences' && request.method() === 'GET');
    await page.evaluate(() => { window.__viewPreferencesRetry = bootstrapFromApi(); });
    await readStarted;
    await page.locator('[data-sidebar-route="drafts"]').click();
    await page.locator('#files-view-list').click();
    held.release();
    await page.evaluate(async () => { await window.__viewPreferencesRetry; delete window.__viewPreferencesRetry; });
    await page.waitForFunction(() => !filesRouteLoading);
    assert.equal(await page.locator('.files-main').getAttribute('data-page-route'), 'drafts'); await view('list');
    await page.evaluate(() => window.FigmigFilesReact.flushFilesUiPreferences());
    await load();
    assert.equal(await page.locator('.files-main').getAttribute('data-page-route'), 'drafts'); await view('list');
    record('Explicit clicks on the current page and checked view survive delayed hydration and remain selected after a confirmed-save reload');
  } finally {
    fixture.release(); page.off('request', onRequest);
  }
}
