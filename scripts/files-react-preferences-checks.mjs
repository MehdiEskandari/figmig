import assert from 'node:assert/strict';
import { checkViewPreferences } from './files-react-view-preferences-checks.mjs';

const preferencePath = '/v1/me/ui-preferences';
const ownedKeys = new Set(['workspaceId', 'pageRoute', 'viewMode', 'sort', 'order', 'projectSort', 'projectOrder', 'draftsSort', 'draftsOrder', 'sharedWith', 'audience', 'organizations', 'sharedDate', 'orgFilterId']);

export function createPreferencesFixture() {
  const state = { prefs: {}, requests: [], failNextGet: false, activeWrites: 0, maxActiveWrites: 0 };
  const gates = new Map(), pending = new Set();
  return {
    state,
    holdNext(method) {
      let finish;
      const promise = new Promise(resolve => { finish = resolve; });
      const gate = { promise, release() { finish(); pending.delete(gate); if (gates.get(method) === gate) gates.delete(method); } };
      pending.add(gate); gates.set(method, gate);
      return gate;
    },
    release() { for (const gate of [...pending]) gate.release(); gates.clear(); },
    async response(url, method, body) {
      if (url.pathname !== preferencePath) return null;
      if (method !== 'GET' && method !== 'PATCH') return { status: 405, data: {} };
      const snapshot = structuredClone(state.prefs);
      const failed = method === 'GET' && state.failNextGet;
      if (method === 'GET') state.failNextGet = false;
      const request = { method, body: body ? structuredClone(body) : null, completed: false };
      state.requests.push(request);
      if (method === 'PATCH') {
        state.activeWrites++;
        state.maxActiveWrites = Math.max(state.maxActiveWrites, state.activeWrites);
      }
      try {
        const gate = gates.get(method);
        if (gate) { gates.delete(method); await gate.promise; }
        if (failed) return { status: 503, data: { message: 'Fixture preferences unavailable' } };
        if (method === 'GET') return { data: { prefs: snapshot } };
        const patch = body?.prefs;
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { status: 400, data: { message: 'prefs must be an object' } };
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) delete state.prefs[key]; else state.prefs[key] = value;
        }
        return { status: 204, data: undefined };
      } finally {
        request.completed = true;
        if (method === 'PATCH') state.activeWrites--;
      }
    },
  };
}

export async function checkPreferences({ page, fixture, record }) {
  const base = `${new URL(page.url()).origin}/files/#recently-viewed`;
  const { state } = fixture;
  await page.evaluate(() => window.FigmigFilesReact.flushFilesUiPreferences());
  const previousServer = structuredClone(state.prefs);
  const previousLocal = await page.evaluate(() => ({ prefs: localStorage.getItem('figma.ui_prefs'), owner: localStorage.getItem('figma.ui_prefs.owner') }));
  const settled = () => page.waitForFunction(() => !filesRouteLoading && document.querySelectorAll('article.file-card').length > 0);
  const loadRecents = async () => {
    // A fragment-only goto keeps the old store alive, and its hash handler can
    // overwrite freshly seeded storage. Reload with the fixture URL directly.
    await page.evaluate(url => history.replaceState(null, '', url), base);
    await page.reload();
    await settled();
  };
  const chooseSort = async value => {
    await page.locator('[data-filter-menu="sort"]').click();
    await page.locator(`[data-floating-kind="sort"][data-floating-value="${value}"]`).click();
  };
  const requestIs = (request, method) => new URL(request.url()).pathname === preferencePath && request.method() === method;
  try {
    state.prefs = { sort: 'Alphabetical', order: 'Ascending' };
    await page.evaluate(() => {
      localStorage.setItem('figma.ui_prefs', JSON.stringify({ sort: 'Last viewed', order: 'Descending', viewMode: 'grid', futureDeviceSetting: 'preserved' }));
      localStorage.setItem('figma.ui_prefs.owner', 'react-user');
    });
    await loadRecents();
    await page.evaluate(() => window.FigmigFilesReact.flushFilesUiPreferences());
    const hydration = await page.evaluate(() => ({ prefs: window.FigmigFilesReact.readFilesUiPreferences(), filters: { ...filterState }, owner: localStorage.getItem('figma.ui_prefs.owner'), user: activeAccount()?.user_id }));
    assert.equal(await page.locator('#filter-sort-label').textContent(), 'Alphabetical', JSON.stringify({ hydration, requests: state.requests }));
    assert.deepEqual(await page.evaluate(() => ({ sort: filterState.sort, order: filterState.order, owner: localStorage.getItem('figma.ui_prefs.owner'), user: activeAccount()?.user_id })),
      { sort: 'Alphabetical', order: 'Ascending', owner: 'react-user', user: 'react-user' });
    assert.ok(state.requests.some(request => request.method === 'PATCH' && request.body.prefs.viewMode === 'grid'));
    record('Backend-shaped server preferences hydrate visible filters and local-only defaults sync under a stable fixture account');

    const before = state.requests.length;
    const heldWrite = fixture.holdNext('PATCH');
    const writeStarted = page.waitForRequest(request => requestIs(request, 'PATCH'));
    await chooseSort('date-created'); await writeStarted;
    await chooseSort('last-viewed');
    // Let the second 500ms debounce expire while the first server write is held.
    await page.waitForTimeout(650);
    assert.equal(state.requests.slice(before).filter(request => request.method === 'PATCH').length, 1);
    assert.equal(state.activeWrites, 1);
    assert.equal(await page.locator('#filter-sort-label').textContent(), 'Last viewed');
    const secondSaved = page.waitForResponse(response => requestIs(response.request(), 'PATCH') && response.request().postDataJSON()?.prefs.sort === 'Last viewed');
    heldWrite.release(); await secondSaved;
    await page.evaluate(() => window.FigmigFilesReact.flushFilesUiPreferences());
    assert.equal(state.maxActiveWrites, 1);
    assert.deepEqual(state.requests.slice(before).filter(request => request.method === 'PATCH').map(request => request.body.prefs.sort), ['Date created', 'Last viewed']);
    assert.equal(state.prefs.sort, 'Last viewed');
    record('UI preference writes coalesce and serialize; a delayed earlier save cannot finish after the latest visible sort');

    // Bootstrap falls back to the usable local UI when GET fails. Retrying that
    // bootstrap later exposes a real UI interaction while its new GET is held.
    state.prefs = { sort: 'Alphabetical', order: 'Descending' }; state.failNextGet = true;
    await page.evaluate(() => {
      const prefs = JSON.parse(localStorage.getItem('figma.ui_prefs') || '{}');
      localStorage.setItem('figma.ui_prefs', JSON.stringify({ ...prefs, sort: 'Date created', order: 'Ascending' }));
    });
    await loadRecents();
    assert.equal(await page.locator('#filter-sort-label').textContent(), 'Date created');
    const heldRead = fixture.holdNext('GET');
    const readStarted = page.waitForRequest(request => requestIs(request, 'GET'));
    await page.evaluate(() => { window.__preferencesRetry = bootstrapFromApi(); });
    await readStarted;
    await chooseSort('last-viewed');
    heldRead.release();
    await page.evaluate(async () => { await window.__preferencesRetry; delete window.__preferencesRetry; await window.FigmigFilesReact.flushFilesUiPreferences(); });
    await settled();
    assert.deepEqual(await page.evaluate(() => ({ sort: filterState.sort, order: filterState.order })), { sort: 'Last viewed', order: 'Descending' });
    assert.equal(state.prefs.sort, 'Last viewed');
    record('Failed server hydration remains retryable and a user edit during the delayed retry wins over older server defaults');

    assert.deepEqual(await page.evaluate(() => ({ theme: localStorage.getItem('figma.theme'), extra: JSON.parse(localStorage.getItem('figma.ui_prefs')).futureDeviceSetting })), { theme: 'dark', extra: 'preserved' });
    for (const request of state.requests.filter(request => request.method === 'PATCH')) {
      assert.ok(Object.keys(request.body.prefs).every(key => ownedKeys.has(key)));
      assert.ok(Object.values(request.body.prefs).every(value => typeof value === 'string' || value === null));
    }
    await page.reload(); await settled();
    assert.equal(await page.locator('#filter-sort-label').textContent(), 'Last viewed');
    record('Confirmed preferences survive reload while theme/unrelated device settings stay intact and PATCH payloads contain only owned keys');
    await checkViewPreferences({ page, fixture, record });
  } finally {
    fixture.release();
    await page.evaluate(() => window.FigmigFilesReact.flushFilesUiPreferences()).catch(() => {});
    state.prefs = previousServer; state.failNextGet = false;
    await page.evaluate(previous => {
      for (const [key, value] of [['figma.ui_prefs', previous.prefs], ['figma.ui_prefs.owner', previous.owner]]) {
        if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
      }
    }, previousLocal).catch(() => {});
    await loadRecents();
  }
}
