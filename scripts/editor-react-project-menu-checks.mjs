import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Runs against the runner's private manifest and isolated browser storage. No debug API
// or server document is used, so the same assertions apply to the production build.
export async function checkProjectMenuShell({ page, checks, shot }) {
  const trigger = page.locator('#sidebar-title-menu-trigger'), menu = page.locator('#sidebar-project-menu');
  const item = action => page.locator(`[data-sidebar-project-menu-action="${action}"]`);
  const submenu = name => page.locator(`#sidebar-project-submenu-${name}`);
  const color = value => page.locator(`[data-sidebar-project-color-profile="${value}"]`);
  const starred = page.locator('[data-sidebar-project-submenu-action="add-starred"]');
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  const open = async () => { if (await menu.isHidden()) await trigger.click(); await menu.waitFor({ state: 'visible' }); };
  const branch = async name => { await open(); await item(name).hover(); await submenu(name).waitFor({ state: 'visible' }); };
  const command = async action => { await open(); await item(action).click(); };
  const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const ready = async () => { await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 }); await page.evaluate(() => document.fonts.ready); };
  // restore-local-scene=0 disables both restoration and writes; enable the actual
  // persistence owner before checking command durability in this private fixture.
  const fixtureUrl = new URL(page.url());
  assert.equal(fixtureUrl.searchParams.get('manifest'), '/fixture.json');
  assert.equal(fixtureUrl.searchParams.has('doc'), false);
  fixtureUrl.searchParams.delete('restore-local-scene');
  await page.goto(fixtureUrl.href); await ready();
  const originalName = await page.locator('#sidebar-file-name').innerText();
  assert.equal(await page.locator('[data-editor-project-menu="react"]').count(), 1);
  assert.equal(await trigger.isEnabled(), true);
  await open(); await shot('project-menu-react');
  assert.equal(await focused(menu), true, 'pointer opening preserves the original unfocused-row appearance');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(await item('see-all-branches').isHidden(), true);
  assert.equal(await item('return-to-main').isHidden(), true);
  await page.keyboard.press('ArrowDown'); assert.equal(await focused(item('show-version-history')), true);
  await page.keyboard.press('ArrowDown'); assert.equal(await focused(item('export-file-png-1x')), true, 'disabled Publish library is skipped');
  await page.keyboard.press('End'); assert.equal(await focused(item('move-to-trash')), true);
  await page.keyboard.press('ArrowDown'); assert.equal(await focused(item('show-version-history')), true);
  await page.keyboard.press('ArrowUp'); assert.equal(await focused(item('move-to-trash')), true);
  await page.keyboard.press('Home'); assert.equal(await focused(item('show-version-history')), true);
  checks.push('React file menu owns the title trigger, pointer panel focus and keyboard focus that skips disabled and hidden rows');

  await item('file-color-profile').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await focused(color('srgb')), true);
  await page.keyboard.press('ArrowUp'); assert.equal(await focused(color('display-p3')), true);
  await page.keyboard.press('ArrowDown'); assert.equal(await focused(color('srgb')), true);
  await page.keyboard.press('ArrowLeft'); assert.equal(await submenu('file-color-profile').isHidden(), true);
  assert.equal(await focused(item('file-color-profile')), true);
  await item('add-to-sidebar').hover(); await submenu('add-to-sidebar').waitFor({ state: 'visible' });
  assert.equal(await focused(item('file-color-profile')), true, 'hover must not steal keyboard focus');
  await item('add-to-sidebar').focus(); await page.keyboard.press('ArrowRight'); assert.equal(await focused(starred), true);
  await page.keyboard.press('Escape'); assert.equal(await menu.isHidden(), true); assert.equal(await focused(trigger), true);
  await open(); await page.keyboard.press('Tab'); assert.equal(await menu.isHidden(), true);
  checks.push('file submenu roving focus, hover, left navigation, Escape restoration and Tab dismissal have one React owner');

  await page.locator('.layer-row[data-node-id="frame-a"]').click();
  const position = () => Promise.all(['X-position', 'Y-position'].map(label => page.locator(`input[aria-label="${label}"]`).inputValue()));
  const before = await position();
  const unchanged = async () => { await settled(); assert.equal(await page.locator('.layer-row[data-node-id="frame-a"]').count(), 1); assert.deepEqual(await position(), before); };
  for (const key of ['Enter', ' ', 'ArrowDown', 'ArrowUp']) {
    await trigger.focus(); await page.keyboard.press(key); await menu.waitFor({ state: 'visible' }); await unchanged();
    assert.equal(await focused(item(key === 'ArrowUp' ? 'move-to-trash' : 'show-version-history')), true);
    await page.keyboard.press('Escape');
  }
  await open(); await item('show-version-history').focus();
  for (const key of ['ArrowLeft', 'ArrowRight', 'Delete', 'r']) { await page.keyboard.press(key); await unchanged(); assert.equal(await menu.isVisible(), true); }
  await item('file-color-profile').focus(); await page.keyboard.press('ArrowRight');
  for (const key of ['ArrowRight', 'Delete']) { await page.keyboard.press(key); await unchanged(); }
  await page.keyboard.press('Escape'); await trigger.focus(); await page.keyboard.press('Delete'); await unchanged();
  await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(x => document.querySelector('input[aria-label="X-position"]')?.value !== x, before[0]);
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(x => document.querySelector('input[aria-label="X-position"]')?.value === x, before[0]);
  checks.push('file menu and trigger isolate navigation, tools and deletion from the selected frame, then release canvas keyboard ownership');

  await branch('file-color-profile');
  const originalColor = await color('srgb').getAttribute('aria-checked') === 'true' ? 'srgb' : 'display-p3';
  const changedColor = originalColor === 'srgb' ? 'display-p3' : 'srgb';
  await color(changedColor).focus(); await page.keyboard.press(' '); assert.equal(await menu.isHidden(), true);
  await branch('file-color-profile'); assert.equal(await color(changedColor).getAttribute('aria-checked'), 'true');
  assert.equal(await color(originalColor).getAttribute('aria-checked'), 'false'); await shot('project-color-profile-react');
  await branch('add-to-sidebar'); await starred.click(); assert.equal(await menu.isHidden(), true);
  await branch('add-to-sidebar'); assert.equal(await starred.getAttribute('aria-checked'), 'true'); await shot('project-starred-react');
  await page.keyboard.press('Escape');
  await command('rename-file');
  const rename = page.locator('#sidebar-file-title-input'); await rename.waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.activeElement?.id === 'sidebar-file-title-input');
  assert.equal(await trigger.isHidden(), true); assert.equal(await focused(rename), true);
  await rename.fill('Editor React renamed fixture'); await rename.press('Enter'); await rename.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#sidebar-file-name').innerText(), 'Editor React renamed fixture');
  await command('rename-file'); await rename.fill('Discarded fixture name'); await rename.press('Escape'); await rename.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#sidebar-file-name').innerText(), 'Editor React renamed fixture');
  const payload = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('figma-viewer:local-scene:')).map(([, value]) => { try { return JSON.parse(value); } catch { return null; } }).find(value => value?.version === 4 && value?.fileName === 'Editor React renamed fixture'));
  assert.equal(payload?.sidebarFileColorProfile, changedColor); assert.equal(payload?.sidebarProjectStarred, true);
  await page.reload(); await ready();
  assert.equal(await page.locator('#sidebar-file-name').innerText(), 'Editor React renamed fixture');
  await branch('file-color-profile'); assert.equal(await color(changedColor).getAttribute('aria-checked'), 'true');
  await branch('add-to-sidebar'); assert.equal(await starred.getAttribute('aria-checked'), 'true'); await page.keyboard.press('Escape');
  await command('rename-file'); await rename.fill(originalName); await rename.press('Enter'); await rename.waitFor({ state: 'hidden' });
  await branch('file-color-profile'); await color(originalColor).click();
  checks.push('file color, Starred and title commands update authoritative local persistence and restore after reload; rename Escape cancels without mutation');

  await command('show-version-history'); await page.locator('#version-history-view').waitFor({ state: 'visible' });
  await open(); assert.equal((await item('show-version-history').innerText()).trim(), 'Hide version history');
  await item('show-version-history').click(); await page.locator('#version-history-view').waitFor({ state: 'hidden' });
  await open(); assert.equal((await item('show-version-history').innerText()).trim(), 'Show version history'); await page.keyboard.press('Escape');
  for (const [action, hint] of [['duplicate-file', 'File duplication is not available'], ['copy-page-to-slides', 'Copy to Figmig Slides is not available'], ['move-to-trash', 'Move to trash is not available']]) {
    await command(action); assert.equal(await menu.isHidden(), true);
    await page.waitForFunction(text => document.getElementById('quick-tool-hint')?.textContent.includes(text), hint);
  }
  checks.push('version-history commands publish the current Show/Hide label and unavailable file actions retain their existing hints');

  const dimensions = [];
  for (const scale of [1, 2, 3]) {
    await open(); const downloadPromise = page.waitForEvent('download'); await item(`export-file-png-${scale}x`).click();
    const download = await downloadPromise, bytes = await readFile(await download.path());
    assert.equal(await download.failure(), null); assert.match(download.suggestedFilename(), /\.png$/i);
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG'); dimensions.push([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]);
  }
  assert.deepEqual(dimensions[1], dimensions[0].map(value => value * 2));
  assert.deepEqual(dimensions[2], dimensions[0].map(value => value * 3));
  await open(); const svgDownloadPromise = page.waitForEvent('download'); await item('export-file-svg').click();
  const svgDownload = await svgDownloadPromise; assert.equal(await svgDownload.failure(), null);
  assert.match(await readFile(await svgDownload.path(), 'utf8'), /<svg\b/);
  checks.push('typed PNG 1x/2x/3x commands create real downloads at the expected dimensions and SVG exports a readable document');

  await command('create-branch'); const createForm = page.locator('[data-branching-create-form]'); await createForm.waitFor({ state: 'visible' });
  await createForm.locator('input[name="branch-name"]').fill('Menu fixture branch'); await createForm.locator('button[type="submit"]').click();
  await page.locator('#branching-modal-root').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.getElementById('sidebar-file-name')?.textContent.includes('Menu fixture branch'));
  await open(); assert.equal(await item('create-branch').isHidden(), true); assert.equal(await item('return-to-main').isVisible(), true);
  assert.equal(await item('update-from-main').isHidden(), true, 'local branches do not expose the server-only update command');
  assert.equal((await item('rename-file').innerText()).trim(), 'Rename branch');
  assert.equal((await item('move-to-trash').innerText()).trim(), 'Archive branch'); await shot('project-branch-react');
  await item('rename-file').click(); const branchRename = page.locator('[data-branching-rename-form]'); await branchRename.waitFor({ state: 'visible' });
  await branchRename.locator('input[name="branch-name"]').fill('Renamed menu fixture branch'); await branchRename.locator('button[type="submit"]').click();
  await page.locator('#branching-modal-root').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.getElementById('sidebar-file-name')?.textContent.includes('Renamed menu fixture branch'));
  await command('return-to-main'); await page.waitForFunction(name => document.getElementById('sidebar-file-name')?.textContent === name, originalName);
  await open(); assert.equal(await item('create-branch').isVisible(), true); assert.equal(await item('return-to-main').isHidden(), true);
  assert.equal(await item('see-all-branches').isVisible(), true); assert.equal((await item('rename-file').innerText()).trim(), 'Rename');
  await item('see-all-branches').click(); await page.locator('#branching-modal-root').waitFor({ state: 'visible' });
  const row = page.locator('[data-branching-row-id]').filter({ hasText: 'Renamed menu fixture branch' });
  await row.locator('[data-branching-action="open"]').click(); await page.locator('#branching-modal-root').waitFor({ state: 'hidden' });
  await command('review-merge-branch'); await page.locator('#branching-modal-title').filter({ hasText: 'Review changes' }).waitFor({ state: 'visible' });
  await page.locator('#branching-modal-root button.branching-close').click();
  await page.locator('#branching-modal-root').waitFor({ state: 'hidden' });
  await command('move-to-trash'); await page.locator('#branching-modal-root').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-branching-tab="archived"]').getAttribute('aria-selected'), 'true');
  assert.match(await row.innerText(), /Archived/);
  await page.locator('#branching-modal-root button.branching-close').click(); await page.locator('#branching-modal-root').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#sidebar-file-name').innerText(), originalName);
  checks.push('local branch create, rename, main return, manager reopen, review and archive commands keep labels and eligible menu actions current');

  await open(); await page.locator('#help-widget-button').click(); assert.equal(await menu.isHidden(), true);
  await open(); assert.equal(await page.locator('#help-widget-menu').isHidden(), true);
  await page.locator('#inspector-zoom-trigger').click(); assert.equal(await menu.isHidden(), true);
  await open(); assert.equal(await page.locator('#inspector-zoom-menu').isHidden(), true);
  await page.locator('#viewport').click({ position: { x: 350, y: 100 } }); assert.equal(await menu.isHidden(), true);
  checks.push('file, Help and View menus dismiss each other and the whole file menu tree closes on an outside click');

  await branch('file-color-profile');
  const previousViewport = page.viewportSize(); await page.setViewportSize({ width: 700, height: 520 });
  await settled();
  for (const panel of [menu, submenu('file-color-profile')]) {
    const bounds = await panel.boundingBox();
    assert.ok(bounds && bounds.x >= 7 && bounds.y >= 7 && bounds.x + bounds.width <= 693 && bounds.y + bounds.height <= 513, `file menu remains reachable: ${JSON.stringify(bounds)}`);
  }
  await shot('project-menu-narrow-react'); await page.keyboard.press('Escape'); await page.setViewportSize(previousViewport);
  checks.push('file menu and submenu remain inside a narrow viewport after resize');
}
