import assert from 'node:assert/strict';
import path from 'node:path';
export function createMetadataFixture() {
  const state = { enabled: false, fail: '', hold: '', pending: new Set(), rows: [
    { id: 'meta-a', workspace_id: 'external-file-workspace', name: 'Metadata file', your_role: 'editor', tags: ['design'], updated_at: '2026-09-20T00:00:00Z' },
    { id: 'meta-b', workspace_id: 'react-workspace', name: 'Independent file', your_role: 'viewer', tags: [] },
  ] }, requests = [];
  return { state, requests, release() { for (const resolve of state.pending) resolve(); state.pending.clear(); state.hold = ''; },
    async response(url, method, body) {
      if (!state.enabled) return null;
      const list = url.pathname === '/v1/documents' && method === 'GET', match = /^\/v1\/documents\/(meta-[ab])(?:\/(star|tags)(?:\/([^/]+))?)?$/.exec(url.pathname);
      if (!list && !match) return null;
      const key = list ? 'list' : match[2] === 'star' ? 'star' : match[2] === 'tags' ? method === 'POST' ? 'tag-add' : 'tag-remove' : 'rename';
      const snapshot = list ? structuredClone(state.rows) : null, fail = state.fail === key; if (fail) state.fail = '';
      requests.push({ key, id: match?.[1], body, method }); if (state.hold === key) await new Promise(resolve => state.pending.add(resolve));
      if (fail) return { status: 503, data: { message: 'Metadata fixture failure' } };
      if (list) return { data: { documents: snapshot, next_offset: null } };
      const file = state.rows.find(row => row.id === match[1]);
      if (key === 'rename') { file.name = `Canonical ${body.name}`; return { data: { ...file, tags: [] } }; }
      if (key === 'tag-add') file.tags = [...new Set([...file.tags, body.tag])];
      if (key === 'tag-remove') file.tags = file.tags.filter(tag => tag !== decodeURIComponent(match[3]));
      return { status: 204, data: null };
    },
  };
}
export async function checkMetadata({ page, fixture, artifactDir, record }) {
  fixture.state.enabled = true;
  await page.evaluate(async () => { setPageRoute('recents'); await loadDocsForActiveRoute(); });
  const card = id => page.locator(`article.file-card[data-card-id="${id}"]`), input = page.locator('[data-card-rename-input="meta-a"]');
  const calls = key => fixture.requests.filter(row => row.key === key);
  const menu = async (action, id = 'meta-a') => { await card(id).click({ button: 'right' }); await page.locator(`[data-menu-action="${action}"]`).click(); };
  await card('meta-a').waitFor(); await menu('rename'); await input.fill(' '); await input.press('Enter'); await card('meta-a').getByRole('alert').waitFor(); assert.equal(calls('rename').length, 0);
  await input.fill('  New title  '); fixture.state.fail = 'rename'; await input.press('Enter'); await card('meta-a').getByRole('alert').filter({ hasText: 'Metadata fixture failure' }).waitFor();
  assert.equal(await input.inputValue(), '  New title  '); assert.equal(await input.evaluate(node => node === document.activeElement), true); assert.equal(await page.evaluate(() => findCard('meta-a').title), 'Metadata file');
  await card('meta-a').screenshot({ path: path.join(artifactDir, 'file-rename-error.png'), animations: 'disabled' });
  fixture.state.hold = 'rename'; let requested = page.waitForRequest(req => req.method() === 'PATCH' && req.url().endsWith('/documents/meta-a')); await input.press('Enter'); await requested;
  const count = calls('rename').length; await input.press('Enter'); assert.equal(calls('rename').length, count); assert.equal(await input.getAttribute('readonly'), '');
  await page.evaluate(() => { findCard('meta-a').tags.push('concurrent-tag'); findCard('meta-b').title = 'Concurrent edit'; renderCards(); });
  await card('meta-a').screenshot({ path: path.join(artifactDir, 'file-rename-pending.png'), animations: 'disabled' });
  fixture.release(); await input.waitFor({ state: 'hidden' }); assert.equal(await page.evaluate(() => findCard('meta-a').title), 'Canonical New title'); assert.equal(await page.evaluate(() => findCard('meta-b').title), 'Concurrent edit'); assert.deepEqual(await page.evaluate(() => findCard('meta-a').tags), ['design', 'concurrent-tag']); assert.equal(await card('meta-a').evaluate(node => node === document.activeElement), true);
  record('React owns inline rename input and its Zustand draft; validation, failed retry, per-file serialization and canonical names preserve concurrent tags and other files');

  fixture.state.hold = 'star'; requested = page.waitForRequest(req => req.url().endsWith('/documents/meta-a/star')); await card('meta-a').locator('[data-card-star]').click(); await requested;
  assert.equal(await page.evaluate(() => starredDocIds.has('meta-a')), false); assert.equal(await card('meta-a').getAttribute('aria-busy'), 'true'); await page.evaluate(() => { void toggleStar('meta-a'); }); assert.equal(calls('star').length, 1);
  fixture.release(); await page.waitForFunction(() => starredDocIds.has('meta-a')); fixture.state.fail = 'star'; await card('meta-a').locator('[data-card-star]').click(); await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent === 'Could not update star'); assert.equal(await page.evaluate(() => starredDocIds.has('meta-a')), true);
  await menu('add-tag'); await page.locator('#files-app-dialog-input').fill('new_tag'); await page.locator('[data-app-dialog-confirm]').click(); await card('meta-a').locator('[data-card-tag="new_tag"]').waitFor();
  await card('meta-a').locator('[data-card-tag-remove="new_tag"]').click(); await page.keyboard.press('Escape'); assert.equal(calls('tag-remove').length, 0);
  fixture.state.fail = 'tag-remove'; await card('meta-a').locator('[data-card-tag-remove="new_tag"]').click(); await page.locator('[data-app-dialog-confirm]').click(); await page.waitForFunction(() => document.querySelector('#files-toast')?.textContent.includes('Metadata fixture failure')); assert.equal(await card('meta-a').locator('[data-card-tag="new_tag"]').count(), 1);
  await card('meta-a').locator('[data-card-tag-remove="new_tag"]').click(); await page.locator('[data-app-dialog-confirm]').click(); await card('meta-a').locator('[data-card-tag="new_tag"]').waitFor({ state: 'hidden' });
  await card('meta-b').hover(); await card('meta-b').locator('[data-card-star]').click(); await page.waitForFunction(() => starredDocIds.has('meta-b')); const writes = fixture.requests.filter(row => row.key !== 'list').length;
  await page.evaluate(async () => { renameCard('meta-b'); await promptAddTagForCard('meta-b'); }); assert.equal(await page.locator('[data-card-rename-input="meta-b"]').count(), 0); assert.equal(fixture.requests.filter(row => row.key !== 'list').length, writes);
  record('Stars publish confirmed state, tag removal confirms and retries without losing chips, and file ACLs permit viewer stars while preventing edits');

  fixture.state.hold = 'list'; requested = page.waitForRequest(req => req.method() === 'GET' && new URL(req.url()).pathname === '/v1/documents'); await page.evaluate(() => { void loadDocsForActiveRoute(); }); await requested;
  const lists = calls('list').length; await page.evaluate(async () => { await window.FigmigFilesReact.runFileMetadata('rename', 'meta-a', 'After stale read'); }); fixture.release(); await page.waitForLoadState('networkidle');
  assert.ok(calls('list').length > lists); assert.equal(await page.evaluate(() => findCard('meta-a').title), 'Canonical After stale read');
  record('A collection request captured before confirmed metadata cannot overwrite the file or cache; the current view reloads using the new revision');

  await menu('rename'); await input.fill('Revoked draft'); fixture.state.hold = 'rename'; requested = page.waitForRequest(req => req.method() === 'PATCH' && req.url().endsWith('/documents/meta-a')); await input.press('Enter'); await requested;
  await page.evaluate(() => { findCard('meta-a').yourRole = 'viewer'; renderCards(); }); await card('meta-a').getByRole('alert').filter({ hasText: 'permission' }).waitFor(); assert.equal(await input.getAttribute('readonly'), ''); fixture.release(); await page.waitForLoadState('networkidle'); assert.equal(await input.inputValue(), 'Revoked draft'); assert.equal(await page.evaluate(() => findCard('meta-a').title), 'Canonical After stale read'); await input.press('Escape');
  await page.evaluate(() => { findCard('meta-a').yourRole = 'editor'; renderCards(); }); await menu('rename'); await input.fill('Old view'); fixture.state.hold = 'rename'; requested = page.waitForRequest(req => req.method() === 'PATCH' && req.url().endsWith('/documents/meta-a')); await input.press('Enter'); await requested;
  await page.locator('[data-sidebar-route="drafts"]').click(); await input.waitFor({ state: 'hidden' }); fixture.release(); await page.waitForFunction(() => !filesRouteLoading && !!findCard('meta-a')); assert.notEqual(await page.evaluate(() => findCard('meta-a').title), 'Canonical Old view');
  assert.equal(await page.locator('[data-collection-feedback]').count(),0);
  record('Role loss aborts pending rename and retains a read-only draft; route changes retire the draft and prevent a late result from reaching the replacement view');
  await page.evaluate(async () => { for (const id of ['meta-a','meta-b']) if (starredDocIds.has(id)) await toggleStar(id, true); }); fixture.state.enabled = false; await page.evaluate(() => { setPageRoute('recents'); }); await page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length === 3);
}
