import assert from 'node:assert/strict';

const fixtureName = 'Sidebar migration fixture';

// The capture runner serves this manifest at /fixture.json in its private
// loopback context. No document ID, remote asset, font download or API is needed.
export function createSidebarFixture() {
  const frame = (id, pageId, name, x, y, color, extra = {}) => ({
    id, pageId, parentId: pageId, type: 'FRAME', kind: 'FRAME', name,
    visible: true, opacity: 1, x, y, width: 300, height: 200,
    localWidth: 300, localHeight: 200, childCount: 0,
    localTransform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y },
    absoluteTransform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y },
    fills: [{ type: 'SOLID', opacity: 1, color }], ...extra,
  });
  const nodes = [
    frame('frame-a', 'page-1', 'frame-a', 0, 0, 'rgba(40, 120, 230, 1)'),
    frame('frame-b', 'page-1', 'frame-b', 500, 400, 'rgba(240, 120, 80, 1)'),
    frame('frame-ready', 'page-ready', 'Ready frame', 80, 80, 'rgba(68, 141, 87, 1)', { devModeReady: true }),
    // The native decoded component catalog indexes standalone SYMBOL records.
    frame('component-sidebar-button', 'page-components', 'Sidebar fixture button', 80, 80, 'rgba(129, 84, 210, 1)', { type: 'SYMBOL', kind: 'SYMBOL' }),
    frame('frame-hidden', 'page-hidden', 'Hidden page frame', 40, 40, 'rgba(160, 160, 160, 1)'),
  ];
  const definitions = [
    ['page-1', 'Page 1'],
    ['page-empty', 'Empty page'],
    ['page-divider', '---'],
    ['page-long', 'A deliberately long page name that must truncate inside the Pages panel'],
    ['page-duplicate-a', 'Duplicate name'],
    ['page-duplicate-b', 'Duplicate name'],
    ['page-ready', 'Ready for development'],
    ['page-components', 'Components'],
    ['page-mobile', 'Mobile'],
    ['page-web', 'Web'],
    ['page-notes', 'Notes'],
    ['page-archive', 'Archive'],
    ['page-final', 'Last visible page'],
    ['page-hidden', 'Hidden page'],
  ];
  const pages = definitions.map(([id, name], sort_index) => {
    const topLevelIds = nodes.filter(node => node.pageId === id).map(node => node.id);
    return { id, name, sort_index, visible: id !== 'page-hidden', nodeCount: topLevelIds.length,
      bounds: { x: 0, y: 0, w: 800, h: 600 }, topLevelIds };
  });
  return {
    schemaVersion: 1, sourceFile: fixtureName, meta: { file_name: fixtureName },
    // Deliberately scramble source order after the first page: sort_index owns
    // the displayed order, including duplicate names and the hidden page.
    pages: [pages[0], ...pages.slice(1).reverse()], nodes, tree: null, imageMap: {},
    fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
  };
}

export async function captureSidebar({ page, checks, shot }) {
  const url = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Sidebar capture requires the private loopback runner');
  assert.equal(url.searchParams.get('manifest'), '/fixture.json');
  for (const key of ['doc', 'branch-id', 'version-id']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key} context`);
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.sourceFile, fixtureName, 'Serve createSidebarFixture() before running captureSidebar()');
  const expected = fixture.pages.filter(item => item.visible !== false).sort((a, b) => a.sort_index - b.sort_index);
  const tabs = page.locator('#page-tabs'), toggle = page.locator('#pages-section-toggle');
  const context = page.locator(await page.locator('[data-editor-sidebar-pages="react"]').count() ? '#sidebar-page-context-menu' : '#context-menu');
  const row = id => tabs.locator(`[data-page-id="${id}"]`);
  const mode = name => page.locator(`[data-sidebar-mode="${name}"]:visible`).first();
  const settle = async (expectedPageId = '') => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // The active row precedes the native Layers and canvas publication. Wait
    // for that page's settled viewport before comparing or capturing it.
    await page.waitForFunction(expectedPageId => {
      const viewport = document.getElementById('viewport');
      return viewport && viewport.getAttribute('aria-busy') !== 'true'
        && !viewport.classList.contains('is-page-switch-settling')
        && (!expectedPageId || document.querySelector('#page-tabs [aria-current="page"]')?.getAttribute('data-page-id') === expectedPageId);
    }, expectedPageId, { timeout: 45000 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const capture = async name => { await settle(); await shot(name); };
  const order = () => tabs.locator('[data-page-id]').evaluateAll(elements => elements.map(element => element.dataset.pageId));
  const switchPage = async id => {
    await row(id).click();
    await page.waitForFunction(id => document.querySelector(`[data-page-id="${id}"]`)?.getAttribute('aria-current') === 'page', id);
    await settle(id);
  };
  const restorePageName = async item => {
    await row(item.id).dblclick();
    const input = tabs.locator(`[data-page-rename-input="${item.id}"]`); await input.waitFor();
    await input.fill(item.name); await input.press('Enter'); await input.waitFor({ state: 'hidden' });
    await toggle.focus(); await settle();
    assert.equal(await row(item.id).locator('strong').innerText(), item.name);
  };
  const resize = async (selector, target, axis, during) => {
    const handle = page.locator(selector), current = Number(await handle.getAttribute('aria-valuenow'));
    if (Math.abs(current - target) < 0.5) return;
    const box = await handle.boundingBox(); assert.ok(box, `${selector} must be visible`);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    try {
      await page.mouse.move(x + (axis === 'x' ? target - current : 0), y + (axis === 'y' ? target - current : 0), { steps: 10 });
      await page.waitForFunction(({ selector, target }) => Number(document.querySelector(selector)?.getAttribute('aria-valuenow')) === target, { selector, target });
      if (during) await capture(during);
    } finally { await page.mouse.up(); }
  };
  await settle();
  const original = await page.evaluate(() => ({
    mode: document.querySelector('[data-sidebar-mode][aria-selected="true"]')?.dataset.sidebarMode || 'file',
    pageId: document.querySelector('#page-tabs [aria-current="page"]')?.dataset.pageId || 'page-1',
    expanded: document.querySelector('#pages-section-toggle')?.getAttribute('aria-expanded') === 'true',
    height: Number(document.querySelector('#sidebar-pages-layers-resizer')?.getAttribute('aria-valuenow')),
    width: Number(document.querySelector('#sidebar-width-resizer')?.getAttribute('aria-valuenow')),
    scrollTop: document.querySelector('#page-tabs')?.scrollTop || 0,
    storage: Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)])),
  }));
  let failure;
  const cleanupErrors = [];
  try {
    await page.keyboard.press('Escape');
    await mode('file').click();
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    await switchPage('page-1');
    await tabs.evaluate(element => { element.scrollTop = 0; });
    assert.deepEqual(await order(), expected.map(item => item.id));
    assert.equal(await row('page-hidden').count(), 0);
    assert.equal(await row('page-divider').getAttribute('aria-label'), 'Page divider');
    assert.equal(await row('page-ready').locator('[data-page-ready-target-id="frame-ready"]').count(), 1);
    assert.equal(await row('page-duplicate-a').innerText(), await row('page-duplicate-b').innerText());
    await capture('sidebar-file-expanded');
    await row('page-long').hover(); await capture('sidebar-long-page-hover');

    await toggle.click(); await tabs.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#pages-section-title').innerText(), 'Page 1');
    await capture('sidebar-pages-collapsed');
    await toggle.click(); await tabs.waitFor({ state: 'visible' });

    await row('page-1').click({ button: 'right' });
    await context.waitFor();
    assert.deepEqual(await context.locator('[data-context-action]').evaluateAll(items => items.map(item => item.dataset.contextAction)), ['copy-page-link', 'rename-page', 'duplicate-page', 'delete-page']);
    await capture('sidebar-page-context-menu');
    await context.locator('[data-context-action="rename-page"]').click();
    const rename = tabs.locator('[data-page-rename-input="page-1"]'); await rename.waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-page-rename-input') === 'page-1');
    await capture('sidebar-page-rename');
    await rename.fill('Uncommitted page name'); await capture('sidebar-page-rename-draft');
    await rename.press('Escape'); await rename.waitFor({ state: 'hidden' });
    assert.equal(await row('page-1').innerText(), 'Page 1');
    // Native cancellation can paint the original label while a removed input's
    // focusout commits its draft to the record. Force a later native render to
    // expose that baseline defect, then restore through the real rename command.
    // React command checks separately require Escape to remain a true cancel.
    await switchPage('page-empty'); await switchPage('page-1');
    if (await row('page-1').locator('strong').innerText() !== 'Page 1') {
      checks.push('native baseline defect: Escape initially restores the page label, but the removed rename input later commits its canceled draft on focusout');
    }
    await restorePageName(expected.find(item => item.id === 'page-1'));

    await tabs.evaluate(element => { element.scrollTop = 0; });
    const beforeReorder = await order();
    await row('page-1').focus();
    const source = await row('page-1').boundingBox(), target = await row('page-divider').boundingBox();
    assert.ok(source && target);
    await page.mouse.move(source.x + 40, source.y + source.height / 2); await page.mouse.down();
    try {
      await page.mouse.move(source.x + 40, target.y + target.height - 2, { steps: 8 });
      await page.waitForFunction(() => document.body.classList.contains('is-page-reordering') && !!document.querySelector('.is-page-reorder-before, .is-page-reorder-after'));
      await capture('sidebar-page-reorder-preview');
      // Escape retires the native drag before pointerup: no reorder is committed.
      await page.keyboard.press('Escape');
    } finally { await page.mouse.up(); }
    assert.deepEqual(await order(), beforeReorder);
    assert.equal(await tabs.locator('.is-page-reorder-source, .is-page-reorder-before, .is-page-reorder-after').count(), 0);

    const maxHeight = Number(await page.locator('#sidebar-pages-layers-resizer').getAttribute('aria-valuemax'));
    const expandedHeight = Math.min(maxHeight, Math.max(original.height + 96, 336));
    await resize('#sidebar-pages-layers-resizer', expandedHeight, 'y', 'sidebar-pages-split-drag');
    await capture('sidebar-pages-split-expanded');
    await resize('#sidebar-pages-layers-resizer', Math.min(maxHeight, 180), 'y');
    await row('page-final').scrollIntoViewIfNeeded(); await capture('sidebar-pages-scroll-bottom');
    assert.equal(await tabs.evaluate(element => element.scrollTop > 0), true);
    await switchPage('page-empty'); await capture('sidebar-empty-page');
    await switchPage('page-ready'); await capture('sidebar-ready-page');
    await row('page-ready').locator('[data-page-ready-target-id="frame-ready"]').click();
    await page.waitForFunction(() => document.querySelector('.layer-row[data-node-id="frame-ready"]')?.getAttribute('aria-selected') === 'true');
    await capture('sidebar-ready-target-selected');
    await switchPage('page-1');

    const widthHandle = page.locator('#sidebar-width-resizer');
    const wide = Math.min(Number(await widthHandle.getAttribute('aria-valuemax')), original.width + 100);
    await resize('#sidebar-width-resizer', wide, 'x', 'sidebar-width-drag');
    await capture('sidebar-width-expanded');
    await resize('#sidebar-width-resizer', original.width, 'x');
    await resize('#sidebar-pages-layers-resizer', original.height, 'y');

    await mode('assets').click(); await page.locator('#sidebar-panel.is-assets-browser').waitFor();
    await capture('sidebar-assets');
    const assetsSearch = page.locator('[data-assets-search]');
    await assetsSearch.fill('Sidebar fixture button');
    await page.locator('[data-assets-component-result-id="component-sidebar-button"]').waitFor();
    await capture('sidebar-assets-local-component');
    await assetsSearch.fill('no-sidebar-fixture-match');
    await page.locator('.assets-browser-empty').waitFor(); await capture('sidebar-assets-empty-search');
    await assetsSearch.fill('');
    await mode('agents').click(); await page.locator('#agents-sidebar').waitFor();
    assert.equal(await page.locator('#agents-sidebar-content').innerText().then(text => !!text.trim()), true);
    await capture('sidebar-agents');
    checks.push('native Sidebar fixture: explicit order and hidden/divider/duplicate/long/ready pages; File expanded/collapsed, context menu, canceled rename/reorder, split/scroll/width, empty and ready selection, Assets/local component/empty search, Agents');
  } catch (error) { failure = error; }
  finally {
    const cleanup = async action => { try { await action(); } catch (error) { cleanupErrors.push(error); } };
    await cleanup(async () => {
      const rename = tabs.locator('[data-page-rename-input]');
      if (await rename.count()) await rename.first().press('Escape');
      if (await context.isVisible()) await context.press('Escape');
      await page.mouse.up(); await mode('file').click();
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    });
    await cleanup(() => resize('#sidebar-width-resizer', original.width, 'x'));
    await cleanup(() => resize('#sidebar-pages-layers-resizer', original.height, 'y'));
    await cleanup(async () => {
      for (const item of expected.filter(item => item.id !== 'page-divider')) {
        if (await row(item.id).locator('strong').innerText() !== item.name) await restorePageName(item);
      }
    });
    await cleanup(() => switchPage(original.pageId));
    await cleanup(async () => {
      assert.deepEqual(await order(), expected.map(item => item.id));
      for (const item of expected.filter(item => item.id !== 'page-divider')) assert.equal(await row(item.id).locator('strong').innerText(), item.name);
      await tabs.evaluate((element, top) => { element.scrollTop = top; }, original.scrollTop);
      if (!original.expanded) await toggle.click();
      if (original.mode !== 'file') await mode(original.mode).click();
    });
    await cleanup(async () => {
      await page.evaluate(storage => {
        for (const key of Object.keys(localStorage)) if (!(key in storage)) localStorage.removeItem(key);
        for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
      }, original.storage);
    });
  }
  if (failure) { if (cleanupErrors.length) failure.cause = new AggregateError(cleanupErrors, 'Sidebar cleanup also failed'); throw failure; }
  if (cleanupErrors.length) throw new AggregateError(cleanupErrors, 'Sidebar fixture could not be restored');
  checks.push('Sidebar capture restored page names/order, active page, File/Assets/Agents mode, collapsed state, split/width, scroll and original fixture local storage');
}
