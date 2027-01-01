import assert from 'node:assert/strict';

// Uses only the runner's private manifest/storage. Server records below are
// deliberately seeded transport fixtures: their UI is real, but this does not
// prove a live backend, realtime delivery, authorization or server navigation.
export async function captureBranching({ page, shot, checks }) {
  const fixtureUrl = new URL(page.url());
  assert.equal(fixtureUrl.searchParams.get('manifest'), '/fixture.json');
  assert.equal(fixtureUrl.searchParams.has('doc'), false);
  fixtureUrl.searchParams.delete('restore-local-scene'); fixtureUrl.searchParams.delete('branch-id');
  const ready = async () => { await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 }); await page.evaluate(() => document.fonts.ready); };
  const root = page.locator('#branching-modal-root');
  const command = async action => { await page.locator('#sidebar-title-menu-trigger').click(); await page.locator(`[data-sidebar-project-menu-action="${action}"]`).click(); };
  const close = async () => { await root.locator('button.branching-close').click(); await root.waitFor({ state: 'hidden' }); };
  const manager = async () => { await command('see-all-branches'); await root.waitFor({ state: 'visible' }); };
  const byName = name => root.locator('[data-branching-row-id]').filter({ has: page.locator('.branching-row-title').filter({ hasText: name }) });
  await page.goto(fixtureUrl.href); await ready();
  await command('create-branch'); await root.waitFor({ state: 'visible' });
  await shot('branch-create-empty'); await root.locator('input[name="branch-name"]').fill('Branch baseline'); await shot('branch-create-filled');
  await root.locator('[data-branching-create-form] button[type="submit"]').click(); await root.waitFor({ state: 'hidden' });
  await manager(); await shot('branch-manager-current');
  await byName('Branch baseline').locator('[data-branching-action="more"]').click(); await shot('branch-row-menu');
  await byName('Branch baseline').locator('[data-branching-action="rename"]').click(); await shot('branch-rename');
  await root.locator('[data-branching-back-to-manager]').click();
  await byName('Branch baseline').locator('[data-branching-action="review"]').click(); await shot('branch-local-review-ready');
  await close(); await command('return-to-main');
  await page.waitForFunction(() => !new URL(location.href).searchParams.has('branch-id'));

  // Save the native engine's complete branch replica, then derive fixture
  // variants from it. No private debug API or injected UI markup is involved.
  const stored = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('figma-viewer-version-history', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try {
      const store = db.transaction('files', 'readonly').objectStore('files');
      const keys = await new Promise((resolve, reject) => { const request = store.getAllKeys(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      const key = keys.find(key => String(key).endsWith(':branches:v1'));
      if (!key) throw new Error('Native branch persistence missing');
      const record = await new Promise((resolve, reject) => { const request = db.transaction('files', 'readonly').objectStore('files').get(key); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      return { key, record };
    } finally { db.close(); }
  });
  const local = stored.record.branches.find(branch => branch.name === 'Branch baseline'); assert.ok(local?.snapshot?.nodes?.length);
  const variants = ['conflict', 'empty', 'error', 'update'].map(kind => ({
    id: `capture-server-${kind}`, name: `Server ${kind}`, status: 'active', serverOwned: true,
    reviewStatus: 'draft', reviewDescription: '', mainDocumentId: `capture-main-${kind}`,
    // Missing branchDocumentId intentionally matches manifest-only context.
    // It lets the real Open action expose Update without leaving this fixture.
    createdAt: local.createdAt, updatedAt: local.updatedAt, createdBy: 'Fixture collaborator',
  }));
  const conflict = structuredClone(local); conflict.id = 'capture-local-conflict'; conflict.name = 'Local conflict';
  conflict.snapshot.nodes.find(node => node.id === 'frame-a').name = 'Changed on branch';
  const archived = { ...structuredClone(local), id: 'capture-archived', name: 'Archived baseline', status: 'archived' };
  const merged = { ...structuredClone(local), id: 'capture-merged', name: 'Merged baseline', status: 'merged' };
  const seeded = { ...stored.record, branches: [local, conflict, archived, merged, ...variants] };
  const write = record => page.evaluate(async ({ key, record }) => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('figma-viewer-version-history', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    try { await new Promise((resolve, reject) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').put(record, key); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); } finally { db.close(); }
  }, { key: stored.key, record });
  const requests = []; let releaseReview, releaseReviewers, releaseRequest;
  let reviewGate = new Promise(resolve => { releaseReview = resolve; });
  let reviewerGate = new Promise(resolve => { releaseReviewers = resolve; });
  let requestGate = new Promise(resolve => { releaseRequest = resolve; });
  let reviewerError = true;
  const routePattern = `${fixtureUrl.origin}/v1/**`;
  const handler = async route => {
    const request = route.request(), path = new URL(request.url()).pathname; requests.push({ path, method: request.method() });
    const kind = path.includes('empty') ? 'empty' : path.includes('error') ? 'error' : path.includes('update') ? 'update' : 'conflict';
    const review = status => ({ branch: { review_status: status, review_description: '' }, main_head_seq: 4, branch_head_seq: 7, changed_count: kind === 'empty' ? 0 : 2,
      changes: kind === 'empty' ? [] : [{ page_id: 'page-1', change_kind: 'modified', branch_changed: true, conflict: true }, { page_id: 'page-2', change_kind: 'added', branch_changed: true, conflict: false }], reviewers: status === 'draft' ? [] : [{ user_id: 'reviewer-one' }] });
    if (path.endsWith('/review')) { if (kind === 'conflict') await reviewGate; return route.fulfill({ json: review('draft') }); }
    if (path.endsWith('/reviews')) { await requestGate; assert.deepEqual(request.postDataJSON().reviewer_ids, ['reviewer-one']); return route.fulfill({ json: review('in_review') }); }
    if (/\/v1\/documents\/capture-main-[^/]+$/.test(path)) {
      if (kind === 'conflict') await reviewerGate;
      if (kind === 'error' && reviewerError) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({ json: { id: `capture-main-${kind}`, workspace_id: `capture-workspace-${kind}` } });
    }
    if (path.includes('/members')) return route.fulfill({ json: { members: kind === 'empty' ? [] : [{ user_id: 'reviewer-one', display_name: 'Alex Reviewer', email: 'alex@example.test', role: 'editor' }], next_cursor: null } });
    if (path.endsWith('/share')) return route.fulfill({ json: { shares: [] } });
    return route.fallback();
  };
  await page.route(routePattern, handler);
  try {
    await write(seeded); await page.goto(fixtureUrl.href); await ready(); await manager(); await shot('branch-manager-active');
    await root.locator('[data-branching-tab="archived"]').click(); await shot('branch-manager-archived');
    await root.locator('[data-branching-tab="yours"]').click(); await shot('branch-manager-yours');
    await root.locator('[data-branching-tab="active"]').click(); await close();
    await page.locator('.layer-row[data-node-id="frame-a"]').click();
    const x = page.locator('input[aria-label="X-position"]'), before = await x.inputValue();
    await x.fill(String(Number(before) + 12)); await x.press('Enter');
    await manager(); await byName('Local conflict').locator('[data-branching-action="review"]').click();
    await root.locator('.branching-review-conflicts').waitFor(); await shot('branch-local-review-conflict'); await close();
    await page.locator('.layer-row[data-node-id="frame-a"]').click(); await x.fill(before); await x.press('Enter');
    await manager(); await byName('Server conflict').locator('[data-branching-action="review"]').click();
    await root.locator('.branching-review-ready').filter({ hasText: 'Loading changes' }).waitFor(); await shot('branch-server-loading');
    releaseReview(); await root.locator('[data-branching-conflict-choice="main"]').waitFor();
    await shot('branch-server-reviewers-loading'); releaseReviewers();
    await root.locator('[data-branching-reviewer-id="reviewer-one"]').waitFor(); await shot('branch-server-conflict');
    await root.locator('[data-branching-conflict-choice="branch"]').click(); await root.locator('[data-branching-reviewer-id="reviewer-one"]').check(); await shot('branch-server-resolved');
    await root.locator('[data-branching-action="request-review"]').click(); await root.locator('[data-branching-action="request-review"]').filter({ hasText: 'Requesting' }).waitFor(); await shot('branch-server-requesting');
    releaseRequest(); await root.locator('[data-branching-action="request-review"]').waitFor({ state: 'hidden' }); await shot('branch-server-requested'); await close();
    await manager(); await byName('Server empty').locator('[data-branching-action="review"]').click();
    await root.locator('.branching-reviewer-empty').filter({ hasText: 'No other' }).waitFor(); await shot('branch-server-empty'); await close();
    await manager(); await byName('Server error').locator('[data-branching-action="review"]').click();
    await root.locator('[data-branching-action="retry-reviewers"]').waitFor(); await shot('branch-server-reviewer-error'); reviewerError = false;
    await root.locator('[data-branching-action="retry-reviewers"]').click(); await root.locator('[data-branching-reviewer-id="reviewer-one"]').waitFor(); await close();
    await manager(); await byName('Server update').locator('[data-branching-action="open"]').click(); await root.waitFor({ state: 'hidden' });
    await command('update-from-main'); await root.locator('[data-branching-action="update-from-main"]').waitFor(); await root.locator('[data-branching-conflict-choice="main"]').waitFor(); await shot('branch-server-update');
    const viewport = page.viewportSize(); await page.setViewportSize({ width: 600, height: 600 }); await shot('branch-review-narrow');
    await close(); await page.setViewportSize(viewport);
    checks.push('native Branching baselines: real local create/manage/rename/review and seeded archived, merged, overlap and server reviewer/conflict/update variants; API responses are isolated fixtures, not live backend proof');
    assert.ok(requests.some(request => request.path.endsWith('/reviews') && request.method === 'POST'));
  } finally {
    releaseReview(); releaseReviewers(); releaseRequest();
    await page.goto(fixtureUrl.href); await ready(); await write(stored.record); await page.unroute(routePattern, handler);
    await page.reload(); await ready();
  }
}
