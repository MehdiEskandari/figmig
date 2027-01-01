import path from 'node:path';
import assert from 'node:assert/strict';

export async function avatarFixture(page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 600;
    const context = canvas.getContext('2d');
    context.fillStyle = '#7541d9'; context.fillRect(0, 0, 800, 600);
    context.fillStyle = '#19adcd'; context.fillRect(0, 0, 400, 600);
    context.fillStyle = '#ffd36b'; context.beginPath(); context.arc(400, 250, 110, 0, Math.PI * 2); context.fill();
    return canvas.toDataURL('image/png');
  });
}
export async function chooseAvatar(page, data) {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('[data-settings-action="edit-avatar"]').click();
  await (await chooser).setFiles({ name: 'fixture-avatar.png', mimeType: 'image/png', buffer: Buffer.from(data.split(',')[1], 'base64') });
}
export async function captureAvatar(page, artifactDir) {
  const data = await avatarFixture(page);
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => { applyThemeMode(theme); openProfileModal(null, { tab: 'account' }); }, theme);
    await chooseAvatar(page, data); await page.locator('.files-avatar-editor-modal').waitFor();
    await page.locator('.files-avatar-editor-save').evaluate(node => node.blur());
    await page.locator('.files-avatar-editor-modal').screenshot({ path: path.join(artifactDir, `avatar-${theme}.png`), animations: 'disabled' });
    await page.locator('.files-avatar-editor-zoom input').fill('0.103');
    await page.locator('.files-avatar-editor-canvas').focus(); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('ArrowUp');
    await page.locator('.files-avatar-editor-canvas').evaluate(node => node.blur());
    await page.locator('.files-avatar-editor-modal').screenshot({ path: path.join(artifactDir, `avatar-zoom-${theme}.png`), animations: 'disabled' });
    await page.locator('.files-avatar-editor-close').click();
    await page.locator('button[data-close-profile-modal]').click();
  }
  await page.evaluate(() => applyThemeMode('dark'));
}

export async function checkAvatar({ page, fixture, record, mutations, artifactDir }) {
  const data = await avatarFixture(page); const uploads = () => mutations.filter(item => item.key === 'POST /v1/me/avatar').length;
  const before = uploads(); const edit = page.locator('[data-settings-action="edit-avatar"]');
  await page.evaluate(() => {
    openProfileModal(document.querySelector('.profile-button'), { tab: 'account' });
    window.__avatarUrls = { created: [], revoked: [] };
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = value => { const url = create(value); window.__avatarUrls.created.push(url); return url; };
    URL.revokeObjectURL = url => { window.__avatarUrls.revoked.push(url); revoke(url); };
  });
  const cancelled = page.waitForEvent('filechooser'); await edit.click(); await (await cancelled).setFiles([]);
  await page.waitForFunction(() => !document.querySelector('body > input[type="file"]'));
  const tiny = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 10; return canvas.toDataURL('image/png'); });
  await chooseAvatar(page, tiny);
  await page.waitForFunction(() => document.querySelector('.files-toast')?.textContent.includes('500×500'));
  assert.equal(await page.locator('.files-avatar-editor-modal').count(), 0); assert.equal(uploads(), before);
  assert.equal(await edit.evaluate(node => node === document.activeElement), true);
  record('React avatar picker cancellation and image validation keep Settings available without uploading');

  await chooseAvatar(page, data); const modal = page.locator('#files-avatar-root [role="dialog"]'); await modal.waitFor();
  const canvas = page.locator('.files-avatar-editor-canvas');
  await canvas.evaluate(node => { window.__avatarCanvas = node; window.__avatarInitialPixels = node.toDataURL(); });
  const bounds = await canvas.boundingBox();
  await page.mouse.move(bounds.x + 100, bounds.y + 100); await page.mouse.down(); await page.mouse.move(bounds.x + 135, bounds.y + 80); await page.mouse.up();
  assert.equal(await canvas.evaluate(node => node.toDataURL() !== window.__avatarInitialPixels), true);
  await page.locator('.files-avatar-editor-zoom input').fill('0.103'); await canvas.focus(); await page.keyboard.press('Shift+ArrowLeft');
  const editedPixels = await canvas.evaluate(node => node.toDataURL());
  await page.evaluate(() => renderProfileModalLayer());
  assert.equal(await canvas.evaluate(node => node === window.__avatarCanvas), true); assert.equal(await canvas.evaluate(node => node.toDataURL()), editedPixels);
  await page.locator('.files-avatar-editor-close').focus(); await page.keyboard.press('Tab'); assert.equal(await canvas.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Escape'); await modal.waitFor({ state: 'hidden' }); assert.equal(uploads(), before);
  assert.equal(await edit.evaluate(node => node === document.activeElement), true);
  record('React crop drag, keyboard/zoom, background refresh, focus trapping and Escape preserve local edits without uploading');

  await chooseAvatar(page, data); await modal.waitFor(); await page.locator('.files-avatar-editor-zoom input').fill('-0.1');
  await canvas.focus(); await page.keyboard.press('Shift+ArrowDown'); const retryPixels = await canvas.evaluate(node => node.toDataURL());
  fixture.state.avatar = data; fixture.state.fail = '<img src=x> Temporary avatar failure';
  await page.locator('.files-avatar-editor-save').click(); const error = page.locator('.files-avatar-editor-error'); await error.waitFor();
  assert.equal(await error.locator('img').count(), 0); assert.ok((await error.textContent()).includes('Temporary avatar failure'));
  assert.equal(await canvas.evaluate(node => node.toDataURL()), retryPixels);
  assert.equal(await page.locator('.files-avatar-editor-save').evaluate(node => node === document.activeElement), true);
  fixture.hold(); const count = uploads(); await page.locator('.files-avatar-editor-save').click();
  await page.waitForFunction(() => document.querySelector('.files-avatar-editor-modal')?.getAttribute('aria-busy') === 'true');
  await page.locator('.files-avatar-editor-save').evaluate(button => { button.click(); button.click(); });
  await page.keyboard.press('Escape'); assert.equal(await modal.isVisible(), true);
  assert.equal(await page.locator('.files-avatar-editor-zoom input').isDisabled(), true);
  fixture.release(); await modal.waitFor({ state: 'hidden' }); assert.equal(uploads(), count + 1);
  assert.equal(await page.locator('.files-settings-avatar-frame img').getAttribute('src'), data);
  assert.equal(await edit.evaluate(node => node === document.activeElement), true);
  record('Failed avatar uploads preserve the exact crop; retry locks duplicate actions and publishes the returned image once');

  await chooseAvatar(page, data); await modal.waitFor(); fixture.hold();
  const sent = page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/v1/me/avatar');
  await page.locator('.files-avatar-editor-save').click(); await sent;
  await page.waitForFunction(() => document.querySelector('.files-avatar-editor-modal')?.getAttribute('aria-busy') === 'true');
  await page.evaluate(() => {
    window.__avatarAccounts = loadAccounts(); window.__avatarProfile = { ...accountProfile }; window.__avatarContext = { workspaces: apiWorkspaces, workspaceId: apiWorkspaceId, userId: currentUserId, publicShare: publicShareFeatureEnabled };
    saveAccounts([{ user_id: 'changed-avatar-user', active: true, access_token: 'react-fixture-token', expires_at: Date.now() + 3600000 }]);
    window.FigmigFilesReact.acceptSettingsAccountProfile({ avatar_url: '' });
  });
  fixture.release(); await modal.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => accountProfile.avatar), '');
  assert.equal(await page.evaluate(() => window.FigmigFilesReact.isSettingsPanelOpen()), false);
  await page.evaluate(() => { saveAccounts(window.__avatarAccounts); window.FigmigFilesReact.restoreFilesWorkspaceContext(window.__avatarContext); const p = window.__avatarProfile; window.FigmigFilesReact.acceptSettingsAccountProfile({ id: p.user_id, display_name: p.name, email: p.email, avatar_url: p.avatar, role: p.role, language: p.language }); delete window.__avatarAccounts; });
  const urls = await page.evaluate(() => window.__avatarUrls); assert.deepEqual([...urls.revoked].sort(), [...urls.created].sort());
  record('A late avatar upload after account change cannot publish its result; every preview URL is released');

  await page.evaluate(() => openProfileModal(document.querySelector('.profile-button'), { tab: 'account' }));
  await chooseAvatar(page, data); await modal.waitFor(); await page.setViewportSize({ width: 390, height: 844 });
  await modal.screenshot({ path: path.join(artifactDir, 'avatar-mobile.png'), animations: 'disabled' });
  const mobile = await modal.boundingBox(); assert.ok(mobile.x >= 0 && mobile.x + mobile.width <= 390);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => { window.FigmigFilesReact.acceptSettingsAccountProfile({ avatar_url: '' }); syncProfileChrome(); showToast('', { durationMs: 1 }); });
  record('React avatar editor fits mobile and releases dialog isolation on close');
}
