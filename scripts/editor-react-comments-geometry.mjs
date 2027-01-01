import assert from 'node:assert/strict';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const fixtureName = 'Comments migration fixture';
const sessionKey = 'figmig:editor-comments-fixture:v1';

async function assertPrivateFixture(page) {
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');
  assert.equal(url.searchParams.get('audit'), '1');
  assert.ok(['/fixture.json', '/comments-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['branch-id', 'version-id', 'share']) assert.equal(url.searchParams.has(key), false);
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), sessionKey), 'editor-comments-v1');
  if (url.searchParams.has('doc')) {
    assert.equal(url.searchParams.get('doc'), '00000000-0000-4000-8000-000000000e71');
    assert.equal(await page.evaluate(() => !!window.__editorCommentsFixture), true);
  }
}

async function localScene(page) {
  return page.evaluate(name => [localStorage, sessionStorage]
    .flatMap(storage => Object.keys(storage)
      .filter(key => key.startsWith('figma-viewer:local-scene:'))
      .map(key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } }))
    .filter(value => value?.fileName === name)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, fixtureName);
}

async function dragPin(page, id, dx, dy) {
  const pin = page.locator(`.server-comment-pin[data-comment-id="${id}"]`);
  const bounds = await pin.boundingBox();
  assert.ok(bounds, 'The actual server comment pin must be visible');
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try { await page.mouse.move(x + dx, y + dy, { steps: 8 }); }
  finally { await page.mouse.up(); }
}

/** Additional actual-pointer coverage over the private fixture. Native paths
 * establish a baseline; strict React-only assertions cover newly fenced work. */
export async function checkCommentsGeometry({ page, visit, openPanel, select, newComposer, settle, capture, checks, expectReact }) {
  await visit();
  await assertPrivateFixture(page);
  await openPanel();
  const composer = page.locator('[data-comment-compose-input="true"]');
  const annotation = page.locator('.annotation-pin-shell[data-comment-id="local-annotation"]');
  await annotation.locator('.annotation-pin').click();
  await annotation.getByRole('button', { name: 'Edit', exact: true }).click();
  assert.equal(await composer.inputValue(), 'Fixture annotation');
  await composer.fill('Edited fixture annotation');
  await composer.press(`${modifier}+Enter`);
  await composer.waitFor({ state: 'hidden' });
  await page.waitForFunction(name => [localStorage, sessionStorage].some(storage => Object.keys(storage).some(key => {
    if (!key.startsWith('figma-viewer:local-scene:')) return false;
    try { const value = JSON.parse(storage.getItem(key)); return value?.fileName === name && value.comments?.some(comment => comment.id === 'local-annotation' && comment.text === 'Edited fixture annotation'); } catch { return false; }
  })), fixtureName);
  const savedAnnotation = (await localScene(page)).comments.find(comment => comment.id === 'local-annotation');
  assert.equal(savedAnnotation.kind, 'annotation');
  assert.equal(savedAnnotation.targetId, 'frame-a');
  await capture('comments-annotation-edited');
  await annotation.locator('.annotation-pin').click();
  await annotation.getByRole('button', { name: 'Edit', exact: true }).click();
  await composer.fill('Abandoned annotation edit');
  await composer.press('Escape');
  await composer.press('Escape');
  await composer.waitFor({ state: 'hidden' });
  assert.deepEqual((await localScene(page)).comments.find(comment => comment.id === 'local-annotation'), savedAnnotation);
  assert.equal(await page.locator('[data-vc-select-thread="local-annotation"]').count(), 0);
  checks.push('Actual annotation pin edits preserve its native target and persisted record; abandoned edits do not alter it or enter the Comments sidebar');

  await visit();
  await openPanel();
  const viewport = await page.locator('#viewport').boundingBox();
  assert.ok(viewport);
  const x = viewport.x + viewport.width * .58, y = viewport.y + viewport.height * .68;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try { await page.mouse.move(x + 70, y + 44, { steps: 10 }); }
  finally { await page.mouse.up(); }
  await composer.waitFor();
  const region = page.locator('[data-comment-region-draft="true"]');
  await region.waitFor();
  const regionBounds = await region.boundingBox();
  assert.ok(regionBounds && Math.abs(regionBounds.width - 70) < 2 && Math.abs(regionBounds.height - 44) < 2,
    `Region must match the actual 70x44 pointer gesture: ${JSON.stringify(regionBounds)}`);
  await capture('comments-region-composer');
  await composer.fill('Region comment from actual gesture');
  await composer.press(`${modifier}+Enter`);
  await composer.waitFor({ state: 'hidden' });
  await page.waitForFunction(name => [localStorage, sessionStorage].some(storage => Object.keys(storage).some(key => {
    if (!key.startsWith('figma-viewer:local-scene:')) return false;
    try { const value = JSON.parse(storage.getItem(key)); return value?.fileName === name && value.comments?.some(comment => comment.text === 'Region comment from actual gesture'); } catch { return false; }
  })), fixtureName);
  const savedRegion = (await localScene(page)).comments.find(comment => comment.text === 'Region comment from actual gesture');
  assert.ok(savedRegion.regionWidth > 0 && savedRegion.regionHeight > 0);
  const outline = page.locator(`[data-comment-region-id="${savedRegion.id}"]`);
  await outline.waitFor();
  const committedBounds = await outline.boundingBox();
  assert.ok(committedBounds && Math.abs(committedBounds.width - regionBounds.width) < 2 && Math.abs(committedBounds.height - regionBounds.height) < 2);
  await page.reload();
  await settle();
  assert.deepEqual((await localScene(page)).comments.find(comment => comment.id === savedRegion.id), savedRegion);
  await page.locator(`[data-comment-region-id="${savedRegion.id}"]`).waitFor();
  await capture('comments-region-reloaded');
  checks.push('Actual native pointer region becomes the same-sized committed comment outline; its complete anchor and region record survives reload');

  await visit('account');
  await assertPrivateFixture(page);
  await openPanel();
  const before = await page.evaluate(() => structuredClone(window.__editorCommentsFixture.comments.find(value => value.id === 'account-root')));
  await dragPin(page, 'account-root', 44, 20);
  await page.waitForFunction(() => window.__editorCommentsFixture.calls.some(call => call.path === '/v1/comments/account-root' && call.method === 'PATCH' && 'position_x' in call.body));
  await settle();
  const after = await page.evaluate(() => structuredClone(window.__editorCommentsFixture.comments.find(value => value.id === 'account-root')));
  assert.ok(after.position_x !== before.position_x || after.position_y !== before.position_y);
  assert.equal(after.body, before.body);
  assert.equal(after.id, before.id);
  assert.equal(after.page_id, before.page_id);
  await capture('comments-pin-relocated');
  checks.push('Dragging the real account pin sends captured position and anchor metadata through the actual native service while preserving comment identity and content');

  if (expectReact) {
    const key = 'PATCH /v1/comments/account-root';
    await page.evaluate(key => window.__editorCommentsFixture.holds.push(key), key);
    await dragPin(page, 'account-root', 30, 16);
    await page.waitForFunction(key => window.__editorCommentsFixture.held.some(item => item.key === key), key);
    await page.locator('[data-page-id="comments-other-page"]').click();
    await settle();
    await newComposer();
    await composer.fill('Replacement draft after pin movement');
    await page.evaluate(key => window.__editorCommentsFixture.release(key), key);
    await settle();
    assert.equal(await composer.inputValue(), 'Replacement draft after pin movement');
    assert.equal(await page.locator('[data-comment-thread-dialog="account-root"]').count(), 0);
    await capture('comments-pin-retired-completion');
    checks.push('Held account pin movement completion after page replacement cannot reopen the old thread or overwrite the new composer');
  }
}

export async function checkCommentsPlayerPortals({page, panel, settle, capture, checks}) {
  assert.equal(await page.locator('.app').evaluate(element => element.classList.contains('prototype-playback-active')), true);
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), sessionKey), 'editor-comments-v1');
  const href = page.url();
  const selection = () => page.evaluate(() => document.querySelector('#scene-stage')?.style.transform || '');
  const before = await selection();
  await panel.locator('[data-vc-row-more="account-root"]').click();
  const menu = page.locator('#viewer-comment-row-menu');
  await menu.waitFor();
  await menu.press('End');
  const items = menu.locator('[role="menuitem"]:not([aria-disabled="true"])');
  assert.equal(await items.last().evaluate(element => element === document.activeElement), true);
  await page.keyboard.press('Home');
  assert.equal(await items.first().evaluate(element => element === document.activeElement), true);
  await page.keyboard.press('ArrowRight');
  assert.equal(page.url(), href);
  assert.equal(await selection(), before, 'Player must not navigate/zoom for a key owned by the portaled Comments menu');
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  assert.equal(await panel.isVisible(), true);
  await panel.locator('[data-vc-toggle-resolve="account-root"]').click();
  const undo = page.locator('#viewer-comment-resolution-toast [data-vc-resolve-undo]');
  await undo.waitFor();
  await undo.focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !window.__editorCommentsFixture.comments.find(value => value.id === 'account-root')?.resolved_at);
  await settle();
  assert.equal(page.url(), href);
  assert.equal(await panel.isVisible(), true);
  assert.equal(await page.locator('.app').evaluate(element => element.classList.contains('prototype-playback-active')), true);
  await capture('comments-player-portal-keyboard');
  checks.push('Player leaves arrow/Home/End/Escape keys to the portaled Comments row menu and Space activates the portaled Undo button without closing playback');
}

export async function assertCommentsPopupVisible(page, selector, label) {
  const result = await page.locator(selector).evaluate(element => {
    const rect = element.getBoundingClientRect(), viewport = document.getElementById('viewport').getBoundingClientRect();
    return {left:rect.left, top:rect.top, right:rect.right, bottom:rect.bottom,
      viewport:{left:viewport.left,top:viewport.top,right:viewport.right,bottom:viewport.bottom},
      className:element.className, side:element.dataset.commentReactionPickerSide, transform:getComputedStyle(element).transform};
  });
  assert.ok(result.left >= result.viewport.left - 1 && result.top >= result.viewport.top - 1
    && result.right <= result.viewport.right + 1 && result.bottom <= result.viewport.bottom + 1,
    `${label} must remain within the canvas viewport: ${JSON.stringify(result)}`);
}

/** The two routes use the same visible Settings action. Read the canonical
 * Inspector route as well as DOM visibility so hiding only a shell cannot pass. */
export async function checkCommentsHide({ page, panel, openPanel, settle, capture, checks, mode }) {
  assert.ok(['local', 'account'].includes(mode));
  await assertPrivateFixture(page);
  const route = () => page.evaluate(() => ({
    tab: window.FigmigEditorUI.readInspectorUi().tab,
    commentsVisible: window.FigmaViewerCommentsVisibility.isVisible(),
  }));
  assert.equal((await route()).tab, 'comments');
  assert.equal((await route()).commentsVisible, true);
  await panel.locator('[data-vc-menu-trigger="settings"]').click();
  await panel.locator('[data-vc-hide-comments]').click();
  await panel.waitFor({ state: 'hidden' });
  await settle();
  assert.deepEqual(await route(), { tab: 'design', commentsVisible: false }, `${mode} Hide closes the canonical Comments route`);
  await capture(`comments-${mode}-hide-closed`);
  await openPanel();
  assert.equal((await route()).tab, 'comments');
  assert.equal(await panel.isVisible(), true);
  await panel.locator('[data-vc-menu-trigger="settings"]').click();
  assert.equal(await panel.locator('[data-vc-hide-comments]').getAttribute('aria-checked'), 'true');
  await panel.locator('[data-vc-hide-comments]').click();
  await settle();
  assert.deepEqual(await route(), { tab: 'comments', commentsVisible: true }, 'Restoring pin visibility keeps the reopened panel available');
  await capture(`comments-${mode}-hide-reopened`);
  checks.push(`${mode === 'account' ? 'Account' : 'Local'} actual Hide menu closes the canonical Comments route; the toolbar reopens it and the same menu restores pin visibility`);
}

/** Native CSS owns the one-line composer size, including after React text and
 * attachment publications. Measurement uses the real textarea and camera carrier. */
export async function assertCommentsComposerHeight({ page, settle, label }) {
  await assertPrivateFixture(page);
  await settle();
  const measured = await page.locator('[data-comment-compose-input="true"]').evaluate(input => {
    const style = getComputedStyle(input), rect = input.getBoundingClientRect();
    return { text: input.value, cssHeight: parseFloat(style.height), screenHeight: rect.height,
      inlineHeight: input.style.height, boxSizing: style.boxSizing,
      hasText: input.closest('.comment-compose-bubble')?.classList.contains('has-text') };
  });
  assert.ok(measured.text.trim() && measured.hasText, `${label} must be an actual nonempty composer`);
  assert.equal(measured.cssHeight, 56, `${label} retains the native56px textarea: ${JSON.stringify(measured)}`);
  assert.ok(Math.abs(measured.screenHeight - 56) < .1, `${label} stays56px after native inverse camera scaling: ${JSON.stringify(measured)}`);
}

async function readCommentsCamera(page, id) {
  return page.evaluate(id => {
    const runtime = window.FigmaViewerRuntime, snapshot = runtime.getStateSnapshot();
    const canvas = runtime.getCanvasClientRect();
    const record = window.__editorCommentsFixture?.comments.find(value => value.id === id);
    const point = record ? runtime.clientPointFromWorld(record.position_x, record.position_y) : null;
    return { pageId: snapshot.pageId, viewport: snapshot.viewport, rulers: snapshot.showRulers,
      canvas, point: point ? { x: point.clientX ?? point.x, y: point.clientY ?? point.y } : null };
  }, id);
}

/** Select first from the real pin while it is off-center, then from its sidebar
 * row. This distinguishes origin policy without changing engine/camera state. */
export async function checkCommentsSelectionCamera({ page, select, closeThread, settle, capture, checks, mode, id }) {
  assert.ok(['local', 'account'].includes(mode));
  await assertPrivateFixture(page);
  const before = await readCommentsCamera(page, id);
  assert.equal(before.pageId, 'page-1');
  assert.equal(before.rulers, false, 'The private camera fixture uses an unobstructed stage');
  assert.ok(before.canvas?.width > 0 && before.canvas?.height > 0);
  if (mode === 'account') {
    assert.ok(before.point, 'The account target must come from the private canonical fixture');
    assert.ok(Math.hypot(before.point.x - (before.canvas.left + before.canvas.width / 2),
      before.point.y - (before.canvas.top + before.canvas.height / 2)) > 20,
    'The real account pin starts away from the center, making preserved-camera and centered-camera assertions distinct');
  }
  await page.locator(`.comment-pin[data-comment-id="${id}"]`).click();
  await page.locator(`[data-comment-thread-dialog="${id}"]`).waitFor();
  await settle();
  const pin = await readCommentsCamera(page, id);
  assert.equal(pin.pageId, before.pageId);
  assert.deepEqual(pin.viewport, before.viewport, `${mode} pin selection preserves the native camera`);
  await capture(`comments-${mode}-pin-camera`);
  await closeThread(id);
  const thread = await select(id);
  const sidebar = await readCommentsCamera(page, id);
  assert.equal(sidebar.pageId, before.pageId, 'This is a same-page sidebar selection');
  assert.equal(sidebar.viewport.scale, before.viewport.scale, 'Comment navigation retains the user zoom');
  if (mode === 'account') {
    assert.ok(sidebar.point);
    const center = { x: sidebar.canvas.left + sidebar.canvas.width / 2, y: sidebar.canvas.top + sidebar.canvas.height / 2 };
    assert.ok(Math.abs(sidebar.point.x - center.x) < .1 && Math.abs(sidebar.point.y - center.y) < .1,
      `Account sidebar selection centers its native world anchor: ${JSON.stringify({ sidebar, center })}`);
    assert.notDeepEqual(sidebar.viewport, before.viewport, 'An initially off-center account target must actually move the camera');
  } else {
    assert.deepEqual(sidebar.viewport, before.viewport, 'Local sidebar selection keeps the native local camera behavior');
  }
  await capture(`comments-${mode}-sidebar-camera`);
  checks.push(mode === 'account'
    ? 'Actual account pin selection preserves camera; same-page sidebar selection centers its native world anchor at unchanged zoom'
    : 'Actual local pin and same-page sidebar selection preserve the native camera');
  return thread;
}
