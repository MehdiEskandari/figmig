import assert from 'node:assert/strict';
import path from 'node:path';

export async function captureActions(page, artifactDir) {
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => applyThemeMode(theme), theme);
    for (const reason of ['quota', 'role']) {
      await page.evaluate(reason => openPlanGate({ reason, workspaceName: 'Migration workspace' }), reason);
      await page.locator('.files-plan-gate-shell').screenshot({ path: path.join(artifactDir, `gate-${reason}-${theme}.png`), animations: 'disabled' });
      await page.evaluate(() => closePlanGate());
    }
    await page.evaluate(() => { window.FigmigFilesReact.replaceFileSelection(['react-card-a', 'react-card-b']); });
    await page.locator('#files-bulk-action-bar').screenshot({ path: path.join(artifactDir, `bulk-bar-${theme}.png`), animations: 'disabled' });
    await page.locator('[data-bulk-action="move"]').click();
    await page.locator('[data-bulk-move-dropdown]').screenshot({ path: path.join(artifactDir, `bulk-move-${theme}.png`), animations: 'disabled' });
    await page.locator('[data-bulk-action="move"]').click();
    await page.locator('[data-bulk-action="trash"]').click();
    await page.locator('.files-bulk-confirm-modal').screenshot({ path: path.join(artifactDir, `bulk-confirm-${theme}.png`), animations: 'disabled' });
    await page.locator('.files-bulk-confirm-close').click();
    await page.evaluate(() => clearCardSelection());
  }
  await page.evaluate(() => applyThemeMode('dark'));
}

export function createActionFixture() {
  return {
    nextBulkStatus: 200, nextCreateStatus: 200,
    response(url, method, body) {
      if (method !== 'POST') return null;
      if (/^\/v1\/documents\/bulk-(move|trash|restore|purge)$/.test(url.pathname)) {
        const status = this.nextBulkStatus; this.nextBulkStatus = 200;
        return { status, data: status === 200 ? url.pathname.endsWith('bulk-move') ? { moved_count: 2 } : { [url.pathname.endsWith('bulk-trash') ? 'trashed_count' : url.pathname.endsWith('bulk-restore') ? 'restored_count' : 'purged_count']: 2, skipped_count: 0 } : { message: 'Fixture bulk operation failed' } };
      }
      if (url.pathname === '/v1/documents') {
        const status = this.nextCreateStatus; this.nextCreateStatus = 200;
        return { status, data: status === 200 ? { id: 'fixture-created-draft', name: body.name, workspace_id: body.workspace_id, project_id: null } : { message: 'Fixture create failed' } };
      }
      return null;
    },
  };
}

export async function checkActions({ page, record, fixture, mutations, origin }) {
  const count = action => mutations.filter(item => item.key === `POST /v1/documents/${action}`).length;
  const select = async (ids = ['react-card-a', 'react-card-b']) => {
    await page.evaluate(ids => { window.FigmigFilesReact.replaceFileSelection(ids); }, ids);
  };
  const reset = async (route = 'recents') => {
    await page.evaluate(route => {
      clearCardSelection(); window.FigmigFilesReact.restoreFilesNavigation({ ...window.FigmigFilesReact.getFilesNavigation(), route: route }); window.FigmigFilesReact.replaceCollectionCards(window.__actionCards.map(card => ({ ...card, isTrashed: route === 'trash', ...(route === 'trash' && card.id === 'react-card-b' ? { yourRole: 'owner' } : {}) })));
      window.FigmigFilesReact.setFileSelectionModifier(false); syncPageChrome(); syncTabButtons(); renderCards();
    }, route);
  };
  await page.waitForFunction(() => fileCards.length === 3 && document.querySelectorAll('article.file-card').length === 3);
  await page.evaluate(() => { window.__actionCards = fileCards.map(card => ({ ...card })); });
  await select();
  const move = page.locator('[data-bulk-action="move"]');
  assert.equal(await page.locator('#files-bulk-action-bar').getAttribute('data-renderer'), 'react');
  await move.focus(); await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('[data-bulk-move-target="__drafts__"]').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('[data-bulk-move-target="react-project"]').evaluate(node => node === document.activeElement), true);
  await page.evaluate(() => { window.__bulkFocused = document.activeElement; renderBulkActionBar(); });
  assert.equal(await page.evaluate(() => window.__bulkFocused === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await move.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('[data-bulk-move-dropdown]').count(), 0);
  assert.equal(await page.locator('[data-bulk-count]').textContent(), '2 selected');
  await move.click(); await page.locator('.page-title').click();
  assert.equal(await page.locator('[data-bulk-move-dropdown]').count(), 0);
  await page.locator('.sidebar-link[data-sidebar-route="all-projects"]').click();
  await page.locator('.all-projects-grid-shell').waitFor();
  assert.equal(await page.locator('#files-bulk-action-bar').count(), 0);
  await page.locator('[data-sidebar-route="recents"]').click();
  await page.waitForFunction(() => fileCards.length === 3 && document.querySelectorAll('article.file-card').length === 3);
  await select();
  record('React bulk actions preserve keyed focus during refresh, dismiss their menu without losing selection and retire on route changes');

  let before = count('bulk-move');
  const movedResponse = page.waitForResponse(response => response.url().includes('/bulk-move'));
  await move.focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#files-toast').textContent.includes('to drafts'));
  await movedResponse;
  assert.equal(count('bulk-move'), before + 1);
  assert.deepEqual(mutations.filter(item => item.key.endsWith('/bulk-move')).at(-1).body, { document_ids: ['react-card-a', 'react-card-b'], project_id: null });
  assert.equal(await page.locator('#files-bulk-action-bar').count(), 0);
  assert.equal(await page.evaluate(() => findCard('react-card-a').projectId), null);
  await reset(); await select(); fixture.nextBulkStatus = 503;
  await move.click(); await page.locator('[data-bulk-move-target="__drafts__"]').click();
  await page.waitForFunction(() => document.querySelector('#files-toast').textContent === 'Fixture bulk operation failed');
  assert.equal(await page.evaluate(() => findCard('react-card-a').projectId), 'react-project');
  record('Bulk move sends the selected IDs once and keeps confirmed card state when the server rejects it');

  await reset(); await select(); const trash = page.locator('[data-bulk-action="trash"]');
  before = count('bulk-trash'); await trash.click();
  assert.equal(await page.locator('.files-bulk-confirm-layer').getAttribute('data-renderer'), 'react');
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  await page.keyboard.press('Meta+a');
  assert.equal(await page.locator('[data-bulk-count]').textContent(), '2 selected');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.files-bulk-confirm-close').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await trash.evaluate(node => node === document.activeElement), true);
  assert.equal(count('bulk-trash'), before);
  await trash.click(); await page.locator('.files-bulk-confirm-layer').click({ position: { x: 8, y: 8 } });
  assert.equal(count('bulk-trash'), before);
  assert.equal(await page.locator('body').evaluate(node => node.classList.contains('has-files-modal')), false);
  await trash.click();
  // Background data may change selection while a confirmation is open. Its
  // captured IDs still describe exactly the user's original confirmation.
  await page.evaluate(() => { window.FigmigFilesReact.replaceFileSelection(['react-card-c']); });
  await page.evaluate(() => { const button = document.querySelector('[data-bulk-trash-confirm]'); button.click(); button.click(); });
  await page.waitForFunction(() => document.querySelectorAll('article.file-card').length === 1);
  assert.equal(count('bulk-trash'), before + 1);
  assert.deepEqual(mutations.filter(item => item.key.endsWith('/bulk-trash')).at(-1).body.document_ids, ['react-card-a', 'react-card-b']);
  await reset(); await select(); fixture.nextBulkStatus = 503; await trash.click(); await page.locator('[data-bulk-trash-confirm]').click();
  await page.waitForFunction(() => document.querySelector('#files-toast').textContent === 'Fixture bulk operation failed');
  assert.equal(await page.locator('article.file-card').count(), 3);
  record('Bulk trash requires confirmation, traps keyboard focus, snapshots IDs, dispatches once and keeps confirmed cards after failure');

  await reset('trash'); await select();
  assert.equal(await page.locator('[data-bulk-action="move"]').count(), 0);
  assert.equal(await page.locator('[data-bulk-action="purge"]').count(), 0);
  fixture.nextBulkStatus = 503; await page.locator('[data-bulk-action="restore"]').click();
  await page.waitForFunction(() => document.querySelector('#files-toast').textContent === 'Fixture bulk operation failed');
  assert.equal(await page.locator('article.file-card').count(), 3);
  await select(); await page.locator('[data-bulk-action="restore"]').click();
  await page.waitForFunction(() => document.querySelectorAll('article.file-card').length === 1);
  await reset('trash'); await select();
  await page.keyboard.down('Meta');
  assert.equal(await page.locator('[data-bulk-action="purge"]').count(), 1);
  await page.keyboard.up('Meta');
  assert.equal(await page.locator('[data-bulk-action="purge"]').count(), 0);
  await page.keyboard.down('Meta'); await page.locator('[data-bulk-action="purge"]').click(); await page.keyboard.up('Meta');
  before = count('bulk-purge'); await page.keyboard.press('Escape'); assert.equal(count('bulk-purge'), before);
  assert.equal(await page.locator('[data-bulk-action="restore"]').evaluate(node => node === document.activeElement), true);
  await page.keyboard.down('Meta'); await page.locator('[data-bulk-action="purge"]').click(); await page.keyboard.up('Meta');
  fixture.nextBulkStatus = 403; await page.locator('[data-app-dialog-confirm]').click();
  await page.waitForFunction(() => document.querySelector('#files-toast').textContent === 'Only file owners can permanently delete');
  assert.equal(await page.locator('article.file-card').count(), 3);
  await page.keyboard.down('Meta'); await page.locator('[data-bulk-action="purge"]').click(); await page.keyboard.up('Meta');
  await page.locator('[data-app-dialog-confirm]').click();
  await page.waitForFunction(() => document.querySelectorAll('article.file-card').length === 1);
  assert.equal(count('bulk-purge'), before + 2);
  await reset();
  record('Trash bulk controls retain confirmed records after failed restore and require explicit confirmation for modifier-revealed permanent deletion');

  const opener = page.locator('[data-new-design-file]');
  await opener.focus();
  await page.evaluate(() => openPlanGate({ reason: 'role', workspaceName: '<img src=x>' }));
  assert.equal(await page.locator('#files-plan-gate-layer').getAttribute('data-renderer'), 'react');
  assert.equal(await page.locator('#files-plan-gate-layer img').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Got it', exact: true }).evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.files-plan-gate-close').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  fixture.nextCreateStatus = 402; await opener.click();
  await page.getByRole('dialog', { name: "You're out of files" }).waitFor();
  await page.locator('[data-plan-gate-upgrade]').click();
  await page.locator('#files-upgrade-modal-layer').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#files-plan-gate-layer').isHidden(), true);
  assert.equal(await page.locator('#files-upgrade-modal-layer').evaluate(node => node.inert), false);
  await page.keyboard.press('Escape');
  assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  fixture.nextCreateStatus = 403; await opener.click();
  await page.getByRole('dialog', { name: "You can't create files here" }).waitFor();
  await page.keyboard.press('Escape');
  record('Plan role/quota gates preserve safe copy, focus containment and server-triggered upgrade handoff');

  await page.evaluate(() => openPlanGate({ reason: 'quota' }));
  await page.evaluate(() => showAppAlertModal('An async result arrived', { title: 'Nested alert' }));
  assert.equal(await page.locator('#files-plan-gate-root').evaluate(node => node.inert), true);
  assert.equal(await page.locator('#files-dialog-root').evaluate(node => node.inert), false);
  assert.equal(await page.locator('.files-app-alert-button').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#files-plan-gate-root').evaluate(node => node.inert), false);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  await page.evaluate(() => { openPlanGate({ reason: 'quota' }); showAppAlertModal('Parent retired', { title: 'Async alert' }); closePlanGate(); });
  assert.equal(await page.locator('#files-dialog-root').evaluate(node => node.inert), false);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  record('Stacked React dialogs isolate only the top modal and preserve isolation when a parent closes out of order');

  // The successful draft navigates in an isolated page so the main fixture can
  // continue without replacing or bypassing the actual navigation command.
  const draftPage = await page.context().newPage();
  await draftPage.route('**/design/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Fixture design destination</title>' }));
  await draftPage.goto(`${origin}/files/`); await draftPage.locator('article.file-card').first().waitFor();
  await draftPage.evaluate(() => { window.FigmigFilesReact.updateFilesWorkspace({ id: apiWorkspaces[0].id, your_role: 'viewer' }); syncDesignPillState(); });
  await draftPage.locator('[data-new-design-file]').click({ force: true });
  const beforeCreate = mutations.filter(item => item.key === 'POST /v1/documents').length;
  await draftPage.locator('[data-plan-gate-draft]').click();
  await draftPage.waitForURL('**/design/?doc=fixture-created-draft');
  assert.equal(mutations.filter(item => item.key === 'POST /v1/documents').length, beforeCreate + 1);
  assert.deepEqual(mutations.filter(item => item.key === 'POST /v1/documents').at(-1).body, { workspace_id: 'react-workspace', name: 'Untitled', draft: true });
  await draftPage.close();
  record('Create a draft now executes the draft API command even for a viewer workspace and reaches the editor route');
}
