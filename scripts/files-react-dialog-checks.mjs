import assert from 'node:assert/strict';
import path from 'node:path';

export async function captureDialogs(page, artifactDir) {
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    await page.evaluate(() => showAppAlertModal('The server could not save your changes.', { title: 'Changes were not saved', actionLabel: 'Got it' }));
    await page.locator('.files-app-alert-modal').screenshot({ path: path.join(artifactDir, `dialog-alert-${theme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await page.evaluate(() => { void showAppConfirmModal('Move Design system to trash?\nYou can restore it later.', { title: 'Move file to trash', tone: 'danger', confirmLabel: 'Move file to trash' }); });
    await page.locator('.files-app-dialog-modal').screenshot({ path: path.join(artifactDir, `dialog-confirm-${theme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await page.evaluate(() => { void showAppPromptModal('Project name', 'Product', { title: 'Rename project', confirmLabel: 'Save' }); });
    await page.locator('.files-app-dialog-modal').screenshot({ path: path.join(artifactDir, `dialog-prompt-${theme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await page.evaluate(() => showToast('Changes saved', { sticky: true }));
    await page.locator('#files-toast').screenshot({ path: path.join(artifactDir, `toast-plain-${theme}.png`), animations: 'disabled' });
    await page.evaluate(() => window.FigmigFilesReact.showToast({ message: 'Processing file', variant: 'progress', sticky: true, spinner: true, onCancel: () => {} }));
    await page.locator('#files-toast').screenshot({ path: path.join(artifactDir, `toast-import-${theme}.png`), animations: 'disabled' });
    await page.evaluate(() => showToast('', { durationMs: 1 }));
    await page.locator('#files-toast').waitFor({ state: 'hidden' });
  }
  await page.evaluate(() => applyThemeMode('dark'));
}

export async function checkDialogs({ page, record }) {
  const opener = page.locator('.profile-button');
  await opener.focus();
  await page.evaluate(() => {
    window.__confirmResult = 'pending';
    void showAppConfirmModal('Delete <img src=x onerror=alert(1)>?\nThis is fixture text.', { title: 'Confirm operation', tone: 'danger', initialFocus: 'cancel', returnFocus: document.activeElement })
      .then(value => { window.__confirmResult = value; });
  });
  assert.equal(await page.locator('#files-dialog-root [role="dialog"]').count(), 1);
  assert.equal(await page.locator('#files-dialog-root img').count(), 0);
  assert.ok((await page.locator('.files-app-dialog-body').textContent()).includes('<img src=x'));
  assert.equal(await page.locator('.files-app-dialog-button--secondary').evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('[data-app-dialog-confirm]').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.files-app-dialog-close').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator('[data-app-dialog-confirm]').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Meta+/');
  assert.equal(await page.locator('[data-app-dialog-confirm]').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__confirmResult === false);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  record('React confirmation traps focus, isolates background shortcuts, treats messages as text and returns an explicit cancellation');

  await page.evaluate(() => {
    window.__promptResult = 'pending';
    void showAppPromptModal('Name', 'Selected draft', { title: 'Edit fixture name', validate: value => value.trim() ? '' : 'Name is required' }).then(value => { window.__promptResult = value; });
  });
  const input = page.locator('#files-app-dialog-input');
  assert.deepEqual(await input.evaluate(node => [node.selectionStart, node.selectionEnd]), [0, 14]);
  await input.fill(''); await page.locator('[data-app-dialog-confirm]').click();
  assert.equal(await input.getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('[data-app-prompt-error]').textContent(), 'Name is required');
  assert.equal(await page.evaluate(() => window.__promptResult), 'pending');
  assert.equal(await input.evaluate(node => node === document.activeElement), true);
  await input.fill('A valid value');
  assert.equal(await input.getAttribute('aria-invalid'), null);
  assert.equal(await page.locator('[data-app-prompt-error]').isHidden(), true);
  await input.press('Enter');
  await page.waitForFunction(() => window.__promptResult === 'A valid value');
  record('React prompt selects its initial value, validates without closing, clears errors on input and resolves the submitted value');

  await page.evaluate(() => {
    window.__replacedResult = 'pending'; window.__replacementResult = 'pending';
    void showAppConfirmModal('Old pending confirmation').then(value => { window.__replacedResult = value; });
    void showAppPromptModal('Replacement', 'Keep me').then(value => { window.__replacementResult = value; });
  });
  await page.waitForFunction(() => window.__replacedResult === false);
  assert.equal(await input.inputValue(), 'Keep me');
  await page.locator('.files-app-dialog-body').click();
  assert.equal(await page.locator('#files-dialog-root [role="dialog"]').count(), 1);
  await page.locator('.files-app-dialog-layer').click({ position: { x: 8, y: 8 } });
  await page.waitForFunction(() => window.__replacementResult === null);
  assert.equal(await page.locator('#files-dialog-root [role="dialog"]').count(), 0);
  record('Replacing a dialog cancels its old promise; only the backdrop or an explicit dismiss closes the replacement');

  // Open the real settings shell through its normal account-menu command.
  await opener.click(); await page.locator('[data-utility-action="settings"]').click();
  await page.locator('.files-settings-modal-shell').waitFor();
  await page.evaluate(() => { window.__settingsShell = document.querySelector('.files-settings-modal-shell'); });
  await page.locator('[data-settings-action="change-name"]').click();
  await input.waitFor(); await input.fill(''); await input.press('Enter');
  assert.equal(await page.locator('[data-app-prompt-error]').textContent(), "Name can't be empty");
  assert.equal(await page.locator('#files-profile-modal-layer').isHidden(), true);
  await page.evaluate(() => renderProfileModalLayer());
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.files-settings-modal-shell') === window.__settingsShell);
  assert.equal(await page.locator('[data-settings-action="change-name"]').evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('#files-settings-root').evaluate(node => node.inert), false);
  assert.equal(await page.locator('body').evaluate(node => node.classList.contains('has-files-modal')), true);
  await page.locator('[data-settings-action="change-name"]').click();
  await page.evaluate(() => closeProfileModal());
  await page.waitForFunction(() => !window.FigmigFilesReact.isDialogOpen());
  await page.waitForFunction(() => document.querySelector('.files-settings-modal-shell') === window.__settingsShell);
  await page.keyboard.press('Escape');
  assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  record('A child name prompt preserves the real settings DOM, validation, focus and modal state across Escape and programmatic dismissal');

  await opener.focus();
  await page.evaluate(() => showAppAlertModal('Read this message', { title: 'Fixture alert', actionLabel: 'Understood' }));
  assert.equal(await page.getByRole('alertdialog', { name: 'Fixture alert' }).count(), 1);
  assert.equal(await page.locator('.files-app-alert-button').evaluate(node => node === document.activeElement), true);
  await page.locator('.files-app-alert-button').click();
  await page.waitForFunction(() => !window.FigmigFilesReact.isDialogOpen());
  assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('body').evaluate(node => node.classList.contains('has-files-modal')), false);
  record('React alert acknowledges once, restores its opener and releases the page modal state');

  await page.evaluate(() => { showToast('Transient fixture', { durationMs: 300 }); });
  assert.equal(await page.locator('#files-toast').getAttribute('data-renderer'), 'react');
  await page.locator('#files-toast').waitFor({ state: 'hidden' });
  await page.evaluate(() => { window.__toastCancelled = 0; window.FigmigFilesReact.showToast({ message: 'Processing · 25%', variant: 'progress', sticky: true, spinner: true, onCancel: () => { window.__toastCancelled++; showToast('Cancelled by fixture', { sticky: true }); } }); });
  assert.ok((await page.locator('#files-toast').textContent()).includes('25%'));
  await page.evaluate(() => { const button = document.querySelector('.files-toast-cancel'); button.click(); button.click(); });
  assert.equal(await page.evaluate(() => window.__toastCancelled), 1);
  assert.equal(await page.locator('#files-toast').textContent(), 'Cancelled by fixture');
  await page.evaluate(() => showToast('', { durationMs: 1 }));
  await page.locator('#files-toast').waitFor({ state: 'hidden' });
  record('React toast owns expiration, progress and one-time cancel callbacks without legacy DOM or timer writes');
}
