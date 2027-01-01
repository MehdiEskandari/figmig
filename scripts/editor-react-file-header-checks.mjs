import assert from 'node:assert/strict';

// Uses the runner's isolated manifest/storage and a local Y.Map-shaped mirror.
// No external account, document API, or collaborative file is changed.
export async function checkFileHeader({ page, checks, shot }) {
  const fixtureUrl = new URL(page.url()), viewport = page.viewportSize();
  assert.equal(fixtureUrl.searchParams.get('manifest'), '/fixture.json');
  assert.equal(fixtureUrl.searchParams.has('doc'), false);
  fixtureUrl.searchParams.delete('restore-local-scene');
  const ready = async () => { await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 }); await page.evaluate(() => document.fonts.ready); };
  await page.goto(fixtureUrl.href); await ready();
  const title = page.locator('#sidebar-file-title-button'), input = page.locator('#sidebar-file-title-input'), name = page.locator('#sidebar-file-name');
  const project = page.locator('#sidebar-title-menu-trigger'), menu = page.locator('#sidebar-project-menu');
  const expand = page.locator('#sidebar-minimized-expand-button'), minimize = page.locator('#sidebar-title-minimize-ui-trigger');
  const originalName = await name.innerText(), changedName = 'Header <img src=x> & fixture';
  const focused = locator => locator.evaluate(element => document.activeElement === element);
  const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const rename = async (value, key = 'Enter') => { await title.click(); await input.waitFor({ state: 'visible' }); await input.fill(value); await input.press(key); await input.waitFor({ state: 'hidden' }); };
  const command = async action => { await project.click(); await menu.waitFor({ state: 'visible' }); await page.locator(`[data-sidebar-project-menu-action="${action}"]`).click(); };
  assert.equal(await page.locator('[data-editor-file-header="react"]').count(), 1);
  await shot('file-header-react');
  await page.evaluate(() => {
    const previous = window.FigmaViewerRealtime, changes = window.FigmaViewerOffline.diagnostics().offlineChanges;
    const meta = new Map(), calls = [], leakedKeys = [];
    const track = event => { if (event.target.closest?.('#editor-file-header-root')) leakedKeys.push(event.key); };
    document.addEventListener('keydown', track);
    window.__fileHeaderReactFixture = { previous, changes, calls, leakedKeys, track };
    window.FigmaViewerRealtime = { ...previous, connectionState: 'connected', meta, transact(fn, origin) { fn(); calls.push({ origin, name: meta.get('file_name') }); } };
  });
  try {
    for (const key of ['Enter', ' ']) {
      await title.focus(); await page.keyboard.press(key); await input.waitFor({ state: 'visible' });
      assert.equal(await focused(input), true); assert.equal(await input.inputValue(), originalName);
      assert.equal(await input.evaluate(element => element.selectionEnd - element.selectionStart), originalName.length);
      assert.equal(await project.isHidden(), true); await shot('file-header-rename-react');
      await input.fill('Cancelled draft'); await input.press('Escape'); await input.waitFor({ state: 'hidden' });
      assert.equal(await name.innerText(), originalName); assert.equal(await focused(title), true);
    }
    checks.push('React file title supports native Enter/Space activation, selected rename draft, hidden project trigger and Escape without document writes');

    await title.click(); await input.fill(changedName);
    await input.evaluate(element => {
      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, isComposing: true }));
    });
    assert.equal(await input.isVisible(), true); assert.equal(await name.textContent(), originalName);
    await input.evaluate(element => element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
    await input.press('Enter'); await input.waitFor({ state: 'hidden' });
    assert.equal(await name.innerText(), changedName); assert.equal(await page.title(), `${changedName} - Figmig Viewer`);
    assert.equal(await page.locator('[data-editor-file-header] img').count(), 0);
    const writes = () => page.evaluate(() => window.__fileHeaderReactFixture.calls.filter(call => call.origin === 'viewer-meta'));
    assert.deepEqual(await writes(), [{ origin: 'viewer-meta', name: changedName }]);
    await rename('   '); assert.deepEqual(await writes(), [{ origin: 'viewer-meta', name: changedName }]);
    await title.click(); await input.fill('Blur committed fixture'); await page.locator('.viewer-canvas-focus-target').focus(); await input.waitFor({ state: 'hidden' });
    assert.equal(await name.innerText(), 'Blur committed fixture'); assert.equal((await writes()).length, 2);
    checks.push('rename guards the composition boundary, escapes title text, updates document title and mirrors exactly one canonical transaction for Enter or blur');

    await title.click(); await input.fill('Uninterrupted draft');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('figma:offline-changes-changed', { detail: { pendingCount: 2 } })));
    await page.waitForFunction(() => window.FigmaViewerOffline.headerStatus().visible);
    assert.equal(await input.inputValue(), 'Uninterrupted draft');
    await input.press('Escape');
    const status = page.locator('#sidebar-offline-sync-indicator'); await status.waitFor({ state: 'visible' });
    assert.match(await status.getAttribute('aria-label'), /haven't synced yet/);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('figma:offline-changes-changed', { detail: { pendingCount: 0 } })));
    await status.waitFor({ state: 'hidden' });
    checks.push('loader sync status publishes into React, pending changes preserve an active draft, and successful sync clears the title indicator');

    const accessClasses = ['viewer-mode-public', 'viewer-mode-public-role-editor', 'viewer-mode-public-role-viewer', 'viewer-mode-readonly'];
    const previousClasses = await page.evaluate(classes => classes.filter(name => document.body.classList.contains(name)), accessClasses);
    try {
      const access = async classes => page.evaluate(({ all, active }) => {
        all.forEach(name => document.body.classList.toggle(name, active.includes(name)));
        window.dispatchEvent(new CustomEvent('figma:session-access-changed'));
      }, { all: accessClasses, active: classes });
      await access(['viewer-mode-readonly']);
      await page.waitForFunction(() => document.getElementById('sidebar-file-title-button')?.disabled === true);
      await access(['viewer-mode-public', 'viewer-mode-public-role-editor']);
      await page.waitForFunction(() => document.getElementById('sidebar-file-title-button')?.disabled === false);
      await title.click(); await input.fill('Retired permission draft');
      await access(['viewer-mode-public', 'viewer-mode-public-role-viewer']);
      await input.waitFor({ state: 'hidden' }); assert.equal(await title.isDisabled(), true); assert.equal(await name.innerText(), 'Blur committed fixture');
      assert.equal((await writes()).length, 2);
    } finally {
      await page.evaluate(({ all, active }) => { all.forEach(name => document.body.classList.toggle(name, active.includes(name))); window.dispatchEvent(new CustomEvent('figma:session-access-changed')); }, { all: accessClasses, active: previousClasses });
    }
    checks.push('session access publication enables public editors immediately, disables read-only titles and retires revoked drafts without a rename');

    await page.locator('.layer-row[data-node-id="frame-a"]').click();
    const position = () => Promise.all(['X-position', 'Y-position'].map(label => page.locator(`input[aria-label="${label}"]`).inputValue()));
    const previousPosition = await position();
    await title.focus();
    for (const key of ['ArrowLeft', 'ArrowRight', 'Delete', 'r']) await page.keyboard.press(key);
    assert.deepEqual(await position(), previousPosition); assert.equal(await page.locator('.layer-row[data-node-id="frame-a"]').count(), 1);
    assert.deepEqual(await page.evaluate(() => window.__fileHeaderReactFixture.leakedKeys), []);
    const frame = page.locator('#document-selection-frame');
    const before = await frame.boundingBox(); assert.ok(before, 'selected frame has a measurable canvas carrier');
    await minimize.click(); await page.waitForFunction(() => document.body.classList.contains('ui-minimized')); await settled();
    assert.equal(await expand.isVisible(), true); assert.equal(await expand.getAttribute('aria-label'), 'Expand UI for file named Blur committed fixture');
    const compact = await frame.boundingBox(); assert.ok(compact); assert.ok(Math.abs(compact.x - before.x) < 1 && Math.abs(compact.y - before.y) < 1, 'minimize preserves canvas screen position');
    await shot('file-header-minimized-react'); await expand.click(); await page.waitForFunction(() => !document.body.classList.contains('ui-minimized')); await settled();
    assert.equal(await focused(minimize), true); const after = await frame.boundingBox(); assert.ok(after); assert.ok(Math.abs(after.x - before.x) < 1 && Math.abs(after.y - before.y) < 1, 'expand preserves canvas screen position');
    checks.push('header buttons isolate editing shortcuts and minimized/expanded commands preserve canvas position while restoring the engine-owned focus target');

    for (const width of [900, 700]) {
      await page.setViewportSize({ width, height: viewport.height }); await settled();
      for (const control of [title, project, minimize]) assert.equal(await control.evaluate(element => {
        const rect = element.getBoundingClientRect(), hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return !!hit && element.contains(hit);
      }), true, `header control receives pointer at width ${width}`);
      await project.click(); await menu.waitFor({ state: 'visible' }); await page.keyboard.press('Escape');
    }
    await page.setViewportSize(viewport); await settled();
    checks.push('title, project menu and minimize remain actual pointer targets at both narrow sidebar breakpoints');

    await command('create-branch'); const create = page.locator('[data-branching-create-form]'); await create.waitFor({ state: 'visible' });
    await create.locator('input[name="branch-name"]').fill('Header branch fixture'); await create.locator('button[type="submit"]').click();
    await page.locator('#branching-modal-root').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.getElementById('sidebar-file-name')?.textContent.endsWith(' / Header branch fixture'));
    await title.click(); const branchRename = page.locator('[data-branching-rename-form]'); await branchRename.waitFor({ state: 'visible' }); assert.equal(await input.isHidden(), true);
    await branchRename.locator('input[name="branch-name"]').fill('Header branch renamed'); await branchRename.locator('button[type="submit"]').click();
    await page.locator('#branching-modal-root').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.getElementById('sidebar-file-name')?.textContent.endsWith(' / Header branch renamed'));
    await command('move-to-trash'); await page.locator('#branching-modal-root').waitFor({ state: 'visible' });
    await page.locator('#branching-modal-root button.branching-close').click(); await page.locator('#branching-modal-root').waitFor({ state: 'hidden' });
    assert.equal(await name.innerText(), 'Blur committed fixture');
    checks.push('branch title activation uses the existing branch rename command and returning to main preserves the canonical file title');
  } finally {
    await page.setViewportSize(viewport);
    await page.evaluate(() => {
      const fixture = window.__fileHeaderReactFixture;
      if (!fixture) return;
      window.FigmaViewerRealtime = fixture.previous;
      document.removeEventListener('keydown', fixture.track);
      window.dispatchEvent(new CustomEvent('figma:offline-changes-changed', { detail: fixture.changes }));
      delete window.__fileHeaderReactFixture;
    });
  }
  await page.reload(); await ready();
  assert.equal(await name.innerText(), 'Blur committed fixture');
  await rename(originalName);
  checks.push('canonical file title survives the actual local persistence reload and the fixture restores its original name');
}
