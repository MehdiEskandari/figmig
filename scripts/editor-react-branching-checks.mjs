import assert from 'node:assert/strict';

// Real local engine commands on the runner's private two-frame manifest. Server
// transport/UI variants are separately exercised by captureBranching; neither
// helper claims live backend or realtime coverage.
export async function checkBranchingShell({ page, shot, checks }) {
  const url = new URL(page.url()); assert.equal(url.searchParams.get('manifest'), '/fixture.json'); assert.equal(url.searchParams.has('doc'), false);
  const root = page.locator('#branching-modal-root'), input = root.locator('input[name="branch-name"]');
  const trigger = page.locator('#sidebar-title-menu-trigger');
  const item = name => page.locator(`[data-sidebar-project-menu-action="${name}"]`);
  const command = async name => { await trigger.click(); await item(name).click(); };
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  const waitFocus = selector => page.waitForFunction(selector => document.activeElement?.matches(selector), selector);
  const frame = id => page.locator(`.layer-row[data-node-id="${id}"]`);
  const field = label => page.locator(`input[aria-label="${label}-position"]`);
  const row = name => root.locator('[data-branching-row-id]').filter({ has: page.locator('.branching-row-title').filter({ hasText: name }) });
  const name = 'React lifecycle branch';
  const openManager = async () => { await command('see-all-branches'); await root.waitFor({ state: 'visible' }); };
  const close = async () => { await root.locator('.branching-close').click(); await root.waitFor({ state: 'hidden' }); };
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const edit = async (id, axis, value) => { await frame(id).click(); await field(axis).fill(String(value)); await field(axis).press('Enter'); await settle(); };
  assert.equal(await page.locator('[data-editor-branching="react"]').count(), 1);
  await page.keyboard.press('Escape'); await frame('frame-a').click(); const originalX = await field('X').inputValue();
  await frame('frame-b').click(); const originalY = await field('Y').inputValue(); await frame('frame-a').click();
  await command('create-branch'); await waitFocus('input[name="branch-name"]');
  const submit = root.locator('button[type="submit"]'); assert.equal(await submit.isDisabled(), true);
  await input.fill('   '); assert.equal(await submit.isDisabled(), true); await input.fill(name);
  assert.equal(await trigger.evaluate(element => !!element.closest('[inert]')), true);
  await root.locator('.branching-close').focus(); await page.keyboard.press('Shift+Tab'); assert.equal(await focused(submit), true);
  await page.keyboard.press('Tab'); assert.equal(await focused(root.locator('.branching-close')), true);
  await input.focus(); await page.keyboard.press('Meta+Alt+s'); assert.equal(await page.locator('#version-history-modal-root').isHidden(), true); assert.equal(await input.inputValue(), name);
  const originalGeometry = await field('X').inputValue(); await page.keyboard.press('ArrowLeft'); assert.equal(await field('X').inputValue(), originalGeometry);
  await shot('branch-create-react'); await submit.click(); await root.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !!new URL(location.href).searchParams.get('branch-id'));
  const branchId = new URL(page.url()).searchParams.get('branch-id'); assert.ok(branchId);
  assert.match(await page.locator('#sidebar-file-name').innerText(), /React lifecycle branch/);
  checks.push('React Branching owns the create form, validation, inert background and keyboard trap; creating a real local branch updates document scope and URL');

  await edit('frame-a', 'X', Number(originalX) + 18);
  await command('return-to-main'); await page.waitForFunction(() => !new URL(location.href).searchParams.has('branch-id'));
  await frame('frame-a').click(); assert.equal(await field('X').inputValue(), originalX);
  await edit('frame-b', 'Y', Number(originalY) + 12);
  await openManager(); const branchRow = row(name); await branchRow.waitFor({ state: 'visible' });
  await root.locator('[data-branching-tab="active"]').focus(); await page.keyboard.press('ArrowLeft');
  assert.equal(await root.locator('[data-branching-tab="yours"]').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Home'); assert.equal(await root.locator('[data-branching-tab="active"]').getAttribute('aria-selected'), 'true');
  await branchRow.locator('[data-branching-action="more"]').click(); await waitFocus('[data-branching-action="copy-link"]');
  await page.keyboard.press('End'); assert.equal(await focused(branchRow.locator('[data-branching-action="archive"]')), true);
  await page.keyboard.press('Home'); await page.keyboard.press('Tab'); assert.equal(await branchRow.locator('.branching-row-menu').count(), 0);
  assert.equal(await focused(branchRow.locator('[data-branching-action="more"]')), true);
  await branchRow.locator('[data-branching-action="more"]').click();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.origin });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('quick-tool-hint')?.textContent.includes('Branch link copied'));
  assert.equal(new URL(await page.evaluate(() => navigator.clipboard.readText())).searchParams.get('branch-id'), branchId);
  assert.equal(await focused(branchRow.locator('[data-branching-action="more"]')), true);
  await branchRow.locator('[data-branching-action="more"]').click();
  for (const key of ['ArrowLeft', 'ArrowRight', 'Delete', 'r']) { await page.keyboard.press(key); assert.equal(await frame('frame-a').count(), 1); assert.equal(await frame('frame-b').count(), 1); }
  await page.keyboard.press('Escape'); assert.equal(await focused(branchRow.locator('[data-branching-action="more"]')), true);
  await branchRow.locator('[data-branching-action="review"]').click();
  await root.locator('.branching-review-ready').filter({ hasText: 'Ready to merge' }).waitFor(); await shot('branch-review-local-react');
  await page.keyboard.press('Escape'); assert.equal(await root.locator('#branching-modal-title').innerText(), 'Branches');
  await page.keyboard.press('Escape'); await root.waitFor({ state: 'hidden' }); await waitFocus('#sidebar-title-menu-trigger');
  checks.push('branch changes remain isolated from Main; manager tabs/row menus, real copy link and nested Escape keep focus inside their owner');

  await openManager(); await branchRow.locator('[data-branching-action="open"]').click(); await root.waitFor({ state: 'hidden' });
  await frame('frame-a').click(); assert.equal(await field('X').inputValue(), String(Number(originalX) + 18));
  await frame('frame-b').click(); assert.equal(await field('Y').inputValue(), originalY);
  await command('return-to-main'); await page.waitForFunction(() => !new URL(location.href).searchParams.has('branch-id'));
  await openManager(); await branchRow.locator('[data-branching-action="review"]').click();
  await root.locator('[data-branching-action="merge"]').click(); await root.waitFor({ state: 'hidden' });
  await frame('frame-a').click(); assert.equal(await field('X').inputValue(), String(Number(originalX) + 18));
  await frame('frame-b').click(); assert.equal(await field('Y').inputValue(), String(Number(originalY) + 12));
  await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('Meta+z');
  await frame('frame-a').click(); assert.equal(await field('X').inputValue(), originalX);
  await frame('frame-b').click(); assert.equal(await field('Y').inputValue(), String(Number(originalY) + 12));
  await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('Meta+Shift+z');
  await frame('frame-a').click(); assert.equal(await field('X').inputValue(), String(Number(originalX) + 18));
  await openManager(); await root.locator('[data-branching-tab="archived"]').click();
  await branchRow.waitFor({ state: 'visible' }); assert.match(await branchRow.innerText(), /Merged/);
  assert.equal(await branchRow.locator('[data-branching-action="restore"]').count(), 0); await close();
  await command('show-version-history');
  await page.locator('[data-version-history-entry-kind="named"]').filter({ hasText: `Branch merged · ${name}` }).waitFor({ state: 'visible' });
  await page.locator('#version-history-close').click();
  checks.push('local merge combines independent Main/branch edits, records the merged branch and history checkpoint, and preserves real Undo/Redo geometry');

  await command('create-branch'); await input.fill('React archive fixture'); await submit.click(); await root.waitFor({ state: 'hidden' });
  await command('move-to-trash'); await root.waitFor({ state: 'visible' });
  const archived = row('React archive fixture'); await archived.waitFor({ state: 'visible' });
  assert.equal(await root.locator('[data-branching-tab="archived"]').getAttribute('aria-selected'), 'true');
  await archived.locator('[data-branching-action="restore"]').click();
  await page.waitForFunction(() => document.querySelector('[data-branching-tab="active"]')?.getAttribute('aria-selected') === 'true');
  await archived.locator('[data-branching-action="more"]').click(); await archived.locator('[data-branching-action="rename"]').click();
  await waitFocus('input[name="branch-name"]'); assert.equal(await input.inputValue(), 'React archive fixture');
  await input.fill('React restored fixture'); await submit.click(); await root.waitFor({ state: 'hidden' }); await waitFocus('#sidebar-title-menu-trigger');
  await page.reload(); await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
  await openManager(); await row('React restored fixture').waitFor({ state: 'visible' });
  const viewport = page.viewportSize(); await page.setViewportSize({ width: 600, height: 600 });
  const bounds = await root.locator('.branching-modal-shell').boundingBox();
  assert.ok(bounds && bounds.x >= 7 && bounds.y >= 0 && bounds.x + bounds.width <= 593 && bounds.y + bounds.height <= 600);
  await shot('branch-manager-narrow-react'); await close();
  await waitFocus('#sidebar-title-menu-trigger'); await page.setViewportSize(viewport);
  await edit('frame-a', 'X', originalX); await edit('frame-b', 'Y', originalY); await frame('frame-a').click();
  checks.push('archive/restore/rename use durable local branch records, survive reload, and keep the manager and focus return reachable at narrow widths');
}
